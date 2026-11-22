import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captureUnitDatabase} from '../src/unit-database-capture.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {fileDigest} from '../src/snapshot-files.ts';
import {createUnitEngine,fenceUnitSource,unitHostDirectory} from '../src/unit.ts';
import {releasedStorage} from './released-storage.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {id,row} from '../src/store.ts';
import {fixtureTeaching,prepare,worker,markdown} from './helpers.ts';

const key=()=>crypto.randomUUID();
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-capture-')),directory=join(root,'unit');
  const {engine:e,unit}=createUnitEngine(directory,'Fictional workshop',key(),{systemPages:fixtureTeaching});
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner');e.fund(unit.memoir,10000,key());
  return {root,directory,e,unit,owner,database:join(directory,'unit.sqlite')};
}
function rows(db:DatabaseSync){
  return Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all()
    .map(r=>[String(r.name),db.prepare(`SELECT * FROM "${String(r.name).replaceAll('"','""')}" ORDER BY rowid`).all()]));
}
function disposable(capture:string,root:string){
  const path=join(root,'disposable-'+key()+'.sqlite');copyFileSync(join(capture,'database.sqlite'),path);assert.equal(fileDigest(path),fileDigest(join(capture,'database.sqlite')));return path;
}
function dropGuards(db:DatabaseSync){for(const r of db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger'").all())db.exec(`DROP TRIGGER "${String(r.name).replaceAll('"','""')}"`);}

test('selected used native database capture includes WAL without an update, catalog or sibling',()=>{
  const f=fixture(),{e,unit}=f,s=e.contexts.open(f.owner.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,unit.ordinary.root);
  const original=e.admitSource(unit.memoir,f.owner.credential,'Fictional original','EXACT ordinary source. Workshop closes at 17:00.');
  e.admitSource(unit.editor.scope,f.owner.credential,'Fictional private original','PRIVATE-EDITOR-SENTINEL');
  const w=worker(e,unit.memoir,undefined,'report');prepare(e,w.token,unit.ordinary.root);e.prepareEdit(w.token,unit.ordinary.root);
  e.sourceRead(w.token,original);
  const body='The fictional workshop keeps its operating hours with the guidance used by volunteers preparing the shared rooms. The retained notice records the closing time; it does not establish permission to enter after closing or describe a schedule for another location. Volunteers should distinguish that notice from later observations and keep the original available when explaining a change. This index introduces the local record so a new reader can find the practical detail without treating a database snapshot as a change to the workshop’s arrangements.';
  e.draft(w.token,unit.ordinary.root,markdown('Index',body+'\n\nThe workshop closes at 17:00.[^hours]\n\n[^hours]: '+original),key());const reviewed=e.review(w.token,'Fictional capture seed','Retain useful local memory.',[original],key());e.publish(w.token,reviewed.token,key());e.tasks.finish(w.token,'success','Saved.',key());
  const fixtureEdit1=fixtureEditor(e,unit.memoir,'Set fictional current editorial policy.',[],key());
  const policyTask=fixtureEdit1.task!,policy=e.tasks.start(policyTask,key(),key());
  prepare(e,policy.token,policy.entry);for(const page of policy.required)prepare(e,policy.token,page);prepare(e,policy.token,unit.ordinary.root);
  e.sourceRead(policy.token,original);
  const checks={original:'Inspected the retained workshop notice.',preservation:'Keep the hours and their source unchanged.',connections:'Keep the local index and private editor evidence separate.'};
  e.tasks.scratchpad(policy.token,'Clarify how future writers preserve the workshop hours and source.',key());
  e.reorganizationCheck(policy.token,checks,key());e.reorganizationProtect(policy.token,[unit.ordinary.root],false,key());e.prepareEdit(policy.token,unit.ordinary.root);
  e.draft(policy.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Preserve qualified hours.'}),key(),'editorial-rules');
  const policyReview=e.review(policy.token,'Fictional policy','Authorized policy only.',[],key());assert.ok(policyReview.reviewers?.length);
  assert.throws(()=>e.publish(policy.token,policyReview.token,key()),{code:'independent_review_required'});
  for(const task of policyReview.reviewers!){
   const reviewer=e.tasks.start(task,key(),key());prepare(e,reviewer.token,reviewer.entry);for(const page of reviewer.required)prepare(e,reviewer.token,page);
   const packet=e.reviewStage(reviewer.token);for(const retainedSource of packet.sources??[])e.sourceRead(reviewer.token,retainedSource.id);
   const read=(version:'old'|'proposed',page:string)=>{const result=e.reviewPage(reviewer.token,version,page);if(result.status==='withheld'){for(const missing of result.missing!)read(version,missing.id);assert.equal(e.reviewPage(reviewer.token,version,page).status,'delivered');}};
   for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
   e.reviewVerdict(reviewer.token,policyReview.token,true,checks,key());e.tasks.finish(reviewer.token,'success','Checked the retained hours and editorial rule.',key());
  }
  e.publish(policy.token,policyReview.token,key());for(const task of policyReview.reviewers!)e.tasks.inspectResult(policy.token,task);e.tasks.finish(policy.token,'success','Policy saved.',key());
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(e.store.list('publication',{parent:policyTask}).length,1);
  assert.equal(e.store.list('freeze',{state:'active'}).length,0);
  e.unsent.add(s.token,unit.memoir,{kind:'report',text:'Pending fictional memory.',pages:[]},key());
  e.store.db.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO config VALUES('fictional-wal-only','kept')");
  const before=rows(e.store.db),main=fileDigest(f.database),wal=fileDigest(f.database+'-wal');
  const sibling=join(f.root,'sibling.sqlite');writeFileSync(sibling,'opaque sibling',{mode:0o600});
  renameSync(unitHostDirectory(f.directory),unitHostDirectory(f.directory)+'.offline');
  const target=join(f.root,'capture'),result=captureUnitDatabase(f.database,target);
  assert.equal(result.format,'memoir-unit-database-capture-1');assert.equal(result.dataCheck.embedded.memoir,unit.memoir);
  assert.deepEqual(readdirSync(target).sort(),['database.sqlite','manifest.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(target,'manifest.json'),'utf8')),result);
  assert.equal(result.database.sha256,fileDigest(join(target,'database.sqlite')));assert.equal(result.database.bytes,statSync(join(target,'database.sqlite')).size);
  assert.equal(statSync(target).mode&0o777,0o700);for(const name of readdirSync(target))assert.equal(statSync(join(target,name)).mode&0o777,0o600);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-EDITOR-SENTINEL|EXACT ordinary|closes at|Fictional owner|Pending fictional|\.offline/);
  assert.equal(result.dataCheck.executableSchema,'not-checked');assert.equal(result.activation,'not-authorized');
  const copy=disposable(target,f.root),db=new DatabaseSync(copy,{readOnly:true});
  try{assert.deepEqual(rows(db),before);assert.equal(db.prepare("SELECT value FROM config WHERE key='fictional-wal-only'").get()!.value,'kept');}finally{db.close();}
  assert.deepEqual(rows(e.store.db),before);assert.equal(fileDigest(f.database),main);assert.equal(fileDigest(f.database+'-wal'),wal);
  // Read-only capture can change SHM; no whole-family byte promise is made.
  assert.equal(fileDigest(join(target,'database.sqlite')),result.database.sha256);
  assert.equal(readFileSync(sibling,'utf8'),'opaque sibling');assert.equal(existsSync(join(f.directory,'backups')),false);e.close();
});

test('held, fenced and uncertain data is captured without authorizing work or following retained paths',()=>{
  const f=fixture();
  for(const hold of ['restore-hold','integrity-halt','development-pause'])f.e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(hold,'PRIVATE-HOLD');
  f.e.store.put(row('incident',id('incident'),f.unit.memoir,{scope:'memoir',availability:'unavailable',reason:'PRIVATE-INCIDENT'}));
  f.e.store.put(row('client-call','fictional-incomplete',f.unit.memoir,{signature:'unknown',context:null}));
  f.e.store.put(row('runner','fictional-history',f.unit.memoir,{durable:{file:'/NEVER/FOLLOW/PRIVATE-HISTORY.sqlite'}}));f.e.close();
  fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fictional-fence'});
  const target=join(f.root,'capture'),result=captureUnitDatabase(f.database,target);
  assert.deepEqual(result.dataCheck.holds,['restore-hold','integrity-halt','development-pause']);assert.equal(result.dataCheck.activeIncidents,1);
  assert.equal(result.dataCheck.embedded.lifecycle,'fenced');assert.equal(result.dataCheck.workersStarted,false);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-HOLD|PRIVATE-INCIDENT|NEVER\/FOLLOW|fictional-fence/);
  const copy=disposable(target,f.root),db=new DatabaseSync(copy,{readOnly:true});
  try{assert.equal(db.prepare("SELECT value FROM config WHERE key='restore-hold'").get()!.value,'PRIVATE-HOLD');assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE id='fictional-incomplete'").get()!.n,1);}finally{db.close();}
  const before=readFileSync(join(target,'database.sqlite'));assert.throws(()=>captureUnitDatabase(f.database,target),{code:'EEXIST'});
  assert.deepEqual(readFileSync(join(target,'database.sqlite')),before);
});

test('imported memory and sealed provenance survive capture with obsolete guidance explicitly omitted',()=>{
  const legacy=releasedStorage(),{dir:root,m,owner,store}=legacy;
  // Synthetic raw source on exact released storage, never a historical runtime.
  store.put(row('source','s_'+'9'.repeat(32),m.manager,{description:'Private retained source',content:'EXACT PRIVATE ORIGINAL',captured:'2026-11-03T00:00:00.000Z',origin:owner.account},owner.account));
  const oldAccounts=store.list('account'),oldGuidance=store.list('page').filter(r=>[m.guidance,m.writing].includes(r.memoir));assert.ok(oldAccounts.length>0);assert.ok(oldGuidance.length>0);
  const retained=store.list('page').concat(store.list('revision'),store.list('retirement'),store.list('source')).filter(r=>[m.memoir,m.manager].includes(r.memoir));
  const history=store.db.prepare('SELECT * FROM history_order WHERE memoir IN (?,?) ORDER BY seq').all(m.memoir,m.manager);
  const snapshot=join(root,'source-snapshot.sqlite');store.db.exec(`VACUUM INTO '${snapshot.replaceAll("'","''")}'`);store.close();chmodSync(snapshot,0o600);
  const sourceBytes=readFileSync(snapshot),checksum=fileDigest(snapshot);
  // The one-time import deliberately omits old work, credentials and retired
  // guidance (Manual cutover: one-time v0.3-to-v0.4 transition). Capture must
  // preserve the exact admitted current unit, not recreate those old archives.
  const mapping={format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional reviewer',reviewedAt:'2026-11-13T00:00:00.000Z',rationale:'Retain exact current memory and reliable history.',history:{mode:'preserve',rationale:'The released fictional canonical history maps reliably.'},guidanceDisposition:'Generic old guidance is obsolete; useful current policy is mapped into rules.',companions:[{page:m.index,rules:{thisPage:'Preserve qualified testimony.',everythingBelow:''}}],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const installed=convertLegacyUnit(snapshot,checksum,join(root,'converted'),'convert',mapping,{systemPages:fixtureTeaching});
  for(const original of retained){
    const imported=installed.engine.store.get(original.id)!;assert.ok(imported);
    if(original.kind==='source'){const {importedAttribution,...data}=imported.data;assert.equal(importedAttribution.submittedBy,original.actor);assert.deepEqual({...imported,data},original);}
    else assert.deepEqual(imported,original);
  }
  assert.deepEqual(installed.engine.store.db.prepare('SELECT * FROM history_order WHERE memoir IN (?,?) ORDER BY seq').all(m.memoir,m.manager),history);
  assert.equal(installed.engine.store.get('companion:'+m.index)!.data.text,ruleDocument(mapping.companions[0].rules));
  assert.throws(()=>installed.engine.connectionAccess(owner.token));
  assert.deepEqual(installed.unit.archivalScopes,[]);assert.equal(installed.conversion.omitted['records:account'],oldAccounts.length);
  for(const old of [...oldAccounts,...oldGuidance])assert.equal(installed.engine.store.get(old.id),undefined);
  assert.ok(installed.conversion.limitations.includes('retired-guidance-omitted-per-reviewed-disposition'));
  const before=rows(installed.engine.store.db),target=join(root,'capture'),result=captureUnitDatabase(join(root,'converted','unit.sqlite'),target);installed.engine.close();
  assert.equal(result.dataCheck.counts.archive_records,undefined);assert.equal(result.dataCheck.counts.archive_seals,undefined);
  assert.doesNotMatch(JSON.stringify(result),/EXACT PRIVATE ORIGINAL|Preserve qualified testimony/);
  const copy=disposable(target,root),db=new DatabaseSync(copy,{readOnly:true});try{assert.deepEqual(rows(db),before);}finally{db.close();}
  assert.equal(checkUnitDatabase(copy).embedded.memoir,m.memoir);assert.equal(fileDigest(join(target,'database.sqlite')),result.database.sha256);assert.deepEqual(readFileSync(snapshot),sourceBytes);
});

test('capture retains the narrow data-only executable-schema boundary',()=>{
  const f=fixture();dropGuards(f.e.store.db);
  const result=captureUnitDatabase(f.database,join(f.root,'capture'));f.e.close();
  assert.equal(result.dataCheck.executableSchema,'not-checked');assert.equal(result.dataCheck.hostAuthority,'not-checked');
  assert.equal(result.sourceProvenance,'not-certified');
  assert.equal(result.globalFreshness,'not-checked');assert.equal(result.restoration,'not-checked');assert.equal(result.activation,'not-authorized');
});

test('source and destination selection refuses absent, linked, nonprivate and overlapping paths',()=>{
  const f=fixture();f.e.close();
  const missing=join(f.root,'missing.sqlite');assert.throws(()=>captureUnitDatabase(missing,join(f.root,'missing-capture')),{code:'ENOENT'});assert.equal(existsSync(missing),false);
  const linked=join(f.root,'linked.sqlite');symlinkSync(f.database,linked);assert.throws(()=>captureUnitDatabase(linked,join(f.root,'linked-capture')),{code:'symlink_refused'});
  const alias=f.root+'-linked';symlinkSync(f.root,alias);assert.throws(()=>captureUnitDatabase(join(alias,'unit','unit.sqlite'),join(f.root,'ancestor-capture')),{code:'symlink_refused'});
  const loose=join(f.root,'loose.sqlite');copyFileSync(f.database,loose);chmodSync(loose,0o644);assert.throws(()=>captureUnitDatabase(loose,join(f.root,'loose-capture')),{code:'private_file_required'});
  const existing=join(f.root,'existing');mkdirSync(existing,{mode:0o700});writeFileSync(join(existing,'keep'),'opaque',{mode:0o600});assert.throws(()=>captureUnitDatabase(f.database,existing),{code:'EEXIST'});assert.equal(readFileSync(join(existing,'keep'),'utf8'),'opaque');
  assert.throws(()=>captureUnitDatabase(f.database,join(f.directory,'capture')),{code:'unit_capture_overlap'});assert.equal(existsSync(join(f.directory,'capture')),false);
  const destinationLink=join(f.root,'destination-link');symlinkSync(existing,destinationLink);assert.throws(()=>captureUnitDatabase(f.database,destinationLink),{code:'symlink_refused'});
  const publicParent=join(f.root,'public');
  mkdirSync(publicParent,{mode:0o700});
  chmodSync(publicParent,0o755);
  assert.equal(statSync(publicParent).mode&0o777,0o755);
  assert.throws(()=>captureUnitDatabase(f.database,join(publicParent,'capture')),{code:'private_directory_required'});
  for(const suffix of ['-wal','-shm','-journal']){
    const source=join(f.root,'source'+suffix+'.sqlite');copyFileSync(f.database,source);symlinkSync(missing,source+suffix);
    assert.throws(()=>captureUnitDatabase(source,join(f.root,'sidecar-'+suffix)),{code:'symlink_refused'});
  }
});

test('invalid native and opaque SQLite input preserve incomplete artifacts without a completion manifest',()=>{
  const f=fixture();dropGuards(f.e.store.db);f.e.store.db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run('{PRIVATE-MALFORMED');f.e.close();
  const target=join(f.root,'invalid');assert.throws(()=>captureUnitDatabase(f.database,target),{code:'unit_capture_data'});
  assert.equal(existsSync(join(target,'database.sqlite')),true);assert.equal(existsSync(join(target,'manifest.json')),false);
  const bytes=readFileSync(join(target,'database.sqlite'));assert.throws(()=>captureUnitDatabase(f.database,target),{code:'EEXIST'});assert.deepEqual(readFileSync(join(target,'database.sqlite')),bytes);
  const opaqueDirectory=join(f.root,'opaque-source');mkdirSync(opaqueDirectory,{mode:0o700});
  const opaque=join(opaqueDirectory,'opaque.sqlite');writeFileSync(opaque,'PRIVATE NOT A DATABASE',{mode:0o600});const failed=join(f.root,'opaque-capture');
  assert.throws(()=>captureUnitDatabase(opaque,failed),{code:'unit_capture_failed'});assert.equal(existsSync(join(failed,'manifest.json')),false);
});

test('released CLI captures native data and returns only fixed private-error categories',()=>{
  const f=fixture(),target=join(f.root,'cli');
  const good=spawnSync(process.execPath,['src/unit-database-capture.ts','capture',f.database,target],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:120000});
  assert.equal(good.status,0);const result=JSON.parse(good.stdout);assert.equal(result.database.sha256,fileDigest(join(target,'database.sqlite')));
  assert.equal(good.stdout.includes(f.root),false);dropGuards(f.e.store.db);f.e.store.db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run('{PRIVATE-HOSTILE-PAYLOAD');f.e.close();
  const bad=spawnSync(process.execPath,['src/unit-database-capture.ts','capture',f.database,join(f.root,'bad-cli')],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:120000});
  assert.equal(bad.status,1);assert.match(bad.stderr,/unit_capture_data/);assert.doesNotMatch(bad.stdout+bad.stderr,/PRIVATE-HOSTILE-PAYLOAD|unit\.sqlite|bad-cli/);
  assert.equal(existsSync(join(f.root,'bad-cli','manifest.json')),false);
});
