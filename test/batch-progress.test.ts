import test from 'node:test';
import assert from 'node:assert/strict';
import {failurePlan} from '../src/failure-state.ts';
import {Engine} from '../src/engine/core.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {shortHandles} from '../src/handles.ts';
import {row} from '../src/store.ts';
import {setup,prepare,worker,markdown,sendMemory} from './helpers.ts';
const key=()=>crypto.randomUUID();
const workshopOpening='These workshop notes explain how volunteers prepare shared sessions and interpret the records left by earlier participants. Equipment, terminology and plans are recorded together with the conditions that make each detail useful, so a later reader can tell an observation from a general operating rule. The current guidance leads, while dated results and unsettled questions remain identifiable. People use these notes to coordinate practical work without assuming that a past arrangement still applies. The sections below organize the particular details and point to their supporting evidence where an original statement is available.';
const decode=(r:any)=>JSON.parse(r.content[0].text);
const raw=(b:MemoryBridge,name:string,args:any={})=>b.call(name,{memoir:'memoir',...args},'contributor',key());
const call=(b:MemoryBridge,name:string,args:any={})=>decode(raw(b,name,args));
function send(e:Engine,token:string,text:string) {
 const sent=sendMemory(e,token,text,{source:{title:'Fictional statement',content:text}});return {batch:sent.batch,original:sent.batch,source:sent.sources[0]};
}

test('a contributor learns what happened to each batch: queued, saving, saved with pages, partial, paused, stuck (#113)',()=>{
 const {e,m,a,s}=setup();try{
  const b=new MemoryBridge(e,a.token);raw(b,'read',{memoir:'system',page:'index'});raw(b,'read',{memoir:'system',page:'external'});
  const one=send(e,s.token,'Doors close at five.'),two=send(e,s.token,'Deliveries end at four.'),three=send(e,s.token,'The doors close at five already.');
  const progress=()=>Object.fromEntries(call(b,'sent').batches.map((i:any)=>[i.batch,i]));
  let list=call(b,'sent');
  assert.deepEqual(list.batches.map((i:any)=>i.progress),['queued','queued','queued']);
  assert.deepEqual(list.batches.map((i:any)=>i.batch),[three.batch,two.batch,one.batch]);
  assert.match(list.meanings.queued,/^Queued for a scribe/);assert.equal(Object.keys(list.meanings).length,1);

  // Each batch has its own scribe.
  const w=worker(e,m.memoir,one.batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  assert.equal(progress()[one.batch].progress,'processing');
  e.draft(w.token,m.index,markdown('Index',workshopOpening+`\n\nDoors close at five.[^1]\n\n[^1]: ${one.source} Statement.`),key());
  const published=e.publish(w.token,e.review(w.token,'Save closing time','Preserve supplied testimony.',[one.source],key()).token,key()).publication;
  e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index]},key());e.tasks.finish(w.token,'success','Saved the closing time on the index.',key());
  const answered=call(b,'wait',{batch:one.batch});
  assert.equal(answered.progress,'completed');assert.deepEqual(answered.published,[{publication:shortHandles(e.store,published),pages:['index']}]);
  assert.equal(answered.reply,'Saved the closing time on the index.\n\nItem 1: saved in “Index” (index).');assert.equal(answered.outcome,'success');
  assert.equal(answered.worker,undefined);assert.equal(answered.updates,undefined);

  // The scribe stops without answering: stuck, not retried.
  const w1=worker(e,m.memoir,two.batch);const failed=e.store.get(w1.task)!;failed.state='failed';e.store.put(failed);
  const stuck=call(b,'wait',{batch:two.batch});
  assert.equal(stuck.progress,'needs_attention');assert.match(stuck.meaning,/will not retry/);assert.equal(stuck.reply,undefined);
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).requests.find((r:any)=>r.id===two.batch).status,'needs_attention');
  const tasks=e.store.list('task').length;
  assert.equal(call(b,'wait',{batch:two.batch}).progress,'needs_attention');assert.equal(progress()[two.batch].progress,'needs_attention');
  assert.equal(e.store.list('task').length,tasks);assert.equal(e.store.get(w1.task)!.state,'failed');
  assert.equal(e.store.get(two.batch)!.data.task,w1.task);assert.equal(e.store.get(two.batch)!.data.reply,undefined);
  assert.ok(!e.work.pending([m.memoir],[]).pending.some(work=>work.id===two.batch||work.task===w1.task),'failed work is not requeued');

  // A provider pause, then a partial answer with the scribe's own verdict.
  const w2=worker(e,m.memoir,three.batch);const task=e.store.get(w2.task)!;
  task.data.processingPause={task:w2.task,run:'fixture',at:e.now(),reason:'inference_attention',next:'automatic_retry'};e.store.put(task);
  assert.equal(call(b,'wait',{batch:three.batch}).progress,'processing');
  e.resources.put(row('resource',task.data.resource,'',{available:false}));
  assert.equal(call(b,'wait',{batch:three.batch}).progress,'paused');
  e.resources.put(row('resource',task.data.resource,'',{available:true}));
  delete task.data.processingPause;e.store.put(task);
  prepare(e,w2.token,m.index);
  e.batches.confirm(w2.token,{item:3,result:'already_saved',pages:[m.index]},key());e.tasks.finish(w2.token,'partial','Already represented; nothing new saved.',key());
  const done=call(b,'wait',{batch:three.batch});
  assert.equal(done.progress,'completed');assert.equal(done.outcome,'partial');assert.equal(done.reply,'Already represented; nothing new saved.\n\nItem 3: already saved in “Index” (index).');
  assert.match(done.meaning,/reply says what was saved/);
  list=call(b,'sent');assert.deepEqual(Object.keys(list.meanings).sort(),['completed','needs_attention']);
 }finally{e.close();}
});

test('reviewed failure replies remain failed through bridge waiting, listing and human history',()=>{
 const {e,m,a,s}=setup();try{
  const b=new MemoryBridge(e,a.token);raw(b,'read',{memoir:'system',page:'index'});raw(b,'read',{memoir:'system',page:'external'});
  const r=send(e,s.token,'Fictional unprocessed request.'),w=worker(e,m.memoir,r.batch);
  e.tasks.failTask(w.task,'PRIVATE technical diagnosis');
  const {review}=failurePlan(e.store.db,w.task);
  e.tasks.settleFailureReplies(w.task,review,{processesStopped:true,effectsReviewed:true,reason:'Effects inspected.'},key());
  const result=call(b,'wait',{batch:r.batch});
  assert.equal(result.progress,'failed');assert.equal(result.outcome,'unable');assert.match(result.meaning,/system reply/);
  assert.equal(result.reply.includes('PRIVATE'),false);
  assert.equal(call(b,'sent').batches[0].progress,'failed');
  assert.equal(e.store.get(r.batch)!.data.reply.author,'engine');
  assert.equal((accountMonitor(e,a.token,{view:'done'}) as any).requests[0].status,'failed');
  assert.equal((accountMonitor(e,a.token,{view:'open'}) as any).requests.length,0);
 }finally{e.close();}
});

// Observed live: a due retry waiting only for a slot (#377) read as paused for minutes.
test('automatic recovery stays quiet in sent, wait, monitor and task inspection; administrator review stays visible',()=>{
 const {e,m,a,s}=setup();try{
  const b=new MemoryBridge(e,a.token);raw(b,'read',{memoir:'system',page:'index'});raw(b,'read',{memoir:'system',page:'external'});
  const one=send(e,s.token,'The gate opens at six.'),w=worker(e,m.memoir,one.batch),task=e.store.get(w.task)!;
  // As pauseForInference records it: on the task and its pending batch.
  const pause=(next:string,nextRetryAt?:string)=>{const p={task:w.task,run:'fixture',at:'2026-01-01T00:00:00.000Z',reason:'inference_attention',next,...(nextRetryAt?{nextRetryAt,attempt:1}:{})};
    task.data.processingPause=p;e.store.put(task);const batch=e.store.get(one.batch)!;batch.data.processingPause=p;e.store.put(batch);};
  const observe=()=>{const monitor=accountMonitor(e,a.token,{view:'open'}) as any;
    return {sent:call(b,'sent').batches[0].progress,wait:call(b,'wait',{batch:one.batch}),monitor,inspected:e.tasks.inspect(s.token,w.task,false) as any};};

  pause('automatic_retry','2026-01-01T00:00:30.000Z');
  // The shared resource delay a later success has not yet cleared is equally due.
  e.resources.put(row('resource',task.data.resource,'',{available:true,providerRetry:{attempt:1,at:'2026-01-01T00:00:00.000Z',nextRetryAt:'2026-01-01T00:00:30.000Z'}}));
  let seen=observe();
  assert.equal(seen.sent,'processing');assert.equal(seen.wait.progress,'processing');assert.equal(seen.wait.processingPause,undefined);
  assert.equal(seen.monitor.requests[0].status,'processing');assert.equal(seen.monitor.requests[0].task.paused,false);assert.equal(seen.monitor.requests[0].task.processing,null);
  assert.equal(seen.monitor.processingHealth.state,'no_recorded_problem');assert.deepEqual(seen.monitor.processingHealth.problems,[]);
  assert.equal(seen.inspected.processingPause,undefined);assert.equal(seen.inspected.state,'running');

  // A retry still ahead is equally quiet while bounded recovery works.
  pause('automatic_retry','2099-01-01T00:00:30.000Z');
  seen=observe();
  assert.equal(seen.sent,'processing');assert.equal(seen.wait.processingPause,undefined);
  assert.deepEqual(seen.monitor.processingHealth.problems,[]);assert.equal(seen.monitor.requests[0].task.paused,false);
  assert.equal(seen.inspected.processingPause,undefined);

  // Administrator review holds the work whatever the clock says.
  pause('administrator_review');
  seen=observe();
  assert.equal(seen.sent,'paused');assert.equal(seen.wait.processingPause.next,'administrator_review');
  assert.equal(seen.monitor.processingHealth.state,'attention_required');assert.equal(seen.monitor.requests[0].task.paused,true);
  assert.deepEqual(seen.inspected.processingPause,{next:'administrator_review'});
  const inspected=call(b,'task_inspect',{task:w.task}),handling=call(b,'task_inspect',{task:one.batch});
  assert.deepEqual(inspected.processingPause,{next:'administrator_review'});
  assert.equal(inspected.state,'running');assert.equal(inspected.batch,one.batch);
  assert.deepEqual(handling.processingPause,{next:'administrator_review'});assert.equal(handling.progress,'paused');
  assert.doesNotMatch(JSON.stringify([inspected,handling]),/gate opens|fixture/);
 }finally{e.close();}
});
