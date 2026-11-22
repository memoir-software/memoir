import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {digest} from '../src/store.ts';
import {enrollDogfood,recordFeedback,recordDogfoodHost} from '../src/test-feedback.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import type {Context} from '../src/engine/core.ts';

test('shared test feedback persists across reopen, preserves actor audiences and never creates an ordinary message',()=>{
 for(const role of ['external','report','editor'] as const){
  const {e,s,path}=setup();
  // Administrative role fixture checks the recorder, not an implemented editor runner.
  const session=e.store.get<Context>(s.session)!;session.data.role=role;e.store.put(session);
  const text='The refusal did not identify the missing prerequisite; naming it would help.';
  assert.throws(()=>recordFeedback(e,session,text),{code:'dogfood_not_enabled'});
  enrollDogfood(e,s.session);recordFeedback(e,session,text);e.close();
  const reopened=openUnitEngine(dirname(path));try{
   const events=reopened.store.db.prepare("SELECT audience,data FROM events WHERE subject=? AND type='test_feedback'").all(s.session);
   assert.equal(events.length,1);assert.equal(events[0].audience,role==='report'?'memoir':'private');
   assert.equal(JSON.parse(events[0].data as string).text,text);assert.equal(JSON.parse(events[0].data as string).role,role);
   assert.equal(reopened.store.list('message').length,0);
  }finally{reopened.close();}
 }
});

test('feedback names its host: a sanitized, bounded self-report kept from the first startup, internal for workers, never in events',()=>{
 const {e,m,s,hostPath}=setup();
 try{
  const session=e.store.get<Context>(s.session)!;
  recordDogfoodHost(e,'outside','Ignored/1.0');
  enrollDogfood(e,s.session,'outside');
  recordDogfoodHost(e,'outside','  Fictional\u0000Host/3.0\n(fictional)  '+'x'.repeat(200));
  recordDogfoodHost(e,'outside','Later/9.9');
  const host='Fictional Host/3.0 (fictional) '+'x'.repeat(89);
  assert.equal(e.feedbackStore.get(`dogfood:${digest('outside')}`)!.data.host,host);
  recordFeedback(e,session,'The startup was clear.');
  const workerAccount=e.createAccount(m.memoir,'Worker'),worker=e.contexts.open(workerAccount.token,'worker');enrollDogfood(e,worker.session);
  recordFeedback(e,e.store.get<Context>(worker.session)!,'Internal reflection.');
  const view=inspectDeveloperFeedback(hostPath);
  assert.deepEqual(view.items.map(i=>i.host),[host,'internal']);
  // The sender is kept in the record's data; its memoir and actor columns stay empty, so per-memoir selection never carries it.
  assert.deepEqual(e.feedbackStore.list('developer-feedback').map(r=>[r.memoir,r.actor,r.data.account,r.data.memoir]),[['','',session.actor,m.memoir],['','',workerAccount.account,m.memoir]]);
  assert.deepEqual(view.recentContexts.map(c=>c.host).sort(),[host,'internal'].sort());
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='test_feedback' AND data LIKE '%Fictional Host%'").get()!.n,0);
 }finally{e.close();}
});

// Test the delivered outside/worker interface and command help, not a second
// handwritten feedback tool. Accepted page metadata retains its current checks.
import {MemoryBridge} from '../src/memory-bridge.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirTool} from '../src/memoir-tool.ts';
test('feedback describes its developer audience consistently across readers, workers and help',async()=>{
 const {e,a}=setup();try{
  const bridge=new MemoryBridge(e,a.token,true),definition=bridge.list().find(t=>t.name==='feedback')!;
  assert.match(definition.description,/developers/);assert.match(definition.description,/own reports and editorial work/);
  assert.doesNotMatch(definition.description,/placement|page hints|suggested page/);
  for(const role of ['report','editor','reviewer'] as const){
   const feedback=workerTools(undefined,'',role,undefined,undefined,true).find(t=>t.name==='feedback')!;
   assert.equal(feedback.description,definition.description);
   assert.deepEqual(Object.keys((feedback.parameters as any).properties),['text','pages']);
   assert.ok(!workerTools(undefined,'',role).some(t=>t.name==='feedback'));
  }
  assert.ok(!new MemoryBridge(e,a.token).list().some(t=>t.name==='feedback'));
  const wrapper=new MemoirTool({list:async()=>({tools:bridge.list()}),call:async(name,args,context,key)=>bridge.callAsync(name,args,context,key)});
  const help=JSON.parse((await wrapper.call('help',{command:'feedback'},'feedback-help','help')).content[0].text);
  assert.deepEqual(help.arguments,JSON.parse(JSON.stringify(definition.inputSchema.properties)));
  assert.deepEqual(help.teaching,{memoir:'system',page:'testing'});
  const message=bridge.list().find(t=>t.name==='message')!;
  assert.match(message.description,/for the recipient/);assert.doesNotMatch(message.description,/scribe chooses placement/);
 }finally{e.close();}
});
