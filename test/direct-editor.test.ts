import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {workerTools} from '../src/runner.ts';
import {editorTools} from '../src/editor-tools.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {snapshotPages} from '../src/review-snapshots.ts';
import {row} from '../src/store.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Inspected supplied fictional evidence.',preservation:'Preserved known meaning and public policy.',connections:'Checked the revised reader path.'};
const lead='The workshop retains its equipment checks so volunteers can prepare shared sessions from a common record. Measurements belong with their dates because a later observation may reflect changed conditions rather than an error in the earlier test. The practical guidance separates what was observed from what the handbook permits, and keeps the reasons for those decisions available to a new volunteer. This introduction explains the role of the record while the sections below preserve the distinct operating details and their sources for later comparison.';
const md=(text=lead)=>`---\nrequires: []\n---\n# Index\n\n${text}`;
const sessions=new Map<string,any>();
function start(e:any,id:string){const s=e.tasks.start(id,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);sessions.set(id,s);return {...s,task:id};}
function approve(e:any,r:any){
 for(const task of r.reviewers??[]){
  if(e.store.get(task).state==='approved')continue;
  const v=e.store.get(task).state==='pending'?start(e,task):sessions.get(task),packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',page:string)=>{const p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const d of p.missing)read(version,d.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked preservation and applicable rules.',key());
 }
}
function issue(f:ReturnType<typeof setupUnit>,text:string){const {e,m,s}=f;prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text},key());const b=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=start(e,e.tasks.launchBatch(b,key()).task);prepare(e,w.token,m.index);e.batches.read(w.token);const i=e.batches.issue(w.token,{page:m.index,observation:text,outcome:'Editorial judgment remains.'},key()).issue;e.batches.confirm(w.token,{item:e.store.get(b)!.data.items[0].item,result:'unchanged',reason:'Recorded useful feedback.'},key());e.tasks.finish(w.token,'success','Recorded observation.',key());return i;}
function message(f:ReturnType<typeof setupUnit>){prepare(f.e,f.s.token,f.m.index);f.e.unsent.add(f.s.token,f.m.memoir,{kind:'message',text:'Investigate the workshop route.'},key());f.e.unsent.send(f.s.token,f.m.memoir,key());}

test('three issues activate direct work; claims, distinct concurrent triggers, handoff and idle absence persist',()=>{
 const f=setupUnit(),{e,m}=f;try{
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);issue(f,'The route is hard to find.');issue(f,'The table helped after a detour.');
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);const third=issue(f,'The shelf label hides equipment checks.');
  const launched=e.editor.launch(m.memoir,{},key());assert.ok(launched.task);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  const w=start(e,launched.task!);assert.equal(e.editor.attention(w.token).work?.issues?.length,3);
  assert.throws(()=>e.editor.consider(w.token,'Watched.',key()),{code:'editor_issue_unread'});
  e.tasks.scratchpad(w.token,'Continue the route investigation.',key());e.tasks.handoff(w.token,'Read the outstanding reports before judgment.',key());
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  message(f);const second=e.editor.launch(m.memoir,{},key());assert.ok(second.task);assert.notEqual(second.task,launched.task);
  const next=start(e,launched.task!);for(const i of e.editor.attention(next.token).work!.issues!)e.batches.issueRead(next.token,i,0,16000);
  e.editor.consider(next.token,'Watch for further evidence; the table remains useful.',key());
  assert.equal(e.store.get(third)?.state,'considered');e.tasks.finish(next.token,'success','Considered the retained evidence; no change needed.',key());
  const other=start(e,second.task!);for(const i of e.editor.inbox(other.token).messages)e.editor.read(other.token,i.id);e.editor.consider(other.token,'Considered owner direction.',key());e.tasks.finish(other.token,'success','Considered owner direction.',key());
  assert.equal(e.editor.eligibility(m.memoir).eligible,false);assert.equal(e.work.pending([m.memoir],[m.memoir]).wake,null);
 }finally{e.close();}
});
test('one report update invalidates several issue reads together and a new judgment needs fresh evidence',async()=>{
 const f=setupUnit(),{e,m,s}=f;try{
  prepare(e,s.token,m.index);
  for(const text of ['Setup was easy to find.','The table helped.','The date was clear.','The heading worked.'])e.unsent.add(s.token,m.memoir,{kind:'report',text},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=start(e,e.tasks.launchBatch(batch,key()).task);
  prepare(e,w.token,m.index);
  const items=JSON.parse(e.batches.read(w.token).text).items;
  for(const {item,text} of items.slice(0,3))e.batches.issue(w.token,{page:m.index,observation:text,outcome:'Useful.',items:[item]},key());
  const editor=start(e,e.editor.launch(m.memoir,{},key()).task!),tools=workerTools(e,editor.token,'editor');
  const invoke=async(name:string,args:any,op=key())=>{
   const tool=tools.find(t=>t.name===name)!;
   return JSON.parse((await tool.execute(op,tool.prepareArguments?await tool.prepareArguments(args):args)).content.filter(c=>c.type==='text').map(c=>c.text).join(''));
  };
  const ids:string[]=(await invoke('editor_attention',{})).work.issues,[a,b,c]=ids;
  const read=(args:any)=>invoke('curation_issue_read',args);
  const consider=(op=key())=>invoke('editor_consider',{text:'Keep the useful table and routes.'},op);
  const refused=async()=>{
   try{await consider();}catch(error){assert.equal((error as any).code,'editor_issue_unread');return JSON.parse((error as Error).message);}
   assert.fail('Expected a refusal before recording the judgment.');
  };
  const judgments=()=>e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='editor_considered'").get(editor.task)!.n;
  const before=await read({issue:a});assert.equal(before.complete,true);
  await read({issue:b,limit:10});
  e.batches.confirm(w.token,{item:items[3].item,result:'unchanged',reason:'No further action.'},key());
  const stale=await refused();
  assert.equal(stale.issue,a);assert.equal(stale.operation,'curation_issue_read');
  assert.deepEqual(stale.reads,ids.map(issue=>({reason:issue===c?'unread':'changed',arguments:{issue}})));
  assert.equal(stale.alreadyConsidered,false);assert.equal(judgments(),0);
  for(const r of stale.reads.slice(0,2)){
   const current=await read(r.arguments);assert.equal(current.complete,true);
   assert.equal(JSON.parse(current.text).publishedResult.items[3].result,'unchanged');
  }
  const {version}=await read({issue:c,limit:10});
  const tail=await read({issue:c,offset:20,version});assert.equal(tail.nextOffset,null);assert.equal(tail.complete,false);
  const gap=await refused();
  assert.deepEqual(gap.reads,[{reason:'incomplete',arguments:{issue:c,offset:10,version}}]);
  assert.equal(judgments(),0);assert.ok(ids.every(id=>e.store.get(id)?.state==='pending'));
  assert.equal((await read(gap.reads[0].arguments)).complete,true);
  const op=key();assert.equal((await consider(op)).considered,true);await consider(op);assert.equal(judgments(),1);
  const repeat=await refused();assert.equal(repeat.alreadyConsidered,true);assert.match(repeat.message,/already recorded/);
  assert.deepEqual(repeat.reads,ids.map(issue=>({reason:'changed',arguments:{issue}})));
  for(const r of repeat.reads)assert.equal((await read(r.arguments)).complete,true);
  await consider();assert.equal(judgments(),2);
 }finally{e.close();}
});
test('a long issue group bounds the refusal and keeps the unchecked tail mandatory',()=>{
 const f=setupUnit(),{e,m}=f;try{
  for(let i=0;i<9;i++)issue(f,`Reader observation ${i}.`);
  const w=start(e,e.editor.launch(m.memoir,{},key()).task!),ids=e.editor.attention(w.token).work!.issues!;
  const consider=()=>e.editor.consider(w.token,'Keep the route.',key());
  const owed=(count:number)=>assert.throws(consider,(error:any)=>{
   assert.equal(error.code,'editor_issue_unread');const r=JSON.parse(error.message);
   assert.equal(r.unchecked,count);assert.deepEqual(r.reads.map((x:any)=>x.arguments.issue),count?ids.slice(0,8):ids.slice(8));
   return true;
  });
  owed(1);for(const id of ids.slice(0,8))e.batches.issueRead(w.token,id);
  owed(0);assert.ok(ids.every(id=>e.store.get(id)?.state==='pending'));
  e.batches.issueRead(w.token,ids[8]);assert.equal(consider().considered,true);
 }finally{e.close();}
});
test('unconsidered issues are available again when a task ends; owner cannot delegate a direct editor writer',()=>{
 const f=setupUnit(),{e,m}=f;try{
  for(let i=0;i<3;i++)issue(f,`Reader observation ${i}.`);
  const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  assert.ok(!workerTools(e,w.token,'editor').some(t=>t.name==='editor_scribe_launch'));
  assert.ok(!editorTools(false).some(t=>t.name==='editor_scribe_launch'));
  assert.throws(()=>e.tasks.create(e.session(w.token).actor,m.memoir,{role:'report',assignment:'Delegate writing.',parent:w.task},'simulation'),{code:'child_authority'});
  e.tasks.finish(w.token,'partial','Investigation remains unconsidered.',key());assert.equal(e.editor.eligibility(m.memoir).eligible,true);
 }finally{e.close();}
});
test('direct editor publishes through independent review without exposing private shared memory',()=>{
 const f=setupUnit(),{e,m}=f;try{
  message(f);const w=start(e,e.editor.launch(m.memoir,{},key()).task!);for(const i of e.editor.inbox(w.token).messages)e.editor.read(w.token,i.id);e.editor.consider(w.token,'Make the record readable.',key());
  e.tasks.scratchpad(w.token,'Make the equipment record intelligible to a new volunteer; preserve observations.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,md(),key());e.draft(w.token,m.index,ruleDocument({thisPage:'',everythingBelow:'Preserve dated measurements and distinguish operating permission from observed performance. Reconsider if the workshop changes its equipment.'}),key(),'editorial-rules');
  const r=e.review(w.token,'Orient readers','Explain the purpose of the retained checks.',[],key());assert.ok(r.reviewers?.length);
  const kept=e.store.get(r.token)!;assert.ok(snapshotPages(e.store.db,kept.data.snapshots.old).every(p=>p.memoir!==m.editor));
  assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
  const v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',page:string)=>{const p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const d of p.missing!)read(version,d.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Verified the fictional reader path.',key());e.publish(w.token,r.token,key());e.tasks.inspectResult(w.token,r.reviewers![0]);
  e.tasks.finish(w.token,'success','Published a coherent reader introduction.',key());
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(e.store.list('freeze',{state:'active'}).length,0);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
 }finally{e.close();}
});
test('size attention does not clear an unmet reduction and never duplicates an active claim',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const w=start(e,fixtureScribe(e,m.memoir,{assignment:'Seed long fictional page.'}).task);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md(lead+'\n\n'+('Measured records remain dated. '.repeat(300))),key());e.publish(w.token,e.review(w.token,'Seed','Fixture size pressure.',[],key()).token,key());e.tasks.finish(w.token,'success','Seeded.',key());
  const editor=start(e,e.editor.launch(m.memoir,{},key()).task!);assert.equal(e.editor.attention(editor.token).work?.maximum,4000);e.editor.consider(editor.token,'Needs restructuring.',key());assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  assert.throws(()=>e.tasks.finish(editor.token,'success','Acknowledged.',key()),{code:'reorganization_target_size'});e.tasks.finish(editor.token,'partial','Required reduction remains.',key());assert.equal(e.editor.eligibility(m.memoir).eligible,true);
 }finally{e.close();}
});

test('a read owner message stays pending until explicit consideration',()=>{
 const f=setupUnit(),{e,m}=f;try{
  message(f);const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  assert.throws(()=>e.editor.consider(w.token,'Considered without reading.',key()),{code:'editor_message_unread'});
  for(const i of e.editor.inbox(w.token).messages)e.editor.read(w.token,i.id);
  e.tasks.finish(w.token,'partial','Read but did not reach a decision.',key());
  assert.equal(e.editor.eligibility(m.memoir).eligible,true);
 }finally{e.close();}
});

test('rule consideration cannot consume newer pressure, and does not suppress independent size work',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const id='rule-maintenance:'+m.index;
  e.store.put(row('maintenance',id,m.memoir,{page:m.index,reason:'rules',fingerprint:'first'},'',m.index,'pending'));
  const editor=start(e,e.editor.launch(m.memoir,{},key()).task!);e.editor.consider(editor.token,'Consolidation can wait.',key());
  const current=e.store.get(id)!;current.data.fingerprint='new-policy';e.store.put(current);
  const w=start(e,fixtureScribe(e,m.memoir,{assignment:'Add independent fictional growth.'}).task);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md(lead+'\n\n'+'Measured records remain dated. '.repeat(300)),key());e.publish(w.token,e.review(w.token,'Growth','Independent growth still requires size work.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved growth.',key());
  assert.ok(e.editor.candidates(m.memoir).some(w=>w.kind==='size'));
  prepare(e,editor.token,m.index);e.tasks.finish(editor.token,'success','Considered the earlier rules.',key());
  assert.equal(e.store.get(id)?.state,'pending');assert.ok(e.editor.candidates(m.memoir).some(w=>w.kind==='rules'));
 }finally{e.close();}
});


test('consideration uses current published reading beside a retained draft, never transferring context credit',()=>{
 const f=setupUnit(),{e,m}=f;try{
  for(let i=0;i<3;i++)issue(f,`Independent route observation ${i}.`);
  const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  e.tasks.scratchpad(w.token,'Preserve the original observations while clarifying the route.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md(),key());
  for(const i of e.editor.attention(w.token).work!.issues!)e.batches.issueRead(w.token,i,0,16000);
  e.editor.consider(w.token,'Read the original page; keep the improved draft.',key());
  assert.ok(e.editor.attention(w.token).work!.considered);
  e.tasks.handoff(w.token,'Continue the unpublished route repair.',key());
  const next=start(e,w.task);assert.throws(()=>e.editor.consider(next.token,'Fresh context.',key()),{code:'read_before_write'});
  e.baseRead(next.token,m.index);for(const i of e.editor.attention(next.token).work!.issues!)e.batches.issueRead(next.token,i,0,16000);
  e.editor.consider(next.token,'Re-read the published base and retained reports.',key());
  e.reorganizationAbandon(next.token,'Fixture ends without publication.',key());prepare(e,next.token,m.index);e.tasks.finish(next.token,'partial','Retained the consideration evidence.',key());
 }finally{e.close();}
});


test('an editor refreshes named shared memory after a scribe saves without exposing it to ordinary writers',()=>{
 const f=setupUnit(),{e,m}=f;try{
  message(f);const editor=start(e,e.editor.launch(m.memoir,{},key()).task!);for(const i of e.editor.inbox(editor.token).messages)e.editor.read(editor.token,i.id);e.editor.consider(editor.token,'Retain useful learning.',key());
  const w=start(e,fixtureScribe(e,m.editor,{assignment:'Save fictional editor learning.'}).task),index=e.memoir(m.editor).data.index;
  prepare(e,w.token,index);const child=e.draft(w.token,null,md().replace('# Index','# Equipment decisions'),key()).page;
  e.prepareEdit(w.token,index);e.draft(w.token,index,md(lead+'\n\n[['+child+']] preserves the equipment decision.'),key());e.prepareEdit(w.token,index);e.prepareEdit(w.token,child);e.publish(w.token,e.review(w.token,'Save learning','Preserve decision context.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved learning.',key());
  assert.throws(()=>e.editor.attention(editor.token),{code:'task_preparation'});
  // Status still answers: it names the changed required page as the first closing step. Closing keeps the gate.
  const first=e.editor.status(editor.token).closing![0] as any;assert.equal(first.operation,'read');assert.equal(first.count,1);
  assert.deepEqual(first.pages,[{id:index,title:'Index',changed:true}]);assert.deepEqual(first.nextRead,{operation:'read',arguments:{page:index}});
  assert.throws(()=>e.tasks.finish(editor.token,'success','Premature.',key()),{code:'task_preparation'});assert.throws(()=>e.tasks.handoff(editor.token,'Premature.',key()),{code:'task_preparation'});
  const name=e.memoirLabel(m.memoir,m.editor);
  assert.equal(e.read(editor.token,`${name}:index`).status,'delivered');
  assert.notEqual((e.editor.status(editor.token).closing![0] as any).operation,'read');
  // A fresh context that never read its required pages is still refused.
  e.tasks.scratchpad(editor.token,'Retain useful learning; no public writing planned.',key());e.tasks.handoff(editor.token,'Continue with refreshed memory.',key());const fresh=e.tasks.start(editor.task,key(),key());prepare(e,fresh.token,fresh.entry);
  assert.throws(()=>e.editor.status(fresh.token),{code:'task_preparation'});for(const p of fresh.required)prepare(e,fresh.token,p);Object.assign(editor,fresh);
  assert.equal(e.read(editor.token,e.memoirPage(editor.token,name,'equipment-decisions')).status,'delivered');
  assert.throws(()=>e.read(editor.token,'unknown-scope:index'),{code:'unavailable'});
  const ordinary=start(e,fixtureScribe(e,m.memoir,{assignment:'Ordinary writer.'}).task);
  assert.throws(()=>e.read(ordinary.token,`${name}:index`),{code:'unavailable'});
  e.tasks.finish(editor.token,'success','Shared memory refreshed by name; no public writing.',key());
 }finally{e.close();}
});

function privateUpdate(f:ReturnType<typeof setupUnit>,text:string,page=f.unit.editor.root){
 const {e,m}=f,w=start(e,fixtureScribe(e,m.editor,{assignment:'Retain a fictional editorial conclusion.'}).task);
 prepare(e,w.token,f.unit.editor.root);if(page!==f.unit.editor.root)prepare(e,w.token,page);e.prepareEdit(w.token,page);
 const p=e.store.get(page)!.data;e.draft(w.token,page,`---\nrequires: []\n---\n# ${p.title}\n\n${lead}\n\n${text}`,key());
 e.publish(w.token,e.review(w.token,'Remember conclusion','Keep the fictional reasoning private.',[],key()).token,key());e.tasks.finish(w.token,'success','Retained the conclusion.',key());
}
function ordinaryEdit(f:ReturnType<typeof setupUnit>){
 const {e,m}=f;message(f);const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
 e.tasks.scratchpad(w.token,'Clarify the ordinary record in light of shared editorial reasoning.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md(),key());return w;
}
function privatePath(f:ReturnType<typeof setupUnit>){
 const {e,m}=f,seed=start(e,fixtureScribe(e,m.editor,{assignment:'Seed private conclusion paths.'}).task);prepare(e,seed.token,f.unit.editor.root);e.prepareEdit(seed.token,f.unit.editor.root);
 const child=e.draft(seed.token,null,`---\nrequires: []\n---\n# Routing conclusions\n\n${lead}`,key()).page;
 e.draft(seed.token,f.unit.editor.root,md(lead+'\n\n[[routing-conclusions]] explains route choices.'),key());e.prepareEdit(seed.token,child);e.publish(seed.token,e.review(seed.token,'Seed','Seed fictional private reasoning.',[],key()).token,key());e.tasks.finish(seed.token,'success','Seeded.',key());return child;
}
test('private conclusions require reconciliation before review and after review without entering public evidence',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const child=privatePath(f);privateUpdate(f,'PRIVATE_CONCLUSION_A',child);const w=ordinaryEdit(f);prepare(e,w.token,child);
  privateUpdate(f,'PRIVATE_CONCLUSION_B',child);
  assert.throws(()=>e.review(w.token,'Clarify','Clarify the public introduction.',[],key()),{code:'editor_memory_changed'});
  prepare(e,w.token,child);const r=e.review(w.token,'Clarify','Clarify the public introduction.',[],key());assert.equal(r.reviewers?.length,1);approve(e,r);
  privateUpdate(f,'PRIVATE_CONCLUSION_C',child);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'editor_memory_changed'});
  prepare(e,w.token,child);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'editor_memory_changed'});
  const fresh=e.review(w.token,'Clarify','Reconciled the current context.',[],key());approve(e,fresh);const pub=e.publish(w.token,fresh.token,key());
  for(const record of [e.store.get(r.token),e.store.get(fresh.token),e.store.get(pub.publication)]){
   const text=JSON.stringify(record);assert.ok(!text.includes('PRIVATE_CONCLUSION'));assert.ok(!text.includes(f.unit.editor.root));assert.ok(!text.includes('editorialReads'));assert.ok(!text.includes('editorialReview'));
  }
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
 }finally{e.close();}
});
test('private dependency identities survive handoff, with changed conclusions requiring fresh delivery',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const child=privatePath(f);
  const w=ordinaryEdit(f);prepare(e,w.token,child);e.tasks.handoff(w.token,'Continue the public draft after checking retained private routing conclusions.',key());
  privateUpdate(f,'A new reader population changes the earlier routing trade-off.',child);
  const next=start(e,w.task);assert.throws(()=>e.review(next.token,'Clarify','Continue retained work.',[],key()),{code:'editor_memory_changed'});
  prepare(e,next.token,child);e.prepareEdit(next.token,m.index);assert.doesNotThrow(()=>e.review(next.token,'Clarify','Reconsidered the changed private conclusion.',[],key()));
 }finally{e.close();}
});
test('private companion-only changes invalidate a reviewed ordinary edit',()=>{
 const f=setupUnit(),{e}=f;try{
  const w=ordinaryEdit(f),r=e.review(w.token,'Clarify','Clarify the ordinary introduction.',[],key()),page=f.unit.editor.root;
  approve(e,r);
  // A scripted concurrent private policy publication changes no page body.
  e.store.put(row('companion',`companion:${page}`,f.m.editor,{page,revision:'private-policy-2',text:ruleDocument({thisPage:'',everythingBelow:'PRIVATE_POLICY: retain the reasons for the route.'})},'',page));
  assert.throws(()=>e.publish(w.token,r.token,key()),{code:'editor_memory_changed'});e.read(w.token,page);
  const next=e.review(w.token,'Clarify','Reconciled private policy.',[],key());approve(e,next);e.publish(w.token,next.token,key());assert.ok(!JSON.stringify(e.store.get(next.token)).includes('PRIVATE_POLICY'));
 }finally{e.close();}
});

for(const changedBefore of [false,true])test(`a first read of ${changedBefore?'changed':'unchanged'} private context after review does not refuse publication`,()=>{
 const f=setupUnit(),{e}=f;try{
  const child=privatePath(f),w=ordinaryEdit(f),r=e.review(w.token,'Clarify','Clarify the ordinary introduction.',[],key());approve(e,r);
  // The reviewed candidate never depended on this conclusion, whatever happened to it before its first read.
  if(changedBefore)privateUpdate(f,'A detail recorded before its first consultation.',child);
  prepare(e,w.token,child);e.readDocument(w.token,child,'editorial-rules');
  const task=e.store.get(w.task)!;assert.ok(task.data.editorialReads[child]);assert.equal(task.data.editorialReview.dependencies.pages[child],undefined);
  assert.equal(e.publish(w.token,r.token,key()).status,'published');assert.equal(e.store.list('review',{actor:w.task}).length,1);
 }finally{e.close();}
});
test('private context first consulted after review must still be current at publication',()=>{
 const f=setupUnit(),{e}=f;try{
  const child=privatePath(f),w=ordinaryEdit(f),r=e.review(w.token,'Clarify','Clarify the ordinary introduction.',[],key());approve(e,r);
  prepare(e,w.token,child);privateUpdate(f,'The newly consulted conclusion then changed.',child);
  const refusal:any=(()=>{try{e.publish(w.token,r.token,key());}catch(error){return error;}})();
  assert.equal(refusal?.code,'editor_memory_changed');assert.deepEqual(JSON.parse(refusal.message).changed.map((c:any)=>c.page),[child]);
  // Its current text read, the unchanged review publishes: only context consulted before review binds that review.
  prepare(e,w.token,child);assert.equal(e.publish(w.token,r.token,key()).status,'published');
 }finally{e.close();}
});
test('retired private conclusions reconcile through history and unrelated private changes leave review usable',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const child=privatePath(f),w=ordinaryEdit(f),r=e.review(w.token,'Clarify','Ordinary clarification.',[],key());
  approve(e,r);privateUpdate(f,'An unread detail changed.',child);e.publish(w.token,r.token,key());
  // A new publication deliberately consults that private conclusion.
  prepare(e,w.token,child);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md(lead+'\n\nA useful route remains visible.'),key());
  const pending=e.review(w.token,'Clarify again','Keep the path useful.',[],key());
  approve(e,pending);
  const p=start(e,fixtureEditor(e,m.editor,'Retire the redundant private route page, retaining its meaning in the parent.').task);prepare(e,p.token,f.unit.editor.root);prepare(e,p.token,child);
  e.tasks.scratchpad(p.token,'Keep the private conclusion at its parent and remove the redundant child.',key());e.reorganizationCheck(p.token,checks,key());e.reorganizationProtect(p.token,[f.unit.editor.root,child],false,key());
  e.prepareEdit(p.token,f.unit.editor.root);e.prepareEdit(p.token,child);e.draft(p.token,f.unit.editor.root,md(lead+'\n\nAn unread detail changed.'),key());e.prepareEdit(p.token,child);e.retirePage(p.token,child,key());e.prepareEdit(p.token,f.unit.editor.root);e.prepareEdit(p.token,child);
  const pr=e.review(p.token,'Consolidate','Retain the conclusion in the parent.',[],key()),v=start(e,pr.reviewers![0]),packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',page:string)=>{const out=e.reviewPage(v.token,version,page);if(out.status==='withheld'){for(const d of out.missing!)read(version,d.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
  e.reviewVerdict(v.token,pr.token,true,checks,key());e.tasks.finish(v.token,'success','Checked preservation.',key());e.publish(p.token,pr.token,key());
  prepare(e,w.token,f.unit.editor.root);assert.throws(()=>e.publish(w.token,pending.token,key()),{code:'editor_memory_changed'});
  const snapshot=e.store.get(`retirement:${child}`)!.data.snapshot;
  const history=(page:string)=>{const out=e.historyRead(w.token,page,snapshot);if(out.status==='withheld'){for(const dep of out.missing)history(dep.nextRead.arguments.page);return e.historyRead(w.token,page,snapshot);}return out;};
  assert.equal(history(child).status,'delivered');
  const fresh=e.review(w.token,'Clarify after retirement','Reconciled retained history and current private parent.',[],key());approve(e,fresh);assert.doesNotThrow(()=>e.publish(w.token,fresh.token,key()));
 }finally{e.close();}
});


test('editor inbox previews never satisfy complete message delivery',()=>{
 const f=setupUnit(),{e,m}=f;try{
  message(f);const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  const entry=e.editor.inbox(w.token).messages[0];assert.equal(entry.opened,false);
  assert.throws(()=>e.tasks.finish(w.token,'success','Only saw a preview.',key()),{code:'editor_messages_unread'});
  assert.throws(()=>e.editor.consider(w.token,'Considered the preview.',key()),{code:'editor_message_unread'});
  e.editor.read(w.token,entry.id);e.editor.consider(w.token,'Read the complete direction.',key());e.tasks.finish(w.token,'success','Considered the direction.',key());
 }finally{e.close();}
});

function publishPrivateRules(f:ReturnType<typeof setupUnit>,page:string,text:string){
 const {e}=f,w=start(e,fixtureEditor(e,f.m.editor,'Maintain a fictional private editorial rule.').task);
 prepare(e,w.token,page);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[page],false,key());e.prepareEdit(w.token,page);
 e.draft(w.token,page,ruleDocument({thisPage:'',everythingBelow:text}),key(),'editorial-rules');
 const r=e.review(w.token,'Maintain private rule','Keep editorial reasoning useful.',[],key());approve(e,r);e.publish(w.token,r.token,key());
}
test('rule issues in private editor memory stay in that audience',()=>{
 const f=setupUnit(),{e,m,s,unit}=f;try{
  const child=privatePath(f);publishPrivateRules(f,child,'Keep the exact wording of each fictional decision.');
  prepare(e,s.token,unit.editor.root);
  e.unsent.add(s.token,m.editor,{kind:'report',text:'Check the fictional decision path.'},key());
  const batch=e.unsent.send(s.token,m.editor,key()).batches[0].batch;
  const writer=start(e,e.tasks.launchBatch(batch,key()).task);
  prepare(e,writer.token,child);e.batches.read(writer.token);
  const prepared=e.companions.preparationDelivery(e.session(writer.token),e.prepareEdit(writer.token,child));
  const ruleRevision=prepared.old.find(entry=>entry.page===child)!.revision!;
  const observation={page:child,ruleRevision,observation:'The rule prevents useful rewriting.',outcome:'Retained the existing decision.'};
  const {issue}=e.batches.issue(writer.token,observation,key());
  const privateIssue=JSON.parse(e.batches.issueRead(writer.token,issue,0,16000).text);
  assert.equal(privateIssue.batch,batch);
  assert.equal(e.store.get(issue)!.memoir,m.editor);
  const reader=e.contexts.open(e.createAccount(m.memoir,'Member').token,key());
  prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
  assert.throws(()=>e.batches.issueRead(reader.token,issue),{code:'unavailable'});
  e.unsent.add(s.token,m.memoir,{kind:'report',text:'Check the ordinary workshop.'},key());
  const ordinaryBatch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  const ordinary=start(e,e.tasks.launchBatch(ordinaryBatch,key()).task);
  prepare(e,ordinary.token,m.index);
  assert.throws(()=>e.batches.issue(ordinary.token,{...observation,page:m.index},key()),{code:'unavailable'});
  assert.equal(e.store.list('curation-issue',{memoir:m.memoir}).length,0);
 }finally{e.close();}
});
test('rules-only private reads bind rules without refreshing unseen changed prose',()=>{
 const f=setupUnit(),{e}=f;try{
  const child=privatePath(f),w=ordinaryEdit(f);prepare(e,w.token,child);
  privateUpdate(f,'PRIVATE_CHANGED_PROSE must be reconsidered.',child);
  e.readDocument(w.token,child,'editorial-rules');
  assert.throws(()=>e.review(w.token,'Clarify','Public clarification.',[],key()),{code:'editor_memory_changed'});
  prepare(e,w.token,child);const r=e.review(w.token,'Clarify','Reconsidered the actual conclusion.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 }finally{e.close();}
});
test('explicit private rule inspection tracks a changed rule through fresh review without importing private prose',()=>{
 const f=setupUnit(),{e}=f;try{
  const child=privatePath(f);publishPrivateRules(f,child,'PRIVATE_RULE_A');const w=ordinaryEdit(f);
  e.readDocument(w.token,child,'editorial-rules');assert.equal(e.credited(e.session(w.token),e.page(child)),false);
  privateUpdate(f,'Unread private body changed independently.',child);
  const r=e.review(w.token,'Clarify','Public clarification.',[],key());approve(e,r);
  publishPrivateRules(f,child,'PRIVATE_RULE_B');
  assert.throws(()=>e.publish(w.token,r.token,key()),{code:'editor_memory_changed'});
  e.readDocument(w.token,child,'editorial-rules');assert.throws(()=>e.publish(w.token,r.token,key()),{code:'editor_memory_changed'});
  const next=e.review(w.token,'Clarify','Reconciled the current governing rule.',[],key());approve(e,next);const pub=e.publish(w.token,next.token,key());
  assert.doesNotMatch(JSON.stringify(e.publicationRead(f.s.token,pub.publication)),/PRIVATE_RULE|editorialRuleReads|Unread private body/);
 }finally{e.close();}
});

test('retired private rules return callable history recovery without selecting a new live name',async()=>{
 const f=setupUnit(),{e,m}=f;try{
  const child=privatePath(f),w=ordinaryEdit(f);e.readDocument(w.token,child,'editorial-rules');
  const p=start(e,fixtureEditor(e,m.editor,'Retire a redundant fictional private page.').task);prepare(e,p.token,child);
  e.reorganizationCheck(p.token,checks,key());e.reorganizationProtect(p.token,[f.unit.editor.root,child],false,key());
  e.prepareEdit(p.token,f.unit.editor.root);e.prepareEdit(p.token,child);e.draft(p.token,f.unit.editor.root,md(),key());e.prepareEdit(p.token,child);e.retirePage(p.token,child,key());
  for(const page of [f.unit.editor.root,child])e.prepareEdit(p.token,page);
  const r=e.review(p.token,'Consolidate','Keep the existing private context at its root.',[],key());approve(e,r);e.publish(p.token,r.token,key());
  prepare(e,w.token,f.unit.editor.root);
  const tools=workerTools(e,w.token,'editor'),invoke=async(operation:string,args:any)=>{
   const tool=tools.find(t=>t.name===operation)!;return JSON.parse((await tool.execute(key(),tool.prepareArguments?await tool.prepareArguments(args):args)).content.filter(c=>c.type==='text').map(c=>c.text).join(''));
  };
  let refusal:any;try{await invoke('publication_review',{summary:'Clarify',explanation:'Public clarification.',sources:[]});assert.fail('Expected changed private dependency.');}catch(error){assert.equal((error as any).code,'editor_memory_changed');refusal=JSON.parse((error as Error).message);}
  const next=refusal.changed.find((x:any)=>x.document==='editorial-rules').nextRead;assert.equal(next.operation,'history_read');
  let read=await invoke(next.operation,next.arguments);while(read.status==='withheld'){for(const missing of read.missing)await invoke(missing.nextRead.operation,missing.nextRead.arguments);read=await invoke(next.operation,next.arguments);}
  assert.equal(read.status,'delivered');assert.doesNotThrow(()=>e.review(w.token,'Clarify','Reconciled the retained private history.',[],key()));
 }finally{e.close();}
});
