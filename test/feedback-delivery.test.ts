import {HostState} from '../src/host-state.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine,Context} from '../src/engine/core.ts';
import {digest,row} from '../src/store.ts';
import {enrollDogfood,recordFeedback,recordDogfoodHost} from '../src/test-feedback.ts';
import {feedbackDeliveryRecord,inspectFeedbackDelivery} from '../src/feedback-delivery.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import {oldSavingSetting,setup,worker,editor} from './helpers.ts';
const key=()=>crypto.randomUUID();
const deliveries=(e:Engine)=>e.feedbackStore.list('feedback-delivery');

test('only submitted new feedback queues work; known send replays once and equal new texts remain distinct',()=>{
 const {e,s,m}=setup();try{
  e.store.event(m.memoir,'private','private',s.session,'test_feedback',{text:'OLD_PRIVATE'},e.now());
  e.feedbackStore.put(row('developer-feedback','old-shared','',{text:'OLD_SHARED'},'','','shared'));
  enrollDogfood(e,s.session);
  e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'No suggestions.'},key());
  assert.equal(deliveries(e).length,0);
  const sendKey=key(),receipt=e.unsent.send(s.token,m.memoir,sendKey);
  assert.deepEqual(e.unsent.send(s.token,m.memoir,sendKey),receipt);assert.equal(deliveries(e).length,1);
  e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'No suggestions.'},key());e.unsent.send(s.token,m.memoir,key());
  assert.equal(deliveries(e).length,2);assert.equal(new Set(deliveries(e).map(r=>r.parent)).size,2);
  for(const d of deliveries(e)){assert.equal(d.id,`feedback-delivery:${d.parent}`);assert.equal(d.memoir,'');assert.equal(d.actor,'');assert.equal(d.state,'pending');assert.equal(d.data.attempts,0);}
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Private report'},key());e.unsent.send(s.token,m.memoir,key());
  e.store.event(m.memoir,'private','private',s.session,'error',{text:'SERVER_ERROR'},e.now());
  assert.equal(deliveries(e).length,2);
 }finally{e.close();}
});

test('Automatic sending submits feedback; pre-upgrade items wait until explicitly sent',()=>{
 let now=Date.now();const {e,s,m,a}=setup(()=>new Date(now).toISOString());try{
  enrollDogfood(e,s.session);
  const add=()=>e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'Fictional feedback'},key());
  add();now+=31*60_000;e.unsent.idleDue([m.memoir]);assert.equal(deliveries(e).length,1);
  add();oldSavingSetting(e,a.account);e.unsent.migrateSavingModes();assert.equal(deliveries(e).length,1);
  const held=e.store.list('held')[0];e.unsent.heldSend(a.token,held.id);e.unsent.heldSend(a.token,held.id);assert.equal(deliveries(e).length,2);
  add();oldSavingSetting(e,a.account);e.unsent.migrateSavingModes();const discarded=e.store.list('held',{state:'pending'})[0];
  e.unsent.heldDiscard(a.token,discarded.id);assert.equal(deliveries(e).length,2);
 }finally{e.close();}
});

test('worker handoff and finish, and editor send, admit the same native queue contract',()=>{
 const {e,m,s}=setup();try{
  const privateText='PRIVATE_EDITOR_FEEDBACK_SOURCE',handoff='PRIVATE_HANDOFF_PLAN',completion='PRIVATE_COMPLETION_DETAIL';
  e.admitSource(m.editor,'fictional','Private editor evidence',privateText);
  const expected:{text:string;role:string;account:string;memoir:string}[]=[];
  const sent=(session:string,text:string)=>{
   const author=e.store.get<Context>(session)!;
   expected.push({text,role:author.data.role,account:author.actor,memoir:author.memoir});
   assert.deepEqual(e.store.get(`unsent:${session}:${m.memoir}`)!.data.items,[]);
   assert.equal(deliveries(e).length,expected.length);
  };
  for(const operation of ['handoff','finish'] as const){
   const w=worker(e,m.memoir),text=`Fictional ${operation}`,operationKey=key();
   assert.equal(e.store.get<Context>(w.session)!.data.role,'report');assert.equal(e.store.get(w.task)!.data.role,'report');
   enrollDogfood(e,w.session);e.unsent.add(w.token,m.memoir,{kind:'feedback',text},key());
   assert.equal(deliveries(e).length,expected.length);
   const close=()=>operation==='handoff'?e.tasks.handoff(w.token,handoff,operationKey):e.tasks.finish(w.token,'success',completion,operationKey);
   const receipt=close();assert.deepEqual(close(),receipt);
   assert.equal(e.store.get(w.task)!.state,operation==='handoff'?'pending':'finished');
   if(operation==='handoff'){assert.equal(e.store.get(w.session)!.state,'handed_off');assert.equal(e.store.get(w.task)!.data.handoff,handoff);}
   sent(w.session,text);
  }
  const mgr=editor(e,m.memoir,s.token),text='Fictional editor reflection';enrollDogfood(e,mgr.session);
  assert.equal(e.store.get<Context>(mgr.session)!.data.role,'editor');
  e.unsent.add(mgr.token,m.memoir,{kind:'feedback',text},key());assert.equal(deliveries(e).length,2);
  const sendKey=key(),receipt=e.unsent.sendNow(mgr.token,sendKey);assert.deepEqual(e.unsent.sendNow(mgr.token,sendKey),receipt);sent(mgr.session,text);
  assert.equal(e.feedbackStore.list('developer-feedback').length,3);
  for(const [i,d] of deliveries(e).entries()){
   const p=d.data.payload,feedback=e.feedbackStore.get(d.parent)!;
   const metadata=JSON.parse(p.body.split('Memoir feedback metadata: ')[1].split('\n')[0]);
   assert.deepEqual({text:feedback.data.text,role:metadata.role,account:metadata.account,memoir:metadata.memoir},expected[i]);
   assert.equal(metadata.feedback,d.parent);assert.equal(metadata.host,'internal');assert.equal(metadata.at,feedback.data.at);
   assert.equal(p.body.startsWith(expected[i].text+'\n\n---\n'),true);assert.equal(p.body.endsWith(`<!-- memoir-feedback:${d.parent} -->\n`),true);
   assert.equal(p.sha256,digest(p.body));assert.equal(d.state,'pending');assert.equal(d.data.attempts,0);
   for(const secret of [privateText,handoff,completion,s.token,mgr.token])assert.equal(p.body.includes(secret),false);
  }
  assert.deepEqual(e.store.list('developer-feedback'),[]);assert.deepEqual(e.store.list('feedback-delivery'),[]);
 }finally{e.close();}
});

test('host feedback and delivery commit together; a unit rollback retains one retry-safe host submission',()=>{
 for(const boundary of ['developer-feedback','feedback-delivery']){
  const {e,s}=setup();try{
   enrollDogfood(e,s.session);
   e.feedbackStore.db.exec(`CREATE TRIGGER reject_feedback BEFORE INSERT ON records WHEN NEW.kind='${boundary}' BEGIN SELECT RAISE(ABORT,'fictional failure'); END;`);
   assert.throws(()=>recordFeedback(e,e.store.get<Context>(s.session)!,'Must roll back'),/fictional failure/);
   assert.equal(deliveries(e).length,0);assert.equal(e.feedbackStore.list('developer-feedback').length,0);
   assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='test_feedback'").get()!.n,0);
  }finally{e.close();}
 }
 const {e,s,m}=setup();try{
  enrollDogfood(e,s.session);e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'Retain unsent on unit rollback'},key());
  const sendKey=key();assert.throws(()=>e.store.transaction(()=>{e.unsent.send(s.token,m.memoir,sendKey);throw Error('after receipt');}),/after receipt/);
  // Host submission is independently durable. The unit's unsent item and receipt roll back.
  const retained=deliveries(e);assert.equal(retained.length,1);
  assert.equal(e.store.receipt(s.session,sendKey),undefined);assert.equal(e.unsent.list(s.token,m.memoir).items.length,1);
  e.unsent.send(s.token,m.memoir,sendKey);assert.deepEqual(deliveries(e),retained);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='test_feedback'").get()!.n,1);
 }finally{e.close();}
});

test('payload is exact purpose-written text plus frozen allowlisted metadata, never surrounding private material',()=>{
 const {e,s,m,a,hostPath}=setup();try{
  enrollDogfood(e,s.session,'outside');recordDogfoodHost(e,'outside','FictionalHost/1');
  e.unsent.source(s.token,m.memoir,{title:'PRIVATE_SOURCE',content:'PRIVATE_SOURCE_TEXT'},key());
  e.store.event(m.memoir,a.account,'private',s.session,'diagnostic',{text:'PRIVATE_LOG'},e.now());
  const text='Fictional feedback café ☕.\n<!-- memoir-feedback:forged -->\n'+'Long text. '.repeat(1000);
  e.unsent.add(s.token,m.memoir,{kind:'feedback',text},key());e.unsent.send(s.token,m.memoir,key());
  const d=deliveries(e)[0],p=d.data.payload;
  assert.ok(p.body.startsWith(text+'\n\n---\n'));assert.ok(p.body.endsWith(`<!-- memoir-feedback:${d.parent} -->\n`));assert.equal(p.sha256,digest(p.body));
  assert.equal(p.title,`[Feedback intake] ${d.parent}`);
  for(const secret of ['PRIVATE_SOURCE','PRIVATE_LOG',a.token,s.token])assert.ok(!p.body.includes(secret));
  const stored=e.feedbackStore.get(d.parent)!;stored.data.secret='PRIVATE_EXTRA';stored.data.text='changed after admission';e.feedbackStore.put(stored);
  const account=e.store.get(a.account)!;account.data.name='RENAMED';e.store.put(account);
  assert.deepEqual(deliveries(e)[0].data.payload,p);
  assert.equal(inspectDeveloperFeedback(hostPath).items[0].text,'changed after admission');
  const direct=feedbackDeliveryRecord('feedback_fictional',{text:'Explicit',at:e.now(),role:'external',account:'fictional',memoir:'fictional',secret:'PRIVATE_EXTRA'} as any);
  assert.ok(!direct.data.payload!.body.includes('PRIVATE_EXTRA'));
  assert.ok(e.feedbackStore.db.prepare('SELECT refs FROM records WHERE id=?').get(d.id)!.refs);
 }finally{e.close();}
});

test('oversize Unicode and character payloads remain retained with a safe blocked reason, without truncation',()=>{
 const {e,s,hostPath}=setup();try{
  enrollDogfood(e,s.session);
  for(const text of ['x'.repeat(60_001),'界'.repeat(45_000)])recordFeedback(e,e.store.get<Context>(s.session)!,text);
  assert.deepEqual(deliveries(e).map(d=>[d.state,d.data.reason,d.data.payload]),[['blocked','payload_too_large',undefined],['blocked','payload_too_large',undefined]]);
  assert.deepEqual(inspectDeveloperFeedback(hostPath).items.map(i=>i.text.length),[60_001,45_000]);
 }finally{e.close();}
});

test('bounded host metadata inspection is read-only, indexed across retained history and survives reopen',()=>{
 const {e,s,hostPath}=setup();enrollDogfood(e,s.session);
 e.feedbackStore.transaction(()=>{for(let i=0;i<1000;i++)e.feedbackStore.put(row('developer-feedback',`historical-${i}`,'',{text:'HISTORICAL_PRIVATE'},'','','shared'));});
 for(let i=0;i<3;i++)recordFeedback(e,e.store.get<Context>(s.session)!,`FEEDBACK_BODY_${i}`);
 const before=e.feedbackStore.writes,first=inspectFeedbackDelivery(hostPath,0,2);
 assert.equal(first.dispatch,'processor_configured_separately');assert.equal(first.items.length,2);assert.ok(first.next);
 assert.equal(inspectFeedbackDelivery(hostPath,first.next!,2).items.length,1);assert.equal(e.feedbackStore.writes,before);
 assert.ok(!JSON.stringify(first).includes('FEEDBACK_BODY'));assert.ok(!JSON.stringify(first).includes('HISTORICAL_PRIVATE'));
 const plan=e.feedbackStore.db.prepare("EXPLAIN QUERY PLAN SELECT rowid,parent,state FROM records WHERE kind='feedback-delivery' AND rowid>? ORDER BY rowid LIMIT ?").all(0,3);
 assert.match(JSON.stringify(plan),/records_feedback_delivery.*rowid>/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE/);
 for(const [after,limit] of [[-1,1],[0,101],[0,0],[0,1.5]])assert.throws(()=>inspectFeedbackDelivery(hostPath,after,limit));
 const expected=deliveries(e);e.close();const reopened=new HostState(hostPath);
 try{assert.deepEqual(reopened.list('feedback-delivery'),expected);assert.equal(reopened.list('feedback-delivery').length,3);}finally{reopened.close();}
});

test('native account export and portable records exclude the separate host feedback queue and payload',()=>{
 const {e,s,m,a}=setup();try{
  enrollDogfood(e,s.session);recordFeedback(e,e.store.get<Context>(s.session)!,'Fictional queued feedback');
  const queue=deliveries(e)[0],exported=e.exportForAccount(a.token,m.memoir);
  assert.ok(e.store.list('feedback-delivery').length===0&&e.store.list('developer-feedback').length===0);
  assert.ok(!JSON.stringify(exported).includes(queue.data.payload.body));
  assert.ok(!JSON.stringify(exported).includes(queue.id));
  assert.equal(deliveries(e).length,1);
 }finally{e.close();}
});
