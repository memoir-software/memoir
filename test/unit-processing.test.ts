import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,realpathSync,rmSync,existsSync,readFileSync,chmodSync,symlinkSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine,fenceUnitSource} from '../src/unit.ts';
import {LocalProcessing} from '../src/local-processing.ts';
import {localAdmin,fundLocalUnit} from '../src/local-admin.ts';
import {releasedLocalStorage} from './released-local-storage.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {Store} from '../src/store.ts';
import {Engine} from '../src/engine/core.ts';
import {exitStatus,HELD_EXIT,localProcess} from '../src/local-process.ts';
import {fixtureConfig,scriptedExecutor,type ScriptAction} from './fixtures/local-processing-script.ts';
import {prepare} from './helpers.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
const key=()=>crypto.randomUUID(),pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const testimony='The workshop accepts deliveries until 17:00.';
const opening='This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.';
const orientation='The workshop record keeps delivery arrangements available to the people preparing shared activities. A recorded deadline describes the supplied instruction, not an assumption about every future event or a promise that a particular delivery has been booked. Staff can use the retained testimony to check what was actually said and distinguish it from their own planning choices. Later contributions can explain changed conditions while preserving the earlier account as history. This index introduces that purpose and keeps the current delivery instruction together with its evidence for future readers.';
const publishedProse=opening+' '+orientation+'\n\nThe fictional testimony says the workshop accepts deliveries until 17:00.[^deadline]';
const reply='Retained the fictional deadline with its original testimony.';
const publishedBody=(source:string)=>publishedProse+'\n\n[^deadline]: '+source;
async function until(check:()=>boolean){const start=Date.now();while(!check()){if(Date.now()-start>60_000)throw Error('Fixture state timeout');await pause(1);}}
function fixture(t:any,available=true){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-unit-process-'))),directory=join(root,'workshop'),host=join(root,'host.sqlite');
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const {engine,unit}=createUnitEngine(directory,'Fictional workshop','create');
 const owner=engine.createCredential(unit.memoir,'Fictional owner','owner');engine.close();
 localAdmin(['unit-fund',directory,'100000','initial']);localAdmin(['host-resource',host,fixtureConfig.resource,available?'available':'paused']);
 return {root,directory,host,unit,owner};
}
function intake(f:ReturnType<typeof fixture>){
 const e=openUnitEngine(f.directory);
 try{const s=e.contexts.open(f.owner.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,f.unit.ordinary.root);
 e.unsent.source(s.token,f.unit.memoir,{title:'Fictional testimony',content:testimony},key());
 e.unsent.add(s.token,f.unit.memoir,{kind:'report',text:'Remember the delivery deadline.'},key());return e.unsent.send(s.token,f.unit.memoir,key()).batches[0].batch;
 }finally{e.close();}
}
const result=(context:any,name:string)=>JSON.parse(context.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
function executor(){return scriptedExecutor({buildActions:(e,task)=>{
 const t=e.store.get(task)!;assert.equal(t.data.role,'report','This owner must exercise the ordinary publication script, never the shared no-change fallback.');
 const batch=e.store.get(t.data.batch)!,sources:string[]=batch.data.sources,index=e.store.unit!.ordinary.root;
 const call=(name:string,args:any):ScriptAction=>()=>({name,arguments:args});
 return [call('read',{page:index}),call('batch_read',{}),...sources.map(source=>call('source_read',{source})),call('edit_prepare',{page:index}),
 call('draft_write',{page:index,markdown:`---\nrequires: []\n---\n# Index\n\n${publishedBody(sources[0])}`}),
 call('publication_review',{summary:'Retain deadline',explanation:'Save the exact fictional testimony.',sources}),
 c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
 ...batch.data.items.map((item:any)=>call('item_confirm',{item:item.item,result:'saved',pages:[index]})),
 call('task_finish',{outcome:'success',completion:reply})];
 }});}

function saved(e:Engine,f:ReturnType<typeof fixture>,batch:string){
 const b=e.store.get(batch)!;assert.equal(b.state,'replied');assert.equal(b.data.kind,'report');
 const task=e.store.get(b.data.task)!;assert.equal(task.data.role,'report');assert.equal(task.state,'finished');
 const publications=e.store.list('publication',{parent:task.id});assert.equal(publications.length,1);
 assert.deepEqual(publications[0].data.sources,b.data.sources);
 assert.equal(e.page(f.unit.ordinary.root).body,publishedBody(b.data.sources[0]));
 assert.equal(e.store.get(b.data.sources[0])!.data.content,testimony);
 assert.equal(b.data.reply.text,reply+'\n\nItem 1: saved in “Index” (index).');assert.equal(b.data.reply.task,task.id);assert.equal(b.data.reply.outcome,'success');
 assert.deepEqual(Object.values(b.data.confirmations).map((c:any)=>({result:c.result,pages:c.pages,omitted:c.omitted})),[{result:'saved',pages:[f.unit.ordinary.root],omitted:[]}]);
 for(const type of ['publication','reply'])assert.equal(e.store.db.prepare('SELECT COUNT(*) AS n FROM events WHERE subject=? AND type=?').get(task.id,type)!.n,1);
 return {batch:b,publication:publications[0]};
}

test('admitted unit processes a contribution through the durable tools and fresh private-safe reading',async t=>{
 const f=fixture(t),batch=intake(f);let durable='',retained='';const execute=executor();
 const enable=Engine.prototype.enableSearchIndexing;
 t.mock.method(Engine.prototype,'enableSearchIndexing',function(this:Engine,options?:Parameters<Engine['enableSearchIndexing']>[0]){return enable.call(this,{...options,delayMs:0});});
 const sibling=createUnitEngine(join(f.root,'sibling'),'Fictional sibling','sibling');sibling.engine.close();renameSync(join(f.root,'sibling'),join(f.root,'absent-sibling'));
 const p=new LocalProcessing(f.directory,fixtureConfig,(e,task,limits)=>{durable=limits.durable!.storageDir;return execute(e,task,limits);},{unitHostState:f.host});
 const indexed:string[]=[];p.engine.configureSearch({identity:'fictional-processor-index',maxTokens:2048,dimensions:4,
 supportsMemoir:m=>m===f.unit.memoir,async embed(text,assertAccess){assertAccess?.();indexed.push(text);return {tokens:3,vector:[1,0,0,0]};},close(){}},':memory:');
 const indexer=(p.engine as any).indexer;assert.ok(indexer,'the native constructor enables indexing without an extra caller step');
 try{const summary=await p.drain();assert.deepEqual(summary.errors,[]);assert.equal(summary.reason,'drained');assert.ok(summary.calls>0);
 assert.deepEqual(p.ordinaryMemoirs,[f.unit.memoir]);assert.deepEqual([...p.memoirs],[f.unit.memoir,f.unit.editor.scope]);
 const effects=saved(p.engine,f,batch);retained=JSON.stringify(effects);assert.equal(p.engine.store.list('resource').length,0);assert.equal(durable,join(f.directory,'durable'));
 const reader=p.engine.createCredential(f.unit.memoir,'Fictional ordinary reader'),s=p.engine.contexts.open(reader.token,key());prepare(p.engine,s.token,s.entry);
 assert.equal(p.engine.read(s.token,f.unit.ordinary.root).markdown,`# Index\n\n${publishedProse}\n`);assert.throws(()=>p.engine.read(s.token,f.unit.editor.root),{code:'unavailable'});
 assert.ok(p.engine.store.db.prepare('SELECT 1 FROM history_order WHERE memoir=?').get(f.unit.memoir));
 const history=p.engine.pageHistory(s.token,f.unit.ordinary.root);assert.equal(history.revisions[0].publication,effects.publication.id);
 const historical=p.engine.historyRead(s.token,f.unit.ordinary.root,history.revisions[0].revision);
 assert.equal(historical.status,'delivered');assert.ok('markdown' in historical);assert.equal(historical.markdown,`# Index\n\n${publishedProse}\n`);
 const original=p.engine.historyRead(s.token,f.unit.ordinary.root,history.revisions[1].revision);
 assert.equal(original.status,'delivered');assert.ok('markdown' in original);assert.equal(original.markdown,`# Index\n\n${opening}\n`);
 assert.equal(p.engine.sourceRead(s.token,effects.batch.data.sources[0]).content,testimony);
 await indexer.settled();assert.deepEqual(indexed,['Index\n\n'+publishedProse]);
 }finally{await p.close();}
 assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
 const again=new LocalProcessing(f.directory,fixtureConfig,async()=>assert.fail('Completed work must not restart'),{unitHostState:f.host});try{assert.equal((await again.drain()).calls,0);assert.equal(JSON.stringify(saved(again.engine,f,batch)),retained);}finally{await again.close();}
});

test('shared host changes wake a unit watch while quiet checks do not reconcile',async t=>{
 const f=fixture(t,false),batch=intake(f),p=new LocalProcessing(f.directory,fixtureConfig,executor(),{unitHostState:f.host});
 try{const watching=p.watch();await until(()=>p.metrics.reconciliations>0);await pause(25);
 assert.equal(p.metrics.calls,0);const before=p.metrics.reconciliations;await p.checkChanges();await p.checkChanges();assert.equal(p.metrics.reconciliations,before);
 localAdmin(['host-resource',f.host,fixtureConfig.resource,'available']);await p.checkChanges();await until(()=>p.engine.store.get(batch)!.state==='replied');
 const retained=JSON.stringify(saved(p.engine,f,batch));await p.checkChanges();const after=p.metrics.reconciliations,calls=p.metrics.calls;
 await p.checkChanges();await p.checkChanges();assert.equal(p.metrics.reconciliations,after);assert.equal(p.metrics.calls,calls);assert.equal(JSON.stringify(saved(p.engine,f,batch)),retained);
 p.stop();const summary=await watching;assert.deepEqual(summary.errors,[]);assert.ok(summary.calls>0);
 }finally{await p.close();}
});

test('unit selection, forwarding, missing authority and accounting mismatch refuse without workers',async t=>{
 const f=fixture(t),execute=async()=>assert.fail('No worker may start');
 for(const ordinaryMemoirs of [[],[f.unit.editor.scope],['m_'+'0'.repeat(32)]])assert.throws(()=>new LocalProcessing(f.directory,{...fixtureConfig,ordinaryMemoirs},execute,{unitHostState:f.host}),{code:'processing_memoir_selection'});
 assert.throws(()=>new LocalProcessing('/missing-unit',fixtureConfig,execute,{unitHostState:'/missing-host',feedback:{repository:'fictional/private'}}),{code:'unit_processing_feedback_unsupported'});
 assert.throws(()=>new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:join(f.root,'missing.sqlite')}),{code:'host_state_missing'});
 localAdmin(['host-resource',f.host,'another-resource','available']);assert.throws(()=>new LocalProcessing(f.directory,{...fixtureConfig,resource:'missing'},execute,{unitHostState:f.host}),{code:'resource_unconfigured'});
 const accounting={kind:'api-equivalent' as const,unknownUsageMicrodollars:1,prices:[{provider:'simulation',api:'openai-responses',model:'local-script',source:'https://example.invalid/prices',asOf:'2026-11-02',rates:{input:1,output:1,cacheRead:0,cacheWrite:0}}]};
 assert.throws(()=>new LocalProcessing(f.directory,{...fixtureConfig,accounting},execute,{unitHostState:f.host}),{code:'accounting_cutover_required'});
 assert.equal(existsSync(join(f.directory,'processing-owner.json')),false);
 fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fence'});
 assert.throws(()=>new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:f.host}),{code:'unit_fenced'});
});

test('native test enrollment retains report feedback outside the unit and survives processor restart',async t=>{
 const f=fixture(t),batch=intake(f),p=new LocalProcessing(f.directory,fixtureConfig,scriptedExecutor(),{unitHostState:f.host,testMode:true});
 try{
  assert.ok([...p.engine.internalExecution.values()].every(c=>c.testMode));
  assert.equal(p.engine.internalExecution.size,2,'ordinary and private editor memory both enroll newly created tasks');
  const result=await p.drain();assert.deepEqual(result.errors,[]);assert.equal(result.reason,'drained');
  const task=p.engine.store.get(p.engine.store.get(batch)!.data.task)!;
  assert.ok(task.data.required.includes('sys_testing'));assert.equal(task.state,'finished');
  assert.equal(p.engine.store.list('developer-feedback').length,0);
  const view=inspectDeveloperFeedback(f.host);assert.equal(view.items.length,1);assert.equal(view.items[0].role,'report');
  assert.match(view.items[0].text,/Scripted mechanics only/);assert.ok(view.recentContexts.every(c=>c.reflection==='retained'));
  assert.doesNotMatch(JSON.stringify(view),new RegExp(f.owner.token));
 }finally{await p.close();}
 const retained=inspectDeveloperFeedback(f.host).items;
 const again=new LocalProcessing(f.directory,fixtureConfig,async()=>assert.fail('Completed report must not repeat'),{unitHostState:f.host});
 try{assert.equal((await again.drain()).calls,0);assert.deepEqual(inspectDeveloperFeedback(f.host).items,retained);}finally{await again.close();}
});

test('task preparation preserves participation across enable and disable without changing old tasks',async t=>{
 const f=fixture(t),oldBatch=intake(f),prior=openUnitEngine(f.directory);
 let oldTask:string;
 const priorHost=openHostStateFile(f.host);
 try{prior.attachResourceState(priorHost);prior.configureInternalExecution(f.unit.memoir,fixtureConfig.resource);oldTask=prior.tasks.launchBatch(oldBatch,key()).task;}finally{prior.close();priorHost.close();}
 const seen:boolean[]=[],execute=scriptedExecutor();
 const enabled=new LocalProcessing(f.directory,fixtureConfig,(e,task,limits)=>{seen.push(!!limits.testMode);return execute(e,task,limits);},{unitHostState:f.host,testMode:true});
 let enrolledTask:string;
 try{
  assert.ok(!enabled.engine.store.get(oldTask!)!.data.required.includes('sys_testing'));
  assert.deepEqual((await enabled.drain()).errors,[]);assert.deepEqual(seen,[false]);
  const s=enabled.engine.contexts.open(f.owner.token,key());prepare(enabled.engine,s.token,s.entry);prepare(enabled.engine,s.token,f.unit.editor.root);
  enabled.engine.unsent.add(s.token,f.unit.editor.scope,{kind:'report',text:'Fictional private-editor-memory reader experience: no edit needed.'},key());
  const batch=enabled.engine.unsent.send(s.token,f.unit.editor.scope,key()).batches[0].batch;
  enrolledTask=enabled.engine.tasks.launchBatch(batch,key()).task;
  assert.ok(enabled.engine.store.get(enrolledTask)!.data.required.includes('sys_testing'));
 }finally{await enabled.close();}
 const disabled=new LocalProcessing(f.directory,fixtureConfig,(e,task,limits)=>{seen.push(!!limits.testMode);return execute(e,task,limits);},{unitHostState:f.host});
 try{
  assert.deepEqual((await disabled.drain()).errors,[]);assert.deepEqual(seen,[false,true]);
  assert.equal(disabled.engine.store.get(enrolledTask!)!.state,'finished');
  const view=inspectDeveloperFeedback(f.host);assert.equal(view.items.length,1);assert.equal(view.items[0].role,'report');
  assert.doesNotMatch(JSON.stringify(view),/Fictional private-editor-memory reader experience/);
 }finally{await disabled.close();}
});

test('native editor reflects through its real worker tools',async t=>{
 const f=fixture(t),e=openUnitEngine(f.directory);
 try{const s=e.contexts.open(f.owner.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,f.unit.ordinary.root);
  e.unsent.add(s.token,f.unit.memoir,{kind:'message',text:'Consider whether the fictional workshop needs a new route.'},key());e.unsent.send(s.token,f.unit.memoir,key());
 }finally{e.close();}
 const execute=scriptedExecutor({buildActions:(e,task)=>{
  assert.equal(e.store.get(task)!.data.role,'editor');
  const call=(name:string,args:any):ScriptAction=>()=>({name,arguments:args});
  return [call('read',{page:f.unit.ordinary.root}),call('read',{page:f.unit.editor.root}),call('editor_inbox',{}),
   c=>({name:'editor_message_read',arguments:{message:result(c,'editor_inbox').messages[0].id}}),
   call('editor_consider',{text:'No new route is needed for this fictional check.'}),
   call('feedback',{text:'Fictional editor reflection: inspection was useful; no private deliberation is included.'}),
   call('task_finish',{outcome:'success',completion:'Considered the fictional request; no change needed.'})];
 }});
 const p=new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:f.host,testMode:true});
 try{const summary=await p.drain();assert.deepEqual(summary.errors,[]);assert.deepEqual(summary.held,[]);assert.equal(summary.reason,'drained');
  assert.deepEqual(inspectDeveloperFeedback(f.host).items.map(i=>i.role),['editor']);
 }finally{await p.close();}
});

test('unit processing refuses concurrent ownership and leaves the active processor intact',async t=>{
 const f=fixture(t),execute=async()=>assert.fail('No work expected'),p=new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:f.host});
 try{const before=readFileSync(join(f.directory,'processing-owner.json'));
 assert.throws(()=>new LocalProcessing(f.directory,fixtureConfig,execute,{unitHostState:f.host}),{code:'processing_owned'});
 assert.deepEqual(readFileSync(join(f.directory,'processing-owner.json')),before);assert.equal((await p.drain()).calls,0);
 }finally{await p.close();}
});

test('live unit fencing holds foreground processing without an incident and returns held exit status',async t=>{
 const f=fixture(t),p=new LocalProcessing(f.directory,fixtureConfig,async()=>assert.fail('No work expected'),{unitHostState:f.host});
 try{const watching=p.watch();await until(()=>p.metrics.reconciliations>0);
 fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fence'});await p.checkChanges();const summary=await watching;
 assert.equal(summary.reason,'unit_fenced');assert.equal(exitStatus(summary),HELD_EXIT);assert.deepEqual(summary.errors,[]);
 assert.equal(p.engine.store.list('incident').length,0);assert.equal(existsSync(join(f.directory,'memoir-unavailable.json')),false);
 }finally{await p.close();}
});

test('funding receipts preserve later work and never reinterpret the budget basis',t=>{
 const f=fixture(t);const first=fundLocalUnit(f.directory,50,'topup'),e=openUnitEngine(f.directory);
 try{const budget=e.store.get(`budget:${f.unit.memoir}`)!;budget.data.balance-=7;e.store.put(budget);}finally{e.close();}
 assert.deepEqual(fundLocalUnit(f.directory,50,'topup'),first);assert.equal(first.unit,'legacy-configured-units');
 const current=openUnitEngine(f.directory);try{assert.equal(current.store.get(`budget:${f.unit.memoir}`)!.data.balance,100043);assert.equal(current.store.get(`budget:${f.unit.memoir}`)!.data.accountingBasis,undefined);}finally{current.close();}
 assert.throws(()=>fundLocalUnit(f.directory,51,'topup'),{code:'operation_key_reused'});
});

test('host opening rejects unmarked, content, unit, catalog, private-path and nested-unit inputs before writable construction',t=>{
 const f=fixture(t),legacy=join(f.root,'legacy');releasedLocalStorage(legacy);
 const unmarked=join(f.root,'unmarked.sqlite'),empty=new Store(unmarked);empty.close();chmodSync(unmarked,0o600);
 const wrong=join(f.root,'wrong.sqlite'),db=new DatabaseSync(wrong);db.exec('CREATE TABLE anchor(id TEXT)');db.close();chmodSync(wrong,0o600);
 for(const path of [unmarked,wrong,join(legacy,'instance.sqlite'),join(f.directory,'unit.sqlite')]){
  const before=readFileSync(path);assert.throws(()=>openHostStateFile(path),{code:path.includes('/workshop/')?'host_state_inside_unit':'host_state_invalid'});assert.deepEqual(readFileSync(path),before);
 }
 const sibling=createUnitEngine(join(f.root,'sibling'),'Fictional sibling','sibling');sibling.engine.close();
 assert.throws(()=>localAdmin(['host-resource',join(f.root,'sibling','host.sqlite'),'provider','available']),{code:'host_state_inside_unit'});assert.equal(existsSync(join(f.root,'sibling','host.sqlite')),false);
 const link=join(f.root,'linked.sqlite');symlinkSync(f.host,link);assert.throws(()=>openHostStateFile(link),{code:'symlink_refused'});
 chmodSync(f.host,0o644);assert.throws(()=>openHostStateFile(f.host),{code:'private_file_required'});chmodSync(f.host,0o600);
 const host=openHostStateFile(f.host);try{assert.throws(()=>host.db.exec("UPDATE config SET value='other' WHERE key='host-private-format'"),/host_private_format_immutable/);}finally{host.close();}
 const contaminated=join(f.root,'contaminated.sqlite'),marked=openHostStateFile(contaminated,{create:true});marked.close();
 const raw=new DatabaseSync(contaminated);raw.exec("DROP TRIGGER host_records_INSERT; INSERT INTO records VALUES('wrong','page','fictional-scope','','','active','{}',NULL)");raw.close();
 const before=readFileSync(contaminated);assert.throws(()=>openHostStateFile(contaminated),{code:'host_state_invalid'});assert.deepEqual(readFileSync(contaminated),before);
});


test('ordinary unit continuous operation keeps finite call ceilings without feedback enrollment',async t=>{
 const f=fixture(t),batch=intake(f),config={...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null}};
 const p=new LocalProcessing(f.directory,config,executor(),{unitHostState:f.host});
 try{const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);saved(p.engine,f,batch);assert.ok(result.calls>0);
 assert.ok([...p.engine.internalExecution.values()].every(c=>c.testMode===false));
 assert.ok(p.engine.store.list('task').every(t=>!(t.data.required??[]).includes('sys_testing')));
 }finally{await p.close();}
 for(const name of ['maxCalls','maxCallsPerRun'])assert.throws(()=>new LocalProcessing('/missing-unit',{...config,limits:{...config.limits,[name]:null}},executor(),{unitHostState:'/missing-host'}),{code:'supervised_test_mode_required'});
});


test('legacy foreground processing and implicit host selection refuse without constructing a worker',async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-retired-process-'))),legacy=join(root,'legacy');
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 releasedLocalStorage(legacy);
 const database=join(legacy,'instance.sqlite'),before=readFileSync(database),execute=async()=>assert.fail('No worker may start');
 await assert.rejects(()=>localProcess(['drain',legacy,'/missing-processing.json'],execute),{code:'usage'});
 assert.throws(()=>localAdmin(['resource',legacy,'simulation','available']),{code:'usage'});
 assert.throws(()=>Reflect.construct(LocalProcessing,[legacy,fixtureConfig,execute]),{code:'host_state_missing'});
 assert.deepEqual(readFileSync(database),before);assert.equal(existsSync(join(legacy,'processing-owner.json')),false);
});
