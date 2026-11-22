import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {parseProcessingConfig} from '../src/local-processing.ts';
const key=()=>crypto.randomUUID();
function start(e:any,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}

test('pending tasks and same-task handoffs do not allocate or multiply memoir funds',()=>{
 const {e,m}=setupUnit(undefined,{funds:1});try{
  const tasks=Array.from({length:8},()=>fixtureScribe(e,m.memoir,{assignment:'Inspect a fictional observation.'}).task);
  assert.deepEqual(e.funding.budgetAvailable(m.memoir),{balance:1,inFlight:0,available:1});
  const w=start(e,tasks[0]);
  for(const field of ['allowance','reserved','estimate','lastSession'])assert.equal(field in e.store.get(w.task)!.data,false,field);
  e.tasks.handoff(w.token,'Continue the same unfinished observation.',key());
  const next=start(e,w.task);assert.equal(next.handoff,'Continue the same unfinished observation.');
  assert.equal('lastSession' in next,false);assert.equal(e.funding.budgetAvailable(m.memoir).balance,1);
 }finally{e.close();}
});

test('concurrent calls reserve one shared balance, settle actual usage and stop at exhaustion',()=>{
 const {e,m,s}=setupUnit(undefined,{funds:8});try{
  const a=start(e,fixtureScribe(e,m.memoir,{assignment:'First fictional observation.'}).task);
  const b=start(e,fixtureScribe(e,m.editor,{assignment:'Private fictional observation.'}).task);
  e.funding.beginBoundedCall(a.task,'first',5);
  assert.deepEqual(e.funding.budgetAvailable(m.editor),{balance:8,inFlight:5,available:3});
  assert.throws(()=>e.funding.beginBoundedCall(b.task,'second',5),{code:'resource_pause'});
  assert.equal(e.store.get(`usage:${b.task}:second`),undefined);
  e.funding.recordUsage(a.task,'first',2);e.funding.recordUsage(a.task,'first',2);
  e.funding.beginBoundedCall(b.task,'second',5);e.funding.recordUsage(b.task,'second',5);
  assert.equal(e.funding.budgetAvailable(m.memoir).balance,1);
  e.funding.recordUsage(a.task,'last',1);
  assert.throws(()=>e.funding.beforeCall(a.task),{code:'resource_pause'});
  assert.throws(()=>e.funding.beforeCall(b.task),{code:'resource_pause'});
  assert.equal(e.store.get(a.task)!.data.spent,3);assert.equal(e.store.get(b.task)!.data.spent,5);
  assert.equal(e.store.get(a.task)!.state,'running');assert.equal(e.store.get(b.task)!.state,'running');
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep this accepted work until funding returns.'},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  assert.throws(()=>e.tasks.launchBatch(batch,key()),{code:'resource_pause'});assert.equal(e.store.get(batch)!.data.task,undefined);
  e.fund(m.memoir,5,key());assert.ok(e.funding.beforeCall(a.task));assert.ok(e.tasks.launchBatch(batch,key()).task);
  assert.equal(e.store.list('usage').length,3);
 }finally{e.close();}
});

test('unknown usage stays blocking across the total-budget simplification',()=>{
 const {e,m}=setupUnit();try{
  const w=start(e,fixtureScribe(e,m.memoir,{assignment:'Inspect fictional work.'}).task);
  e.funding.recordUsage(w.task,'unknown',null);e.fund(m.memoir,100,key());
  assert.throws(()=>e.funding.beforeCall(w.task),{code:'usage_unknown'});
  e.funding.recordUsage(w.task,'unknown',7);assert.ok(e.funding.beforeCall(w.task));assert.equal(e.store.get(w.task)!.data.spent,7);
 }finally{e.close();}
});

test('processor configuration has no task allocations or session estimate',()=>{
 const config={version:1,runtime:'/fictional/runtime',privateStateRoot:'/fictional/provider',resource:'fictional',accounting:{kind:'configured-per-call',microdollars:1},limits:{maxRuns:null,maxCalls:1000,maxCallsPerRun:100,contextCeiling:400000,responseReserve:4096,durationMs:null,recoveryIntervalMs:1000}};
 assert.deepEqual(parseProcessingConfig(config),config);
 assert.throws(()=>parseProcessingConfig({...config,sessionEstimate:100}),{code:'processing_config'});
 assert.throws(()=>parseProcessingConfig({...config,allowances:{editor:1000}}),{code:'processing_config'});
});
