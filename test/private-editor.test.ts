import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {row} from '../src/store.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {workerTools} from '../src/runner.ts';
import {deliverInstructions} from '../src/instruction-delivery.ts';
import {instance,type Step} from './e2e-fixture.ts';
import {resolveJson} from '../src/content.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Inspected fictional editorial decisions.',preservation:'Kept their reasons and reopening conditions.',connections:'Checked the revised private path.'};
const lead='The workshop editor retains its decisions so a later task can understand why the equipment guidance is arranged as it is. Earlier reader observations showed that volunteers struggled to find operating checks behind an archive label, although the measurements and comparison table helped once reached. The chosen route therefore leads directly to the practical guidance while keeping the dated observations in their own page. This memory distinguishes the evidence for that decision from the circumstances that would justify reconsidering it, so future editors can respond to new needs without repeating the same debate.';
const md=(text=lead)=>`---\nrequires: []\n---\n# Index\n\n${text}`;
function start(e:any,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}
function issue(f:ReturnType<typeof setupUnit>,memoir:string,text:string){
 const {e,s}=f,index=e.memoir(memoir).data.index;prepare(e,s.token,index);e.unsent.add(s.token,memoir,{kind:'report',text},key());
 const batch=e.unsent.send(s.token,memoir,key()).batches[0].batch,w=start(e,e.tasks.launchBatch(batch,key()).task);prepare(e,w.token,index);e.batches.read(w.token);
 const result=e.batches.issue(w.token,{page:index,observation:text,outcome:'Retained for editorial judgment.'},key()).issue;
 e.batches.confirm(w.token,{item:e.store.get(batch)!.data.items[0].item,result:'unchanged',reason:'Retained the observation.'},key());e.tasks.finish(w.token,'success','Observation retained.',key());return result;
}
function three(f:ReturnType<typeof setupUnit>,memoir:string){return [0,1,2].map(n=>issue(f,memoir,`Reader ${n} could not recover the earlier decision from this memory.`));}

test('private memory issues dispatch one direct editor beside distinct ordinary work, with fresh ordered preparation and persistent claims',()=>{
 const f=setupUnit(),{e,m,unit}=f;try{
  const scopes=[m.memoir,m.editor];assert.equal(e.work.pending(scopes,[m.memoir]).pending.length,0);
  issue(f,m.editor,'First private observation.');issue(f,m.editor,'Second private observation.');assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  issue(f,m.editor,'Third private observation.');const candidate=e.editor.candidates(m.memoir)[0];assert.equal(candidate.memoir,m.editor);
  const task=e.editor.launch(m.memoir,{trigger:candidate.id},key()).task!;assert.equal(e.store.get(task)?.memoir,m.editor);assert.equal(e.store.get(task)?.actor,`editor:${m.memoir}`);
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);three(f,m.memoir);const ordinary=e.editor.launch(m.memoir,{},key()).task!;assert.notEqual(ordinary,task);assert.equal(e.store.get(ordinary)?.memoir,m.memoir);
  const raw=e.tasks.start(task,key(),key());assert.deepEqual(raw.required.slice(0,2),[m.index,unit.editor.root]);prepare(e,raw.token,raw.entry);assert.throws(()=>e.editor.attention(raw.token),{code:'task_preparation'});
  const delivered=deliverInstructions(e,raw.token,raw.required);assert.deepEqual(delivered.map(p=>p.id),[m.index,unit.editor.root]);assert.equal(delivered[0].startupRead?.arguments.page,'workshop:index');assert.equal(delivered[1].startupRead?.arguments.page,'index');
  assert.equal(e.editor.opening(task).editorMemory.index,'index');e.tasks.scratchpad(raw.token,'Investigate the private decision path.',key());e.tasks.handoff(raw.token,'Read retained reports.',key());assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  const next=start(e,task);assert.throws(()=>e.editor.consider(next.token,'Considered.',key()),{code:'editor_issue_unread'});for(const id of e.editor.attention(next.token).work!.issues!)e.batches.issueRead(next.token,id,0,16000);
  e.editor.consider(next.token,'Keep watching without duplicating facts.',key());e.tasks.finish(next.token,'success','Considered private evidence.',key());assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  const other=start(e,ordinary);assert.throws(()=>e.unsent.source(other.token,m.memoir,{title:'Unallowed ordinary source',content:'Must stay out.'},key()),{code:'unavailable'});const source=e.unsent.source(other.token,m.editor,{title:'Permitted private source',content:'An exact fictional original.'},key());e.unsent.remove(other.token,m.editor,{source:source.source},key());e.tasks.finish(other.token,'partial','Ordinary evidence remains unconsidered.',key());assert.equal(e.editor.candidates(m.memoir).length,1);assert.equal(e.editor.candidates(m.memoir)[0].memoir,m.memoir);
 }finally{e.close();}
});

test('private editor publication has independent review and private rules; ordinary readers and writers cannot inspect it',()=>{
 const f=setupUnit(),{e,m,unit}=f;try{
  three(f,m.editor);const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  for(const id of e.editor.attention(w.token).work!.issues!)e.batches.issueRead(w.token,id,0,16000);e.editor.consider(w.token,'Clarify earlier reasons.',key());
  e.tasks.scratchpad(w.token,'Make earlier editorial reasoning intelligible to future editor tasks.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[unit.editor.root],false,key());e.prepareEdit(w.token,unit.editor.root);
  assert.throws(()=>e.reorganizationProtect(w.token,[m.index],false,key()),{code:'unavailable'});assert.throws(()=>e.draft(w.token,m.index,md(),key()),{code:'protection_required'});assert.equal(e.store.list('draft',{actor:w.task}).length,0);e.draft(w.token,unit.editor.root,md(),key());e.draft(w.token,unit.editor.root,ruleDocument({thisPage:'',everythingBelow:'Keep decisions with their reasons. Reopen them when a new reader need changes the tradeoff.'}),key(),'editorial-rules');
  const r=e.review(w.token,'Clarify decision memory','Preserve the explanation of the chosen route.',[],key());assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
  const v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);const read=(version:'old'|'proposed',page:string)=>{const p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const d of p.missing!)read(version,d.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked private decision preservation.',key());e.publish(w.token,r.token,key());e.tasks.inspectResult(w.token,r.reviewers![0]);e.tasks.finish(w.token,'success','Private memory repaired.',key());
  assert.equal(e.store.list('publication',{parent:w.task})[0].memoir,m.editor);assert.equal(e.readDocument(f.s.token,unit.editor.root,'editorial-rules').markdown?.includes('Keep decisions'),true);assert.equal(e.tasks.inspect(f.s.token,w.task,false).id,w.task);
  const member=e.createCredential(m.memoir,'Member'),s=e.contexts.open(member.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,m.index);assert.throws(()=>e.read(s.token,unit.editor.root),{code:'unavailable'});assert.throws(()=>e.readDocument(s.token,unit.editor.root,'editorial-rules'),{code:'unavailable'});assert.throws(()=>e.tasks.inspect(s.token,w.task,false),{code:'unavailable'});
  const ordinary=start(e,fixtureScribe(e,m.memoir,{assignment:'Ordinary maintenance.'}).task);assert.throws(()=>e.read(ordinary.token,unit.editor.root),{code:'unavailable'});
  const snapshot=e.exportForAccount(member.token,m.memoir);assert.equal(JSON.stringify(snapshot).includes('Keep decisions with their reasons'),false);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
 }finally{e.close();}
});

test('private size and rule work retain independent claims, unmet targets and changed fingerprints',()=>{
 const f=setupUnit(),{e,m,unit}=f;try{
  const s=start(e,fixtureScribe(e,m.editor,{assignment:'Seed fictional long memory.'}).task);prepare(e,s.token,unit.editor.root);e.prepareEdit(s.token,unit.editor.root);e.draft(s.token,unit.editor.root,md(lead+'\n\n'+'A retained observation remains dated. '.repeat(250)),key());e.publish(s.token,e.review(s.token,'Seed','Fictional size pressure.',[],key()).token,key());e.tasks.finish(s.token,'success','Seeded long memory.',key());
  const size=e.editor.candidates(m.memoir).find(w=>w.kind==='size')!;assert.equal(size.memoir,m.editor);const w=start(e,e.editor.launch(m.memoir,{trigger:size.id},key()).task!);assert.ok(e.editor.activity(w.token,{section:'changes'}).changes.some(c=>c.subject===s.task));e.editor.consider(w.token,'Reduction remains necessary.',key());assert.throws(()=>e.tasks.finish(w.token,'success','Acknowledged.',key()),{code:'reorganization_target_size'});
  const rule='rule-maintenance:'+unit.editor.root;e.store.put(row('maintenance',rule,m.editor,{page:unit.editor.root,reason:'rules',fingerprint:'first'},'',unit.editor.root,'pending'));const r=start(e,e.editor.launch(m.memoir,{trigger:rule},key()).task!);e.editor.consider(r.token,'Rules considered.',key());const changed=e.store.get(rule)!;changed.data.fingerprint='second';e.store.put(changed);e.tasks.finish(r.token,'success','Considered earlier rules.',key());e.tasks.finish(w.token,'partial','Reduction remains.',key());assert.deepEqual(e.editor.candidates(m.memoir).map(w=>w.kind).sort(),['rules','size']);
 }finally{e.close();}
});

test('dispatcher runs private care with ordinary routing, synchronized private saving and owner messages',async()=>{
 const f=setupUnit(),{e,m,unit}=f,errors:unknown[]=[],ran:string[]=[];let editor='';
 three(f,m.editor);
 const host=new Dispatcher(e,{memoirs:[m.memoir,m.editor],ordinary:[m.memoir],capacity:1,onError:(_id,error)=>{errors.push(error);host.dispose();},run:async task=>{
  ran.push(task);const t=e.store.get(task)!,w=start(e,task);
  if(t.data.role==='editor'){
   editor=task;assert.equal(t.memoir,m.editor);assert.equal(t.actor,`editor:${m.memoir}`);
   for(const id of e.editor.attention(w.token).work!.issues!)e.batches.issueRead(w.token,id,0,16000);e.editor.consider(w.token,'Retain the existing private memory purpose.',key());
   const tools=workerTools(e,w.token,'editor'),call=(name:string,args:object)=>tools.find(t=>t.name===name)!.execute(key(),args);
   const homeRead=await call('read',{page:'workshop:index'});assert.equal(JSON.stringify(homeRead).includes('Unavailable page'),false);
   await call('source',{memoir:e.memoirLabel(m.editor,m.editor),title:'Fictional owner instruction',excerpt:'Keep the dates of measurements in any revised equipment guidance.'});
   await assert.rejects(call('source',{memoir:e.memoirLabel(m.editor,m.memoir),title:'Unallowed ordinary source',excerpt:'Must not enter ordinary sources.'}),{code:'unavailable'});
   await call('contribute',{text:'The owner asks that dates stay with measurements when revising equipment guidance. Preserve this instruction and its source.',sources:[1]});
   assert.throws(()=>e.tasks.finish(w.token,'success','Too early.',key()),{code:'editor_saving_unsent'});
   await call('message',{text:'Fictional owner notice from private care.'});await call('send',{});
   const batch=e.store.list('batch',{parent:w.session})[0];assert.equal(batch.memoir,m.editor);
   const notice=e.store.list('message',{memoir:m.memoir}).find(r=>r.data.information==='Fictional owner notice from private care.');assert.equal(notice?.data.recipient,f.owner.credential);
   assert.throws(()=>e.tasks.finish(w.token,'success','Still too early.',key()),{code:'editor_saving_unfinished'});
   const result=await e.tasks.childWait(w.token,batch.id);assert.equal(result.progress,'completed');prepare(e,w.token,unit.editor.root);e.tasks.finish(w.token,'success','Saved and received the private-memory reply.',key());
  }else{
   assert.equal(t.data.role,'report');assert.equal(t.memoir,m.editor);prepare(e,w.token,unit.editor.root);e.batches.read(w.token);const b=e.store.get(t.data.batch)!;assert.equal(b.data.sources.length,2);const original=b.data.sources.find((id:string)=>e.store.get(id)?.data.description==='Fictional owner instruction')!;assert.ok(original);e.sourceRead(w.token,original);assert.throws(()=>e.unsent.source(w.token,m.editor,{title:'No outside evidence',content:'Ordinary scribes cannot create sources.'},key()),{code:'unavailable'});e.prepareEdit(w.token,unit.editor.root);e.draft(w.token,unit.editor.root,md(lead+'\n\nThe owner asks that measurement dates remain with revised equipment guidance.[^owner]\n\n[^owner]: '+original),key());e.publish(w.token,e.review(w.token,'Retain owner instruction','Keep the original instruction with editorial decision context.',[original],key()).token,key());for(const item of b.data.items)e.batches.confirm(w.token,{item:item.item,result:'saved',pages:[unit.editor.root]},key());e.tasks.finish(w.token,'success','Saved the owner instruction with its original excerpt.',key());
  }
 }});
 try{await host.reconcile();await host.idle();assert.deepEqual(errors,[]);assert.equal(ran.length,2);assert.equal(e.store.get(editor)?.state,'finished');await host.reconcile();await host.idle();assert.equal(ran.length,2);assert.equal(e.editor.eligibility(m.memoir).eligible,false);}
 finally{host.dispose();e.close();}
});

// Confirmation outcomes and omitted claims feed the real private-saving barrier.
// A whole item not saved must be resent. Claims a scribe deliberately left out
// of a batch it otherwise saved can be resent or accepted by the editor.
for(const mode of ['already_saved','unchanged','not_saved','omitted','omitted_accepted','omitted_partial'] as const)test(`private saving preserves ${mode} confirmation semantics`,async()=>{
 const f=setupUnit(),{e,m,s,unit}=f;try{
  three(f,m.editor);const editor=start(e,e.editor.launch(m.memoir,{},key()).task!);
  for(const id of e.editor.attention(editor.token).work!.issues!)e.batches.issueRead(editor.token,id,0,16000);
  e.editor.consider(editor.token,'The observations are understood; retain the supported conclusion.',key());
  e.unsent.add(editor.token,m.editor,{kind:'report',text:'Retain the supported editorial conclusion.'},key());
  const batch=(e.unsent.sendNow(editor.token,key()) as any).batches[0].batch;
  const omission={claim:'A reader requested a full rewrite.',reason:'No retained reader account supports that assertion.'};
  const answer=(id:string,omitted:boolean,result:'already_saved'|'unchanged'|'not_saved',outcome:'success'|'partial'='success')=>{
   const w=start(e,e.tasks.launchBatch(id,key()).task);prepare(e,w.token,unit.editor.root);e.batches.read(w.token);
   const item=e.store.get(id)!.data.items[0].item;
   e.batches.confirm(w.token,{item,result,pages:[unit.editor.root],reason:'The current memory holds the supported conclusion.',
    ...(omitted?{omitted:[omission]}:{})},key());
   e.tasks.finish(w.token,outcome,'Processed the supported part.',key());
  };
  const deliberate=mode.startsWith('omitted'),item=e.store.get(batch)!.data.items[0].item;
  const refused=(call:()=>unknown,code:string)=>{try{call();}catch(error:any){assert.equal(error.code,code);return JSON.parse(error.message);}assert.fail(`expected ${code}`);};
  const steps=()=>e.editor.status(editor.token).closing!.filter(step=>['wait','omissions_accept'].includes(step.operation)||step.ids).map(step=>[step.operation,step.ids]);
  // Nothing can be accepted before the reply exists and has been received.
  assert.throws(()=>e.batches.acceptOmissions(editor.token,batch,'Too early.',key()),{code:'editor_saving_unfinished'});
  answer(batch,deliberate,deliberate?'already_saved':mode as any,mode==='omitted_partial'?'partial':'success');
  if(deliberate){
   assert.throws(()=>e.batches.acceptOmissions(editor.token,batch,'Unread.',key()),{code:'editor_saving_result_unread'});
   // A saved batch with deliberate omissions is first an unread reply, unless its scribe did not report success.
   assert.equal(refused(()=>e.tasks.finish(editor.token,'success','Premature.',key()),mode==='omitted_partial'?'editor_saving_failed':'editor_saving_result_unread').operation,'wait');
  }
  const reply=await e.tasks.childWait(editor.token,batch);assert.equal(reply.progress,'completed');
  if(mode==='omitted'||mode==='omitted_accepted'){
   // The reply names each omitted claim and the editor's two ways forward.
   assert.match(reply.reply!,/Claims not saved:[\s\S]*A reader requested a full rewrite/);
   assert.deepEqual(reply.omitted,[{item,...omission}]);assert.match(reply.choice,/omissions_accept\(\{batch,reason\}\)/);
   for(const close of [()=>e.tasks.handoff(editor.token,'Premature.',key()),()=>e.tasks.finish(editor.token,'success','Premature.',key())]){
    const refusal=refused(close,'editor_saving_omitted');assert.deepEqual(refusal.batches,[batch]);assert.equal(refusal.operation,'omissions_accept');
   }
   assert.deepEqual(steps(),[['omissions_accept',[batch]]]);
  }else assert.equal(reply.omitted,undefined);
  if(mode==='not_saved'||mode==='omitted_partial'){
   // Not a deliberate omission from a saved batch: nothing to accept, and the received reply is no longer waited for.
   const refusal=refused(()=>e.batches.acceptOmissions(editor.token,batch,'The page already says enough.',key()),'omissions_unacceptable');assert.equal(refusal.operation,'contribute');
   assert.equal(e.store.get(batch)!.data.omissionsAccepted,undefined);
   assert.equal(refused(()=>e.tasks.handoff(editor.token,'Premature.',key()),'editor_saving_failed').operation,'contribute');
   assert.equal(refused(()=>e.tasks.finish(editor.token,'success','Premature.',key()),'editor_saving_failed').operation,'contribute');
   assert.deepEqual(steps(),[['contribute',[batch]]]);
  }
  if(mode==='already_saved'||mode==='unchanged')assert.throws(()=>e.batches.acceptOmissions(editor.token,batch,'Nothing was omitted.',key()),{code:'omissions_unacceptable'});
  if(mode==='omitted'||mode==='not_saved'||mode==='omitted_partial'){
   e.unsent.add(editor.token,m.editor,{kind:'report',text:'Retain only the supported editorial conclusion; omit the unestablished assertion.'},key());
   const replacement=(e.unsent.sendNow(editor.token,key()) as any).batches[0].batch;answer(replacement,false,'already_saved');
   await e.tasks.childWait(editor.token,replacement);
   assert.equal(e.store.get(batch)!.data.omissionsAccepted,undefined);
  }
  if(mode==='omitted_accepted'){
   // Only the sending editor decides, with a reason; the decision is recorded and the reply stays as written.
   assert.throws(()=>e.batches.acceptOmissions(s.token,batch,'Not mine to accept.',key()),{code:'unavailable'});
   assert.throws(()=>e.batches.acceptOmissions(editor.token,batch,'  ',key()),{code:'omissions_reason'});
   assert.throws(()=>e.batches.acceptOmissions(editor.token,batch,'x'.repeat(1001),key()),{code:'omissions_reason'});
   const reason='The rewrite request was my inference, not a reader account; later editors do not need it.';
   const accepted=e.batches.acceptOmissions(editor.token,batch,reason,key());
   assert.deepEqual(accepted.accepted,[{item,claim:omission.claim}]);assert.deepEqual(steps(),[]);
   const record=e.store.get(batch)!.data;assert.equal(record.omissionsAccepted.reason,reason);assert.equal(record.omissionsAccepted.claims,1);
   assert.match(record.reply.text,/Claims not saved/);assert.equal(record.confirmations[item].omitted.length,1);
   // A repeated acceptance changes nothing, and a later wait no longer asks for the choice.
   e.batches.acceptOmissions(editor.token,batch,'A second reason.',key());assert.equal(e.store.get(batch)!.data.omissionsAccepted.reason,reason);
   const events=e.store.db.prepare("SELECT data,refs FROM events WHERE type='omissions_accepted'").all().map(r=>resolveJson(e.store.db,r as any));
   assert.equal(events.length,1);assert.deepEqual(events[0],{batch,reason,omitted:[{item,claim:omission.claim}]});
   assert.equal((await e.tasks.childWait(editor.token,batch)).omitted,undefined);
   // A reply Memoir wrote for a failed scribe, a stopped one, or an unconfirmed item is never a deliberate omission.
   const saved=e.store.get(batch)!,altered=(change:(data:any)=>void)=>{const copy=structuredClone(saved);change(copy.data);return e.batches.omissions(copy as any).length;};
   assert.equal(altered(()=>{}),1);
   assert.equal(altered(d=>{d.reply.failed=true;}),0);assert.equal(altered(d=>{d.reply.author='engine';}),0);
   assert.equal(altered(d=>{d.reply.stopped=true;}),0);assert.equal(altered(d=>{d.reply.outcome='unable';}),0);
   assert.equal(altered(d=>{d.confirmations[item].result='not_saved';}),0);assert.equal(altered(d=>{delete d.confirmations[item];}),0);
  }
  assert.equal(e.tasks.finish(editor.token,'success','Saved and received the supported conclusion.',key()).status,'finished');
  assert.equal(e.store.list('publication').length,0);assert.equal(e.work.pending([m.memoir,m.editor],[]).pending.length,0);
 }finally{e.close();}
});

// Scripted protocol evidence, not a claim about a model's editorial judgment.
// Unlike the historical ledger actor, these editors consider their actual
// condition, explicitly select knowledge, and wait for the report's reply.
for(const changedNeed of [false,true])test(`a fresh editor uses saved private reasons to ${changedNeed?'reopen':'retain'} a choice after new intake`,async()=>{
 const original='Keep operating checks under Equipment because volunteers find the comparison table useful there. Reopen this choice only if a distinct reader need cannot be served by that route. The private planning label is Copper Lantern.';
 const followup=changedNeed?'A distinct reader need cannot be served by that route: new volunteers need a separate accessible checklist.':'Another volunteer found the comparison table useful. No distinct reader need has emerged.';
 const selected='The fictional workshop owner directs: ',assessment='The fictional workshop owner reports: ';
 const observed:{task:string;memory:string;message:string;decision:string;reply?:string}[]=[];
 const f=await instance({editor:true,capacity:1,choices:{saveItem:item=>item.text.startsWith(selected)||item.text.startsWith(assessment),editor:(e,task):Step[]=>{
  const memory=e.editor.opening(task).editorMemory;
  // Every invocation gets its own closure. The later task can obtain the
  // earlier choice only from its own delivered read, not a shared variable.
  const observation={task,memory:'',message:'',decision:'',reply:undefined as string|undefined};observed.push(observation);
  let initial=false,saved='',batch='';
  const steps:Step[]=[
   ()=>({name:'read',arguments:{page:memory.index}}),
   ({last})=>{assert.equal(last.status,'delivered');observation.memory=last.markdown;return {name:'editor_inbox',arguments:{}};},
   ({last})=>{assert.equal(last.messages.length,1);assert.equal(last.next,null);return {name:'editor_message_read',arguments:{message:last.messages[0].id}};},
   ({last})=>{
    observation.message=last.information;initial=observation.message.startsWith('Keep operating checks');
    if(initial){saved=selected+observation.message;observation.decision='Retain the owner’s choice with its reason and reopening condition.';}
    else{
     const prior=/Keep operating checks under (\w+) because ([^.]+)\. Reopen this choice only if ([^.]+)\./.exec(observation.memory);
     assert.ok(prior,'fresh editor must recover the saved choice, reason and reopening condition from its read');
     const reopen=observation.message.toLowerCase().startsWith(prior[3]);
     observation.decision=`${reopen?'Reopen':'Retain'} ${prior[1]}: the retained reason is ${prior[2]}; the condition is ${prior[3]}. New evidence ${reopen?'meets':'does not meet'} that condition.`;
     saved=assessment+observation.message+' My editorial assessment: '+observation.decision;
    }
    return {name:'editor_consider',arguments:{text:observation.decision}};
   },
   ()=>({name:'source',arguments:{memoir:memory.memoir,title:initial?'Fictional owner message about Equipment':'Fictional follow-up about reader needs',excerpt:observation.message}}),
   ()=>({name:'contribute',arguments:{memoir:memory.memoir,text:saved,sources:[1]}}),
   ()=>({name:'send',arguments:{memoir:memory.memoir}}),
   ({last})=>{assert.equal(last.batches.length,1);batch=last.batches[0].batch;return {name:'wait',arguments:{batch}};},
   ({last})=>{assert.equal(last.progress,'completed');assert.match(last.reply,/Item 1: saved/);observation.reply=last.reply;return {name:'read',arguments:{page:memory.index}};},
   ()=>({name:'task_finish',arguments:{outcome:'success',completion:observation.decision}})
  ];
  return steps.map(step=>input=>{try{return step(input);}catch(error){console.error('Private saving script failed',error,JSON.stringify(input.last));throw error;}});
 }}});
 const {e,m}=f,root=e.memoir(m.editor).data.index as string;
 try{
  // Give the private index meaningful native context, without importing the
  // old short-page corpus or turning the default report script into a saver.
  const seed=start(e,fixtureScribe(e,m.editor,{assignment:'Introduce fictional editorial decision memory.'}).task);
  prepare(e,seed.token,root);e.prepareEdit(seed.token,root);e.draft(seed.token,root,md(),key());
  e.publish(seed.token,e.review(seed.token,'Introduce decision context','Explain why future editors retain reasons and conditions.',[],key()).token,key());
  e.tasks.finish(seed.token,'success','Introduced decision context.',key());
  const publicBefore=e.store.get(m.index)!.data.body;
  const owner=f.outside();await owner.startup();
  await f.settle();assert.equal(f.turns.count,0);assert.deepEqual(f.started,[]);
  await owner.call('message',{memoir:'memoir',text:original});await owner.call('send',{memoir:'memoir'});
  await f.settle();assert.deepEqual(f.errors,[]);assert.equal(observed.length,1);assert.ok(observed[0].reply);
  const first=f.started.slice(),savedBody=e.store.get(root)!.data.body,savedRevision=e.store.get(root)!.data.revision;
  assert.deepEqual(first.map(id=>e.store.get(id)!.data.role),['editor','report']);
  assert.ok(savedBody.includes(selected+original));assert.ok(savedBody.startsWith(lead));
  const report=e.store.get(first[1])!,batch=e.store.get(report.data.batch)!;
  assert.equal(report.memoir,m.editor);assert.equal(batch.memoir,m.editor);
  assert.equal(batch.data.items.length,1);assert.equal(batch.data.items[0].text,selected+original);
  const source=e.store.get(batch.data.sources[0])!;assert.equal(source.data.description,'Fictional owner message about Equipment');assert.equal(source.data.content,original);
  assert.ok(savedBody.includes(source.id));assert.equal(batch.data.confirmations[1].result,'saved');assert.ok(batch.data.received);
  const publications=e.store.list('publication',{parent:report.id});assert.equal(publications.length,1);assert.equal(publications[0].memoir,m.editor);
  // Time and repeated reconciliation cannot launch another editor or scribe.
  const afterSave=f.turns.count;f.advance(86_400_000);await f.settle();await f.settle();assert.equal(f.turns.count,afterSave);assert.deepEqual(f.started,first);
  await owner.call('message',{memoir:'memoir',text:followup});await owner.call('send',{memoir:'memoir'});
  await f.settle();assert.deepEqual(f.errors,[]);assert.equal(observed.length,2);
  assert.notEqual(observed[0].task,observed[1].task);assert.equal(observed[1].message,followup);assert.ok(observed[1].memory.includes(selected+original));
  assert.match(observed[1].decision,new RegExp(`^${changedNeed?'Reopen':'Retain'} Equipment:`));
  assert.match(observed[1].decision,/volunteers find the comparison table useful there/);
  assert.match(observed[1].decision,/distinct reader need cannot be served by that route/);
  const tasks=f.started.map(id=>e.store.get(id)!);assert.deepEqual(tasks.map(t=>t.data.role),['editor','report','editor','report']);assert.ok(tasks.every(t=>t.state==='finished'));
  const sessions=tasks.map(t=>e.store.list('session',{parent:t.id}));assert.ok(sessions.every(s=>s.length===1));assert.equal(new Set(sessions.flat().map(s=>s.id)).size,4);
  const events=(task:string,type:string)=>e.store.db.prepare('SELECT data,refs FROM events WHERE subject=? AND type=? ORDER BY seq').all(task,type)
   .map(r=>resolveJson(e.store.db,r as {data:string;refs:string|null}));
  const editorCalls=['read','editor_inbox','editor_message_read','editor_consider','source','contribute','send','wait','read','task_finish'];
  const scribeCalls=['batch_read','source_read','read','edit_prepare','draft_write','publication_review','publication_commit','item_confirm','curation_issue','task_finish'];
  for(const [i,t] of tasks.entries()){
   const calls=events(t.id,'tool_result');assert.ok(calls.every(c=>!c.isError));
   assert.deepEqual(calls.map(c=>c.name),t.data.role==='editor'?editorCalls:scribeCalls);
   if(t.data.role==='editor')assert.equal(events(t.id,'editor_considered')[0].text,observed[i/2].decision);
   else{
    const originalRead=JSON.parse(calls.find(c=>c.name==='source_read')!.result.content[0].text);
    assert.equal(originalRead.content,i===1?original:followup);
    const b=e.store.get(t.data.batch)!;assert.equal(b.memoir,m.editor);assert.equal(b.data.confirmations[1].result,'saved');assert.ok(b.data.received);
    assert.equal(e.store.list('publication',{parent:t.id}).length,1);
   }
  }
  assert.ok(e.store.get(root)!.data.body.includes(savedBody));assert.notEqual(e.store.get(root)!.data.revision,savedRevision);
  assert.ok(observed[1].reply);assert.ok(e.store.get(root)!.data.body.includes('My editorial assessment: '+observed[1].decision));
  assert.equal(e.store.get(m.index)!.data.body,publicBefore);assert.equal(e.store.list('publication',{memoir:m.memoir}).length,0);
  const member=f.outside(f.contributor.token);await member.startup();assert.doesNotMatch(JSON.stringify(e.exportForAccount(f.contributor.token,m.memoir)),/Copper Lantern|distinct reader need/);
  assert.equal((await member.raw('read',{memoir:'memoir-editor-memory',page:'index'})).isError,true);
  const outsider=e.contexts.open(f.contributor.token,key());prepare(e,outsider.token,outsider.entry);prepare(e,outsider.token,m.index);
  assert.throws(()=>e.sourceRead(outsider.token,source.id),{code:'unavailable'});
  assert.throws(()=>e.sourceRead(outsider.token,'src-unknown'),{code:'unavailable'});
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);await f.settle();assert.equal(f.started.length,4);
  const usage=e.store.list('usage');assert.equal(f.turns.count,40);assert.equal(usage.length,f.turns.count);assert.ok(usage.every(u=>u.state==='known'&&u.data.amount===1));
  assert.equal(tasks.reduce((sum,t)=>sum+t.data.spent,0),f.turns.count);
  assert.deepEqual(usage.map(u=>u.data.task).sort(),tasks.flatMap(t=>Array(t.data.spent).fill(t.id)).sort());
 }finally{await f.close();}
});
