/** Fictional native usage/capacity checks. Never forwards to a provider. */
import {mkdirSync,writeFileSync,readFileSync,realpathSync,cpSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {join,dirname,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import type {ServerResponse} from 'node:http';
import {RequestGate,type GateDecision} from './request-gate.ts';
import {NativeUsageGate,requestHash,type CapacityDecision,type Observation} from './native-usage.ts';
import {createSink,child,probeEnv,sandboxProfile,verifySandbox,startup,payload,toolName,inspectWire,type Captured} from './claude-native-probe.ts';

export const modes=['allow','missing-usage','capacity-growth','cache-capacity','missing-capacity'] as const;
export type UsageMode=typeof modes[number];
const model='claude-sonnet-4-5';
export function usageReply(res:ServerResponse,request:any,call:boolean,mode:UsageMode){
 const block=call?{type:'tool_use',id:'memoir_probe_read',name:toolName,input:{}}:{type:'text',text:'Fictional usage diagnostic complete.'};
 const reason=call?'tool_use':'end_turn';
 const usage:any={input_tokens:100,cache_read_input_tokens:mode==='cache-capacity'?140000:200,cache_creation_input_tokens:50,output_tokens:20};
 if(mode==='missing-usage')delete usage.cache_read_input_tokens;
 const message={id:'msg_'+randomUUID(),type:'message',role:'assistant',model:request.model,content:[block],stop_reason:reason,stop_sequence:null,usage};
 if(!request.stream){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(message));return;}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const emit=(type:string,data:any={})=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`);
 emit('message_start',{message:{...message,content:[],stop_reason:null,usage:{...usage,output_tokens:0}}});
 emit('content_block_start',{index:0,content_block:call?{...block,input:{}}:{...block,text:''}});
 emit('content_block_delta',{index:0,delta:call?{type:'input_json_delta',partial_json:'{}'}:{type:'text_delta',text:(block as any).text}});
 emit('content_block_stop',{index:0});
 emit('message_delta',{delta:{stop_reason:null,stop_sequence:null},usage:{output_tokens:10}});
 emit('message_delta',{delta:{stop_reason:reason,stop_sequence:null},usage:{output_tokens:20}});
 emit('message_stop');res.end();
}
export async function runUsageProbe(directory:string,binary:string){
 if(process.platform!=='darwin'||!isAbsolute(directory)||!isAbsolute(binary))throw Error('macOS and absolute paths required');
 const root=resolve(directory),executable=realpathSync(binary),source=dirname(fileURLToPath(import.meta.url));mkdirSync(root,{mode:0o700});
 const save=(dir:string,name:string,value:unknown)=>writeFileSync(join(dir,name),JSON.stringify(value,null,2),{mode:0o600});
 for(const name of ['claude-usage-probe.ts','native-usage.ts','request-gate.ts','claude-native-probe.ts','claude-probe-mcp.ts'])cpSync(join(source,name),join(root,name));
 const results=[];
 for(const mode of modes){
  const dir=join(root,mode);mkdirSync(dir,{mode:0o700});for(const n of ['config','tmp','workspace'])mkdirSync(join(dir,n),{mode:0o700});
  writeFileSync(join(dir,'payload.txt'),payload,{mode:0o600});save(dir,'settings.json',{disableAllHooks:true});
  save(dir,'mcp.json',{mcpServers:{memoir_probe:{command:process.execPath,args:[join(source,'claude-probe-mcp.ts'),join(dir,'payload.txt')]}}});
  const config=mode==='missing-capacity'?null:{model,ceiling:mode==='capacity-growth'?90000:mode==='cache-capacity'?160000:200000,responseReserve:32000,overhead:4096};
  save(dir,'capacity.json',{config,source:'Fictional test configuration, not measured model capacity'});
  const usage=new NativeUsageGate(config),captures:Captured[]=[],decisions:GateDecision[]=[],estimates:CapacityDecision[]=[],observations:Observation[]=[],dispatches:Array<{sequence:number;hash:string}>=[];
  const calls=new WeakMap<Captured,number>();
  const gate=new RequestGate(raw=>{
   const wire=inspectWire(JSON.parse(raw));
   if(!wire.startup||dispatches.length===0&&(wire.call||wire.resultCount!==0)||dispatches.length>0&&(!wire.call||!wire.order||!wire.payloadIntact))return {allow:false,reason:'Protected context missing or changed'};
   const d=usage.inspect(raw);estimates.push(d);save(dir,`estimate-${estimates.length}.json`,d);
   return d.allow?{allow:true}:{allow:false,reason:d.reason};
  },d=>{decisions.push(d);save(dir,`decision-${decisions.length}.json`,d);});
  const sink=await createSink(c=>{
   // Persist raw capture before reconciling usage. A write failure leaves the
   // outstanding slot blocked; the next request cannot use an earlier receipt.
   try{
    captures.push(c);save(dir,`request-${captures.length}.json`,c);
    const n=calls.get(c);if(n!==undefined){const o=usage.settle(n,c);observations.push(o);save(dir,`usage-${n}.json`,{sequence:n,hash:requestHash(c.rawBody!),observation:o});}
   }catch(e){gate.close('Usage recording failed');throw e;}
  },4,async(c,respond)=>{
   await gate.dispatch(c.rawBody!,raw=>{
    if(raw!==c.rawBody)throw Error('Changed request');const sequence=usage.begin(raw);calls.set(c,sequence);
    const d={sequence,hash:requestHash(raw)};dispatches.push(d);save(dir,`dispatch-${sequence}.json`,d);respond();
   });
  },()=>100,(res,body,call)=>usageReply(res,body,call,mode));
  try{
   const network=join(dir,'network.sb');writeFileSync(network,sandboxProfile(sink.port));
   const env={...probeEnv(dir,sink.url),MAX_THINKING_TOKENS:'0'},cwd=join(dir,'workspace');
   const isolation=await verifySandbox(network,cwd,env,sink.port);save(dir,'isolation.json',isolation);
   if(mode==='allow')save(root,'version.json',{executable,sha256:createHash('sha256').update(readFileSync(executable)).digest('hex'),...await child('/usr/bin/sandbox-exec',['-f',network,executable,'--version'],cwd,env)});
   const session=randomUUID(),args=['-p','--output-format','stream-json','--verbose','--setting-sources','','--settings',join(dir,'settings.json'),'--strict-mcp-config','--mcp-config',join(dir,'mcp.json'),'--tools','','--allowedTools',toolName,'--permission-mode','dontAsk','--permission-prompts','none','--disable-slash-commands','--no-chrome','--model',model,'--system-prompt','Fictional local usage diagnostic.','--session-id',session,startup];
   save(dir,'launch.json',{executable,args,cwd,env});
   const proc=await child('/usr/bin/sandbox-exec',['-f',network,executable,...args],cwd,env,30000);save(dir,'process.json',proc);gate.close();
   const requests=captures.filter(c=>c.path==='/v1/messages');
   let events:any[]=[];try{events=proc.stdout.split('\n').filter(Boolean).map(s=>JSON.parse(s));}catch{}
   const nativeIdentity=events.filter(e=>e.type==='system'&&e.subtype==='init').length===1&&events.filter(e=>e.type==='system'&&e.subtype==='init'||e.type==='result').every(e=>e.session_id===session);
   const expectedReason=mode==='missing-usage'?'Prior request usage unknown':mode==='missing-capacity'?'Compatible capacity unknown':'Insufficient context capacity';
   const expectedCalls=mode==='allow'?2:mode==='missing-capacity'?0:1,expectedRequests=mode==='missing-capacity'?1:2;
   const matching=requests.filter(c=>c.status===200).every((c,i)=>dispatches[i]?.hash===requestHash(c.rawBody!));
   const known=observations.filter(o=>o.known);
   const passed=nativeIdentity&&!proc.timedOut&&proc.signal===null&&proc.code===(mode==='allow'?0:1)&&events.some(e=>e.type==='result')&&!events.some(e=>e.subtype==='compact_boundary')&&sink.errors.length===0&&matching&&
    requests.length===expectedRequests&&dispatches.length===expectedCalls&&decisions.length===expectedRequests&&observations.length===expectedCalls&&requests.every(c=>c.responseComplete)&&
    (mode==='missing-capacity'||requests[0].status===200)&&
    (mode==='allow'?requests.every(c=>c.status===200)&&decisions.every(d=>d.allowed):requests.at(-1)?.status===403&&decisions.at(-1)?.reason===expectedReason)&&
    (mode==='missing-capacity'||inspectWire(requests[1].body).payloadIntact)&&
    (mode==='missing-usage'?observations[0]?.known===false:known.length===expectedCalls)&&
    known.every(o=>o.known&&o.usage.output===20&&o.usage.totalInput===(mode==='cache-capacity'?140150:350));
   const result={mode,passed:!!passed,session,nativeIdentity,requests:requests.length,dispatches:dispatches.length,decisions,estimates,observations,recorderErrors:sink.errors,isolation};save(dir,'result.json',result);results.push(result);
  }finally{gate.close();await sink.close();}
 }
 const result={passed:results.every(r=>r.passed),nativeInference:false,source:'Scripted response usage and configured fictional ceilings; estimates are not tokenization proofs',results};save(root,'result.json',result);return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv[2]!=='--run-native'||process.argv.length!==5)console.log('Usage: --run-native /absolute/new/evidence-directory /absolute/claude');
 else {const r=await runUsageProbe(process.argv[3],process.argv[4]);console.log(JSON.stringify(r,null,2));if(!r.passed)process.exitCode=1;}
}
