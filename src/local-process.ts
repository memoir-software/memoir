/** Private foreground entry point; no daemon, service installation or fallback. */
import {assertNoRemovalMaintenance} from './removal-maintenance.ts';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {memoirOpenAIModels} from './openai-models.ts';
import {anthropicProvider} from '@earendil-works/pi-ai/providers/anthropic';
import {localConnections} from './local-connections.ts';
import {runConfiguredWorker} from './configured-runner.ts';
import {LocalProcessing,type ExecuteWorker} from './local-processing.ts';
import {processingInput} from './local-recovery.ts';
import {fail,MemoirError} from './store.ts';
import {release,version} from './release.ts';
import {loadRemoteWorkerReads} from './remote-worker-client.ts';

/** Exit status of a processor held for the administrator by an instance-wide
 * condition: a startup refusal, an unsettled allocation charge
 * (`needs_attention`) or a spending bound. The server unit restarts every
 * other exit, such as a crash, an error or the end of the admission window
 * (deploy/server-deploy.sh, RestartPreventExitStatus). A task's alarm,
 * fault or held session never ends the processor (D-562): it is reported as a
 * `task_held` line and under the summary's `attention` and `held`. */
export const HELD_EXIT=20;
const held=['needs_attention','call_limit','run_limit','per_run_call_limit','unit_fenced'];
export const exitStatus=(result:{reason:string;errors:unknown[]})=>held.includes(result.reason)?HELD_EXIT:result.errors.length?1:0;
const usage='Usage: node src/local-process.ts drain|watch --unit PRIVATE_UNIT_DIRECTORY PROCESSING.json --host-state EXISTING_PRIVATE_HOST_STATE.sqlite [--test-mode]';
export async function localProcess(args:string[],execute?:ExecuteWorker){
  const testMode=args.at(-1)==='--test-mode';if(testMode)args=args.slice(0,-1);
  const [mode,selection,directory,filename,hostFlag,hostState]=args;
  if(!(['drain','watch'].includes(mode)&&selection==='--unit'&&args.length===6&&hostFlag==='--host-state'))fail('usage',usage);
  if(process.env.MEMOIR_FEEDBACK_CONFIGURATION!==undefined)fail('unit_processing_feedback_unsupported');
  assertNoRemovalMaintenance(resolve(directory,'unit.sqlite'));
  const {config,runtime,privateStateRoot}=processingInput(filename);
  if(!execute){
    const models=memoirOpenAIModels();models.setProvider(anthropicProvider());
    const connections=localConnections(runtime,privateStateRoot,models);
    execute=(engine,task,limits)=>{
      if(process.env.MEMOIR_REMOTE_WORKER_CONNECTIONS&&!engine.remoteReads)loadRemoteWorkerReads(engine,process.env.MEMOIR_REMOTE_WORKER_CONNECTIONS,resolve(directory));
      return runConfiguredWorker(engine,task,runtime,connections,limits);
    };
  }
  const processor=new LocalProcessing(directory,config,execute,{unitHostState:resolve(hostState),testMode,onHold:held=>console.log(JSON.stringify({processing:'task_held',...held}))});
  const stop=()=>processor.stop('operator_stop');
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    console.log(JSON.stringify({processing:'ready',release,version,mode,feedback:testMode?'local_intake':'new_enrollment_disabled',feedbackForwarding:'disabled',resource:config.resource,ordinaryMemoirs:processor.ordinaryMemoirs,parallelTurns:processor.parallelTurns,perMemoirLimit:processor.perMemoirLimit,limits:config.limits,accounting:config.accounting,attention:processor.attention(),...(processor.staleOwner?{staleOwnerCleared:{operation:processor.staleOwner.operation,started:processor.staleOwner.started}}:{})}));
    const result=mode==='watch'?await processor.watch():await processor.drain();
    console.log(JSON.stringify(result,null,2));
    return result;
  }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);await processor.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  localProcess(process.argv.slice(2)).then(result=>{process.exitCode=exitStatus(result);},error=>{
    const code=error instanceof MemoirError?error.code:(error as NodeJS.ErrnoException).code??'processing_failed';
    console.error(JSON.stringify({error:code,message:code==='usage'?usage:'Processing did not complete. Retained work and ownership evidence were preserved; inspect before retrying uncertain work.'}));
    // A busy database is contention with the reading service: restart (#809).
    process.exitCode=error instanceof MemoirError&&error.code!=='memoir_busy'?HELD_EXIT:1;
  }).finally(()=>{
    // Every session is saved and ownership released by now; a provider
    // connection that ignored its abort cannot keep the process alive (#114).
    setTimeout(()=>process.exit(),1000).unref();
  });
}
