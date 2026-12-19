import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,prepare,fixtureScribe,sendReport} from './helpers.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {MemoirError,row} from '../src/store.ts';
import {memoirAvailability,availabilityIncidents,availabilityMemoir,recordAvailabilityIncident,requireProcessing,recordUnexpectedFailure,serviceFailure,incidentAvailability,processingPausedMessage,unavailableMessage} from '../src/availability.ts';

import {releasedStorage} from './released-storage.ts';
import {incidentReleasePlan} from '../src/repair-state.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {HostSuspension} from '../src/host-suspension.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {ConnectionError,CatalogUnavailable,CatalogOffline} from '../src/connection-error.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {PROVIDER_RECOVERY_MS} from '../src/provider-retry.ts';
const code=(expected:string)=>(error:unknown)=>error instanceof MemoirError&&error.code===expected;
const confirmation={processesStopped:true,effectsReviewed:true,causeRepaired:true,evidence:'Fictional provider credentials repaired; retained effects inspected.'};
const config=parseRuntimeConfig({version:1,connections:{fictional:{adapter:'api-key',provider:'openai',credentialRef:'fictional'}},workloads:Object.fromEntries(['scribe','editor','system-test'].map(role=>[role,{connection:'fictional',model:'fixture',thinkingLevel:'medium'}]))});

test('a known failure pauses the native ordinary memoir and its private editor work, preserving reading and intake',()=>{
 const {e,m,s,path}=setup();try{
  prepare(e,s.token,m.index);
  const other=setup();try{
  const editor=e.store.get(m.memoir)!.data.editor;
  recordAvailabilityIncident(e.store,{memoir:editor,state:'processing_paused',code:'connection_auth_failed',origin:'connection',at:e.now()});
  for(const memoir of [m.memoir,editor])assert.throws(()=>requireProcessing(e.store,memoir),code('processing_paused'));
  assert.equal(memoirAvailability(other.e.store,other.m.memoir),null);
  assert.equal(e.read(s.token,m.index).status,'delivered');
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep this fictional request queued.'},'item');
  const batch=e.unsent.send(s.token,m.memoir,'send').batches[0].batch;
  assert.equal(e.batches.wait(s.token,batch).progress,'paused');
  const restarted=openUnitEngine(dirname(path));attachFixtureResources(restarted,restarted.databasePath+'.host.sqlite');try{assert.equal(memoirAvailability(restarted.store,m.memoir)?.state,'processing_paused');}finally{restarted.close();}}finally{other.e.close();}
 }finally{e.close();}
});

test('a task alarm pauses its memoir\'s processing while reading and contributions continue',()=>{
 const {e,m,s,a}=setup();try{
  const other=setup();try{
  prepare(e,s.token,m.index);
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional task.'});
  const {incident}=e.tasks.alarm(task.task,'Unknown fictional worker failure');
  assert.equal(e.tasks.status(task.task).state,'fault');
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.equal(memoirAvailability(e.store,m.memoir)?.message,processingPausedMessage);
  assert.equal(e.read(s.token,m.index).status,'delivered');
  assert.ok(e.currentPagesForAccount(a.token));
  assert.ok(e.contexts.open(a.token,'new'));
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep this fictional request queued.'},'item');
  const batch=e.unsent.send(s.token,m.memoir,'send').batches[0].batch;
  assert.equal(e.batches.wait(s.token,batch).progress,'paused');
  // Processing stays held for this memoir until an administrator repairs it.
  assert.throws(()=>requireProcessing(e.store,m.memoir),code('processing_paused'));
  assert.equal(e.editor.eligibility(m.memoir).reason,'serious_alarm');
  assert.equal(e.store.get(incident)?.state,'active');
  assert.equal(accountMonitor(e,a.token,{view:'open'}).processingHealth?.state,'attention_required');
  assert.equal(memoirAvailability(other.e.store,other.m.memoir),null);}finally{other.e.close();}
 }finally{e.close();}
});

test('a task incident stored without availability before this policy holds only processing; others fail closed',()=>{
 const {e,m,s,a}=setup();try{
  const alarmed=fixtureScribe(e,m.memoir,{assignment:'Fictional alarmed task.'}),stranded=fixtureScribe(e,m.memoir,{assignment:'Fictional editor task.'});
  // The exact shapes live databases hold: a task alarm (here held by another
  // incident) and a stranded protection, neither with an availability field.
  e.store.put(row('incident','incident:legacy-alarm',m.memoir,{task:alarmed.task,reason:'Fictional reviewer alarm.',at:e.now(),heldBy:{incident:'incident:other',task:null,at:null,reason:'Fictional earlier hold.'}},'host',alarmed.task));
  e.store.put(row('incident','incident:legacy-stranded',m.memoir,{task:stranded.task,reason:'Stranded reorganization protection requires host recovery.',cause:'stranded_protection',at:e.now()},'host',stranded.task));
  for(const id of ['incident:legacy-alarm','incident:legacy-stranded'])assert.equal(incidentAvailability(e.store.get(id)!),'processing_paused');
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.equal(e.read(s.token,m.index).status,'delivered');
  assert.ok(e.contexts.open(a.token,'legacy'));
  assert.throws(()=>requireProcessing(e.store,m.memoir),code('processing_paused'));
  // An explicit availability is authoritative, even on a task incident.
  assert.equal(incidentAvailability(row('incident','incident:explicit',m.memoir,{availability:'unavailable',scope:'memoir',code:'connection_catalog_failed',origin:'connection',task:alarmed.task,at:e.now()},'host',alarmed.task)),'unavailable');
  // A published-integrity incident has no task and no availability: it stops serving.
  e.store.put(row('incident','incident:integrity',m.memoir,{kind:'published-integrity',scope:'instance',at:e.now(),evidence:{}},'host'));
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
  assert.throws(()=>e.read(s.token,m.index),code('memoir_unavailable'));
 }finally{e.close();}
});

test('an unexpected host failure still stops reading and contributions beside a task alarm',()=>{
 const {e,m,s,a}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional task.'});
  e.tasks.alarm(task.task,'Unknown fictional worker failure');
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  recordUnexpectedFailure(e.store,'reader',e.now());
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
  assert.equal(memoirAvailability(e.store,m.memoir)?.message,unavailableMessage);
  assert.throws(()=>e.read(s.token,m.index),code('memoir_unavailable'));
  assert.throws(()=>e.currentPagesForAccount(a.token),code('memoir_unavailable'));
  assert.throws(()=>e.contexts.open(a.token,'new'),code('memoir_unavailable'));
 }finally{e.close();}
});

test('unexpected service failure persists a whole-instance stop, ordinary validation does not',()=>{
 const {e,m,s}=setup();try{
  serviceFailure(e.store,new MemoirError('invalid_arguments','Correct the arguments.'),'fixture');
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  const failure=serviceFailure(e.store,new Error('private detail must not escape'),'fixture');
  assert.equal(failure.status,503);assert.ok(!JSON.stringify(failure).includes('private detail'));
  assert.throws(()=>e.read(s.token,m.index),code('memoir_unavailable'));
  const before=e.store.list('incident').length;recordUnexpectedFailure(e.store,'fixture');
  assert.equal(e.store.list('incident').length,before);
 }finally{e.close();}
});

test('raw historical availability classification preserves ordinary and auxiliary scope and changes no retained row',()=>{
 const f=releasedStorage();try{
  const first=recordAvailabilityIncident(f.store,{memoir:f.m.memoir,state:'processing_paused',code:'fictional-auth',origin:'connection',at:'2026-10-01T00:00:00Z'});
  const before=f.store.db.prepare('SELECT * FROM records ORDER BY id').all();
  assert.ok(availabilityIncidents(f.store).some(r=>r.id===first));
  for(const memoir of [f.m.memoir,f.m.manager,f.m.guidance,f.m.writing])assert.equal(availabilityMemoir(f.store,memoir),f.m.memoir);
  assert.deepEqual(f.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before,'historical inspection neither releases a cause nor starts work');
 }finally{f.store.close();}
});

test('permanent pre-session connection failure leaves the task pending and pauses the whole memoir',async()=>{
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional task.'});
  const connections=new Map([['fictional',{resolve:async()=>{throw new ConnectionError('connection_auth_failed');}}]]);
  await assert.rejects(runConfiguredWorker(e,task.task,config,connections,()=>{throw Error('must not start');}),code('processing_paused'));
  assert.equal(e.tasks.status(task.task).state,'pending');assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('usage').length,0);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
 }finally{e.close();}
});

for(const withSleep of [false,true])test(`catalog recovery spends thirty minutes of scheduled waits (missed deadlines: ${withSleep})`,async()=>{
 const start=Date.parse('2026-01-01T00:00:00Z');let now=start;
 const f=setup(()=>new Date(now).toISOString());let e=f.e;
 try{
  const task=fixtureScribe(e,f.m.memoir,{assignment:'Fictional task.'}).task;
  const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(503);}}]]);
  const run=()=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');});
  let scheduled=0,attempt=0;
  while(scheduled<PROVIDER_RECOVERY_MS){
   await assert.rejects(run(),code('resource_pause'));
   assert.equal(memoirAvailability(e.store,f.m.memoir),null);assert.equal(e.store.list('message').length,0);
   const retry=e.resource('simulation')!.data.providerRetry;
   assert.equal(retry.catalogWaitMs,scheduled);assert.equal(retry.attempt,++attempt);
   const deadline=Date.parse(retry.nextRetryAt);assert.ok(deadline>now);
   scheduled+=deadline-now;now=deadline;
   if(withSleep&&attempt===1){
    now+=16*60000;
    e.close();e=openUnitEngine(dirname(f.path),{now:()=>new Date(now).toISOString()});attachFixtureResources(e,f.hostPath);
   }
   if(withSleep&&attempt===2)now+=65*60000;
  }
  assert.equal(scheduled,PROVIDER_RECOVERY_MS);
  await assert.rejects(run(),code('processing_paused'));
  assert.equal(memoirAvailability(e.store,f.m.memoir)?.state,'processing_paused');
  assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('usage').length,0);
 }finally{e.close();}
});

// Each failed catalog read is a new real attempt: nothing may answer it from an
// earlier one. A receipt keyed by task and admitted deadline once did, for a
// task that met a second outage after a success had cleared the first delay.
for(const second of [503,null])test(`the same task meeting a second catalog outage starts a new recovery (status then: ${second})`,async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const f=setup(()=>new Date(now).toISOString()),e=f.e;
 try{
  const task=fixtureScribe(e,f.m.memoir,{assignment:'Fictional task.'}).task;
  let status:number|null=503;
  const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(status);}}]]);
  const run=()=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');});
  await assert.rejects(run(),code('resource_pause'));
  assert.equal(e.resource('simulation')!.data.providerRetry.attempt,1);
  // A later successful model call clears the shared delay it observed.
  const resource=e.resource('simulation')!;delete resource.data.providerRetry;e.resources.put(resource);
  now+=3600000;status=second;
  assert.doesNotThrow(()=>e.funding.checkProviderResource(task));
  await assert.rejects(run(),code('resource_pause'));
  const retry=e.resource('simulation')!.data.providerRetry;
  assert.equal(retry.attempt,1);assert.equal(retry.startedAt,new Date(now).toISOString());assert.equal(retry.catalogWaitMs,0);
  assert.equal(Date.parse(retry.nextRetryAt),now+30000);
  assert.throws(()=>e.funding.checkProviderResource(task),code('resource_pause'),'the task is not admitted again before the new delay');
  const scheduled=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='catalog_retry_scheduled'").all(task).map(r=>JSON.parse(String(r.data)));
  assert.deepEqual(scheduled.map(s=>[s.status,s.at]),[[503,'2026-01-01T00:00:00.000Z'],[second,new Date(now).toISOString()]]);
  assert.equal(memoirAvailability(e.store,f.m.memoir),null);
  // While the new delay is pending the task is refused at admission, before any read.
  now+=10;const before=JSON.stringify(e.resource('simulation')!.data.providerRetry);
  await assert.rejects(run(),code('resource_pause'));
  assert.equal(JSON.stringify(e.resource('simulation')!.data.providerRetry),before);
 }finally{e.close();}
});

test('a catalog read that fails after a released exhaustion pauses the memoir again, whatever its status',async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const f=setup(()=>new Date(now).toISOString()),e=f.e;
 try{
  const task=e.tasks.launchBatch(sendReport(e,f.s.token,'Fictional report.').batch,crypto.randomUUID()).task;
  let status:number|null=503;
  const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(status);}}]]);
  const run=()=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');});
  for(;;){
   const outcome=await run().then(()=>'started',error=>(error as MemoirError).code);
   if(outcome==='processing_paused')break;
   assert.equal(outcome,'resource_pause');now=Date.parse(e.resource('simulation')!.data.providerRetry.nextRetryAt);
  }
  const exhausted=JSON.stringify(e.resource('simulation')!.data.providerRetry);
  const incident=e.store.list('incident')[0].id,plan=incidentReleasePlan(e.store.db,incident);
  assert.deepEqual(plan.blockers,[]);
  assert.equal(e.tasks.releaseIncident(incident,plan.review,{processesStopped:true,causeRepaired:true,evidence:'PRIVATE: fictional network repaired.'},crypto.randomUUID()).status,'resolved');
  assert.equal(memoirAvailability(e.store,f.m.memoir),null);
  // The release leaves the spent record as it is.
  now+=3600000;status=null;
  await assert.rejects(run(),code('processing_paused'));
  assert.equal(memoirAvailability(e.store,f.m.memoir)?.state,'processing_paused');
  assert.equal(JSON.stringify(e.resource('simulation')!.data.providerRetry),exhausted);
  assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('usage').length,0);
 }finally{e.close();}
});

test('typed retained-content corruption stops serving instead of becoming an ordinary refusal',()=>{
 const {e,m,s}=setup();try{
  const page=e.store.get(m.index)!;page.data.body='Long fictional retained memory. '.repeat(200);e.store.put(page);
  e.store.db.prepare("UPDATE content SET body=X'00'").run();
  let failure:unknown;try{e.read(s.token,m.index);}catch(error){failure=error;}
  assert.ok(failure instanceof MemoirError);assert.equal(failure.code,'content_integrity');
  assert.equal(serviceFailure(e.store,failure,'fictional_read').status,503);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
 }finally{e.close();}
});

test('failed native incident storage leaves a persistent cross-process stop',t=>{
 const {e,m,path}=setup();try{
  const transaction=t.mock.method(e.store,'transaction',()=>{throw Error('fictional disk failure');});
  recordUnexpectedFailure(e.store,'fictional_storage');transaction.mock.restore();
  const next=openUnitEngine(dirname(path));attachFixtureResources(next,next.databasePath+'.host.sqlite');try{assert.equal(memoirAvailability(next.store,m.memoir)?.state,'unavailable');}finally{next.close();}

 }finally{e.close();}
});

test('unanswered catalog probes on maintenance wakes retain the awake outage budget',async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const monitor=new HostSuspension({now:()=>now,tickMs:0});
 const f=setup(()=>new Date(now).toISOString()),e=f.e;
 try{
  const task=fixtureScribe(e,f.m.memoir,{assignment:'Fictional report.'}).task;
  let status:number|null=null;
  const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(status);}}]]);
  const run=()=>runConfiguredWorker(e,task,config,connections,{maxCalls:1,charge:()=>0,contextCeiling:32000,suspension:monitor,durable:{storageDir:dirname(f.path),lostRequestCharge:1}});
  const awake=(ms:number)=>{while(ms>0){const step=Math.min(ms,5000);now+=step;ms-=step;monitor.check();}};
  const budget=()=>e.resource('simulation')!.data.providerRetry.catalogWaitMs;
  await assert.rejects(run(),code('resource_pause'));
  awake(30000);await assert.rejects(run(),code('resource_pause'));assert.equal(budget(),30000);
  for(let i=0;i<24;i++){
   awake(10000);now+=16*60000;monitor.check();awake(15000);
   await assert.rejects(run(),code('resource_pause'));
   assert.equal(budget(),30000);
  }
  // An actual HTTP response counts the awake part of the scheduled wait.
  status=503;awake(60000);now+=16*60000;monitor.check();awake(15000);
  await assert.rejects(run(),code('resource_pause'));assert.equal(budget(),90000);
  status=null;
  while(budget()<1500000){awake(300000);await assert.rejects(run(),code('resource_pause'));}
  awake(300000);await assert.rejects(run(),code('processing_paused'));
 }finally{monitor.stop();e.close();}
});

for(const failure of [new CatalogUnavailable(503),new CatalogUnavailable(null)])test(`offline catalog probes share one deadline through restart and stop on bounded failure ${failure.status}`,async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const f=setup(()=>new Date(now).toISOString());let e=f.e;
 try{
  const tasks=['one','two'].map(id=>fixtureScribe(e,f.m.memoir,{assignment:id},id).task);
  let error:CatalogUnavailable=new CatalogOffline('models'),reads=0;
  const connections=new Map([['fictional',{resolve:async()=>{reads++;throw error;}}]]);
  const run=(task:string)=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');});
  const retry=()=>e.resource('simulation')!.data.providerRetry;
  for(let i=1;i<=12;i++){
   await Promise.all(tasks.map(task=>assert.rejects(run(task),code('resource_pause'))));
   assert.equal(retry().attempt,i);
   if(retry().catalogWaitMs===PROVIDER_RECOVERY_MS){
    assert.equal(Date.parse(retry().nextRetryAt)-now,15*60000);
    const before=reads;
    now+=899999;await assert.rejects(run(tasks[0]),code('resource_pause'));assert.equal(reads,before);
   }
   now=Date.parse(retry().nextRetryAt);
  }
  assert.equal(retry().catalogWaitMs,PROVIDER_RECOVERY_MS);
  e.close();e=openUnitEngine(dirname(f.path),{now:()=>new Date(now).toISOString()});attachFixtureResources(e,f.hostPath);
  error=new CatalogOffline('token_connect');await assert.rejects(run(tasks[1]),code('resource_pause'));
  assert.equal(retry().attempt,13);assert.equal(Date.parse(retry().nextRetryAt)-now,15*60000);
  assert.equal(e.store.list('incident').length,0);assert.equal(e.store.list('usage').length,0);
  now+=900000;error=failure;await assert.rejects(run(tasks[0]),code('processing_paused'));
  assert.equal(e.store.list('incident').length,1);assert.equal(e.store.list('runner').length,0);
  for(const task of tasks)assert.equal(e.tasks.status(task).state,'pending');
 }finally{e.close();}
});

test('one exhausted catalog window pauses the resource once across waiting tasks, leaving both assignments intact',async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const {e,m,s}=setup(()=>new Date(now).toISOString());
 try{
  const tasks=['first','second'].map(name=>e.tasks.launchBatch(sendReport(e,s.token,name).batch,crypto.randomUUID()).task);
  const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(null);}}]]);
  const run=(task:string)=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');});
  const start=now;
  while(now-start<PROVIDER_RECOVERY_MS){
   await assert.rejects(run(tasks[0]),code('resource_pause'));
   now=Date.parse(e.resource('simulation')!.data.providerRetry.nextRetryAt);
  }
  const before=tasks.map(t=>e.store.get(t));
  await Promise.all(tasks.map(t=>assert.rejects(run(t),code('processing_paused'))));
  const incidents=e.store.list('incident',{state:'active'});
  assert.equal(incidents.length,1);
  const incident=incidents[0];
  assert.equal(incident.parent,'');assert.equal(incident.data.resource,'simulation');
  assert.equal(incident.data.deadline,new Date(now).toISOString());
  e.store.put({...incident,data:{...incident.data,resource:'wrong'}});
  assert.deepEqual(incidentReleasePlan(e.store.db,incident.id).blockers,['release_catalog_evidence']);
  e.store.put(incident);
  for(const t of tasks)assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='catalog_recovery_exhausted' AND subject=?").get(t)!.n,1);
  const plan=incidentReleasePlan(e.store.db,incident.id);
  assert.equal(plan.eligible,true);
  e.tasks.releaseIncident(incident.id,plan.review,confirmation,crypto.randomUUID());
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.deepEqual(tasks.map(t=>e.store.get(t)),before);
  assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('usage').length,0);
 }finally{e.close();}
});
