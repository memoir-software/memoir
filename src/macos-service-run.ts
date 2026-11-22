/** Fixed roles only. launchd renews a successful duration window; failures hold. */
import {spawn} from 'node:child_process';
import {mkdirSync,rmdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {MemoirError} from './store.ts';
import {localProcess,exitStatus} from './local-process.ts';
import {lifecycle,loadService,roles,saveLifecycle,type Role,type ServiceConfig} from './macos-service.ts';
import {serviceArguments,serviceFileEnvironment} from './local-service-config.ts';

export function processorOutcome(result:{reason:string;errors:unknown[]},stopping:boolean){
  if(exitStatus(result)===0&&result.reason==='duration_limit')return {state:'ready' as const,reason:'duration_limit',exit:1};
  if(stopping&&exitStatus(result)===0&&result.reason==='operator_stop')return {state:'ready' as const,reason:'operator_stop',exit:0};
  return {state:'held' as const,reason:exitStatus(result)===20?'processor_hold':'unexpected_exit',exit:0};
}
function environment(config:ServiceConfig){
  // Do not inherit shell/provider overrides or arbitrary launchctl environment.
  const env:NodeJS.ProcessEnv={HOME:process.env.HOME,PATH:'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:process.env.TMPDIR};
  Object.assign(env,serviceFileEnvironment(config));
  return env;
}
export async function runService(directory:string,role:Role){
  if(!roles.includes(role))throw Error('service_role');
  const prior=lifecycle(directory,role);
  if(prior.state!=='ready'){console.error(`Memoir ${role} held: ${prior.state}/${prior.reason}. Review before rearm.`);return 0;}
  const lock=join(directory,`${role}.lock`);mkdirSync(lock,{mode:0o700});
  let stopping=false,child:ReturnType<typeof spawn>|undefined;
  const stop=()=>{stopping=true;child?.kill('SIGTERM');};
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
  try{
    saveLifecycle(directory,role,{state:'running',reason:'admitted',pid:process.pid});
    const config=loadService(directory,role),env=environment(config);
    let outcome:{state:'ready'|'held';reason:string;exit:number};
    if(role==='processor'){
      for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,env);
      const args=serviceArguments(config,role).slice(1);
      outcome=processorOutcome(await localProcess(args),stopping);
    }else{
      const args=serviceArguments(config,role);
      child=spawn(config.node,args,{env,stdio:'inherit',detached:false});
      const result=await new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolve,reject)=>{child!.once('error',reject);child!.once('close',(code,signal)=>resolve({code,signal}));});
      outcome=stopping&&(result.code===0||result.signal==='SIGTERM')?{state:'ready',reason:'operator_stop',exit:0}:{state:'held',reason:'reader_exit',exit:0};
    }
    saveLifecycle(directory,role,{state:outcome.state,reason:outcome.reason,pid:0});return outcome.exit;
  }catch(error){
    const reason=error instanceof MemoirError&&/^[a-z0-9_]{1,64}$/.test(error.code)?error.code:'failure';
    saveLifecycle(directory,role,{state:'held',reason,pid:0});console.error(`Memoir ${role} held: ${reason}. Inspect private logs and retained instance evidence.`);return 0;
  }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);rmdirSync(lock);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [directory,role]=process.argv.slice(2);
  Promise.resolve().then(()=>{if(process.argv.length!==4)throw Error();return runService(directory,role as Role);})
    .then(code=>{process.exitCode=code;},()=>{console.error('Memoir service held: missing, invalid or unfinished service state. Inspect before rearm.');process.exitCode=0;})
    // localProcess has closed and released ownership; bound stray provider handles.
    .finally(()=>setTimeout(()=>process.exit(),1000).unref());
}
