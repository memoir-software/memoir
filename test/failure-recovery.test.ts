import {dirname} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {hostname} from 'node:os';
import {spawnSync} from 'node:child_process';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {row} from '../src/store.ts';
import {previewFailure} from '../src/failure-recovery.ts';
import {setup,prepare,worker,editor,markdown,sendMemory,sendReport,answerReport} from './helpers.ts';
const key=()=>crypto.randomUUID();
const closingStatement='Mara, the fictional workshop coordinator, says the visitor doors close at five. This statement concerns the visitor entrance rather than staff access, deliveries or emergency exits, whose arrangements are not supplied. Mara has not named a calendar date, a time zone or a recurring schedule, so the closing time cannot establish opening hours for every day. Visitors planning a particular visit still need those missing details. Keep the reported closing time separate from any gate-opening information: knowing when one entrance closes does not establish when another entrance becomes available.';
function settle(e:Engine,path:string,task:string,operation=key()) {
 const plan=previewFailure(path,task);
 return e.tasks.settleFailure(task,plan.review,{processesStopped:true,effectsReviewed:true,reason:'Confirmed fictional worker stopped after infrastructure failure.'},operation);
}
/** Synthetic fixture condition after domain failure settlement; no private
 * availability-repair command or new native recovery guarantee is exercised. */
function resumeAfterRepair(e:Engine,_path:string){
 for(const r of e.store.list('incident',{state:'active'})){r.state='resolved';e.store.put(r);}
}

function request(e:Engine,token:string) {
 const sent=sendMemory(e,token,'Remember when the doors close.',{source:{title:'Fictional statement',content:'Doors close at five.'}});
 return {request:sent.batch,batch:sent.batch,source:sent.sources[0]};
}
/** Two memory items in one batch from one context. */
function twoItems(e:Engine,token:string,memoir:string) {
 e.unsent.source(token,memoir,{title:'Fictional statement',content:`${closingStatement} The gate opens at nine.`},key());
 e.unsent.add(token,memoir,{kind:'report',text:'Remember when the doors close.'},key());e.unsent.add(token,memoir,{kind:'report',text:'Remember when the gate opens.'},key());
 const batch=e.unsent.send(token,memoir,key()).batches[0].batch;return {batch,source:e.store.get(batch)!.data.sources[0] as string,items:e.store.get(batch)!.data.items.map((i:any)=>i.item) as number[]};
}

test('host settlement preserves publication, confirmations and the unsent items, answers failure honestly and never relaunches',()=>{
 const f=setup(),{m,s,path}=f;let e=f.e;try{
 const sent=twoItems(e,s.token,m.memoir),w=worker(e,m.memoir,sent.batch);prepare(e,w.token,m.index);
 e.batches.read(w.token);assert.equal(e.sourceRead(w.token,sent.source).content,`${closingStatement} The gate opens at nine.`);
 const body=`${closingStatement}[^1]\n\n[^1]: ${sent.source} Fictional coordinator statement.`;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
 const review=e.review(w.token,'Save closing time','Preserve supplied testimony.',[sent.source],key());const publication=e.publish(w.token,review.token,key());
 e.batches.confirm(w.token,{item:sent.items[0],result:'saved',pages:[m.index]},key());
 e.unsent.add(w.token,m.memoir,{kind:'report',text:'The date remains unspecified.'},key());
 const savedPage=e.store.get(m.index)!,savedPublication=e.store.get(publication.publication)!;
 assert.equal(savedPage.data.body,body);assert.deepEqual(e.publicationRead(w.token,publication.publication).sources,[sent.source]);
 const confirmations=e.store.get(sent.batch)!.data.confirmations,unsent=e.store.get(`unsent:${w.session}:${m.memoir}`)!;
 assert.deepEqual(Object.keys(confirmations),[String(sent.items[0])]);assert.equal(confirmations[sent.items[1]],undefined);
 assert.equal(unsent.data.items[0].text,'The date remains unspecified.');
 const batchCount=e.store.list('batch').length;
 e.tasks.alarm(w.task,'PRIVATE provider detail, never a notification body');
 assert.equal(e.store.get(sent.batch)!.data.executionFailure.state,'fault');assert.equal(e.batches.wait(s.token,sent.batch).progress,'needs_attention');
 const before=e.store.list('task').length,plan=previewFailure(path,w.task),operation=key();
 const args={processesStopped:true,effectsReviewed:true,reason:'Verified fictional cessation and saved effects.'};
 const result=e.tasks.settleFailure(w.task,plan.review,args,operation);
 assert.deepEqual(result,{task:w.task,status:'failed',completion:null,answered:[sent.batch],relaunched:false,incidentsCleared:false,protectionReleased:false});
 assert.deepEqual(e.tasks.settleFailure(w.task,plan.review,args,operation),result);
 assert.equal(e.tasks.status(w.task).state,'failed');assert.equal(e.store.list('task').length,before);assert.equal(e.store.list('publication',{parent:w.task}).length,1);
 assert.ok(e.store.get(publication.publication));assert.equal(e.store.get(`unsent:${w.session}:${m.memoir}`)!.data.items.length,1);
 const answered=e.store.get(sent.batch)!;assert.equal(answered.state,'replied');assert.equal(answered.data.reply.failed,true);assert.equal(answered.data.task,w.task);assert.equal(answered.data.confirmations[sent.items[0]].result,'saved');
 assert.equal(e.store.get(w.task)!.data.completion,null);assert.equal(e.store.get(w.session)!.state,'ended');
 assert.equal(e.store.get(sent.batch)!.data.executionFailure.state,'failed');assert.equal(e.store.list('incident',{state:'active'}).length,1);
 assert.equal(e.batches.wait(s.token,sent.batch).progress,'failed');
 const reply=e.store.get(sent.batch)!.data.reply,incidents=e.store.list('incident',{state:'active'});
 assert.equal(reply.author,'engine');assert.equal(reply.outcome,'unable');assert.match(reply.text,/system failure notice, not a scribe result/);assert.match(reply.text,/will not retry/);assert.doesNotMatch(reply.text,/PRIVATE/);
 const retained=()=>{
  assert.deepEqual(e.store.get(m.index),savedPage);assert.deepEqual(e.store.get(publication.publication),savedPublication);
  assert.deepEqual(e.store.get(sent.batch)!.data.confirmations,confirmations);assert.deepEqual(e.store.get(sent.batch)!.data.reply,reply);
  assert.deepEqual(e.store.get(unsent.id),unsent);assert.equal(e.store.list('batch').length,batchCount);
  assert.equal(e.store.list('task').length,before);assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(e.store.list('failure-settlement',{parent:w.task}).length,1);assert.deepEqual(e.store.list('incident',{state:'active'}),incidents);
  assert.equal(e.store.get(w.task)!.data.completion,null);assert.equal(e.tasks.status(w.task).state,'failed');
 };
 retained();e.close();e=openUnitEngine(dirname(path));retained();
 assert.deepEqual(e.tasks.settleFailure(w.task,plan.review,args,operation),result);retained();
 assert.equal(e.batches.wait(s.token,sent.batch).reply,reply.text);
 resumeAfterRepair(e,path);const waited=e.batches.wait(s.token,sent.batch);assert.equal(waited.progress,'failed');assert.equal(waited.reply,reply.text);
 prepare(e,s.token,m.index);e.read(s.token,m.index);const cited=e.sourceReadReference(s.token,m.index,'1').source;
 assert.equal(cited.id,sent.source);assert.equal(cited.content,`${closingStatement} The gate opens at nine.`);
 const notices=e.tasks.failureNotices(s.token);assert.equal(notices.items.length,2);assert.equal(JSON.stringify(notices).includes('PRIVATE'),false);
 assert.throws(()=>e.funding.beforeCall(w.task),{code:'task_not_running'});assert.throws(()=>e.tasks.start(w.task,key(),key()),{code:'task_not_pending'});
 }finally{e.close();}
});

test('review is read-only, acknowledgments required and intervening effects invalidate it',()=>{
 const {e,m,path}=setup();try{const t=worker(e,m.memoir),writes=e.store.writes;const plan=previewFailure(path,t.task);assert.equal(e.store.writes,writes);
 const second=openUnitEngine(dirname(path));try{second.store.db.exec('BEGIN IMMEDIATE');assert.equal(previewFailure(path,t.task).review,plan.review);second.store.db.exec('ROLLBACK');}finally{second.close();}
 assert.throws(()=>e.tasks.settleFailure(t.task,plan.review,{processesStopped:false,effectsReviewed:true,reason:'x'},key()),{code:'recovery_acknowledgments'});
 e.tasks.scratchpad(t.token,'New work after review.',key());assert.throws(()=>e.tasks.settleFailure(t.task,plan.review,{processesStopped:true,effectsReviewed:true,reason:'x'},key()),{code:'stale_failure_review'});
 assert.equal(e.tasks.status(t.task).state,'running');assert.equal(e.store.list('failure').length,0);
 }finally{e.close();}
});

test('known live or foreign runner owner cannot be asserted away; dead local owner may settle',()=>{
 const {e,m,path}=setup();try{const t=worker(e,m.memoir),run=row('runner',key(),e.store.get(t.task)!.memoir,{task:t.task,session:t.session,phase:'tools',calls:1,owner:{pid:process.pid,host:hostname()}},'',t.task,'running');e.store.put(run);
 assert.throws(()=>settle(e,path,t.task),{code:'runner_still_alive'});assert.throws(()=>e.tasks.failTask(t.task,'Not stopped'),{code:'runner_still_alive'});
 run.data.owner.host='another-host';e.store.put(run);assert.throws(()=>settle(e,path,t.task),{code:'runner_cessation_unverified'});
 const child=spawnSync(process.execPath,['-e','process.exit(0)']);assert.equal(child.status,0);run.data.owner={host:hostname(),pid:child.pid};e.store.put(run);
 settle(e,path,t.task);assert.equal(e.store.get(run.id)!.state,'failed');assert.equal(e.store.get(run.id)!.data.owner,null);
 }finally{e.close();}
});

test('late alarms never reopen failed or completed work, and never erase a completion',()=>{
 const {e,m,path}=setup();try{const t=worker(e,m.memoir);prepare(e,t.token,m.index);e.tasks.finish(t.token,'success','Done.',key());e.tasks.alarm(t.task,'Late provider failure');assert.equal(e.tasks.status(t.task).state,'finished');assert.equal(e.store.get(t.task)!.data.completion,'Done.');
 // A separate admitted unit avoids the deliberately retained serious incident.
 const peer=setup();try{const failed=worker(peer.e,peer.m.memoir);settle(peer.e,peer.path,failed.task);peer.e.tasks.alarm(failed.task,'Another late provider failure');assert.equal(peer.e.tasks.status(failed.task).state,'failed');}finally{peer.e.close();}
 }finally{e.close();}
});

test('editor failure after all replies still carries unfinished care, while active incidents block dispatch',()=>{
 const f=setup(),{m,s,path}=f;let e=f.e;const now='2026-10-07T12:00:00.000Z';Object.defineProperty(e,'now',{value:()=>now});try{
 const reports=['I could not find the visitor entrance from the index.','The gate label was unclear when planning a visit.','The closing-time qualification helped once I found it.'].map(text=>{
  const batch=sendReport(e,s.token,text).batch,issue=answerReport(e,m.memoir,batch,'attention',text);
  return {batch:e.store.get(batch)!,issue:e.store.get(issue)!};
 });
 assert.equal(e.editor.eligibility(m.memoir).eligible,true);
 for(const r of reports){assert.equal(r.batch.state,'replied');assert.match(r.batch.data.reply.text,/^Returned findings\.\n\nItem \d+: no page change: Recorded the observation\.\n\nEditorial observations retained:/);assert.equal(e.tasks.status(r.batch.data.task).state,'finished');assert.equal(r.issue.state,'pending');}
 const mgr=e.editor.launch(m.memoir,{},key());assert.ok(mgr.task);
 const ms=e.tasks.start(mgr.task!,key(),key());prepare(e,ms.token,ms.entry);for(const p of ms.required)prepare(e,ms.token,p);
 const work=e.editor.attention(ms.token).work!;assert.equal(work.kind,'issues');assert.equal(work.page,m.index);assert.deepEqual(work.issues,reports.map(r=>r.issue.id));
 for(const r of reports){assert.equal(e.store.get(r.issue.id)!.data.claim,mgr.task);assert.equal(e.batches.issueRead(ms.token,r.issue.id,0,16000).complete,true);}
 assert.equal(e.editor.eligibility(m.memoir).eligible,false);
 const plan=previewFailure(path,mgr.task!),operation=key(),args={processesStopped:true,effectsReviewed:true,reason:'Stopped before considering the opened observations.'};
 const result=e.tasks.settleFailure(mgr.task!,plan.review,args,operation);assert.deepEqual(result.answered,[]);
 const before=e.store.writes;assert.deepEqual(e.editor.eligibility(m.memoir),{eligible:true,reason:'activity'});assert.equal(e.store.writes,before);
 const returned=()=>{
  for(const r of reports){assert.deepEqual(e.store.get(r.batch.id),r.batch);assert.deepEqual(e.store.get(r.issue.id),r.issue);}
  assert.deepEqual(e.editor.candidates(m.memoir),[workWithoutClaim]);assert.equal(e.tasks.status(mgr.task!).state,'failed');
  assert.equal(e.store.get(mgr.task!)!.data.completion,null);assert.equal(e.store.list('task').length,4);assert.equal(e.store.list('publication').length,0);
 };
 const workWithoutClaim={id:`issues:${m.index}`,memoir:m.memoir,kind:'issues',page:m.index,issues:reports.map(r=>r.issue.id)};
 returned();e.close();e=openUnitEngine(dirname(path));Object.defineProperty(e,'now',{value:()=>now});returned();
 assert.deepEqual(e.tasks.settleFailure(mgr.task!,plan.review,args,operation),result);returned();
 assert.equal(e.editor.eligibility(m.memoir).eligible,true); // No clock advance: unresolved conditions, not a daily retry.
 e.tasks.alarm(mgr.task!,'PRIVATE fault still needs investigation');
 const incident=e.store.list('incident',{state:'active'});assert.equal(incident.length,1);
 assert.equal(e.editor.eligibility(m.memoir).reason,'serious_alarm');assert.equal(e.editor.launch(m.memoir,{},key()).status,'serious_alarm');returned();
 e.close();e=openUnitEngine(dirname(path));returned();assert.deepEqual(e.store.list('incident',{state:'active'}),incident);
 assert.equal(e.editor.launch(m.memoir,{},key()).status,'serious_alarm');assert.throws(()=>e.tasks.start(mgr.task!,key(),key()),{code:'task_not_pending'});

 }finally{e.close();}
});

test('notices are account-scoped, request senders are informed, and raw private failure detail stays private',()=>{
 const {e,m,s,path}=setup();try{
 const other=e.createAccount(m.memoir,'Contributor'),os=e.contexts.open(other.token,key());prepare(e,os.token,os.entry);const r=request(e,os.token),w=worker(e,m.memoir,r.request);
 e.tasks.alarm(w.task,'PRIVATE_AUTH_PAYLOAD');assert.doesNotMatch(JSON.stringify(e.tasks.failureNotices(os.token)),/PRIVATE_AUTH/);
 const retained=e.store.list('message').filter(r=>r.data.kind==='execution-failure'&&r.data.recipient===other.account);
 assert.equal(retained.length,1);assert.equal(retained[0].data.task,w.task);assert.deepEqual(retained[0].data.requests,[r.request]);assert.doesNotMatch(JSON.stringify(retained),/PRIVATE_AUTH/);
 settle(e,path,w.task);assert.deepEqual(e.store.get(retained[0].id),retained[0]);
 resumeAfterRepair(e,path);const cursor=e.tasks.failureNotices(os.token).items[0].cursor;
 assert.equal(e.tasks.failureNotices(os.token,Number(cursor)).items[0].taskState,'failed');
 const own=e.tasks.failureNotices(os.token);assert.equal(own.items.length,2);assert.deepEqual(own.items[0].requests,[r.request]);assert.equal(JSON.stringify(own).includes('PRIVATE_AUTH'),false);
 const stranger=e.createAccount(m.memoir,'Other reader'),ss=e.contexts.open(stranger.token,key());prepare(e,ss.token,ss.entry);assert.equal(e.tasks.failureNotices(ss.token).items.length,0);assert.throws(()=>e.tasks.inspect(ss.token,w.task),{code:'unavailable'});
 for(const token of [os.token,s.token]){
   const status=e.tasks.inspect(token,w.task);
   assert.equal(status.state,'failed');assert.doesNotMatch(JSON.stringify(status),/PRIVATE_AUTH_PAYLOAD|Confirmed fictional worker/);
 }
 assert.equal(e.tasks.failureNotices(s.token).items.length,2);
 }finally{e.close();}
});

test('settling a protected structural writer preserves its branch, reviewer and protection for host recovery',()=>{
 const f=setup(),{m,s,path}=f;let e=f.e;try{
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index','Fictional detail with a meaningful qualification. '.repeat(200)),key());const pr=e.review(w.token,'Grow fixture','Retain fictional details.',[],key());e.publish(w.token,pr.token,key());e.tasks.finish(w.token,'success','Added fixture details.',key());
 const auto=e.editor.launch(e.budgetMemoir(m.memoir),{},key());const writer=e.tasks.start(auto.task!,key(),key());prepare(e,writer.token,writer.entry);for(const page of writer.required)prepare(e,writer.token,page);
 e.tasks.scratchpad(writer.token,'Investigate and preserve the details.',key());e.reorganizationCheck(writer.token,{original:'Fictional testimony checked.',preservation:'Draft retains supported meaning.',connections:'Connections checked.'},key());e.reorganizationProtect(writer.token,[m.index],false,key());
 e.prepareEdit(writer.token,m.index);const draft=e.draft(writer.token,m.index,markdown('Index','This fictional workshop draft proposes organizing the retained qualification before the repeated working detail. The published index remains the reference for readers until the editor has checked what the rearrangement preserves and obtained independent review. The proposal is unfinished: its short introduction does not by itself demonstrate that every useful detail has found a suitable home, and the original oversized page still needs maintenance. Keeping this draft records the direction being investigated without turning it into a claim that the restructuring has succeeded or that the published size condition has been met.'),key());const stage=e.review(writer.token,'Prepare revision','Proposed draft remains private until independent review.',[],key());
 const page=e.store.get(m.index)!,drafts=e.store.list('draft',{actor:auto.task!,state:'active'}),freezes=e.store.list('freeze',{actor:auto.task!,state:'active'}),review=e.store.get(stage.token)!,reviewer=e.store.get(stage.reviewers![0])!;
 assert.equal(drafts.length,1);assert.equal(freezes.length,1);assert.equal(reviewer.state,'pending');assert.equal(e.store.get(draft.page)!.kind,'page');
 const work=e.editor.attention(writer.token).work!;assert.equal(work.kind,'size');assert.equal(work.page,m.index);assert.equal(work.maximum,4000);
 const pendingMaintenance=structuredClone(e.store.get(work.id)!);pendingMaintenance.state='pending';pendingMaintenance.actor='';delete pendingMaintenance.data.editorTask;
 const plan=previewFailure(path,auto.task!),operation=key(),args={processesStopped:true,effectsReviewed:true,reason:'Verified fictional cessation with an unfinished protected draft.'};
 const result=e.tasks.settleFailure(auto.task!,plan.review,args,operation);
 assert.deepEqual(result,{task:auto.task!,status:'failed',completion:null,answered:[],relaunched:false,incidentsCleared:false,protectionReleased:false});
 const incidents=e.store.list('incident',{memoir:m.memoir,state:'active'});assert.equal(incidents.length,1);assert.equal(incidents[0].data.cause,'stranded_protection');assert.equal(incidents[0].data.task,auto.task);
 const settledTasks=e.store.list('task');
 const retained=()=>{
  assert.deepEqual(e.store.get(m.index),page);assert.deepEqual(e.store.list('draft',{actor:auto.task!,state:'active'}),drafts);assert.deepEqual(e.store.list('freeze',{actor:auto.task!,state:'active'}),freezes);
  assert.deepEqual(e.store.get(stage.token),review);assert.deepEqual(e.store.get(reviewer.id),reviewer);assert.deepEqual(e.store.list('incident',{memoir:m.memoir,state:'active'}),incidents);
  assert.deepEqual(e.store.get(work.id),pendingMaintenance,'settlement releases the claim but preserves the exact pending size condition');
  assert.deepEqual(e.editor.candidates(m.memoir),[],'the retained protection still excludes size dispatch despite its terminal holder');
  assert.equal(e.editor.launch(m.memoir,{},key()).status,'serious_alarm');assert.deepEqual(e.store.list('task'),settledTasks);assert.equal(e.tasks.status(auto.task!).state,'failed');assert.equal(e.store.get(auto.task!)!.data.completion,null);
  assert.equal(e.store.list('publication',{parent:auto.task!}).length,0);assert.equal(e.store.list('failure-settlement',{parent:auto.task!}).length,1);
 };
 retained();assert.deepEqual(e.tasks.settleFailure(auto.task!,plan.review,args,operation),result);retained();
 e.close();e=openUnitEngine(dirname(path));retained();assert.deepEqual(e.tasks.settleFailure(auto.task!,plan.review,args,operation),result);retained();
 // The stranded protection holds processing, not reading or the safe notice.
 assert.throws(()=>e.funding.checkTaskResources(auto.task!),{code:'processing_paused'});assert.equal(e.tasks.failureNotices(s.token).items.length,1);
 const notices=e.store.list('message').filter(r=>r.data.kind==='execution-failure');assert.equal(notices.length,1);assert.equal(notices[0].data.recipient,f.a.account);assert.equal(notices[0].data.task,auto.task);assert.equal(notices[0].data.taskState,'failed');assert.doesNotMatch(JSON.stringify(notices),/unfinished protected draft|fictional organization/);
 assert.throws(()=>e.tasks.start(auto.task!,key(),key()),{code:'task_not_pending'});

 }finally{e.close();}
});

test('reviewed reconciliation answers only the failed batch and preserves active incidents',()=>{
 const {e,m,s,path,a}=setup();try{
  const first={request:twoItems(e,s.token,m.memoir).batch,batch:''};first.batch=first.request;const w=worker(e,m.memoir,first.request);
  e.tasks.alarm(w.task,'PRIVATE failure cause');e.tasks.failTask(w.task,'Confirmed old failure');
  const before=e.store.get(first.request)!;assert.equal(before.state,'pending');
  const plan=previewFailure(path,w.task);assert.deepEqual(plan.failureReplies,[first.request]);
  const args={processesStopped:true,effectsReviewed:true,reason:'Checked later replacement; conclude old failed originals without replay.'};
  assert.throws(()=>e.tasks.settleFailureReplies(w.task,plan.review,{...args,effectsReviewed:false},key()),{code:'recovery_acknowledgments'});
  e.store.event(m.memoir,a.account,'private',w.task,'later-evidence',{},e.now());
  assert.throws(()=>e.tasks.settleFailureReplies(w.task,plan.review,args,key()),{code:'stale_failure_review'});
  const fresh=previewFailure(path,w.task),operation=key(),result=e.tasks.settleFailureReplies(w.task,fresh.review,args,operation);
  assert.deepEqual(e.tasks.settleFailureReplies(w.task,fresh.review,args,operation),result);
  assert.deepEqual(result.answered,[first.request]);assert.equal(e.store.get(w.task)!.state,'failed');assert.equal(e.store.get(w.task)!.data.completion,null);
  assert.equal(e.store.list('incident',{state:'active'}).length,1);assert.equal(e.store.list('task').length,1);
  assert.equal(e.batches.wait(s.token,first.batch).progress,'failed');
  resumeAfterRepair(e,path);
  const waited=e.batches.wait(s.token,first.batch),reply=e.store.get(first.request)!.data;assert.equal(waited.progress,'failed');assert.equal(waited.reply,reply.reply.text);
  assert.equal(reply.reply.author,'engine');assert.equal(reply.reply.failed,true);assert.equal(reply.reply.outcome,'unable');
  assert.doesNotMatch(reply.reply.text,/PRIVATE/);assert.match(reply.reply.text,/replacement may already/);
  assert.throws(()=>e.tasks.start(w.task,key(),key()),{code:'task_not_pending'});
 }finally{e.close();}
});

test('failure reconciliation refuses active tasks and originals reassigned to another task',()=>{
 const {e,m,s,path}=setup();try{
  const r=request(e,s.token),w=worker(e,m.memoir,r.request),c={processesStopped:true,effectsReviewed:true,reason:'Reviewed fixture.'};
  assert.throws(()=>e.tasks.settleFailureReplies(w.task,previewFailure(path,w.task).review,c,key()),{code:'task_not_failed'});
  e.tasks.failTask(w.task,'Historical failure');const message=e.store.get(r.request)!;message.data.executionFailure.task='a-later-task';e.store.put(message);
  assert.throws(()=>e.tasks.settleFailureReplies(w.task,previewFailure(path,w.task).review,c,key()),{code:'original_reassigned'});
  assert.equal(e.store.get(r.request)!.state,'pending');
 }finally{e.close();}
});
