import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {recordAvailabilityIncident,recordUnexpectedFailure,memoirAvailability} from '../src/availability.ts';
import {incidentReleasePlan} from '../src/repair-state.ts';
import {sendReport,setup,worker} from './helpers.ts';
const key=()=>crypto.randomUUID();
const ok={processesStopped:true,causeRepaired:true,evidence:'PRIVATE: fixture configuration corrected before restart.'};

test('a repaired host incident is released only after review, acknowledgement and current state',()=>{
 const {e,m}=setup();try{
  const incident=recordUnexpectedFailure(e.store,'processor')!;
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
  const plan=incidentReleasePlan(e.store.db,incident);
  assert.equal(plan.eligible,true);assert.equal(plan.code,'unexpected_error');
  assert.throws(()=>e.tasks.releaseIncident(incident,'stale',ok,key()),/stale_release_review/);
  assert.throws(()=>e.tasks.releaseIncident(incident,plan.review,{...ok,causeRepaired:false},key()),/release_acknowledgments/);
  const operation=key(),released=e.tasks.releaseIncident(incident,plan.review,ok,operation);
  assert.equal(released.status,'resolved');assert.equal(released.relaunched,false);
  assert.deepEqual(e.tasks.releaseIncident(incident,plan.review,ok,operation),released);
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.deepEqual(incidentReleasePlan(e.store.db,incident).blockers,['release_incident_inactive']);
 }finally{e.close();}
});

test('a task incident stays with the task repair path',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir),incident=e.tasks.alarm(w.task,'PRIVATE: fixture fault').incident;
  const plan=incidentReleasePlan(e.store.db,incident);
  assert.ok(plan.blockers.includes('release_task_incident'));
  assert.throws(()=>e.tasks.releaseIncident(incident,plan.review,ok,key()),/release_task_incident/);
 }finally{e.close();}
});

test('incident release is reachable only from the server administrator CLI',()=>{
 const src=new URL('../src/',import.meta.url).pathname;
 const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(join(dir,d.name)):d.name.endsWith('.ts')?[join(dir,d.name)]:[]);
 const users=files(src).filter(f=>/releaseIncident|incidentReleasePlan/.test(readFileSync(f,'utf8'))).map(f=>f.slice(src.length)).sort();
 assert.deepEqual(users,['engine/tasks.ts','local-recovery.ts','repair-state.ts']);
});


test('reviewed catalog recovery keeps the unstarted report and its exact batch',()=>{
 const {e,m,s}=setup();
 try{
  const batch=sendReport(e,s.token,'Fictional report.').batch;
  const task=e.tasks.launchBatch(batch,key()).task;
  e.store.event(m.memoir,'runner',m.memoir,task,'catalog_retry_scheduled',{resource:'simulation'},e.now());
  const incident=recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'processing_paused',origin:'connection',code:'provider_recovery_exhausted',task,at:e.now()});
  const plan=incidentReleasePlan(e.store.db,incident);
  assert.deepEqual(plan.blockers,[]);
  assert.throws(()=>e.store.transaction(()=>{
   const t=e.store.get(task)!;t.state='running';e.store.put(t);
   assert.equal(incidentReleasePlan(e.store.db,incident).eligible,false);
   throw Error('rollback');
  }),/rollback/);
  const receipt=e.tasks.releaseIncident(incident,plan.review,ok,key());
  assert.equal(receipt.status,'resolved');assert.equal(e.store.get(task)!.state,'pending');
  assert.equal(e.store.get(batch)!.state,'pending');assert.equal(e.store.get(batch)!.data.task,task);
  assert.equal(e.store.list('session',{parent:task}).length,0);assert.equal(memoirAvailability(e.store,m.memoir),null);
 }finally{e.close();}
});
