/** Development diagnostic, not an adapter. Native execution is covered by D-408’s routine local-test authorization.
 * The HTTP sink has no forwarding implementation and returns scripted responses. */
import {createServer,type ServerResponse} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,realpathSync,existsSync,createReadStream} from 'node:fs';
import {resolve,join,dirname,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const startup='MEMOIR_FICTIONAL_START_7c48: Inspect the fictional workshop transport page.';
export const toolName='mcp__memoir_probe__read_probe';
export const payload='MEMOIR_PAGE_BEGIN_7c48\n'+Array.from({length:1200},(_,i)=>`Fictional row ${i}: violet atelier étagère 🪻; retain the complete numbered text.\n`).join('')+'MEMOIR_PAGE_END_7c48';
const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
export interface Captured {path:string;body:any;method?:string;rawBody?:string;status?:number;response?:string;error?:string;responseComplete?:boolean;}
export function inspectWire(body:any) {
  const messages=Array.isArray(body?.messages)?body.messages:[];
  const blocks=messages.flatMap((m:any,mi:number)=>(Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]).map((b:any,bi:number)=>({...b,role:m.role,position:mi*1_000_000+bi})));
  const text=(content:any):string|undefined=>typeof content==='string'?content:Array.isArray(content)&&content.every(b=>b?.type==='text'&&typeof b.text==='string')?content.map(b=>b.text).join(''):undefined;
  const starts=blocks.filter((b:any)=>b.role==='user'&&b.type==='text'&&b.text===startup);
  const calls=blocks.filter((b:any)=>b.type==='tool_use'&&b.id==='memoir_probe_read');
  const matching=blocks.filter((b:any)=>b.type==='tool_result'&&b.tool_use_id==='memoir_probe_read');
  const results=matching.map((b:any)=>text(b.content));
  // Claude may add a terminal newline and separate host-context blocks. Keep the
  // strict whole-carrier comparison below; separately check the protected block
  // without accepting previews, substring matches or arbitrary suffixes.
  const carrier=matching.length===1?matching[0]:null;
  const first=Array.isArray(carrier?.content)?carrier.content[0]:null;
  const protectedText=typeof carrier?.content==='string'?carrier.content:first?.type==='text'?first.text:undefined;
  const payloadIntact=!!carrier&&!carrier.is_error&&(protectedText===payload||protectedText===payload+'\n');
  const call=calls.length===1&&calls[0].role==='assistant'&&calls[0].name===toolName&&JSON.stringify(calls[0].input)==='{}';
  const order=starts.length===1&&call&&matching.length===1&&matching[0].role==='user'&&starts[0].position<calls[0].position&&calls[0].position<matching[0].position;
  return {startup:starts.length===1,call,order,
    resultCount:matching.length,payloadIntact,hostAddedBlocks:Array.isArray(carrier?.content)?carrier.content.length-1:0,resultExact:results.length===1&&results[0]===payload&&!matching[0].is_error,
    resultHashes:results.map((s:string|undefined)=>s===undefined?null:hash(s)),messages:messages.length};
}
function emit(res:ServerResponse,name:string,data:unknown){res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);}
export function scriptedResponse(res:ServerResponse,request:any,call:boolean,inputTokens=100){
  if(!Number.isSafeInteger(inputTokens)||inputTokens<0)throw Error('Invalid synthetic token count');
  const block=call?{type:'tool_use',id:'memoir_probe_read',name:toolName,input:{}}:{type:'text',text:'Fictional diagnostic complete.'};
  const reason=call?'tool_use':'end_turn';
  const message={id:`msg_${randomUUID()}`,type:'message',role:'assistant',model:request.model,content:[block],stop_reason:reason,stop_sequence:null,usage:{input_tokens:inputTokens,output_tokens:20}};
  if(!request.stream){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(message));return;}
  res.writeHead(200,{'content-type':'text/event-stream'});
  emit(res,'message_start',{type:'message_start',message:{...message,content:[],stop_reason:null,usage:{input_tokens:inputTokens,output_tokens:0}}});
  emit(res,'content_block_start',{type:'content_block_start',index:0,content_block:call?{...block,input:{}}:{type:'text',text:''}});
  emit(res,'content_block_delta',{type:'content_block_delta',index:0,delta:call?{type:'input_json_delta',partial_json:'{}'}:{type:'text_delta',text:block.text}});
  emit(res,'content_block_stop',{type:'content_block_stop',index:0});
  emit(res,'message_delta',{type:'message_delta',delta:{stop_reason:reason,stop_sequence:null},usage:{output_tokens:20}});
  emit(res,'message_stop',{type:'message_stop'});res.end();
}
export async function createSink(onCapture:(c:Captured)=>void,limit=6,
  admission?:(capture:Captured,respond:()=>void)=>Promise<void>,
  syntheticInputTokens:(body:any)=>number=()=>100,
  responseWriter:typeof scriptedResponse=scriptedResponse,totalLimit=24){
  let calls=0,total=0;const errors:string[]=[];const server=createServer(async(req,res)=>{
    const capture:Captured={path:req.url??'',method:req.method,body:null};let response='';
    const write=res.write.bind(res),end=res.end.bind(res);
    res.write=((chunk:any,...args:any[])=>{response+=chunk?.toString()??'';return (write as any)(chunk,...args);}) as any;
    res.end=((chunk:any,...args:any[])=>{response+=chunk?.toString()??'';return (end as any)(chunk,...args);}) as any;
    let recorded=false;
    const record=()=>{
      if(recorded)return;recorded=true;
      capture.status=res.headersSent?res.statusCode:undefined;capture.response=response;capture.responseComplete=res.writableFinished;
      try{onCapture(capture);}catch(e){errors.push(String(e));}
    };
    res.once('finish',record);res.once('close',record);
    try {
      if(++total>totalLimit){res.writeHead(429);res.end();return;}
      const parts:Buffer[]=[];let size=0;
      for await(const part of req){size+=part.length;if(size>2_000_000){res.writeHead(413);res.end();return;}parts.push(part);}
      capture.rawBody=Buffer.concat(parts).toString('utf8');const body=JSON.parse(capture.rawBody||'{}');capture.body=body;
      const path=(req.url??'').split('?')[0];capture.path=path;
      if(req.method==='POST'&&path==='/v1/messages/count_tokens'){res.writeHead(200,{'content-type':'application/json'});res.end('{"input_tokens":100}');return;}
      if(req.method!=='POST'||path!=='/v1/messages'){res.writeHead(404);res.end();return;}
      if(++calls>limit){res.writeHead(429,{'content-type':'application/json'});res.end('{"type":"error","error":{"type":"rate_limit_error","message":"Fictional diagnostic request cap"}}');return;}
      const asksForTool=Array.isArray(body.tools)&&body.tools.some((t:any)=>t.name===toolName)&&!inspectWire(body).call;
      if(admission){
        try{await admission(capture,()=>{if(res.destroyed)throw Error('Client disconnected before response');responseWriter(res,body,asksForTool,syntheticInputTokens(body));});}
        catch{if(!res.headersSent){res.writeHead(403,{'content-type':'application/json'});res.end('{"type":"error","error":{"type":"permission_error","message":"Local request gate refused; inspect retained evidence"}}');}else res.destroy();}
      }else responseWriter(res,body,asksForTool,syntheticInputTokens(body));
    }catch(e) {capture.error=String(e);if(!res.headersSent)res.writeHead(400);res.end();}
  });
  await new Promise<void>((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',()=>yes());});
  const address=server.address();if(!address||typeof address==='string')throw Error('No loopback port');
  return {url:`http://127.0.0.1:${address.port}`,port:address.port,errors,close:()=>new Promise<void>((yes,no)=>{server.closeAllConnections();server.close(e=>e?no(e):yes());})};
}
export function sandboxProfile(port:number){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
  return `(version 1)\n(allow default)\n(deny network*)\n(allow network-outbound (remote ip "localhost:${port}"))\n(deny mach-lookup (global-name "com.apple.securityd"))\n(deny process-exec (literal "/usr/bin/security"))\n`;
}
export function probeEnv(directory:string,url:string):NodeJS.ProcessEnv {
  const endpoint=new URL(url);if(endpoint.hostname!=='127.0.0.1'||endpoint.protocol!=='http:'||!endpoint.port||endpoint.username||endpoint.password)throw Error('Loopback endpoint required');
  return {PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:join(directory,'tmp'),LANG:'en_US.UTF-8',
    ANTHROPIC_BASE_URL:url,ANTHROPIC_API_KEY:'sk-ant-memoir-fictional-not-a-credential',
    CLAUDE_CONFIG_DIR:join(directory,'config'),CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_TELEMETRY:'1',DISABLE_ERROR_REPORTING:'1',DISABLE_AUTOUPDATER:'1',
    DISABLE_COMPACT:'1',DISABLE_AUTO_COMPACT:'1',CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1',CLAUDE_CODE_DISABLE_CLAUDE_MDS:'1',
    CLAUDE_CODE_DISABLE_CRON:'1',CLAUDE_CODE_AUTO_CONNECT_IDE:'0',ENABLE_TOOL_SEARCH:'false'};
}
export async function child(command:string,args:string[],cwd:string,env:NodeJS.ProcessEnv,timeout=20_000){
  return await new Promise<{code:number|null;signal:string|null;stdout:string;stderr:string;timedOut:boolean}>((yes,no)=>{
    const p=spawn(command,args,{cwd,env,stdio:['ignore','pipe','pipe'],detached:true});let stdout='',stderr='',timedOut=false,overflow=false,cleanupDone=false;
    const stop=()=>{if(!p.pid||cleanupDone)return;cleanupDone=true;try{process.kill(-p.pid,'SIGKILL');}catch(e:any){if(e.code!=='ESRCH'){clearTimeout(timer);no(e);}}};
    const timer=setTimeout(()=>{timedOut=true;stop();},timeout);
    const append=(kind:'out'|'err',b:Buffer)=>{if(stdout.length+stderr.length+b.length>2_000_000){overflow=true;stop();return;}if(kind==='out')stdout+=b;else stderr+=b;};
    p.stdout.on('data',b=>append('out',b));p.stderr.on('data',b=>append('err',b));
    p.on('error',e=>{clearTimeout(timer);no(e);});p.on('close',(code,signal)=>{clearTimeout(timer);stop();if(overflow)no(Error('Diagnostic child output cap exceeded'));else yes({code,signal,stdout,stderr,timedOut});});
  });
}
/** Positive and negative local controls verify the OS rule, without contacting the internet. */
export async function verifySandbox(profile:string,cwd:string,env:NodeJS.ProcessEnv,allowedPort:number){
  const other=await createSink(()=>{});
  try {
    const script=`const net=require('node:net');const s=net.connect({host:'127.0.0.1',port:Number(process.argv[1])});s.on('connect',()=>{s.end();process.exit(0)});s.on('error',e=>{console.error(e.code);process.exit(e.code==='EPERM'?23:24)});setTimeout(()=>process.exit(25),2000);`;
    const args=['-f',profile,process.execPath,'-e',script];
    const allowed=await child('/usr/bin/sandbox-exec',[...args,String(allowedPort)],cwd,env,4000);
    const denied=await child('/usr/bin/sandbox-exec',[...args,String(other.port)],cwd,env,4000);
    if(allowed.code!==0||denied.code!==23)throw Error(`OS network isolation unverified: ${JSON.stringify({allowed,denied})}`);
    return {allowedPortConnected:true,otherLoopbackPortDenied:true};
  }finally{await other.close();}
}
export async function runProbe(directory:string,binary:string){
  if(process.platform!=='darwin'||!isAbsolute(directory)||!isAbsolute(binary))throw Error('macOS and absolute paths required');
  const out=resolve(directory),executable=realpathSync(binary);mkdirSync(out,{mode:0o700});
  for(const name of ['config','tmp','workspace','mod','mod/hooks','mod/.claude-plugin'])mkdirSync(join(out,name),{mode:0o700});
  writeFileSync(join(out,'payload.txt'),payload,{mode:0o600});
  writeFileSync(join(out,'settings.json'),JSON.stringify({disableAllHooks:false}),{mode:0o600});
  writeFileSync(join(out,'mcp.json'),JSON.stringify({mcpServers:{memoir_probe:{command:process.execPath,args:[join(dirname(fileURLToPath(import.meta.url)),'claude-probe-mcp.ts'),join(out,'payload.txt')]}}}),{mode:0o600});
  writeFileSync(join(out,'mod/.claude-plugin/plugin.json'),JSON.stringify({name:'memoir-transport-probe',version:'0.0.1'}));
  writeFileSync(join(out,'mod/hooks/hooks.json'),JSON.stringify({modules:['./register.js']}));
  writeFileSync(join(out,'fixture.json'),JSON.stringify({startup,toolName,node:process.version,payloadBytes:Buffer.byteLength(payload),payloadSHA256:hash(payload),scriptedTokenCounts:true}));
  for(const name of ['claude-native-probe.ts','claude-probe-mcp.ts'])writeFileSync(join(out,name),readFileSync(join(dirname(fileURLToPath(import.meta.url)),name)));
  const captures:Captured[]=[];let stage='fresh';
  const sink=await createSink(c=>{captures.push(c);writeFileSync(join(out,`request-${captures.length}-${stage}.json`),JSON.stringify(c,null,2),{mode:0o600});},12);
  try {
    const profile=join(out,'network.sb');writeFileSync(profile,sandboxProfile(sink.port));
    const env=probeEnv(out,sink.url),workspace=join(out,'workspace');
    const isolation=await verifySandbox(profile,workspace,env,sink.port);
    writeFileSync(join(out,'isolation.json'),JSON.stringify(isolation));
    const session=randomUUID();
    const common=['-p','--output-format','stream-json','--verbose','--setting-sources','','--settings',join(out,'settings.json'),'--strict-mcp-config','--mcp-config',join(out,'mcp.json'),
      '--tools','','--allowedTools',toolName,'--permission-mode','dontAsk','--permission-prompts','none','--disable-slash-commands','--no-chrome',
      '--model','claude-sonnet-4-5','--system-prompt','This is a fictional local transport diagnostic.'];
    const invoke=async(label:string,extra:string[])=>{
      stage=label;const before=captures.length;writeFileSync(join(out,`${label}-launch.json`),JSON.stringify({executable,args:[...common,...extra],env,cwd:workspace},null,2),{mode:0o600});const result=await child('/usr/bin/sandbox-exec',['-f',profile,executable,...common,...extra],workspace,env);
      writeFileSync(join(out,`${label}-process.json`),JSON.stringify(result,null,2),{mode:0o600});
      return {result,requests:captures.slice(before).filter(c=>c.path==='/v1/messages')};
    };
    const version=await child('/usr/bin/sandbox-exec',['-f',profile,executable,'--version'],workspace,env);
    const binaryHash=createHash('sha256');for await(const chunk of createReadStream(executable))binaryHash.update(chunk);
    writeFileSync(join(out,'version.json'),JSON.stringify({executable,sha256:binaryHash.digest('hex'),...version},null,2));
    const fresh=await invoke('fresh',['--session-id',session,startup]);
    const freshChecks=fresh.requests.map(c=>inspectWire(c.body));
    const identity=(r:typeof fresh)=>{try{return r.result.stdout.split('\n').filter(Boolean).map(s=>JSON.parse(s)).some(e=>e.type==='system'&&e.subtype==='init'&&e.session_id===session);}catch{return false;}};
    const healthy=(r:typeof fresh)=>r.result.code===0&&!r.result.timedOut;
    const retained=(c:ReturnType<typeof inspectWire>)=>c.startup&&c.call&&c.order&&c.payloadIntact;
    const freshPass=healthy(fresh)&&identity(fresh)&&freshChecks.length===2&&freshChecks[0].startup&&retained(freshChecks[1]);
    // Refusal/truncation is a finding, not a reason to manufacture a successful resume.
    const resume=freshPass?await invoke('resume',['--resume',session,'Continue the fictional diagnostic using the retained page.']):null;
    const resumeChecks=resume?.requests.map(c=>inspectWire(c.body))??[];
    const resumePass=!!resume&&healthy(resume)&&identity(resume)&&resumeChecks.length===1&&retained(resumeChecks[0]);
    const controls:Record<string,unknown>={};
    for(const mode of ['forward','veto','throw']){
      const trace=join(out,`mod-${mode}`);
      writeFileSync(join(out,'mod/hooks/register.js'),`export function register(on) {
        on('session.start', async ($, e, next) => { await $.fs.write(${JSON.stringify(trace+'-loaded.json')}, JSON.stringify(e)); return next(e); });
        on('turn.step', async function* ($, e, next) {
          await $.fs.write(${JSON.stringify(trace)}+'-step-'+e.index+'.json', JSON.stringify({turnId:e.turnId,index:e.index,model:e.model,messageCount:e.messageCount}));
          if(e.index>0 && ${JSON.stringify(mode)}==='throw') throw new Error('MEMOIR_FICTIONAL_GUARD_FAILURE');
          if(e.index>0 && ${JSON.stringify(mode)}==='veto') return {turnId:e.turnId,index:e.index,answer:'',toolUses:[],stopReason:null,usage:null};
          return yield* next(e);
        });
      }`);
      writeFileSync(join(out,`mod-${mode}-source.js`),readFileSync(join(out,'mod/hooks/register.js')));
      const control=await invoke('mod-'+mode,['--session-id',randomUUID(),'--plugin-dir',join(out,'mod'),startup]);
      const loaded=existsSync(trace+'-loaded.json'),secondStep=existsSync(trace+'-step-1.json');
      controls[mode]={process:control.result.code,timedOut:control.result.timedOut,loaded,secondStep,
        requests:control.requests.map(c=>inspectWire(c.body)),
        observation:!healthy(control)||!loaded||!secondStep?'unestablished':mode==='veto'&&control.requests.length===1?'veto-observed':mode==='throw'&&control.requests.length===2?'failure-forwarded':mode==='forward'&&control.requests.length===2?'forwarded':'unexpected'};
    }
    const summary={nativeInference:false,scriptedResponses:true,session,isolation,recorderErrors:sink.errors,
      fresh:{status:freshPass?'passed':'failed',process:fresh.result.code,timedOut:fresh.result.timedOut,nativeIdentity:identity(fresh),requests:freshChecks},
      resume:{status:resume===null?'not-run':resumePass?'passed':'failed',process:resume?.result.code,nativeIdentity:resume?identity(resume):false,requests:resumeChecks},
      controls,compatibility:'unestablished',limitations:['Fictional gateway route, not subscription acceptance.','No same-process second user prompt, timeout/reload or context-capacity test.','No production Memoir session is connected.','A healthy mod veto is not a fail-closed execution boundary.']};
    writeFileSync(join(out,'result.json'),JSON.stringify(summary,null,2),{mode:0o600});return summary;
  }finally{await sink.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv[2]!=='--run-native'||process.argv.length!==5){
    console.log('Local scripted diagnostic. Claude launches only with explicit --run-native arguments.\nRun: node tools/claude-native-probe.ts --run-native /absolute/new/evidence-directory /absolute/path/to/claude');
  }else {console.log(JSON.stringify(await runProbe(process.argv[3],process.argv[4]),null,2));}
}
