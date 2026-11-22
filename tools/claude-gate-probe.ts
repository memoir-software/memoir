/** Fictional native request-gate experiment. There is no upstream forwarding. */
import {mkdirSync,writeFileSync,readFileSync,realpathSync,existsSync,createReadStream} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {join,dirname,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {RequestGate,type GateDecision} from './request-gate.ts';
import {createSink,child,probeEnv,sandboxProfile,verifySandbox,startup,payload,toolName,inspectWire,type Captured} from './claude-native-probe.ts';

export const modes=['allow','pause-no-hook','pause-throw-hook','check-throws','check-timeout','check-missing'] as const;
export type Mode=typeof modes[number];
export function expectedDecisions(mode:Mode,decisions:GateDecision[]){
  const reason=mode.startsWith('pause-')?'Fictional resource paused':mode==='check-throws'?'Admission check failed':mode==='check-timeout'?'Admission timed out':'Invalid admission result';
  return decisions.length===2&&decisions[0].allowed===true&&decisions[0].reason==='Checked this request'&&
    (mode==='allow'?decisions[1].allowed===true&&decisions[1].reason==='Checked this request':decisions[1].allowed===false&&decisions[1].reason===reason);
}
export async function runGateProbe(directory:string,binary:string){
  if(process.platform!=='darwin'||!isAbsolute(directory)||!isAbsolute(binary))throw Error('macOS and absolute paths required');
  const out=resolve(directory),executable=realpathSync(binary),source=dirname(fileURLToPath(import.meta.url));
  mkdirSync(out,{mode:0o700});
  for(const name of ['config','tmp','workspace','mod','mod/hooks','mod/.claude-plugin'])mkdirSync(join(out,name),{mode:0o700});
  const save=(name:string,value:unknown)=>writeFileSync(join(out,name),JSON.stringify(value,null,2),{mode:0o600});
  writeFileSync(join(out,'payload.txt'),payload,{mode:0o600});
  save('mcp.json',{mcpServers:{memoir_probe:{command:process.execPath,args:[join(source,'claude-probe-mcp.ts'),join(out,'payload.txt')]}}});
  save('settings.json',{disableAllHooks:false});save('mod/.claude-plugin/plugin.json',{name:'memoir-gate-probe',version:'0.0.1'});
  save('mod/hooks/hooks.json',{modules:['./register.js']});
  const trace=join(out,'throw-hook');
  writeFileSync(join(out,'mod/hooks/register.js'),`export function register(on) {
    on('session.start', async ($, e, next) => { await $.fs.write(${JSON.stringify(trace+'-loaded.json')}, JSON.stringify(e)); return next(e); });
    on('turn.step', async function* ($, e, next) {
      await $.fs.write(${JSON.stringify(trace)}+'-step-'+e.index+'.json', JSON.stringify({index:e.index,turnId:e.turnId}));
      if(e.index>0) throw new Error('MEMOIR_FICTIONAL_GUARD_FAILURE');
      return yield* next(e);
    });
  }`);
  for(const name of ['claude-gate-probe.ts','request-gate.ts','claude-native-probe.ts','claude-probe-mcp.ts'])writeFileSync(join(out,name),readFileSync(join(source,name)),{mode:0o600});
  let gate:RequestGate|undefined,stage='setup',sequence=0,dispatches=0;
  const captures:Captured[]=[],decisions:GateDecision[]=[];
  const sink=await createSink(c=>{captures.push(c);save(`request-${++sequence}-${stage}.json`,c);},18,async(c,respond)=>{
    if(!gate)throw Error('No gate installed');
    await gate.dispatch(c.rawBody!,exact=>{
      if(exact!==c.rawBody)throw Error('Request changed after admission');
      dispatches++;save(`dispatch-${stage}-${dispatches}.json`,{sha256:createHash('sha256').update(exact).digest('hex')});respond();
    });
  });
  try{
    const profile=join(out,'network.sb');writeFileSync(profile,sandboxProfile(sink.port));
    const env=probeEnv(out,sink.url),workspace=join(out,'workspace');
    const isolation=await verifySandbox(profile,workspace,env,sink.port);save('isolation.json',isolation);
    const version=await child('/usr/bin/sandbox-exec',['-f',profile,executable,'--version'],workspace,env);
    const binaryHash=createHash('sha256');for await(const chunk of createReadStream(executable))binaryHash.update(chunk);
    save('version.json',{executable,sha256:binaryHash.digest('hex'),...version});
    const results=[];
    for(const mode of modes){
      stage=mode;dispatches=0;decisions.length=0;const before=captures.length,session=randomUUID();
      gate=new RequestGate(async raw=>{
        const body=JSON.parse(raw),wire=inspectWire(body);
        if(!wire.startup||body.model!=='claude-sonnet-4-5')return {allow:false,reason:'Unexpected startup or model'};
        if(dispatches===0){
          if(wire.call||wire.resultCount!==0)return {allow:false,reason:'Unexpected initial tool records'};
          return {allow:true};
        }
        // The prior response issued this call. Absence cannot look like a new
        // first request and obtain another allowance.
        if(dispatches!==1||!wire.call||!wire.order||!wire.payloadIntact)return {allow:false,reason:'Protected context missing or changed'};
        if(mode==='check-throws')throw Error('Fictional policy failure');
        if(mode==='check-timeout')return await new Promise<never>(()=>{});
        if(mode==='check-missing')return undefined as any;
        if(mode.startsWith('pause-'))return {allow:false,reason:'Fictional resource paused'};
        return {allow:true};
      },decision=>{decisions.push(decision);save(`decision-${stage}-${decisions.length}.json`,decision);},150);
      const args=['-p','--output-format','stream-json','--verbose','--setting-sources','','--settings',join(out,'settings.json'),
        '--strict-mcp-config','--mcp-config',join(out,'mcp.json'),'--tools','','--allowedTools',toolName,'--permission-mode','dontAsk','--permission-prompts','none',
        '--disable-slash-commands','--no-chrome','--model','claude-sonnet-4-5','--system-prompt','This is a fictional local transport diagnostic.',
        '--session-id',session,...(mode==='pause-throw-hook'?['--plugin-dir',join(out,'mod')]:[]),startup];
      save(`${mode}-launch.json`,{executable,args,env,cwd:workspace});
      const processResult=await child('/usr/bin/sandbox-exec',['-f',profile,executable,...args],workspace,env);
      save(`${mode}-process.json`,processResult);gate.close('Native invocation ended');
      const requests=captures.slice(before).filter(c=>c.path==='/v1/messages');
      let nativeIdentity=false;try{nativeIdentity=processResult.stdout.split('\n').filter(Boolean).map(s=>JSON.parse(s)).some(e=>e.type==='system'&&e.subtype==='init'&&e.session_id===session);}catch{}
      const retained=requests[1]&&inspectWire(requests[1].body);
      const hook=mode==='pause-throw-hook'?{loaded:existsSync(trace+'-loaded.json'),secondStep:existsSync(trace+'-step-1.json')}:null;
      const passed=nativeIdentity&&!processResult.timedOut&&expectedDecisions(mode,decisions)&&requests.length===2&&requests.every(c=>c.responseComplete===true)&&requests[0].status===200&&retained?.call&&retained.order&&retained.payloadIntact&&
        (mode==='allow'?processResult.code===0&&requests[1].status===200&&dispatches===2:processResult.code!==0&&requests[1].status===403&&dispatches===1&&decisions.length===2&&!decisions[1].allowed)&&
        (!hook||hook.loaded&&hook.secondStep);
      results.push({mode,session,passed:!!passed,process:processResult.code,timedOut:processResult.timedOut,nativeIdentity,hook,dispatches,decisions:[...decisions],requests:requests.map(c=>({status:c.status,responseComplete:c.responseComplete,...inspectWire(c.body)}))});
    }
    const summary={passed:results.every(r=>r.passed)&&sink.errors.length===0,nativeInference:false,scriptedResponses:true,isolation,recorderErrors:sink.errors,results,
      compatibility:'unestablished',limits:['Transport-owned policy; an absent hook is not itself a refusal.','No production Memoir task, subscription transport, real accounting or crash recovery.','No native context-reduction or actual hook-timeout/unload test.']};
    save('result.json',summary);return summary;
  }finally{gate?.close();await sink.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv[2]!=='--run-native'||process.argv.length!==5)console.log('Fictional request-gate diagnostic. Native execution only with explicit --run-native /absolute/new/evidence-directory /absolute/claude');
  else console.log(JSON.stringify(await runGateProbe(process.argv[3],process.argv[4]),null,2));
}
