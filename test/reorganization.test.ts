import {longIds} from '../src/handles.ts';
import {scriptedNames} from '../tools/scripted-names.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {setup as setupLegacy,worker,extendPage,prepare,markdown,seedRequires,sendReport,source as sourceFixture,fixtureScribe,dispatcher} from './helpers.ts';
import {proseLength,contentRevision,type Page} from '../src/pages.ts';
import {workerTools} from '../src/runner.ts';
import {digest,fail,row,id} from '../src/store.ts';
import {snapshotPages} from '../src/review-snapshots.ts';
// Historical shared-storage fixtures use the current advisory policy; native
// companion preparation remains explicit in the native publication suites.
type Fixture={e:Engine;m:{memoir:string;index:string;editor:string}};
const key=()=>crypto.randomUUID();
const checks={original:'Checked the fictional original against retained supplied evidence; no outside claims.',preservation:'Compared all retained material and its qualifications.',connections:'Checked canonical placement and incoming local dependencies.'};
const workshopOpening='The workshop keeps observations from equipment checks so volunteers can compare planned work with completed tests. Each numbered record is a separate fictional observation, and its number stays with it when the organization changes. A result from one check does not establish the condition of another item or authorize a different use. Readers need the shared distinction between observation and permission before they inspect individual records. The index explains that distinction and introduces the groups below; the detailed records remain available for later comparison rather than being replaced by a summary.';
function grow(f:Fixture){const {e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',workshopOpening+'\n\n'+Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`).join('\n\n'),e.store.get(m.index)!.data.requires),key());const r=e.review(w.token,'Retain records','Fixture contributes records.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved records.',key());}
const admissions=new Map<string,any>();
function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);admissions.set(task,{...s,task});return {...s,task};}
function auto(f:Fixture,consulted:string[]=[]){const task=f.e.editor.launch(f.e.budgetMemoir(f.m.memoir),{},key()).task!,s=start(f.e,task);for(const page of consulted)prepare(f.e,s.token,page);return s;}
function plan(e:Engine,s:ReturnType<typeof start>,page:string){prepare(e,s.token,page);e.prepareEdit(s.token,page);e.tasks.scratchpad(s.token,'Separate numbered workshop observations into coherent fictional groups; preserve every record.',key());e.reorganizationCheck(s.token,checks,key());e.reorganizationProtect(s.token,[page],false,key());}
function split(f:Fixture,s:ReturnType<typeof start>){const {e,m}=f,body=e.store.get(m.index)!.data.body as string;const paragraphs=body.split('\n\n');const links:string[]=[],pages:string[]=[];
 for(let i=0;i<4;i++){e.prepareEdit(s.token,e.store.unit.ordinary.root);const title=`Records ${i+1}`,page=e.draft(s.token,null,markdown(title,workshopOpening+` This group preserves workshop observations numbered ${i*40} onward.\n\n`+paragraphs.slice(1+i*40,1+(i+1)*40).join('\n\n')),key());pages.push(page.page);links.push(`[[${page.page}]] explains the corresponding group of observations.`);}
 e.prepareEdit(s.token,m.index);e.draft(s.token,m.index,markdown(e.store.get(m.index)!.data.title,paragraphs[0]+'\n\n'+links.join('\n'),e.store.get(m.index)!.data.requires),key());for(const page of [m.index,...pages])e.prepareEdit(s.token,page);}
function review(e:Engine,s:ReturnType<typeof start>){return e.review(s.token,'Organize records','Preserve observations under useful group introductions.',[],key());}
function readSnapshot(e:Engine,token:string,version:'old'|'proposed',page:string){let r=e.reviewPage(token,version,page);if(r.status==='withheld'){for(const p of r.missing!)readSnapshot(e,token,version,p.id);r=e.reviewPage(token,version,page);}assert.ok(['delivered','already_delivered'].includes(r.status));}
function reviewers(e:Engine,r:ReturnType<typeof review>,approved=true){for(const task of r.reviewers!){const v=e.store.get(task)!.data.activeSession?admissions.get(task):start(e,task);assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),/stage_not_delivered/);const packet=e.reviewStage(v.token);for(const version of ['old','proposed'] as const)for(const p of packet[version])readSnapshot(e,v.token,version,p.id);assert.throws(()=>e.draft(v.token,null,markdown('Attack','Unauthorized change.'),key()),/write_authority/);e.reviewVerdict(v.token,r.token,approved,checks,key());if(approved)e.tasks.finish(v.token,'success','No defect found in this fictional stage.',key());}}

test('automatic index split keeps published reads and intake intact, then publishes reviewed exact stage once',async()=>{
 const f=setupLegacy(),{e,m,s}=f;let host:ReturnType<typeof dispatcher>|undefined;
 const opening='Workshop records preserve individual equipment checks and the limits of what each observation establishes. A planned check is not a completed check, and a recorded result is not general permission to use equipment under other conditions. Record numbers let volunteers compare later testimony with the same earlier observation instead of treating a new report as a different subject. The index introduces that shared context and gives readers a route to the retained details. Sources keep the distinction between plans, completed checks and operating permission visible when the organization changes.';
 const records=Array.from({length:150},(_,i)=>`Record ${i}: Check ${i} is planned; the workshop has not confirmed it.`);
 const evidence=Array.from({length:4},(_,i)=>records.slice(i*40,(i+1)*40).join('\n'));
 const sources=evidence.map((text,i)=>sourceFixture(e,s.token,`Fictional workshop ledger ${i+1}`,text));
 const observations=(first:number,last:number)=>records.slice(first,last).map((text,i)=>`${text}[^ledger${Math.floor((first+i)/40)}]`).join('\n\n');
 const definitions=(indices:number[])=>indices.map(i=>`[^ledger${i}]: ${sources[i]}`).join('\n');
 const before=opening+'\n\n'+observations(0,150)+'\n\n'+definitions([0,1,2,3]);
 const reduced=opening+'\n\n'+Array.from({length:4},(_,i)=>`[[records-${i+1}]] retains observations ${i*40} through ${Math.min(149,(i+1)*40-1)} with their sources.`).join('\n');
 const groups=Array.from({length:4},(_,i)=>opening+` This group retains observations ${i*40} through ${Math.min(149,(i+1)*40-1)}.`+'\n\n'+observations(i*40,(i+1)*40)+'\n\n'+definitions([i]));
 const normal=(text:string)=>text.replace(/s-[a-z0-9]{6}/g,handle=>e.store.get(handle)!.parent);
 try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);for(const source of sources)e.sourceRead(seed.token,source);
  e.draft(seed.token,m.index,markdown('Index',before),key());const original=e.publish(seed.token,e.review(seed.token,'Retain ledger','Preserve every numbered observation and its uncertainty.',sources,key()).token,key());e.tasks.finish(seed.token,'success','Retained original ledger.',key());
  const oldRevision=e.publicationRead(s.token,original.publication).changes.find(p=>p.page===m.index)!.revision;
  const launchKey=key(),l=e.editor.launch(m.memoir,{},launchKey);assert.deepEqual(e.editor.launch(m.memoir,{},launchKey),l);const w=start(e,l.task!);
  e.editor.consider(w.token,'Give the growing ledger room while keeping every observation discoverable.',key());plan(e,w,m.index);
  const children=groups.map((body,i)=>e.draft(w.token,null,markdown(`Records ${i+1}`,body),key()).page);
  e.draft(w.token,m.index,markdown('Index',reduced),key());for(const page of [m.index,...children])e.prepareEdit(w.token,page);
  // All three pre-publication guarantees are reached independently.
  prepare(e,s.token,m.index);assert.equal(e.read(s.token,m.index).markdown,'# Index\n\n'+before.split('\n\n[^ledger0]:')[0]+'\n');
  assert.equal(e.store.list('page',{memoir:m.memoir}).length,1);assert.ok(proseLength(e.page(m.index).body)>8000);
  const update='The workshop log now confirms Check 44 as a dry test only; it gives no permission for operation with water.';
  const request='Update Record 44 from the attached workshop log without treating the test as operating permission.';const incoming=sendReport(e,s.token,request,{pages:['index'],sources:[{title:'Fictional Check 44 update',content:update}]});
  assert.equal(e.store.get(incoming.batch)!.state,'pending');assert.equal(e.batches.wait(s.token,incoming.batch).reply,undefined);
  const report=worker(e,m.memoir,incoming.batch);assert.deepEqual(report.required,[]);prepare(e,report.token,m.index);e.batches.read(report.token);e.prepareEdit(report.token,m.index);
  let wait:any;assert.throws(()=>e.draft(report.token,m.index,markdown('Index',before+'\n\n'+update),key()),(error:any)=>{assert.equal(error.code,'under_maintenance');const detail=JSON.parse(error.message);assert.equal(detail.saved,false);wait=detail.waitForMaintenance;return true;});
  assert.equal(e.store.list('draft',{actor:report.task,state:'active'}).length,0);assert.equal(e.store.list('publication',{parent:report.task}).length,0);assert.equal(wait[0].task,w.task);
  e.tasks.handoff(report.token,'The accepted update concerns Record 44 on the old index. Wait for protection release, then inspect the retained reference and current route before integrating.',key(),wait);
  assert.throws(()=>e.tasks.start(report.task,key(),key()),{code:'maintenance_waiting'});assert.ok(!e.tasks.runnable().includes(report.task));
  for(const source of sources)e.sourceRead(w.token,source);const r=review(e,w);assert.equal(r.reviewers!.length,1);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
  const closing=e.tasks.closingSteps(e.session(w.token));assert.ok(closing);assert.ok(closing.some(step=>step.operation==='publication_commit'&&step.count===5));assert.ok(closing.some(step=>step.operation==='publication_commit'&&Number(step.prose)>4000));assert.ok(closing.some(step=>step.operation==='task_wait'&&step.count===1));
  const v=start(e,r.reviewers![0]);assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'stage_not_delivered'});const packet=e.reviewStage(v.token);assert.equal(packet.reviewScope,'structural');
  for(const version of ['old','proposed'] as const)for(const page of packet[version])readSnapshot(e,v.token,version,page.id);
  const old=e.reviewPage(v.token,'old',m.index);assert.equal(old.status,'delivered');assert.equal(normal(old.markdown!),markdown('Index',before)+'\n');
  for(const [page,title,body] of [[m.index,'Index',reduced],...children.map((p,i)=>[p,`Records ${i+1}`,groups[i]])]){const read=e.reviewPage(v.token,'proposed',page);assert.equal(read.status,'delivered');assert.equal(normal(read.markdown!),markdown(title,body)+'\n');}
  sources.forEach((source,i)=>assert.equal(e.sourceRead(v.token,source).content,evidence[i]));assert.throws(()=>e.draft(v.token,null,markdown('Attack','Unauthorized change.'),key()),{code:'write_authority'});e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Verified the exact split and every retained numbered observation.',key());
  const publicationKey=key(),pub=e.publish(w.token,r.token,publicationKey);assert.deepEqual(e.publish(w.token,r.token,publicationKey),pub);e.tasks.inspectResult(w.token,r.reviewers![0]);
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.deepEqual({pageCounts:pub.pageCounts,released:pub.protectionReleased,held:pub.protectionHeld},{pageCounts:{created:4,changed:1,retired:0},released:1,held:0});
  assert.equal(pub.pageSizes!.length,5);assert.ok(pub.pageSizes!.every(p=>p.prose<=4000));assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);assert.equal(e.page(m.index).body,reduced);
  e.tasks.finish(w.token,'success','Published the reviewed split with every observation preserved.',key());assert.equal(e.store.get(w.task)!.state,'finished');assert.equal(e.editor.eligibility(m.memoir).eligible,false);
  assert.equal(e.tasks.waitingForMaintenance(report.task),undefined);assert.equal(e.store.get(incoming.batch)!.state,'pending');assert.equal(e.batches.wait(s.token,incoming.batch).reply,undefined);
  const errors:unknown[]=[],runs:string[]=[];let reportPublication='';
  host=dispatcher(e,m.memoir,async task=>{
   runs.push(task);assert.equal(task,report.task);const next=start(e,task);assert.notEqual(next.session,report.session);assert.deepEqual(next.required,[]);
   const delivered=e.batches.read(next.token);assert.equal(delivered.complete,true);const batch=JSON.parse(delivered.text),binding=batch.items[0].pages[0];assert.equal(batch.items.length,1);assert.equal(batch.items[0].text,request);assert.equal(binding.page,'index');const original=longIds(e.store,batch.sources).find((x:any)=>x.title==='Fictional Check 44 update');assert.ok(original);assert.equal(original.source,incoming.sources[0]);
   // Use the page/revision actually delivered to the scribe, through tool argument resolution.
   const tools=workerTools(e,next.token,'report'),historyTool=tools.find(t=>t.name==='history_read')!;
   const args={page:binding.page,snapshot:binding.revisionAtSend};const result=await historyTool.execute(key(),historyTool.prepareArguments!(args) as any);
   const historical=JSON.parse((result.content[0] as any).text);assert.equal(historical.status,'delivered');assert.ok(historical.markdown.includes(records[44]));
   assert.equal(e.store.get(incoming.batch)!.data.items[0].pages[0].revision,oldRevision);
   prepare(e,next.token,m.index);assert.ok(e.read(next.token,m.index).markdown!.includes('[[records-2]]'));
   prepare(e,next.token,children[1]);assert.equal(e.page(children[1]).body,groups[1]);
   const supplied=original.source as string;assert.equal(e.sourceRead(next.token,supplied).content,update);assert.equal(e.sourceRead(next.token,sources[1]).content,evidence[1]);
   const body=groups[1]+'\n\n'+update+'[^update]\n\n[^update]: '+supplied;e.prepareEdit(next.token,children[1]);e.draft(next.token,children[1],markdown('Records 2',body),key());
   const reviewed=e.review(next.token,'Update moved observation','Keep the prior plan as history and the dry-test limitation beside the new result.',[supplied,sources[1]],key()),op=key();const saved=e.publish(next.token,reviewed.token,op);assert.deepEqual(e.publish(next.token,reviewed.token,op),saved);reportPublication=saved.publication;
   e.batches.confirm(next.token,{item:1,result:'saved',pages:[children[1]]},key());const finishKey=key(),done=e.tasks.finish(next.token,'success','Updated Record 44 in Records 2, preserving its earlier plan and the new dry-test limitation.',finishKey);assert.deepEqual(e.tasks.finish(next.token,'success','Updated Record 44 in Records 2, preserving its earlier plan and the new dry-test limitation.',finishKey),done);
  },(_task,error)=>{errors.push(error);host?.dispose();});
  await host.reconcile();await host.idle();assert.deepEqual(errors,[]);assert.deepEqual(runs,[report.task]);
  assert.equal(e.store.list('publication',{parent:report.task}).length,1);assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(report.task)!.n),1);assert.equal(e.store.get(incoming.batch)!.state,'replied');
  assert.throws(()=>e.read(w.token,m.index),{code:'unavailable'});
  assert.throws(()=>e.draft(w.token,m.index,markdown('Index',reduced),key()),{code:'unavailable'});
  assert.throws(()=>e.review(w.token,'Review','The old context cannot continue.',[],key()),{code:'unavailable'});
  const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,children[1]);assert.ok(e.read(reader.token,children[1]).markdown!.includes(update));const updateSource=e.sourceReadReference(reader.token,children[1],'update').source;assert.equal(updateSource.id,incoming.sources[0]);assert.equal(updateSource.content,update);const ledgerSource=e.sourceReadReference(reader.token,children[1],'ledger1').source;assert.equal(ledgerSource.id,sources[1]);assert.equal(ledgerSource.content,evidence[1]);assert.equal(e.page(children[1]).body,groups[1]+'\n\n'+update+'[^update]\n\n[^update]: '+incoming.sources[0]);
  assert.deepEqual(e.publicationRead(reader.token,reportPublication).changes.map(p=>p.page),[children[1]]);for(const record of records)assert.equal(children.reduce((count,page)=>count+(e.page(page).body.includes(record)?1:0),0),1);
  assert.ok(!e.page(m.index).body.includes(records[44]));assert.equal(e.store.list('editor-cycle').length,1);
 }finally{host?.dispose();e.close();}
});

test('task branch and protection survive handoff and reopening; successor needs its own reading',()=>{
 const f=setupLegacy(),{m}=f;let {e}=f;
 const opening='The workshop keeps observations from equipment checks so volunteers can compare planned work with completed tests. Each numbered record is a separate fictional observation, and its number stays with it when the organization changes. A result from one check does not establish the condition of another item or authorize a different use. Readers need the shared distinction between observation and permission before they inspect individual records. The index explains that distinction and introduces the groups below; the detailed records remain available for later comparison rather than being replaced by a summary.';
 const records=Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`);
 const before=opening+'\n\n'+records.join('\n\n');
 const groups=Array.from({length:4},(_,i)=>opening+` This group holds records ${i*40} through ${Math.min(149,(i+1)*40-1)}.`+'\n\n'+records.slice(i*40,(i+1)*40).join('\n\n'));
 try{
  extendPage(e,m.memoir,m.index,markdown('Index',before));assert.ok(proseLength(e.page(m.index).body)>8000);
  const old=structuredClone(e.page(m.index)),w=auto(f);
  e.editor.consider(w.token,'Retain every numbered observation while giving the growing index a shorter route to its details.',key());plan(e,w,m.index);
  const children=groups.map((body,i)=>e.draft(w.token,null,markdown(`Records ${i+1}`,body),key()).page);
  const reduced=opening+'\n\n'+children.map((page,i)=>`[[${page}]] retains records ${i*40} through ${Math.min(149,(i+1)*40-1)}.`).join('\n');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',reduced),key());
  const drafts=structuredClone(e.store.list<Page>('draft',{actor:w.task,state:'active'}));
  const freezes=structuredClone(e.store.list('freeze',{actor:w.task,state:'active'}));
  assert.equal(drafts.length,5);assert.equal(freezes.length,1);assert.equal(freezes[0].data.revision,old.revision);
  assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  const handoff='Continue final comparison and independent review of the retained groups. Every numbered observation was checked; publication and protection release remain unfinished.';
  e.tasks.handoff(w.token,handoff,key());assert.equal(e.store.get(w.task)!.state,'pending');assert.equal(e.store.get(w.task)!.data.activeSession,null);
  assert.deepEqual(e.store.list('draft',{actor:w.task,state:'active'}),drafts);assert.deepEqual(e.store.list('freeze',{actor:w.task,state:'active'}),freezes);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});f.e=e;
  assert.deepEqual(e.store.unit,f.unit);assert.deepEqual(e.store.list('draft',{actor:w.task,state:'active'}),drafts);assert.deepEqual(e.store.list('freeze',{actor:w.task,state:'active'}),freezes);
  assert.throws(()=>e.read(w.token,m.index),{code:'unavailable'});
  assert.throws(()=>e.draft(w.token,m.index,markdown('Index',reduced),key()),{code:'unavailable'});
  assert.throws(()=>e.review(w.token,'Review','The old context cannot continue.',[],key()),{code:'unavailable'});
  const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
  assert.equal(e.read(reader.token,m.index).markdown,'# Index\n\n'+before+'\n');assert.deepEqual(e.page(m.index),old);
  for(const child of children)assert.throws(()=>e.read(reader.token,child),{code:'unavailable'});
  const next=e.tasks.start(w.task,key(),key());assert.notEqual(next.session,w.session);assert.equal(e.session(next.token).data.task,w.task);assert.equal(e.store.get(w.task)!.data.handoff,handoff);
  prepare(e,next.token,next.entry);assert.throws(()=>e.review(next.token,'Review','Ready.',[],key()),{code:'task_preparation'});
  for(const p of next.required)prepare(e,next.token,p);
  // A predecessor's new-page read and write credit cannot authorize its successor.
  assert.throws(()=>e.draft(next.token,children[0],markdown('Records 1',groups[0]),key()),{code:'read_before_write'});
  for(const d of drafts){prepare(e,next.token,d.parent);e.prepareEdit(next.token,d.parent);}
  const r=e.review(next.token,'Organize records','Preserve every numbered observation through continuation, with a shorter index and four discoverable detail groups.',[],key());
  assert.equal(r.reviewers!.length,1);assert.throws(()=>e.publish(next.token,r.token,key()),{code:'independent_review_required'});
  const v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);assert.notEqual(v.session,next.session);assert.equal(packet.reviewScope,'structural');
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),{code:'review_pages_unread'});
  for(const version of ['old','proposed'] as const)for(const page of packet[version])readSnapshot(e,v.token,version,page.id);
  const oldRead=e.reviewPage(v.token,'old',m.index);assert.equal(oldRead.status,'delivered');assert.equal(oldRead.markdown,markdown('Index',before)+'\n');
  for(const d of drafts){const proposed=e.reviewPage(v.token,'proposed',d.parent);assert.equal(proposed.status,'delivered');assert.equal(proposed.markdown,markdown(d.data.title,d.data.body)+'\n');}
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Compared the exact retained original and all proposed groups.',key());
  assert.deepEqual(e.store.list('draft',{actor:w.task,state:'active'}),drafts);assert.deepEqual(e.store.list('freeze',{actor:w.task,state:'active'}),freezes);
  const candidate=structuredClone(e.store.get(r.token)!.data.candidate) as Page[];
  for(const d of drafts){const checked=candidate.find(p=>p.id===d.parent)!;assert.equal(checked.body,d.data.body);assert.equal(checked.parent,d.parent===m.index?null:m.index);}
  const publishKey=key(),pub=e.publish(next.token,r.token,publishKey);assert.deepEqual(e.publish(next.token,r.token,publishKey),pub);
  assert.deepEqual({counts:pub.pageCounts,released:pub.protectionReleased,held:pub.protectionHeld},{counts:{created:4,changed:1,retired:0},released:1,held:0});
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(e.store.list('draft',{actor:w.task,state:'active'}).length,0);assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);
  for(const d of drafts){const published=e.page(d.parent);assert.equal(published.body,d.data.body);assert.equal(published.revision,candidate.find(p=>p.id===d.parent)!.revision);assert.equal(published.parent,d.parent===m.index?null:m.index);assert.ok(proseLength(published.body)<=4000);}
  assert.deepEqual(children.flatMap(child=>e.page(child).body.split('\n\n').slice(1)),records);
  assert.throws(()=>e.tasks.finish(next.token,'success','Completed after a fresh context.',key()),{code:'child_results_unread'});
  e.tasks.inspectResult(next.token,v.task);e.tasks.finish(next.token,'success','Completed after a fresh context.',key());assert.equal(e.store.get(w.task)!.state,'finished');
 }finally{e.close();}
});

/** Current native content for the two continuation witnesses; the other grow
 * callers retain their original setup until their contracts are investigated. */
function continuationBranch(f:ReturnType<typeof setupLegacy>){
 const {e,m,s}=f;
 const opening='The workshop keeps observations from equipment checks so volunteers can compare planned work with completed tests. Each numbered record is a separate fictional observation, and its number stays with it when the organization changes. A result from one check does not establish the condition of another item or authorize a different use. Readers need the shared distinction between observation and permission before they inspect individual records. The index explains that distinction and introduces the groups below; the detailed records remain available for later comparison rather than being replaced by a summary.';
 const records=Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`);
 const originals=Array.from({length:4},(_,i)=>records.slice(i*40,(i+1)*40).join('\n'));
 const sources=originals.map((text,i)=>sourceFixture(e,s.token,`Fictional workshop observations ${i+1}`,text));
 const body=opening+'\n\n'+records.map((text,i)=>text+`[^record${Math.floor(i/40)}]`).join('\n\n')+'\n\n'+sources.map((source,i)=>`[^record${i}]: ${source}`).join('\n');
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);sources.forEach(source=>e.sourceRead(seed.token,source));
 e.draft(seed.token,m.index,markdown('Index',body),key());e.publish(seed.token,e.review(seed.token,'Retain observations','Keep each numbered observation and its original evidence available for later organization.',sources,key()).token,key());e.tasks.finish(seed.token,'success','Saved the fictional observations.',key());
 const published=structuredClone(e.page(m.index));assert.ok(proseLength(published.body)>8000);
 const w=auto(f);e.editor.consider(w.token,'Investigate a venue route while retaining every published observation; these drafts remain unfinished.',key());plan(e,w,m.index);
 const venueOpening='Venue guidance describes setup access. Volunteers distinguish preparation of the room from permission to operate workshop equipment: arranging tables does not establish that a machine has been checked. The access note is a working proposal whose timing remains under discussion, so a later editor may revise the proposed period without treating that revision as a confirmed booking. Readers should keep the chosen access wording with these qualifications when continuing the draft. Equipment observations retain their separate record numbers and evidence; the venue note supplies context for arranging the room, not a replacement for those checks.';
 const venueSource=sourceFixture(e,s.token,'Fictional venue access proposal',venueOpening);
 assert.equal(e.sourceRead(w.token,venueSource).content,venueOpening);
 const venueBody=venueOpening+'[^venue]\n\n[^venue]: '+venueSource;
 return {w,published,opening,venueBody};
}

test('draft preview credits the structural branch for same-ID repair and fresh continuation',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const {w,published,opening,venueBody}=continuationBranch(f);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const venue=e.draft(w.token,null,markdown('Venue',venueBody),key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${opening}\n\n[[${venue.page}]] explains venue access.`),key());
  assert.equal(e.draftRead(w.token,venue.page).status,'delivered');
  e.prepareEdit(w.token,venue.page);assert.equal(e.draft(w.token,venue.page,markdown('Venue',venueBody.replace('setup access','morning setup access')),key()).page,venue.page);
  e.tasks.handoff(w.token,'Continue comparing the proposed venue guidance.',key());
  const next=start(e,w.task);
  assert.throws(()=>e.draft(next.token,venue.page,markdown('Venue',venueBody.replace('setup access','afternoon setup access')),key()),(error:any)=>{
   assert.equal(error.code,'read_before_write');assert.deepEqual(JSON.parse(error.message).missing.map((p:any)=>p.id),[venue.page]);return true;
  });
  assert.equal(e.draftRead(next.token,venue.page).status,'delivered');
  e.prepareEdit(next.token,venue.page);assert.equal(e.draft(next.token,venue.page,markdown('Venue',venueBody.replace('setup access','afternoon setup access')),key()).page,venue.page);
  assert.equal(e.store.get<Page>(`${w.task}:${venue.page}`)!.data.body,venueBody.replace('setup access','afternoon setup access'));
  assert.equal(e.store.get(venue.page),undefined,'Branch preview and repair must not publish a new page.');
  assert.deepEqual(e.page(m.index),published);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

test('a structural save that re-parents a page keeps the writer\'s credit and that page\'s revision usable for draft_edit (#466)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const {w,published,opening,venueBody}=continuationBranch(f);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const venue=e.draft(w.token,null,markdown('Venue',venueBody),key());
  const index=e.draft(w.token,m.index,markdown('Index',`${opening}\n\n[[${venue.page}]] explains venue access.`),key()) as any;
  const moved=index.reparented.find((r:any)=>r.page===venue.page);
  assert.equal(moved.parent,m.index);assert.notEqual(moved.revision,venue.revision);
  // The parent link came from this writer's own save, so the revision it last saw still names the page.
  e.prepareEdit(w.token,venue.page);const edited=e.draftEdit(w.token,venue.page,venue.revision,[{old:'setup access',new:'morning setup access'}],key());
  assert.match((e.draftRead(w.token,venue.page) as any).markdown,/morning setup access/);
  e.prepareEdit(w.token,venue.page);assert.equal(e.draftEdit(w.token,venue.page,edited.revision,[{old:'morning',new:'early'}],key()).status,'draft');
  assert.equal(e.store.get<Page>(`${w.task}:${venue.page}`)!.data.body,venueBody.replace('setup access','early setup access'));
  assert.throws(()=>e.draftEdit(w.token,venue.page,edited.revision,[{old:'early',new:'late'}],key()),{code:'edit_base'},'Parent-only revision aliases must not accept a revision superseded by a prose edit.');
  // A successor context has its own reading: the carried credit stays with the writer that saved.
  e.tasks.handoff(w.token,'Continue the venue guidance.',key());
  const next=start(e,w.task);
  assert.throws(()=>e.draftEdit(next.token,venue.page,venue.revision,[{old:'early',new:'late'}],key()),(error:any)=>{
   assert.equal(error.code,'read_before_write');assert.deepEqual(JSON.parse(error.message).missing.map((p:any)=>p.id),[venue.page]);return true;
  });
  const read=e.draftRead(next.token,venue.page);assert.equal(read.status,'delivered');assert.ok(read.markdown!.includes('early setup access'));
  e.prepareEdit(next.token,venue.page);assert.equal(e.draftEdit(next.token,venue.page,read.revision!,[{old:'early',new:'late'}],key()).status,'draft');
  assert.equal(e.store.get<Page>(`${w.task}:${venue.page}`)!.data.body,venueBody.replace('setup access','late setup access'));
  assert.deepEqual(e.page(m.index),published);assert.equal(e.store.get(venue.page),undefined);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});
test('candidate changes invalidate approval; unrelated memoir creation preserves approval; rejection blocks publication',()=>{
 const {f,w,old,records,children}=reviewerSplitFixture(),{e,m}=f;try{const r=review(e,w);assert.equal(r.reviewRound,1);reviewers(e,r,false);assert.throws(()=>e.publish(w.token,r.token,key()),/independent_review_required/);
 const r2=review(e,w);reviewers(e,r2);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.list('draft',{actor:w.task,state:'active'}).find(d=>d.parent===m.index)!.data.body+'\n\nAn additional qualified explanation.'),key());assert.throws(()=>e.publish(w.token,r2.token,key()),/stale_review/);
 assert.equal(r2.reviewRound,2);assert.deepEqual(r2.reviewers,r.reviewers);assert.equal(e.store.get(r2.reviewers![0])!.state,'approved');
 assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 const r3=review(e,w);reviewers(e,r3);assert.deepEqual(r3.reviewers,[]);assert.equal(r3.finalJudgment!.review,r2.token);assert.equal(e.store.list('task',{parent:w.task}).length,1);
 const candidates=structuredClone(e.store.get(r3.token)!.data.candidate) as Page[];
 const separate=setupLegacy();separate.e.close();assert.equal(e.publish(w.token,r3.token,key()).status,'published');
 assert.equal(e.store.get(r2.reviewers![0])!.state,'finished');
 for(const candidate of candidates){const page=e.page(candidate.id);assert.equal(page.body,candidate.body);assert.equal(page.parent,candidate.parent);assert.equal(page.revision,candidate.revision);}
 for(const record of records)assert.equal(children.reduce((count,page)=>count+(e.page(page).body.includes(record)?1:0),0),1);
 for(const task of r2.reviewers??[])e.tasks.inspectResult(w.token,task);
 e.tasks.finish(w.token,'success','Published the exact independently reviewed split.',key());assert.equal(e.store.list('draft',{actor:w.task,state:'published'}).length,5);
 }finally{e.close();}
});

test('success, new-page sizes, source-first work and stranded freezes are enforced',()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const published=structuredClone(e.page(m.index)),w=auto(f);
 assert.throws(()=>e.draft(w.token,m.index,markdown('Index',published.body+'\n\nUnverified rewrite.'),key()),/source_investigation_required/);
 assert.deepEqual(e.page(m.index),published);assert.equal(e.store.list('draft',{actor:w.task,state:'active'}).length,0);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 assert.throws(()=>e.tasks.finish(w.token,'success','Nothing done.',key()),/reorganization_target_size/);plan(e,w,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const big=e.draft(w.token,null,markdown('Oversized group',published.body),key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',workshopOpening+`\n\nThe group keeps the records.\n\n[[${big.page}]] holds details.`),key());assert.throws(()=>review(e,w),/new_page_size/);
 assert.throws(()=>e.tasks.finish(w.token,'unable','Cannot continue.',key()),/reorganization_stage_unfinished/);e.tasks.failTask(w.task,'Simulated lost context.');assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,1);assert.ok(e.store.list('incident',{memoir:m.memoir,state:'active'}).length);assert.equal(e.store.list('incident',{memoir:m.memoir,parent:w.task,state:'active'}).filter(incident=>incident.data.task===w.task&&incident.data.cause==='stranded_protection').length,1);assert.deepEqual(e.page(m.index),published);
 }finally{e.close();}
});

test('idle dispatch writes nothing and structural review shares the memoir pool without task allocations',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const before=e.store.writes;assert.equal(e.editor.launch(e.budgetMemoir(m.memoir),{},key()).status,'no_qualifying_activity');assert.equal(e.store.writes,before);
  grow(f);const pool=structuredClone(e.store.get(`budget:${m.memoir}`)!),available=e.funding.budgetAvailable(m.memoir),tasks:string[]=[];
  const unchanged=()=>{assert.deepEqual(e.store.get(`budget:${m.memoir}`),pool);assert.deepEqual(e.funding.budgetAvailable(m.memoir),available);for(const task of tasks)for(const field of ['allowance','reserved','estimate','lastSession'])assert.equal(field in e.store.get(task)!.data,false,field);};
  const w=auto(f);tasks.push(w.task);unchanged();plan(e,w,m.index);split(f,w);
  const r=review(e,w);assert.equal(r.reviewers!.length,1);assert.equal(e.store.list('task',{parent:w.task}).length,1);tasks.push(...r.reviewers!);unchanged();
  reviewers(e,r);unchanged();
  e.publish(w.token,r.token,key());unchanged();e.tasks.inspectResult(w.token,r.reviewers![0]);e.tasks.finish(w.token,'success','Reduced the target through its independently reviewed publication.',key());unchanged();
 }finally{e.close();}
});

test('a retained reviewer can resume the original stage packet with its public explanation and notes',()=>{
 const {f,w}=reviewerSplitFixture(),{e}=f;try{
  const r=review(e,w),v=start(e,r.reviewers![0]);
  const packet=e.reviewStage(v.token);
  assert.equal(packet.explanation,undefined);assert.ok('writerNotes' in packet);
  const legacy=Object.fromEntries(Object.entries(packet).flatMap(([key,value])=>
    key==='summary'?[[key,value],['explanation',packet.writerNotes]]:[[key,value]]));
  const text=e.partText(e.session(v.token),legacy);
  const stage=e.store.get(r.token)!;delete stage.data.reviewerPacketVersion;e.store.put(stage);
  const resumed=e.reviewStagePart(v.token,19,800,digest(text));
  assert.equal(resumed.text,text.slice(19,819));
 }finally{e.close();}
});

test('review snapshot delivery enforces preparation in each independent context',()=>{
 const {f,w,old,before,groups,children}=reviewerSplitFixture(),{e,m}=f;try{
 const revision=e.store.list('revision',{parent:m.index}).find(row=>row.data.page.revision===old.revision)!;
 const publication=e.store.get(revision.data.reason)!,earlier=e.store.get(publication.parent)!;assert.equal(publication.kind,'publication');assert.equal(earlier.data.role,'report');
 const privateNote='PRIVATE reviewer preparation canary: the writer considered an unpublished alternative.';e.tasks.scratchpad(w.token,privateNote,key());
 const r=review(e,w),v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);assert.ok(!JSON.stringify(packet).includes(privateNote));assert.ok('writerNotes' in packet);assert.equal(packet.writerNotes,'Preserve observations under useful group introductions.');
 const child=packet.proposed.find((p:any)=>p.id!==m.index)!;const blocked=e.reviewPage(v.token,'proposed',child.id);assert.equal(blocked.status,'withheld');assert.equal(blocked.missing![0].id,m.index);assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),/review_pages_unread/);
 for(const version of ['old','proposed'] as const)for(const p of packet[version])readSnapshot(e,v.token,version,p.id);e.tasks.handoff(v.token,'Continue review before completion.',key());const successor=start(e,v.task);e.reviewStage(successor.token);assert.throws(()=>e.reviewVerdict(successor.token,r.token,true,checks,key()),/review_pages_unread/);
 assert.throws(()=>e.tasks.inspect(successor.token,w.task,true),/unavailable/);assert.equal(e.tasks.inspect(successor.token,earlier.id,true).id,earlier.id);assert.throws(()=>e.read(successor.token,e.store.unit.editor.root),{code:'unavailable'});
 assert.notEqual(successor.session,v.session);const fresh=e.reviewStage(successor.token);assert.ok(!JSON.stringify(fresh).includes(privateNote));assert.ok('writerNotes' in fresh);assert.equal(fresh.writerNotes,'Preserve observations under useful group introductions.');
 const withheld=e.reviewPage(successor.token,'proposed',child.id);assert.equal(withheld.status,'withheld');assert.deepEqual(withheld.missing!.map(page=>page.id),[m.index]);
 for(const version of ['old','proposed'] as const)for(const page of fresh[version])readSnapshot(e,successor.token,version,page.id);
 const oldRead=e.reviewPage(successor.token,'old',m.index);assert.equal(oldRead.status,'delivered');assert.equal(oldRead.markdown,markdown('Index',before)+'\n');
 children.forEach((page,i)=>{const proposed=e.reviewPage(successor.token,'proposed',page);assert.equal(proposed.status,'delivered');assert.equal(proposed.markdown,markdown(`Records ${i+1}`,groups[i])+'\n');});
 e.reviewVerdict(successor.token,r.token,true,checks,key());e.tasks.finish(successor.token,'success','Compared all original and proposed pages in this fresh context.',key());
 assert.equal(e.tasks.inspectResult(w.token,successor.task).reviewFeedback.commitEligible,true);assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

test('mandatory review and already admitted scribe work share funds without inventing allocations',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  grow(f);const pool=structuredClone(e.store.get(`budget:${m.memoir}`)!),available=e.funding.budgetAvailable(m.memoir),tasks:string[]=[];
  const unchanged=()=>{assert.deepEqual(e.store.get(`budget:${m.memoir}`),pool);assert.deepEqual(e.funding.budgetAvailable(m.memoir),available);for(const task of tasks)for(const field of ['allowance','reserved','estimate','lastSession'])assert.equal(field in e.store.get(task)!.data,false,field);};
  const ordinary=fixtureScribe(e,m.memoir,{assignment:'Another funded assignment.'},key());tasks.push(ordinary.task);unchanged();const admitted=structuredClone(e.store.get(ordinary.task)!);
  const w=auto(f);tasks.push(w.task);unchanged();plan(e,w,m.index);split(f,w);
  const r=review(e,w);assert.equal(r.reviewers!.length,1);assert.equal(e.store.list('task',{parent:w.task}).length,1);tasks.push(...r.reviewers!);unchanged();
  reviewers(e,r);unchanged();e.publish(w.token,r.token,key());unchanged();e.tasks.inspectResult(w.token,r.reviewers![0]);e.tasks.finish(w.token,'success','Completed reviewed size work while the other admitted task remained pending.',key());unchanged();
  assert.deepEqual(e.store.get(ordinary.task),admitted);assert.ok(e.tasks.runnable().includes(ordinary.task));
 }finally{e.close();}
});

// A reduction the task published is not undone by what other writers add
// before it finishes, such as the scribe filing its closing memory save.
for(const growth of ['within the room it made','past the size trigger'] as const)test(`a published size reduction stays met when later additions grow the target ${growth}`,async()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const w=auto(f),call=(name:string,args={})=>editorialHistoryCall(e,w,name,args);
 const attention=await call('editor_attention'),page=attention.work.page;
 assert.deepEqual(attention.sizeTarget,{maximum:4000,conditionSatisfied:false,publishedProse:proseLength(e.page(m.index).body)});
 plan(e,w,m.index);split(f,w);
 assert.equal((await call('read',{page})).sizeTarget,undefined);
 assert.deepEqual((await call('base_read',{page})).sizeTarget,attention.sizeTarget);
 const r=review(e,w);reviewers(e,r);const result=await call('publication_commit',{token:r.token}),publication=longIds(e.store,result).publication;
 assert.deepEqual(result.sizeTarget,{maximum:4000,conditionSatisfied:true,publishedProse:proseLength(e.page(m.index).body),reducedIn:result.publication});
 for(const task of r.reviewers??[])e.tasks.inspectResult(w.token,task);
 assert.ok(proseLength(e.page(m.index).body)<=4000);assert.equal((e.store.get(`cycle:${w.task}`) as any).data.editorWork.reduced.publication,publication);
 const reduced=e.page(m.index);extendPage(e,m.memoir,m.index,markdown(reduced.title,reduced.body+'\n\n'+'A later fictional observation arrives after the reduction. '.repeat(growth==='past the size trigger'?140:70),reduced.requires));
 const prose=proseLength(e.page(m.index).body);assert.ok(growth==='past the size trigger'?prose>8000:prose>4000&&prose<=8000);
 const status=await call('editor_status');assert.equal(status.closing[0].operation,'read');
 assert.equal(status.sizeTarget.conditionSatisfied,true);
 assert.throws(()=>e.editor.consider(w.token,'The first publication still counts.',key()),{code:'task_preparation'});
 const current=await call('read',{page});assert.equal(current.proseCharacters,prose);
 assert.equal(current.sizeTarget.publishedProse,prose);assert.equal(current.sizeTarget.reducedIn,result.publication);
 assert.match(current.sizeTarget.note,/still counts/);assert.deepEqual(current.sizeTarget,status.sizeTarget);
 assert.deepEqual((await call('editor_attention')).sizeTarget,status.sizeTarget);
 assert.equal((await call('editor_consider',{text:'The later addition uses room left by the published split.'})).conditionSatisfied,true);
 assert.ok(!e.tasks.closingSteps(e.session(w.token))!.some((step:any)=>step.prose!==undefined));
 assert.equal(e.tasks.finish(w.token,'success','Published the reviewed split; later additions used the room it made.',key()).status,'finished');
 const size=e.store.list('maintenance',{memoir:m.memoir}).filter(r=>r.data.reason==='size'&&r.data.page===m.index);assert.equal(size.length,1);
 assert.equal(size[0].state,growth==='past the size trigger'?'pending':'finished');
 assert.equal(e.editor.candidates(e.budgetMemoir(m.memoir)).some(c=>c.kind==='size'&&c.page===m.index),growth==='past the size trigger');
 }finally{e.close();}
});

test('only this task’s own published size repair survives growth, and its own later publication can withdraw credit after handoff',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const note='A volunteer recorded a fictional observation. ';
  extendPage(e,m.memoir,m.index,markdown('Index',workshopOpening+'\n\n'+note.repeat(200)));
  const w=auto(f);extendPage(e,m.memoir,m.index,markdown('Index',workshopOpening+'\n\n'+note));
  prepare(e,w.token,m.index);
  const live=e.editor.attention(w.token).sizeTarget!;
  assert.equal(live.conditionSatisfied,true);assert.equal(live.reducedIn,undefined);
  extendPage(e,m.memoir,m.index,markdown('Index',workshopOpening+'\n\n'+note.repeat(100)));
  prepare(e,w.token,m.index);assert.equal(e.editor.status(w.token).sizeTarget!.conditionSatisfied,false);
  assert.throws(()=>e.tasks.finish(w.token,'success','A different task reduced it earlier.',key()),{code:'reorganization_target_size'});
  function publish(writer:typeof w,n:number){
   plan(e,writer,m.index);e.draft(writer.token,m.index,markdown('Index',workshopOpening+'\n\n'+note.repeat(n)),key());
   const r=review(e,writer);reviewers(e,r);const result=e.publish(writer.token,r.token,key());
   e.tasks.inspectResult(writer.token,r.reviewers![0]);return result;
  }
  const first=publish(w,1);assert.equal(first.sizeTarget!.reducedIn,first.publication);
  e.tasks.handoff(w.token,'The observation was consolidated. Check for any further corrections.',key());
  const next=start(e,w.task);assert.deepEqual(e.editor.attention(next.token).sizeTarget,first.sizeTarget);
  const last=publish(next,110);
  assert.equal(last.sizeTarget!.conditionSatisfied,false);assert.equal(last.sizeTarget!.reducedIn,undefined);
  assert.throws(()=>e.tasks.finish(next.token,'success','Claim the earlier repair.',key()),{code:'reorganization_target_size'});
  e.tasks.finish(next.token,'partial','This task grew the target again.',key());
  assert.ok(e.editor.candidates(m.memoir).some(c=>c.page===m.index&&c.kind==='size'));
 }finally{e.close();}
});

test('a published partial stage may retain an oversized target and continue with new protection',()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const w=auto(f);plan(e,w,m.index);const original=e.store.get(m.index)!.data.body;
 const partialBody=original+'\n\nThe observations remain collected here.';
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',partialBody),key());const r=review(e,w);reviewers(e,r);e.publish(w.token,r.token,key());
 assert.equal(e.page(m.index).body,partialBody);assert.ok(proseLength(e.page(m.index).body)>8000);assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);
 assert.throws(()=>e.tasks.finish(w.token,'success','Complete.',key()),{code:'child_results_unread'});
 const firstResult=e.tasks.inspectResult(w.token,r.reviewers![0]);assert.equal(firstResult.state,'finished');assert.equal(firstResult.resultDelivery?.status,'delivered');
 assert.throws(()=>e.tasks.finish(w.token,'success','Complete.',key()),/reorganization_target_size/);
 prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);plan(e,w,m.index);
 const protection=e.store.list('freeze',{actor:w.task,state:'active'});assert.equal(protection.length,1);assert.equal(protection[0].data.revision,e.page(m.index).revision);
 split(f,w);const final=review(e,w);reviewers(e,final);const candidate=structuredClone(e.store.get(final.token)!.data.candidate) as Page[];e.publish(w.token,final.token,key());
 assert.notEqual(final.reviewers![0],r.reviewers![0]);const finalResult=e.tasks.inspectResult(w.token,final.reviewers![0]);assert.equal(finalResult.state,'finished');assert.equal(finalResult.resultDelivery?.status,'delivered');
 e.tasks.finish(w.token,'success','Completed both independently reviewed stages.',key());assert.equal(e.store.list('publication',{parent:w.task}).length,2);
 assert.equal(e.store.get(w.task)!.state,'finished');assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);assert.equal(e.store.list('draft',{actor:w.task,state:'active'}).length,0);
 for(const page of candidate){assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).parent,page.parent);assert.ok(proseLength(page.body)<=4000);}
 const finalText=candidate.map(page=>page.body).join('\n\n');for(let i=0;i<150;i++)assert.equal(finalText.split(`Record ${i}: a retained fictional workshop observation with its own context.`).length-1,1);
 }finally{e.close();}
});

test('source references resolve against the structural draft that was actually delivered',()=>{
 const f=setupLegacy(),{e,m,s}=f;try{
  const source=sourceFixture(e,s.token,'Fictional source','A grounded statement.'),{w,published}=continuationBranch(f);
  assert.equal(e.sourceRead(w.token,source).content,'A grounded statement.');
  const body=published.body+`\n\nA grounded statement.[^1]\n\n[^1]: ${source}`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());const read=e.read(w.token,m.index);assert.equal(read.status,'delivered');assert.equal(e.sourceReadReference(w.token,m.index,'1',read.revision!).source.content,'A grounded statement.');
  assert.equal(e.sourceReadReference(w.token,m.index,'1',read.revision!).source.id,source);
  const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
  assert.throws(()=>e.sourceReadReference(reader.token,m.index,'1'),{code:'reference_unavailable'});
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body+'\n\nThis proposed clarification remains unpublished.'),key());
  assert.throws(()=>e.sourceReadReference(w.token,m.index,'1',read.revision!),{code:'stale_reference'});
  const current=e.read(w.token,m.index);assert.equal(current.status,'delivered');assert.equal(e.sourceReadReference(w.token,m.index,'1',current.revision!).source.id,source);
  assert.deepEqual(e.page(m.index),published);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

test('relocating an existing child preserves identity, incoming doors and retained revisions',()=>{
 const f=setupLegacy(),{e,m}=f;try{const seeded=structuralRoute(f,['Methods']),leaf=seeded.pages[0],before=structuredClone(e.page(leaf));
 const w=auto(f);e.editor.consider(w.token,'Group the method while retaining its familiar direct route and every published observation.',key());prepare(e,w.token,leaf);e.prepareEdit(w.token,leaf);plan(e,w,m.index);e.reorganizationProtect(w.token,[leaf],false,key());e.prepareEdit(w.token,e.store.unit.ordinary.root);const group=e.draft(w.token,null,continuationPage('Practices',`Workshop practices share an explanation.\n\n[[${leaf}]] explains the method.`),key()).page;
 const indexBody=seeded.indexBody.replace(`[[methods]] explains methods.`,`[[${group}]] organizes practical methods.\n\n→ [[${leaf}]] provides the familiar method directly.`);
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',indexBody),key());prepare(e,w.token,leaf);e.prepareEdit(w.token,leaf);e.prepareEdit(w.token,group);const r=review(e,w);reviewers(e,r);const published=e.publish(w.token,r.token,key());assert.equal(e.store.get(leaf)!.data.parent,group);assert.equal(e.store.list('revision',{parent:leaf}).length,2);
 assert.equal(e.page(leaf).body,before.body);assert.equal(e.page(leaf).id,before.id);assert.notEqual(e.page(leaf).revision,before.revision);
 const retained=e.store.list<{page:Page}>('revision',{parent:leaf}).map(record=>record.data.page);assert.ok(retained.some(page=>page.parent===m.index&&page.revision===before.revision&&page.body===before.body));assert.ok(retained.some(page=>page.parent===group&&page.revision===e.page(leaf).revision&&page.body===before.body));
 assert.ok(e.page(m.index).links.some(link=>link.door&&link.target===leaf));assert.ok(e.page(m.index).links.some(link=>!link.door&&link.target===group));assert.ok(proseLength(e.page(m.index).body)>8000);
 for(const record of seeded.records)assert.equal(e.page(m.index).body.split(record).length-1,1);
 assert.equal(e.publicationRead(f.s.token,published.publication).changes.filter(page=>page.page===leaf).length,1);
 for(const task of r.reviewers??[])e.tasks.inspectResult(w.token,task);e.tasks.finish(w.token,'partial','Grouped the method; the original context remains too large.',key());
 const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);
 const blocked=e.read(reader.token,leaf);assert.equal(blocked.status,'withheld');assert.deepEqual(blocked.missing!.map(page=>page.id),[group]);
 assert.equal(e.read(reader.token,group).status,'delivered');assert.equal(e.read(reader.token,leaf).status,'delivered');
 const evidence=e.sourceReadReference(reader.token,leaf,'guide').source;assert.equal(evidence.id,seeded.guideSources[0]);assert.equal(evidence.content,continuationPage('Methods','The workshop retains its methods guidance.'));
 }finally{e.close();}
});

test('the dispatcher sleeps while idle and recovers missed work and a startup resource race',async()=>{
 const {MemoirError}=await import('../src/store.ts');
 const f=setupLegacy(),{e,m}=f;let calls=0,restarted:ReturnType<typeof dispatcher>|undefined;const errors:unknown[]=[],attempts:string[]=[];
 const run=async(task:string)=>{
  calls++;attempts.push(task);assert.equal(e.store.get(task)!.data.role,'editor');
  if(calls===1){e.setResource('simulation',false);queueMicrotask(()=>e.setResource('simulation',true));throw new MemoirError('resource_pause','Fixture startup race.');}
  const s=start(e,task);e.editor.consider(s.token,'Split the oversized workshop records while preserving each observation.',key());plan(e,s,m.index);split(f,s);
  const r=review(e,s);assert.equal(r.reviewers!.length,1);reviewers(e,r);e.publish(s.token,r.token,key());e.tasks.inspectResult(s.token,r.reviewers![0]);e.tasks.finish(s.token,'success','Published the reviewed split after the resource became available.',key());
 };
 const host=dispatcher(e,m.memoir,run,(_,error)=>errors.push(error));
 try{await host.reconcile();await host.idle();await new Promise(r=>setImmediate(r));const counts=[e.store.reads,e.store.writes];await new Promise(r=>setTimeout(r,10));assert.deepEqual([e.store.reads,e.store.writes],counts);assert.equal(calls,0);
  host.dispose();grow(f);await new Promise(r=>setImmediate(r));assert.equal(calls,0);
  restarted=dispatcher(e,m.memoir,run,(_,error)=>errors.push(error));
  await restarted.reconcile();await restarted.idle();await new Promise(r=>setImmediate(r));await restarted.idle();assert.equal(calls,2);assert.deepEqual(errors,[]);
  assert.equal(attempts[0],attempts[1]);const task=e.store.get(attempts[1])!;assert.equal(task.state,'finished');assert.equal(task.data.outcome,'success');assert.equal(e.store.list('publication',{parent:task.id}).length,1);
  assert.ok(proseLength(e.page(m.index).body)<=4000);assert.deepEqual(e.editor.eligibility(m.memoir),{eligible:false,reason:'no_qualifying_activity'});assert.equal(e.store.list('freeze',{actor:task.id,state:'active'}).length,0);assert.equal(e.store.list('child-result',{parent:task.id,state:'pending'}).length,0);
 }finally{restarted?.dispose();host.dispose();e.close();}
});

test('one reviewer shares the writer account but has independent context and restricted authority',()=>{
 const {f,w,old}=reviewerSplitFixture(),{e,m,s}=f;try{
 const revision=e.store.list('revision',{parent:m.index}).find(row=>row.data.page.revision===old.revision)!;
 const publication=e.store.get(revision.data.reason)!,earlier=e.store.get(publication.parent)!;assert.equal(publication.kind,'publication');assert.equal(earlier.data.role,'report');
 const privateNote='PRIVATE reviewer authority canary: the writer considered an unpublished alternative.';e.tasks.scratchpad(w.token,privateNote,key());
 const accounts=e.store.list('account').length,r=review(e,w);assert.equal(r.reviewers!.length,1);assert.equal(e.store.list('account').length,accounts);const reviewTask=e.store.get(r.reviewers![0])!;assert.equal(reviewTask.actor,e.store.get(w.task)!.actor);
 const v=start(e,reviewTask.id);assert.notEqual(v.session,w.session);assert.throws(()=>e.reviewVerdict(w.token,r.token,true,checks,key()),/unavailable/);assert.throws(()=>e.draft(v.token,m.index,markdown('Index','Unauthorized edit.'),key()),/write_authority/);
 assert.ok(e.tasks.inspect(v.token,earlier.id,true).events!.length);assert.throws(()=>e.tasks.inspect(v.token,w.task,true),/unavailable/);
 assert.equal(e.editor.eligibility(m.memoir).eligible,false);prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Investigate whether workshop readers need a separate route for venue setup.'},key());e.unsent.send(s.token,m.memoir,key());
 const editor=e.editor.launch(m.memoir,{},key());assert.ok(editor.task);assert.notEqual(editor.task,w.task);assert.throws(()=>e.tasks.inspect(v.token,editor.task!,true),/unavailable/);
 const packet=e.reviewStage(v.token);assert.ok(!JSON.stringify(packet).includes(privateNote));assert.ok('writerNotes' in packet);assert.equal(packet.writerNotes,'Preserve observations under useful group introductions.');for(const version of ['old','proposed'] as const)for(const p of packet[version])readSnapshot(e,v.token,version,p.id);e.reviewVerdict(v.token,r.token,true,checks,key());
 // An approval is not yet commit-eligible while its reviewer is still running (#762).
 assert.deepEqual([e.tasks.inspectResult(w.token,v.task).reviewFeedback.approved,e.tasks.inspectResult(w.token,v.task).reviewFeedback.commitEligible],[true,false]);
 e.tasks.finish(v.token,'success','Checked the exact replacement.',key());assert.equal(e.tasks.inspectResult(w.token,v.task).reviewFeedback.commitEligible,true);
 assert.throws(()=>e.tasks.start(v.task,key(),key()),/task_not_pending/);
 // A changed candidate needs a fresh reviewer (#528).
 prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.list('draft',{actor:w.task,state:'active'}).find(d=>d.parent===m.index)!.data.body+'\n\nA further qualified explanation.',e.store.get(m.index)!.data.requires),key());
 const next=review(e,w);assert.notEqual(next.reviewers![0],v.task);assert.equal(e.tasks.status(v.task).state,'finished');const fresh=start(e,next.reviewers![0]);assert.throws(()=>e.tasks.inspect(fresh.token,v.task,true),/unavailable/);assert.throws(()=>e.publish(w.token,next.token,key()),/independent_review_required/);
 const nextPacket=e.reviewStage(fresh.token);assert.equal(nextPacket.reviewRound,2);assert.equal(nextPacket.lastReview,true);assert.notEqual(fresh.session,v.session);assert.equal(nextPacket.previousFindings,null);assert.match(nextPacket.previousFindingsNote!,/available to this reviewer task/);assert.ok(!JSON.stringify(nextPacket).includes(privateNote));assert.ok('writerNotes' in nextPacket);assert.equal(nextPacket.writerNotes,'Preserve observations under useful group introductions.');
 assert.throws(()=>e.reviewVerdict(fresh.token,next.token,true,checks,key()),{code:'review_pages_unread'});assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

test('intact correction rounds retain reviewer identity, feedback and exact credit within the two-round bound',async()=>{
 const {f,w,children,reduced,records}=reviewerSplitFixture(),{e,m}=f;
 try{
  const pool=structuredClone(e.store.get(`budget:${m.memoir}`)!),available=e.funding.budgetAvailable(m.memoir);
  const first=review(e,w),v=start(e,first.reviewers![0]),assignment=e.store.get(v.task)!.data.assignment;
  for(const task of [w.task,v.task])for(const field of ['allowance','reserved','estimate','lastSession'])assert.equal(field in e.store.get(task)!.data,false,field);
  assert.deepEqual(e.store.get(`budget:${m.memoir}`),pool);assert.deepEqual(e.funding.budgetAvailable(m.memoir),available);
  const packet=e.reviewStage(v.token);assert.equal(packet.reviewRound,1);assert.equal(packet.lastReview,false);
  for(const version of ['old','proposed'] as const)for(const page of packet[version])readSnapshot(e,v.token,version,page.id);
  const parentWait=e.tasks.childWait(w.token,v.task),rejectKey=key();
  const rejection=e.reviewVerdict(v.token,first.token,false,checks,rejectKey);assert.deepEqual(e.reviewVerdict(v.token,first.token,false,checks,rejectKey),rejection);
  assert.equal(e.store.list('verdict',{parent:v.task}).length,1,'Replayed rejection has one durable verdict.');
  const feedback=await parentWait;assert.equal(feedback.state,'waiting_revision');assert.equal(feedback.reviewFeedback.review,first.token);assert.deepEqual(feedback.reviewFeedback.findings,checks);
  assert.throws(()=>e.tasks.finish(v.token,'success','Requested corrections.',key()),{code:'review_approval_required'});assert.throws(()=>e.funding.beforeCall(v.task),{code:'task_not_running'});
  const corrected=reduced+'\n\nThe groups retain observations, not operating permission.';
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',corrected),key());
  const second=review(e,w);assert.deepEqual(second.reviewers,[v.task]);assert.equal(e.store.get(v.task)!.data.assignment,assignment);assert.equal(e.store.get(v.task)!.data.activeSession,v.session);
  assert.deepEqual(e.store.get(`budget:${m.memoir}`),pool);assert.deepEqual(e.funding.budgetAvailable(m.memoir),available);
  assert.throws(()=>e.reviewVerdict(v.token,first.token,true,checks,key()),{code:'stale_review'});
  assert.throws(()=>e.reviewVerdict(v.token,second.token,true,checks,key()),{code:'stage_not_delivered'});
  const revised=e.reviewStage(v.token);assert.equal(revised.reviewRound,2);assert.equal(revised.lastReview,true);
  assert.equal(revised.previousReview,first.token);assert.deepEqual(revised.previousFindings,checks);assert.equal(revised.previousFindingsNote,undefined);
  assert.deepEqual(revised.reads.map(x=>[x.version,x.id,x.because.relation]),[['proposed',m.index,'comparison']],'Only the changed proposed page needs rereading in this intact context.');
  assert.throws(()=>e.reviewVerdict(v.token,second.token,true,checks,key()),{code:'review_pages_unread'});
  const correction=e.reviewPage(v.token,'proposed',m.index);assert.equal(correction.status,'delivered');assert.equal(correction.markdown,markdown('Index',corrected)+'\n');
  const finalChecks={...checks,preservation:'Retain the observation-versus-permission distinction for future additions.'};
  const final=e.reviewVerdict(v.token,second.token,false,finalChecks,key());assert.equal(final.status,'awaiting_completion');assert.equal(final.lastReview,true);
  assert.throws(()=>review(e,w),{code:'children_unfinished'});
  e.tasks.finish(v.token,'success','Completed both reviews; final correction remains with the writer.',key());
  assert.throws(()=>e.publish(w.token,second.token,key()),{code:'independent_review_required'});
  const finalBody=corrected+'\n\nFuture additions must keep that distinction explicit.';
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',finalBody),key());
  const judged=review(e,w);assert.deepEqual(judged.reviewers,[]);assert.equal(judged.finalJudgment!.review,second.token);assert.equal(judged.finalJudgment!.reviewer,v.task);
  assert.equal(e.store.list('task',{parent:w.task}).length,1);assert.equal(e.store.list('verdict',{parent:v.task}).length,2);
  assert.equal(e.store.get(first.token)!.state,'superseded');assert.equal(e.store.get(second.token)!.state,'superseded');
  const candidate=structuredClone(e.store.get(judged.token)!.data.candidate) as Page[],publishKey=key();
  const published=e.publish(w.token,judged.token,publishKey);assert.deepEqual(e.publish(w.token,judged.token,publishKey),published);
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(published.protectionReleased,1);
  for(const page of candidate){assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).parent,page.parent);}
  assert.equal(e.page(m.index).body,finalBody);assert.deepEqual(children.flatMap(page=>e.page(page).body.split('\n\n').slice(1)),records);
  assert.deepEqual(e.store.get(`budget:${m.memoir}`),pool);assert.equal(e.store.list('usage',{parent:v.task}).length,0);
  e.tasks.inspectResult(w.token,v.task);e.tasks.finish(w.token,'success','Published the corrected stage after two reviews.',key());
  assert.equal(e.store.get(w.task)!.state,'finished');assert.throws(()=>e.tasks.start(v.task,key(),key()),{code:'task_not_pending'});
 }finally{e.close();}
});

function reviewerSplitFixture(){
 const f=setupLegacy(),{e,m}=f;
 const opening='The workshop keeps observations from equipment checks so volunteers can compare planned work with completed tests. Each numbered record is a separate fictional observation, and its number stays with it when the organization changes. A result from one check does not establish the condition of another item or authorize a different use. Readers need the shared distinction between observation and permission before they inspect individual records. The index explains that distinction and introduces the groups below; the detailed records remain available for later comparison rather than being replaced by a summary.';
 const records=Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`);
 const before=opening+'\n\n'+records.join('\n\n');
 const groups=Array.from({length:4},(_,i)=>opening+` This group holds records ${i*40} through ${Math.min(149,(i+1)*40-1)}.`+'\n\n'+records.slice(i*40,(i+1)*40).join('\n\n'));
 try{
  // This local producer serves only the paired continuation witnesses; historical
  // grow/split users retain their own unresolved setup and assertions.
  extendPage(e,m.memoir,m.index,markdown('Index',before));assert.ok(proseLength(e.page(m.index).body)>8000);
  const old=structuredClone(e.page(m.index)),w=auto(f);
  e.editor.consider(w.token,'Preserve every numbered observation while giving the growing index room for later checks.',key());plan(e,w,m.index);
  const children=groups.map((body,i)=>e.draft(w.token,null,markdown(`Records ${i+1}`,body),key()).page);
  const reduced=opening+'\n\n'+children.map((_page,i)=>`[[records-${i+1}]] retains records ${i*40} through ${Math.min(149,(i+1)*40-1)}.`).join('\n');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',reduced),key());
  for(const page of [m.index,...children])e.prepareEdit(w.token,page);
  return {f,w,old,before,groups,records,children,reduced};
 }catch(error){e.close();throw error;}
}

for(const outcome of ['correct','unable'] as const)test(outcome==='correct'
 ?'waiting reviewer can hand off, remain idle through reopen, and read corrections in a fresh context'
 :'a fresh reviewer can return inability after reopen without publishing or inventing approval',()=>{
 const {f,w,old,before,groups,records,children,reduced}=reviewerSplitFixture(),{m}=f;let e=f.e;
 try{
  const first=review(e,w),v=start(e,first.reviewers![0]),packet=e.reviewStage(v.token);
  assert.equal(packet.reviewRound,1);assert.equal(packet.lastReview,false);
  assert.throws(()=>e.reviewVerdict(v.token,first.token,true,checks,key()),{code:'review_pages_unread'});
  // Negative verdicts may reject early. Read everything here deliberately so
  // the successor-credit check cannot pass merely because nobody read it before.
  for(const version of ['old','proposed'] as const)for(const page of packet[version])readSnapshot(e,v.token,version,page.id);
  const firstOld=e.reviewPage(v.token,'old',m.index);assert.equal(firstOld.status,'delivered');assert.equal(firstOld.markdown,markdown('Index',before)+'\n');
  const findings={...checks,preservation:'Explain that the groups retain observations rather than granting operating permission.'};
  assert.equal(e.reviewVerdict(v.token,first.token,false,findings,key()).status,'waiting_revision');
  assert.throws(()=>e.tasks.finish(v.token,'success','Requested corrections.',key()),{code:'review_approval_required'});
  const scratchpad='All original and proposed records were compared; the group introductions need a clearer observation-versus-permission qualification.';
  const handoff='Inspect the corrected proposal, reread its old and proposed paths in the fresh context, and complete the second and final review.';
  e.tasks.scratchpad(v.token,scratchpad,key());
  const firstReview=structuredClone(e.store.get(first.token)!),verdicts=structuredClone(e.store.list('verdict',{parent:v.task}));
  const drafts=structuredClone(e.store.list<Page>('draft',{actor:w.task,state:'active'})),freezes=structuredClone(e.store.list('freeze',{actor:w.task,state:'active'}));
  const snapshots={old:structuredClone(snapshotPages(e.store.db,firstReview.data.snapshots.old)),proposed:structuredClone(snapshotPages(e.store.db,firstReview.data.snapshots.proposed))};
  assert.equal(drafts.length,5);assert.equal(freezes.length,1);
  const handoffKey=key(),handed=e.tasks.handoff(v.token,handoff,handoffKey);assert.deepEqual(e.tasks.handoff(v.token,handoff,handoffKey),handed);
  assert.equal(handed.status,'waiting_revision');assert.equal(e.store.get(v.task)!.data.activeSession,null);
  const task=structuredClone(e.store.get(v.task)!);
  const assertWaiting=()=>{
   assert.equal(e.tasks.status(v.task).state,'waiting_revision');assert.ok(!e.tasks.runnable().includes(v.task));
   assert.throws(()=>e.tasks.start(v.task,key(),key()),{code:'task_not_pending'});
   assert.throws(()=>e.funding.beforeCall(v.task),{code:'task_not_running'});
   assert.deepEqual(e.store.get(v.task),task);assert.deepEqual(e.store.get(first.token),firstReview);
   assert.deepEqual(e.store.list('verdict',{parent:v.task}),verdicts);
   assert.deepEqual(e.store.list('draft',{actor:w.task,state:'active'}),drafts);assert.deepEqual(e.store.list('freeze',{actor:w.task,state:'active'}),freezes);
   assert.deepEqual(snapshotPages(e.store.db,firstReview.data.snapshots.old),snapshots.old);assert.deepEqual(snapshotPages(e.store.db,firstReview.data.snapshots.proposed),snapshots.proposed);
   assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  };
  assertWaiting();e.close();e=new Engine(f.path,undefined,{unit:f.unit});f.e=e;
  assert.deepEqual(e.store.unit,f.unit);assertWaiting();
  assert.throws(()=>e.reviewStage(v.token),{code:'unavailable'});assert.throws(()=>e.reviewPage(v.token,'old',m.index),{code:'unavailable'});
  const corrected=reduced+'\n\nThese groups retain observations; they do not grant operating permission.';
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',corrected),key());
  assert.equal(e.tasks.status(v.task).state,'waiting_revision','A draft alone does not wake a reviewer.');
  const second=review(e,w);assert.notEqual(second.token,first.token);assert.deepEqual(second.reviewers,[v.task]);
  assert.equal(e.tasks.status(v.task).state,'pending');assert.ok(e.tasks.runnable().includes(v.task));assert.equal(e.store.get(v.task)!.data.activeSession,null);
  assert.equal(e.store.get(v.task)!.data.assignment,task.data.assignment);assert.equal(e.store.get(w.task)!.data.publicationReview.round,2);
  assert.throws(()=>e.reviewVerdict(v.token,second.token,true,checks,key()),{code:'unavailable'});
  const successor=e.tasks.start(v.task,key(),key());assert.notEqual(successor.session,v.session);assert.equal(e.session(successor.token).data.task,v.task);
  assert.equal(successor.scratchpad,scratchpad);assert.equal(e.store.get(v.task)!.data.handoff,handoff);
  assert.throws(()=>e.reviewStage(successor.token),{code:'system_preparation'});
  prepare(e,successor.token,successor.entry);for(const page of successor.required)prepare(e,successor.token,page);
  assert.throws(()=>e.reviewVerdict(successor.token,second.token,true,checks,key()),{code:'stage_not_delivered'});
  const p=e.reviewStage(successor.token);assert.equal(p.reviewRound,2);assert.equal(p.lastReview,true);
  assert.equal(p.previousReview,first.token);assert.deepEqual(p.previousFindings,findings);
  const owed=(version:string)=>p.reads.filter(x=>x.version===version).map(x=>x.id);
  assert.deepEqual(owed('old'),[m.index]);assert.deepEqual(new Set(owed('proposed')),new Set([m.index,...children]));
  assert.throws(()=>e.reviewVerdict(successor.token,second.token,true,checks,key()),{code:'review_pages_unread'});
  assert.equal(e.store.list('verdict',{parent:v.task}).length,1);
  if(outcome==='unable'){
   e.tasks.finish(successor.token,'unable','Cannot complete this review after the fresh-session inspection.',key());
   assert.equal(e.store.get(v.task)!.data.outcome,'unable');assert.equal(e.store.list('verdict',{parent:v.task}).length,1);
   assert.throws(()=>e.publish(w.token,second.token,key()),{code:'independent_review_required'});
   e.reorganizationAbandon(w.token,'Unable to complete checking.',key());
   assert.deepEqual(e.page(m.index),old);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
   assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);
   assert.equal(e.store.list('draft',{actor:w.task,state:'abandoned'}).length,5);
   e.tasks.inspectResult(w.token,v.task);prepare(e,w.token,m.index);e.tasks.finish(w.token,'unable','Unpublished work retained.',key());
   assert.equal(e.store.get(w.task)!.data.outcome,'unable');return;
  }
  // The proposed child needs its own proposed parent, even though the previous
  // reviewer saw both. Old/proposed snapshot credit remains context-local.
  const withheld=e.reviewPage(successor.token,'proposed',children[0]);assert.equal(withheld.status,'withheld');
  assert.ok(withheld.missing!.some(page=>page.id===m.index));
  for(const version of ['old','proposed'] as const)for(const page of p[version])readSnapshot(e,successor.token,version,page.id);
  const original=e.reviewPage(successor.token,'old',m.index);assert.equal(original.status,'delivered');assert.equal(original.markdown,markdown('Index',before)+'\n');
  for(const [page,title,body] of [[m.index,'Index',corrected],...children.map((page,i)=>[page,`Records ${i+1}`,groups[i]])]){
   const proposed=e.reviewPage(successor.token,'proposed',page);assert.equal(proposed.status,'delivered');assert.equal(proposed.markdown,scriptedNames(e,m.memoir,markdown(title,body))+'\n');
  }
  const finalFindings={...checks,preservation:'Keep that qualification explicit for later volunteers as well.'};
  const final=e.reviewVerdict(successor.token,second.token,false,finalFindings,key());assert.equal(final.lastReview,true);assert.equal(final.status,'awaiting_completion');
  assert.equal(e.tasks.status(v.task).state,'running');
  assert.throws(()=>review(e,w),{code:'children_unfinished'});
  const completion='Completed the second and final comparison; the writer must retain the qualification for later volunteers.';
  e.tasks.finish(successor.token,'success',completion,key());assert.equal(e.store.get(v.task)!.state,'finished');
  assert.throws(()=>e.publish(w.token,second.token,key()),{code:'independent_review_required'});
  const finalBody=corrected+'\n\nLater volunteers must keep that distinction when adding new observations.';
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',finalBody),key());
  const judged=review(e,w);assert.deepEqual(judged.reviewers,[]);assert.equal(judged.finalJudgment!.review,second.token);assert.equal(judged.finalJudgment!.reviewer,v.task);
  assert.equal(e.store.list('task',{parent:w.task}).length,1);assert.equal(e.store.list('verdict',{parent:v.task}).length,2);
  assert.deepEqual(e.store.get(`verdict:${v.task}:${second.token}`)!.data.findings,finalFindings);
  const candidate=structuredClone(e.store.get(judged.token)!.data.candidate) as Page[];
  const publishKey=key(),pub=e.publish(w.token,judged.token,publishKey);assert.deepEqual(e.publish(w.token,judged.token,publishKey),pub);
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(pub.protectionReleased,1);assert.equal(pub.protectionHeld,0);
  for(const page of candidate){assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).parent,page.parent);}
  assert.equal(e.page(m.index).body,finalBody);assert.deepEqual(children.flatMap(page=>e.page(page).body.split('\n\n').slice(1)),records);
  assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);
  assert.throws(()=>e.tasks.finish(w.token,'success','Published after two reviews.',key()),{code:'child_results_unread'});
  const result=e.tasks.inspectResult(w.token,v.task);assert.equal(result.resultDelivery?.status,'delivered');
  e.tasks.finish(w.token,'success','Published after two reviews.',key());assert.equal(e.store.get(w.task)!.state,'finished');
  assert.throws(()=>e.tasks.start(v.task,key(),key()),{code:'task_not_pending'});
 }finally{e.close();}
});

test('a reviewer reports what it notices outside the stage to the reviewed memoir as a report batch (#996)',async()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const w=auto(f);plan(e,w,m.index);split(f,w);const r=review(e,w),v=start(e,r.reviewers![0]);
  const call=async(name:string,args:object)=>JSON.parse(((await workerTools(e,v.token,'reviewer').find(t=>t.name===name)!.execute(key(),args as any)).content[0] as {type:'text';text:string}).text);
  const report=workerTools(e,v.token,'reviewer').find(t=>t.name==='contribute')!;
  assert.doesNotMatch(report.description,/draft/);assert.deepEqual(Object.keys((report.parameters as any).properties),['text','pages']);
  assert.deepEqual(await call('contribute',{text:'The index introduction does not say where workshop tools are recorded.',pages:['index']}),{item:1});
  // Rejection suspends the context: the report goes now, so abandoning the stage cannot lose it.
  e.reviewStage(v.token);const verdict=e.reviewVerdict(v.token,r.token,false,checks,key());
  assert.equal(verdict.sent!.batches.length,1);const batch=e.store.get(verdict.sent!.batches[0].batch)!;
  assert.deepEqual([batch.kind,batch.memoir,batch.data.kind,batch.data.items.map((i:any)=>i.text)],['batch',m.memoir,'report',['The index introduction does not say where workshop tools are recorded.']]);
  assert.deepEqual(batch.data.items[0].pages.map((p:any)=>p.page),[m.index]);
  e.reorganizationAbandon(w.token,'Cannot safely repair the proposal.',key());assert.equal(e.store.get(batch.id)!.state,'pending');
  assert.throws(()=>e.unsent.add(v.token,'other',{kind:'report',text:'Elsewhere.'},key()));
 }finally{e.close();}
});
test('an approving reviewer\'s report goes with its finish, like a scribe\'s (#996)',()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const w2=auto(f);plan(e,w2,m.index);split(f,w2);const r2=review(e,w2),v2=start(e,r2.reviewers![0]);
  const packet=e.reviewStage(v2.token);for(const version of ['old','proposed'] as const)for(const p of packet[version])readSnapshot(e,v2.token,version,p.id);
  e.unsent.add(v2.token,m.memoir,{kind:'report',text:'Records need a dated introduction.'},key());
  assert.equal(e.reviewVerdict(v2.token,r2.token,true,checks,key()).sent,undefined);
  const done=e.tasks.finish(v2.token,'success','No defect found in this fictional stage.',key());
  assert.equal(e.store.get(done.sent!.batches[0].batch)!.data.kind,'report');
 }finally{e.close();}
});

test('abandonment closes a reviewer waiting for corrections without inventing its completion or approval',()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const published=structuredClone(e.page(m.index)),w=auto(f);plan(e,w,m.index);split(f,w);const r=review(e,w),v=start(e,r.reviewers![0]);assert.throws(()=>e.reorganizationAbandon(w.token,'Too soon.',key()),/children_unfinished/);e.reviewStage(v.token);e.reviewVerdict(v.token,r.token,false,checks,key());e.reorganizationAbandon(w.token,'Cannot safely repair the proposal.',key());assert.equal(e.tasks.status(v.task).state,'stopped');assert.equal(e.store.get(v.task)!.data.completion,null);assert.equal(e.store.list('verdict',{parent:v.task})[0].data.approved,false);assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);assert.deepEqual(e.page(m.index),published);assert.equal(e.store.list('publication',{parent:w.task}).length,0);prepare(e,w.token,m.index);assert.throws(()=>e.tasks.finish(w.token,'unable','No safe replacement.',key()),{code:'child_results_unread'});const result=e.tasks.inspectResult(w.token,v.task);assert.equal(result.state,'stopped');assert.equal(result.resultDelivery?.status,'delivered');e.tasks.finish(w.token,'unable','No safe replacement.',key());assert.throws(()=>e.tasks.start(v.task,key(),key()),/task_not_pending/);
 }finally{e.close();}
});


test('correction credit carry ignores unread connected recommendations',()=>{
 const f=setupLegacy(),{e,m}=f;try{
 const b=connectedFixture(f);seedRequires(e,b.index,[b.child]);
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body='Preserved fictional observations. '.repeat(300);
 e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',body),key());const sr=e.review(seed.token,'Seed','Fixture.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
 const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.tasks.scratchpad(w.token,'Check and reorganize only the local index.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body+'\n\nProposed clarification.'),key());const first=e.review(w.token,'Clarify A','No change to B.',[],key());const reviewer=first.reviewers![0];const v=e.tasks.start(reviewer,key(),key());prepare(e,v.token,v.entry);e.reviewStage(v.token);e.reviewPage(v.token,'old',m.index);e.reviewPage(v.token,'proposed',m.index);e.reviewVerdict(v.token,first.token,false,checks,key());
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body+'\n\nQualified clarification.'),key());
 const second=e.review(w.token,'Clarify A carefully','No change to B.',[],key());assert.deepEqual(second.reviewers,first.reviewers);
 }finally{e.close();}
});

/** Two independent local branches in one native unit: the stage edits Records,
 * while Preparation supplies explicitly consulted context. No same-Store foreign
 * runtime or implicit cross-unit access is involved. */
function connectedFixture(f:Fixture){
 const {e,m}=f,home=m.index;
 const preparationOpening='Workshop preparation explains how volunteers relate a proposed equipment check to the conditions under which it will be performed. The same written procedure can yield different observations when the setup changes, so a reader must keep the setting and the limits of each result beside its interpretation. This branch supplies that context independently of the numbered records being reorganized. Its notes can inform a comparison without becoming another record or granting permission to operate equipment. Later changes to this explanation may require an editor who relied on it to reconsider a proposal.';
 const notesOpening='Independent workshop notes preserve contextual questions that are useful when comparing equipment observations across sessions. They are not a substitute for the record of a completed check and do not establish a result merely because somebody consulted them. A volunteer can use a note to identify what else needs investigation while keeping an unresolved possibility distinct from a supported conclusion. These notes belong beneath preparation because that route explains how conditions affect interpretation. They remain a separate subject from the numbered records and may change while an editor reorganizes those records.';
 const homeOpening='Workshop knowledge helps volunteers interpret equipment observations without confusing plans, completed checks and operating permission. The numbered records retain individual observations, while the preparation branch explains the circumstances under which those observations can be compared. Each branch has its own purpose and can change independently, so a reader follows the route relevant to the current task and keeps uncertainty attached to the claim it qualifies. This home page explains how the two areas fit together. It does not turn a useful recommendation into required reading or infer that an unrecorded check succeeded.';
 // Synthetic fixture separates the stage target from the unit root before any actor starts.
 const root=e.store.get<Page>(home)!;root.data={...root.data,title:'Home',name:'home'};root.data.revision=contentRevision(root.data);e.store.put(root);e.store.put(row('revision',id('rev'),m.memoir,{page:root.data,reason:'native-fixture-home'},'',home));
 const w=worker(e,m.memoir);prepare(e,w.token,home);e.prepareEdit(w.token,home);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const records=e.draft(w.token,null,markdown('Index',workshopOpening),key()).page;
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const index=e.draft(w.token,null,markdown('Preparation',preparationOpening),key()).page;
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,markdown('Independent notes',notesOpening),key()).page;
 e.prepareEdit(w.token,index);e.draft(w.token,index,markdown('Preparation',preparationOpening+`

[[${child}]] explains independent notes.`),key());
 e.prepareEdit(w.token,home);e.draft(w.token,home,markdown('Home',homeOpening+`

[[${records}]] keeps records.
[[${index}]] supplies preparation.`),key());
 for(const page of [home,records,index,child])e.prepareEdit(w.token,page);
 const r=e.review(w.token,'Create independent branches','Retain current native preparation and an independent stage target.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved fictional branches.',key());
 m.index=records;seedRequires(e,records,[index]);return {memoir:m.memoir,index,child};
}
function approvedSplit(f:Fixture,consulted:string[]=[]){grow(f);const w=auto(f,consulted);plan(f.e,w,f.m.index);split(f,w);const r=review(f.e,w);reviewers(f.e,r);return {w,r};}
function editPublished(e:Engine,memoir:string,page:string,body:string){const w=worker(e,memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,markdown(e.store.get(page)!.data.title,body,e.store.get(page)!.data.requires),key());const r=e.review(w.token,'Update fictional memory','Retain a concurrent fictional change.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved fictional change.',key());}

for(const change of ['preparation','same-memoir','reviewer-consulted'] as const)test(`structural approval ${['new-incoming','cycle','duplicate-name'].includes(change)?'ignores unrelated':'refuses relevant'} ${change} changes`,()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const connected=connectedFixture(f);grow(f);const w=auto(f,[connected.index]);plan(e,w,m.index);split(f,w);const r=review(e,w);
  if(change==='reviewer-consulted'){
   const v=start(e,r.reviewers![0]);readSnapshot(e,v.token,'old',connected.child);
  }
  reviewers(e,r);
  if(change==='preparation')editPublished(e,connected.memoir,connected.index,e.store.get(connected.index)!.data.body+'\n\nChanged preparation qualifies the observations.');
  if(change==='reviewer-consulted')editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nAn inspected independent page changes after approval.');
  if(change==='same-memoir'){
   // Fictional host mutation exercises a new local page outside the frozen set.
   const p=e.store.get(connected.child)!;p.id='fictional_new_local';p.memoir=m.memoir;p.data={...p.data,id:p.id,memoir:m.memoir,title:'New local',name:'new-local',parent:m.index,requires:[m.index]};p.data.revision=contentRevision(p.data);e.store.put(p);
  }
  const before=e.store.list('publication',{parent:w.task}).length;
  if(['new-incoming','cycle','duplicate-name'].includes(change)){
   assert.equal(e.publish(w.token,r.token,key()).status,'published');assert.equal(e.store.list('publication',{parent:w.task}).length,before+1);
  }else{
   assert.throws(()=>e.publish(w.token,r.token,key()),change==='same-memoir'?/unplaced_page/:/stale_review|system_preparation|task_preparation|unavailable_preparation/);
   assert.equal(e.store.list('publication',{parent:w.task}).length,before);assert.equal(e.store.get(r.token)!.state,'active');assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,1);
  }
 }finally{e.close();}
});

test('a structural review from an earlier build cannot publish (D-521)',()=>{
 const f=setupLegacy(),{e}=f;try{const {w,r}=approvedSplit(f),record=e.store.get(r.token)!;delete record.data.dependencyScope;e.store.put(record);
  assert.throws(()=>e.publish(w.token,r.token,key()),/stale_review.*earlier Memoir version/);
 }finally{e.close();}
});

test('same-memoir unrelated publication and new-page creation preserve a reviewed local stage',()=>{
 const f=setupLegacy(),{e,m}=f;const branchOpening='Independent workshop guidance concerns organizational questions outside the numbered equipment observations. Keeping those subjects in a separate branch lets a reader investigate one issue without assuming that it changes the interpretation of every recorded check. The branch can receive new detail while the equipment records are being reorganized, provided its own canonical path remains coherent. Its notes do not grant operating permission or settle an unresolved equipment result. Readers use the introductions here to find the particular organizational detail they need and keep each qualification with the subject it describes.',detailOpening='Independent workshop detail records a fictional organizational observation that remains useful on its own subject. It supplies context for a local question without changing the equipment checks collected elsewhere in the memoir. A later qualification can clarify this note while preserving the original distinction between an observation and a decision to act. Readers should interpret the detail through its independent parent and the workshop introduction, rather than treating its update as evidence that unrelated records have changed. New information in this branch belongs beside the subject it qualifies and does not silently replace another branch.';try{
  const first=worker(e,m.memoir);prepare(e,first.token,m.index);e.prepareEdit(first.token,m.index);
  e.prepareEdit(first.token,e.store.unit.ordinary.root);const target=e.draft(first.token,null,markdown('Records',workshopOpening),key());
  e.prepareEdit(first.token,e.store.unit.ordinary.root);const sibling=e.draft(first.token,null,markdown('Independent branch',branchOpening),key());
  e.prepareEdit(first.token,e.store.unit.ordinary.root);const leaf=e.draft(first.token,null,markdown('Independent detail',detailOpening),key());
  e.prepareEdit(first.token,sibling.page);e.draft(first.token,sibling.page,markdown('Independent branch',branchOpening+`\n\n[[${leaf.page}]] explains detail.`),key());
  e.prepareEdit(first.token,m.index);e.draft(first.token,m.index,markdown('Index',workshopOpening+`\n\nWorkshop pages cover distinct subjects.\n\n[[${target.page}]] contains records.\n[[${sibling.page}]] contains independent guidance.`),key());
  for(const page of [m.index,target.page,sibling.page,leaf.page])e.prepareEdit(first.token,page);const initial=e.review(first.token,'Create independent branches','Retain fictional records and other guidance.',[],key());e.publish(first.token,initial.token,key());e.tasks.finish(first.token,'success','Saved fixture.',key());
  extendPage(e,m.memoir,target.page,markdown('Records',workshopOpening+'\n\n'+Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`).join('\n\n')));
  const w=auto(f);plan(e,w,target.page);split({...f,m:{...m,index:target.page}},w);const r=review(e,w);reviewers(e,r);
  assert.ok(!e.store.get(r.token)!.data.revisions.some(([id]:string[])=>id===sibling.page||id===leaf.page));
  const candidate=structuredClone(e.store.get(r.token)!.data.candidate) as Page[],unrelatedBody=e.page(leaf.page).body+'\n\nConcurrent unrelated detail remains useful.',addedBody=detailOpening+'\n\nNew fictional information concerns this separate branch.';let addedPage='';
  const second=new Engine(f.path,undefined,{unit:f.unit});try{
   editPublished(second,m.memoir,leaf.page,unrelatedBody);
   const other=worker(second,m.memoir);prepare(second,other.token,sibling.page);
   second.prepareEdit(other.token,second.store.unit.ordinary.root);const added=second.draft(other.token,null,markdown('New independent detail',addedBody),key());
   addedPage=added.page;second.prepareEdit(other.token,sibling.page);second.draft(other.token,sibling.page,markdown('Independent branch',second.store.get(sibling.page)!.data.body+`\n[[${added.page}]] explains new detail.`),key());
   for(const page of [sibling.page,added.page])second.prepareEdit(other.token,page);const rr=second.review(other.token,'Add unrelated information','A separate branch receives fictional information.',[],key());second.publish(other.token,rr.token,key());second.tasks.finish(other.token,'success','Saved separate work.',key());
  }finally{second.close();}
  const independent=[leaf.page,sibling.page,addedPage].map(page=>structuredClone(e.page(page)));assert.equal(independent[0].body,unrelatedBody);assert.equal(independent[2].body,addedBody);assert.ok(independent[1].links.some(link=>!link.door&&link.target===addedPage));
  assert.equal(e.publish(w.token,r.token,key()).status,'published');assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(e.store.list('freeze',{actor:w.task,state:'active'}).length,0);
  assert.deepEqual([leaf.page,sibling.page,addedPage].map(page=>e.page(page)),independent);
  for(const page of candidate){assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).parent,page.parent);}
 }finally{e.close();}
});

for(const changed of [false,true])test(`writer additional reads after review ${changed?'invalidate when changed':'preserve a stable stage'}`,()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]);
  prepare(e,w.token,connected.child);
  if(changed)editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nWriter consulted this context after requesting independent review.');
  if(changed)assert.throws(()=>e.publish(w.token,r.token,key()),/stale_review/);else assert.equal(e.publish(w.token,r.token,key()).status,'published');
 }finally{e.close();}
});

// Only dependencies changed after approval: the same reviewer rechecks the delta (#528).
function indexEdit(e:Engine,connected:ReturnType<typeof connectedFixture>,...lines:string[]){editPublished(e,connected.memoir,connected.index,[e.page(connected.index).body.split('\n\n')[0]+`\n\n[[${connected.child}]] explains independent notes.`,...lines].join('\n\n'));}
// The writer rereads its consulted context before comparing a changed dependency.
function staleRefusal(e:Engine,w:ReturnType<typeof start>,token:string,connected?:ReturnType<typeof connectedFixture>){if(connected)prepare(e,w.token,connected.index);try{e.publish(w.token,token,key());}catch(error){return JSON.parse((error as Error).message);}assert.fail('publication was not refused');}
// The actor reads stage requirements and explicitly investigates each named delta.
// Recommendations no longer preload those separate comparison pages.
function assess(e:Engine,r:ReturnType<typeof review>,approved=true,during=()=>{}){const task=r.reviewers![0],v=e.store.get(task)!.data.activeSession?admissions.get(task):start(e,task),packet=e.reviewStage(v.token);
 for(const {version,page} of packet.reads)assert.equal(e.reviewPage(v.token,version,page).status,'delivered');
 for(const changed of packet.dependencyDelta?.changed??[])readSnapshot(e,v.token,'proposed',changed.page);
 during();e.reviewVerdict(v.token,r.token,approved,checks,key());if(approved)e.tasks.finish(v.token,'success','Checked the stage and its changed dependencies.',key());return packet;}
for(const verdict of ['confirm','withdraw'] as const)test(`an unrelated index edit after approval offers the same reviewer a delta recheck, which ${verdict==='confirm'?'confirms and publishes':'withdraws and blocks publication'} (#528)`,()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]),reviewer=r.reviewers![0];
  assert.equal(e.tasks.status(reviewer).state,'approved');
  indexEdit(e,connected,'A new unrelated status line.');
  assert.equal(staleRefusal(e,w,r.token,connected).error,'stale_review');
  const next=review(e,w);assert.deepEqual(next.reviewers,[reviewer]);assert.equal(e.store.list('task',{parent:w.task}).length,1);assert.equal(e.tasks.status(reviewer).state,'running');
  assert.throws(()=>e.publish(w.token,next.token,key()),/independent_review_required/);
  const packet=assess(e,next,verdict==='confirm'),d=packet.dependencyDelta;assert.equal(packet.reviewRound,2);assert.equal(packet.lastReview,true);assert.equal(d.previousReview,r.token);
  const change=d.changed.find((c:any)=>c.page===connected.index);assert.equal(change.change,'edited');assert.deepEqual(change.changedParagraphs.changes,[{new:'A new unrelated status line.'}]);
  // The recheck is bounded: only the changed dependency's text is delivered again.
  const delivered=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='review_page_delivered'").all(reviewer).map(ev=>JSON.parse(String(ev.data))).filter(ev=>ev.review===next.token&&ev.status==='delivered').map(ev=>ev.page);
  assert.deepEqual(delivered,[connected.index]);
  if(verdict==='confirm'){assert.equal(e.publish(w.token,next.token,key()).status,'published');assert.equal(e.tasks.status(reviewer).state,'finished');}
  else{
   // The second verdict is final: it waits for completion, not another correction round.
   assert.equal(e.tasks.status(reviewer).state,'running');assert.throws(()=>e.publish(w.token,next.token,key()),/independent_review_required/);
   assert.equal(e.store.get(`verdict:${reviewer}:${next.token}`)!.data.approved,false);assert.throws(()=>review(e,w),{code:'children_unfinished'});
   e.tasks.finish(admissions.get(reviewer).token,'success','Completed the final review with the dependency concern retained.',key());assert.equal(e.tasks.status(reviewer).state,'finished');
   assert.throws(()=>e.publish(w.token,next.token,key()),{code:'independent_review_required'});
   const judged=review(e,w);assert.deepEqual(judged.reviewers,[]);assert.equal(judged.finalJudgment!.review,next.token);assert.equal(judged.finalJudgment!.reviewer,reviewer);
   assert.equal(e.store.list('verdict',{parent:reviewer}).length,2);
   const candidate=structuredClone(e.store.get(judged.token)!.data.candidate) as Page[];
   const published=e.publish(w.token,judged.token,key());assert.equal(published.status,'published');assert.equal(e.store.list('publication',{parent:w.task}).length,1);
   for(const page of candidate){assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).parent,page.parent);}
  }
  assert.equal(e.store.list('task',{parent:w.task}).length,1);
 }finally{e.close();}
});

// Nothing the reviewer examined changed: its approval stands for the new review record.
test('an identical candidate reviewed again with nothing changed keeps its approval without a reviewer or a round',()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]),reviewer=r.reviewers![0];
  assert.equal(e.tasks.status(reviewer).state,'approved');assert.equal(e.store.get(r.token)!.data.reviewRound,1);
  // The writer reads a further unchanged page, as after a private-context refusal, then asks again.
  prepare(e,w.token,connected.child);
  const next=review(e,w);assert.notEqual(next.token,r.token);assert.deepEqual(next.reviewers,[reviewer]);
  assert.deepEqual({review:next.approvalCarried!.review,reviewer:next.approvalCarried!.reviewer},{review:r.token,reviewer});assert.equal(next.reviewerWaits,undefined);
  assert.equal(next.reviewRound,1);assert.equal(next.lastReview,false);assert.equal(e.tasks.status(reviewer).state,'approved');
  assert.equal(e.store.get(r.token)!.state,'superseded');assert.equal(e.store.get(next.token)!.data.dependencyDelta,undefined);
  const carried=e.store.get(`verdict:${reviewer}:${next.token}`)!.data;assert.equal(carried.approved,true);assert.equal(carried.carriedFrom,r.token);assert.equal(carried.review,next.token);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='approval_carried'").get(reviewer)!.n,1);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='dependency_delta'").get(reviewer)!.n,0);
  assert.equal(e.store.list('task',{parent:w.task}).length,1);assert.throws(()=>e.publish(w.token,r.token,key()),/stale_review/);
  // A second identical request carries again; the one round used so far is still the only one.
  const again=review(e,w);assert.equal(again.approvalCarried!.review,next.token);assert.equal(e.tasks.owned(e.session(w.token)).data.publicationReview!.round,1);
  // A real dependency change afterwards still gets the same reviewer's recheck, as round two.
  indexEdit(e,connected,'A new unrelated status line.');assert.equal(staleRefusal(e,w,again.token,connected).error,'stale_review');
  const changed=review(e,w);assert.equal(changed.approvalCarried,undefined);assert.deepEqual(changed.reviewers,[reviewer]);assert.equal(e.tasks.status(reviewer).state,'running');
  assert.throws(()=>e.publish(w.token,changed.token,key()),/independent_review_required/);
  const packet=assess(e,changed);assert.equal(packet.reviewRound,2);assert.equal(packet.dependencyDelta.previousReview,again.token);
  assert.deepEqual(packet.dependencyDelta.changed.filter((c:any)=>c.change!=='included').map((c:any)=>[c.page,c.change]),[[connected.index,'edited']]);
  assert.equal(e.publish(w.token,changed.token,key()).status,'published');assert.equal(e.tasks.status(reviewer).state,'finished');
 }finally{e.close();}
});
test('a carried approval publishes the identical candidate',()=>{
 const f=setupLegacy(),{e}=f;try{const {w,r}=approvedSplit(f),reviewer=r.reviewers![0];
  const next=review(e,w);assert.equal(next.approvalCarried!.review,r.token);
  const candidate=structuredClone(e.store.get(next.token)!.data.candidate) as Page[];
  assert.equal(e.publish(w.token,next.token,key()).status,'published');assert.equal(e.tasks.status(reviewer).state,'finished');
  for(const page of candidate)assert.equal(e.page(page.id).body,page.body);
  assert.equal(e.store.list('verdict',{parent:reviewer}).length,2);
 }finally{e.close();}
});
// The reviewer checked the candidate against its stated intent: new words need its eyes.
for(const change of ['explanation','summary'] as const)test(`an identical candidate with a changed ${change} goes back to its reviewer`,()=>{
 const f=setupLegacy(),{e}=f;try{const {w,r}=approvedSplit(f),reviewer=r.reviewers![0];
  const next=e.review(w.token,change==='summary'?'Regroup records':'Organize records',change==='explanation'?'Make each group easier to scan.':'Preserve observations under useful group introductions.',[],key());
  assert.equal(next.approvalCarried,undefined);assert.deepEqual(next.reviewers,[reviewer]);assert.equal(e.tasks.status(reviewer).state,'running');
  assert.equal(e.store.get(`verdict:${reviewer}:${next.token}`),undefined);assert.throws(()=>e.publish(w.token,next.token,key()),/independent_review_required/);
  assert.ok(e.store.get(next.token)!.data.dependencyDelta);assert.equal(e.store.get(next.token)!.data.reviewRound,2);
 }finally{e.close();}
});
// A rejected candidate is never carried: only an approving verdict stands.
test('an identical candidate after a rejection is not carried',()=>{
 const f=setupLegacy(),{e,m}=f;try{grow(f);const w=auto(f);plan(e,w,m.index);split(f,w);const r=review(e,w);reviewers(e,r,false);
  const reviewer=r.reviewers![0];assert.equal(e.tasks.status(reviewer).state,'waiting_revision');
  const next=review(e,w);assert.equal(next.approvalCarried,undefined);assert.deepEqual(next.reviewers,[reviewer]);assert.equal(e.store.get(`verdict:${reviewer}:${next.token}`),undefined);
 }finally{e.close();}
});

test('a changed candidate after approval still needs a fresh reviewer of the whole stage (#528)',()=>{
 const f=setupLegacy(),{e,m}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]),reviewer=r.reviewers![0];
  indexEdit(e,connected,'A new unrelated status line.');
  prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.list('draft',{actor:w.task,state:'active'}).find(d=>d.parent===m.index)!.data.body+'\n\nA corrected introduction.',e.store.get(m.index)!.data.requires),key());
  const next=review(e,w),fresh=next.reviewers![0];assert.notEqual(fresh,reviewer);assert.equal(e.tasks.status(reviewer).state,'finished');
  const packet=assess(e,next);assert.equal(packet.dependencyDelta,undefined);assert.equal(packet.reads.filter(x=>x.version==='proposed'&&x.because.relation==='comparison').length,5);
  assert.equal(e.publish(w.token,next.token,key()).status,'published');
 }finally{e.close();}
});

test('an approving reviewer that cannot resume is released and a fresh reviewer follows (#528)',()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]),reviewer=r.reviewers![0];
  // The durable runner releases an approving reviewer whose context lacks room for a recheck.
  e.tasks.releaseApproved(reviewer);assert.equal(e.tasks.status(reviewer).state,'finished');
  indexEdit(e,connected,'A new unrelated status line.');assert.equal(staleRefusal(e,w,r.token,connected).error,'stale_review');
  const next=review(e,w),fresh=next.reviewers![0];assert.notEqual(fresh,reviewer);
  assert.equal(assess(e,next).dependencyDelta,undefined);
  assert.equal(e.publish(w.token,next.token,key()).status,'published');
 }finally{e.close();}
});

test('dependency changes during and after the final review require current validation without a third reviewer (#528)',()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]),reviewer=r.reviewers![0];
  indexEdit(e,connected,'A first unrelated status line.');staleRefusal(e,w,r.token,connected);
  const second=review(e,w);assert.deepEqual(second.reviewers,[reviewer]);
  const secondPacket=assess(e,second,true,()=>{indexEdit(e,connected,'A first unrelated status line.','A second unrelated status line.');
   // The writer waits for the running recheck before reviewing again.
   prepare(e,w.token,connected.index);assert.throws(()=>review(e,w),/children_unfinished/);});
  assert.equal(secondPacket.reviewRound,2);assert.equal(secondPacket.lastReview,true);assert.equal(secondPacket.dependencyDelta.previousReview,r.token);
  assert.deepEqual(secondPacket.dependencyDelta.changed.find((change:any)=>change.page===connected.index).changedParagraphs.changes,[{new:'A first unrelated status line.'}]);
  // That approval saw only the first change: publication refuses it.
  assert.deepEqual(staleRefusal(e,w,second.token,connected).changed.map((c:any)=>[c.page,c.change]),[[connected.index,'edited']]);
  const third=review(e,w);assert.deepEqual(third.reviewers,[]);assert.equal(e.store.list('task',{parent:w.task}).length,1);
  assert.equal(third.finalJudgment!.review,second.token);assert.equal(third.finalJudgment!.reviewer,reviewer);assert.equal(e.tasks.status(reviewer).state,'finished');assert.equal(e.store.list('verdict',{parent:reviewer}).length,2);
  assert.equal(e.store.get(second.token)!.state,'superseded');assert.throws(()=>e.publish(w.token,second.token,key()),/stale_review/);
  const dependency=snapshotPages(e.store.db,e.store.get(third.token)!.data.snapshots.proposed).find(page=>page.id===connected.index)!;
  assert.equal(dependency.revision,e.page(connected.index).revision);assert.equal(dependency.body,e.page(connected.index).body);
  for(const line of ['A first unrelated status line.','A second unrelated status line.'])assert.equal(dependency.body.split(line).length-1,1);
  // The review cap does not make later dependency changes safe to publish.
  indexEdit(e,connected,'A first unrelated status line.','A second unrelated status line.','A final qualification remains necessary.');
  assert.deepEqual(staleRefusal(e,w,third.token,connected).changed.map((change:any)=>[change.page,change.change]),[[connected.index,'edited']]);
  assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  const current=review(e,w);assert.deepEqual(current.reviewers,[]);assert.equal(current.finalJudgment!.review,second.token);assert.equal(current.finalJudgment!.reviewer,reviewer);assert.equal(e.store.list('task',{parent:w.task}).length,1);
  const currentDependency=snapshotPages(e.store.db,e.store.get(current.token)!.data.snapshots.proposed).find(page=>page.id===connected.index)!;
  assert.equal(currentDependency.revision,e.page(connected.index).revision);assert.equal(currentDependency.body,e.page(connected.index).body);
  for(const line of ['A first unrelated status line.','A second unrelated status line.','A final qualification remains necessary.'])assert.equal(currentDependency.body.split(line).length-1,1);
  const candidate=structuredClone(e.store.get(current.token)!.data.candidate) as Page[],op=key(),published=e.publish(w.token,current.token,op);
  assert.deepEqual(e.publish(w.token,current.token,op),published);assert.equal(published.status,'published');assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  for(const page of candidate){assert.equal(e.page(page.id).body,page.body);assert.equal(e.page(page.id).revision,page.revision);assert.equal(e.page(page.id).parent,page.parent);}

 }finally{e.close();}
});

test('a delta recheck includes a page only the reviewer read (#528)',()=>{
 const f=setupLegacy(),{e,m}=f;try{const connected=connectedFixture(f);grow(f);const w=auto(f,[connected.index]);plan(e,w,m.index);split(f,w);
  const r=review(e,w),v=start(e,r.reviewers![0]);prepare(e,v.token,connected.child);assess(e,r);
  editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nIndependent workshop notes remain useful, with a later fictional detail.');
  assert.equal(staleRefusal(e,w,r.token).error,'stale_review');
  const next=review(e,w);assert.deepEqual(next.reviewers,[v.task]);
  const change=assess(e,next).dependencyDelta.changed.find((c:any)=>c.page===connected.child);
  assert.deepEqual(change.because,[{relation:'reviewer read'}]);assert.equal(change.changedParagraphs.changes.length,1);
  assert.equal(e.publish(w.token,next.token,key()).status,'published');
 }finally{e.close();}
});

test('a published base the writer read after review is part of its context (#109)',()=>{
 const f=setupLegacy(),{e}=f;try{const connected=connectedFixture(f),{w,r}=approvedSplit(f,[connected.index]);
  prepare(e,w.token,connected.index);assert.equal(e.baseRead(w.token,connected.child).status,'delivered');
  editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nWriter consulted this published base after requesting independent review.');
  const refusal=JSON.parse((()=>{try{e.publish(w.token,r.token,key());}catch(error){return (error as Error).message;}return '{}';})());
  assert.equal(refusal.error,'stale_review');assert.deepEqual(refusal.changed,[{page:connected.child,title:'Independent notes',change:'edited',because:[{relation:'read'}]}]);
 }finally{e.close();}
});

for(const changed of [false,true])test(`correction investigation survives reviewer handoff and ${changed?'refuses changed context':'allows stable context'}`,()=>{
 const f=setupLegacy(),{e,m}=f;try{const connected=connectedFixture(f);grow(f);const w=auto(f,[connected.index]);plan(e,w,m.index);split(f,w);
  const first=review(e,w),v=start(e,first.reviewers![0]);readSnapshot(e,v.token,'old',connected.child);reviewers(e,first,false);
  e.tasks.handoff(v.token,'Checked the connected independent context; continue review after the correction.',key());
  prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.list('draft',{actor:w.task,state:'active'}).find(d=>d.parent===m.index)!.data.body+'\n\nThe corrected introduction retains these observations.',e.store.get(m.index)!.data.requires),key());
  const next=review(e,w);assert.equal(next.reviewers![0],v.task);reviewers(e,next);
  if(changed)editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nEarlier investigation context changes after the corrected stage was approved.');
  if(changed)assert.throws(()=>e.publish(w.token,next.token,key()),/stale_review/);else assert.equal(e.publish(w.token,next.token,key()).status,'published');
 }finally{e.close();}
});

for(const changed of [false,true])test(`writer investigation survives same-task handoff and ${changed?'refuses changed context':'allows stable context'}`,()=>{
 const f=setupLegacy(),{e,m}=f;try{const connected=connectedFixture(f);grow(f);const w=auto(f,[connected.index]);plan(e,w,m.index);
  prepare(e,w.token,connected.child);e.tasks.handoff(w.token,'Checked independent connected context; continue the protected split.',key());
  const next=start(e,w.task);prepare(e,next.token,m.index);split(f,next);const r=review(e,next);reviewers(e,r);
  if(changed)editPublished(e,connected.memoir,connected.child,e.page(connected.child).body+'\n\nPrior writer investigation changes after the successor review was approved.');
  if(changed)assert.throws(()=>e.publish(next.token,r.token,key()),/stale_review/);else assert.equal(e.publish(next.token,r.token,key()).status,'published');
 }finally{e.close();}
});

test('read calls a page reparented only by other drafts derived; draft_read shows it as part of the candidate (#473, #809)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seeded=structuralRoute(f,['Tools','Chisels']),[tools,chisels]=seeded.pages;
  const before=[m.index,tools,chisels].map(page=>structuredClone(e.page(page)));
  const w=auto(f);e.editor.consider(w.token,'Investigate grouping chisels under tools without changing the chisel guidance.',key());prepare(e,w.token,tools);e.prepareEdit(w.token,tools);prepare(e,w.token,chisels);e.prepareEdit(w.token,chisels);plan(e,w,m.index);e.reorganizationProtect(w.token,[tools],false,key());
  // Moving the chisels link from the index to tools reparents chisels without a draft of its own.
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',seeded.indexBody.replace('\n[[chisels]] explains chisels.','')),key());
  e.prepareEdit(w.token,tools);e.draft(w.token,tools,markdown('Tools',e.page(tools).body+`\n\n[[${chisels}]] covers chisels.`),key());
  const derived=e.read(w.token,chisels) as any;
  assert.equal(derived.status,'delivered');assert.equal(derived.derived,true);assert.equal(derived.draft,undefined);
  assert.notEqual(derived.revision,e.store.get(chisels)!.data.revision);assert.deepEqual(derived.publishedBase,{operation:'base_read',arguments:{page:chisels}});
  const preview=e.draftRead(w.token,chisels) as any;
  assert.equal(preview.status,'delivered');assert.equal(preview.revision,derived.revision);assert.equal(preview.markdown,derived.markdown);
  // A page a writer's candidate leaves as published has nothing to preview.
  const plain=worker(e,m.memoir);prepare(e,plain.token,chisels);
  assert.throws(()=>e.draftRead(plain.token,chisels),/unavailable/);
  e.baseRead(w.token,m.index);assert.equal((e.baseRead(w.token,chisels) as any).status,'delivered');
  // Its own drafts still read as drafts.
  assert.equal((e.read(w.token,tools) as any).draft,true);assert.equal((e.read(w.token,tools) as any).derived,undefined);
  assert.equal(e.store.get(`${w.task}:${chisels}`),undefined,'Derived parentage does not manufacture a child draft.');
  assert.deepEqual([m.index,tools,chisels].map(page=>e.page(page)),before);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

// Current prose for the structural-route and published-base witnesses.
// Kept local: the other historical grow/split consumers need separate diagnosis.
function continuationPage(title:string,body:string){
 const context:Record<string,string>={
  Index:'The workshop organizes practical guidance around the work volunteers need to do before a shared session. Its methods explain how to interpret observations, while equipment pages retain the checks and limitations relevant to particular tools. A planned check remains different from a completed check, and neither automatically supplies permission for a new use. This index introduces those distinctions and the routes to their details. Numbered observations preserve the individual questions that remain open, so later investigation can compare the same subject without treating silence as evidence that a check succeeded.',
  Methods:'Workshop methods explain how volunteers compare a proposed check with an observed result. A written procedure describes the intended steps, but a record that someone planned those steps does not establish that they completed them. Dates and conditions belong with observations because a later result may reflect a different setup. When guidance changes, the earlier wording remains useful for understanding what a previous volunteer followed. The method page keeps those distinctions together so readers can judge a new result without turning an earlier plan or a limited observation into general operating permission.',
  Tools:'Workshop tools have different preparation and operating constraints, so the equipment record keeps each observation attached to the item it concerns. The presence of a tool on this page does not mean that a volunteer inspected it, that it is available for a session, or that a planned check passed. Those conclusions need their own recorded support. Volunteers use this guidance to find relevant checks and preserve unresolved questions for the next person. A change to the organization should keep that uncertainty visible, with the same practical distinction between locating equipment and deciding that it may be used.',
  Chisels:'Chisel care concerns the cutting edge and the condition in which a hand tool is stored between workshop sessions. A sharpening schedule records intended maintenance, not evidence that a particular blade was serviced or inspected. Volunteers still need the observation for the tool they plan to use, including any damage or uncertainty recorded at that check. Keeping this distinction beside the schedule helps a later reader interpret a missed entry without assuming either success or failure. The care note belongs with hand-tool guidance while retaining its own subject and history when the workshop reorganizes its equipment pages.',
  'Spare parts':'Workshop spare parts support maintenance but are not interchangeable merely because their labels sound similar. A retained note can identify what someone proposed using without establishing compatibility, installation or successful testing. The record keeps those stages distinct so another volunteer can investigate what remains unknown. Parts guidance belongs beside the equipment and methods that explain its purpose, while each observation retains its own conditions. Reorganizing this material should preserve that context and its useful history rather than imply that a missing current entry proves a part never existed.',
  Practices:'Workshop practices bring related operating guidance together when volunteers need to understand how several checks fit into a session. A shared explanation can clarify the order of investigation, but it does not replace the individual observations or the limits attached to each result. This proposed branch gives readers room to compare methods without assuming that a planned procedure was completed. Its guidance is provisional until reviewed and published; the existing public pages continue to describe the established organization. The new route should retain the meaning of earlier records and make unresolved practical questions easier to find.'
 };
 assert.ok(context[title]);return markdown(title,context[title]+'\n\n'+body);
}

/** Seed the relocation/derived-page witnesses through one sourced publication. */
function structuralRoute(f:ReturnType<typeof setupLegacy>,titles:string[]){
 const {e,m,s}=f,seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 const sources:string[]=[],pages=titles.map(title=>{
  const text=continuationPage(title,title==='Chisels'?'Chisels are sharpened weekly.':`The workshop retains its ${title.toLowerCase()} guidance.`);
  const source=sourceFixture(e,s.token,`Fictional ${title.toLowerCase()} guide`,text);sources.push(source);assert.equal(e.sourceRead(seed.token,source).content,text);
  return e.draft(seed.token,null,text+`[^guide]\n\n[^guide]: ${source}`,key()).page;
 });
 const records=Array.from({length:150},(_,i)=>`Observation ${i}: a fictional workshop check is planned, with completion and operating permission still unconfirmed.`);
 const recordSources=Array.from({length:4},(_,i)=>{const text=records.slice(i*40,(i+1)*40).join('\n'),source=sourceFixture(e,s.token,`Fictional workshop check ledger ${i+1}`,text);sources.push(source);assert.equal(e.sourceRead(seed.token,source).content,text);return source;});
 const text=continuationPage('Index',titles.map(title=>`[[${title.toLowerCase()}]] explains ${title.toLowerCase()}.`).join('\n')+'\n\n'+records.map((record,i)=>record+`[^record${Math.floor(i/40)}]`).join('\n\n')+'\n\n'+recordSources.map((source,i)=>`[^record${i}]: ${source}`).join('\n'));
 e.draft(seed.token,m.index,text,key());for(const page of [m.index,...pages])e.prepareEdit(seed.token,page);
 e.publish(seed.token,e.review(seed.token,'Retain workshop routes','Preserve each guide and numbered observation with its source before investigating structural changes.',sources,key()).token,key());e.tasks.finish(seed.token,'success','Saved the sourced workshop fixture.',key());
 assert.ok(proseLength(e.page(m.index).body)>8000);return {pages,records,guideSources:sources.slice(0,titles.length),indexBody:e.page(m.index).body};
}

test('a continuing structural writer reads the published base beside its draft without reverting (#110)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const leaf=e.draft(seed.token,null,continuationPage('Methods','The published method keeps a useful distinction.'),key()).page;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,continuationPage('Index',`The workshop organizes its methods.\n\n[[${leaf}]] explains the method.\n\n`+Array.from({length:150},(_,i)=>`Observation ${i}: a fictional workshop check is planned, with completion and operating permission still unconfirmed.`).join('\n\n')),key());
  for(const page of [m.index,leaf])e.prepareEdit(seed.token,page);const sr=e.review(seed.token,'Add method','Fixture.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  const w=auto(f);prepare(e,w.token,leaf);e.prepareEdit(w.token,leaf);plan(e,w,m.index);e.reorganizationProtect(w.token,[leaf],false,key());
  const publishedIndex=e.store.get(m.index)!.data.body as string;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,continuationPage('Index',`The workshop organizes its methods.\n\n[[${leaf}]] explains the drafted method.`),key());
  e.prepareEdit(w.token,leaf);e.draft(w.token,leaf,continuationPage('Methods','The drafted method keeps a useful distinction.'),key());
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const fresh=e.draft(w.token,null,continuationPage('Practices','A new practice page exists only in the branch.'),key()).page;
  e.tasks.handoff(w.token,'Compare the drafted index and method with their published bases.',key());
  const next=start(e,w.task);
  // read supplies the branch and says so, naming the published route.
  prepare(e,next.token,leaf);e.prepareEdit(next.token,leaf);
  const draft=e.read(next.token,leaf) as any;
  assert.match(draft.markdown,/drafted method/);assert.equal(draft.draft,true);assert.deepEqual(draft.publishedBase,{operation:'base_read',arguments:{page:leaf}});
  // History refuses until the published version is read, and says how.
  assert.throws(()=>e.pageHistory(next.token,leaf),(error:Error)=>JSON.parse(error.message).nextRead.operation==='base_read');
  // Published preparation comes first; the drafted index has a different base.
  const withheld=e.baseRead(next.token,leaf) as any;
  assert.equal(withheld.status,'withheld');assert.deepEqual(withheld.missing.map((p:any)=>p.id),[m.index]);
  assert.doesNotMatch(JSON.stringify(withheld),/openingCharacters|openingMinimumCharacters/);
  const index=e.baseRead(next.token,m.index) as any;
  assert.equal(index.status,'delivered');assert.equal(index.published,true);assert.ok(index.markdown.includes(publishedIndex.slice(0,60)));
  const base=e.baseRead(next.token,leaf) as any;
  assert.equal(base.status,'delivered');assert.match(base.markdown,/published method/);assert.equal(base.writingCredit,false);
  assert.ok(e.pageHistory(next.token,leaf).revisions.length>=1);
  e.passageHistory(next.token,leaf,'published method');
  // The branch read is still what the drafts depend on.
  assert.equal((e.read(next.token,leaf) as any).draft,true);
  e.prepareEdit(next.token,leaf);assert.equal(e.draft(next.token,leaf,continuationPage('Methods','The drafted method keeps a useful, checked distinction.'),key()).status,'draft');
  // A new page has no published base.
  assert.throws(()=>e.baseRead(next.token,fresh),(error:Error)=>JSON.parse(error.message).publishedBase===false);
  // Unchanged pages read through the branch need no second read.
  assert.equal((e.read(next.token,next.entry) as any).draft,undefined);
  assert.equal((e.baseRead(next.token,next.entry) as any).status,'delivered');
  // Other roles have no such operation.
  const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
  assert.throws(()=>e.baseRead(other.token,m.index),/unavailable/);
  assert.ok(!workerTools(e,other.token,'report').some(t=>t.name==='base_read'));
  assert.ok(workerTools(e,next.token,'editor').some(t=>t.name==='base_read'));
  // In another fresh context, a published-base read cannot stand in for the
  // changed branch page. Startup prepares the index, never this leaf.
  e.tasks.handoff(next.token,'Keep both versions distinct while continuing the method draft.',key());
  const freshWriter=start(e,w.task);
  assert.equal(e.baseRead(freshWriter.token,m.index).status,'delivered');
  assert.equal(e.baseRead(freshWriter.token,leaf).status,'delivered');
  assert.throws(()=>e.prepareEdit(freshWriter.token,leaf),{code:'read_before_write'});
  assert.throws(()=>e.draft(freshWriter.token,leaf,continuationPage('Methods','The drafted method keeps a useful, checked distinction.'),key()),{code:'read_before_write'});
  prepare(e,freshWriter.token,leaf);e.prepareEdit(freshWriter.token,leaf);
  assert.equal(e.draft(freshWriter.token,leaf,continuationPage('Methods','The drafted method keeps a useful, checked distinction.'),key()).status,'draft');
 }finally{e.close();}
});

test('a successor protects a child of a drafted ancestor after base_read, and the refusal routes there (#514)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const leaf=e.draft(seed.token,null,continuationPage('Methods','The published method keeps a useful distinction.'),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,continuationPage('Tools','The workshop keeps its tools in order.'),key()).page;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,continuationPage('Index',`The workshop organizes its methods and tools.\n\n[[${leaf}]] explains the method.\n\n[[${child}]] lists the tools.\n\n`+Array.from({length:150},(_,i)=>`Observation ${i}: a fictional workshop check is planned, with completion and operating permission still unconfirmed.`).join('\n\n')),key());
  for(const page of [m.index,leaf,child])e.prepareEdit(seed.token,page);const sr=e.review(seed.token,'Add method and tools','Fixture.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  // Context 1 reads, protects and drafts the index and a leaf, then hands off.
  const w=auto(f);prepare(e,w.token,leaf);e.prepareEdit(w.token,leaf);plan(e,w,m.index);e.reorganizationProtect(w.token,[leaf],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,continuationPage('Index',`The workshop organizes its methods and tools.\n\n[[${leaf}]] explains the drafted method.\n\n[[${child}]] lists the tools.`),key());
  e.prepareEdit(w.token,leaf);e.draft(w.token,leaf,continuationPage('Methods','The drafted method keeps a useful distinction.'),key());
  e.tasks.handoff(w.token,'Protect the tools page beneath the drafted index, then continue the split.',key());
  const publishedIndex=e.store.get(m.index)!.data.revision;
  // Context 2: startup delivered the drafted index through the branch, so its credit is at the draft revision.
  const next=start(e,w.task);
  const refusal=(call:()=>unknown)=>JSON.parse((()=>{try{call();}catch(error){return (error as Error).message;}return '{}';})());
  // Before any base_read, protecting the child is refused toward base_read of the drafted index, not read, and without a changed marker.
  let r=refusal(()=>e.reorganizationProtect(next.token,[child],false,key()));
  assert.equal(r.error,'read_before_write');assert.equal(r.missing[0].id,m.index);assert.equal(r.missing[0].drafted,true);assert.equal(r.missing[0].changed,undefined);
  assert.deepEqual(r.nextRead,{operation:'base_read',arguments:{page:m.index}});assert.match(r.next,/base_read/);
  // A read of the index cannot help: it delivers the draft and the refusal stays the same.
  assert.equal((e.read(next.token,m.index) as any).draft,true);
  assert.deepEqual(refusal(()=>e.reorganizationProtect(next.token,[child],false,key())).nextRead,{operation:'base_read',arguments:{page:m.index}});
  // After base_read of the index, the unread child itself is routed to read as before, without a drafted mark.
  assert.equal((e.baseRead(next.token,m.index) as any).status,'delivered');
  r=refusal(()=>e.reorganizationProtect(next.token,[child],false,key()));
  assert.deepEqual(r.missing,[{id:child,title:'Tools'}]);assert.deepEqual(r.nextRead,{operation:'read',arguments:{page:child}});assert.equal(r.next,undefined);
  // Reading the child through the branch (it is not drafted) completes the published preparation.
  prepare(e,next.token,child);e.prepareEdit(next.token,child);
  assert.deepEqual(e.reorganizationProtect(next.token,[child],false,key()),{pages:[child],status:'protected'});
  assert.equal(e.store.get(`freeze:${child}`)!.data.revision,e.store.get(child)!.data.revision);
  assert.equal(e.store.get(`freeze:${m.index}`)!.data.revision,publishedIndex);
  // A drafted page itself is protected again only through its published version.
  r=refusal(()=>e.reorganizationProtect(next.token,[leaf],false,key()));
  assert.deepEqual(r.missing,[{id:leaf,title:'Methods',drafted:true}]);assert.deepEqual(r.nextRead,{operation:'base_read',arguments:{page:leaf}});
  assert.equal((e.baseRead(next.token,leaf) as any).status,'delivered');
  assert.equal(e.reorganizationProtect(next.token,[leaf],false,key()).status,'protected');
  // The branch still governs draft writes: the successor's draft of the child follows its own branch read.
  e.prepareEdit(next.token,child);assert.equal(e.draft(next.token,child,continuationPage('Tools','The workshop keeps its drafted tools in order.'),key()).status,'draft');
 }finally{e.close();}
});

test('a successor retires a protected page beneath a drafted ancestor after base_read, and the refusal routes there (#516)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,continuationPage('Tools','The workshop keeps its tools in order.'),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const spare=e.draft(seed.token,null,continuationPage('Spare parts','The workshop keeps spare parts beside the tools.'),key()).page;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,continuationPage('Index',`The workshop organizes its tools.\n\n[[${child}]] lists the tools.\n\n[[${spare}]] lists spare parts.\n\n`+Array.from({length:150},(_,i)=>`Observation ${i}: a fictional workshop check is planned, with completion and operating permission still unconfirmed.`).join('\n\n')),key());
  for(const page of [m.index,child,spare])e.prepareEdit(seed.token,page);const sr=e.review(seed.token,'Add tools','Fixture.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  // Context 1 reads and protects the index and both children, drafts the index (keeping the tools link, dropping spare parts), then hands off.
  const w=auto(f);prepare(e,w.token,child);e.prepareEdit(w.token,child);prepare(e,w.token,spare);e.prepareEdit(w.token,spare);plan(e,w,m.index);e.reorganizationProtect(w.token,[child,spare],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,continuationPage('Index',`The workshop organizes its tools.\n\n[[${child}]] lists the tools for now.`),key());
  e.tasks.handoff(w.token,'Retire both pages beneath the drafted index.',key());
  // Context 2: startup delivered the drafted index through the branch; the unchanged child reads at its published revision.
  const next=start(e,w.task);prepare(e,next.token,child);e.prepareEdit(next.token,child);
  const refusal=(call:()=>unknown)=>JSON.parse((()=>{try{call();}catch(error){return (error as Error).message;}return '{}';})());
  let r=refusal(()=>e.retirePage(next.token,child,key()));
  assert.equal(r.error,'read_before_write');assert.deepEqual(r.missing,[{id:m.index,title:'Index',drafted:true,because:{relation:'parent',of:child,ofTitle:'Tools'}}]);
  assert.deepEqual(r.nextRead,{operation:'base_read',arguments:{page:m.index}});assert.match(r.next,/base_read/);
  // A read of the index delivers the draft and leaves the refusal unchanged.
  assert.equal((e.read(next.token,m.index) as any).draft,true);
  assert.deepEqual(refusal(()=>e.retirePage(next.token,child,key())).nextRead,{operation:'base_read',arguments:{page:m.index}});
  assert.equal((e.baseRead(next.token,m.index) as any).status,'delivered');
  e.prepareEdit(next.token,child);const retired=e.retirePage(next.token,child,key());
  assert.equal(retired.status,'retirement_drafted');assert.equal(retired.page,child);
  assert.equal(e.store.get(`${w.task}:retire:${child}`)?.state,'active');
  // The dropped link re-parented spare parts in the branch, so its branch read credits another revision: the same route applies to the page itself.
  prepare(e,next.token,spare);e.prepareEdit(next.token,spare);assert.equal((e.read(next.token,spare) as any).derived,true);
  r=refusal(()=>e.retirePage(next.token,spare,key()));
  assert.deepEqual(r.missing,[{id:spare,title:'Spare parts',drafted:true}]);assert.deepEqual(r.nextRead,{operation:'base_read',arguments:{page:spare}});
  assert.equal((e.baseRead(next.token,spare) as any).status,'delivered');
  e.prepareEdit(next.token,spare);assert.equal(e.retirePage(next.token,spare,key()).status,'retirement_drafted');
 }finally{e.close();}
});

test('a structural writer that read a fresh branch draft without changes to the base still reads published history',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const {w,published}=continuationBranch(f);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',(e.store.get(m.index)!.data.body as string)+'\n\nA proposed clarification.'),key());
  assert.throws(()=>e.pageHistory(w.token,m.index),/history_preparation/);
  assert.equal((e.baseRead(w.token,m.index) as any).status,'delivered');
  assert.ok(e.pageHistory(w.token,m.index).revisions.length>=1);
  assert.ok(e.pageHistory(w.token,m.index).revisions.some(revision=>revision.contentRevision===published.revision));
  assert.deepEqual(e.page(m.index),published);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

// Native prose for the snapshot witnesses; topology and intentional unread paths stay local to each case.
const snapshotOpening={
 Observations:'Workshop observations record what volunteers noticed during individual equipment checks. Each numbered entry belongs to one fictional check and remains separate from the instructions that guided it. A plan to inspect an item is not a completed inspection, and a result obtained under one set of conditions does not authorize a different use. Readers compare the numbered entries to understand what was observed and what remains uncertain. The observation page can grow as further checks are recorded, while its introductory context continues to distinguish evidence, expectations and operating permission.',
 Records:'Workshop records connect the general guidance for interpreting equipment checks with the observations retained for particular sessions. This overview explains why the numbered entries belong together without replacing their individual evidence or turning an unrecorded result into a successful check. A reader follows the observation route when comparing specific findings and keeps the qualifications from the workshop index in mind. The records branch supplies a stable place for that investigation even when surrounding introductory guidance is clarified. Its organization does not decide whether an observation is true or whether equipment may be operated.',
 Index:workshopOpening,
};
const snapshotObservations=snapshotOpening.Observations+'\n\n'+Array.from({length:150},(_,i)=>`Record ${i}: a retained fictional workshop observation with its own context.`).join('\n\n');

test('a reviewer is credited only identical preparation: a changed ancestor still needs reading in its version (#357)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${child}]] holds the observations.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the index and observations.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\nA proposed index clarification.'),key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  const r=e.review(w.token,'Clarify both','The index and observations change.',[],key());
  const v=start(e,r.reviewers![0]);prepare(e,v.token,m.index);e.reviewStage(v.token);
  const old=e.reviewPage(v.token,'old',child);assert.equal(old.status,'delivered');assert.deepEqual((old as any).creditedPreparation.map((p:any)=>p.id),[m.index]);
  const blocked=e.reviewPage(v.token,'proposed',child);assert.equal(blocked.status,'withheld');assert.deepEqual(blocked.missing!.map(p=>p.id),[m.index]);
  assert.ok(!('creditedPreparation' in blocked),'A different revision of the ancestor is never credited from the old one.');
  const proposedIndex=e.reviewPage(v.token,'proposed',m.index);assert.equal(proposedIndex.status,'delivered');assert.match((proposedIndex as any).markdown,/proposed index clarification/);
  const proposed=e.reviewPage(v.token,'proposed',child);assert.equal(proposed.status,'delivered');assert.ok(!('creditedPreparation' in proposed));
  assert.equal(e.reviewPage(v.token,'old',m.index).status,'already_delivered');
 }finally{e.close();}
});

test('a reviewer is credited an identical ancestor only after its own changed preparation is read in that version (#357)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const mid=e.draft(seed.token,null,markdown('Records',snapshotOpening.Records+`\n\n[[${child}]] holds the observations.`),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${mid}]] holds the records.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child,mid])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the index and observations.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\nA proposed index clarification.'),key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  const r=e.review(w.token,'Clarify both','The index and observations change; records stays identical.',[],key());
  const v=start(e,r.reviewers![0]);prepare(e,v.token,child);e.reviewStage(v.token);
  assert.deepEqual((e.reviewPage(v.token,'old',child) as any).creditedPreparation.map((p:any)=>p.id),[m.index,mid]);
  const blocked=e.reviewPage(v.token,'proposed',child);assert.equal(blocked.status,'withheld');
  assert.deepEqual(blocked.missing!.map(p=>p.id),[m.index],'Only the changed index needs a call: identical Records is credited once that is read.');
  assert.ok(!('creditedPreparation' in blocked),'Records is identical, but its proposed parent has not been read.');
  assert.equal(e.reviewPage(v.token,'proposed',m.index).status,'delivered');
  const proposed=e.reviewPage(v.token,'proposed',child);assert.equal(proposed.status,'delivered');assert.deepEqual((proposed as any).creditedPreparation.map((p:any)=>p.id),[mid]);
 }finally{e.close();}
});

test('a reviewer receives an unchanged ancestor once across current, old and proposed reads, with credit for each version',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${child}]] holds the observations.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the observations page only.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[child],false,key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  const r=e.review(w.token,'Clarify observations','The index is unchanged.',[],key());
  const v=start(e,r.reviewers![0]);e.reviewStage(v.token);
  // The writer's reading of the index is another context's: it credits nothing here.
  const blocked=e.reviewPage(v.token,'old',child);assert.equal(blocked.status,'withheld');assert.deepEqual(blocked.missing!.map(p=>p.id),[m.index]);
  assert.ok(!('creditedPreparation' in blocked));
  prepare(e,v.token,m.index);const revision=e.store.get(m.index)!.data.revision;
  // The identical index this context already received is credited for each
  // version in the same call, with a receipt, instead of a probe and a call each (#357).
  const old=e.reviewPage(v.token,'old',child);assert.equal(old.status,'delivered');
  for(const result of [old,e.read(v.token,m.index)])assert.doesNotMatch(JSON.stringify(result),/openingCharacters|openingMinimumCharacters/);
  assert.deepEqual((old as any).creditedPreparation,[{id:m.index,title:'Index',revision}]);
  const proposed=e.reviewPage(v.token,'proposed',child);assert.equal(proposed.status,'delivered');assert.match((proposed as any).markdown,/Proposed clarification/);
  assert.deepEqual((proposed as any).creditedPreparation,[{id:m.index,title:'Index',revision}]);
  for(const version of ['old','proposed'])assert.equal(e.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(`${v.session}:${r.token}:${version}`,m.index)?.revision,revision,'Credit stays version-specific.');
  const receipts=e.store.db.prepare("SELECT data FROM events WHERE type='review_preparation_credited' ORDER BY seq").all().map((x:any)=>JSON.parse(x.data));
  assert.deepEqual(receipts.map((x:any)=>[x.version,x.page,x.creditedPreparation.map((p:any)=>p.id)]),[['old',child,[m.index]],['proposed',child,[m.index]]]);
  const proposedIndex=e.reviewPage(v.token,'proposed',m.index);assert.equal(proposedIndex.status,'already_delivered');assert.ok(!('markdown' in proposedIndex));
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the exact clarification.',key());
  assert.equal(e.publish(w.token,r.token,key()).status,'published');
 }finally{e.close();}
});

test('an ordinary read reuses a frozen review read of the identical revision, never a different one (#357)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const neighbour=e.draft(seed.token,null,continuationPage('Tools','The workshop keeps its fictional tools on the wall.'),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${child}]] holds the observations.\n\n[[${neighbour}]] lists the tools.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child,neighbour])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the index and observations.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\nA proposed index clarification.'),key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  const r=e.review(w.token,'Clarify both','The index and observations change.',[],key()),v=start(e,r.reviewers![0]);e.reviewStage(v.token);
  // The proposed index is a different revision: it credits nothing for an ordinary read.
  assert.equal(e.reviewPage(v.token,'proposed',m.index).status,'delivered');
  const blocked=e.read(v.token,neighbour);assert.equal(blocked.status,'withheld');assert.deepEqual((blocked as any).missing.map((p:any)=>p.id),[m.index]);
  // The frozen old index is the published revision: the unchanged neighbour needs no second index delivery.
  assert.equal(e.reviewPage(v.token,'old',m.index).status,'delivered');
  const read=e.read(v.token,neighbour);assert.equal(read.status,'delivered');assert.deepEqual(e.preparationStatus(v.token,neighbour).map(p=>p.delivered),[true,true]);
 }finally{e.close();}
});

test('review_stage lists each source with its size, including sources the stage cites without selecting (#712)',()=>{
 const f=setupLegacy(),{e,m,s}=f;try{
  const cited=sourceFixture(e,s.token,'Fictional delivery note','The delivery arrives on Thursday.'),selected=sourceFixture(e,s.token,'Fictional supplier letter','Thursday deliveries start at noon.');
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const index='The workshop receives deliveries weekly. '.repeat(250)+`\n\nDeliveries arrive on Thursday.[^1]\n\n[^1]: ${cited}`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[cited],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.tasks.scratchpad(w.token,'Clarify the delivery time.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index.replace('Deliveries arrive on Thursday.','Deliveries arrive on Thursday at noon.')),key());
  const r=e.review(w.token,'Clarify delivery','Adds the delivery hour.',[selected],key());
  const packet=e.reviewStage(start(e,r.reviewers![0]).token);
  assert.deepEqual(packet.sources,[{id:selected,title:'Fictional supplier letter',characters:'Thursday deliveries start at noon.'.length,selected:true},{id:cited,title:'Fictional delivery note',characters:'The delivery arrives on Thursday.'.length,selected:false}],'The footnote source the writer did not select is listed too.');
 }finally{e.close();}
});

test('review_stage lists the reads still owed, each after its preparation; delivered copies need no reread (#357)',()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const mid=e.draft(seed.token,null,markdown('Records',snapshotOpening.Records+`\n\n[[${child}]] holds the observations.`),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${mid}]] holds the records.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child,mid])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the observations and the index.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  // The child is drafted first; delivery order still puts its ancestors first.
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\nA proposed index clarification.'),key());
  const r=e.review(w.token,'Clarify both','The index and observations change; records stays identical.',[],key());
  const v=start(e,r.reviewers![0]);const packet=e.reviewStage(v.token);
  const calls=(reads:typeof packet.reads)=>reads.map(x=>[x.version,x.id]);
  assert.deepEqual(calls(packet.reads),[['old',m.index],['old',mid],['old',child],['proposed',m.index],['proposed',child]]);
  assert.deepEqual(packet.reads[1],{version:'old',id:mid,page:'records',title:'Records',proseCharacters:proseLength(e.store.get(mid)!.data.body),because:{relation:'parent',of:'observations',ofTitle:'Observations'}},
    'Records is outside the stage but prepares the child, once; its size lets the reviewer plan before reading (#357, #712).');
  assert.ok(!('preparationCharacters' in packet),'One list, not a parallel size map (#712).');
  for(const id of [m.index,mid,child])assert.equal(e.reviewPage(v.token,'old',id).status,'delivered');
  const after=e.reviewStage(v.token);
  assert.deepEqual(calls(after.reads),[['proposed',m.index],['proposed',child]],'Identical records is already delivered here; its changed parent is listed itself.');
  for(const id of [m.index,child])assert.equal(e.reviewPage(v.token,'proposed',id).status,'delivered');
  assert.deepEqual(e.reviewStage(v.token).reads,[]);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('review_page withholds missing preparation and the reviewer chooses each snapshot page',async()=>{
 const f=setupLegacy(),{e,m}=f;try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);const body=snapshotObservations;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Observations',snapshotOpening.Observations),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const mid=e.draft(seed.token,null,markdown('Records',snapshotOpening.Records+`\n\n[[${child}]] holds the observations.`),key()).page;
  const index=snapshotOpening.Index+`\n\n[[${mid}]] holds the records.`;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',index),key());for(const page of [m.index,child,mid])e.prepareEdit(seed.token,page);e.publish(seed.token,e.review(seed.token,'Seed','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
  extendPage(e,m.memoir,child,markdown('Observations',body));
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const w=start(e,task);prepare(e,w.token,child);e.prepareEdit(w.token,child);
  e.tasks.scratchpad(w.token,'Clarify the observations and the index.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child],false,key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Observations',body+'\n\nProposed clarification.'),key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\nA proposed index clarification.'),key());
  const r=e.review(w.token,'Clarify both','The index and observations change; records stays identical.',[],key());
  const v=start(e,r.reviewers![0]);e.reviewStage(v.token);
  const run=async(tools:ReturnType<typeof workerTools>,version:string,page:string)=>JSON.parse(((await tools.find(t=>t.name==='review_page')!.execute(key(),scriptedNames(e,m.memoir,{version,page}) as any)).content[0] as {type:'text';text:string}).text);
  const old=await run(workerTools(e,v.token,'reviewer'),'old',child);
  assert.equal(old.status,'withheld');assert.deepEqual(old.missing.map((p:any)=>p.page),['index','records']);assert.equal(old.markdown,undefined);
  for(const page of [m.index,mid,child]){const chosen=await run(workerTools(e,v.token,'reviewer'),'old',page);assert.equal(chosen.page,scriptedNames(e,m.memoir,page));assert.equal(chosen.deliveredPreparation,undefined);}
  // A delivery check that admits single pages only: the plain read names the preparation and credits nothing.
  const narrow=workerTools(e,v.token,'reviewer',(_name,_call,result)=>{if(result.content[0].text.includes('deliveredPreparation'))fail('delivery_too_large',{});});
  const blocked=await run(narrow,'proposed',child);
  // Only the changed index needs a call: identical records, delivered as an old page, is credited after it.
  assert.equal(blocked.status,'withheld');assert.deepEqual(blocked.missing.map((p:any)=>p.page),['index']);
  // Frozen proposed sizes let the reviewer plan the remaining delivery (#357).
  const size=(id:string)=>proseLength(snapshotPages(e.store.db,e.store.get(r.token)!.data.snapshots.proposed).find(p=>p.id===id)!.body);
  assert.deepEqual(blocked.missing.map((p:any)=>p.proseCharacters),[size(m.index)]);
  assert.deepEqual(blocked.remainingDelivery,{pages:2,proseCharacters:size(m.index)+size(child)});
  assert.ok(size(m.index)>proseLength(e.store.get(m.index)!.data.body),'The size is the proposed snapshot, not the published page.');
  assert.equal(e.reviewPage(v.token,'proposed',m.index).status,'delivered','The refused combined delivery left no credit behind.');
  // Identical records is credited by receipt, not delivered again.
  const proposed=await run(workerTools(e,v.token,'reviewer'),'proposed',child);
  assert.equal(proposed.status,'delivered');assert.equal(proposed.deliveredPreparation,undefined);assert.deepEqual(proposed.creditedPreparation.map((p:any)=>p.page),['records']);
 }finally{e.close();}
});

async function editorialHistoryCall(e:Engine,w:ReturnType<typeof start>,name:string,args:object={}) {
 const tool=workerTools(e,w.token,'editor').find(t=>t.name===name)!;assert.ok(tool,name);
 const result=await tool.execute(key(),tool.prepareArguments!(args) as any);
 return JSON.parse(result.content.filter(c=>c.type==='text').map(c=>(c as {text:string}).text).join('\n'));
}

test('a fresh size editor discovers earlier successful and unpublished attempts through retained work',async()=>{
 const f=setupLegacy(),{e,m}=f;try{
  grow(f);const unable=auto(f);assert.deepEqual((await editorialHistoryCall(e,unable,'editor_activity',{section:'editorRuns'})).editorRuns,[]);
  e.tasks.scratchpad(unable.token,'Earlier grouping could not be justified from the retained observations.',key());
  e.tasks.finish(unable.token,'unable','No safe grouping was published; the size condition remains unresolved.',key());
  const earlier=auto(f);plan(e,earlier,m.index);split(f,earlier);const r=review(e,earlier);reviewers(e,r);const publication=e.publish(earlier.token,r.token,key());e.tasks.inspectResult(earlier.token,r.reviewers![0]);
  e.tasks.finish(earlier.token,'success','Retained every original observation in four reviewed groups.',key());
  extendPage(e,m.memoir,m.index,markdown('Index',e.page(m.index).body+'\n\n'+Array.from({length:150},(_,i)=>`Later record ${i}: a distinct fictional observation after the earlier grouping.`).join('\n\n')));
  const fresh=auto(f),runs:any[]=[];let after:number|undefined;
  do{const out=await editorialHistoryCall(e,fresh,'editor_activity',{section:'editorRuns',limit:1,...(after===undefined?{}:{after})});runs.push(...out.editorRuns);after=out.next.editorRuns??undefined;}while(after!==undefined);
  assert.deepEqual(longIds(e.store,runs).map((t:any)=>t.task),[unable.task,earlier.task]);
  // Inspection follows only task handles delivered by the activity route.
  const results=[];for(const run of runs)results.push(await editorialHistoryCall(e,fresh,'task_inspect',{task:run.task,full:true}));
  assert.deepEqual(results.map(t=>t.outcome),['unable','success']);
  assert.equal(results[0].scratchpad,'Earlier grouping could not be justified from the retained observations.');assert.equal(results[0].completion,'No safe grouping was published; the size condition remains unresolved.');assert.deepEqual(results[0].publications,[]);
  assert.equal(results[1].completion,'Retained every original observation in four reviewed groups.');assert.ok(results[1].scratchpad.includes('preserve every record'));
  assert.deepEqual(longIds(e.store,results[1]).publications,[publication.publication]);
  // Successful work remains independently discoverable through the target's page history.
  const attention=await editorialHistoryCall(e,fresh,'editor_attention');await editorialHistoryCall(e,fresh,'read',{page:attention.work.page});
  const revisions:any[]=[];let before:string|undefined;
  do{const out=await editorialHistoryCall(e,fresh,'page_history',{page:attention.work.page,limit:1,...(before?{before}:{})});revisions.push(...out.revisions);before=out.nextBefore??undefined;}while(before);
  const publications=[];for(const p of new Set(revisions.map(r=>r.publication).filter(Boolean)))publications.push(await editorialHistoryCall(e,fresh,'publication_read',{publication:p}));
  assert.ok(longIds(e.store,publications).some((p:any)=>p.publication===publication.publication&&p.task===earlier.task));
  assert.deepEqual(e.editor.activity(fresh.token).maintenance.map(w=>w.id),[e.editor.attention(fresh.token).work!.id]);
 }finally{e.close();}
});

test('size-work history preserves dates and target scope with bounded pagination and a fixed task cutoff',async()=>{
 let now='2026-09-01T12:00:00.000Z';const f=setupLegacy(()=>now),{e,m}=f;try{
  grow(f);const expected:string[]=[],dates:string[]=[];
  for(const date of ['2026-09-01','2026-10-11','2026-10-16','2026-10-19','2026-10-22','2026-10-25','2026-10-27','2026-10-31']){
   now=date+'T12:00:00.000Z';const w=auto(f);expected.push(w.task);dates.push(now);e.tasks.finish(w.token,'unable','The target remains oversized; this attempt did not publish.',key());
  }
  // A real different target also has prior size work; it must not enter this target's history.
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const other=e.draft(w.token,null,markdown('Other observations',workshopOpening),key()).page;e.draft(w.token,m.index,markdown('Index',e.page(m.index).body+`\n\n[[${other}]] explains observations from a separate workshop area.`),key());e.prepareEdit(w.token,other);e.prepareEdit(w.token,m.index);
  e.publish(w.token,e.review(w.token,'Other area','Give independent observations their own route.',[],key()).token,key());e.tasks.finish(w.token,'success','Introduced the independent area.',key());
  extendPage(e,m.memoir,other,markdown('Other observations',workshopOpening+'\n\n'+Array.from({length:150},(_,i)=>`Other record ${i}: a distinct observation for the separate workshop area.`).join('\n\n')));
  const otherTrigger=e.editor.candidates(m.memoir).find(c=>c.page===other)!;const otherTask=start(e,e.editor.launch(m.memoir,{trigger:otherTrigger.id},key()).task!);e.tasks.finish(otherTask.token,'unable','Other target still needs work.',key());
  now='2026-10-31T12:00:00.000Z';const trigger=e.editor.candidates(m.memoir).find(c=>c.page===m.index)!;const current=start(e,e.editor.launch(m.memoir,{trigger:trigger.id},key()).task!);
  const beforeWrites=e.store.writes,first=e.editor.activity(current.token,{section:'editorRuns',limit:2});assert.equal(first.editorRuns.length,2);assert.ok(first.next.editorRuns);assert.equal(e.store.writes,beforeWrites);
  assert.deepEqual(first.maintenance,[]);assert.equal(e.store.list('child-result',{parent:current.task,state:'pending'}).length,0);
  // Release the current task and start another at the SAME timestamp; its row is still later.
  e.tasks.finish(current.token,'unable','The fixed history must not expand to a later attempt.',key());const later=start(e,e.editor.launch(m.memoir,{trigger:trigger.id},key()).task!);
  // Retained scope is immutable; use its original task cutoff for explicit inspection.
  const {editorActivity}=await import('../src/editor-inspection.ts');const cycle=e.store.get(`cycle:${current.task}`)!.data as any;
  const all=[...first.editorRuns];let after:number|null=first.next.editorRuns;
  while(after!==null){const part=editorActivity(e.store,m.memoir,{task:current.task,cycle},{section:'editorRuns',after,limit:2});all.push(...part.editorRuns);after=part.next.editorRuns;}
  assert.deepEqual(all.map(t=>t.task),expected);assert.deepEqual(all.map(t=>t.created),dates);assert.equal(new Set(all.map(t=>t.task)).size,8);assert.ok(!all.some(t=>[otherTask.task,current.task,later.task].includes(t.task)));
  assert.equal(all.filter(t=>Date.parse(t.created)>=Date.parse(now)-30*86400000).length,7);assert.equal(all[0].created,'2026-09-01T12:00:00.000Z');
  assert.deepEqual(all.slice(-5).map(t=>t.created.slice(0,10)),['2026-10-19','2026-10-22','2026-10-25','2026-10-27','2026-10-31']);
  assert.deepEqual(e.editor.activity(later.token).maintenance.map(t=>t.id),[trigger.id]);
 }finally{e.close();}
});
