import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Server} from 'node:http';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {waitLimits,nextChange} from '../src/batch-wait.ts';
import {setup,attachFixtureResources,prepare,worker,confirmAll} from './helpers.ts';
const key=()=>crypto.randomUUID(),decode=(r:any)=>JSON.parse(r.content[0].text.split('\n')[0]);
const delay=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
// The processor is another process: it answers through its own connection.
function answer(path:string,hostPath:string,memoir:string,request:string,text:string){
 const p=openUnitEngine(dirname(path));attachFixtureResources(p,hostPath);try{
  const w=worker(p,memoir,request,'report');
  confirmAll(p,w.token,'Answered without a change.');p.tasks.finish(w.token,'success',text,key());return w.task;
 }finally{p.close();}
}
// The setup's session is the bridge's 'reader' context, which owns the unsent items.
function bridge(f:ReturnType<typeof setup>){
 const b=new MemoryBridge(f.e,f.a.token);
 const call=(name:string,args:any,context='reader')=>b.callAsync(name,{memoir:'memoir',...args},context,key());
 return {b,call};
}
/** Send one report through the bridge; returns its batch. */
async function sent(f:ReturnType<typeof setup>,call:ReturnType<typeof bridge>['call']){
 prepare(f.e,f.s.token,f.m.index);
 decode(await call('contribute',{text:'Which fictional door opens first?',sources:'own account'}));
 const sending=Date.now(),result=decode(await call('send',{}));assert.ok(Date.now()-sending<500);
 const batch=result.batches[0].batch as string;return {batch,request:batch};
}

// #666: a wait woken just past its bound computes a negative remaining time.
// First in this file: a later test's server shutdown ends all waits for the process.
test('a past bound resolves at once without a negative timeout warning',async()=>{
 const warnings:string[]=[],listen=(w:Error)=>warnings.push(w.name);process.on('warning',listen);
 try{
  const dir=mkdtempSync(join(tmpdir(),'memoir-wait-')),database=join(dir,'memoir.db');writeFileSync(database,'');
  const started=Date.now();await nextChange(database,-1).changed;assert.ok(Date.now()-started<1000);
  await delay(10);assert.deepEqual(warnings.filter(name=>name==='TimeoutNegativeWarning'),[]);
 }finally{process.off('warning',listen);}
});

test('wait holds until the scribe answers, waking on the reply rather than polling',async()=>{
 const f=setup();try{
  waitLimits.boundMs=20_000;
  const {call}=bridge(f),{batch,request}=await sent(f,call);let observations=0;
  const observe=f.e.batches.wait.bind(f.e.batches);f.e.batches.wait=(...args:Parameters<typeof observe>)=>{observations++;return observe(...args);};
  const tasks=f.e.store.list('task').length,started=Date.now();let settled=false;
  const waiting=call('wait',{batch:batch}).finally(()=>{settled=true;});
  await delay(300);
  assert.equal(settled,false);assert.equal(f.e.store.get(request)!.state,'pending');
  // Idle waiting observes almost nothing and starts no task.
  const idle=observations;assert.ok(idle<=2,`${idle} observations`);
  await delay(500);assert.equal(observations,idle);assert.equal(f.e.store.list('task').length,tasks);
  answer(f.path,f.hostPath,f.m.memoir,request,'The east door opens first.');
  const result=decode(await waiting);
  assert.equal(result.progress,'completed');assert.match(result.reply,/^The east door opens first\.\n\nItem 1: no page change: Answered without a change\.$/);assert.equal(result.next,undefined);
  assert.ok(Date.now()-started<5_000,`answered after ${Date.now()-started} ms`);
  // Woken by changes, not by a timer: a handful of observations in total.
  assert.ok(observations<=6,`${observations} observations`);
  // Waiting on an answered batch returns at once.
  const again=Date.now();assert.equal(decode(await call('wait',{batch:batch})).progress,'completed');assert.ok(Date.now()-again<1_000);
 }finally{f.e.close();}
});

test('a wait still pending at its bound says to call again and starts no worker',async()=>{
 const f=setup();try{
  waitLimits.boundMs=300;
  const {call}=bridge(f),{batch}=await sent(f,call),tasks=f.e.store.list('task').length,started=Date.now();
  // An unknown batch is refused at once.
  const unknown=Date.now();assert.equal(decode(await call('wait',{batch:'p-zzzzzz'})).error,'unavailable');assert.ok(Date.now()-unknown<200);
  const first=decode(await call('wait',{batch:batch}));
  assert.ok(Date.now()-started>=300);
  assert.equal(first.progress,'queued');
  assert.match(first.next,/Still queued after waiting\. Call wait again with the same batch/);
  // Two contexts of the account waiting on the same batch observe the same work.
  const [a,b]=(await Promise.all([call('wait',{batch:batch}),call('wait',{batch:batch},'helper')])).map(decode);
  assert.equal(a.progress,'queued');assert.equal(b.progress,'queued');
  assert.equal(f.e.store.list('task').length,tasks);
 }finally{f.e.close();}
});

test('a wait returns as soon as its scribe stops without answering',async()=>{
 const f=setup();try{
  waitLimits.boundMs=20_000;
  const {call}=bridge(f),{batch,request}=await sent(f,call);
  const waiting=call('wait',{batch:batch});await delay(200);
  const p=openUnitEngine(dirname(f.path));attachFixtureResources(p,f.hostPath);try{const w=worker(p,f.m.memoir,request,'report');await delay(200);p.tasks.failTask(w.task,'Fictional interruption');}finally{p.close();}
  const result=decode(await waiting);
  assert.equal(result.progress,'needs_attention');assert.equal(result.next,undefined);
 }finally{f.e.close();}
});

// #710: a pause that retries by itself is waited through; one needing attention is not.
test('a wait holds through a pause that retries by itself and releases at once for one that needs attention',async()=>{
 const f=setup();try{
  waitLimits.boundMs=20_000;
  const {call}=bridge(f),{batch,request}=await sent(f,call);
  const p=openUnitEngine(dirname(f.path));attachFixtureResources(p,f.hostPath);try{
   const w=worker(p,f.m.memoir,request,'report');
   p.tasks.pauseForInference(w.task,'run-fictional','call-1',{nextRetryAt:'2099-01-01T00:05:00.000Z',attempt:1});
   let settled=false;const waiting=call('wait',{batch:batch}).finally(()=>{settled=true;});
   await delay(400);assert.equal(settled,false);
   // The retry resumes and the scribe then stops: the wait reports that.
   p.tasks.clearProcessingPause(w.task,'run-fictional');await delay(100);assert.equal(settled,false);
   p.tasks.failTask(w.task,'Fictional interruption');
   const result=decode(await waiting);assert.equal(result.progress,'needs_attention');assert.equal(result.next,undefined);
  }finally{p.close();}
  // At the bound, ordinary recovery stays quiet and the caller waits on the same work.
  const g=setup();try{
   waitLimits.boundMs=300;
   const {call}=bridge(g),{request}=await sent(g,call),q=openUnitEngine(dirname(g.path));attachFixtureResources(q,g.hostPath);
   try{
    const w=worker(q,g.m.memoir,request,'report');
    q.tasks.pauseForInference(w.task,'run-fictional','call-1',{nextRetryAt:'2099-01-01T00:05:00.000Z',attempt:1});
    const started=Date.now(),held=decode(await call('wait',{batch:request}));
    assert.ok(Date.now()-started>=300);assert.equal(held.progress,'processing');assert.equal(held.processingPause,undefined);
    assert.match(held.next,/^Still processing after waiting\. Call wait again with the same batch/);
    // A pause for administrator review returns at once, as before.
    waitLimits.boundMs=20_000;q.tasks.clearProcessingPause(w.task,'run-fictional');q.tasks.pauseForInference(w.task,'run-review','call-2');
    const now=Date.now(),review=decode(await call('wait',{batch:request}));
    assert.ok(Date.now()-now<1_000);assert.equal(review.progress,'paused');assert.equal(review.processingPause.next,'administrator_review');assert.equal(review.next,undefined);
   }finally{q.close();}
  }finally{g.e.close();}
 }finally{f.e.close();}
});

async function listen(server:Server,port=0){server.listen(port,'127.0.0.1');await once(server,'listening');return (server.address() as any).port as number;}
async function stop(server:Server){await new Promise<void>(done=>{server.close(()=>done());server.closeAllConnections();});}
