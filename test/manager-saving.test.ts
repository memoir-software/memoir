/** The editor's saving barrier (Editor: III.3): an editor session hands
 * off or finishes only after its memory items are sent, every memory batch
 * its task sent is answered and saved, and each reply was received with
 * task_wait. Ordinary-destination reports and messages still go out at handoff without this private saving barrier. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {setup,prepare,worker,markdown,takeIntake} from './helpers.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
const key=()=>crypto.randomUUID();

function fixture(){
  // A clock that moves: replacement compares when batches were sent and received.
  let clock=Date.parse('2026-10-20T12:00:00.000Z');
  const {e,m,a,s}=setup(()=>new Date(clock++).toISOString());
  // An owner message is a current qualifying condition.
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Consider workshop navigation.'},key());e.unsent.send(s.token,m.memoir,key());
  const l=e.editor.launch(m.memoir,{},key());assert.ok(l.task);
  const session=()=>{const x=e.tasks.start(l.task!,key(),key());prepare(e,x.token,x.entry);for(const p of x.required)prepare(e,x.token,p);e.tasks.scratchpad(x.token,'Retain the navigation reasoning and continue the same editorial task.',key());return x;};
  return {e,m,a,s,task:l.task!,session};
}
/** Memory for the private editor memory, with its source, in the editor's unsent items. */
function learn(e:Engine,token:string,text:string){
  const memory=e.memoir(e.session(token).memoir).data.editor;
  e.unsent.source(token,memory,{title:'Editor reasoning, October 20, 2026',content:text},key());
  e.unsent.add(token,memory,{kind:'report',text},key());
}
/** The private scribe either publishes the supported testimony or explicitly declines it. */
function answer(e:Engine,batch:string,saved:boolean){
 const p=e.store.get(batch)!,w=worker(e,p.memoir,batch,'report'),index=e.memoir(p.memoir).data.index;prepare(e,w.token,index);e.batches.read(w.token);
 if(saved){
  for(const source of p.data.sources)e.sourceRead(w.token,source);e.prepareEdit(w.token,index);
  const body='The editor keeps its navigation judgments here so a new task can understand what was observed and what remains uncertain. These records distinguish a reported difficulty from a measured pattern across readers, preserving the reasons for a choice and the evidence that could reopen it. They belong to private editorial memory rather than the ordinary workshop guidance, so publishing a public page does not expose this deliberation. Later sessions should compare fresh reader experience with these reasons and improve their organization when it hinders retrieval, without presenting an untested expectation as an established result.'+`

${p.data.items.map((i:any)=>i.text).join(' ')}[^evidence]

[^evidence]: ${p.data.sources[0]}`;
  e.draft(w.token,index,markdown('Index',body),key());e.publish(w.token,e.review(w.token,'Keep navigation reasoning','Retain the supplied testimony and its uncertainty.',p.data.sources,key()).token,key());
 }
 for(const {item} of p.data.items)e.batches.confirm(w.token,saved?{item,result:'saved',pages:[index]}:{item,result:'not_saved',reason:'The fixture deliberately declines this testimony.'},key());
 e.tasks.finish(w.token,'success','Answered the editor.',key());
}
const refused=(f:()=>unknown,code:string)=>{try{f();}catch(error:any){assert.equal(error.code,code);return JSON.parse(error.message);}assert.fail(`expected ${code}`);};

test('the editor sends and waits for its memory before handing off; a failed save must be received and replaced',async()=>{
  const {e,m,s,task,session}=fixture();try{
    const mgr=session();
    assert.throws(()=>e.unsent.sendNow(s.token,key()),{code:'unavailable'},'only the editor sends its own internal items');
    assert.throws(()=>e.unsent.sendNow(mgr.token,key()),{code:'nothing_unsent'});
    learn(e,mgr.token,'Navigation questions recur; the index needs a tools section.');
    // (a) Unsent memory items: send them first.
    assert.equal(refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_unsent').operation,'send');
    refused(()=>e.tasks.finish(mgr.token,'success','Done.',key()),'editor_saving_unsent');
    const saving=()=>e.editor.status(mgr.token).closing!.filter(step=>['send','wait'].includes(step.operation)).map(step=>[step.operation,step.count,step.ids]);
    // editor_status names the same saving obligations before any refusal (#462).
    assert.deepEqual(saving(),[['send',1,undefined]]);
    const [first]=(e.unsent.sendNow(mgr.token,key()) as any).batches;
    assert.equal(first.kind,'report');
    // Its scribe starts at once while the editor runs, like a child.
    assert.equal(e.work.pending([e.store.get(first.batch)!.memoir],[]).pending.find(w=>w.id===first.batch)!.parent,task);
    // (b) Sent, not answered.
    assert.deepEqual(refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_unfinished').batches,[first.batch]);
    // (c) Answered without saving: receive it, then send what is missing again.
    answer(e,first.batch,false);
    assert.deepEqual(refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_failed').batches,[first.batch]);
    assert.deepEqual(saving(),[['wait',1,[first.batch]]]);
    const reply=await e.tasks.childWait(mgr.token,first.batch);
    assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: not saved/);
    refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_failed');
    learn(e,mgr.token,'Navigation questions recur; the index needs a tools section.');
    const [second]=(e.unsent.sendNow(mgr.token,key()) as any).batches;
    assert.deepEqual(refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_unfinished').batches,[second.batch]);
    // task_wait holds until the reply is recorded.
    let settled=false;const waiting=e.tasks.childWait(mgr.token,second.batch).then(r=>{settled=true;return r;});
    await new Promise(r=>setImmediate(r));assert.equal(settled,false);
    answer(e,second.batch,true);
    // The old rule "result unread": an answered batch whose reply the editor never received.
    prepare(e,mgr.token,e.memoir(m.editor).data.index);
    assert.deepEqual(refused(()=>e.tasks.handoff(mgr.token,'Continue.',key()),'editor_saving_result_unread').batches,[second.batch]);
    assert.equal((await waiting).progress,'completed');
    // Other kinds go out at handoff without a barrier.
    e.unsent.add(mgr.token,m.memoir,{kind:'report',text:'The index lacks a tools section.'},key());
    const handed=e.tasks.handoff(mgr.token,'Saved the navigation finding; conclude the attention outcome.',key()) as any;
    assert.deepEqual(handed.sent.batches.map((b:any)=>b.kind),['report']);
    // The successor's barrier counts the whole task's batches: all saved and received.
    const next=session();
    takeIntake(e,next.token,'The tools section is recorded in editor memory.');
    assert.equal(e.tasks.finish(next.token,'success','Saved the navigation finding.',key()).status,'finished');
  }finally{e.close();}
});

test('an editor with nothing to save closes as before',async()=>{
  const {e,session}=fixture();try{
    const mgr=session();
    assert.equal(e.tasks.handoff(mgr.token,'Nothing learned yet.',key()).status,'pending');
    const next=session();
    await assert.rejects(e.tasks.childWait(next.token,'b-unknown'),{code:'unavailable'});
    takeIntake(e,next.token,'No change needed.');
    assert.equal(e.tasks.finish(next.token,'success','Nothing needed saving.',key()).status,'finished');
  }finally{e.close();}
});

test('in test mode, one editor send over several memoirs reminds once, and not when it carries the reflection (#874)',()=>{
  const {e,m,session}=fixture();try{
    const reminder='Development test mode: add your reflection on Memoir itself as a feedback item and send it before this context ends; anything about a memoir goes in a report (system:testing).';
    const mgr=session();enrollDogfood(e,mgr.session,'editor');
    learn(e,mgr.token,'Navigation questions recur.');e.unsent.add(mgr.token,m.memoir,{kind:'report',text:'Navigation may need a tools section.'},key());
    const both=e.unsent.sendNow(mgr.token,key()) as any;
    assert.deepEqual(both.batches.map((b:any)=>b.kind),['report','report']);assert.deepEqual(new Set(both.batches.map((b:any)=>e.store.get(b.batch)!.memoir)),new Set([m.memoir,m.editor]));assert.equal(both.reminder,reminder);
    // The editor memory's items come first; the reflection after them still counts for this send.
    learn(e,mgr.token,'Reports cluster on navigation.');e.unsent.add(mgr.token,m.memoir,{kind:'feedback',text:'The saving barrier was clear.'},key());
    const reflected=e.unsent.sendNow(mgr.token,key()) as any;
    assert.equal(reflected.delivered.length,1);assert.equal(reflected.reminder,undefined);
    learn(e,mgr.token,'A later lesson.');assert.equal((e.unsent.sendNow(mgr.token,key()) as any).reminder,undefined);
  }finally{e.close();}
});
