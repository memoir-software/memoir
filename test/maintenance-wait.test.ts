import {openUnitEngine} from '../src/unit-engine.ts';
import {previewFailure} from '../src/failure-recovery.ts';
import {previewRepair} from '../src/host-repair.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoirError,row} from '../src/store.ts';
import type {Dispatcher} from '../src/dispatcher.ts';
import {handlingStatus} from '../src/batch-progress.ts';
import {workerTools} from '../src/runner.ts';
import {setup,attachFixtureResources,worker,prepare,markdown,sendMemory,sendReport,dispatcher,pendingBatch,holding} from './helpers.ts';
const key=()=>crypto.randomUUID();
const suppliesContext='The fictional workshop keeps shared supplies for volunteers preparing practical sessions. Spare pencils belong with other consumable materials so a new volunteer can find them without confusing an inventory observation with a purchasing instruction. The record distinguishes what is already held from later additions and leaves quantities, suppliers and replacement dates unspecified unless an observation supplies them. Changes to the stock should retain their source and the conditions reported, while the page continues to explain how these small materials support the workshop sessions described by its parent.';
// These tests follow one kind of work; leaving out editor cycles keeps the
// fixture's maintenance from launching one.
const noEditor={ordinary:[]};
function fixture(){
 const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,markdown('Workshop supplies',suppliesContext+'\n\nThe workshop keeps spare pencils.'),key()).page;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index','Fictional workshop observations. '.repeat(300)+`\n\n[[${child}]] describes supplies.`),key());
 e.prepareEdit(w.token,child);
 e.publish(w.token,e.review(w.token,'Fixture','Create two fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
 const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;
 const r=e.tasks.start(task,key(),key());prepare(e,r.token,r.entry);for(const p of r.required)prepare(e,r.token,p);prepare(e,r.token,m.index);
 e.tasks.scratchpad(r.token,'Investigate workshop observations before splitting the page.',key());
 e.reorganizationCheck(r.token,{original:'Checked fictional observations.',preservation:'Keep all observations.',connections:'Keep the supplies route.'},key());
 return {...f,child,r:{...r,task}};
}
function original(f:ReturnType<typeof fixture>){
 const {e,m,s}=f;prepare(e,s.token,m.index);
 return sendMemory(e,s.token,'Preserve the pencil fact.',{source:{title:'Fictional source',content:'The workshop acquired blue pencils.'}}).batch;
}
function blocked(e:Engine,token:string,page:string){
 const drafts=e.store.list('draft'),freezes=e.store.list('freeze');
 // Scribes meet contention on drafting; editors first have to acquire their own protection.
 let result:any;try{if(e.session(token).data.role==='editor')e.reorganizationProtect(token,[page],false,key());else{e.prepareEdit(token,page);e.draft(token,page,markdown(e.page(page).title,e.page(page).body),key());}assert.fail('Expected protection refusal');}
 catch(error){assert.ok(error instanceof MemoirError);assert.equal(error.code,'under_maintenance');result=JSON.parse(error.message);}
 assert.deepEqual(e.store.list('draft'),drafts);assert.deepEqual(e.store.list('freeze'),freezes);
 assert.equal(result.saved,false);assert.match(result.next,/independent safe work/);return result.waitForMaintenance;
}

test('explicit maintenance handoff survives restart, stays idle, and wakes on protection release with original and drafts intact',async()=>{
 const f=fixture();let e=f.e;let supervisor:Dispatcher|undefined;const {m,r,path,child}=f;
 try{
  const message=original(f),w=worker(e,m.memoir,message);prepare(e,w.token,m.index);prepare(e,w.token,child);
  e.batches.read(w.token);const source=e.store.get(message)!.data.sources[0];assert.equal(e.sourceRead(w.token,source).content,'The workshop acquired blue pencils.');
  const body=e.store.get(m.index)!.data.body+`\n\nThe workshop acquired blue pencils.[^stock]\n\n[^stock]: ${source} Fictional workshop inventory.`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  e.unsent.add(w.token,m.memoir,{kind:'report',text:'An independent fictional concern.'},key());
  e.reorganizationProtect(r.token,[m.index],false,key());
  const wait=blocked(e,w.token,m.index);assert.equal(wait[0].task,r.task);
  const discovery=e.tasks.draftList(w.token).items.find(i=>i.id===m.index)!;
  assert.equal(discovery.maintenance!.taskState,'running');assert.deepEqual(e.tasks.draftList(w.token).resume!.arguments.waitForMaintenance,wait);
  // Protection of the index does not prevent independent, already-prepared drafts.
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Workshop supplies',suppliesContext+'\n\nThe workshop keeps spare blue pencils.'),key());
  const handoff=workerTools(e,w.token,'report').find(t=>t.name==='session_handoff')!;
  await handoff.execute('wait-once',{text:`Batch ${message} has an unconfirmed item. Index and supplies drafts are unpublished; a report went with this handoff. Reconcile and publish after protection changes.`,waitForMaintenance:wait.map((p:{page:string})=>({...p,page:e.page(p.page).name}))});
  assert.equal(e.tasks.status(w.task).state,'pending');assert.equal(handlingStatus(e,e.store.get(message)!).progress,'waiting');
  assert.deepEqual(e.exportMemoir(f.s.token,m.memoir).tasks.find(t=>t.id===w.task)!.maintenanceWait,wait);
  assert.equal(e.store.get(message)!.state,'pending');assert.equal(e.store.list('batch').filter(p=>p.actor===`report:${m.memoir}`).length,1);
  const extra=e.store.list('batch').find(p=>p.actor===`report:${m.memoir}`)!;assert.equal(extra.data.items[0].text,'An independent fictional concern.');
  const retainedDrafts=e.store.list('draft',{actor:w.session,state:'active'});assert.equal(e.store.list('draft',{actor:w.session,state:'active'}).length,2);
  assert.throws(()=>e.tasks.start(w.task,key(),key()),/maintenance_waiting/);assert.ok(!e.tasks.runnable().includes(w.task));
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);assert.deepEqual(e.tasks.waitingForMaintenance(w.task),[{...wait[0],taskState:'running'}]);assert.deepEqual(e.store.list('draft',{actor:w.session,state:'active'}),retainedDrafts);
  let launches=0;const errors:unknown[]=[];
  supervisor=dispatcher(e,m.memoir,async task=>{
   launches++;assert.equal(task,w.task);const n=e.tasks.start(task,key(),key());prepare(e,n.token,n.entry);
   assert.throws(()=>e.review(n.token,'Premature','No inherited reading credit.',[],key()),/read_before_write/);
   prepare(e,n.token,m.index);prepare(e,n.token,child);e.draftRead(n.token,m.index);e.draftRead(n.token,child);
   e.prepareEdit(n.token,m.index);e.prepareEdit(n.token,child);e.batches.read(n.token);assert.equal(e.sourceRead(n.token,source).content,'The workshop acquired blue pencils.');
   e.publish(n.token,e.review(n.token,'Preserved','Read and reviewed retained fictional work.',[source],key()).token,key());
   e.batches.confirm(n.token,{item:1,result:'saved',pages:[m.index]},key());e.tasks.finish(n.token,'success','Preserved the pencil fact.',key());
  // The report sent at handoff waits: this test follows the memory task.
  },(_task,error)=>errors.push(error),{...noEditor,scheduler:holding('batch')});
  const before=e.store.db.prepare('SELECT total_changes() AS n').get()!.n;
  for(let i=0;i<25;i++)await supervisor.reconcile();await supervisor.idle();
  assert.equal(launches,0);assert.equal(e.store.db.prepare('SELECT total_changes() AS n').get()!.n,before);
  // A normal structural abandonment releases the freeze without finishing its task.
  e.reorganizationAbandon(r.token,'Leave the existing page intact; defer structural work.',key());
  await new Promise<void>(resolve=>queueMicrotask(resolve));await supervisor.idle();
  assert.equal(launches,1);assert.deepEqual(errors,[]);assert.equal(e.tasks.status(r.task).state,'running');
  assert.equal(e.tasks.status(w.task).state,'finished');assert.equal(e.store.get(message)!.state,'replied');assert.equal(e.store.get(w.task)!.data.maintenanceWait,undefined);
  const reply=e.store.get(message)!.data.reply;assert.equal(reply.task,w.task);assert.equal(reply.outcome,'success');assert.equal(e.store.get(m.index)!.data.body,body);assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.deepEqual(e.store.get(extra.id),extra);
  supervisor.dispose();supervisor=undefined;e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
  assert.deepEqual(e.store.get(message)!.data.reply,reply);assert.equal(e.store.get(m.index)!.data.body,body);assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.deepEqual(e.store.get(extra.id),extra);
  const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,m.index);e.read(reader.token,m.index);assert.equal(e.sourceReadReference(reader.token,m.index,'stock').source.content,'The workshop acquired blue pencils.');
 }finally{supervisor?.dispose();e.close();}
});

test('terminal maintenance owner does not release an unchanged protection; actual owner/revision changes end the wait',()=>{
 const {e,m,r}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.reorganizationProtect(r.token,[m.index],false,key());
  const wait=blocked(e,w.token,m.index);e.tasks.handoff(w.token,'Retain the unfinished assignment.',key(),wait);
  // Fictional interrupted-recovery states: never infer release from task status.
  const owner=e.store.get(r.task)!;owner.state='failed';e.store.put(owner);
  assert.equal(e.tasks.waitingForMaintenance(w.task)![0].taskState,'failed');assert.throws(()=>e.tasks.start(w.task,key(),key()),/maintenance_waiting/);
  const freeze=e.store.get(`freeze:${m.index}`)!;freeze.data.revision='changed-protection';e.store.put(freeze);
  assert.equal(e.tasks.waitingForMaintenance(w.task),undefined);assert.ok(e.tasks.runnable().includes(w.task));
  freeze.data.revision=wait[0].revision;freeze.actor='different-protector';e.store.put(freeze);assert.equal(e.tasks.waitingForMaintenance(w.task),undefined);
 }finally{e.close();}
});

test('reviewed failed-protector settlement keeps the report waiting until explicit repair and reconciliation',async()=>{
 const f=fixture(),{m,r,path}=f;let e=f.e,host:Dispatcher|undefined;
 try{
  const batch=original(f),w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);e.batches.read(w.token);
  const source=e.store.get(batch)!.data.sources[0];assert.equal(e.sourceRead(w.token,source).content,'The workshop acquired blue pencils.');
  const body=e.page(m.index).body+`\n\nThe workshop acquired blue pencils.[^stock]\n\n[^stock]: ${source} Fictional inventory.`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  e.reorganizationProtect(r.token,[m.index],false,key());const wait=blocked(e,w.token,m.index);
  e.tasks.handoff(w.token,'Retain the unconfirmed inventory observation and exact draft while the editor protects the index.',key(),wait);
  const draft=e.store.list('draft',{actor:w.session,state:'active'}),page=e.store.get(m.index)!,originalBatch=e.store.get(batch)!,tasks=e.store.list('task').length;
  const failure=previewFailure(path,r.task),failureKey=key(),ack={processesStopped:true,effectsReviewed:true,reason:'Fictional protector stopped with its page still protected.'};
  const settlement=e.tasks.settleFailure(r.task,failure.review,ack,failureKey);assert.equal(settlement.protectionReleased,false);assert.deepEqual(settlement.answered,[]);
  const incidents=e.store.list('incident',{parent:r.task,state:'active'});assert.equal(incidents.length,1);assert.equal(incidents[0].data.cause,'stranded_protection');
  const held=()=>{
   assert.deepEqual(e.tasks.waitingForMaintenance(w.task),[{...wait[0],taskState:'failed'}]);assert.ok(!e.tasks.runnable().includes(w.task));
   assert.deepEqual(e.store.list('draft',{actor:w.session,state:'active'}),draft);assert.deepEqual(e.store.get(m.index),page);assert.deepEqual(e.store.get(batch),originalBatch);
   assert.equal(e.store.get(`freeze:${m.index}`)!.state,'active');assert.equal(e.store.list('task').length,tasks);
   assert.throws(()=>e.tasks.start(w.task,key(),key()),{code:'processing_paused'}); // The incident also holds processing; the exact wait remains independently present.
  };
  held();assert.deepEqual(e.tasks.settleFailure(r.task,failure.review,ack,failureKey),settlement);held();
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);held();
  const selection={task:r.task,incidents:[],abandonStage:true},plan=previewRepair(path,selection),operation=key(),confirmation={processesStopped:true,effectsReviewed:true,causeRepaired:true,evidence:'Fictional failure investigated; preserve published memory and abandon only the failed protection.'};
  const repair=e.tasks.repair(selection,plan.review,confirmation,operation);assert.deepEqual(repair.incidentsResolved,[incidents[0].id]);assert.deepEqual(repair.protectionReleased,[m.index]);assert.equal(repair.relaunched,false);
  assert.deepEqual(e.tasks.repair(selection,plan.review,confirmation,operation),repair);assert.equal(e.tasks.waitingForMaintenance(w.task),undefined);
  assert.equal(e.store.list('task').length,tasks);assert.equal(e.tasks.status(w.task).state,'pending');assert.deepEqual(e.store.get(batch),originalBatch);assert.deepEqual(e.store.list('draft',{actor:w.session,state:'active'}),draft);
  let launches=0;const errors:unknown[]=[];
  host=dispatcher(e,m.memoir,async task=>{
   launches++;assert.equal(task,w.task);const next=e.tasks.start(task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);
   prepare(e,next.token,m.index);e.draftRead(next.token,m.index);e.prepareEdit(next.token,m.index);e.batches.read(next.token);e.sourceRead(next.token,source);
   e.publish(next.token,e.review(next.token,'Retain inventory after repair','Preserve the original sourced report without replaying the failed editor.',[source],key()).token,key());
   e.batches.confirm(next.token,{item:originalBatch.data.items[0].item,result:'saved',pages:[m.index]},key());e.tasks.finish(next.token,'success','Saved the waiting inventory observation.',key());
  },(_,error)=>errors.push(error),{...noEditor,scheduler:holding('batch')});
  await host.reconcile();await host.idle();assert.equal(launches,1);assert.deepEqual(errors,[]);
  assert.equal(e.tasks.status(r.task).state,'failed');assert.equal(e.tasks.status(w.task).state,'finished');assert.equal(e.page(m.index).body,body);
  const reply=e.store.get(batch)!.data.reply;assert.equal(reply.task,w.task);assert.equal(reply.outcome,'success');assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  host.dispose();host=undefined;e.close();e=openUnitEngine(f.directory);assert.deepEqual(e.store.get(batch)!.data.reply,reply);assert.equal(e.page(m.index).body,body);assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(e.tasks.status(r.task).state,'failed');
 }finally{host?.dispose();e.close();}
});

test('wait selection requires the exact local protection and current preparation; normal handoff remains immediate',()=>{
 const {e,m,r,child}=fixture();try{
  const w=worker(e,m.memoir);e.reorganizationProtect(r.token,[m.index],false,key());
  const wait={page:m.index,task:r.task,revision:e.store.get(m.index)!.data.revision};
  assert.throws(()=>e.tasks.handoff(w.token,'Unprepared.',key(),wait),/read_before_write/);
  prepare(e,w.token,m.index);
  assert.throws(()=>e.tasks.handoff(w.token,'Wrong owner.',key(),{...wait,task:w.task}),/maintenance_changed/);
  assert.throws(()=>e.tasks.handoff(w.token,'Wrong revision.',key(),{...wait,revision:'old'}),/maintenance_changed/);
  prepare(e,w.token,child);assert.throws(()=>e.tasks.handoff(w.token,'Unprotected.',key(),{...wait,page:child}),/maintenance_changed/);
  const independent=setup(),foreign=independent.m;independent.e.close();
  assert.throws(()=>e.tasks.handoff(w.token,'Foreign.',key(),{...wait,page:foreign.index}),/unavailable/);
  assert.throws(()=>e.tasks.handoff(r.token,'Structural self wait.',key(),wait),/maintenance_changed/);
  assert.equal(e.tasks.status(w.task).state,'running');assert.equal(e.store.get(w.task)!.data.maintenanceWait,undefined);
  e.tasks.handoff(w.token,'Continue independent work in a fresh context.',key());assert.ok(e.tasks.runnable().includes(w.task));
 }finally{e.close();}
});

test('read and draft_read report a blocking protection before a draft is composed, from draft_write\'s own check',()=>{
 const {e,m,r,child}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,child);
  assert.equal((e.read(w.token,m.index) as any).protection,undefined);
  // An ordinary writer learns before drafting that the title stays fixed (#443).
  assert.equal((e.read(w.token,m.index) as any).editableTitle,false);
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Workshop supplies',suppliesContext+'\n\nThe workshop keeps spare red pencils.'),key());
  prepare(e,r.token,child);e.reorganizationProtect(r.token,[m.index,child],false,key());
  const read=e.read(w.token,m.index) as any,wait=blocked(e,w.token,m.index);
  assert.equal(read.status,'delivered');
  assert.deepEqual({...read.protection,next:undefined},{holder:'editor',blocksDraft:true,next:undefined,
   maintenance:{page:m.index,task:r.task,revision:wait[0].revision,taskState:'running'},waitForMaintenance:wait});
  assert.match(read.protection.next,/session_handoff with waitForMaintenance/);
  // A retained draft of a page protected afterwards shows the same notice.
  assert.equal((e.draftRead(w.token,child) as any).protection.waitForMaintenance[0].page,child);
  // The protecting task is not told to wait.
  assert.equal((e.read(r.token,m.index) as any).protection,undefined);assert.equal((e.read(r.token,m.index) as any).editableTitle,undefined);
  // The notice is advisory: release removes it and the draft proceeds.
  e.reorganizationAbandon(r.token,'Leave this stage unchanged.',key());
  assert.equal((e.read(w.token,m.index) as any).protection,undefined);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body),key());
 }finally{e.close();}
});

test('one handoff waits on every protection blocking the writer until all have changed (#765)',()=>{
 const {e,m,r,child}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,child);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+'\n\nThe workshop acquired green pencils.'),key());
  e.prepareEdit(w.token,child);e.draft(w.token,child,markdown('Workshop supplies',suppliesContext+'\n\nThe workshop keeps spare green pencils.'),key());
  e.reorganizationProtect(r.token,[m.index],false,key());
  // A second, fictional protector holds the other drafted page.
  const other=fixtureEditor(e,m.memoir,'Protect the independent supplies page.').task,otherSession=e.tasks.start(other,key(),key());
  prepare(e,otherSession.token,otherSession.entry);for(const page of otherSession.required)prepare(e,otherSession.token,page);prepare(e,otherSession.token,child);
  e.tasks.scratchpad(otherSession.token,'Keep the supplies change independent of the index work.',key());e.reorganizationCheck(otherSession.token,{original:'Inspected fictional supplies.',preservation:'Keep known supplies.',connections:'Keep the parent route.'},key());e.reorganizationProtect(otherSession.token,[child],false,key());
  const resume=e.tasks.draftList(w.token).resume!;
  assert.deepEqual(resume.arguments.waitForMaintenance.map(x=>x.task).sort(),[r.task,other].sort());
  e.tasks.handoff(w.token,'Both drafts wait for protection.',key(),resume.arguments.waitForMaintenance);
  assert.equal(e.tasks.waitingForMaintenance(w.task)!.length,2);
  e.reorganizationAbandon(r.token,'Leave this stage unchanged.',key());
  assert.deepEqual(e.tasks.waitingForMaintenance(w.task)!.map(x=>x.task),[other]);assert.ok(!e.tasks.runnable().includes(w.task));
  e.reorganizationAbandon(otherSession.token,'Leave supplies intact.',key());
  assert.equal(e.tasks.waitingForMaintenance(w.task),undefined);assert.ok(e.tasks.runnable().includes(w.task));
 }finally{e.close();}
});

test('the waitForMaintenance a worker reads, naming its task by short handle, is the one session_handoff accepts (#806)',async()=>{
 const {e,m,r,child}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);prepare(e,w.token,child);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+'\n\nThe workshop acquired red pencils.'),key());
  e.reorganizationProtect(r.token,[m.index],false,key());
  // Pi prepares arguments before executing; worker results carry short handles.
  const tools=workerTools(e,w.token,'report');
  const call=async(name:string,args:object)=>{const tool=tools.find(t=>t.name===name)!;return JSON.parse(((await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0] as any).text);};
  const refusal=await call('draft_write',{page:'index',markdown:markdown('Index',e.page(m.index).body)})
   .then(()=>assert.fail('Expected protection refusal'),error=>{assert.equal(error.code,'under_maintenance');return JSON.parse(error.message);});
  const {waitForMaintenance}=refusal;assert.match(waitForMaintenance[0].task,/^t-[a-z0-9]{6}$/);
  // The same tuple reaches the worker through draft_list's resume.
  assert.deepEqual((await call('draft_list',{})).resume.arguments.waitForMaintenance,waitForMaintenance);
  await call('session_handoff',{text:'The index draft waits for protection; its pencil fact is unconfirmed.',waitForMaintenance});
  assert.equal(e.tasks.status(w.task).state,'pending');assert.equal(e.store.get(w.session)!.state,'handed_off');
  assert.deepEqual(e.tasks.waitingForMaintenance(w.task)!.map(x=>x.task),[r.task]);
 }finally{e.close();}
});

test('a retained single-protection wait from before #765 still holds',()=>{
 const {e,m,r}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.reorganizationProtect(r.token,[m.index],false,key());
  const [wait]=blocked(e,w.token,m.index);e.tasks.handoff(w.token,'Wait for workshop protection.',key(),wait);
  const t=e.store.get(w.task)!;t.data.maintenanceWait=wait;e.store.put(t);
  assert.deepEqual(e.tasks.waitingForMaintenance(w.task),[{...wait,taskState:'running'}]);assert.ok(!e.tasks.runnable().includes(w.task));
 }finally{e.close();}
});

test('release racing an explicit wait refuses the handoff without answering or closing the writer',()=>{
 const {e,m,r}=fixture();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.reorganizationProtect(r.token,[m.index],false,key());const wait=blocked(e,w.token,m.index);
  e.reorganizationAbandon(r.token,'Leave this stage unchanged.',key());
  assert.throws(()=>e.tasks.handoff(w.token,'Wait on the old protection.',key(),wait),/maintenance_changed/);
  assert.equal(e.tasks.status(w.task).state,'running');assert.equal(e.store.get(w.session)!.state,'active');
 }finally{e.close();}
});

test('an already-admitted independent memory task runs while its peer waits',async()=>{
 const {e,m,r}=fixture();let host:Dispatcher|undefined;try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.reorganizationProtect(r.token,[m.index],false,key());
  e.tasks.handoff(w.token,'Wait for workshop maintenance.',key(),blocked(e,w.token,m.index));
  const independent=worker(e,m.memoir);e.tasks.handoff(independent.token,'Finish the independent no-change finding.',key());
  const ran:string[]=[],errors:unknown[]=[];
  host=dispatcher(e,m.memoir,async task=>{
   ran.push(task);const n=e.tasks.start(task,key(),key());prepare(e,n.token,n.entry);
   e.tasks.finish(n.token,'success','Independent work complete.',key());
  },(_,error)=>errors.push(error),noEditor);
  await host.reconcile();await host.idle();assert.deepEqual(ran,[independent.task]);assert.deepEqual(errors,[]);assert.ok(e.tasks.waitingForMaintenance(w.task));
 }finally{host?.dispose();e.close();}
});

for(const lane of ['report','dated','editor'] as const)test(`${lane} dispatcher leaves a maintenance waiter idle and admits it once after release`,async()=>{
 const f=fixture(),{e,m,r,s,child}=f;let host:Dispatcher|undefined;
 try{
  let task:string;
  if(lane==='report'){
   sendReport(e,s.token,'Check workshop guidance.',{pages:['index']});task=e.tasks.launchBatch(pendingBatch(e,m.memoir,'report')!,key()).task!;
  }else if(lane==='dated'){
   const writer=worker(e,m.memoir);prepare(e,writer.token,child);
   e.prepareEdit(writer.token,child);e.draft(writer.token,child,markdown('Workshop supplies',suppliesContext+'\n\nReview whether the workshop still needs spare pencils. #remind/2020-01-01'),key());
   e.publish(writer.token,e.review(writer.token,'Fixture review','Arrange fictional dated care.',[],key()).token,key());e.tasks.finish(writer.token,'success','Review queued.',key());
   task=e.tasks.launchDatedReview(m.memoir,key()).task!;
  }else{
   task=fixtureEditor(e,m.memoir,'Inspect workshop guidance.').task;
  }
  const n=e.tasks.start(task,key(),key());prepare(e,n.token,n.entry);for(const p of n.required)prepare(e,n.token,p);prepare(e,n.token,m.index);
  if(lane==='editor'){e.tasks.scratchpad(n.token,'Inspect the protected guidance without replacing its owner.',key());e.reorganizationCheck(n.token,{original:'Inspected the fictional published context.',preservation:'The refused proposal changes nothing.',connections:'Existing routes remain.'},key());}
  e.reorganizationProtect(r.token,[m.index],false,key());e.tasks.handoff(n.token,'Inspection remains unfinished; wait for workshop protection.',key(),blocked(e,n.token,m.index));
  const ran:string[]=[],errors:unknown[]=[];
  const run=async(id:string)=>{ran.push(id);e.tasks.start(id,key(),key());};
  const error=(_id:string,error:unknown)=>errors.push(error);
  host=dispatcher(e,m.memoir,run,error,lane==='editor'?{}:noEditor);
  for(let i=0;i<5;i++)await host.reconcile();await host.idle();assert.deepEqual(ran,[]);assert.deepEqual(errors,[]);
  e.reorganizationAbandon(r.token,'Retain existing workshop pages.',key());await new Promise<void>(resolve=>queueMicrotask(resolve));await host.idle();
  assert.deepEqual(ran,[task]);assert.deepEqual(errors,[]);assert.equal(e.tasks.status(task).state,'running');
 }finally{host?.dispose();e.close();}
});
