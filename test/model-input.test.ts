import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {ModelInputWriter,modelInputEvent,validateModelInputs,type InputScope} from '../src/model-input.ts';
import {row,digest} from '../src/store.ts';
import {setup,worker} from './helpers.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {RecoveryInspection} from '../src/recovery-inspection.ts';
import {snapshotDatabase} from '../src/snapshot-files.ts';
import {DatabaseSync} from 'node:sqlite';
const at='2026-10-14T08:00:00.000Z';
function fixture(){
 const f=setup(),w=worker(f.e,f.m.memoir),run='fictional-run';
 const scope:InputScope={memoir:f.m.memoir,actor:f.e.store.get(w.task)!.actor,task:w.task,run,session:w.session};
 f.e.store.put(row('runner',run,scope.memoir,{task:w.task,session:w.session},scope.actor,w.task,'running'));
 const writer=new ModelInputWriter(f.e.store,scope);
 const requests=()=>f.e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq").all(w.task).map(e=>({...e,data:JSON.parse(String(e.data))} as any));
 const append=(messages:any[],call=requests().length+1)=>writer.event({call:`${run}:${call}`,model:'fictional',provider:'fictional',thinkingLevel:'medium',messages},'memoir',at);
 return {...f,w,scope,writer,requests,append};
}
const repeated={role:'user',content:'Café e\u0301 🧭\n\u0000 exact repeat',timestamp:1};
const dialogue=[{role:'system',content:'Exact instructions'},repeated,{role:'assistant',content:[{type:'thinking',thinking:'Retain this reasoning',signature:'α'},{type:'toolCall',id:'tool-1',name:'read',arguments:{page:'index',unicode:'漢字'}}],timestamp:2},
 {role:'toolResult',toolCallId:'tool-1',toolName:'read',content:[{type:'text',text:'Whole tool result'},{type:'image',data:'fictional-bytes',mimeType:'image/png'}],isError:false,timestamp:3},repeated,repeated];

test('future requests share prefixes while mixed legacy events reconstruct exact Unicode/tool/repeated occurrences',()=>{
 const f=fixture();try{
  f.append(dialogue.slice(0,2));f.append(dialogue.slice(0,4));f.append(dialogue);f.append(dialogue);
  assert.equal(f.e.store.list('model-input').length,dialogue.length);
  for(const [i,e] of f.requests().entries()){
   assert.equal(e.data.messages,undefined);assert.ok(JSON.stringify(e.data).length<400);
   const expected={call:`${f.scope.run}:${i+1}`,model:'fictional',provider:'fictional',thinkingLevel:'medium',messages:[dialogue.slice(0,2),dialogue.slice(0,4),dialogue,dialogue][i]};
   assert.equal(JSON.stringify(modelInputEvent(f.e.store.db,e as any)),JSON.stringify(expected));
  }
  const legacy={call:'old:1',model:'old',provider:'old',thinkingLevel:'medium',messages:dialogue};
  f.e.store.event(f.m.memoir,f.scope.actor,'memoir',f.w.task,'model_request',legacy,at);
  assert.deepEqual(modelInputEvent(f.e.store.db,f.requests().at(-1) as any),legacy);validateModelInputs(f.e.store.db);
  const first=f.requests()[0];
  assert.deepEqual(f.e.tasks.inspect(f.s.token,f.w.task).events!.filter((e:any)=>e.type==='model_request').map((e:any)=>e.data.messages),[dialogue.slice(0,2),dialogue.slice(0,4),dialogue,dialogue,dialogue]);
  const part=f.e.tasks.historyEvent(f.s.token,f.w.task,Number(first.seq),0,16000);assert.deepEqual(JSON.parse(part.text).messages,dialogue.slice(0,2));
  const monitor=accountMonitor(f.e,f.a.token,{view:'event',id:f.w.task,event:Number(first.seq)}) as any;assert.deepEqual(JSON.parse(monitor.event.text).messages,dialogue.slice(0,2));
  const snapshot=f.e.exportMemoir(f.s.token,f.m.memoir);assert.deepEqual(snapshot.events.find(e=>e.seq===first.seq)!.data.messages,dialogue.slice(0,2));assert.doesNotMatch(JSON.stringify(snapshot),/messagesRef|model-input-chain/);
  const inspector=new RecoveryInspection(f.path);try{assert.deepEqual(inspector.event(f.w.task,Number(first.seq)).event.data.messages,dialogue.slice(0,2));}finally{inspector.close();}
  const legacyRaw=f.e.store.db.prepare('SELECT data FROM events WHERE seq=?').get(f.requests().at(-1)!.seq)!.data;
  f.append([...dialogue,{role:'user',content:'Later'}]);assert.equal(f.e.store.db.prepare('SELECT data FROM events WHERE seq=?').get(f.requests().at(-2)!.seq)!.data,legacyRaw);
 }finally{f.e.close();}
});

test('branch suffixes preserve old requests and genuine repetitions instead of deduplicating occurrences',()=>{
 const f=fixture();try{f.append(dialogue);const old=f.requests()[0];f.append([...dialogue.slice(0,4),repeated,{role:'user',content:'Changed suffix'}]);
 assert.deepEqual(modelInputEvent(f.e.store.db,old as any).messages,dialogue);assert.equal(f.e.store.list('model-input').length,7);
 assert.deepEqual(modelInputEvent(f.e.store.db,f.requests()[1] as any).messages,[...dialogue.slice(0,4),repeated,{role:'user',content:'Changed suffix'}]);
 }finally{f.e.close();}
});

test('node append and event commit atomically, including outer rollback and retry',()=>{
 const f=fixture();try{
  f.e.store.db.exec("CREATE TRIGGER fictional_request_refusal BEFORE INSERT ON events WHEN NEW.type='model_request' BEGIN SELECT RAISE(ABORT,'fictional-refusal'); END");
  assert.throws(()=>f.append(dialogue),/fictional-refusal/);assert.equal(f.e.store.list('model-input').length,0);assert.equal(f.requests().length,0);
  f.e.store.db.exec('DROP TRIGGER fictional_request_refusal');
  assert.throws(()=>f.e.store.transaction(()=>{f.append(dialogue);throw new Error('outer-rollback');}),/outer-rollback/);assert.equal(f.e.store.list('model-input').length,0);
  f.append(dialogue);validateModelInputs(f.e.store.db);assert.deepEqual(modelInputEvent(f.e.store.db,f.requests()[0] as any).messages,dialogue);
 }finally{f.e.close();}
});

for(const mode of ['missing-head','missing-interior','tampered-message','cycle','wrong-count','wrong-hash','wrong-run','wrong-session','mixed-array','unknown-format'])test(`incomplete or altered references refuse complete evidence: ${mode}`,()=>{
 const f=fixture();try{
  f.append(dialogue);const event=f.requests()[0],ref=event.data.messagesRef,head=f.e.store.get(ref.head)!;
  if(mode==='missing-head')f.e.store.db.prepare('DELETE FROM records WHERE id=?').run(ref.head);
  if(mode==='missing-interior')f.e.store.db.prepare('DELETE FROM records WHERE id=?').run(head.data.previous);
  if(mode==='tampered-message'){head.data.message=JSON.stringify({role:'user',content:'Tampered'});f.e.store.put(head);}
  if(mode==='cycle'){head.data.previous=ref.head;f.e.store.put(head);}
  if(mode==='wrong-count')ref.count++;
  if(mode==='wrong-hash')ref.head='model-input:'+digest('absent');
  if(mode==='wrong-run')ref.run='other-run';
  if(mode==='wrong-session')ref.session='other-session';
  if(mode==='mixed-array')event.data.messages=[];
  if(mode==='unknown-format')ref.format='unknown';
  f.e.store.db.prepare('UPDATE events SET data=? WHERE seq=?').run(JSON.stringify(event.data),event.seq);
  assert.throws(()=>modelInputEvent(f.e.store.db,event as any),/model_input_integrity|incomplete or inconsistent/);
  assert.throws(()=>validateModelInputs(f.e.store.db),/model_input_integrity|incomplete or inconsistent/);
  assert.throws(()=>f.e.exportMemoir(f.s.token,f.m.memoir),/incomplete or inconsistent/);
 }finally{f.e.close();}
});

test('valid foreign-task chains refuse substitution and private editor inputs stay outside memoir evidence',()=>{
 const f=fixture();try{
  f.append(dialogue);const own=f.requests()[0];
  const w=worker(f.e,f.m.memoir),run='foreign-run',scope={...f.scope,task:w.task,run,session:w.session};
  f.e.store.put(row('runner',run,scope.memoir,{task:w.task,session:w.session},scope.actor,w.task,'running'));
  new ModelInputWriter(f.e.store,scope).event({call:run+':1',messages:dialogue},'memoir',at);
  const foreign=f.e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request'").get(w.task)!;
  own.data.messagesRef.head=JSON.parse(String(foreign.data)).messagesRef.head;
  assert.throws(()=>modelInputEvent(f.e.store.db,own as any),/incomplete or inconsistent/);
  const privateWorker=worker(f.e,f.m.editor),privateRun='private-run',privateScope={...f.scope,memoir:f.m.editor,task:privateWorker.task,run:privateRun,session:privateWorker.session};
  f.e.store.put(row('runner',privateRun,f.m.editor,{task:privateWorker.task,session:privateWorker.session},privateScope.actor,privateWorker.task,'running'));
  new ModelInputWriter(f.e.store,privateScope).event({call:privateRun+':1',messages:[{role:'user',content:'PRIVATE INPUT CANARY'}]},'private',at);
  assert.doesNotMatch(JSON.stringify(f.e.exportMemoir(f.s.token,f.m.memoir)),/PRIVATE INPUT CANARY|private-run/);
  const reader=f.e.createAccount(f.m.memoir,'Reader'),session=f.e.contexts.open(reader.token,'reader');
  // Account monitor checks access before it can inspect or resolve private nodes.
  assert.throws(()=>accountMonitor(f.e,reader.token,{view:'event',id:privateWorker.task,event:Number(foreign.seq)}),/unavailable/);
  assert.throws(()=>f.e.tasks.inspect(session.token,privateWorker.task),/unavailable|preparation/);
 }finally{f.e.close();}
});

test('a raw native database snapshot retains exact physical references and complete inputs without writer authority',()=>{
 const f=fixture();try{
  f.append(dialogue.slice(0,2));f.append(dialogue);const before=f.requests(),nodes=f.e.store.list('model-input');
  const target=join(f.root,'snapshot.sqlite');snapshotDatabase(f.path,target);const held=new RecoveryInspection(target);
  try{
   assert.deepEqual(held.event(f.w.task,Number(before[1].seq)).event.data.messages,dialogue);
   assert.deepEqual(held.db.prepare("SELECT data FROM events WHERE type='model_request' ORDER BY seq").all().map(e=>JSON.parse(String(e.data))),before.map(e=>e.data));
   assert.equal(Number(held.db.prepare("SELECT count(*) AS n FROM records WHERE kind='model-input'").get()!.n),nodes.length);
  }finally{held.close();}
  // Corrupt only the disposable copy; raw validation must refuse the incomplete graph.
  const db=new DatabaseSync(target);try{
   for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'unit_%'").all())db.exec(`DROP TRIGGER ${t.name}`);
   db.prepare('DELETE FROM records WHERE id=?').run(before[1].data.messagesRef.head);
   assert.throws(()=>validateModelInputs(db),/incomplete or inconsistent/);
  }finally{db.close();}
  validateModelInputs(f.e.store.db);assert.deepEqual(modelInputEvent(f.e.store.db,f.requests()[1] as any).messages,dialogue);
 }finally{f.e.close();}
});

test('backup validation checks repeated large heads in bounded passes rather than once per request',()=>{
 const f=fixture();try{
  const message=[{role:'user',content:'Large fictional exact input. '.repeat(20000)}];
  const runner=f.e.store.get(f.scope.run)!;runner.data.messages=message;runner.data.checkpoint={messages:message};f.e.store.put(runner);
  for(let i=0;i<100;i++)f.append(message);
  assert.equal(f.e.store.list('model-input').length,1);
  const original=JSON.parse,prepare=f.e.store.db.prepare;let largeParses=0,ownershipLookups=0;
  f.e.store.db.prepare=((sql:string)=>{if(sql.includes("FROM records WHERE id=? AND kind='runner'"))ownershipLookups++;return prepare.call(f.e.store.db,sql);}) as any;
  JSON.parse=((value:string,...args:any[])=>{if(value.length>500000)largeParses++;return original(value,...args as []);}) as typeof JSON.parse;
  try{validateModelInputs(f.e.store.db);}finally{JSON.parse=original;f.e.store.db.prepare=prepare;}
  assert.ok(largeParses<=4,`Repeated shared-head body parses: ${largeParses}`);
  assert.equal(ownershipLookups,1,'One ownership lookup per grouped runner/session');
 }finally{f.e.close();}
});

test('valid same-task nodes from another runner/session cannot replace the original input',()=>{
 const f=fixture();try{
  f.append(dialogue);const own=f.requests()[0];
  const scope={...f.scope,run:'other-session-run',session:'other-session'};
  const session=f.e.store.get(f.scope.session)!;f.e.store.put({...session,id:scope.session});
  f.e.store.put(row('runner',scope.run,scope.memoir,{session:scope.session},scope.actor,scope.task,'running'));
  new ModelInputWriter(f.e.store,scope).event({call:scope.run+':1',messages:dialogue},'memoir',at);
  validateModelInputs(f.e.store.db);
  const other=f.requests()[1];own.data.messagesRef.head=other.data.messagesRef.head;
  assert.throws(()=>modelInputEvent(f.e.store.db,own as any),/incomplete or inconsistent/);
 }finally{f.e.close();}
});
