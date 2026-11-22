/** The stopgap against bulk memory import (Requests: Messages, Unsent Items
 * and Sending): an outside account has at most unansweredMemoryLimit memory
 * batches unanswered at once in one memoir. Internal workers are exempt. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {loadSystem} from '../src/system.ts';
import {unansweredMemoryLimit} from '../src/refusals.ts';
import {prepare,worker,editor} from './helpers.ts';
import {setupUnit as setup} from './native-helpers.ts';
const key=()=>crypto.randomUUID(),minute=60_000;
const message=`Memoir does not currently support bulk memory import: ${unansweredMemoryLimit} of your memory batches in this memoir are still being processed. Nothing was sent; your items remain unsent. Instead, add memory intentionally: sequentially and carefully, waiting for earlier batches to finish (wait) before sending more (→ [[system:import]]).`;

/** One memory item with its source in the context's unsent items. */
function add(e:Engine,token:string,memoir:string,text:string){
  e.unsent.source(token,memoir,{title:`Fictional note: ${text}`,content:text},key());
  e.unsent.add(token,memoir,{kind:'report',text},key());
}
/** Send that many single-item memory batches, as a scripted import would. */
function fill(e:Engine,token:string,memoir:string,count=unansweredMemoryLimit){
  return Array.from({length:count},(_,i)=>{add(e,token,memoir,`Fictional document ${i+1}.`);return e.unsent.send(token,memoir,key()).batches[0].batch;});
}
/** A no-change answer still releases the unanswered-report capacity. */
function answer(e:Engine,batch:string){
  const p=e.store.get(batch)!,w=worker(e,p.memoir,batch,'report');
  prepare(e,w.token,e.store.get(p.memoir)!.data.index);e.batches.read(w.token);
  for(const {item} of p.data.items)e.batches.confirm(w.token,{item,result:'unchanged',reason:'This capacity fixture completes without changing pages.'},key());
  e.tasks.finish(w.token,'success','Already saved.',key());
}
const refusal=(f:()=>unknown)=>{try{f();}catch(error:any){assert.equal(error.code,'bulk_import_unsupported');return JSON.parse(error.message);}assert.fail('expected bulk_import_unsupported');};

test('the 11th unanswered memory batch is refused with nothing sent, and an answer frees room',()=>{
  const {e,m,s}=setup();try{
    assert.equal(unansweredMemoryLimit,10);
    const sent=fill(e,s.token,m.memoir);
    add(e,s.token,m.memoir,'One document too many.');e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.'},key());
    const before=e.store.writes;
    assert.deepEqual(refusal(()=>e.unsent.send(s.token,m.memoir,key())),{error:'bulk_import_unsupported',message,transient:true});
    assert.equal(e.store.writes,before,'a refused send writes nothing');
    assert.equal(e.store.list('batch').length,unansweredMemoryLimit);
    const unsent=e.unsent.list(s.token,m.memoir);
    assert.deepEqual(unsent.items.map(i=>i.kind),['report','report']);assert.equal(unsent.sources.length,1);
    // Any answered batch, whatever its outcome, no longer counts.
    answer(e,sent[0]);
    const later=e.unsent.send(s.token,m.memoir,key());
    assert.deepEqual(later.batches.map(p=>p.kind),['report']);
    add(e,s.token,m.memoir,'Still one too many.');refusal(()=>e.unsent.send(s.token,m.memoir,key()));
  }finally{e.close();}
});

test('the limit is per account and per memoir',()=>{
  const {e,m,s,a}=setup();try{
    fill(e,s.token,m.memoir);
    add(e,s.token,m.memoir,'Refused for this account.');refusal(()=>e.unsent.send(s.token,m.memoir,key()));
    // Another context of the same account shares its count.
    const again=e.contexts.open(a.token,'second');prepare(e,again.token,again.entry);
    add(e,again.token,m.memoir,'Refused in another context too.');refusal(()=>e.unsent.send(again.token,m.memoir,key()));
    // Another account of the same memoir has its own.
    const c=e.createAccount(m.memoir,'Fictional collector'),cs=e.contexts.open(c.token,'collector');prepare(e,cs.token,cs.entry);
    add(e,cs.token,m.memoir,'Another account sends.');assert.equal(e.unsent.send(cs.token,m.memoir,key()).batches.length,1);
    // The owner, acting as editor, still saves to the editor memory: another memoir.
    const memory=e.memoir(e.session(s.token).memoir).data.editor;
    add(e,s.token,memory,'Editor memory has its own count.');assert.equal(e.unsent.send(s.token,memory,key()).batches.length,1);
  }finally{e.close();}
});

test('internal workers are exempt: the editor sends past the limit to its memory',()=>{
  const {e,m,s}=setup();try{
    const mgr=editor(e,m.memoir,s.token),memory=e.memoir(e.session(mgr.token).memoir).data.editor;
    for(let i=0;i<=unansweredMemoryLimit;i++){add(e,mgr.token,memory,`Editor decision ${i+1}.`);e.unsent.sendNow(mgr.token,key());}
    assert.equal(e.store.list('batch').filter(p=>p.memoir===memory&&p.state==='pending').length,unansweredMemoryLimit+1);
  }finally{e.close();}
});

test('idle AUTO sending loses nothing: the refused memory, with its sources, becomes a held batch sendable once room returns',()=>{
  const f=setup();f.e.close();let now=Date.parse('2026-10-19T09:00:00.000Z');
  const e=openUnitEngine(f.directory,{now:()=>new Date(now).toISOString()}),{m,s,a}=f;
  try{
    const sent=fill(e,s.token,m.memoir);
    add(e,s.token,m.memoir,'An idle document.');e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.'},key());
    now+=30*minute;assert.equal(e.unsent.idleDue([m.memoir]).length,1);
    const report=e.store.list('batch').filter(p=>p.data.kind==='report');assert.equal(report.length,unansweredMemoryLimit);
    const [held]=e.store.list('held');assert.equal(held.data.refusal.code,'bulk_import_unsupported');
    assert.deepEqual(held.data.items.map((i:any)=>[i.item,i.kind]),[[unansweredMemoryLimit+1,'report'],[unansweredMemoryLimit+2,'report']]);
    assert.deepEqual(held.data.sources.map((x:any)=>x.content),['An idle document.'],'the held memory keeps its source');
    const activity=e.unsent.activity([s.session])[0];assert.match(activity,/bulk memory import/);assert.ok(activity.includes(held.id));assert.doesNotMatch(activity,/sent as batch/);
    // Still at the limit, the person's send is refused and the held batch waits.
    refusal(()=>e.unsent.heldSend(a.token,held.id));assert.equal(e.store.get(held.id)!.state,'pending');
    answer(e,sent[0]);
    const later=e.unsent.heldSend(a.token,held.id) as any;assert.deepEqual(later.batches.map((p:any)=>p.kind),['report']);
    assert.equal(e.store.get(e.store.get(later.batches[0].batch)!.data.sources[0])!.data.content,'An idle document.');
  }finally{e.close();}
});

test('the import guide the refusal links to states the same limit',()=>{
  const guide=loadSystem().find(p=>p.name==='import')!;
  assert.match(guide.body,new RegExp(`at most ${unansweredMemoryLimit} memory batches still being processed`));
  assert.match(readFileSync(new URL('../instructions/save.md',import.meta.url),'utf8'),/→ \[\[sys_import\]\]/,'save teaching links to it');
});
