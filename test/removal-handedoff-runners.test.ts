/** Raw historical handoff tuple interpretation only. No Engine/Pi producer or
 * current writer restoration is claimed; native handoff has its own owners. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {assessMemoirRemoval} from '../src/memoir-removal.ts';
import {row,type RecordRow} from '../src/store.ts';
import {releasedStorage} from './released-storage.ts';

function completedHandoffFormat(){
  const f=releasedStorage(),m=f.m,store=f.store,actor=`memory:${m.memoir}`,task='synthetic-handoff-task',session='synthetic-handoff-session';
  const t=row('task',task,m.memoir,{role:'memory',activeSession:null,reserved:0},actor,'','pending');
  const s=row('session',session,m.memoir,{task,account:actor,memoir:m.memoir,role:'memory'},actor,task,'handed_off');
  const r=row('runner','synthetic-handoff-runner',m.memoir,{task,session,owner:null},actor,task,'pending');
  // Explicit synthetic FORMAT additions to immutable released source rows.
  // The assessor consumes coherence/accounting, not authenticity or Pi files.
  const additions:RecordRow[]=[t,s,r,row('usage','synthetic-handoff-usage',m.memoir,{amount:1},actor,task,'settled')];
  for(const record of additions)store.put(record);
  const a={token:f.owner.token};
  const pending=assessMemoirRemoval(f.path,m.memoir,a.token).observed.work;
  assert.equal(pending.unfinishedTasks,1);assert.equal(pending.retainedRunners,1);
  t.state='finished';store.put(t);
  return {...f,a,task,runner:r,session:s};
}

test('synthetic completed-handoff row format is historical work only when its tuple is coherent',()=>{
  const f=completedHandoffFormat();try{
    const before=JSON.stringify(f.store.db.prepare('SELECT * FROM records ORDER BY rowid').all());
    assert.ok(Object.values(assessMemoirRemoval(f.path,f.m.memoir,f.a.token).observed.work).every(n=>n===0));
    assert.equal(JSON.stringify(f.store.db.prepare('SELECT * FROM records ORDER BY rowid').all()),before);
  }finally{f.store.close();}
});

test('synthetic owned, live, unsettled and inconsistent historical runner rows still block raw removal',()=>{
  const f=completedHandoffFormat();try{
    const originals=[f.runner,f.session,f.store.get(f.task)!],assess=()=>assessMemoirRemoval(f.path,f.m.memoir,f.a.token).observed.work;
    const cases:[string,(r:RecordRow,s:RecordRow,t:RecordRow)=>void][]=[
      ['owned',r=>{r.data.owner={pid:123,host:'fictional'};}],
      ...['running','paused','waiting_revision','fault','unknown'].map(state=>[state,(r:RecordRow)=>{r.state=state;}] as [string,(r:RecordRow)=>void]),
      ['runner parent',r=>{r.parent='missing';}],['runner task',r=>{r.data.task='missing';}],
      ['runner session',r=>{r.data.session='missing';}],['runner actor',r=>{r.actor='different';}],
      ['session state',(_,s)=>{s.state='active';}],['session parent',(_,s)=>{s.parent='missing';}],
      ['session task',(_,s)=>{s.data.task='missing';}],['session memoir',(_,s)=>{s.memoir=f.m.manager;}],
      ['session data memoir',(_,s)=>{s.data.memoir=f.m.manager;}],['session account',(_,s)=>{s.data.account='different';}],
      ['session role',(_,s)=>{s.data.role='external';}],
      ['task memoir',(_,__,t)=>{t.memoir=f.m.manager;}],['task actor',(_,__,t)=>{t.actor='different';}],
      ['task pending',(_,__,t)=>{t.state='pending';}],['task active session',(_,s,t)=>{t.data.activeSession=s.id;}],
      ['task reserved',(_,__,t)=>{t.data.reserved=1;}],
    ];
    for(const [name,change] of cases){
      const [r,s,t]=structuredClone(originals);change(r,s,t);for(const row of [r,s,t])f.store.put(row);
      assert.equal(assess().retainedRunners,1,name);
      for(const row of originals)f.store.put(row);
    }
    for(const missing of [f.task,f.session.id]){
      f.store.db.prepare('DELETE FROM records WHERE id=?').run(missing);
      assert.equal(assess().retainedRunners,1,'missing task/session');
      for(const row of originals)f.store.put(row);
    }
    const usage=f.store.list('usage',{parent:f.task})[0],original=structuredClone(usage);
    usage.state='unknown';usage.data.amount=null;f.store.put(usage);
    assert.equal(assess().unsettledUsage,1,'unknown accounting remains a separate blocker');
    f.store.put(original);
  }finally{f.store.close();}
});
