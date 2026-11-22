import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {workerTools} from '../src/runner.ts';
import {row} from '../src/store.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {releasedStorage} from './released-storage.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {validateArchiveInput,validateArchiveSeed,archiveInput,type UnitArchiveSeed} from '../src/archive-storage.ts';
import {validateUnit} from '../src/unit-descriptor.ts';
import {fixtureTeaching,worker,prepare,markdown} from './helpers.ts';
import {storedRow} from '../src/content.ts';
import {exportSnapshot,exportTask} from '../src/export-snapshot.ts';
import {reserveExport,writeReadableExport} from '../src/readable-export.ts';
function seed(withSource=false){
 const {store,m,owner}=releasedStorage();
 if(withSource)store.put(row('source','s_'+'8'.repeat(32),m.guidance,{description:'Archived original',content:'Equal exact source content.',captured:'2026-11-03T00:00:00.000Z',origin:owner.account},owner.account));
 try{return {memoir:m.memoir,ordinaryRoot:m.index,editorScope:m.manager,editorRoot:store.get(m.manager)!.data.index,
  archives:([['guidance',m.guidance],['writing',m.writing]] as const).map(([kind,scope])=>({scope,root:store.get(scope)!.data.index,kind,
   records:store.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY rowid').all(scope).map(r=>storedRow(store.db,r)),
   history:store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(scope),
   events:store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(scope).map(r=>storedRow(store.db,r))}))} as unknown as UnitArchiveSeed;}finally{store.close();}
}
function directory(){return join(mkdtempSync(join(realpathSync(tmpdir()),'memoir-test-archives-')),'unit');}
for(const point of ['schema','prepared','data-committed','committed','descriptor','activation-committed'] as const)test(`archive installation resumes exactly after ${point}`,()=>{
 const archiveSeed=seed(),dir=directory(),options={archiveSeed,systemPages:fixtureTeaching};
 assert.throws(()=>createUnitEngine(dir,'Fixture','archives',{...options,at:stage=>{if(stage===point)throw Error('cut');}}),/cut/);
 const result=createUnitEngine(dir,'Fixture','archives',options);try{
  assert.equal(result.unit.memoir,archiveSeed.memoir);assert.equal(result.engine.store.list('memoir').length,3);
  for(const a of result.unit.archivalScopes)assert.deepEqual(archiveInput(result.engine.store.db,a),archiveSeed.archives.find(x=>x.scope===a.scope));
 }finally{result.engine.close();}
 const changed=structuredClone(archiveSeed);changed.archives[0].events.push({seq:900,memoir:changed.archives[0].scope,actor:'admin',audience:'private',subject:'diagnostic',type:'preserved',at:'2026-10-31T00:00:00.000Z',data:{text:'Changed retained input'}});
 assert.throws(()=>createUnitEngine(dir,'Fixture','archives',{...options,archiveSeed:changed}));
 const reopened=openUnitEngine(dir);reopened.close();
});
test('archive input is copied before hooks and a live placement cannot be seeded again',()=>{
 const archiveSeed=seed(),copy=structuredClone(archiveSeed),dir=directory();
 const result=createUnitEngine(dir,'Fixture','archives',{archiveSeed,systemPages:fixtureTeaching,at:stage=>{if(stage==='host')archiveSeed.archives[0].records[0].data.name='Mutated caller';}});
 try{assert.equal(archiveInput(result.engine.store.db,result.unit.archivalScopes[0]).records[0].data.name,copy.archives[0].records[0].data.name);assert.throws(()=>result.engine.store.db.prepare('INSERT INTO archive_seals VALUES(?,?)').run(result.unit.archivalScopes[0].scope,'x'),/archive_sealed/);}finally{result.engine.close();}
});
test('archive validator refuses unsupported descriptors, foreign snapshot injection and canonical damage before reservation',()=>{
 const original=seed(),scopes=validateArchiveSeed(original),unit={format:'memoir-unit-2',memoir:original.memoir,ordinary:{scope:original.memoir,root:original.ordinaryRoot},editor:{scope:original.editorScope,root:original.editorRoot},archivalScopes:scopes,generation:1,lifecycle:'active'} as const;
 assert.throws(()=>validateUnit({...unit,unknown:true} as any));assert.throws(()=>validateUnit({...unit,ordinary:{...unit.ordinary,unknown:true}} as any));
 const broken=structuredClone(original);broken.archives[0].records.find(r=>r.kind==='revision')!.data.page.parent=broken.archives[0].root;
 const dir=directory();assert.throws(()=>createUnitEngine(dir,'Fixture','archives',{archiveSeed:broken,systemPages:fixtureTeaching}),{code:'archive_integrity'});assert.equal(existsSync(dir),false);
 const foreign=structuredClone(original.archives[0]);foreign.records.push({id:'review-snapshot-page:bad',kind:'review-snapshot-page',memoir:original.editorScope,actor:'',parent:'',state:'retained',data:{body:'Private'}});
 assert.throws(()=>validateArchiveInput(foreign,original.memoir,original.editorScope),{code:'archive_integrity'});
});
test('complete readable export includes separate historical archives without live scope resurrection',()=>{
 const dir=directory(),result=createUnitEngine(dir,'Fixture','archives',{archiveSeed:seed(),systemPages:fixtureTeaching});
 try{const snapshot=exportSnapshot(result.engine.store,result.unit.memoir,m=>m===result.unit.memoir||result.unit.archivalScopes.some(a=>a.scope===m)),target=reserveExport(join(dir,'..','export'));
  assert.equal(snapshot.archives?.length,2);assert.equal(snapshot.pages.length,1);writeReadableExport(target,snapshot);
  assert.ok(existsSync(join(target.root,'Complete.json')));assert.match(readFileSync(join(target.root,'Start.md'),'utf8'),/Retained historical guidance archives/);
  assert.equal(JSON.parse(readFileSync(join(target.root,'Snapshot.json'),'utf8')).archives.length,2);
  assert.equal(JSON.parse(readFileSync(join(target.root,'ReportGuidanceArchive.json'),'utf8')).historical,true);
 }finally{result.engine.close();}
});

test('archive source metadata, passage coverage and publication credit have distinct namespaces',()=>{
 const archiveSeed=seed(true),source=archiveSeed.archives[0].records.find(r=>r.kind==='source')!,dir=directory(),result=createUnitEngine(dir,'Fixture','archives',{archiveSeed,systemPages:fixtureTeaching}),e=result.engine;
 try{
  // Adversarial conversion-shaped identity collision: the same exact retained
  // ID/content exists at two storage authorities, with distinct descriptions.
  e.store.put({...source,memoir:result.unit.memoir,data:{...source.data,description:'Current original'}});
  e.fund(result.unit.memoir,100000,'fund');const w=worker(e,result.unit.memoir);prepare(e,w.token,result.unit.ordinary.root);
  e.sourceRead(w.token,source.id);const version=e.sourceLocate(w.token,source.id).version;
  const archived=e.sourcePassage(w.token,source.id,version,0,5,'report-guidance');
  assert.ok('description' in archived);assert.equal(archived.fullSourceCredit,false);assert.equal(archived.description,'Archived original');assert.equal(archived.passagesCoverSource,false);
  const current=e.sourcePassage(w.token,source.id,version,5,16000);
  assert.ok('description' in current);assert.equal(current.description,'Current original');assert.equal(current.passagesCoverSource,false);
  const rest=e.sourcePassage(w.token,source.id,version,5,16000,'report-guidance');
  assert.equal(rest.passagesCoverSource,true);assert.equal(rest.fullSourceCredit,false);
  e.prepareEdit(w.token,result.unit.ordinary.root);
  e.draft(w.token,result.unit.ordinary.root,markdown('Index',`This workshop record distinguishes the present account from material kept to explain earlier writing. A quoted line may have exactly the same words in both places without making their surrounding descriptions interchangeable. Readers investigating the past should be able to understand what was retained there, while writers of the current account must use the evidence available for their own claim. This introduction keeps that distinction visible before presenting the quotation. The purpose is to preserve useful history and a clear current account together, rather than treating equality of wording as a reason to merge their separate contexts.\n\nThe current retained excerpt reads “Equal exact source content.”[^a]\n\n[^a]: ${source.id}`),crypto.randomUUID());
  assert.throws(()=>e.review(w.token,'Current fact','Only current source consultation supports this edit.',[source.id],crypto.randomUUID(),[archived.receipt]),{code:'source_passage_unread'});
  const review=e.review(w.token,'Current fact','Only current source consultation supports this edit.',[source.id],crypto.randomUUID(),[version]);
  assert.deepEqual(e.store.get(review.token)!.data.evidencePassages.map((p:any)=>p.receipt),[current.receipt]);
 }finally{e.close();}
});

test('bound worker schemas pay for archive capability only when local or remote evidence can use it',()=>{
 const plain=createUnitEngine(directory(),'Plain','plain',{systemPages:fixtureTeaching});const e=plain.engine;
 try{
  e.fund(plain.unit.memoir,100000,'fund');const w=worker(e,plain.unit.memoir);
  const tools=()=>workerTools(e,w.token,'report');
  assert.equal(tools().some(t=>t.name==='archives'),false);
  for(const name of ['source_read','page_history','task_inspect'])assert.equal(Object.hasOwn((tools().find(t=>t.name===name)!.parameters as any).properties,'archive'),false);
  // The remote reader exists before a route or transitive name is discovered.
  e.remoteReads=new RemoteWorkerReads(e,()=>[]);assert.equal(e.remoteReads.names(w.token).length,0);
  assert.equal(tools().some(t=>t.name==='archives'),true);
  assert.ok(Object.hasOwn((tools().find(t=>t.name==='source_read')!.parameters as any).properties,'archive'));
  e.remoteReads=undefined;
  // An intact session may still owe a result after configuration disappears.
  e.store.put(row('worker-remote','retained-archive-capability',plain.unit.memoir,{context:'fixture-remote'},e.session(w.token).id,w.task));
  assert.equal(tools().some(t=>t.name==='archives'),true);
  assert.equal(workerTools(undefined,'','report').some(t=>t.name==='archives'),true);
 }finally{e.close();}
 const archived=createUnitEngine(directory(),'Archived','archived',{archiveSeed:seed(),systemPages:fixtureTeaching});
 try{archived.engine.fund(archived.unit.memoir,100000,'fund');const w=worker(archived.engine,archived.unit.memoir);assert.equal(workerTools(archived.engine,w.token,'report').some(t=>t.name==='archives'),true);}finally{archived.engine.close();}
});


test('sealed archive task exports preserve historical fields independently of native tasks',()=>{
 const archiveSeed=seed(),archive=archiveSeed.archives[0],legacy=row('task','task_'+'9'.repeat(32),archive.scope,{role:'reorganization',assignment:'Historical work',allowance:17,delegation:{remaining:3},reserved:2,estimate:{sessions:1},lastSession:true,maintenance:{page:archive.root}},'old-scribe','','finished');
 archive.records.push(legacy);const result=createUnitEngine(directory(),'Historical','historical',{archiveSeed,systemPages:fixtureTeaching});
 try{
  const snapshot=exportSnapshot(result.engine.store,result.unit.memoir,()=>true),task=snapshot.archives![0].tasks.find(t=>t.id===legacy.id)!;
  for(const field of ['allowance','delegation','reserved','estimate','lastSession','maintenance'] as const){assert.deepEqual((task as any)[field],legacy.data[field]);assert.equal(Object.hasOwn(exportTask(legacy),field),false);}
 }finally{result.engine.close();}
});
