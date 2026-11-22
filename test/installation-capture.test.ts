import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captureInstallation,inspectInstallationCapture,installationInventory,restoreInstallationQuarantine,sqliteLogicalDigest} from '../tools/installation-capture.ts';
function fixture(){const dir=realpathSync(mkdtempSync(join(tmpdir(),'installation-capture-')));chmodSync(dir,0o700);const source=join(dir,'source');mkdirSync(source,{mode:0o700});writeFileSync(join(source,'unknown.bin'),Buffer.from([0,255,1,2]),{mode:0o600});mkdirSync(join(source,'empty'),{mode:0o700});const database=join(source,'state.sqlite'),db=new DatabaseSync(database);chmodSync(database,0o600);db.exec('CREATE TABLE state (id TEXT PRIMARY KEY, n INTEGER, f REAL, b BLOB); CREATE TABLE keyed (id TEXT PRIMARY KEY,value TEXT) WITHOUT ROWID; CREATE INDEX state_n ON state(n); CREATE VIEW public_state AS SELECT id FROM state');db.prepare('INSERT INTO state VALUES (?,?,?,?)').run('lost',1,0.1,null);db.prepare('INSERT INTO state VALUES (?,?,?,?)').run('kept',9223372036854775807n,1.25,Buffer.from([0,255]));db.prepare('DELETE FROM state WHERE id=?').run('lost');db.prepare('INSERT INTO keyed VALUES (?,?)').run('key','exact');db.close();return {dir,source,database,roots:{installation:source},capture:join(dir,'capture'),restore:join(dir,'restored')};}
test('named-root capture retains unknown bytes, empty directories, typed SQLite and exact quarantine reconstruction',()=>{const f=fixture(),before=installationInventory(f.roots),made=captureInstallation(f.roots,f.capture,{sourceStopped:true});assert.equal(made.captureComplete,true);assert.equal(made.artifactMappingComplete,false);assert.equal(made.conversionReady,false);assert.deepEqual(installationInventory(f.roots),before);const sql=made.manifest.files.find(x=>x.sqlite)!;assert.equal(sql.sqlite!.logical,sqliteLogicalDigest(f.database));const unknown=made.manifest.files.find(x=>x.path==='unknown.bin')!;assert.deepEqual(readFileSync(join(f.capture,unknown.blob)),readFileSync(join(f.source,'unknown.bin')));renameSync(f.source,join(f.dir,'source-unavailable'));const restored=restoreInstallationQuarantine(f.capture,f.restore);assert.equal(restored.checksum,made.checksum);assert.equal(restored.originalPathsRecreated,false);assert.equal(restored.engineHold,false);assert.equal(restored.servicesStarted,false);assert.equal(existsSync(join(f.restore,'instance.sqlite')),false);assert.equal(restored.manifest.files.filter(x=>x.sqlite).length,1);});
test('refuses missing stop assertion, overlap, existing target and symlink without completion',()=>{const f=fixture();assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:false}),/capture_source_stop_required/);assert.equal(existsSync(f.capture),false);assert.throws(()=>captureInstallation(f.roots,join(f.source,'capture'),{sourceStopped:true}),/capture_target_overlap/);assert.throws(()=>captureInstallation({...f.roots,nested:join(f.source,'empty')},f.capture,{sourceStopped:true}),/capture_overlapping_roots/);symlinkSync(join(f.source,'unknown.bin'),join(f.source,'alias'));assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:true}),/symbolic|symlink/);assert.equal(existsSync(f.capture),false);});
test('changed source bytes retain failed partial capture without completion marker',()=>{const f=fixture();assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:true,afterCopy:()=>writeFileSync(join(f.source,'unknown.bin'),'changed')}),/capture_source_changed/);assert.equal(existsSync(join(f.capture,'manifest.json')),false);assert.equal(existsSync(join(f.capture,'blobs')),true);});
test('new files during capture and corrupted artifacts cannot pass inspection',()=>{const f=fixture();assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:true,afterCopy:()=>writeFileSync(join(f.source,'later'),'new',{mode:0o600})}),/capture_source_changed/);const g=fixture(),m=captureInstallation(g.roots,g.capture,{sourceStopped:true});writeFileSync(join(g.capture,m.manifest.files[0]!.blob),'tampered');assert.throws(()=>inspectInstallationCapture(g.capture),/capture_artifact_changed/);assert.throws(()=>restoreInstallationQuarantine(g.capture,g.restore),/capture_artifact_changed/);assert.equal(existsSync(g.restore),false);});
test('SQLite corruption and permissive source modes fail closed',()=>{const f=fixture();writeFileSync(f.database,Buffer.concat([Buffer.from('SQLite format 3\0'),Buffer.alloc(512)]));assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:true}));assert.equal(existsSync(join(f.capture,'manifest.json')),false);const g=fixture();chmodSync(join(g.source,'unknown.bin'),0o644);assert.throws(()=>captureInstallation(g.roots,g.capture,{sourceStopped:true}),/private/);});

test('coherently recomputed malformed manifests cannot claim omitted, duplicated or unsafe inventory',async()=>{
 const {createHash}=await import('node:crypto');
 for(const change of [
  (m:any)=>{m.inventory=m.inventory.filter((i:any)=>i.kind==='directory');},
  (m:any)=>{m.inventory.push({...m.inventory[0]});},
  (m:any)=>{m.inventory[0].path='../escape';},
  (m:any)=>{m.files[0].path='other';},
  (m:any)=>{m.inventory=m.inventory.filter((i:any)=>i.path!=='');},
 ]){
  const f=fixture();captureInstallation(f.roots,f.capture,{sourceStopped:true});const path=join(f.capture,'manifest.json'),packet=JSON.parse(readFileSync(path,'utf8'));change(packet.manifest);packet.sha256=createHash('sha256').update(JSON.stringify(packet.manifest)).digest('hex');writeFileSync(path,JSON.stringify(packet));assert.throws(()=>inspectInstallationCapture(f.capture),/capture_manifest/);
 }
});

test('SQLite WAL is retained opaquely and snapshotted consistently without replaying it into quarantine',()=>{
 const f=fixture(),db=new DatabaseSync(f.database);db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');db.prepare('INSERT INTO state VALUES (?,?,?,?)').run('committed-in-wal',42,0.5,Buffer.from([4]));
 try{
  for(const suffix of ['-wal','-shm'])chmodSync(f.database+suffix,0o600);
  const made=captureInstallation(f.roots,f.capture,{sourceStopped:true}),snapshot=made.manifest.files.find(x=>x.sqlite)!,reader=new DatabaseSync(join(f.capture,snapshot.sqlite!.snapshot),{readOnly:true});
  try{assert.equal(reader.prepare('SELECT n FROM state WHERE id=?').get('committed-in-wal')!.n,42);}finally{reader.close();}
  assert.ok(made.manifest.files.some(x=>x.path==='state.sqlite-wal'));assert.ok(made.manifest.files.some(x=>x.path==='state.sqlite-shm'));
  const q=restoreInstallationQuarantine(f.capture,f.restore);assert.equal(q.originalPathsRecreated,false);assert.equal(existsSync(join(f.restore,'state.sqlite-wal')),false);
 }finally{db.close();}
});

test('capture and reconstruction refuse overwrite and extra artifact files',()=>{
 const f=fixture();captureInstallation(f.roots,f.capture,{sourceStopped:true});assert.throws(()=>captureInstallation(f.roots,f.capture,{sourceStopped:true}),{code:'EEXIST'});
 restoreInstallationQuarantine(f.capture,f.restore);assert.throws(()=>restoreInstallationQuarantine(f.capture,f.restore),{code:'EEXIST'});
 writeFileSync(join(f.capture,'blobs','unexpected'),'extra',{mode:0o600});assert.throws(()=>inspectInstallationCapture(f.capture),/capture_artifact_set/);
});

test('SQLite mapping cannot be removed or substituted independently of captured raw database',async()=>{
 const {createHash}=await import('node:crypto');
 for(const variant of ['omitted','substituted']){
  const f=fixture();captureInstallation(f.roots,f.capture,{sourceStopped:true});const path=join(f.capture,'manifest.json'),packet=JSON.parse(readFileSync(path,'utf8')),file=packet.manifest.files.find((x:any)=>x.sqlite),snapshot=join(f.capture,file.sqlite.snapshot);
  if(variant==='omitted'){renameSync(snapshot,join(f.dir,'retained-snapshot.sqlite'));delete file.sqlite;}
  else{const db=new DatabaseSync(snapshot);db.prepare('UPDATE state SET n=? WHERE id=?').run(123,'kept');db.close();file.sqlite.sha256=createHash('sha256').update(readFileSync(snapshot)).digest('hex');file.sqlite.logical=sqliteLogicalDigest(snapshot);}
  packet.sha256=createHash('sha256').update(JSON.stringify(packet.manifest)).digest('hex');writeFileSync(path,JSON.stringify(packet));assert.throws(()=>inspectInstallationCapture(f.capture),new RegExp(variant==='omitted'?'capture_sqlite_mapping':'capture_artifact_changed'));
 }
});

test('application version and identity remain bound to raw SQLite despite coherent snapshot re-signing',async()=>{
 const {createHash}=await import('node:crypto');
 for(const field of ['user_version','application_id']){
  const f=fixture(),source=new DatabaseSync(f.database);source.exec('PRAGMA user_version=1; PRAGMA application_id=42');source.close();
  captureInstallation(f.roots,f.capture,{sourceStopped:true});const path=join(f.capture,'manifest.json'),packet=JSON.parse(readFileSync(path,'utf8')),file=packet.manifest.files.find((x:any)=>x.sqlite),snapshot=join(f.capture,file.sqlite.snapshot),before=file.sqlite.logical;
  const db=new DatabaseSync(snapshot);db.exec(`PRAGMA ${field}=${field==='user_version'?77:9999}`);db.close();
  file.sqlite.sha256=createHash('sha256').update(readFileSync(snapshot)).digest('hex');file.sqlite.logical=sqliteLogicalDigest(snapshot);assert.notEqual(file.sqlite.logical,before,'application metadata changes the logical commitment');
  packet.sha256=createHash('sha256').update(JSON.stringify(packet.manifest)).digest('hex');writeFileSync(path,JSON.stringify(packet));
  assert.throws(()=>inspectInstallationCapture(f.capture),/capture_artifact_changed/,'unchanged raw SQLite disagrees even after snapshot and outer hashes are recomputed');
 }
});
