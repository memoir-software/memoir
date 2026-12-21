import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {MemoirError} from '../src/store.ts';
import {batchUpdates} from '../src/batch-progress.ts';
import {prepare,worker,markdown,sendMemory} from './helpers.ts';
const key=()=>crypto.randomUUID();
const workshopOpening='These workshop notes explain how volunteers prepare shared sessions and interpret the records left by earlier participants. Equipment, terminology and plans are recorded together with the conditions that make each detail useful, so a later reader can tell an observation from a general operating rule. The current guidance leads, while dated results and unsettled questions remain identifiable. People use these notes to coordinate practical work without assuming that a past arrangement still applies. The sections below organize the particular details and point to their supporting evidence where an original statement is available.';
const call=(b:MemoryBridge,credential:string,name:string,args:any)=>JSON.parse(b.call(name,{memoir:'memoir',...args},'contributor',key()).content[0].text);
/** Send one report through the contributor's bridge. */
function send(b:MemoryBridge,credential:string,text:string,source:{title:string;excerpt:string}){
 call(b,credential,'contribute',{text,pages:['index'],sources:[call(b,credential,'source',source).source]});
 return call(b,credential,'send',{}).batches[0].batch as string;
}

/** A fictional workshop on a controllable clock: an oversized index under
 * direct editorial size work launched at 19:11, as in #411. */
function workshop(){
 let clock='2026-10-17T19:00:00.000Z';const at=(time:string)=>{clock=`2026-10-17T${time}.000Z`;};
 const {e,m,a}=nativeSetup(()=>clock);
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,markdown('Workshop supplies',workshopOpening+'\n\nThe workshop keeps spare pencils.'),key()).page;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index','Fictional workshop observations. '.repeat(300)+`\n\n[[${child}]] describes supplies.`),key());
 e.prepareEdit(w.token,child);
 e.publish(w.token,e.review(w.token,'Fixture','Create two fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
 at('19:11:44');const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;
 const r=e.tasks.start(task,key(),key());prepare(e,r.token,r.entry);for(const p of r.required)prepare(e,r.token,p);prepare(e,r.token,m.index);
 e.tasks.scratchpad(r.token,'Investigate workshop observations before splitting the page.',key());
 e.reorganizationCheck(r.token,{original:'Checked fictional observations.',preservation:'Keep all observations.',connections:'Keep the supplies route.'},key());
 const b=new MemoryBridge(e,a.token);
 const s=e.contexts.open(a.token,'contributor');prepare(e,s.token,s.entry);prepare(e,s.token,m.index);
 return {e,m,a,b,s,child,r:{...r,task},at};
}
function blocked(e:Engine,token:string,page:string){
 try{e.prepareEdit(token,page);e.draft(token,page,markdown('Index',workshopOpening+'\n\nMust not write through protection.'),key());}
 catch(error){assert.ok(error instanceof MemoirError);assert.equal(error.code,'under_maintenance');return JSON.parse(error.message).waitForMaintenance;}
 assert.fail('Expected protection refusal');
}

test('wait carries short timed updates: queue, protected-page wait, resource pause, resume, publication (#411)',()=>{
 const {e,m,a,b,s,child,r,at}=workshop();try{
  at('19:14:05');
  const saved=send(b,a.token,'The workshop bought blue pencils.',{title:'Fictional receipt, 2026-10-17',excerpt:'Blue pencils, one box.'}),original=saved;
  // The progress word is unchanged; updates is added beside it.
  const first=call(b,a.token,'wait',{batch:saved});
  assert.equal(first.progress,'queued');assert.deepEqual(first.updates,['Waiting for a scribe to start.']);
  const second=send(b,a.token,'The workshop bought red pencils.',{title:'Fictional receipt, 2026-10-17',excerpt:'Blue pencils, one box; red pencils, one box.'});
  assert.deepEqual(call(b,a.token,'wait',{batch:second}).updates,['Waiting for a scribe. 1 earlier batch in this memoir is still unassigned.']);

  const third=send(b,a.token,'The workshop bought paper.',{title:'Paper receipt',excerpt:'One pack of paper.'});
  assert.deepEqual(call(b,a.token,'wait',{batch:third}).updates,['Waiting for a scribe. 2 earlier batches in this memoir are still unassigned.']);

  at('19:15:28');const w=worker(e,m.memoir,original);prepare(e,w.token,m.index);prepare(e,w.token,child);
  assert.deepEqual(call(b,a.token,'wait',{batch:saved}).updates,['2026-10-17 19:15 UTC: a scribe started; it reads the pages it needs before writing.']);
  // The reorganization protects the page the save targets; the scribe hands off to wait for it.
  at('19:16:10');e.reorganizationProtect(r.token,[m.index],false,key());
  at('19:17:52');const wait=blocked(e,w.token,m.index);e.tasks.handoff(w.token,'Wait for the index protection, then integrate the pencils.',key(),wait);
  const waiting=call(b,a.token,'wait',{batch:saved});
  assert.equal(waiting.progress,'waiting');assert.match(waiting.meaning,/updates says what/);
  assert.equal(waiting.updates.at(-1),'2026-10-17 19:17 UTC: waiting: Memoir is reorganizing the page “Index” for size (started 2026-10-17 19:11 UTC); the scribe resumes when that finishes.');
  // The handoff text stays private: updates never quote it.
  assert.ok(!JSON.stringify(waiting.updates).includes('integrate the pencils'));
  // The runner records a brief resource pause the way the durable runner does.
  at('19:19:07');e.store.event(m.memoir,`memory:${m.memoir}`,'memoir',w.task,'runner_paused',{reason:'resource_pause'},e.now());
  e.reorganizationAbandon(r.token,'Leave the existing page intact; defer structural work.',key());
  const cleared=call(b,a.token,'wait',{batch:saved});
  assert.equal(cleared.updates.at(-2),'2026-10-17 19:19 UTC: processing paused.');
  assert.equal(cleared.updates.at(-1),'The reorganization it waited for has finished; the scribe resumes when one is free.');

  at('19:19:29');const n=e.tasks.start(w.task,key(),key());prepare(e,n.token,n.entry);for(const p of n.required)prepare(e,n.token,p);prepare(e,n.token,m.index);prepare(e,n.token,child);
  at('19:21:00');e.prepareEdit(n.token,m.index);e.draft(n.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+'\n\nThe workshop bought blue pencils.'),key());
  // Quiet retries leave the drafts grouped as a single visible milestone.
  e.tasks.pauseForInference(w.task,'run-retry','call-1',{nextRetryAt:e.now(),attempt:1});
  e.store.event(m.memoir,'fixture','memoir',w.task,'runner_paused',{reason:'inference_attention'},e.now());
  e.tasks.clearProcessingPause(w.task,'run-retry');
  at('19:22:40');e.prepareEdit(n.token,child);e.draft(n.token,child,markdown('Workshop supplies',workshopOpening+'\n\nThe workshop keeps spare blue pencils.'),key());
  at('19:24:43');e.publish(n.token,e.review(n.token,'Pencils','Integrate the fictional receipt.',[],key()).token,key());
  at('19:27:27');e.batches.confirm(n.token,{item:e.store.get(saved)!.data.items[0].item,result:'saved',pages:[m.index,child]},key());e.tasks.finish(n.token,'success','Saved the blue pencils on the index and supplies pages.',key());
  const done=call(b,a.token,'wait',{batch:saved});
  // A reply replaces updates in wait; the recorded timeline stays derivable.
  assert.equal(done.progress,'completed');assert.match(done.reply,/^Saved the blue pencils on the index and supplies pages\.\n\nItem \d+: saved in “Index” \(index\), “Workshop supplies”/);assert.equal(done.updates,undefined);
  assert.deepEqual(batchUpdates(e,e.store.get(saved)!,page=>e.readablePageTitle(s.token,page)),[
   '2026-10-17 19:17 UTC: waiting: Memoir is reorganizing the page “Index” for size (started 2026-10-17 19:11 UTC); the scribe resumes when that finishes.',
   '2026-10-17 19:19 UTC: processing paused.',
   '2026-10-17 19:19 UTC: resumed in a new session (2 so far); it re-reads before continuing.',
   '2026-10-17 19:22 UTC: drafting; 2 page drafts saved.',
   '2026-10-17 19:24 UTC: published changes.',
   '2026-10-17 19:27 UTC: answered.',
  ]);
  // The queued second batch now waits behind nothing; the list view stays metadata only.
  assert.deepEqual(call(b,a.token,'wait',{batch:second}).updates,['Waiting for a scribe to start.']);
  assert.equal(call(b,a.token,'sent',{}).batches[0].updates,undefined);
 }finally{e.close();}
});

test('a page the contributor cannot read stays generic in updates (#411)',()=>{
 const {e,m,a,s,at}=workshop();try{
  // A second, ordinary contributor; editor memory is readable by the owner only.
  const c=e.createAccount(m.memoir,'Contributor'),cs=e.contexts.open(c.token,'contributor');prepare(e,cs.token,cs.entry);prepare(e,cs.token,m.index);
  const sent=sendMemory(e,cs.token,'The workshop closes at five.',{source:{title:'Fictional note',content:'The workshop closes at five.'}});
  at('19:30:00');const w=worker(e,m.memoir,sent.batch);
  const hidden=e.store.get(e.store.get(m.editor)!.data.index)!;
  // Fictional recorded wait on a page outside this contributor's reading.
  e.store.event(m.memoir,`memory:${m.memoir}`,'memoir',w.task,'handoff',{session:w.session,text:'Private handoff.',maintenanceWait:{page:hidden.id,task:'task-fictional',revision:'r'}},e.now());
  const updates=call(new MemoryBridge(e,c.token),c.token,'wait',{batch:sent.batch}).updates;
  assert.equal(updates.at(-1),'2026-10-17 19:30 UTC: waiting: Memoir is reorganizing a page in this memoir; the scribe resumes when that finishes.');
  assert.ok(!JSON.stringify(updates).includes(hidden.data.title));
  // The same recorded wait names the page for a reader who may read it.
  const named=batchUpdates(e,e.store.get(sent.batch)!,page=>e.readablePageTitle(s.token,page));
  assert.match(named.at(-1)!,new RegExp(`the page “${hidden.data.title}”`));
 }finally{e.close();}
});

test('progress describes non-size native editorial work without inventing a size reason',()=>{
 const {e,m,s}=nativeSetup();try{
  prepare(e,s.token,m.index);
  e.unsent.add(s.token,m.memoir,{kind:'message',text:'Please review the workshop orientation.'},key());e.unsent.send(s.token,m.memoir,key());
  const editor=e.editor.launch(m.memoir,{},key());assert.ok(editor.task);
  const sent=sendMemory(e,s.token,'The orientation route was clear.'),w=worker(e,m.memoir,sent.batch);
  e.store.event(m.memoir,'fixture','memoir',w.task,'handoff',{session:w.session,text:'Private reasoning.',maintenanceWait:{page:m.index,task:editor.task,revision:e.latestRevision(m.index)}},e.now());
  const updates=batchUpdates(e,e.store.get(sent.batch)!,page=>e.readablePageTitle(s.token,page));
  assert.match(updates.at(-1)!,/reorganizing the page “Index” \(started /);
  assert.doesNotMatch(updates.join(' '),/for size|Private reasoning/);
 }finally{e.close();}
});

test('wait dates progress across midnight and shows a release only for a visible hold on that run',()=>{
 let now='2026-12-31T23:59:45.000Z';
 const {e,m,a,s}=nativeSetup(()=>now);try{
  prepare(e,s.token,m.index);
  const {batch}=sendMemory(e,s.token,'The workshop closes at five.'),b=new MemoryBridge(e,a.token);
  const wait=()=>call(b,a.token,'wait',{batch});
  const task=e.tasks.launchBatch(batch,key()).task;
  assert.match(wait().updates[0],/^2026-12-31 23:59 UTC: assigned/);
  const started=e.tasks.start(task,key(),key()),initial=wait().updates;
  assert.match(initial[0],/^2026-12-31 23:59 UTC: a scribe started/);
  now='2027-01-01T00:00:15.000Z';
  const run='run-fictional';
  e.tasks.pauseForInference(task,run,'attempt',{nextRetryAt:now,attempt:1});
  assert.deepEqual(wait().updates,initial);
  e.tasks.clearProcessingPause(task,run);
  assert.deepEqual(wait().updates,initial);
  e.tasks.pauseForInference(task,run,'hold',undefined,'report');
  const paused=wait();
  assert.equal(paused.progress,'paused');assert.deepEqual(paused.processingPause,{next:'administrator_review'});
  assert.match(paused.updates.at(-1),/^2027-01-01 00:00 UTC: .*administrator/);
  // A mismatched historical release cannot explain this pause.
  e.store.event(m.memoir,'fixture','memoir',task,'processing_continued',{task,run:'other'},now);
  assert.deepEqual(wait().updates,paused.updates);
  now='2027-01-01T00:01:15.000Z';
  e.tasks.clearProcessingPause(task,run);
  const released=wait();
  assert.deepEqual(released.updates,[...paused.updates,'2027-01-01 00:01 UTC: the pause ended.']);
  e.tasks.pauseForInference(task,run,'next',{nextRetryAt:now,attempt:1});
  e.tasks.clearProcessingPause(task,run);
  assert.deepEqual(wait().updates,released.updates);
  assert.ok(!JSON.stringify(released).includes(started.session));
  e.store.event(m.memoir,'fixture','memoir',task,'runner_paused',{reason:'resource_pause',server:true},now);
  assert.match(wait().updates.at(-1),/paused for this memoir pending administrator action/);
 }finally{e.close();}
});
