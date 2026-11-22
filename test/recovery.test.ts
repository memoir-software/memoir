import test from 'node:test';
import assert from 'node:assert/strict';
import type {Dispatcher} from '../src/dispatcher.ts';
import {setup,runWorker,sendMemory,fixtureScribe,dispatcher} from './helpers.ts';
import {foundingText,limits,recoveryStream} from './recovery-fixture.ts';

function fixture(){
 const x=setup();const request={request:sendMemory(x.e,x.s.token,'Clarify the introduction from the supplied founding statement.',{source:{title:'Fixture founding statement',content:foundingText}}).batch};
 const task=fixtureScribe(x.e,x.m.memoir,{assignment:'Clarify the founding introduction and answer the original.',batch:request.request},'task');
 return {...x,task:task.task,request:request.request};
}
function assertPublished(x:ReturnType<typeof fixture>){
 const publications=x.e.store.list('publication',{parent:x.task});assert.equal(publications.length,1);
 assert.match(x.e.page(x.m.index).body,/Equipment notes retain the conditions/);
 assert.deepEqual(publications[0].data.sources,[x.e.store.get(x.request)!.data.sources[0]]);
}
function assertFinished(x:ReturnType<typeof fixture>,session:string){
 const {e}=x;assert.equal(e.tasks.status(x.task).state,'finished');
 const sessions=e.store.list('session',{parent:x.task});assert.equal(sessions.length,1);assert.equal(sessions[0].id,session);
 const runs=e.store.list('runner',{parent:x.task});assert.equal(runs.length,1);assert.equal(runs[0].data.session,session);
 assertPublished(x);assert.equal(e.store.get(x.request)!.state,'replied');
 assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='reply'").get(x.task)!.n,1);
 assert.equal(e.store.list('task').length,1,'No replacement task or requeued report.');
}
test('resource restoration wakes a paused worker once, without idle polling or replacing its session',async()=>{
 const x=fixture();const {e}=x;let supervisor:Dispatcher|undefined;
 try{
  let injected=0;const publish=e.publish.bind(e);e.publish=(...args)=>{const result=publish(...args);assertPublished(x);injected++;e.setResource('simulation',false);return result;};
  const first=await runWorker(e,x.task,{...limits,stream:recoveryStream()});assert.equal(injected,1);assertPublished(x);assert.equal(first.state,'paused');assert.equal(first.reason,'resource_pause');assert.equal(first.calls,7);
  const session=e.tasks.status(x.task).session;assert.ok(session);let resumes=0;
  supervisor=dispatcher(e,undefined,async(task,run)=>{resumes++;return runWorker(e,task,{...limits,resumeRun:run,stream:recoveryStream()});},(_run,error)=>{throw error;});
  await supervisor.reconcile();assert.equal(resumes,0);
  const reads=e.store.reads,writes=e.store.writes;
  await new Promise(resolve=>setImmediate(resolve));assert.equal(e.store.reads,reads);assert.equal(e.store.writes,writes);
  e.publish=publish;e.setResource('simulation',true);e.setResource('simulation',true);await supervisor.idle();
  assert.equal(resumes,1);assertFinished(x,session);
  await supervisor.reconcile();await supervisor.idle();assert.equal(resumes,1);
  assert.equal(e.store.get(first.run)!.data.session,session);assert.equal(e.store.list('publication').length,1);
 }finally{supervisor?.dispose();e.close();}
});

test('a funding notification resumes the same admitted session after actual pool exhaustion',async()=>{
 const x=fixture();const {e}=x;let supervisor:Dispatcher|undefined;
 try{
  let injected=0;const publish=e.publish.bind(e);e.publish=(...args)=>{const result=publish(...args);assertPublished(x);injected++;e.funding.recordUsage(x.task,'fixture-drain',e.store.get(`budget:${x.m.memoir}`)!.data.balance);return result;};
  const first=await runWorker(e,x.task,{...limits,stream:recoveryStream()});assert.equal(injected,1);assertPublished(x);assert.equal(e.store.get(`budget:${x.m.memoir}`)!.data.balance,0);assert.equal(first.state,'paused');assert.equal(first.reason,'resource_pause');assert.equal(first.calls,7);
  const session=e.tasks.status(x.task).session;assert.ok(session);let resumed=0;
  supervisor=dispatcher(e,undefined,async(task,run)=>{resumed++;return runWorker(e,task,{...limits,resumeRun:run,stream:recoveryStream()});},(_run,error)=>{throw error;});
  await supervisor.reconcile();assert.equal(resumed,0);
  e.publish=publish;e.fund(x.m.memoir,1000,'topup');await supervisor.idle();
  assert.equal(resumed,1);assertFinished(x,session);assert.equal(e.store.get(first.run)!.data.session,session);
  await supervisor.reconcile();await supervisor.idle();assert.equal(resumed,1);
  assert.equal(e.store.list('publication').length,1);
 }finally{supervisor?.dispose();e.close();}
});

test('an active process cannot be stolen by a second runner',async()=>{
 const x=fixture();const {e}=x;
 let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
 const stream=recoveryStream();let first=true;
 const running=runWorker(e,x.task,{...limits,stream:async(...args)=>{if(first){first=false;await held;}return stream(args[0],args[1],args[2]);}});
 await new Promise(resolve=>setImmediate(resolve));
 try{
  const run=e.store.list('runner')[0];
  await assert.rejects(runWorker(e,x.task,{...limits,resumeRun:run.id,stream:recoveryStream()}),/runner_busy/);
 }finally{release();}
 try{const result=await running;assert.equal(result.state,'finished');assertFinished(x,e.store.get(result.run)!.data.session);assert.equal(e.store.list('publication').length,1);}finally{e.close();}
});

test('resource return while a pause is settling cannot strand the paused run',async()=>{
 const x=fixture();const {e}=x;let supervisor:Dispatcher|undefined;
 try{
  let injected=0;const publish=e.publish.bind(e);e.publish=(...args)=>{const result=publish(...args);assertPublished(x);injected++;e.setResource('simulation',false);return result;};
  const before=e.funding.beforeCall.bind(e.funding);let restored=false;
  e.funding.beforeCall=task=>{try{return before(task);}catch(error){
   if(!restored){restored=true;queueMicrotask(()=>e.setResource('simulation',true));}throw error;
  }};
  let resumes=0;
  supervisor=dispatcher(e,undefined,async(task,run)=>{resumes++;return runWorker(e,task,{...limits,resumeRun:run,stream:recoveryStream()});},(_run,error)=>{throw error;});
  const first=await runWorker(e,x.task,{...limits,stream:recoveryStream()});
  assert.equal(injected,1);assert.equal(restored,true);assertPublished(x);assert.equal(first.state,'paused');assert.equal(first.reason,'resource_pause');assert.equal(first.calls,7);await supervisor.idle();
  assert.equal(resumes,1);assertFinished(x,e.store.get(first.run)!.data.session);assert.equal(e.store.list('publication').length,1);
  await supervisor.reconcile();await supervisor.idle();assert.equal(resumes,1);
 }finally{supervisor?.dispose();e.close();}
});
