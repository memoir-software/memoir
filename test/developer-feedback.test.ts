import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {row,Store} from '../src/store.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import {enrollDogfood,closeDogfood,dogfoodStatus,recordDogfoodHost,recordFeedback} from '../src/test-feedback.ts';
import {prepare,setup} from './helpers.ts';
import type {Context} from '../src/engine/core.ts';
import {createMemoryService} from '../src/memory-service.ts';
const key=()=>crypto.randomUUID(),decode=(r:any)=>JSON.parse(r.content[0].text.split('\n')[0]);
function fixture(){const f=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional memoir'});return {...f,dir:f.root};}

test('feedback inspector is read-only and allowlisted; it names the sender, while old feedback, sessions, extra fields and secrets stay private',()=>{
 const {e,a,m,hostPath:path}=fixture();try{
  const s=e.contexts.open(a.token,key());prepare(e,s.token,s.entry);e.store.event(m.memoir,'private','private',s.session,'test_feedback',{text:'OLD_PRIVATE_TEXT',final:true},e.now());
  assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'not opted in'},key()),{code:'message_kind'});
  enrollDogfood(e,s.session);assert.throws(()=>closeDogfood(e,s.session,true),{code:'test_final_reflection_missing'});
  const send=(text:string,operation:string)=>{e.unsent.add(s.token,m.memoir,{kind:'feedback',text},operation+'-add');return e.unsent.send(s.token,m.memoir,operation+'-send');};
  const sent=send('A generalized refusal should identify the next operation.','stable');assert.deepEqual(send('A generalized refusal should identify the next operation.','stable'),sent);
  const first={feedback:e.feedbackStore.list('developer-feedback')[0].id};
  send('Everything went smoothly; no further suggestions.','second');closeDogfood(e,s.session,true);
  const stored=e.feedbackStore.get(first.feedback)!;stored.data.intakeRelease='PRIVATE_INVALID_RELEASE';stored.data.secret='SECRET_EXTRA_FIELD';stored.data.transcript='PRIVATE_TRANSCRIPT';e.feedbackStore.put(stored);
  e.store.put(row('unrelated','private-row',m.editor,{text:'RAW_PRIVATE_MEMORY'}));
  e.feedbackStore.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');const before=readFileSync(path);
  const view=inspectDeveloperFeedback(path,0,1),text=JSON.stringify(view);assert.ok(view.next);assert.equal(view.items.length,1);assert.equal(inspectDeveloperFeedback(path,Number(view.next)).items.length,1);
  assert.deepEqual(view.items[0].sender,{account:a.account});
  assert.equal(view.recentContexts[0].status,'completed');assert.equal(view.recentContexts[0].reflection,'retained');
  for(const privateText of ['OLD_PRIVATE_TEXT','PRIVATE_INVALID_RELEASE','SECRET_EXTRA_FIELD','PRIVATE_TRANSCRIPT','RAW_PRIVATE_MEMORY',a.token,s.session])assert.equal(text.includes(privateText),false,privateText);
  assert.deepEqual(readFileSync(path),before);assert.throws(()=>inspectDeveloperFeedback(path,-1));assert.throws(()=>inspectDeveloperFeedback(path,0,101));
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='test_feedback' AND json_extract(data,'$.text')='OLD_PRIVATE_TEXT'").get()!.n,1);
 }finally{e.close();}
});

test('each context keeps its own reflection; helpers and interrupted contexts remain separate',async()=>{
 const {e,a,m,hostPath:path}=fixture();try{
  const bridge=new MemoryBridge(e,a.token,true);
  const call=async(context:string,name:string,args:any={})=>{const result=await bridge.callAsync(name,name==='startup'?{}:{memoir:'memoir',...args},context,key());return name==='startup'?{}:decode(result);};
  await call('main','startup');await call('helper','startup');await call('interrupted','startup');
  assert.equal(e.feedbackStore.list('dogfood-context').length,3);
  const feedback=async(context:string,memoir:string,text:string)=>{await call(context,'feedback',{memoir,text});return call(context,'send',{memoir});};
  assert.deepEqual(await feedback('main','memoir','Fictional startup was clear; no suggestions.'),{batches:[],delivered:[1]});assert.equal(bridge.hostFeedbackStatus('main').reflected,true);assert.equal(bridge.hostFeedbackStatus('helper').reflected,false);
  await feedback('helper','memoir','No suggestions from this helper.');bridge.hostFeedbackClose(['helper'],['main']);
  // Separate helper contexts retain their own reflection and completion status.
  assert.deepEqual(inspectDeveloperFeedback(path).items.map(i=>i.sender),[{account:a.account},{account:a.account}]);
  const contexts=inspectDeveloperFeedback(path).recentContexts;assert.deepEqual(contexts.map(r=>r.status).sort(),['completed','interrupted','stop_observed']);assert.equal(contexts.find(r=>r.status==='interrupted')!.reflection,'missing');
  const off=new MemoryBridge(e,a.token);assert.equal(off.list().some(t=>t.name==='feedback'),false);assert.equal(off.list().some(t=>t.name==='test_feedback'),false);assert.equal(e.store.list('message',{memoir:m.memoir}).length,0);
 }finally{e.close();}
});

test('inspector output is exactly what the current writer stores: no removed field, none defaulted from a missing one',()=>{
 const {e,a,s,hostPath:path}=setup();try{
  enrollDogfood(e,s.session,'outside');recordDogfoodHost(e,'outside','Fictional-Host/1.0');
  recordFeedback(e,e.store.get<Context>(s.session)!,'Fictional reflection.');closeDogfood(e,s.session,true);
  const view=inspectDeveloperFeedback(path),[item]=view.items,[context]=view.recentContexts;
  // A checkout has no RELEASE; a deployed release names itself (feedback-wrapper.test.ts).
  assert.deepEqual(Object.keys(view).sort(),['audience','contextLimit','items','next','recentContexts','release','scope','version']);
  assert.equal(view.release,null);
  assert.deepEqual(Object.keys(item).sort(),['at','context','cursor','host','id','role','sender','text']);
  assert.deepEqual(Object.keys(item.sender!).sort(),['account']);
  assert.deepEqual(Object.keys(context).sort(),['closed','context','host','reflected','reflection','role','started','status']);
  for(const value of [...Object.values(item),...Object.values(item.sender!),...Object.values(context)])assert.ok(value!==null&&value!=='null'&&value!=='undefined',JSON.stringify({item,context}));
  assert.equal(item.host,'Fictional-Host/1.0');assert.equal(context.reflection,'retained');
  assert.deepEqual(item.sender,{account:a.account});
 }finally{e.close();}
});

test('synthetic historical sender-field format uses its matching event; missing event supplies no identity',()=>{
 // Format-only historical input, with no unit descriptor, host placement or
 // runtime admission. It does not establish a positive custody history.
 const root=mkdtempSync(join(tmpdir(),'memoir-feedback-history-')),path=join(root,'synthetic.sqlite'),store=new Store(path);
 try{
  store.put(row('memoir','fictional-memoir','fictional-memoir',{name:'Historical fictional memoir'}));
  store.put(row('account','fictional-sender','fictional-memoir',{name:'Historical fictional sender'}));
  for(const id of ['with-event','without-event'])store.put(row('developer-feedback',id,'',{text:'Fictional historical reflection.',at:'2026-01-01',role:'external'},'','historical-context','shared'));
  store.event('fictional-memoir','fictional-sender','private','historical-context','test_feedback',{id:'with-event'},'2026-01-01');
  const before=readFileSync(path),items=inspectDeveloperFeedback(path).items;
  assert.deepEqual(items.map(i=>i.sender),[{account:'fictional-sender',name:'Historical fictional sender',memoir:'Historical fictional memoir'},undefined]);
  assert.equal('sender' in items[1],false);assert.deepEqual(readFileSync(path),before);
 }finally{store.close();}
});
