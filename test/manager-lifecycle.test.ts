import {openUnitEngine} from '../src/unit-engine.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {proseLength} from '../src/pages.ts';
import {deliver} from '../src/engine/messages.ts';
import {row} from '../src/store.ts';
import {setup,prepare,worker,markdown,sendReport,source as fixtureSource,dispatcher,takeIntake,attachFixtureResources,reviewSequentially} from './helpers.ts';
const key=()=>crypto.randomUUID();
function fixture(){let now='2026-10-06T12:00:00.000Z';const f=setup(()=>now);return {...f,time:(value:string)=>{now=value;}};}
function outcome(f:ReturnType<typeof fixture>,kind:'handled'|'attention'='attention',text='A broader judgment is needed.'){
 if(kind==='handled')return '';
 return deliver(f.e,{memoir:f.m.memoir,sender:f.a.account,recipient:'editor:'+f.m.memoir,text});
}
function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const page of s.required)prepare(e,s.token,page);return {...s,task};}
function finish(e:Engine,token:string){takeIntake(e,token);e.editor.consider(token,'Considered the assigned owner direction; no page change needed.',key());return e.tasks.finish(token,'success','Reviewed the incoming concerns.',key());}
const checks={original:'Compared the retained supplier testimony.',preservation:'Retained every distinct claim, attribution and qualification.',connections:'Kept the index self-contained and the evidence reachable.'};
const lead='The workshop retains delivery guidance so volunteers can prepare shared sessions from a common record. A supplier instruction is different from a confirmed shipment: a deadline limits when deliveries may happen, while an expected arrival remains uncertain until confirmed. This page keeps those distinctions beside the practical guidance rather than making readers reconstruct them from a list of repeated notes. It identifies whose words support each instruction and preserves the original evidence for later checking. Nothing here establishes a venue address or turns an estimate into a booking.';

test('automatic size work survives missed dispatch and a reopened handoff, reduces with sources and becomes quiet',{timeout:60000},async t=>{
 const f=fixture(),{m}=f;let e=f.e,host:ReturnType<typeof dispatcher>|undefined;const errors:unknown[]=[],runs:string[]=[];
 const sourceText='The supplier says deliveries must end by 17:00. Friday is only an estimate; no shipment is confirmed.';
 const claim='The supplier says deliveries must end by 17:00. Friday is only an estimate; no shipment is confirmed.';
 const source=fixtureSource(e,f.s.token,'Fictional supplier instructions',sourceText);
 const body=(copies:number)=>`${lead}\n\n${Array(copies).fill(claim+'[^supplier]').join('\n\n')}\n\n[^supplier]: ${source}`;
 const assertPage=(shown:string|undefined,expected:string,internal=false)=>{assert.ok(shown);if(!internal){assert.equal(shown,'# Index\n\n'+expected.split('\n\n[^supplier]:')[0]+'\n');return;}const handle=shown.match(/^\[\^supplier\]: (s-[a-z0-9]{6})$/m)?.[1];assert.ok(handle);assert.equal(e.store.get(handle)?.parent,source);assert.equal(shown,markdown('Index',expected.replace(source,handle))+'\n');};
 const long=body(80),short=body(1),laterBody=long+'\n\n'+claim+'[^supplier]';let editor='',firstSession='',publication='',review='';
 const reopen=()=>{e.close();e=openUnitEngine(f.directory,{now:()=> '2026-10-06T12:00:00.000Z'});attachFixtureResources(e,f.hostPath);};
 const seed=(text:string)=>{const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.sourceRead(w.token,source);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',text),key());const r=e.review(w.token,'Retain supplier guidance','Keep the complete fictional testimony.',[source],key());const p=e.publish(w.token,r.token,key()).publication;e.tasks.finish(w.token,'success','Saved supported guidance.',key());return {task:w.task,publication:p};};
 try{
  // No dispatcher is subscribed when publication creates the durable condition.
  const original=seed(long);assert.ok(proseLength(e.store.get(m.index)!.data.body)>8000);
  const candidate=e.editor.candidates(m.memoir)[0];assert.equal(candidate.kind,'size');assert.equal(candidate.page,m.index);assert.equal(candidate.maximum,4000);
  reopen();assert.equal(e.store.get(candidate.id)?.state,'pending');assert.equal(e.editor.candidates(m.memoir)[0].id,candidate.id);
  host=dispatcher(e,m.memoir,async task=>{
   runs.push(task);editor=task;const w=start(e,task);firstSession=w.session;
   assert.equal(e.editor.attention(w.token).work?.id,candidate.id);
   // A real later publication has the identical clock value, but a later sequence.
   const later=seed(laterBody);
   for(const page of w.required)prepare(e,w.token,page);
   const activity=e.editor.activity(w.token);
   assert.deepEqual(activity.maintenance.map(x=>x.id),[candidate.id]);
   assert.deepEqual(activity.changes.map(x=>x.subject),[original.task]);
   const events=e.store.db.prepare("SELECT subject,at FROM events WHERE type='publication' AND memoir=? ORDER BY seq").all(m.memoir);
   assert.deepEqual(events.map(x=>x.subject),[original.task,later.task]);assert.equal(events[0].at,events[1].at);
   e.editor.consider(w.token,'Consolidate repeated copies while retaining the complete supplier qualification.',key());
   e.tasks.scratchpad(w.token,'Reduce the index below 4000 prose characters by removing duplicated wording, keeping every distinct claim and its supplier source. Check the exact proposed page independently.',key());
   e.sourceRead(w.token,source);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',short),key());
   e.tasks.handoff(w.token,'Continue the retained reduced draft; freshly read the supplier source and independently review before publication.',key());host!.dispose();
  },(_id,error)=>{errors.push(error);host?.dispose();},{capacity:1});
  await host.reconcile();await host.idle();assert.equal(errors.length,0,errors.map(String).join("\n"));assert.equal(runs.length,1);
  assert.equal(e.store.get(editor)?.state,'pending');assert.equal(e.store.get(candidate.id)?.data.editorTask,editor);
  assert.equal(e.store.list('freeze',{actor:editor,state:'active'}).length,1);assert.ok(proseLength(e.store.get(m.index)!.data.body)>8000);
  reopen();assert.equal(e.store.get(candidate.id)?.data.editorTask,editor);assert.equal(e.editor.candidates(m.memoir).length,0);
  const pending=e.work.pending([m.memoir,m.editor],[m.memoir]);assert.deepEqual(pending.pending.map(x=>[x.kind,x.id]),[['task',editor]]);assert.equal(pending.wake,null);
  host=dispatcher(e,m.memoir,async task=>{
   runs.push(task);const role=e.store.get(task)!.data.role,raw=e.tasks.start(task,key(),key());
   if(role==='editor'){prepare(e,raw.token,raw.entry);assert.throws(()=>e.editor.attention(raw.token),{code:'task_preparation'});}
   prepare(e,raw.token,raw.entry);for(const page of raw.required)prepare(e,raw.token,page);const w={...raw,task};
   if(role==='reviewer'){
    assert.equal(e.store.get(task)!.parent,editor);const packet=e.reviewStage(w.token);assert.equal(packet.reviewScope,'structural');
    assert.deepEqual(packet.sources!.map(x=>x.id),[source]);assert.equal(e.sourceRead(w.token,source).content,sourceText);
    for(const version of ['old','proposed'] as const)for(const page of packet[version])assert.ok(['delivered','already_delivered'].includes(reviewSequentially(e,w.token,version,page.id).status));
    const proposed=e.reviewPage(w.token,'proposed',m.index);assert.equal(proposed.status,'delivered');assertPage(proposed.markdown,short,true);const old=e.reviewPage(w.token,'old',m.index);assert.equal(old.status,'delivered');assertPage(old.markdown,laterBody,true);
    e.reviewVerdict(w.token,review,true,checks,key());e.tasks.finish(w.token,'success','Verified retained meaning and supplier qualification.',key());return;
   }
   assert.equal(role,'editor');assert.equal(task,editor);assert.notEqual(w.session,firstSession);
   assert.equal(e.editor.attention(w.token).work?.id,candidate.id);
   assertPage(e.read(w.token,m.index).markdown,short,true);
   assert.ok(e.baseRead(w.token,m.index).markdown!.includes(claim));e.prepareEdit(w.token,m.index);
   // The fresh editor actually investigates the retained evidence again. Source-credit
   // refusal is a report-scribe rule, not an editor continuation requirement.
   assert.equal(e.sourceRead(w.token,source).content,sourceText);
   const r=e.review(w.token,'Reduce repetition','Preserve supplier instructions and uncertainty.',[source],key());review=r.token;assert.equal(r.reviewers?.length,1);
   assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
   assert.equal((await e.tasks.childWait(w.token,r.reviewers![0],undefined,t.signal)).state,'approved');
   const published=e.publish(w.token,r.token,key(),r.warnings.map(x=>x.id));publication=published.publication;
   assert.equal((await e.tasks.childWait(w.token,r.reviewers![0],undefined,t.signal)).state,'finished');
   e.tasks.finish(w.token,'success','Reduced repetition while retaining the complete supplier instruction and estimate qualification.',key());
  },(_id,error)=>{errors.push(error);host?.dispose();},{capacity:1});
  await host.reconcile();await host.idle();assert.equal(errors.length,0,errors.map(String).join("\n"));
  assert.equal(runs.filter(x=>x===editor).length,2);assert.equal(runs.length,3);assert.equal(e.store.list('editor-cycle').length,1);
  assert.equal(e.store.get(editor)?.state,'finished');assert.equal(e.store.get(candidate.id)?.state,'finished');assert.equal(e.store.get(candidate.id)?.data.editorTask,undefined);
  assert.equal(e.store.list('publication',{parent:editor}).length,1);assert.equal(e.store.list('freeze',{state:'active'}).length,0);
  assert.ok(proseLength(e.store.get(m.index)!.data.body)<=4000);assert.equal(e.store.get(m.index)!.data.body,short);
  const member=e.createCredential(m.memoir,'Fresh ordinary reader'),reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
  assertPage(e.read(reader.token,m.index).markdown,short);const cited=e.sourceReadReference(reader.token,m.index,'supplier').source;assert.equal(cited.id,source);assert.equal(cited.content,sourceText);
  const old=e.publicationRead(reader.token,original.publication).changes.find(x=>x.page===m.index)!;
  const oldRead=e.historyRead(reader.token,m.index,old.revision);assert.ok('markdown' in oldRead);assertPage(oldRead.markdown,long);assert.ok('references' in oldRead);assert.deepEqual(oldRead.references,{supplier:source});
  const current=e.publicationRead(reader.token,publication).changes.find(x=>x.page===m.index)!;
  const currentRead=e.historyRead(reader.token,m.index,current.revision);assert.ok('markdown' in currentRead);assertPage(currentRead.markdown,short);assert.ok('references' in currentRead);assert.deepEqual(currentRead.references,{supplier:source});
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);assert.deepEqual(e.work.pending([m.memoir,m.editor],[m.memoir]),{pending:[],wake:null});
  await host.reconcile();await host.idle();await new Promise(r=>setImmediate(r));const counts=[e.store.reads,e.store.writes];
  await new Promise(r=>setTimeout(r,20));assert.deepEqual([e.store.reads,e.store.writes],counts);assert.equal(runs.length,3);
 }finally{host?.dispose();e.close();}
});

test('host dispatch sleeps while idle and retains work after a missed notification',async()=>{
 const f=fixture(),{e,m}=f;let runs=0;const errors:unknown[]=[];
 const host=dispatcher(e,m.memoir,async(task)=>{runs++;const s=start(e,task);finish(e,s.token);},(_,error)=>errors.push(error));
 try{
 await host.reconcile();await host.idle();await new Promise(r=>setImmediate(r));const counts=[e.store.reads,e.store.writes];
 await new Promise(r=>setTimeout(r,20));assert.deepEqual([e.store.reads,e.store.writes],counts);assert.equal(runs,0);
 outcome(f,'handled','Repaired the label.');await new Promise(r=>setImmediate(r));await host.idle();assert.equal(runs,0);
 host.dispose();const message=outcome(f);await new Promise(r=>setImmediate(r));assert.equal(runs,0);
 const restarted=dispatcher(e,m.memoir,async(task)=>{runs++;const s=start(e,task);finish(e,s.token);},(_,error)=>errors.push(error));
 await restarted.reconcile();await restarted.idle();assert.equal(runs,1);assert.equal(errors.length,0,errors.map(String).join("\n"));assert.equal(e.store.get(message)?.state,'read');assert.equal(e.store.list('editor-cycle').length,1);restarted.dispose();
 }finally{host.dispose();e.close();}
});

test('a hint arriving while reconciliation settles is drained; unrelated memoir work is ignored',async()=>{
 const f=fixture(),{e,m}=f;let runs=0;const errors:unknown[]=[];
 const host=dispatcher(e,m.memoir,async(task)=>{runs++;const s=start(e,task);finish(e,s.token);},(_,error)=>errors.push(error));
 try{
 let message='';const initial=host.reconcile();queueMicrotask(()=>{message=outcome(f);e.notifyResourceChange();});await initial;await new Promise(r=>setImmediate(r));await host.idle();assert.equal(runs,1);assert.equal(errors.length,0,errors.map(String).join("\n"));
 assert.equal(e.store.get(message)?.state,'read');assert.equal(e.store.list('editor-cycle').length,1);
 const sibling=setup(),a=sibling.a;try{await host.reconcile();await new Promise(r=>setImmediate(r));
 const ext=sibling.e.contexts.open(a.token,key());prepare(sibling.e,ext.token,ext.entry);const req={request:sendReport(sibling.e,ext.token,'An unrelated report.').batch};
 const reads=e.store.reads;await new Promise(r=>setImmediate(r));assert.equal(e.store.reads,reads);assert.equal(sibling.e.store.get(req.request)!.state,'pending');}finally{sibling.e.close();}
 }finally{host.dispose();e.close();}
});

test('the dispatcher drains a wake arriving at promise settlement',async()=>{
 const f=fixture(),{e,m}=f,w=worker(e,m.memoir);let resumed=0;const errors:unknown[]=[];
 const host=dispatcher(e,undefined,async()=>{resumed++;const r=e.store.get('paused-fixture')!;r.state='finished';e.store.put(r);},(_,error)=>errors.push(error));
 try{
 const pending=host.reconcile();queueMicrotask(()=>{e.store.put(row('runner','paused-fixture',m.memoir,{task:w.task},'',w.task,'paused'));e.notifyResourceChange();});
 await pending;await new Promise(r=>setImmediate(r));await host.idle();assert.equal(resumed,1);assert.equal(errors.length,0,errors.map(String).join("\n"));
 }finally{host.dispose();e.close();}
});
