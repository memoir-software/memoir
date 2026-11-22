import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,copyFileSync,existsSync,mkdtempSync,readFileSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {backupDatabase,updateUnit} from '../src/local-update.ts';
import {checkDatabase} from '../src/backup.ts';
import {createUnitEngine,unitHostDirectory} from '../src/unit.ts';
import {releasedStorage} from './released-storage.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {createHash} from 'node:crypto';
import {ModelInputWriter} from '../src/model-input.ts';
import {storeSnapshot} from '../src/review-snapshots.ts';
import {digest,id,row} from '../src/store.ts';
import {fixtureTeaching,prepare,worker,markdown,commissioned} from './helpers.ts';

const key=()=>crypto.randomUUID();
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-backup-')),directory=join(root,'unit');
  const {engine:e,unit}=createUnitEngine(directory,'Fictional workshop',key(),{systemPages:fixtureTeaching});
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner');e.fund(unit.memoir,10000,key());
  return {root,directory,e,unit,owner};
}
function copy(f:ReturnType<typeof fixture>){
  const backup=backupDatabase(join(f.directory,'unit.sqlite'),join(f.root,'kept'),3);f.e.close();
  const path=join(f.root,'disposable.sqlite');copyFileSync(backup.file,path);
  return {path,backup,bytes:readFileSync(backup.file)};
}
function mutate(path:string,fn:(db:DatabaseSync)=>void){
  const target=path+'.'+key(),dbPath=target;copyFileSync(path,dbPath);const db=new DatabaseSync(dbPath);
  try{
    // Controlled corruption of this disposable copy only. Missing executable
    // guards are deliberately outside the new check's certification boundary.
    for(const r of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all())db.exec(`DROP TRIGGER "${String(r.name).replaceAll('"','""')}"`);
    fn(db);
  }finally{db.close();}
  return target;
}
const refused=(path:string)=>assert.throws(()=>checkUnitDatabase(path),{code:'unit_backup_data'});

test('unit update snapshot data can be checked without opening the retained backup, source, catalog or sibling',()=>{
  const f=fixture(),{e,unit}=f,s=e.contexts.open(f.owner.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,unit.ordinary.root);
  e.admitSource(unit.memoir,f.owner.credential,'Fictional original','EXACT ordinary source.');
  e.admitSource(unit.editor.scope,f.owner.credential,'Fictional private original','PRIVATE-EDITOR-SENTINEL');
  const w=worker(e,unit.memoir,undefined,'report');prepare(e,w.token,unit.ordinary.root);e.prepareEdit(w.token,unit.ordinary.root);
  e.draft(w.token,unit.ordinary.root,markdown('Index','The fictional workshop records the hours during which its participants can use the shared equipment. It closes at 17:00, so a reader planning work needs to allow time for safe shutdown before leaving. The current account distinguishes the schedule from claims about any particular person being present. Future updates can clarify exceptions or change the hours while preserving what earlier participants understood. The index introduces this practical context and points readers toward supporting observations as the memoir grows. Its purpose is to make shared arrangements intelligible without treating one observation as a permanent rule.'),key());
  e.publish(w.token,e.review(w.token,'Fictional hours','Preserve supported hours.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
  const p=commissioned(e,unit.memoir,s.token,[unit.ordinary.root]);e.prepareEdit(p.token,unit.ordinary.root);
  e.draft(p.token,unit.ordinary.root,ruleDocument({thisPage:'',everythingBelow:'Preserve qualified hours and clear public navigation.'}),key(),'editorial-rules');
  e.prepareEdit(p.token,unit.ordinary.root);
  const review=e.review(p.token,'Fictional policy','Authorized local policy.',[],key()),v=e.tasks.start(review.reviewers![0],key(),key());prepare(e,v.token,v.entry);
  const packet=e.reviewStage(v.token),read=(version:'old'|'proposed',page:string)=>{let result=e.reviewPage(v.token,version,page);if(result.status==='withheld'){for(const q of result.missing!)read(version,q.id);result=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(result.status));};
  for(const version of ['old','proposed'] as const)for(const q of packet[version])read(version,q.id);
  e.reviewVerdict(v.token,review.token,true,{original:'Checked the fictional policy.',preservation:'Preserves qualified hours and public meaning.',connections:'Retains the current canonical path.'},key());e.tasks.finish(v.token,'success','Checked policy.',key());
  e.publish(p.token,review.token,key());e.tasks.inspectResult(p.token,review.reviewers![0]);e.tasks.finish(p.token,'success','Saved.',key());
  // Foreign provenance lives inside receiver-owned immutable evidence.
  storeSnapshot(e.store.db,unit.memoir,[{...e.page(unit.ordinary.root),memoir:id('m')}]);
  e.store.db.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO config VALUES('fictional-wal-only','kept')");e.close();
  const result=updateUnit(f.directory,{teaching:fixtureTeaching}),retained=readFileSync(result.backup.file),path=join(f.root,'disposable.sqlite');copyFileSync(result.backup.file,path);
  const sourceBytes=readFileSync(join(f.directory,'unit.sqlite'));
  const sibling=join(f.root,'corrupt-sibling.sqlite');writeFileSync(sibling,'opaque sibling bytes',{mode:0o600});
  renameSync(f.directory,f.directory+'.offline');renameSync(unitHostDirectory(f.directory),unitHostDirectory(f.directory)+'.offline');
  const checked=checkUnitDatabase(path);
  assert.equal(checked.validation,'unit-database-content');assert.equal(checked.embedded.memoir,unit.memoir);assert.equal(checked.executableSchema,'not-checked');
  assert.equal(checked.hostAuthority,'not-checked');assert.equal(checked.activation,'not-authorized');assert.equal(checked.workersStarted,false);
  assert.ok(checked.counts.records>0);assert.ok(checked.counts.history_order>0);assert.doesNotMatch(JSON.stringify(checked),/PRIVATE-EDITOR-SENTINEL|closes at|EXACT ordinary|Fictional owner|offline/);
  assert.throws(()=>checkDatabase(path),{code:'backup_schema'},'legacy exact-schema checker remains unchanged');
  const db=new DatabaseSync(path,{readOnly:true});try{assert.equal(db.prepare("SELECT value FROM config WHERE key='fictional-wal-only'").get()!.value,'kept');}finally{db.close();}
  assert.deepEqual(readFileSync(result.backup.file.replace(f.directory,f.directory+'.offline')),retained);
  assert.deepEqual(readFileSync(join(f.directory+'.offline','unit.sqlite')),sourceBytes);assert.equal(readFileSync(sibling,'utf8'),'opaque sibling bytes');
});

test('held and fenced snapshot data remains inspectable without releasing restrictions or uncertain work',()=>{
  const f=fixture();
  for(const hold of ['restore-hold','integrity-halt','development-pause'])f.e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(hold,'{"private":"DO-NOT-PRINT"}');
  f.e.store.put(row('incident',id('incident'),f.unit.memoir,{scope:'memoir',availability:'unavailable',reason:'DO-NOT-PRINT'}));
  f.e.store.put(row('client-call','fictional-incomplete',f.unit.memoir,{signature:'unknown',context:null}));
  f.e.store.put(row('runner','fictional-historical-runner',f.unit.memoir,{durable:{file:'/NEVER/FOLLOW/PRIVATE-HISTORICAL.sqlite'}}));
  const saved=copy(f),path=mutate(saved.path,db=>db.prepare("UPDATE config SET value=? WHERE key='unit-placement'").run(JSON.stringify({memoir:f.unit.memoir,generation:1,lifecycle:'fenced',operation:'PRIVATE-OPERATION'}))),before=readFileSync(path);
  const result=checkUnitDatabase(path);assert.deepEqual(result.holds,['restore-hold','integrity-halt','development-pause']);assert.equal(result.activeIncidents,1);assert.equal(result.embedded.lifecycle,'fenced');
  assert.doesNotMatch(JSON.stringify(result),/DO-NOT-PRINT|PRIVATE-OPERATION|NEVER\/FOLLOW/);assert.deepEqual(readFileSync(path),before);assert.deepEqual(readFileSync(saved.backup.file),saved.bytes);
});

test('content check explicitly leaves executable guards uncertified',()=>{
  const f=fixture(),saved=copy(f),path=mutate(saved.path,()=>{});
  assert.equal(checkUnitDatabase(path).executableSchema,'not-checked');
  const db=new DatabaseSync(path,{readOnly:true});try{assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='trigger'").get()!.n,0);}finally{db.close();}
});

test('imported unit sources, mapped rules and sealed provenance survive backup checking',()=>{
  const legacy=releasedStorage(),{dir:root,m,owner,store}=legacy;
  // Synthetic raw source on exact released storage, never a historical runtime.
  store.put(row('source','s_'+'9'.repeat(32),m.manager,{description:'Private retained source',content:'EXACT PRIVATE ORIGINAL',captured:'2026-11-03T00:00:00.000Z',origin:owner.account},owner.account));
  const snapshot=join(root,'source-snapshot.sqlite');store.db.exec(`VACUUM INTO '${snapshot.replaceAll("'","''")}'`);store.close();chmodSync(snapshot,0o600);
  const checksum=createHash('sha256').update(readFileSync(snapshot)).digest('hex');
  const mapping={format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional reviewer',reviewedAt:'2026-11-13T00:00:00.000Z',rationale:'Retain exact current memory and reliable history.',history:{mode:'preserve',rationale:'The released fictional canonical history maps reliably.'},guidanceDisposition:'Generic old guidance is obsolete; useful current policy is mapped into rules.',companions:[{page:m.index,rules:{thisPage:'Preserve qualified testimony.',everythingBelow:''}}],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const installed=convertLegacyUnit(snapshot,checksum,join(root,'converted'),'convert',mapping,{systemPages:fixtureTeaching});
  assert.equal(installed.engine.store.get('s_'+'9'.repeat(32))!.data.content,'EXACT PRIVATE ORIGINAL');
  assert.equal(installed.engine.store.get('companion:'+m.index)!.data.text,ruleDocument(mapping.companions[0].rules));
  const backup=backupDatabase(join(root,'converted','unit.sqlite'),join(root,'kept'),3);installed.engine.close();const path=join(root,'disposable.sqlite');copyFileSync(backup.file,path);
  const result=checkUnitDatabase(path,{executableSchema:true});assert.ok(result.counts.records>0);assert.equal(result.counts.archive_records,undefined);assert.doesNotMatch(JSON.stringify(result),/EXACT PRIVATE ORIGINAL|Preserve qualified/);
  refused(mutate(path,db=>db.prepare("UPDATE config SET value='tampered' WHERE key='legacy-conversion-provenance'").run()));
  refused(mutate(path,db=>db.prepare("DELETE FROM config WHERE key='legacy-conversion-provenance'").run()));

});

test('malformed owner, placement, root, row ownership and required relation shapes refuse safely',()=>{
  const f=fixture(),saved=copy(f);
  const changes:Array<(db:DatabaseSync)=>void>=[
    db=>db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run('{SECRET-MALFORMED-OWNER'),
    db=>db.exec("DELETE FROM config WHERE key='unit-descriptor'"),
    db=>db.exec("UPDATE config SET value=json_set(value,'$.generation',1) WHERE key='unit-descriptor'"),
    db=>db.exec("UPDATE config SET value=json_set(value,'$.extra','bad') WHERE key='unit-placement'"),
    db=>db.exec("UPDATE config SET value=json_set(value,'$.generation',0) WHERE key='unit-placement'"),
    db=>db.prepare('UPDATE records SET data=json_set(data,\'$.budget\',\'foreign\') WHERE id=?').run(f.unit.memoir),
    db=>db.prepare("UPDATE records SET data=json_set(data,'$.parent','foreign') WHERE id=?").run(f.unit.ordinary.root),
    db=>db.prepare('UPDATE records SET memoir=? WHERE id=?').run(id('m'),f.unit.ordinary.root),
    db=>db.prepare("UPDATE records SET data=json_set(data,'$.memoir','foreign') WHERE id=?").run(f.unit.ordinary.root),
    db=>db.exec("INSERT INTO records VALUES('host-private','resource','system','','','active','{}',NULL)"),
    db=>db.exec('ALTER TABLE credits ADD COLUMN extra TEXT'),
    db=>db.exec('DROP TABLE credits; CREATE VIEW credits AS SELECT 1 AS session'),
    db=>db.exec('CREATE TABLE unexpected_private_table(secret TEXT)'),
  ];
  for(const change of changes)refused(mutate(saved.path,change));
  assert.deepEqual(readFileSync(saved.backup.file),saved.bytes);
});

test('existing validators reject damaged content, model-input chains and review snapshots',()=>{
  const f=fixture(),w=worker(f.e,f.unit.memoir),run='fictional-run',actor=f.e.store.get(w.task)!.actor;
  f.e.store.put(row('runner',run,f.unit.memoir,{task:w.task,session:w.session},actor,w.task,'running'));
  new ModelInputWriter(f.e.store,{memoir:f.unit.memoir,actor,task:w.task,run,session:w.session}).event({call:run+':1',messages:[{role:'user',content:'LARGE EXACT SOURCE '.repeat(100)}]},'memoir',f.e.now());
  storeSnapshot(f.e.store.db,f.unit.memoir,[f.e.page(f.unit.ordinary.root)]);const saved=copy(f);
  assert.equal(checkUnitDatabase(saved.path).validation,'unit-database-content');
  refused(mutate(saved.path,db=>db.exec("UPDATE content SET body=X'00' WHERE rowid=(SELECT min(rowid) FROM content)")));
  refused(mutate(saved.path,db=>db.exec("UPDATE records SET data=json_set(data,'$.count',99) WHERE kind='model-input'")));
  refused(mutate(saved.path,db=>db.exec("UPDATE records SET data='{}' WHERE kind='review-snapshot-page'")));
});

test('required ownership nullability and primary-key metadata cannot disappear behind a data-only label',()=>{
  const f=fixture(),saved=copy(f);
  refused(mutate(saved.path,db=>db.exec(`ALTER TABLE events RENAME TO previous_events;
    CREATE TABLE events(seq INTEGER PRIMARY KEY,memoir TEXT,actor TEXT NOT NULL,audience TEXT NOT NULL,subject TEXT NOT NULL,type TEXT NOT NULL,at TEXT NOT NULL,data TEXT NOT NULL,refs TEXT) STRICT;
    INSERT INTO events SELECT seq,NULL,actor,audience,subject,type,at,data,refs FROM previous_events;
    DROP TABLE previous_events;`)));
  refused(mutate(saved.path,db=>db.exec(`DROP TABLE credits;
    CREATE TABLE credits(session TEXT NOT NULL,page TEXT NOT NULL,revision TEXT NOT NULL,delivered TEXT NOT NULL) STRICT;`)));
});

test('file selection rejects missing, nonprivate, linked and linked-sidecar copies without creating a database',()=>{
  const f=fixture(),saved=copy(f),missing=join(f.root,'missing.sqlite');assert.throws(()=>checkUnitDatabase(missing));assert.equal(existsSync(missing),false);
  const linked=join(f.root,'linked.sqlite');symlinkSync(saved.path,linked);assert.throws(()=>checkUnitDatabase(linked),{code:'symlink_refused'});
  const alias=f.root+'-linked';symlinkSync(f.root,alias);assert.throws(()=>checkUnitDatabase(join(alias,'disposable.sqlite')),{code:'symlink_refused'});
  const open=join(f.root,'open.sqlite');copyFileSync(saved.path,open);chmodSync(open,0o644);assert.throws(()=>checkUnitDatabase(open),{code:'private_file_required'});
  const sidecar=join(f.root,'sidecar.sqlite');copyFileSync(saved.path,sidecar);symlinkSync(saved.path,sidecar+'-wal');assert.throws(()=>checkUnitDatabase(sidecar),{code:'symlink_refused'});
  for(const suffix of ['-wal','-shm','-journal']){
    const dangling=join(f.root,'dangling'+suffix+'.sqlite');copyFileSync(saved.path,dangling);symlinkSync(missing,dangling+suffix);
    assert.throws(()=>checkUnitDatabase(dangling),{code:'symlink_refused'});
  }
  assert.deepEqual(readFileSync(saved.backup.file),saved.bytes);
});

test('legacy data remains on the legacy checker and CLI errors never echo malformed private text',()=>{
  const legacy=releasedStorage();legacy.store.close();
  assert.equal(checkDatabase(legacy.path).integrity,'ok');refused(legacy.path);
  const f=fixture(),saved=copy(f),path=mutate(saved.path,db=>db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run('{PRIVATE-HOSTILE-JSON'));
  const result=spawnSync(process.execPath,['src/unit-backup.ts','check',path],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:120000});
  assert.equal(result.status,1);assert.match(result.stderr,/unit_backup_data/);assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE-HOSTILE-JSON|disposable.sqlite/);
});
