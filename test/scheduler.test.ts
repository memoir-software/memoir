import test from 'node:test';
import assert from 'node:assert/strict';
import {FifoScheduler,type Work} from '../src/scheduler.ts';
import {row} from '../src/store.ts';
import {setup,prepare,sendMemory,sendReport,dispatcher,fixtureScribe,holding} from './helpers.ts';
const key=()=>crypto.randomUUID();
const work=(id:string,order:number,extra:Partial<Work>={}):Work=>({kind:'batch',id,memoir:'m1',order,role:'report',...extra});

test('FIFO starts the earliest pending work first, within capacity, skipping unfunded work',()=>{
  const fifo=new FifoScheduler(),pending=[work('c',30),work('a',10),work('d',40),work('b',20)];
  assert.deepEqual(fifo.next(pending,2,()=>true).map(w=>w.id),['a','b']);
  assert.deepEqual(fifo.next(pending,8,()=>true).map(w=>w.id),['a','b','c','d']);
  assert.deepEqual(fifo.next(pending,0,()=>true),[]);
  assert.deepEqual(fifo.next(pending,2,w=>w.id!=='a').map(w=>w.id),['b','c']);
});

test('first come, first served whatever the kind of work or memoir',()=>{
  const fifo=new FifoScheduler(),memory=(id:string,order:number,memoir='m1')=>work(id,order,{role:'memory',memoir});
  const pending=[memory('m1-first',1),memory('m1-second',2),work('report',3),memory('m2-first',4,'m2'),work('review',5,{kind:'dated-review'})];
  assert.deepEqual(fifo.next(pending,8,()=>true).map(w=>w.id),['m1-first','m1-second','report','m2-first','review']);
  assert.deepEqual(fifo.next(pending,3,()=>true).map(w=>w.id),['m1-first','m1-second','report']);
});

test('a memoir at its limit is skipped, not waited for: later work of other memoirs starts',()=>{
  const fifo=new FifoScheduler(),owner=(w:Work)=>w.memoir.replace('-editor','');
  const pending=[...Array.from({length:9},(_,i)=>work(`m1-${i}`,i)),work('m1-editor',9,{memoir:'m1-editor'}),work('m2',10,{memoir:'m2'})];
  assert.deepEqual(fifo.next(pending,16,()=>true,{limit:8,owner,executing:new Map()}).map(w=>w.id),[...Array.from({length:8},(_,i)=>`m1-${i}`),'m2']);
  assert.deepEqual(fifo.next(pending,16,()=>true,{limit:8,owner,executing:new Map([['m1',7]])}).map(w=>w.id),['m1-0','m2'],'executing work counts, the editor memory toward its memoir');
  assert.deepEqual(fifo.next(pending,16,w=>w.id!=='m1-0',{limit:8,owner,executing:new Map([['m1',7]])}).map(w=>w.id),['m1-1','m2'],'unfunded work takes no room');
  assert.deepEqual(fifo.next(pending,4,()=>true,{limit:8,owner,executing:new Map()}).map(w=>w.id),['m1-0','m1-1','m1-2','m1-3'],'capacity still bounds the whole');
});

test('launched work that has not started holds its memoir\'s room against new work, not against itself',()=>{
  const fifo=new FifoScheduler(),owner=(w:Work)=>w.memoir;
  const tasks=Array.from({length:3},(_,i)=>work(`t${i}`,i,{kind:'task',task:`t${i}`})),fresh=[work('b',10),work('r',11,{kind:'editor'}),work('o',12,{memoir:'m2'})];
  const limit=(executing:[string,number][],launched:[string,number][])=>({limit:4,owner,executing:new Map(executing),launched:new Map(launched)});
  assert.deepEqual(fifo.next(fresh,16,()=>true,limit([],[['m1',4]])).map(w=>w.id),['o'],'four launched tasks fill a limit of four');
  assert.deepEqual(fifo.next(fresh,16,()=>true,limit([['m1',1]],[['m1',2]])).map(w=>w.id),['b','o'],'executing and launched work add up');
  assert.deepEqual(fifo.next([...tasks,...fresh],16,()=>true,limit([],[['m1',3]])).map(w=>w.id),['t0','t1','t2','b','o'],'a launched task that starts moves from launched to executing');
  assert.deepEqual(fifo.next([tasks[0],...fresh],16,()=>true,limit([],[['m1',3]])).map(w=>w.id),['t0','b','o'],'launched tasks not offered (held) still count');
  assert.deepEqual(fifo.next(tasks,16,()=>true,limit([['m1',2]],[['m1',3]])).map(w=>w.id),['t0','t1'],'launched tasks start within the limit of executing work');
});

test('a resource pause launches no more of a memoir\'s work than its limit, and the load shows it waiting',async()=>{
  const {e,m,s}=setup();const errors:unknown[]=[],started:string[]=[];let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
  const tasks=()=>e.store.list('task',{memoir:m.memoir});
  try{
    const other=e.createAccount(m.memoir,'Second contributor'),second=e.contexts.open(other.token,key());prepare(e,second.token,second.entry);prepare(e,second.token,m.index);
    // Two independent contributors stay within the10-unanswered account cap.
    const batches=Array.from({length:20},(_,i)=>sendReport(e,i<10?s.token:second.token,`Fictional concern ${i}.`).batch);
    const host=dispatcher(e,m.memoir,async task=>{started.push(e.store.get(task)!.data.batch);e.tasks.start(task,key(),key());await gate;},(_,error)=>errors.push(error),{capacity:16,ordinary:[]});
    try{
      await host.reconcile();await new Promise(r=>setImmediate(r));
      assert.deepEqual(started,batches.slice(0,8));
      // The provider pauses while eight execute: their successors cannot start.
      e.setResource('simulation',false);release();await host.idle();
      assert.equal(tasks().length,16,'eight more are launched, not all twelve');
      assert.equal(tasks().filter(t=>t.state==='pending').length,8);assert.deepEqual(started,batches.slice(0,8));
      assert.deepEqual(host.load(),{capacity:16,perMemoirLimit:8,inUse:0,waiting:12,byMemoir:{[m.memoir]:{inUse:0,waiting:12}}},'launched tasks and unlaunched batches wait; none is in use');
      e.setResource('simulation',true);await host.idle();
      assert.deepEqual(started,batches);assert.equal(tasks().length,20);assert.deepEqual(errors,[]);
    }finally{host.dispose();}
  }finally{e.close();}
});

for(const activateEditors of [true,false])test(`one native unit counts private editor work toward eight invocations, editor activation=${activateEditors}`,async()=>{
 const {e,m}=setup();const started:string[]=[],errors:unknown[]=[];let release!:()=>void;const gate=new Promise<void>(r=>release=r);
 try{
  const scribe=(memoir:string)=>fixtureScribe(e,memoir,{assignment:'Inspect fictional current work.'}).task;
  const own=[...Array.from({length:7},()=>scribe(m.memoir)),scribe(m.editor),scribe(m.editor),scribe(m.memoir)];
  const host=dispatcher(e,m.memoir,async task=>{started.push(task);e.tasks.start(task,key(),key());await gate;},(_,error)=>errors.push(error),{ordinary:activateEditors?[m.memoir]:[],capacity:16,scheduler:holding('editor')});
  try{await host.reconcile();await new Promise(r=>setImmediate(r));assert.deepEqual(started,own.slice(0,8));assert.deepEqual(host.load(),{capacity:16,perMemoirLimit:8,inUse:8,waiting:2,byMemoir:{[m.memoir]:{inUse:8,waiting:2}}});release();await host.idle();assert.deepEqual(started,own);assert.deepEqual(errors,[]);}finally{host.dispose();}
 }finally{e.close();}
});
