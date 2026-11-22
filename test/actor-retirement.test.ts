import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,prepare} from './helpers.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {workerTools} from '../src/runner.ts';
import {editorTools} from '../src/editor-tools.ts';
import {workloadForRole} from '../src/runtime-config.ts';
import {row} from '../src/store.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import {requireExecutableRole} from '../src/engine/core.ts';
const key=()=>crypto.randomUUID();

test('retired actors cannot be created, started, resumed or given tools; native inspection also refuses them',()=>{
 const f=setup(),{e,m,s}=f;try{
  for(const role of ['memory','reorganization','manager'] as const){
   const before=e.store.list('task').length;
   assert.throws(()=>e.tasks.create(f.a.account,m.memoir,{role:role as any,assignment:'Obsolete actor.'},'simulation'),{code:'retired_actor'});
   assert.equal(e.store.list('task').length,before);
   assert.throws(()=>workerTools(undefined,'',role as any),{code:'retired_actor'});
   assert.throws(()=>workloadForRole(role as any),{code:'retired_actor'});
   const id=fixtureScribe(e,m.memoir,{assignment:'Retained historical work.'}).task,t=e.store.get(id)!;
   t.data.role=role;e.store.put(t);
   assert.throws(()=>e.tasks.start(id,key(),key()),{code:'retired_actor'});
   assert.equal(e.store.get(id)!.state,'pending');
   const monitored=accountMonitor(e,f.a.token,{view:'open'});assert.ok(!monitored.workers!.some(w=>w.id===id));
   assert.throws(()=>accountMonitor(e,f.a.token,{view:'task',id}),{code:'unavailable'});
   assert.ok(!exportSnapshot(e.store,m.memoir,scope=>scope===m.memoir).tasks.some(t=>t.id===id));
   assert.equal(e.store.list('session',{parent:id}).length,0);
   assert.ok(e.work.pending([m.memoir],[m.memoir]).pending.some(w=>w.task===id),'Unfinished evidence stays visible.');
   t.state='running';e.store.put(t);
   assert.throws(()=>e.funding.beforeCall(id),{code:'retired_actor'});
   t.state='finished';e.store.put(t);
   prepare(e,s.token,m.index);assert.throws(()=>e.tasks.inspect(s.token,id,false),{code:'unavailable'});
  }
  assert.equal(e.store.list('usage').length,0);
 }finally{e.close();}
});

test('owners steer editors by message; no commissioned writer tool or queue is executable',()=>{
 const f=setup(),{e,m,s}=f;try{
  assert.ok(!editorTools(false).some(t=>t.name==='editor_scribe_launch'));
  assert.ok(!editorTools(true).some(t=>t.name==='editor_scribe_launch'));
  assert.ok(!editorTools(true).some(t=>/alignment|manager/.test(t.name)));
  assert.equal('alignment' in e.editor,false);
  assert.equal('queueLaunch' in e.editor,false);
  assert.equal('scribeLaunch' in e.editor,false);
  assert.equal('admitLaunch' in e.editor,false);
  assert.equal('launchAutomaticReorganization' in e,false);
  e.store.put(row('scribe-launch','historical-launch',m.memoir,{role:'reorganization',assignment:'Old work.'},f.a.account,'','pending'));
  assert.deepEqual(e.work.pending([m.memoir,m.editor],[m.memoir]).pending,[]);
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Improve the equipment route for new volunteers.'},key());e.unsent.send(s.token,m.memoir,key());
  const pending=e.work.pending([m.memoir,m.editor],[m.memoir]).pending;
  assert.equal(pending.length,1);assert.equal(pending[0].kind,'editor');
  const task=e.editor.launch(m.memoir,{trigger:pending[0].id},key()).task!;
  assert.equal(e.store.get(task)!.data.role,'editor');assert.equal(e.store.get(task)!.parent,'');
 }finally{e.close();}
});

test('native role validation rejects non-string values without coercion',()=>{for(const role of [['report'],null,{},42])assert.throws(()=>requireExecutableRole(role),{code:'retired_actor'});});
