import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {row} from '../src/store.ts';
import {previewRepair} from '../src/host-repair.ts';
import {RecoveryInspection} from '../src/recovery-inspection.ts';
import {type RepairSelection} from '../src/repair-state.ts';
import {setup,prepare,worker,markdown,fixtureScribe} from './helpers.ts';
const key=()=>crypto.randomUUID();
const confirmation={processesStopped:true,effectsReviewed:true,causeRepaired:true,evidence:'PRIVATE: fixture defect repaired; saved publications, drafts and replies inspected.'};
function apply(e:Engine,path:string,selection:RepairSelection,operation=key()) {
  return e.tasks.repair(selection,previewRepair(path,selection).review,confirmation,operation);
}
function failed() {
  const f=setup(),w=worker(f.e,f.m.memoir);
  const incident=f.e.tasks.alarm(w.task,'PRIVATE: fixture execution fault').incident;f.e.tasks.failTask(w.task,'Confirmed fixture failure.');
  return {...f,w,selection:{task:w.task,incidents:[incident],abandonStage:false}};
}
function structural() {
  const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index','Fictional details retained with their qualifications. '.repeat(200)),key());
  e.publish(w.token,e.review(w.token,'Grow fixture','Fictional details for this scenario.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture prepared.',key());
  const launched=e.editor.launch(e.budgetMemoir(m.memoir),{},key()),task=launched.task!;
  const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const page of s.required)prepare(e,s.token,page);
  e.tasks.scratchpad(s.token,'Check the sources and reorganize without losing their meaning.',key());
  e.reorganizationCheck(s.token,{original:'Fixture sources checked.',preservation:'Draft preserves the fixture meaning.',connections:'Local connections checked.'},key());
  e.reorganizationProtect(s.token,[m.index],false,key());
  e.prepareEdit(s.token,m.index);e.draft(s.token,m.index,markdown('Index','The fictional workshop record distinguishes retained observations from proposed changes in how readers find them. Its existing details remain qualified by the conditions under which they were collected; reorganizing the page cannot convert those observations into general operating instructions. The proposed introduction is a working orientation for a future arrangement, not evidence that every useful detail has already been moved or that its preservation has been checked. Readers continue to rely on the published record while this alternative is investigated, including its unresolved need to place the longer supporting detail in a useful context.'),key());
  const review=e.review(s.token,'Propose structure','Preserve useful details.',[],key());
  e.tasks.failTask(task,'Fixture writer cannot continue.');
  const incidents=e.store.list('incident',{parent:task,state:'active'}).map(r=>r.id);
  return {...f,task,writer:s,review,selection:{task,incidents,abandonStage:true}};
}

test('repair resolves only selected incidents and retains terminal state, effects, notices and private evidence',()=>{
 const {e,m,s,a,path,w,selection}=failed();try{
  const other=e.tasks.alarm(w.task,'Different unresolved cause').incident;
  const tasks=e.store.list('task'),pages=e.store.list('page'),notices=e.store.list('message'),plan=previewRepair(path,selection),operation=key();
  assert.ok(notices.some(r=>r.data.kind==='execution-failure'&&r.data.recipient===a.account&&r.data.task===w.task));
  const result=e.tasks.repair(selection,plan.review,confirmation,operation);
  assert.deepEqual(e.tasks.repair(selection,plan.review,confirmation,operation),result);
  assert.equal(e.store.get(selection.incidents[0])!.state,'resolved');assert.equal(e.store.get(other)!.state,'active');
  assert.deepEqual(e.store.list('task'),tasks);assert.deepEqual(e.store.list('page'),pages);assert.deepEqual(e.store.list('message'),notices);
  // The unresolved task incident holds processing; reading its notices and record continues.
  assert.ok(e.tasks.failureNotices(s.token).items.length);
  assert.throws(()=>e.funding.checkTaskResources(w.task),{code:'processing_paused'});
  assert.equal(e.tasks.inspect(s.token,w.task).state,'failed');
  assert.equal(e.store.get(result.record)!.data.confirmation.evidence,confirmation.evidence);
  assert.equal(e.tasks.status(w.task).state,'failed');assert.throws(()=>e.tasks.start(w.task,key(),key()),{code:'task_not_pending'});
  const inspect=new RecoveryInspection(path);try{assert.equal(inspect.records(w.task,'host-repairs').items.length,1);assert.equal(inspect.evidence(result.record).record.kind,'host-repair');}finally{inspect.close();}
 }finally{e.close();}
});

test('stage abandonment resolves the stranded-protection incident settlement recorded; the preview lists every active incident and flags unselected ones (#513)',()=>{
 const {e,m,path,task,review}=structural();try{
  e.tasks.failTask(review.reviewers![0],'Fixture reviewer stopped.');
  // Settlement recorded the stranded-protection incident beside the writer's own alarm.
  const alarm=e.tasks.alarm(task,'PRIVATE: fixture writer fault before settlement').incident;
  const stranded=e.store.list('incident',{parent:task,state:'active'}).filter(i=>i.data.cause==='stranded_protection');
  assert.equal(stranded.length,1);assert.match(stranded[0].data.reason,/Stranded reorganization protection/);
  const unrelated=e.tasks.alarm(task,'PRIVATE: another cause the operator has not repaired').incident;
  // Selecting only the alarm: the preview shows all three, says the stranded
  // one goes with the abandonment, and warns that the unrelated one remains.
  const selection={task,incidents:[alarm],abandonStage:true},plan=previewRepair(path,selection);
  assert.equal(plan.eligible,true,JSON.stringify(plan.blockers));
  assert.deepEqual(plan.activeIncidents.map(i=>[i.id,i.selected,i.resolvedByAbandonment]),[[stranded[0].id,false,true],[alarm,true,false],[unrelated,false,false]]);
  assert.deepEqual(plan.remainingIncidents,[unrelated]);assert.match(plan.warning!,/not selected/);assert.match(plan.warning!,new RegExp(unrelated));
  // Without abandonment the stranded incident is not resolved by the repair.
  const incidentOnly=previewRepair(path,{...selection,abandonStage:false});
  assert.equal(incidentOnly.activeIncidents.find(i=>i.id===stranded[0].id)!.resolvedByAbandonment,false);assert.deepEqual(incidentOnly.remainingIncidents,[stranded[0].id,unrelated]);
  // A new incident after the preview invalidates its review.
  const later=e.tasks.alarm(task,'PRIVATE: later cause').incident;
  assert.throws(()=>e.tasks.repair(selection,plan.review,confirmation,key()),{code:'stale_repair_review'});
  const current=previewRepair(path,selection),repair=e.tasks.repair(selection,current.review,confirmation,key());
  assert.deepEqual(repair.incidentsResolved,[alarm,stranded[0].id]);assert.deepEqual(repair.incidentsRemaining,[unrelated,later]);
  assert.equal(repair.stageAbandoned,true);assert.deepEqual(repair.protectionReleased,[m.index]);
  for(const id of [alarm,stranded[0].id])assert.equal(e.store.get(id)!.state,'resolved');
  for(const id of [unrelated,later])assert.equal(e.store.get(id)!.state,'active');
  assert.equal(e.store.get(`freeze:${m.index}`)!.state,'released');
  // The memoir stays held by the incidents the operator left; repairing them needs no stage.
  assert.throws(()=>e.funding.checkTaskResources(task),{code:'processing_paused'});
  apply(e,path,{task,incidents:[unrelated,later],abandonStage:false});
  assert.equal(e.store.list('incident',{parent:task,state:'active'}).length,0);assert.doesNotThrow(()=>e.funding.checkTaskResources(task));
 }finally{e.close();}
});

test('structural repair waits for funded reviewers; preserves branch evidence and reopens ordinary writing',()=>{
 const f=structural(),{m,path,task,writer,review,selection}=f;let e=f.e;try{
  assert.equal(previewRepair(path,selection).eligible,false);assert.throws(()=>apply(e,path,selection),{code:'repair_children_unfinished'});
  assert.equal(e.tasks.status(review.reviewers![0]).state,'pending');
  e.tasks.failTask(review.reviewers![0],'Fixture reviewer cannot continue.');
  const before={pages:e.store.list('page'),drafts:e.store.list('draft',{actor:task}),review:e.store.get(review.token)!,tasks:e.store.list('task'),maintenance:e.store.list('maintenance')};
  assert.equal(before.drafts.length,1);assert.equal(before.maintenance.length,1);assert.equal(before.maintenance[0].state,'pending');
  const plan=previewRepair(path,selection),operation=key(),repair=e.tasks.repair(selection,plan.review,confirmation,operation);
  assert.equal(repair.stageAbandoned,true);assert.deepEqual(repair.protectionReleased,[m.index]);assert.equal(repair.relaunched,false);assert.equal(repair.taskState,'failed');
  const retained=()=>{
   assert.deepEqual(e.store.list('page'),before.pages);assert.deepEqual(e.store.list('task'),before.tasks);assert.deepEqual(e.store.list('maintenance'),before.maintenance);
   assert.equal(e.store.get(review.token)!.state,'abandoned');assert.deepEqual(e.store.get(review.token)!.data,before.review.data);
   for(const d of before.drafts){assert.equal(e.store.get(d.id)!.state,'abandoned');assert.deepEqual(e.store.get(d.id)!.data,d.data);}
   assert.equal(e.store.get(`freeze:${m.index}`)!.state,'released');assert.equal(e.store.list('host-repair',{parent:task}).length,1);
   assert.equal(e.store.list('incident',{state:'active'}).length,0);assert.equal(e.editor.eligibility(m.memoir).eligible,true);
   assert.equal(e.store.list('publication',{parent:task}).length,0);
  };
  retained();assert.deepEqual(e.tasks.repair(selection,plan.review,confirmation,operation),repair);retained();
  e.close();e=openUnitEngine(dirname(path));retained();assert.deepEqual(e.tasks.repair(selection,plan.review,confirmation,operation),repair);retained();
  assert.throws(()=>e.publish(writer.token,review.token,key()),{code:'unavailable'});
  const next=worker(e,m.memoir);prepare(e,next.token,m.index);e.prepareEdit(next.token,m.index);
  const body=e.store.get(m.index)!.data.body;
  e.draft(next.token,m.index,markdown('Index',body+'\n\nThe proposed reorganization was abandoned without publication. The existing qualified details remain here for later editorial work.'),key());
  const published=e.publish(next.token,e.review(next.token,'Retain the record after repair','Preserve existing fictional details and distinguish the abandoned proposal.',[],key()).token,key());
  e.tasks.finish(next.token,'success','Preserved the record after explicit host repair.',key());
  assert.equal(e.store.get(m.index)!.data.body,body+'\n\nThe proposed reorganization was abandoned without publication. The existing qualified details remain here for later editorial work.');
  assert.equal(e.store.list('publication',{parent:next.task}).length,1);assert.ok(e.store.get(published.publication));assert.equal(e.tasks.status(task).state,'failed');

 }finally{e.close();}
});

test('preview requires exact selection; unfinished tasks and unacknowledged repairs leave all blockers',()=>{
 const {e,path,w,selection}=failed();try{
  for(const invalid of [{...selection,incidents:[]},{...selection,incidents:[...selection.incidents,...selection.incidents]},{...selection,extra:true},{...selection,abandonStage:'yes'}])assert.throws(()=>previewRepair(path,invalid as any),{code:'repair_selection'});
  const plan=previewRepair(path,selection),writes=e.store.writes;
  for(const flag of ['processesStopped','effectsReviewed','causeRepaired'])assert.throws(()=>e.tasks.repair(selection,plan.review,{...confirmation,[flag]:false},key()),{code:'repair_acknowledgments'});
  assert.equal(e.store.writes,writes);assert.equal(e.store.get(selection.incidents[0])!.state,'active');
  const raw=e.store.get(w.task)!;raw.state='fault';e.store.put(raw);assert.throws(()=>apply(e,path,selection),{code:'repair_task_unfinished'});
 }finally{e.close();}
});

test('preview holds no writer lock and reviewed changes invalidate the repair',()=>{
 const {e,path,selection}=failed();try{
  const writes=e.store.writes,plan=previewRepair(path,selection);assert.equal(e.store.writes,writes);
  const other=openUnitEngine(dirname(path));try{other.store.db.exec('BEGIN IMMEDIATE');assert.equal(previewRepair(path,selection).review,plan.review);other.store.db.exec('ROLLBACK');}finally{other.close();}
  e.store.event(e.store.get(selection.task)!.memoir,'host','private',selection.task,'additional_evidence',{},e.now());
  assert.throws(()=>e.tasks.repair(selection,plan.review,confirmation,key()),{code:'stale_repair_review'});
  const current=previewRepair(path,selection),incident=e.store.get(selection.incidents[0])!;incident.data.reason='Changed cause without an event';e.store.put(incident);
  assert.throws(()=>e.tasks.repair(selection,current.review,confirmation,key()),{code:'stale_repair_review'});
  assert.equal(e.store.list('host-repair').length,0);
 }finally{e.close();}
});

test('live or foreign ownership blocks repair even for terminal tasks and reviewers',()=>{
 const {e,path,selection,w}=failed();try{
  const run=row('runner',key(),e.store.get(w.task)!.memoir,{owner:{host:hostname(),pid:process.pid}},'',w.task,'failed');e.store.put(run);
  assert.throws(()=>apply(e,path,selection),{code:'runner_still_alive'});
  run.data.owner.host='foreign-host';e.store.put(run);assert.throws(()=>apply(e,path,selection),{code:'runner_cessation_unverified'});
  assert.equal(e.store.get(selection.incidents[0])!.state,'active');
 }finally{e.close();}
 const f=structural();try{
  const reviewer=f.review.reviewers![0];f.e.tasks.failTask(reviewer,'Fixture reviewer stopped.');
  f.e.store.put(row('runner',key(),f.m.memoir,{owner:{host:hostname(),pid:process.pid}},'',reviewer,'failed'));
  assert.throws(()=>apply(f.e,f.path,f.selection),{code:'runner_still_alive'});assert.equal(f.e.store.get(`freeze:${f.m.index}`)!.state,'active');
 }finally{f.e.close();}
});

test('abandonment is explicit and refuses changed protected pages or stale draft evidence',()=>{
 const {e,m,path,task,review,selection}=structural();try{
  e.tasks.failTask(review.reviewers![0],'Reviewer stopped.');
  assert.throws(()=>apply(e,path,{...selection,abandonStage:false}),{code:'repair_stage_requires_abandonment'});
  const plan=previewRepair(path,selection),draft=e.store.list('draft',{actor:task,state:'active'})[0];draft.data.body+=' More evidence.';e.store.put(draft);
  assert.throws(()=>e.tasks.repair(selection,plan.review,confirmation,key()),{code:'stale_repair_review'});
  const page=e.store.get(m.index)!;page.data.revision='unexpected';e.store.put(page);
  assert.throws(()=>apply(e,path,selection),{code:'repair_protection_changed'});assert.equal(e.store.get(`freeze:${m.index}`)!.state,'active');assert.equal(e.store.get(draft.id)!.state,'active');
 }finally{e.close();}
});

test('cross-task incidents and reused operation keys cannot broaden a repair',()=>{
 const {e,path,w,selection}=failed();try{
  const another=fixtureScribe(e,e.store.get(w.task)!.memoir,{assignment:'Independent fictional retained task.'});const incident=e.tasks.alarm(another.task,'Other cause').incident;e.tasks.failTask(another.task,'Other failure.');
  assert.throws(()=>previewRepair(path,{...selection,incidents:[incident]}),{code:'repair_incident_scope'});
  const operation=key();apply(e,path,selection,operation);
  assert.throws(()=>e.tasks.repair({...selection,task:another.task,incidents:[incident]},'different',confirmation,operation),{code:'operation_key_reused'});
  assert.equal(e.store.get(incident)!.state,'active');assert.equal(e.tasks.status(w.task).state,'failed');
 }finally{e.close();}
});

test('restore hold allows read-only repair review but never mutation',()=>{
 const {e,path,selection}=failed();e.store.db.prepare("INSERT INTO config VALUES('restore-hold',?)").run('{"fixture":true}');e.close();
 const plan=previewRepair(path,selection);assert.equal(plan.restoreHeld,true);
 assert.throws(()=>openUnitEngine(dirname(path)),{code:'restore_held'});
 assert.equal(previewRepair(path,selection).incidents[0].state,'active');
});

test('a failed stage write rolls back incident clearance and repair evidence together',()=>{
 const {e,m,path,review,selection}=structural();try{
  e.tasks.failTask(review.reviewers![0],'Fixture reviewer stopped.');
  const before=e.store.list('incident',{parent:selection.task});
  e.store.db.exec("CREATE TEMP TRIGGER refuse_release BEFORE UPDATE ON records WHEN OLD.kind='freeze' AND NEW.state='released' BEGIN SELECT RAISE(ABORT,'fixture write failure'); END");
  assert.throws(()=>apply(e,path,selection),/fixture write failure/);
  assert.deepEqual(e.store.list('incident',{parent:selection.task}),before);assert.equal(e.store.list('host-repair').length,0);
  assert.equal(e.store.get(`freeze:${m.index}`)!.state,'active');assert.equal(e.store.get(review.token)!.state,'active');
  e.store.db.exec('DROP TRIGGER refuse_release');apply(e,path,selection);assert.equal(e.store.get(`freeze:${m.index}`)!.state,'released');
 }finally{e.close();}
});

test('repair creates no replacement; unresolved size work remains eligible for a distinct explicit editor launch',()=>{
 const f=structural(),{m,path,review,selection}=f;let e=f.e;const now='2026-10-07T12:00:00.000Z';Object.defineProperty(e,'now',{value:()=>now});try{
  e.tasks.failTask(review.reviewers![0],'Fixture reviewer stopped.');apply(e,path,selection);
  const candidate=e.editor.candidates(m.memoir);assert.equal(candidate.length,1);assert.equal(candidate[0].kind,'size');
  const editor=e.editor.launch(m.memoir,{},key());assert.ok(editor.task);
  assert.deepEqual(e.store.get(`cycle:${editor.task}`)!.data.editorWork,candidate[0]);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  const incident=e.tasks.alarm(editor.task!,'Fixture editor infrastructure failure').incident;e.tasks.failTask(editor.task!,'Cessation verified.');
  const tasks=e.store.list('task'),pages=e.store.list('page'),maintenance=e.store.list('maintenance'),repair={task:editor.task!,incidents:[incident],abandonStage:false};
  assert.equal(e.editor.eligibility(m.memoir).reason,'serious_alarm');assert.equal(e.editor.launch(m.memoir,{},key()).status,'serious_alarm');
  const plan=previewRepair(path,repair),operation=key(),result=e.tasks.repair(repair,plan.review,confirmation,operation);
  const retained=()=>{
   assert.deepEqual(e.store.list('task'),tasks);assert.deepEqual(e.store.list('page'),pages);assert.deepEqual(e.store.list('maintenance'),maintenance);
   assert.deepEqual(e.editor.candidates(m.memoir),candidate);assert.deepEqual(e.editor.eligibility(m.memoir),{eligible:true,reason:'activity'});
   assert.equal(e.store.get(incident)!.state,'resolved');assert.equal(e.tasks.status(editor.task!).state,'failed');
   assert.equal(e.store.list('host-repair',{parent:editor.task!}).length,1);assert.equal(e.store.list('publication',{parent:editor.task!}).length,0);
  };
  assert.equal(result.relaunched,false);retained();assert.deepEqual(e.tasks.repair(repair,plan.review,confirmation,operation),result);retained();
  e.close();e=openUnitEngine(dirname(path));Object.defineProperty(e,'now',{value:()=>now});retained();
  assert.deepEqual(e.tasks.repair(repair,plan.review,confirmation,operation),result);retained();
  // Repair releases the cause; only this separate explicit dispatch starts work, without advancing the clock.
  const next=e.editor.launch(m.memoir,{},key());assert.ok(next.task);assert.notEqual(next.task,editor.task);
  assert.equal(e.store.list('task').length,tasks.length+1);assert.deepEqual(e.store.get(`cycle:${next.task}`)!.data.editorWork,candidate[0]);
  assert.equal(e.tasks.status(editor.task!).state,'failed');assert.throws(()=>e.tasks.start(editor.task!,key(),key()),{code:'task_not_pending'});

 }finally{e.close();}
});
