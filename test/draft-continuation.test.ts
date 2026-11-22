import {setupUnit as setup} from './native-helpers.ts';
import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {openUnitEngine} from '../src/unit-engine.ts';
import {join} from 'node:path';
import {worker,prepare,markdown,seedRequires,runWorker,sendMemory,source as sourceFixture,fixtureScribe} from './helpers.ts';
const key=()=>crypto.randomUUID();
const model:Model<Api>={id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:4096};
const call=(name:string,args:any)=>()=>({name,arguments:args});
const last=(c:any)=>{const text=c.messages.findLast((m:any)=>m.role==='toolResult').content[0].text;try{return JSON.parse(text);}catch{return {error:text};}};
function scripted(actions:((c:any)=>{name:string;arguments:any})[],usage:number[]=[],expectedErrors?:Record<number,string>){let step=0;return (_model:any,context:any)=>{
 if(step&&expectedErrors)assert.equal(last(context).error,expectedErrors[step],JSON.stringify(last(context)));
 const action=actions[step]?.(context);assert.ok(action,`Unexpected model request ${step}`);step++;
 const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step}`,name:action.name,arguments:action.arguments}],api:'openai-responses',provider:'simulation',model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:usage[step-1]??20000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
 const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
};}
const opening=(subject:string)=>`${subject} preserves the fictional workshop knowledge needed to understand its records and continue earlier work. Readers arrive with different questions, so this introduction explains the shared purpose before the details below. Observations remain distinct from decisions, and a later correction should leave the earlier evidence understandable. Related details belong together, with useful routes from the broader subject to each specific explanation. The workshop can learn through successive contributions without requiring a reader to reconstruct every earlier exchange. The passages below supply the particular facts and connections that this page is meant to retain.`;
const options=(stream:any)=>({model,stream,maxCalls:50,thinkingLevel:'medium' as const,contextCeiling:100000,responseReserve:4096,charge:()=>1});

test('real runner refuses a valid 16k candidate page at 87k, hands off preserved work, then a fresh restarted context reconciles and answers',async()=>{
 const f=setup();let e=f.e;const {m,s,directory,root}=f;
 const hostPath=join(root,'host.sqlite');attachFixtureResources(e,hostPath);e.setResource('simulation',true);e.configureInternalExecution(m.memoir,'simulation');
 try{
  const supplied='The fictional calibration dial is blue.';
  const sent=sendMemory(e,s.token,'Preserve the fictional calibration record.',{source:{title:'Fictional contribution',content:supplied}}),original=sent.batch;
  const task=e.tasks.launchBatch(original,key()).task,assignment=e.store.get(task)!.data.assignment;
  const initial=e.page(m.index),body=(source:string)=>'Fictional preserved knowledge. '.repeat(500)+'\n\nThe fictional calibration dial is blue.[^dial]\n\n[^dial]: '+source;
  let sourceHandle='',issueHandle='';
  const result=await runWorker(e,task,options(scripted([
   c=>{const names=new Set<string>();for(const message of c.messages){for(const tool of message.toolsAdded??[])names.add(tool.name);for(const tool of message.toolsRemoved??[])names.delete(tool.name);}assert.ok(names.has('curation_issue'));assert.ok(!names.has('report')&&!names.has('contribute'));return {name:'read',arguments:{page:'sys_report'}};},
   call('read',{page:'index'}),call('batch_read',{}),
   c=>{const packet=last(c);assert.equal(packet.complete,true);const batch=JSON.parse(packet.text);assert.equal(batch.items[0].text,'Preserve the fictional calibration record.');sourceHandle=batch.sources.find((v:any)=>v.title==='Fictional contribution').source;return {name:'source_read',arguments:{source:sourceHandle}};},
   c=>{assert.equal(last(c).content,supplied);return {name:'edit_prepare',arguments:{page:'index'}};},
   ()=>({name:'draft_write',arguments:{page:'index',markdown:markdown('Index',body(sourceHandle))}}),
   call('curation_issue',{page:'index',observation:'An independent fictional concern remains to investigate.',outcome:'Broader investigation remains; the calibration record can be saved.',items:[1]}),
   c=>{issueHandle=last(c).issue;assert.ok(issueHandle);return {name:'publication_review',arguments:{summary:'Preserve',explanation:'A coherent valid fictional candidate; repeated prose supplies synthetic delivery load.',sources:[sourceHandle]}};},
   c=>{const overview=last(c);assert.equal(overview.candidate[0].inspectionRequired,true);
    return {name:'publication_review_part',arguments:{token:overview.token,page:'index',limit:16000}};},
   c=>{const refusal=last(c);assert.equal(refusal.error,'context_delivery_full');assert.ok(refusal.resultAllowance>15000&&refusal.resultAllowance<17000);assert.ok(refusal.resultAllowance<refusal.deliveryLimit);assert.ok(refusal.resultAllowance>refusal.availableResultAllowance);assert.match(refusal.message,/drafts stay with this task and your unsent items are sent/);return {name:'session_handoff',arguments:{text:'The candidate is unpublished. The issue is recorded. Read retained work and fresh evidence, reconcile concurrent changes, then publish and answer the original report.'}};}
  ],[10000,20000,30000,40000,50000,60745,72000,82000,86992,89000],{9:'context_delivery_full'})));
  assert.equal(result.state,'pending',JSON.stringify(e.store.list('incident')));assert.equal(e.store.list('review').length,1);assert.equal(e.store.list('inspection-credit').filter(r=>r.id.includes(':publication-page:')).length,0);assert.equal(e.store.list('publication').length,0);
  const pending=e.store.get(original)!;assert.equal(pending.state,'pending');assert.equal(pending.data.task,task);assert.deepEqual(pending.data.confirmations,{});assert.equal(pending.data.reply,undefined);
  const held=e.store.list('draft',{state:'active'});assert.equal(held.length,1);assert.equal(held[0].data.body,body(sent.sources[0]));assert.equal(e.page(m.index).revision,initial.revision);
  const issue=e.store.list('curation-issue')[0];assert.ok(issue);assert.equal(e.store.list('curation-issue').length,1);assert.equal(issue.data.batch,original);assert.equal(issue.data.task,task);assert.equal(issue.parent,m.index);assert.equal(issue.data.observation,'An independent fictional concern remains to investigate.');
  assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('task').length,1);
  const firstSession=e.store.get(result.run)!.data.session,owner=e.store.get(task)!.data.draftOwner;assert.equal(owner,firstSession);assert.equal(held[0].actor,owner);assert.equal(e.store.get(task)!.data.assignment,assignment);
  const concurrentBody=opening('Workshop orientation')+'\n\nA concurrent fact must survive.';
  const concurrent=worker(e,m.memoir);prepare(e,concurrent.token,m.index);e.prepareEdit(concurrent.token,m.index);
  e.draft(concurrent.token,m.index,markdown('Index',concurrentBody),key());e.publish(concurrent.token,e.review(concurrent.token,'Concurrent fact','Independent work.',[],key()).token,key());e.tasks.finish(concurrent.token,'success','Retained the concurrent fact.',key());
  const finalBody=(source:string)=>body(source)+'\n\nA concurrent fact must survive.';
  e.close();e=openUnitEngine(directory);attachFixtureResources(e,hostPath);
  let review='';
  const next=await runWorker(e,task,options(scripted([
   c=>{
    const startup=JSON.parse(c.messages.find((m:any)=>m.role==='user')!.content);
    assert.deepEqual(startup.unfinishedWriting,{operation:'draft_list',required:true,pageDrafts:1,companionDrafts:0,readingCredit:false});
    return {name:'read',arguments:{page:'sys_report'}};
   },
   call('draft_list',{}),
   c=>{assert.deepEqual(last(c).items.map((i:any)=>i.page),['index']);return {name:'publication_review',arguments:{summary:'Premature',explanation:'Must refuse missing fresh reading.',sources:[sourceHandle]}};},
   c=>{assert.equal(last(c).error,'read_before_write');return {name:'read',arguments:{page:'index'}};},
   call('publication_review',{summary:'Still stale',explanation:'A read does not reconcile retained text.',sources:[]}),
   c=>{assert.equal(last(c).error,'draft_base_changed');return {name:'draft_read',arguments:{page:'index'}};},
   c=>{assert.ok(last(c).markdown.includes(body(sourceHandle)));return {name:'edit_prepare',arguments:{page:'index'}};},
   ()=>({name:'draft_write',arguments:{page:'index',markdown:markdown('Index',finalBody(sourceHandle))}}),
   call('batch_read',{}),
   c=>{assert.equal(last(c).complete,true);const batch=JSON.parse(last(c).text);sourceHandle=batch.sources.find((v:any)=>v.title==='Fictional contribution').source;return {name:'source_read',arguments:{source:sourceHandle}};},
   c=>{assert.equal(last(c).content,supplied);return {name:'publication_review',arguments:{summary:'Preserved both',explanation:'Compared both versions and explicitly reconciled them.',sources:[sourceHandle]}};},
   c=>{review=last(c).token;assert.ok(review);return {name:'publication_commit',arguments:{token:review}};},
   c=>{assert.equal(last(c).status,'published');return {name:'item_confirm',arguments:{item:1,result:'saved',pages:['index']}};},
   call('task_finish',{outcome:'success',completion:'Preserved the sourced contribution and the concurrent fact; retained the separate issue.'})
  ],[],{3:'read_before_write',5:'draft_base_changed'})));
  assert.equal(next.state,'finished',JSON.stringify(e.store.list('incident')));assert.notEqual(e.store.get(next.run)!.data.session,firstSession);
  const answered=e.store.get(original)!;assert.equal(answered.state,'replied');assert.equal(answered.data.task,task);assert.equal(answered.data.confirmations[1].result,'saved');assert.deepEqual(answered.data.confirmations[1].pages,[m.index]);assert.ok(answered.data.reply.text.includes(issueHandle));
  assert.equal(e.page(m.index).body,finalBody(sent.sources[0]));assert.equal(e.store.get(task)!.data.assignment,assignment);
  const publications=e.store.list('publication',{parent:task});assert.equal(publications.length,1);assert.deepEqual(publications[0].data.sources,[sent.sources[0]]);assert.equal(publications[0].data.candidate[0].body,finalBody(sent.sources[0]));
  assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('curation-issue').length,1);assert.deepEqual(e.store.get(issue.id),issue);
  assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(task)!.n,1);
  assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('handoff receipt survives reopening; reviews and draft credit do not cross contexts, discovery is bounded and task-private',()=>{
 const f=setup();let e=f.e;const {m,directory}=f;
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',opening('Retained ordinary candidate')+'\n\nRetained ordinary candidate.'),key());
  const oldReview=e.review(w.token,'First review','Not published.',[],key()).token;
  // Deliberately seed retained unsent state to test closure/replay. The current
  // ordinary runner exposes curation_issue, not report/contribute (checked above).
  e.unsent.add(w.token,m.memoir,{kind:'report',text:'A concern the handoff sends.'},key());
  assert.throws(()=>e.tasks.finish(w.token,'partial','Not finished.',key()),/writing_unfinished/);
  const receipt=e.tasks.handoff(w.token,'Read retained work before finishing.','handoff-once');assert.equal(receipt.sent!.batches.length,1);e.close();e=openUnitEngine(directory);
  assert.deepEqual(e.tasks.handoff(w.token,'Read retained work before finishing.','handoff-once'),receipt);assert.equal(e.store.list('batch',{parent:w.session}).length,1);
  const n=e.tasks.start(w.task,'fresh-context',key());prepare(e,n.token,n.entry);
  assert.deepEqual(n.unfinishedWriting,{operation:'draft_list',required:true,pageDrafts:1,companionDrafts:0,readingCredit:false});
  assert.throws(()=>e.publish(n.token,oldReview,key()),/unavailable/);
  prepare(e,n.token,m.index);assert.throws(()=>e.draft(n.token,m.index,markdown('Index',opening('Workshop orientation')+'\n\nBlind overwrite.'),key()),/draft_unread/);
  const page=e.tasks.draftList(n.token,'',1);assert.deepEqual(page.items.map(item=>item.id),[m.index]);assert.equal(page.next,null);
  const stranger=worker(e,m.memoir);assert.deepEqual(e.tasks.draftList(stranger.token).items,[]);
  // Policy inspection grants no draft-body credit; the review supplies it whole.
  e.prepareEdit(n.token,m.index);
  const fresh=e.review(n.token,'Fresh','Both current versions read.',[],key());assert.match(JSON.stringify(fresh.candidate),/Retained ordinary candidate/);
  e.publish(n.token,fresh.token,key());e.tasks.finish(n.token,'success','Published; the concern was sent at handoff.',key());
 }finally{e.close();}
});

test('session-owned draft adoption is explicit and missing base requires re-authoring; handoff does not require stale task preparation',()=>{
 const {e,m,a}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',opening('Retained session candidate')+'\n\nLegacy retained candidate.'),key());
  // Simulate an incomplete retained record, not a second legacy runtime.
  const removed=e.store.db.prepare('DELETE FROM records WHERE kind=? AND actor=?').run('draft-base',w.session);assert.equal(removed.changes,1);
  const t=e.store.get(w.task)!;t.data.required=[m.index];e.store.put(t);
  const concurrent=worker(e,m.memoir);prepare(e,concurrent.token,m.index);e.prepareEdit(concurrent.token,m.index);e.draft(concurrent.token,m.index,markdown('Index',opening('Current workshop context')+'\n\nNew current base.'),key());e.publish(concurrent.token,e.review(concurrent.token,'Concurrent','Changed after first read.',[],key()).token,key());
  e.tasks.handoff(w.token,'Retain legacy work and compare the changed base.',key());assert.equal(e.store.get(w.task)!.data.draftOwner,w.session);
  const n=e.tasks.start(w.task,'fresh',key());prepare(e,n.token,n.entry);prepare(e,n.token,m.index);e.draftRead(n.token,m.index);
  const held=structuredClone(e.store.get(`${w.session}:${m.index}`)!);
  assert.throws(()=>e.review(n.token,'Old base','Must re-author the candidate with its missing base.',[],key()),{code:'draft_base_changed'});assert.deepEqual(e.store.get(held.id),held);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  e.prepareEdit(n.token,m.index);e.draft(n.token,m.index,markdown('Index',opening('Reconciled workshop context')+'\n\nNew current base. Legacy retained candidate.'),key());const reviewed=e.review(n.token,'Reconciled','Explicitly compared and rewrote.',[],key());
  e.publish(n.token,reviewed.token,key());e.tasks.finish(n.token,'success','Reconciled both retained and current context.',key());
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  const fresh=e.contexts.open(a.token,key());prepare(e,fresh.token,fresh.entry);
  assert.equal(e.read(fresh.token,'index').markdown,'# Index\n\n'+opening('Reconciled workshop context')+'\n\nNew current base. Legacy retained candidate.\n');
 }finally{e.close();}
});


test('opted-in final feedback uses its one remaining handoff response at 92k without bypassing feedback or delivery admission',async()=>{
 const f=setup(),{e,m}=f;try{
  const host=attachFixtureResources(e,join(f.root,'host.sqlite'));e.attachFeedbackState(host);e.setResource('simulation',true);e.configureInternalExecution(m.memoir,'simulation');
  const task=fixtureScribe(e,m.memoir,{assignment:'Retain unfinished work and final feedback.',required:['sys_testing']},key()).task;
  const outcome=await runWorker(e,task,{...options(scripted([
   call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('read',{page:'sys_testing'}),call('read',{page:'index'}),call('edit_prepare',{page:'index'}),
   call('draft_write',{page:'index',markdown:markdown('Index',opening('Unfinished workshop record'))}),
   call('session_handoff',{text:'Must be refused before final reflection.'}),
   c=>{assert.equal(last(c).error,'test_final_reflection_missing');return {name:'feedback',arguments:{text:'The draft remains unpublished; this reflection covers the actual continuation boundary.'}};},
   c=>{assert.equal(last(c).item,1);return {name:'session_handoff',arguments:{text:'Read and finish the preserved candidate in fresh context.'}};}
  ],[10000,20000,30000,40000,50000,60000,80000,90000,92000],{7:'test_final_reflection_missing'})),testMode:true});
  assert.equal(outcome.state,'pending',JSON.stringify(e.store.list('incident')));const drafts=e.store.list('draft',{state:'active'});assert.equal(drafts.length,1);assert.equal(drafts[0].data.body,opening('Unfinished workshop record'));assert.equal(drafts[0].actor,e.store.get(task)!.data.draftOwner);assert.equal(host.list('developer-feedback').length,1);assert.equal(e.store.list('developer-feedback').length,0);assert.equal(e.store.list('publication').length,0);
  const admissions=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission'").all(task).map(r=>JSON.parse(String(r.data)));assert.ok(admissions.every(a=>a.admitted));
 }finally{e.close();}
});

test('continued multi-page candidate needs fresh proposed preparation and source delivery',()=>{
 const {e,m,s}=setup();try{
  const source=sourceFixture(e,s.token,'Fictional testimony','Keep this sourced fictional fact.');
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.sourceRead(w.token,source);
  const child=e.draft(w.token,null,markdown('Fictional guide',opening('Fictional guide')+`\n\nKeep this sourced fictional fact.[^fact]\n\n[^fact]: ${source}`),key()).page;
  e.draft(w.token,m.index,markdown('Index',opening('Workshop orientation')+`\n\n[[${child}]] explains the fictional fact.`),key());e.tasks.handoff(w.token,'Read the retained parent and child with their source.',key());
  const next=e.tasks.start(w.task,'fresh',key());prepare(e,next.token,next.entry);prepare(e,next.token,m.index);
  const withheld=e.draftRead(next.token,child);assert.equal(withheld.status,'withheld');assert.ok(JSON.stringify(withheld.missing).includes(m.index));e.draftRead(next.token,m.index);assert.equal(e.draftRead(next.token,child).status,'delivered');
  for(const target of [m.index,child])e.prepareEdit(next.token,target);
  assert.throws(()=>e.review(next.token,'Continue','Use the source in this context.',[source],key()),/source_unread/);
  e.sourceRead(next.token,source);const review=e.review(next.token,'Continue','Compared both drafts and supporting testimony.',[source],key());e.publish(next.token,review.token,key());assert.equal(e.store.get(child)!.data.parent,m.index);assert.equal(e.page(child).body,opening('Fictional guide')+`\n\nKeep this sourced fictional fact.[^fact]\n\n[^fact]: ${source}`);assert.equal(e.read(next.token,child).status,'delivered');assert.equal(e.sourceReadReference(next.token,child,'fact').source.content,'Keep this sourced fictional fact.');assert.ok(e.page(m.index).links.some(link=>link.target===child&&!link.door));
 }finally{e.close();}
});

test('continued native drafts retain unavailable separate-unit recommendations without source access and can hand off',()=>{
 const {e,m}=setup(),foreign=setup();try{
  // A retained disconnected binding supplies no access to the other unit.
  const foreignIndex=foreign.m.index;
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const rule=e.draft(seed.token,null,markdown('Rule',opening('Optional workshop context')+'\n\nA rule recommends separate-unit context.'),key()).page;
  e.draft(seed.token,m.index,markdown('Index',opening('Workshop orientation')+`\n\n[[${rule}]] states the rule.`),key());e.prepareEdit(seed.token,rule);e.publish(seed.token,e.review(seed.token,'Rule','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());seedRequires(e,rule,[foreignIndex]);
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,rule);e.prepareEdit(w.token,rule);
  e.draft(w.token,rule,markdown('Rule',opening('Optional workshop context')+'\n\nA proposed rule retains disconnected recommended context.',[foreignIndex]),key());
  assert.throws(()=>e.read(w.token,foreignIndex),/unavailable|Reference unavailable/);
  e.tasks.handoff(w.token,'Keep the unavailable recommendation without assuming access.',key());
  const n=e.tasks.start(w.task,'fresh-without-source-access',key());prepare(e,n.token,n.entry);prepare(e,n.token,m.index);
  assert.throws(()=>e.read(n.token,foreignIndex),/unavailable|Reference unavailable/);
  assert.equal(e.draftRead(n.token,rule).status,'delivered');prepare(e,n.token,rule);
  e.prepareEdit(n.token,rule);
  assert.ok(e.review(n.token,'Independent edit','Retained recommendation supplies no source access.',[],key()).token);
  assert.equal(e.tasks.handoff(n.token,'The independent candidate is reviewed; the retained recommendation remains unavailable.',key()).status,'pending');assert.equal(e.store.list('publication').length,1);assert.equal(e.store.list('draft',{state:'active'}).length,1);
 }finally{e.close();foreign.e.close();}
});

for(const launch of ['accepted report','standalone report'] as const)test(`${launch} startup counts only current task retained work, including empty discovery`,()=>{
 const {e,m,s}=setup();try{
  const start=()=>{const batch=launch==='accepted report'?sendMemory(e,s.token,'Preserve the fictional workshop observation.').batch:undefined;
   const w=worker(e,m.memoir,batch);assert.equal(e.store.get(w.task)!.data.role,'report');assert.equal(e.store.get(w.task)!.data.batch,batch);return w;};
  const first=start();
  assert.deepEqual(first.unfinishedWriting,{operation:'draft_list',required:false,pageDrafts:0,companionDrafts:0,readingCredit:false});
  prepare(e,first.token,m.index);e.prepareEdit(first.token,m.index);e.draft(first.token,m.index,markdown('Index',opening('Retained workshop proposal')+'\n\nRetained fictional work.'),key());
  e.tasks.handoff(first.token,'Inspect current retained work.',key());
  // Same actor, distinct task: its drafts do not belong in counts.
  const other=start();assert.notEqual(other.task,first.task);assert.equal(e.store.get(other.task)!.actor,e.store.get(first.task)!.actor);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
  assert.equal(other.unfinishedWriting!.pageDrafts,0);
  e.draft(other.token,m.index,markdown('Index',opening('Independent workshop proposal')+'\n\nOther task work.'),key());
  const next=e.tasks.start(first.task,'continued-counts',key());prepare(e,next.token,next.entry);for(const page of next.required)prepare(e,next.token,page);
  assert.deepEqual(next.unfinishedWriting,{operation:'draft_list',required:true,pageDrafts:1,companionDrafts:0,readingCredit:false});
  assert.deepEqual(e.tasks.draftList(next.token).items.map(item=>item.id),[m.index]);
  prepare(e,next.token,m.index);assert.ok(e.draftRead(next.token,m.index).markdown!.includes('Retained fictional work.'));
  const unrelated=structuredClone(e.store.get(`${other.session}:${m.index}`)!);assert.ok(unrelated.data.body.includes('Other task work.'));e.revertDraft(next.token,m.index,key());assert.deepEqual(e.store.get(unrelated.id),unrelated);
  e.tasks.handoff(next.token,'Reverted the retained proposal; complete the task.',key());
  const empty=e.tasks.start(first.task,'empty-again',key());prepare(e,empty.token,empty.entry);for(const page of empty.required)prepare(e,empty.token,page);
  assert.deepEqual(empty.unfinishedWriting,first.unfinishedWriting);
  assert.deepEqual(e.tasks.draftList(empty.token).items,[]);
 }finally{e.close();}
});

test('native whole and bounded reviews credit retained drafts only after complete delivery in that context (#460)',()=>{
 const f=setup();let e=f.e;const {m,directory}=f;
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const rule=e.draft(w.token,null,markdown('Rule',opening('Rule')+'\n\nA published rule.'),key()).page;
  e.draft(w.token,m.index,markdown('Index',opening('Workshop orientation')+`\n\nRoot.\n\n[[${rule}]] states the rule.`),key());e.prepareEdit(w.token,rule);e.publish(w.token,e.review(w.token,'Rule','Fixture.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
  const a=worker(e,m.memoir);prepare(e,a.token,m.index);e.prepareEdit(a.token,m.index);
  // In the writing context, its own drafts already count: no draft_read is needed,
  // including for a new page whose new parent is also a draft.
  const beta=e.draft(a.token,null,markdown('Beta',opening('Beta')+'\n\nBeta child.'),key()).page;
  const alpha=e.draft(a.token,null,markdown('Alpha',opening('Alpha')+`\n\nAlpha fact.\n\n[[${beta}]] details.`),key()).page;
  e.draft(a.token,m.index,markdown('Index',opening('Workshop orientation')+`\n\nRoot.\n\n[[${rule}]] states the rule.\n\n[[${alpha}]] holds alpha.`),key());
  for(const target of [m.index,alpha,beta])e.prepareEdit(a.token,target);
  e.review(a.token,'New','Connected pages.',[],key());
  assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE type='draft_delivered'").get()!.n,0);
  e.tasks.handoff(a.token,'Review and publish the retained alpha and beta pages.',key());e.close();e=openUnitEngine(directory);
  const n=e.tasks.start(a.task,'fresh-context',key());prepare(e,n.token,n.entry);prepare(e,n.token,m.index);
  // The predecessor's draft credit and reading do not carry over.
  assert.throws(()=>e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+'\n\nBlind overwrite.'),key()),/draft_unread/);
  // Companion inspection reads policy paths, never the retained draft bodies.
  for(const target of [m.index,alpha,beta])e.prepareEdit(n.token,target);
  assert.throws(()=>e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+'\n\nStill blind after policy inspection.'),key()),{code:'draft_unread'});
  assert.throws(()=>e.draftEdit(n.token,alpha,undefined,[{old:'Alpha fact.',new:'Blind edit.'}],key()),{code:'draft_unread'});
  // A bounded review credits drafts only once every part has been delivered.
  const readParts=(token:string,review:any,from=0)=>{let offset:number|null=from;while(offset!==null){const part=e.publicationReviewPart(token,review.token,offset,8000,review.version);offset=part.nextOffset;}};
  const bounded=e.publicationPrepare(n.token,'Fresh','Bounded.',[],key()) as any;
  assert.throws(()=>e.publish(n.token,bounded.token,key()),{code:'publication_unread'});
  assert.throws(()=>e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+'\n\nStill blind.'),key()),{code:'draft_unread'});
  const first=e.publicationReviewPart(n.token,bounded.token,0,100,bounded.version);assert.equal(first.complete,false);
  assert.throws(()=>e.publish(n.token,bounded.token,key()),{code:'publication_unread'});
  assert.throws(()=>e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+'\n\nStill blind.'),key()),{code:'draft_unread'});
  readParts(n.token,bounded,first.nextOffset!);
  e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+`\n\nAlpha fact, reviewed.\n\n[[${beta}]] details.`),key());
  // Completing an older review never replaces the credit of a draft rewritten since.
  const older=e.publicationPrepare(n.token,'Older','Bounded.',[],key()) as any;
  e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+`\n\nAlpha fact, revised again.\n\n[[${beta}]] details.`),key());
  readParts(n.token,older);
  e.draft(n.token,alpha,markdown('Alpha',opening('Alpha')+`\n\nAlpha fact, final.\n\n[[${beta}]] details.`),key());
  e.tasks.handoff(n.token,'Publish the reviewed alpha and beta pages.',key());
  // A whole review in a fresh context is its reading of every draft.
  const z=e.tasks.start(a.task,'third-context',key());prepare(e,z.token,z.entry);prepare(e,z.token,m.index);prepare(e,z.token,rule);
  assert.throws(()=>e.draft(z.token,beta,markdown('Beta',opening('Beta')+'\n\nBlind.'),key()),/draft_unread/);
  for(const target of [m.index,alpha,beta])e.prepareEdit(z.token,target);
  const whole=e.review(z.token,'Whole','Fresh full review.',[],key());
  assert.deepEqual(new Set(whole.candidate.filter((p:any)=>p.markdown).map((p:any)=>p.id)),new Set([alpha,beta,m.index]));
  e.draft(z.token,beta,markdown('Beta',opening('Beta')+'\n\nBeta child, reviewed.'),key());
  const review=e.review(z.token,'Fresh','Reviewed and revised.',[],key());
  // Only the revised draft is repeated; the others were delivered whole by the earlier review here.
  assert.deepEqual(review.candidate.filter((p:any)=>p.markdown).map((p:any)=>p.id),[beta]);
  assert.deepEqual(new Set(review.candidate.filter((p:any)=>p.unchangedSince).map((p:any)=>p.id)),new Set([alpha,m.index]));
  assert.equal(e.publish(z.token,review.token,key()).status,'published');
  assert.equal(e.page(alpha).body,opening('Alpha')+'\n\nAlpha fact, final.\n\n[[beta]] details.');assert.equal(e.page(beta).body,opening('Beta')+'\n\nBeta child, reviewed.');assert.equal(e.page(alpha).parent,m.index);assert.equal(e.page(beta).parent,alpha);assert.equal(e.store.list('publication',{parent:a.task}).length,1);
  assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE type='draft_delivered'").get()!.n,0);
 }finally{e.close();}
});
