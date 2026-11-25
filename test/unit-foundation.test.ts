import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import {setupUnit} from './native-helpers.ts';
import assert from 'node:assert/strict';
import {mkdtempSync,renameSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine,UnitCatalog} from '../src/unit.ts';
import {Engine} from '../src/engine/core.ts';
import {Branch,PageGraph} from '../src/engine/page-graph.ts';
import {row,id} from '../src/store.ts';
import {storeSnapshot,snapshotPages} from '../src/review-snapshots.ts';
import {fixtureTeaching,prepare,markdown,fixtureScribe} from './helpers.ts';
import {HostState} from '../src/host-state.ts';
import {enrollDogfood,recordFeedback} from '../src/test-feedback.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {sendReport} from './helpers.ts';
const lead='The workshop preserves practical observations so volunteers can prepare a shared session from a common understanding. This record separates the purpose of the guidance from the specific details supplied below, allowing later readers to distinguish established instructions from a fictional example. Each contribution should keep its source and uncertainty intact while improving how the subject is explained. Related pages provide more detail when it helps a particular task; following those routes remains a choice, and the present page supplies the context needed to decide which detail is useful.';
const key=()=>crypto.randomUUID();
const fixture=setupUnit;
test('resource authority ignores portable legacy rows and attaching resources does not attach feedback',()=>{
 const f=fixture(),{e,m}=f,host=new HostState(join(f.root,'host.sqlite'));
 try{
  assert.throws(()=>e.store.put(row('resource','portable-only','',{available:false,providerRetry:{nextRetryAt:'2099-01-01T00:00:00.000Z'}})),/unit_host_private_record/);
  assert.equal(e.resource('portable-only'),undefined);assert.deepEqual(e.pausedResources(['portable-only']),[]);
  assert.throws(()=>e.setResource('provider',true),{code:'host_resources_required'});
  assert.throws(()=>e.resourceEffect('no-host',{},()=>1),{code:'host_resources_required'});
  e.attachResourceState(host);assert.throws(()=>e.feedbackStore,{code:'host_feedback_required'});
  e.setResource('provider',true);e.configureInternalExecution(m.memoir,'provider');
  host.put(row('resource','unconfigured','',{available:false,providerRetry:{nextRetryAt:'2098-01-01T00:00:00.000Z'}}));
  assert.equal(e.resource('portable-only'),undefined);assert.deepEqual(e.configuredResources().map(r=>r.id),['provider']);
  assert.equal(e.work.pending([m.memoir],[]).wake,null,'Neither portable nor unconfigured resource rows schedule work.');
  assert.equal(host.list('dogfood-context').length,0);assert.equal(e.store.get('provider'),undefined);
 }finally{e.close();host.close();}
});
test('native batch and account observations use host availability without private diagnostics or task disclosure',()=>{
 const f=fixture(),{e,m}=f,host=new HostState(join(f.root,'host.sqlite'));
 try{
  e.attachResourceState(host);assert.throws(()=>e.feedbackStore,{code:'host_feedback_required'});
  e.setResource('simulation',true);e.configureInternalExecution(m.memoir,'simulation');
  const batch=sendReport(e,f.s.token,'Investigate the fictional local concern.').batch;
  const task=e.tasks.launchBatch(batch,key()).task;
  e.store.put(row('task','PRIVATE-task',m.editor,{role:'report',resource:'simulation',assignment:'PRIVATE-assignment'},'','','running'));
  const resource=e.resource('simulation')!;resource.data={available:false,providerRetry:{reason:'PRIVATE-diagnostic'}};e.resources.put(resource);
  const writes=[e.store.writes,host.writes],owner=accountMonitor(e,f.owner.token,{view:'open'}) as any;
  assert.equal(e.batches.wait(f.s.token,batch).progress,'paused');
  assert.equal(owner.requests[0].status,'paused');
  assert.deepEqual(owner.processingHealth.problems,[{task,state:'resource_paused'},{scope:'private_processing',state:'resource_paused'}]);
  assert.doesNotMatch(JSON.stringify(owner),/PRIVATE/);assert.deepEqual([e.store.writes,host.writes],writes);
  const member=e.createCredential(m.memoir,'Member'),visible=accountMonitor(e,member.token,{view:'open'}) as any;
  // This member did not submit the owner's paused report. Health must not
  // disclose its task ID, even though both accounts use the same processor.
  assert.deepEqual(visible.processingHealth.problems,[]);assert.deepEqual(visible.requests,[]);
  assert.ok(!JSON.stringify(visible).includes(task));assert.doesNotMatch(JSON.stringify(visible),/PRIVATE/);
  e.setResource('simulation',true);assert.equal(e.batches.wait(f.s.token,batch).progress,'queued');
  assert.equal((accountMonitor(e,f.owner.token,{view:'open'}) as any).processingHealth.state,'no_recorded_problem');
  assert.equal(e.store.list('resource').length,0);assert.equal(host.list('dogfood-context').length,0);
 }finally{e.close();host.close();}
});
test('native scribe tasks keep explicit reading obligations and fixed private-editor preparation',()=>{const f=fixture(),{e,unit}=f;try{
 for(const role of ['report','editor'] as const){
  let task:string;
  if(role==='editor'){
   const fixtureEdit1=fixtureEditor(e,e.session(f.s.token).memoir,'Organize the fictional subject.',['sys_testing'],key());
   task=fixtureEdit1.task!;
  }else task=fixtureScribe(e,unit.memoir,{assignment:'Check the fictional subject.',required:['sys_testing']}).task;
  const s=e.tasks.start(task,key(),key());assert.ok(s.required.includes('sys_testing'));prepare(e,s.token,s.entry);for(const p of s.required.filter(p=>p!=='sys_testing'))prepare(e,s.token,p);
  assert.equal(e.preparationStatus(s.token,'sys_testing').at(-1)!.delivered,false);
  assert.throws(()=>e.find(s.token,unit.memoir,'index'),{code:'task_preparation'});
  prepare(e,s.token,'sys_testing');assert.doesNotThrow(()=>e.find(s.token,unit.memoir,'index'));
 }
 for(const role of ['report'] as const){
  const task=fixtureScribe(e,unit.editor.scope,{assignment:'Retain the private fictional decision.'}).task;
  assert.deepEqual(e.store.get(task)!.data.required,['sys_editor-memory-writing']);
 }
}finally{e.close();}});
test('native page creation prepares only actual companion paths and ordinary reads grant no edit credit',t=>{const f=fixture(),{e,unit}=f;try{
 const w=writer(e,unit.memoir),root=unit.ordinary.root;prepare(e,w.token,root);
 assert.equal(e.store.list('edit-preparation',{actor:e.session(w.token).id}).length,0);
 assert.throws(()=>e.draft(w.token,root,markdown('Index',lead+'\n\nWorkshop knowledge has a useful detail.'),key()),{code:'edit_preparation_required'});
 const before=e.prepareEdit(w.token,root);assert.equal(before.old.length,1);assert.equal(before.proposed.length,1);
 const child=e.draft(w.token,null,markdown('Detail',lead+'\n\nThis detail preserves a fictional workshop observation.'),key()).page;
 e.draft(w.token,root,markdown('Index',`${lead}\n\nWorkshop knowledge has a useful detail.\n\n[[${child}]] explains the observation.`),key());
 assert.throws(()=>e.review(w.token,'Add detail','Keep the observation discoverable.',[],key()),{code:'edit_preparation_required'});
 const parent=e.prepareEdit(w.token,root),detail=e.prepareEdit(w.token,child);
 assert.deepEqual(detail.old,[]);assert.deepEqual(detail.proposed.map(p=>p.page),[root,child]);
 const review=e.review(w.token,'Add detail','Keep the observation discoverable.',[],key());e.publish(w.token,review.token,key());
 assert.equal(e.page(child).parent,root);
 t.diagnostic(JSON.stringify({scenario:'native-create-child',explicitEditPreparationCalls:3,pathEntries:before.old.length+before.proposed.length+parent.old.length+parent.proposed.length+detail.old.length+detail.proposed.length,distinctTargets:2,nonemptyCompanions:0}));
}finally{e.close();}});
function writer(e:Engine,memoir:string){const task=fixtureScribe(e,memoir,{assignment:'Check the fictional local prose.'}).task,w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);return w;}
const checks={original:'Inspected fictional source context.',preservation:'Preserve the policy purpose and its scope.',connections:'Keep the workshop routes useful.'};
function policy(f:ReturnType<typeof fixture>){const launch=fixtureEditor(f.e,f.unit.memoir,'Set the fictional editorial policy.',[],key());const w=f.e.tasks.start(launch.task!,key(),key());prepare(f.e,w.token,w.entry);for(const p of w.required)prepare(f.e,w.token,p);f.e.tasks.scratchpad(w.token,'Preserve the workshop policy and its intended audience.',key());f.e.reorganizationCheck(w.token,checks,key());f.e.reorganizationProtect(w.token,[f.unit.ordinary.root],false,key());f.e.prepareEdit(w.token,f.unit.ordinary.root);return w;}
function approve(e:Engine,review:ReturnType<Engine['review']>){const v=e.tasks.start(review.reviewers![0],key(),key());prepare(e,v.token,v.entry);for(const p of v.required)prepare(e,v.token,p);const packet=e.reviewStage(v.token);const read=(version:'old'|'proposed',page:string)=>{const r=e.reviewPage(v.token,version,page);if(r.status==='withheld'){for(const p of r.missing!)read(version,p.id);e.reviewPage(v.token,version,page);}};for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Verified policy scope.',key());}
test('unit Store enforces SQL ownership, sealed corpus and descriptor, and evidence remains receiver-owned',()=>{const f=fixture(),{e,unit}=f;try{
 assert.deepEqual(e.store.list('memoir').map(r=>r.data.kind).sort(),['editor','ordinary','system']);
 const foreign=id('m');assert.throws(()=>e.store.put(row('page',id('p'),foreign,{})),/unit.*ownership/);
 assert.throws(()=>e.store.event(foreign,'x','private','x','x',{},e.now()),/unit.*ownership/);
 assert.throws(()=>e.store.db.prepare('UPDATE records SET memoir=? WHERE id=?').run(foreign,unit.ordinary.root),/unit.*ownership/);
 assert.throws(()=>e.store.put(row('page',id('p'),unit.memoir,{...e.page(unit.ordinary.root),memoir:foreign})),/unit_payload_ownership/);
 assert.throws(()=>e.store.db.prepare('UPDATE config SET value=? WHERE key=?').run('{}','unit-descriptor'),/unit_descriptor_immutable/);
 assert.throws(()=>e.store.put(row('page','sys_new','system',{})),/unit.*ownership/);
 assert.throws(()=>e.store.db.prepare('DELETE FROM records WHERE id=?').run('sys_index'),/unit_system_immutable/);
 const source={...e.page(unit.ordinary.root),memoir:foreign},a=storeSnapshot(e.store.db,unit.memoir,[source]),b=storeSnapshot(e.store.db,unit.memoir,[source]);assert.deepEqual(a,b);
 assert.deepEqual(snapshotPages(e.store.db,a),[source]);assert.equal(e.store.list('review-snapshot-page')[0].memoir,unit.memoir);
 // @ts-expect-error Missing descriptor is deliberately refused before opening storage.
 assert.throws(()=>new Engine(join(f.directory,'unit.sqlite')),/unit_descriptor_required/);
}finally{e.close();}});
test('companion-only policy publication and absence freshness use normal review/commit',()=>{const f=fixture(),{e,unit}=f;try{
 const a=writer(e,unit.memoir);prepare(e,a.token,unit.ordinary.root);
 assert.throws(()=>e.draft(a.token,unit.ordinary.root,markdown('Index',lead+'\n\nThis is useful fictional local prose.'),key()),{code:'edit_preparation_required'});
 e.prepareEdit(a.token,unit.ordinary.root);assert.throws(()=>e.draft(a.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Keep subjects discoverable.'}),key(),'editorial-rules'),{code:'companion_policy_authority'});
 const p=policy(f);e.draft(p.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Keep subjects discoverable.'}),key(),'editorial-rules');const r=e.review(p.token,'Editorial scope','Authorized policy only.',[],key());approve(e,r);e.publish(p.token,r.token,key());
 assert.equal(e.store.list('companion-revision').length,1);
 assert.throws(()=>e.draft(a.token,unit.ordinary.root,markdown('Index',lead+'\n\nThis is useful fictional local prose.'),key()),{code:'edit_preparation_required'});
 const path=e.prepareEdit(a.token,unit.ordinary.root);assert.equal(path.proposed[0].text,ruleDocument({thisPage:'',everythingBelow:'Keep subjects discoverable.'}));
 e.draft(a.token,unit.ordinary.root,markdown('Index',lead+'\n\nThis is useful fictional local prose.'),key());const reviewed=e.review(a.token,'Clarify','Keep useful context.',[],key());e.publish(a.token,reviewed.token,key());assert.match(e.page(unit.ordinary.root).body,/useful fictional/);
 const ordinary=e.createCredential(unit.memoir,'Reader'),s=e.contexts.open(ordinary.token,key());prepare(e,s.token,s.entry);assert.doesNotMatch(e.read(s.token,unit.ordinary.root).markdown??'',/Keep subjects discoverable/);assert.throws(()=>e.read(s.token,unit.editor.root),{code:'unavailable'});
}finally{e.close();}});
test('catalog opens only selected unit; inactive placement fails closed',()=>{const f=fixture();try{const b=createUnitEngine(join(f.root,'b'),'Sibling',key(),{systemPages:fixtureTeaching});const catalog=new UnitCatalog(f.root);catalog.register(f.unit.memoir,f.directory);catalog.register(b.unit.memoir,join(f.root,'b'));b.engine.close();renameSync(join(f.root,'b'),join(f.root,'absent-b'));const a=catalog.open(f.unit.memoir);try{assert.equal(a.page(f.unit.ordinary.root).memoir,f.unit.memoir);}finally{a.close();}
 f.e.close();const path=join(f.directory,'unit.json'),d=JSON.parse(readFileSync(path,'utf8'));d.lifecycle='fenced';writeFileSync(path,JSON.stringify(d));assert.throws(()=>openUnitEngine(f.directory),/inactive/);
}catch(error){try{f.e.close();}catch{}throw error;}});
test('shared provider resource stays host-private and pauses all attached unit tasks',()=>{const f=fixture(),b=createUnitEngine(join(f.root,'b'),'Sibling',key(),{systemPages:fixtureTeaching}),host=new HostState(join(f.root,'host-private.sqlite'));try{
 f.e.attachResourceState(host);b.engine.attachResourceState(host);f.e.setResource('provider',true);f.e.configureInternalExecution(f.unit.memoir,'provider');b.engine.configureInternalExecution(b.unit.memoir,'provider');b.engine.fund(b.unit.memoir,10000,key());const a=writer(f.e,f.unit.memoir),w=writer(b.engine,b.unit.memoir);f.e.setResource('provider',false);for(const [e,token] of [[f.e,a.token],[b.engine,w.token]] as const)assert.throws(()=>e.funding.checkTaskResources(e.session(token).data.task!),{code:'resource_pause'});assert.equal(f.e.store.list('resource').length,0);assert.equal(b.engine.store.list('resource').length,0);
}finally{f.e.close();b.engine.close();host.close();}});
test('companion review refresh, public history and held-draft discovery preserve actual-context credit',()=>{const f=fixture(),{e,unit}=f;try{
 const a=writer(e,unit.memoir);prepare(e,a.token,unit.ordinary.root);e.prepareEdit(a.token,unit.ordinary.root);e.draft(a.token,unit.ordinary.root,markdown('Index',lead+'\n\nThis page preserves useful fictional workshop knowledge.'),key());const old=e.review(a.token,'Clarify','A local prose change.',[],key());
 const p=policy(f);e.draft(p.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Explain every useful route.'}),key(),'editorial-rules');const policyReview=e.review(p.token,'Policy','Authorized local policy.',[],key());approve(e,policyReview);e.publish(p.token,policyReview.token,key());
 assert.throws(()=>e.publish(a.token,old.token,key()));e.prepareEdit(a.token,unit.ordinary.root);const fresh=e.review(a.token,'Clarify','A local prose change under the current policy.',[],key());e.publish(a.token,fresh.token,key());
 const ordinary=e.createCredential(unit.memoir,'Reader'),reader=e.contexts.open(ordinary.token,key());prepare(e,reader.token,reader.entry);
 const publicPolicy=e.readDocument(reader.token,unit.ordinary.root,'editorial-rules');assert.equal(publicPolicy.markdown,ruleDocument({thisPage:'',everythingBelow:'Explain every useful route.'}));assert.equal(publicPolicy.writingCredit,false);assert.equal(e.readDocument(reader.token,unit.ordinary.root,'editorial-rules',publicPolicy.revision!).markdown,publicPolicy.markdown);assert.throws(()=>e.readDocument(reader.token,unit.editor.root,'editorial-rules'),{code:'unavailable'});
 const next=policy(f);e.draft(next.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Explain useful routes and their intended readers.'}),key(),'editorial-rules');assert.equal(e.tasks.draftList(next.token).items[0].editorialRules?.operation,'draft_read');
 e.tasks.handoff(next.token,'Continue the authorized policy draft.',key());const resumed=e.tasks.start(e.session(next.token,false).data.task!,key(),key());prepare(e,resumed.token,resumed.entry);for(const p of resumed.required)prepare(e,resumed.token,p);prepare(e,resumed.token,unit.ordinary.root);e.prepareEdit(resumed.token,unit.ordinary.root);
 assert.throws(()=>e.review(resumed.token,'Policy','Continue the retained policy.',[],key()),{code:'companion_draft_unread'});assert.match(e.draftReadCompared(resumed.token,unit.ordinary.root,false,'editorial-rules').markdown!,/intended readers/);e.revertDraft(resumed.token,unit.ordinary.root,key(),'editorial-rules');assert.equal(e.tasks.draftList(resumed.token).items.length,0);
}finally{e.close();}});
test('host effects survive unit rollback once and independent units share the serialized authority',()=>{const f=fixture(),b=createUnitEngine(join(f.root,'b'),'Sibling',key(),{systemPages:fixtureTeaching}),host=new HostState(join(f.root,'host-private.sqlite')),peer=new HostState(join(f.root,'host-private.sqlite'));try{
 f.e.attachResourceState(host);b.engine.attachResourceState(peer);f.e.setResource('provider',true);
 const step=(e:Engine)=>e.resourceEffect('attempt-1',{resource:'provider'},()=>{const r=e.resource('provider')!;r.data.failures=(r.data.failures??0)+1;e.resources.put(r);return r.data.failures;});
 assert.throws(()=>f.e.store.transaction(()=>{step(f.e);throw Error('unit rollback');}),/unit rollback/);assert.equal(step(f.e),1);assert.equal(step(b.engine),2);assert.equal(host.get('provider')!.data.failures,2);
 const page=f.e.store.get('sys_index')!;assert.throws(()=>f.e.store.db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?,?,?)').run(page.id,'source',f.unit.memoir,'','','active','{}',null),/unit_evidence_immutable/);assert.equal(f.e.store.get(page.id)!.memoir,'system');
}finally{f.e.close();b.engine.close();host.close();peer.close();}});
test('host feedback replays one submission after unit rollback and ordinary export retains only its policy audience',()=>{const f=fixture(),host=new HostState(join(f.root,'host-private.sqlite'));try{
 f.e.attachFeedbackState(host);enrollDogfood(f.e,f.s.session);const session=f.e.session(f.s.token),submission={key:'unsent:1',at:f.e.now()};
 assert.throws(()=>f.e.store.transaction(()=>{recordFeedback(f.e,session,'Fictional tool observation.',submission);throw Error('unit rollback');}),/unit rollback/);recordFeedback(f.e,session,'Fictional tool observation.',{...submission,intakeRelease:'f'.repeat(40)});assert.equal(host.list('developer-feedback').length,1);
 assert.equal(host.list('developer-feedback')[0].data.intakeRelease,undefined,'Retry never fills in an unknown historical release.');
 assert.throws(()=>recordFeedback(f.e,session,'Different observation.',submission),{code:'feedback_operation_reused'});assert.equal(f.e.store.list('developer-feedback').length,0);
 const p=policy(f);f.e.draft(p.token,f.unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Explain useful routes.'}),key(),'editorial-rules');const reviewed=f.e.review(p.token,'Policy','Authorized local policy.',[],key());approve(f.e,reviewed);f.e.publish(p.token,reviewed.token,key());
 f.e.store.put(row('source',id('s'),f.unit.editor.scope,{title:'Private editor sentinel',content:'PRIVATE-DO-NOT-EXPORT'}));
 const snapshot=exportSnapshot(f.e.store,f.unit.memoir,m=>m===f.unit.memoir||m==='system');assert.equal(snapshot.companions?.length,1);assert.equal(snapshot.companionHistory?.length,1);assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE-DO-NOT-EXPORT/);
}finally{f.e.close();host.close();}});


test('native branches share fixed system lookup without reading another live memoir',()=>{
 const f=fixture(),{e,unit}=f;try{
  const branch=new Branch(e.store,unit.memoir,new Map(e.store.list<any>('page',{memoir:unit.memoir,state:'active'}).map(r=>[r.id,r.data])),new Set());
  const graph=new PageGraph(branch);assert.equal(graph.named('system','index')[0].id,'sys_index');
  const reads=e.store.reads,rows=e.store.rowsRead;
  assert.equal(graph.copy().named('system','external')[0].id,'sys_external');
  assert.equal(graph.named('system','index')[0].id,'sys_index');
  assert.deepEqual([e.store.reads,e.store.rowsRead],[reads,rows]);
  assert.deepEqual(graph.named(unit.editor.scope,'index'),[]);
  assert.equal(graph.get(unit.editor.root),undefined);
 }finally{e.close();}
});
