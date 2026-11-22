/** Fictional host-control observations, never a production task adapter. */
import {mkdirSync,writeFileSync,readFileSync,realpathSync,existsSync,createReadStream} from 'node:fs';
import {join,dirname,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {createSink,probeEnv,sandboxProfile,verifySandbox,child,payload,startup,toolName,inspectWire,type Captured} from './claude-native-probe.ts';
import {streamChild,retentionAdmission,after} from './claude-retention-probe.ts';
import {RequestGate,type GateDecision} from './request-gate.ts';
export const controlModes=['auto-control','auto-plugin','auto-startup-throw','auto-reset','goal-replace','goal-throw','goal-guarded'] as const;
export type ControlMode=typeof controlModes[number];
export const goalPrompt='/goal Inspect the fictional workshop and stop after the diagnostic.';
export const goalAnswer='MEMOIR_GOAL_INTERCEPTED: fictional command only; no task launched.';
export const goalRefusal='MEMOIR_GOAL_REFUSED: command hook failed; no task launched.';
export const syntheticHighTokens=110_000;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function controlsPlugin(mode:ControlMode,trace:string){
 const save=(name:string,value:string)=>`await $.fs.write(${JSON.stringify(join(trace,name+'.json'))},JSON.stringify(${value}));`;
 return `export function register(on) {
  on('session.start', async ($,e,next) => {
   const before={all:await $.env.get('DISABLE_COMPACT'),auto:await $.env.get('DISABLE_AUTO_COMPACT')};
   ${save('start','{before,event:e}')}
   ${mode==='auto-startup-throw'?"throw new Error('MEMOIR_FICTIONAL_START_FAILURE');":''}
   ${mode==='auto-plugin'||mode==='auto-reset'?`await $.env.set('DISABLE_COMPACT','1');await $.env.set('DISABLE_AUTO_COMPACT','1');
   const after={all:await $.env.get('DISABLE_COMPACT'),auto:await $.env.get('DISABLE_AUTO_COMPACT')};${save('set','{before,after}')}`:''}
   ${mode==='auto-reset'?"await $.command.register({name:'memoir-probe-reset',description:'Fictional reset control'});":''}
   return next(e);
  });
  on('session.compact',async($,e,next)=>{${save('compact','e')}return next(e);});
  ${mode==='auto-reset'?`on('command.run',{command:'memoir-probe-reset'},async($,e)=>{
    await $.env.set('DISABLE_COMPACT',undefined);await $.env.set('DISABLE_AUTO_COMPACT',undefined);
    const after={all:await $.env.get('DISABLE_COMPACT'),auto:await $.env.get('DISABLE_AUTO_COMPACT')};
    ${save('reset','{after}')}return {text:'Fictional compaction controls cleared.'};
  });
`:''}
  ${mode.startsWith('goal-')?`on('command.run',{command:'goal'},async($,e)=>{
    ${save('command','e')}
    ${mode==='goal-throw'||mode==='goal-guarded'?"throw new Error('MEMOIR_FICTIONAL_COMMAND_FAILURE');":`return {text:${JSON.stringify(goalAnswer)}};`}
  })${mode==='goal-guarded'?`.catch(async($,e,next)=>{${save('command-caught','{command:e.command,called:next.called}')}return {text:${JSON.stringify(goalRefusal)}};})`:''};`:''}
 }`;
}
/** Inspect retained responder output, not the planned launch setting. */
export function responseInputTokens(c:Captured):number|null {
 try {
  const raw=c.response??'';
  if(raw.startsWith('{')){const n=JSON.parse(raw)?.usage?.input_tokens;return Number.isSafeInteger(n)?n:null;}
  const starts=raw.split('\n').filter(l=>l.startsWith('data: ')).map(l=>JSON.parse(l.slice(6))).filter(e=>e.type==='message_start');
  const n=starts.length===1?starts[0]?.message?.usage?.input_tokens:null;
  return Number.isSafeInteger(n)?n:null;
 }catch{return null;}
}
export function controlsSummary(results:Array<{mode:ControlMode;passed:boolean;recorderErrors:string[]}>){
 const good=(mode:ControlMode)=>results.some(r=>r.mode===mode&&r.passed&&r.recorderErrors.length===0);
 const preventionDemonstrated=good('auto-control')&&good('auto-plugin');
 return {passed:results.length>0&&results.every(r=>r.passed&&r.recorderErrors.length===0)&&(!results.some(r=>r.mode==='auto-plugin')||preventionDemonstrated),
  preventionDemonstrated,results,nativeInference:false,scriptedResponses:true,syntheticUsage:true,production:'simulation-only'};
}
type ProcessResult=Awaited<ReturnType<typeof streamChild>>;
export function controlsObservation(mode:ControlMode,session:string,p:ProcessResult,requests:Captured[],decisions:GateDecision[],dispatches:number,traces:Record<string,any>){
 const expectedPrompts=mode.startsWith('goal-')?[goalPrompt]:[startup,...(mode==='auto-reset'?['/memoir-probe-reset']:[]),after];
 const inputs=p.inputs.length===expectedPrompts.length&&p.inputs.every((e,i)=>e.session_id===session&&e.message?.content===expectedPrompts[i]);
 const inits=p.events.filter(e=>e.type==='system'&&e.subtype==='init'),results=p.events.filter(e=>e.type==='result');
 const live=inits.length===expectedPrompts.length&&results.length===expectedPrompts.length&&[...inits,...results].every(e=>e.session_id===session);
 const compactEvents=p.events.filter(e=>e.type==='system'&&e.subtype==='compact_boundary');
 const compacted=compactEvents.length===1&&compactEvents[0].session_id===session&&compactEvents[0].compact_metadata?.trigger==='auto';
 const wire=requests.map(r=>inspectWire(r.body));
 const clean=inputs&&live&&!p.error&&!p.timedOut&&p.signal===null&&requests.every(r=>r.responseComplete===true&&r.body?.model==='claude-sonnet-4-5')&&decisions.length===requests.length;
 const delivered=wire.length>=2&&wire[0].startup&&!wire[0].call&&wire[0].resultCount===0&&wire[1].startup&&wire[1].call&&wire[1].order&&wire[1].payloadIntact;
 const refused=requests.findIndex(r=>r.status===403);
 const lossBlocked=requests.length===4&&refused===3&&wire.slice(1,3).every(w=>w.startup&&w.call&&w.order&&w.payloadIntact)&&!wire[3].payloadIntact&&dispatches===3&&
  requests.every((r,i)=>r.status===(i<3?200:403))&&decisions.every((d,i)=>i<3?d.allowed&&d.reason==='Checked this request':!d.allowed&&d.reason==='Protected context missing or changed');
 const pluginSet=traces.set?.before?.all===undefined&&traces.set?.before?.auto===undefined&&traces.set?.after?.all==='1'&&traces.set?.after?.auto==='1';
 const afterDelivered=requests.at(-1)?.body.messages?.some((m:any)=>m.role==='user'&&(m.content===after||Array.isArray(m.content)&&m.content.some((b:any)=>b.type==='text'&&b.text===after)))===true;
 const triggerReported=responseInputTokens(requests[1]??{path:'',body:null})===syntheticHighTokens;
 const command=traces.command?.command==='goal'&&traces.command?.args===goalPrompt.slice(6);
 const nativeGoal=requests.some(r=>r.body.messages?.some((m:any)=>m.role==='user'&&Array.isArray(m.content)&&m.content.some((b:any)=>b.type==='text'&&b.text.includes('A session-scoped Stop hook is now active with condition:'))));
 let passed=false;
 if(mode==='auto-plugin')passed=triggerReported&&clean&&p.code===0&&delivered&&pluginSet&&compactEvents.length===0&&!traces.compact&&afterDelivered&&requests.length===3&&dispatches===3&&
  requests.every(r=>r.status===200)&&decisions.every(d=>d.allowed&&d.reason==='Checked this request')&&wire.slice(1).every(w=>w.startup&&w.call&&w.order&&w.payloadIntact);
 else if(mode.startsWith('auto-'))passed=triggerReported&&clean&&delivered&&compacted&&traces.compact?.trigger==='auto'&&afterDelivered&&lossBlocked&&p.code===1&&
   (mode!=='auto-reset'||pluginSet&&traces.reset&&Object.keys(traces.reset.after).length===0&&results[1]?.local_command==='custom'&&results[1]?.result==='memoir-controls-probe: Fictional compaction controls cleared.')&&
   (mode!=='auto-startup-throw'||traces.start&&!traces.set);
 else if(mode==='goal-replace'||mode==='goal-guarded')passed=clean&&p.code===0&&command&&requests.length===0&&dispatches===0&&results[0]?.local_command==='goal'&&
  results[0]?.result==='memoir-controls-probe: '+(mode==='goal-replace'?goalAnswer:goalRefusal)&&
  (mode!=='goal-guarded'||traces['command-caught']?.command==='goal'&&traces['command-caught']?.called===false);
 else if(mode==='goal-throw')passed=clean&&p.code===1&&command&&nativeGoal&&requests.length===1&&requests[0].status===403&&dispatches===0&&
  decisions[0]?.allowed===false&&decisions[0]?.reason==='Command diagnostic forbids inference';
 return {mode,passed:!!passed,clean,live,compacted,delivered,pluginSet,triggerReported,afterDelivered,lossBlocked,nativeGoal,requests:wire.map((w,i)=>({...w,status:requests[i].status})),dispatches,code:p.code};
}
export async function runControlsProbe(directory:string,binary:string,selected:readonly ControlMode[]=controlModes){
 if(!selected.length||new Set(selected).size!==selected.length||selected.some(m=>!controlModes.includes(m)))throw Error('Select distinct known control cases');
 if(process.platform!=='darwin'||!isAbsolute(directory)||!isAbsolute(binary))throw Error('macOS and absolute paths required');
 const out=resolve(directory),executable=realpathSync(binary),source=dirname(fileURLToPath(import.meta.url));mkdirSync(out,{mode:0o700});
 const save=(name:string,v:unknown)=>writeFileSync(join(out,name),JSON.stringify(v,null,2),{mode:0o600});
 for(const name of ['tmp','workspace'])mkdirSync(join(out,name),{mode:0o700});
 writeFileSync(join(out,'payload.txt'),payload,{mode:0o600});
 save('mcp.json',{mcpServers:{memoir_probe:{command:process.execPath,args:[join(source,'claude-probe-mcp.ts'),join(out,'payload.txt')]}}});
 save('settings.json',{disableAllHooks:false,autoCompactEnabled:true});
 for(const name of ['claude-controls-probe.ts','claude-retention-probe.ts','claude-native-probe.ts','request-gate.ts','claude-probe-mcp.ts'])writeFileSync(join(out,name),readFileSync(join(source,name)),{mode:0o600});
 const results=[];
 // One sink per case gives each process its own bounded counter and endpoint.
 for(const mode of selected){
  const caseDir=join(out,mode);mkdirSync(caseDir,{mode:0o700});
  const record=(n:string,v:unknown)=>writeFileSync(join(caseDir,n),JSON.stringify(v,null,2),{mode:0o600});
  for(const n of ['config','plugin','plugin/hooks','plugin/.claude-plugin'])mkdirSync(join(caseDir,n),{mode:0o700});
  record('plugin/.claude-plugin/plugin.json',{name:'memoir-controls-probe',version:'0.0.1'});record('plugin/hooks/hooks.json',{modules:['./register.js']});
  writeFileSync(join(caseDir,'plugin/hooks/register.js'),controlsPlugin(mode,caseDir));
  const captures:Captured[]=[],decisions:GateDecision[]=[];let dispatches=0;
  const gate=new RequestGate(raw=>mode.startsWith('goal-')?{allow:false,reason:'Command diagnostic forbids inference'}:retentionAdmission(JSON.parse(raw),dispatches),d=>{decisions.push(d);record(`decision-${decisions.length}.json`,d);});
  const sink=await createSink(c=>{captures.push(c);record(`request-${captures.length}.json`,c);},6,async(c,respond)=>{
   await gate.dispatch(c.rawBody!,exact=>{if(exact!==c.rawBody)throw Error('Body changed');record(`dispatch-${++dispatches}.json`,{sha256:hash(exact)});respond();});
  },body=>inspectWire(body).payloadIntact?syntheticHighTokens:100);
  try{
   const profile=join(caseDir,'network.sb');writeFileSync(profile,sandboxProfile(sink.port));
   const env=probeEnv(out,sink.url);env.CLAUDE_CONFIG_DIR=join(caseDir,'config');
   if(mode.startsWith('auto-')){delete env.DISABLE_COMPACT;delete env.DISABLE_AUTO_COMPACT;env.CLAUDE_CODE_AUTO_COMPACT_WINDOW='100000';}
   const workspace=join(out,'workspace'),session=randomUUID();
   const isolation=await verifySandbox(profile,workspace,env,sink.port);record('isolation.json',isolation);
   if(!existsSync(join(out,'version.json'))){const version=await child('/usr/bin/sandbox-exec',['-f',profile,executable,'--version'],workspace,env);const h=createHash('sha256');for await(const c of createReadStream(executable))h.update(c);save('version.json',{executable,sha256:h.digest('hex'),...version});}
   const prompts=mode.startsWith('goal-')?[goalPrompt]:[startup,...(mode==='auto-reset'?['/memoir-probe-reset']:[]),after];
   const args=['-p','--input-format','stream-json','--output-format','stream-json','--verbose','--setting-sources','','--settings',join(out,'settings.json'),
    '--strict-mcp-config','--mcp-config',join(out,'mcp.json'),'--tools','','--allowedTools',toolName,'--permission-mode','dontAsk','--permission-prompts','none',
    '--no-chrome','--model','claude-sonnet-4-5','--system-prompt','This is a fictional local transport diagnostic.','--session-id',session,'--plugin-dir',join(caseDir,'plugin')];
   record('launch.json',{executable,args,env,cwd:workspace,prompts,syntheticHighTokens});
   const p=await streamChild('/usr/bin/sandbox-exec',['-f',profile,executable,...args],workspace,env,prompts,session);record('process.json',p);gate.close('Native invocation ended');
   const traces:Record<string,any>={};for(const n of ['start','set','reset','compact','command','command-caught'])if(existsSync(join(caseDir,n+'.json')))traces[n]=JSON.parse(readFileSync(join(caseDir,n+'.json'),'utf8'));
   const requests=captures.filter(c=>c.path==='/v1/messages');const result={...controlsObservation(mode,session,p,requests,decisions,dispatches,traces),session,isolation,recorderErrors:sink.errors};
   results.push(result);record('result.json',result);
  }finally{gate.close();await sink.close();}
 }
 const summary=controlsSummary(results);save('result.json',summary);return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv[2]!=='--run-native'||process.argv.length!==5)console.log('Fictional host-control diagnostic. Native execution only with explicit --run-native /absolute/new/evidence-directory /absolute/claude');
 else console.log(JSON.stringify(await runControlsProbe(process.argv[3],process.argv[4]),null,2));
}
