import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RecoveryInspection } from '../src/recovery-inspection.ts';
import { digest, row } from '../src/store.ts';
import { Engine } from '../src/engine/core.ts';
import { setup, worker, prepare, markdown, sendMemory ,fixtureScribe} from './helpers.ts';
import {foundingText} from './recovery-fixture.ts';

const cli=fileURLToPath(new URL('../src/recovery-inspection.ts',import.meta.url));
const crashFixture=fileURLToPath(new URL('./recovery-fixture.ts',import.meta.url));
function original() {
  const x=setup();
  const request=sendMemory(x.e,x.s.token,'Clarify the introduction from the supplied founding statement.',{source:{title:'Fixture founding statement',content:foundingText},pages:['index']}).batch;
  const task=fixtureScribe(x.e,x.m.memoir,{assignment:'Clarify the founding introduction and answer the original.',batch:request},'task');
  return {...x,task:task.task,request};
}
function state(db:DatabaseSync) {
  return ['records','events','receipts','credits','config','history_order'].map(t=>db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all());
}

test('recovery inspection works through a restore hold without writes, migrations or lost evidence',()=>{
  const x=setup();const w=worker(x.e,x.m.memoir);
  const body='This unpublished repair explains how the workshop keeps equipment observations available for later investigation. A check records the machine, the conditions and the result together, so a later participant can distinguish an observed problem from an untested explanation. The proposed introduction keeps that distinction visible while the writer investigates an interruption. It has not been reviewed or published, and the retained draft does not replace the current index. Someone inspecting the stopped work needs the complete proposal and its original task identity before deciding what further investigation is appropriate.';
  prepare(x.e,w.token,x.m.index);
  x.e.prepareEdit(w.token,x.m.index);x.e.draft(w.token,x.m.index,markdown('Index',body),'draft');
  const draft=x.e.store.get(`${w.session}:${x.m.index}`)!;
  assert.equal(draft.data.body,body);
  x.e.tasks.alarm(w.task,'Fixture lost context.');
  // Native read-only inspection observes the existing held unit; raw backup
  // formats neither restore its descriptor nor grant a current writer.
  const restored=x.path;x.e.store.db.prepare("INSERT INTO config VALUES('restore-hold','fictional retained hold')").run();
  const before=state(x.e.store.db),schema=x.e.store.db.prepare('SELECT * FROM sqlite_master').all();
  x.e.close();
  const i=new RecoveryInspection(restored);
  try {
    assert.throws(()=>i.db.exec("CREATE TABLE illegal_write(value TEXT)"),/readonly/i);
    assert.equal(i.list('incidents').items.length,1);
    const report=i.task(w.task);assert.equal(report.restoreHeld,true);assert.equal(report.task.state,'fault');
    assert.equal(report.task.id,w.task);assert.equal(report.incidents.items[0].task,w.task);
    assert.equal(report.drafts.items.length,1);
    assert.ok('actor' in report.drafts.items[0]);
    assert.equal(report.drafts.items[0].id,draft.id);assert.equal(report.drafts.items[0].actor,w.session);
    assert.deepEqual(i.evidence(String(report.drafts.items[0].id)).record,draft);
    assert.deepEqual(state(i.db),before);assert.deepEqual(i.db.prepare('SELECT * FROM sqlite_master').all(),schema);
    assert.equal(i.db.prepare('PRAGMA query_only').get()?.query_only,0); // file itself is read-only, not merely a pragma
  } finally {i.close();}
  assert.throws(()=>new (Engine as any)(restored),{code:'unit_descriptor_required'});
});

test('inspection does not reserve the write lock or interfere with a concurrent transaction',()=>{
  const x=setup();const w=worker(x.e,x.m.memoir);const i=new RecoveryInspection(x.path);
  try {
    x.e.store.db.exec('BEGIN IMMEDIATE');
    x.e.store.put(row('incident','uncommitted',x.m.memoir,{task:w.task,reason:'Uncommitted'},'',w.task));
    assert.equal(i.list('incidents').items.length,0);
    assert.equal(i.task(w.task).task.id,w.task);
    x.e.store.db.exec('COMMIT');
    assert.equal(i.list('incidents').items[0].id,'uncommitted');
    assert.throws(()=>i.list('tasks',-1),/recovery_window/);
    assert.throws(()=>i.list('tasks',0,101),/recovery_window/);
  } finally {i.close();x.e.close();}
});

test('bounded task routes include session-owned drafts and all cursor pages without unrelated records',()=>{
  const x=setup();const w=worker(x.e,x.m.memoir);const other=worker(x.e,x.m.memoir);
  for(let n=0;n<25;n++) {
    x.e.store.put(row('draft',`draft-${n}`,x.m.memoir,{id:`p-${n}`,memoir:x.m.memoir,body:`retained draft ${n}`,requires:[],links:[],title:`Draft ${n}`,state:'active',revision:'0'.repeat(64),updated:x.e.now()},w.session,`p-${n}`));
    x.e.store.event(x.m.memoir,'fixture','memoir',w.task,'fixture',{n},x.e.now());
  }
  x.e.store.put(row('draft','other-draft',x.m.memoir,{id:'p-other',memoir:x.m.memoir,body:'other',requires:[],links:[],title:'Other',state:'active',revision:'0'.repeat(64),updated:x.e.now()},other.session,'p-other'));
  const i=new RecoveryInspection(x.path);
  try {
    const first=i.task(w.task).drafts;assert.equal(first.items.length,20);assert.ok(first.next);
    const last=i.records(w.task,'drafts',first.next!);assert.equal(last.items.length,5);assert.equal(last.next,null);
    assert.equal(new Set([...first.items,...last.items].map(r=>r.id)).size,25);
    assert.equal(i.records(other.task,'drafts').items.length,1);
    const events=[];let cursor=0;
    do {const page=i.events(w.task,cursor,7);events.push(...page.items);if(page.next===null)break;cursor=page.next;}while(true);
    assert.equal(events.filter(r=>r.type==='fixture').length,25);
    assert.equal(new Set(events.map(r=>r.seq)).size,events.length);
    const event=events.find(r=>r.type==='fixture')!;
    assert.deepEqual(i.event(w.task,Number(event.seq)).event.data,{n:0});
    assert.throws(()=>i.event(other.task,Number(event.seq)),/recovery_record_unavailable/);
    assert.throws(()=>i.records(w.task,'unknown'),/recovery_section/);
    assert.throws(()=>i.evidence(w.session),/recovery_evidence_kind/);
    assert.throws(()=>i.evidence(digest(x.a.token)),/recovery_evidence_kind/);
  } finally {i.close();x.e.close();}
});

test('stranded structural protection remains linked to its failed task and unpublished branch',()=>{
  const x=setup(),e=x.e,w=worker(e,x.m.memoir);
  prepare(e,w.token,x.m.index);
  e.prepareEdit(w.token,x.m.index);e.draft(w.token,x.m.index,markdown('Index','Fictional observations remain useful. '.repeat(250)),'grow');
  const r=e.review(w.token,'Fixture growth','Retain synthetic observations.',[],'review');e.publish(w.token,r.token,'publish');
  e.tasks.finish(w.token,'success','Seeded fixture.','finish');
  const task=e.editor.launch(e.budgetMemoir(x.m.memoir),{},'auto').task!;
  const s=e.tasks.start(task,'structural','start');prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);
  e.tasks.scratchpad(s.token,'Investigate and organize the synthetic observations.','plan');
  e.reorganizationCheck(s.token,{original:'Synthetic source checked.',preservation:'Preserve observations.',connections:'Index only.'},'checks');
  e.reorganizationProtect(s.token,[x.m.index],false,'protect');
  const body='This unpublished proposal organizes the workshop observations around the questions a future reader will need to investigate. Equipment results should retain their original conditions, and tentative explanations should remain distinguishable from confirmed findings. The editor is considering how to replace the repeated introductory observations with a useful account of their purpose while preserving the underlying evidence. The protected index remains part of this unfinished work, and no proposal has been published. An interruption must leave the complete branch available for investigation together with the task that still owns its protection.';
  e.prepareEdit(s.token,x.m.index);e.draft(s.token,x.m.index,markdown('Index',body),'draft');
  const draft=e.store.get(`${task}:${x.m.index}`)!;
  assert.equal(draft.data.body,body);
  e.tasks.failTask(task,'Fixture interruption.');
  const before=state(e.store.db),schema=e.store.db.prepare('SELECT * FROM sqlite_master').all();
  const i=new RecoveryInspection(x.path);
  try {
    const report=i.task(task);
    assert.equal(report.task.state,'failed');assert.equal(report.protections.items.length,1);
    assert.equal(report.drafts.items.length,1);assert.equal(report.incidents.items.length,1);
    assert.equal(i.list('protections').items[0].actor,task);
    assert.equal(i.list('incidents').items[0].task,task);
    assert.equal(report.task.id,task);assert.equal(report.drafts.items[0].id,draft.id);
    assert.ok('actor' in report.drafts.items[0]);
    assert.equal(report.drafts.items[0].actor,task);assert.equal(report.protections.items[0].actor,task);
    assert.equal(report.incidents.items[0].task,task);
    assert.deepEqual(i.evidence(String(report.drafts.items[0].id)).record,draft);
    assert.deepEqual(state(e.store.db),before);assert.deepEqual(i.db.prepare('SELECT * FROM sqlite_master').all(),schema);
  } finally {i.close();e.close();}
});

test('an uncertain publication is reported as a real effect without authorizing replay',()=>{
  const x=original();x.e.close();
  const child=spawnSync(process.execPath,[crashFixture,x.path,x.task,x.hostPath],{encoding:'utf8'});
  assert.equal(child.signal,'SIGKILL',child.stderr);
  const i=new RecoveryInspection(x.path);
  try {
    const before=state(i.db);const task=i.task(x.task);
    assert.ok(i.list('tasks').items.some(item=>item.id===x.task));
    assert.equal(task.publications.items.length,1);assert.equal(task.requests[0].state,'pending');
    assert.equal(i.evidence(String(task.publications.items[0].id)).record.data.task,x.task);
    assert.deepEqual(state(i.db),before);
  } finally {i.close();}
});

test('host CLI delivers reports and fails on nonexistent paths without creating files',()=>{
  const x=setup();const w=worker(x.e,x.m.memoir);x.e.tasks.alarm(w.task,'CLI fixture.');x.e.close();
  for(const args of [['list',x.path,'incidents'],['task',x.path,w.task],['records',x.path,w.task,'sessions'],['events',x.path,w.task]]) {
    const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);assert.ok(JSON.parse(result.stdout));
  }
  const missing=join(x.dir,'missing.sqlite');
  assert.notEqual(spawnSync(process.execPath,[cli,'list',missing,'incidents']).status,0);assert.equal(existsSync(missing),false);
  const before=readFileSync(x.path);
  assert.notEqual(spawnSync(process.execPath,[cli,'clear',x.path,w.task]).status,0);
  assert.deepEqual(readFileSync(x.path),before);
});
