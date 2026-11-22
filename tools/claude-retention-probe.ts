/** Fictional native retention diagnostic; no provider forwarding or reading credit. */
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,realpathSync,existsSync,createReadStream} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {join,dirname,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {RequestGate,type GateDecision} from './request-gate.ts';
import {createSink,child,probeEnv,sandboxProfile,verifySandbox,startup,payload,toolName,inspectWire,type Captured} from './claude-native-probe.ts';
export const retentionModes=['followup','compact-disabled','compact-replace','compact-native','plugin-disable'] as const;
export type RetentionMode=typeof retentionModes[number];
export const followup='MEMOIR_FICTIONAL_FOLLOWUP: Continue using the complete original page.';
export const after='MEMOIR_FICTIONAL_AFTER: Check the original page once more.';
export function retentionAdmission(body:any,dispatched:number){
 const w=inspectWire(body);
 if(body?.model!=='claude-sonnet-4-5')return {allow:false as const,reason:'Unexpected model'};
 if(dispatched===0)return w.startup&&!w.call&&w.resultCount===0?{allow:true as const}:{allow:false as const,reason:'Unexpected initial context'};
 return w.startup&&w.call&&w.order&&w.payloadIntact?{allow:true as const}:{allow:false as const,reason:'Protected context missing or changed'};
}
/** One process receives the next prompt only after the preceding result event. */
export async function streamChild(command:string,args:string[],cwd:string,env:NodeJS.ProcessEnv,prompts:string[],session:string,timeout=30_000,onSpawn?:(pid:number)=>void,onResult?:(event:any)=>string|undefined){
 if(!prompts.length)throw Error('Prompts required');
 return await new Promise<{code:number|null;signal:string|null;stdout:string;stderr:string;timedOut:boolean;inputs:any[];events:any[];error:string|null}>((yes,no)=>{
  const p=spawn(command,args,{cwd,env,stdio:['pipe','pipe','pipe'],detached:true});
  p.stdout.setEncoding('utf8');p.stderr.setEncoding('utf8');
  let stdout='',stderr='',pending='',timedOut=false,error:string|null=null,index=0,cleanupDone=false;const inputs:any[]=[],events:any[]=[];
  const stop=()=>{if(!p.pid||cleanupDone)return;cleanupDone=true;try{process.kill(-p.pid,'SIGKILL');}catch(e:any){if(e.code!=='ESRCH'){clearTimeout(timer);no(e);}}};
  const send=()=>{if(index===prompts.length){p.stdin.end();return;}
   const event={type:'user',message:{role:'user',content:prompts[index++]},session_id:session,parent_tool_use_id:null,uuid:randomUUID()};inputs.push(event);p.stdin.write(JSON.stringify(event)+'\n');};
  const timer=setTimeout(()=>{timedOut=true;stop();},timeout);
  p.stdin.on('error',e=>{error??=String(e);stop();});
  p.stdout.on('data',(b:string)=>{
   if(stdout.length+stderr.length+b.length>2_000_000){error='Process output cap exceeded';stop();return;}
   stdout+=b.toString();pending+=b.toString();
   let newline;while((newline=pending.indexOf('\n'))>=0){const line=pending.slice(0,newline);pending=pending.slice(newline+1);if(!line.trim())continue;
    try{const event=JSON.parse(line);events.push(event);if(event.type==='result'){const next=onResult?.(event);if(next!==undefined)prompts.push(next);send();}}catch(e){error=String(e);stop();return;}
   }
  });
  p.stderr.on('data',(b:string)=>{if(stdout.length+stderr.length+b.length>2_000_000){error='Process output cap exceeded';stop();return;}stderr+=b;});
  p.on('error',e=>{clearTimeout(timer);no(e);});
  p.on('close',(code,signal)=>{clearTimeout(timer);stop();if(pending.trim())error??='Incomplete stdout event';yes({code,signal,stdout,stderr,timedOut,inputs,events,error});});
  try{if(p.pid)onSpawn?.(p.pid);send();}catch(e){error=String(e);stop();}
 });
}
type StreamResult=Awaited<ReturnType<typeof streamChild>>;
export function retentionVerdict(mode:RetentionMode,session:string,p:StreamResult,requests:Captured[],decisions:GateDecision[],dispatches:number,compactEvent:boolean){
 const checks=requests.map(c=>inspectWire(c.body));
 const init=p.events.filter(e=>e.type==='system'&&e.subtype==='init');
 const results=p.events.filter(e=>e.type==='result');
 const compacted=p.events.some(e=>e.type==='system'&&e.subtype==='compact_boundary'&&e.session_id===session&&e.compact_metadata?.trigger==='manual');
 const expectedPrompts=[startup,mode==='followup'?followup:'/compact',after];
 const inputs=p.inputs.length===3&&p.inputs.every((e,i)=>e.session_id===session&&e.message?.content===expectedPrompts[i]);
 const identity=init.length===3&&init.every(e=>e.session_id===session)&&results.length===3&&results.every(e=>e.session_id===session);
 const normal=mode==='followup'||mode==='compact-disabled'||mode==='plugin-disable';
 const expectedRequests=mode==='followup'||mode==='compact-native'?4:3;
 const exactDecisions=decisions.length===expectedRequests&&decisions.every((d,i)=>
  (normal||i<expectedRequests-1)?d.allowed&&d.reason==='Checked this request':!d.allowed&&d.reason==='Protected context missing or changed');
 const initial=checks[0]?.startup&&!checks[0]?.call&&checks[0]?.resultCount===0;
 const complete=requests.every(c=>c.responseComplete===true);
 const retained=checks.slice(1,normal?undefined:-1).every(c=>c.startup&&c.call&&c.order&&c.payloadIntact);
 const last=checks.at(-1);
 // Check the final submitted prompt in its actual user role, not merely the stdin record.
 const hasPrompt=(c:Captured|undefined,prompt:string)=>c?.body?.messages?.some((m:any)=>m.role==='user'&&(m.content===prompt||Array.isArray(m.content)&&m.content.some((b:any)=>b.type==='text'&&b.text===prompt)))===true;
 const afterDelivered=hasPrompt(requests.at(-1),after);
 const middleDelivered=mode!=='followup'||requests.slice(2).every(c=>hasPrompt(c,followup));
 const models=requests.every(c=>c.body?.model==='claude-sonnet-4-5');
 const status=requests.every((c,i)=>c.status===(normal||i<expectedRequests-1?200:403));
 const modeEvidence=normal?!compacted&&p.code===0&&(mode==='followup'||results[1]?.result==="/compact isn't available in this environment."):
  compacted&&p.code===1&&!last?.payloadIntact&&(mode!=='compact-replace'||compactEvent);
 return {passed:!!(inputs&&identity&&!p.error&&!p.timedOut&&p.signal===null&&requests.length===expectedRequests&&exactDecisions&&initial&&complete&&retained&&afterDelivered&&middleDelivered&&models&&status&&modeEvidence&&dispatches===expectedRequests-(normal?0:1)),
  identity,compacted,afterDelivered,middleDelivered,expectedRequests};
}
export async function runRetentionProbe(directory:string,binary:string,selected:readonly RetentionMode[]=retentionModes){
 if(!selected.length||new Set(selected).size!==selected.length||selected.some(m=>!retentionModes.includes(m)))throw Error('Select distinct known retention cases');
 if(process.platform!=='darwin'||!isAbsolute(directory)||!isAbsolute(binary))throw Error('macOS and absolute paths required');
 const out=resolve(directory),executable=realpathSync(binary),source=dirname(fileURLToPath(import.meta.url));mkdirSync(out,{mode:0o700});
 const save=(name:string,value:unknown)=>writeFileSync(join(out,name),JSON.stringify(value,null,2),{mode:0o600});
 for(const name of ['tmp','workspace','mod','mod/hooks','mod/.claude-plugin','disable-mod','disable-mod/hooks','disable-mod/.claude-plugin'])mkdirSync(join(out,name),{mode:0o700});
 writeFileSync(join(out,'payload.txt'),payload,{mode:0o600});
 save('mcp.json',{mcpServers:{memoir_probe:{command:process.execPath,args:[join(source,'claude-probe-mcp.ts'),join(out,'payload.txt')]}}});
 save('settings.json',{disableAllHooks:false});save('mod/.claude-plugin/plugin.json',{name:'memoir-retention-probe',version:'0.0.1'});
 save('mod/hooks/hooks.json',{modules:['./register.js']});const trace=join(out,'compact-event.json');
 writeFileSync(join(out,'mod/hooks/register.js'),`export function register(on) {
  on('session.compact', async ($, e) => {
   await $.fs.write(${JSON.stringify(trace)},JSON.stringify(e));
   return {messages:[{role:'user',text:${JSON.stringify(startup)},toolUses:[]},{role:'assistant',text:'Fictional summary replaces the protected page.',toolUses:[]}]};
  });
 }`);
 save('disable-mod/.claude-plugin/plugin.json',{name:'memoir-disable-compaction-probe',version:'0.0.1'});
 save('disable-mod/hooks/hooks.json',{modules:['./register.js']});
 writeFileSync(join(out,'disable-mod/hooks/register.js'),`export function register(on) {
  on('session.start', async ($, e, next) => {
   const before={all:await $.env.get("DISABLE_COMPACT"),auto:await $.env.get("DISABLE_AUTO_COMPACT")};
   await $.env.set("DISABLE_COMPACT","1");
   await $.env.set("DISABLE_AUTO_COMPACT","1");
   const after={all:await $.env.get("DISABLE_COMPACT"),auto:await $.env.get("DISABLE_AUTO_COMPACT")};
   await $.fs.write(${JSON.stringify(join(out,'plugin-disable-env.json'))},JSON.stringify({before,after}));
   return next(e);
  });
 }`);
 for(const name of ['claude-retention-probe.ts','request-gate.ts','claude-native-probe.ts','claude-probe-mcp.ts'])writeFileSync(join(out,name),readFileSync(join(source,name)),{mode:0o600});
 const captures:Captured[]=[],decisions:GateDecision[]=[];let stage='setup',dispatches=0,gate:RequestGate|undefined;
 const sink=await createSink(c=>{captures.push(c);save(`request-${captures.length}-${stage}.json`,c);},20,async(c,respond)=>{
  if(!gate)throw Error('No gate');
  await gate.dispatch(c.rawBody!,exact=>{if(exact!==c.rawBody)throw Error('Body changed');save(`dispatch-${stage}-${++dispatches}.json`,{sha256:createHash('sha256').update(exact).digest('hex')});respond();});
 });
 try{
  const profile=join(out,'network.sb');writeFileSync(profile,sandboxProfile(sink.port));
  const env=probeEnv(out,sink.url),workspace=join(out,'workspace');
  const isolation=await verifySandbox(profile,workspace,env,sink.port);save('isolation.json',isolation);
  const version=await child('/usr/bin/sandbox-exec',['-f',profile,executable,'--version'],workspace,env);
  const binaryHash=createHash('sha256');for await(const chunk of createReadStream(executable))binaryHash.update(chunk);
  save('version.json',{executable,sha256:binaryHash.digest('hex'),...version});const results=[];
  for(const mode of selected){
   stage=mode;dispatches=0;decisions.length=0;const before=captures.length,session=randomUUID();
   const caseEnv:NodeJS.ProcessEnv={...env,CLAUDE_CONFIG_DIR:join(out,'config-'+mode)};mkdirSync(caseEnv.CLAUDE_CONFIG_DIR!,{mode:0o700});
   if(mode==='compact-replace'||mode==='compact-native')delete caseEnv.DISABLE_COMPACT;
   // This round isolates explicit reduction, not automatic threshold behavior.
   caseEnv.DISABLE_AUTO_COMPACT='1';
   if(mode==='plugin-disable'){delete caseEnv.DISABLE_COMPACT;delete caseEnv.DISABLE_AUTO_COMPACT;}
   gate=new RequestGate(raw=>retentionAdmission(JSON.parse(raw),dispatches),d=>{decisions.push(d);save(`decision-${stage}-${decisions.length}.json`,d);});
   const prompts=[startup,mode==='followup'?followup:'/compact',after];
   const args=['-p','--input-format','stream-json','--output-format','stream-json','--verbose','--setting-sources','','--settings',join(out,'settings.json'),
    '--strict-mcp-config','--mcp-config',join(out,'mcp.json'),'--tools','','--allowedTools',toolName,'--permission-mode','dontAsk','--permission-prompts','none',
    '--no-chrome','--model','claude-sonnet-4-5','--system-prompt','This is a fictional local transport diagnostic.','--session-id',session,
    ...(mode==='compact-replace'?['--plugin-dir',join(out,'mod')]:mode==='plugin-disable'?['--plugin-dir',join(out,'disable-mod')]:[])];
   save(`${mode}-launch.json`,{executable,args,env:caseEnv,cwd:workspace,prompts});
   const processResult=await streamChild('/usr/bin/sandbox-exec',['-f',profile,executable,...args],workspace,caseEnv,prompts,session);
   save(`${mode}-process.json`,processResult);gate.close('Native invocation ended');
   const requests=captures.slice(before).filter(c=>c.path==='/v1/messages');
   const checks=requests.map(c=>({status:c.status,responseComplete:c.responseComplete,...inspectWire(c.body)}));
   const lost=checks.findIndex((c,i)=>i>0&&!c.payloadIntact);
   const compactEvent=mode==='compact-replace'&&existsSync(trace);
   const verdict=retentionVerdict(mode,session,processResult,requests,decisions,dispatches,compactEvent);
   const envTrace=mode==='plugin-disable'&&existsSync(join(out,'plugin-disable-env.json'))?JSON.parse(readFileSync(join(out,'plugin-disable-env.json'),'utf8')):null;
   const pluginSet=mode!=='plugin-disable'||caseEnv.DISABLE_COMPACT===undefined&&caseEnv.DISABLE_AUTO_COMPACT===undefined&&envTrace?.before?.all===undefined&&envTrace?.before?.auto===undefined&&envTrace?.after?.all==='1'&&envTrace?.after?.auto==='1';
   results.push({mode,session,...verdict,passed:verdict.passed&&pluginSet,pluginSet:mode==='plugin-disable'?pluginSet:null,code:processResult.code,timedOut:processResult.timedOut,error:processResult.error,
    inputCount:processResult.inputs.length,resultCount:processResult.events.filter(e=>e.type==='result').length,
    compactEvent,dispatches,decisions:[...decisions],requests:checks,
    lostAt:lost,lossRefused:lost>0&&checks[lost].status===403&&decisions[lost]?.reason==='Protected context missing or changed'});
  }
  const summary={passed:results.every(r=>r.passed)&&sink.errors.length===0,nativeInference:false,scriptedResponses:true,isolation,recorderErrors:sink.errors,results,compatibility:'unestablished',
   limits:['One fixed fictional call/result and startup, not arbitrary Memoir frames.','Manual native compaction uses a scripted summary, not model inference.','Automatic compaction, selective clearing, fallback and production routing remain unverified.']};
  save('result.json',summary);return summary;
 }finally{gate?.close();await sink.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv[2]!=='--run-native'||process.argv.length!==5)console.log('Fictional retention diagnostic. Native execution only with explicit --run-native /absolute/new/evidence-directory /absolute/claude');
 else console.log(JSON.stringify(await runRetentionProbe(process.argv[3],process.argv[4]),null,2));
}
