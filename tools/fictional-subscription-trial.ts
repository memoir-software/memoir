import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import {recordTrialSource} from './trial-source.ts';
import {HostState} from '../src/host-state.ts';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine} from '../src/unit.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {checkFictionalTrial} from './check-fictional-trial.ts';
import {venueSourceText} from '../src/trial-checks.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {RecoveryInspection} from '../src/recovery-inspection.ts';

/** Failed trials must remain inspectable even when ordinary serving stops. */
export function retainTrialResult(e:Engine,directory:string,token:string,memoir:string,task:string,result:Awaited<ReturnType<typeof runConfiguredWorker>>){
 const save=(name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value,null,2)+'\n');
 const report={...result,status:e.tasks.status(task)};
 save('result.json',report);
 if(result.state!=='finished'){
  const inspector=new RecoveryInspection(e.store.db.location()!);
  try{
   save('failure-task.json',inspector.task(task));
   save('failure-incidents.json',e.store.list('incident',{parent:task}).map(incident=>inspector.evidence(incident.id)));
  }finally{inspector.close();}
  save('acceptance.json',{passed:false,checks:{finished:false},reason:result.reason??result.state,scope:'The worker did not finish; no successful publication or model-quality claim.'});
  return false;
 }
 const memory=e.exportMemoir(token,memoir),taskRecord=fixtureTaskInspection(e,task);
 save('memory.json',memory);save('task.json',taskRecord);
 save('feedback.json',taskRecord.events!.filter(event=>event.type==='test_feedback'));
 save('result.json',{...report,pages:memory.pages.map(p=>({id:p.id,markdown:p.markdown}))});
 return checkFictionalTrial(directory).passed;
}

export async function fictionalSubscriptionTrial(privateStateRoot:string,output:string,configPath?:string,mode:'prepare'|'run'='run'){
if(!privateStateRoot||!output)throw new Error('Supply the private Memoir state root, a new evidence directory, and optionally a runtime config file.');
const runtime=loadRuntimeConfig(configPath??new URL('../runtime.json',import.meta.url));
const selection=runtime.workloads.scribe;
const directory=resolve(output);mkdirSync(directory,{recursive:false,mode:0o700});
 recordTrialSource(directory,new URL(import.meta.url));
const resources=new HostState(join(directory,'resources.sqlite'));
const {engine:e,unit}=createUnitEngine(join(directory,'unit'),'Fictional print workshop','found');
e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
try{
 const m={memoir:unit.memoir,index:unit.ordinary.root};
 const account=e.createCredential(m.memoir,'Fictional contributor','owner');e.fund(m.memoir,100000,'fund');
 const session=e.contexts.open(account.token,'fictional-contributor');
 for(const page of e.preparationStatus(session.token,session.entry))if(!page.delivered)e.read(session.token,page.id);
 e.unsent.source(session.token,m.memoir,{title:'Fictional venue instructions dated 2026-10-06',content:venueSourceText},'source');
 e.unsent.add(session.token,m.memoir,{kind:'report',text:'Retain the delivery deadline for the exhibition.'},'request');
 const sent=e.store.get(e.unsent.send(session.token,m.memoir,'send').batches[0].batch)!,source={source:sent.data.sources[0]},request={request:sent.id};
 const task=fixtureScribe(e,m.memoir,{assignment:'Preserve the supplied fictional venue instructions and answer the contributor.',batch:request.request,required:['sys_testing']},'trial');
 const config={maxCalls:32,testMode:true};
 writeFileSync(join(directory,'runtime.json'),JSON.stringify(runtime,null,2));
 const manifest={fixture:'fictional-venue-real-pi-v3',task:task.task,request:request.request,source:source.source,memoir:m.memoir,index:m.index,...config,...selection,workload:'scribe',accounting:'synthetic test units, not actual provider charges',personalMemoryUsed:false};
 writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest,null,2));
 console.log(JSON.stringify({prepared:true,task:task.task,model:selection.model,maxCalls:config.maxCalls}));
 if(mode==='prepare')return true;
 const connections=localConnections(runtime,resolve(privateStateRoot),builtinModels());
 const result=await runConfiguredWorker(e,task.task,runtime,connections,inference=>{
  // Use the current context policy within this connection's resolved capacity,
  // rather than a stale small ceiling that can no longer admit startup.
  const contextCeiling=Math.min(400_000,inference.model.contextWindow),responseReserve=Math.min(4096,Math.floor(contextCeiling/10));
  writeFileSync(join(directory,'manifest.json'),JSON.stringify({...manifest,contextCeiling,responseReserve},null,2));
  return {...config,contextCeiling,responseReserve,durable:{storageDir:join(directory,'durable'),lostRequestCharge:1},charge:message=>message.stopReason==='error'||message.stopReason==='aborted'?null:1};
 });
 const passed=retainTrialResult(e,directory,session.token,m.memoir,task.task,result);
 console.log(JSON.stringify({passed,...result}));return passed;
}catch(error){
 writeFileSync(join(directory,'failure.json'),JSON.stringify({message:String(error),stack:error instanceof Error?error.stack:null},null,2));throw error;
}finally{e.close();resources.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,privateStateRoot,output,configPath]=process.argv.slice(2);
 if(mode!=='prepare'&&mode!=='run')throw new Error('Supply prepare|run before the private state root and evidence directory.');
 if(!await fictionalSubscriptionTrial(privateStateRoot,output,configPath,mode))process.exitCode=1;
}
