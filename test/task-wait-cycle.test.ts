/** Generic editor waits and protection waits share the same blocking graph. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,prepare} from './helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Read the supplied fictional index.',preservation:'No content change is proposed.',connections:'Keep the existing fictional routes.'};
const pending=async(wait:Promise<unknown>)=>{let done=false;void wait.then(()=>done=true,()=>done=true);await new Promise(r=>setImmediate(r));return !done;};
async function cycle(wait:Promise<unknown>){
  const observed=wait.then(value=>({value,error:undefined}),error=>({value:undefined,error}));
  assert.equal(await pending(observed),false,'a cyclic wait must refuse without blocking');
  assert.equal((await observed).error?.code,'maintenance_wait_cycle');
}
function fixture(){
  const f=setup(),{e,m}=f;
  const start=()=>{const task=fixtureEditor(e,m.memoir).task,s=e.tasks.start(task,key(),key());
    prepare(e,s.token,s.entry);for(const page of s.required)prepare(e,s.token,page);
    e.tasks.scratchpad(s.token,'Inspect the fictional index without changing its content.',key());
    e.reorganizationCheck(s.token,checks,key());return {...s,task};};
  const a=start(),b=start();e.reorganizationProtect(a.token,[m.index],false,key());
  const blocked=()=>{let waits:any;assert.throws(()=>e.reorganizationProtect(b.token,[m.index],false,key()),(error:any)=>{
    assert.equal(error.code,'under_maintenance');waits=JSON.parse(error.message).waitForMaintenance;return true;
  });
  assert.deepEqual(waits,[{page:m.index,task:a.task,revision:e.store.get(`freeze:${m.index}`)!.data.revision}]);return waits;};
  return {...f,a,b,blocked};
}
for(const order of ['generic first','protection first'] as const)test(`mixed task wait cycle refuses with ${order}`,{timeout:60_000},async()=>{
  const {e,m,a,b,blocked}=fixture(),stop=new AbortController(),waits:Promise<unknown>[]=[];
  try{
    const freeze=e.store.get(`freeze:${m.index}`),page=e.store.get(m.index),tasks=[e.store.get(a.task),e.store.get(b.task)];
    const [first,second]=order==='generic first'?[a,b]:[b,a];
    if(order==='protection first')blocked();
    const held=e.tasks.childWait(first.token,second.task,undefined,stop.signal);waits.push(held);assert.equal(await pending(held),true);
    if(order==='generic first')blocked();
    const back=e.tasks.childWait(second.token,first.task,undefined,stop.signal);waits.push(back);await cycle(back);
    assert.equal(e.resultListeners.size,1,'refusal adds no subscription and preserves the first wait');
    assert.deepEqual([e.store.get(a.task),e.store.get(b.task)],tasks);assert.deepEqual(e.store.get(m.index),page);assert.deepEqual(e.store.get(`freeze:${m.index}`),freeze);
    stop.abort();await Promise.allSettled(waits);assert.equal(e.resultListeners.size,0);
    // Cancelling the first edge makes the reverse direction safe, without releasing protection.
    const nextStop=new AbortController();try{
      const safe=e.tasks.childWait(second.token,first.task,undefined,nextStop.signal);const settled=safe.catch(error=>error);
      assert.equal(await pending(safe),true,'cancelled edges do not create false cycles');
      nextStop.abort();assert.equal((await settled).name,'AbortError');
    }finally{nextStop.abort();}
    assert.equal(e.resultListeners.size,0);assert.deepEqual(e.store.get(`freeze:${m.index}`),freeze);
  }finally{stop.abort();await Promise.allSettled(waits);e.close();}
});

test('generic live waits and retained maintenance waits cannot close each other into a cycle',{timeout:60_000},async()=>{
  const {e,a,b,blocked}=fixture(),stop=new AbortController();const waits=blocked();let held:Promise<unknown>|undefined;
  try{
    held=e.tasks.childWait(a.token,b.task,undefined,stop.signal);assert.equal(await pending(held),true);
    const task=e.store.get(b.task),session=e.store.get(b.session);
    assert.throws(()=>e.tasks.handoff(b.token,'Wait until the index protection changes.',key(),waits),{code:'maintenance_wait_cycle'});
    assert.deepEqual(e.store.get(b.task),task);assert.deepEqual(e.store.get(b.session),session);
    stop.abort();await assert.rejects(held,{name:'AbortError'});
    e.tasks.handoff(b.token,'Wait until the index protection changes.',key(),waits);
    assert.deepEqual(e.store.get(b.task)!.data.maintenanceWait,waits);
    const backStop=new AbortController();try{
      const back=e.tasks.childWait(a.token,b.task,undefined,backStop.signal);await cycle(back);
    }finally{backStop.abort();}
    assert.equal(e.resultListeners.size,0);
  }finally{stop.abort();if(held)await Promise.allSettled([held]);e.close();}
});

test('an immediately available task result does not create a blocking wait edge',{timeout:60_000},async()=>{
  const {e,a,b}=fixture(),stop=new AbortController();let held:Promise<unknown>|undefined;
  try{
    held=e.tasks.childWait(b.token,a.task,undefined,stop.signal);assert.equal(await pending(held),true);
    // A task state can become visible before its result listeners are notified.
    const target=e.store.get(b.task)!;target.state='finished';target.data.outcome='success';target.data.completion='Inspection completed.';e.store.put(target);
    assert.equal((await e.tasks.childWait(a.token,b.task,undefined,stop.signal)).completion,'Inspection completed.');
    assert.equal(e.resultListeners.size,1,'immediate result added no live wait');
    stop.abort();await assert.rejects(held,{name:'AbortError'});assert.equal(e.resultListeners.size,0);
  }finally{stop.abort();if(held)await Promise.allSettled([held]);e.close();}
});
