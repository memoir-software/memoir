import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,statSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {backupUnitRoutine} from '../src/unit-routine-backup.ts';
import {createUnitEngine,openUnitEngine,unitHostDirectory,fenceUnitSource} from '../src/unit.ts';
import {loadSystem} from '../src/system.ts';
import {fileDigest} from '../src/snapshot-files.ts';

const key=()=>crypto.randomUUID(),cwd=resolve(new URL('..',import.meta.url).pathname);
async function afterWrite(f:{database:string}){const deadline=Date.now()+60000;while(Date.now()<=Math.max(...[f.database,f.database+'-wal'].map(p=>{const s=lstatSync(p,{throwIfNoEntry:false});return s?Math.max(s.mtimeMs,s.ctimeMs):0;}))){assert.ok(Date.now()<deadline);await new Promise(resolve=>setImmediate(resolve));}}
function fixture(t:TestContext){
 const parent=process.env.MEMOIR_ROUTINE_BACKUP_EVIDENCE_DIR?realpathSync(process.env.MEMOIR_ROUTINE_BACKUP_EVIDENCE_DIR):realpathSync(tmpdir());
 const root=mkdtempSync(join(parent,'memoir-routine-backup-')),directory=join(root,'unit');
 const {engine:e,unit}=createUnitEngine(directory,'Fictional workshop',key(),{systemPages:loadSystem()});
 const owner=e.createCredential(unit.memoir,'Fictional owner','owner');e.fund(unit.memoir,100000,key());
 const f={root,directory,database:join(directory,'unit.sqlite'),routine:join(root,'routine'),e,unit,owner};
 t.after(()=>{if(f.e.store.db.isOpen)f.e.close();if(process.env.MEMOIR_ROUTINE_BACKUP_EVIDENCE_DIR){
  const items:any[]=[];const walk=(path:string)=>{const s=lstatSync(path),name=path.slice(root.length);if(s.isDirectory()){items.push({name,kind:'directory',mode:s.mode&0o777});for(const n of readdirSync(path).sort())walk(join(path,n));}else items.push({name,kind:s.isSymbolicLink()?'symlink':'file',mode:s.mode&0o777,...(s.isFile()?{bytes:s.size,sha256:fileDigest(path)}:{})});};walk(root);
  writeFileSync(join(root,'closed-manifest.json'),JSON.stringify({closed:true,items},null,2)+'\n',{mode:0o600});console.log('retained '+root);
 }});return f;
}
const packet=(root:string,n:number)=>join(root,`backup-${String(n).padStart(12,'0')}`);
function bytes(root:string){const entries:any[]=[];const walk=(path:string)=>{const s=lstatSync(path),name=path.slice(root.length);entries.push({name,kind:s.isDirectory()?'directory':s.isFile()?'file':'other',mode:s.mode&0o777,...(s.isFile()?{bytes:s.size,sha256:fileDigest(path)}:{})});if(s.isDirectory())for(const child of readdirSync(path).sort())walk(join(path,child));};walk(root);return entries;}
const rows=(db:DatabaseSync)=>Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r=>[String(r.name),db.prepare(`SELECT * FROM "${String(r.name).replaceAll('"','""')}" ORDER BY rowid`).all()]));
function inspect(f:ReturnType<typeof fixture>,n:number,fn:(db:DatabaseSync)=>void){
 const path=join(f.root,'disposable-'+key()+'.sqlite');copyFileSync(join(packet(f.routine,n),'database.sqlite'),path);
 const db=new DatabaseSync(path,{readOnly:true});try{fn(db);}finally{db.close();}
}
function change(f:ReturnType<typeof fixture>,v:string){f.e.store.db.prepare("INSERT OR REPLACE INTO config VALUES('fictional-wal',?)").run(v);}

test('actual CLI online copy preserves used native ordinary/private history and WAL without catalog or sibling',t=>{
 const f=fixture(t);f.e.close();
 const producer=spawnSync(process.execPath,['test/fixtures/unit-package-history.ts',f.directory],{cwd,encoding:'utf8',timeout:120000});
 assert.equal(producer.status,0,producer.stderr);f.e=openUnitEngine(f.directory);change(f,'EXACT WAL ORIGINAL');
 const before=rows(f.e.store.db),main=fileDigest(f.database),wal=fileDigest(f.database+'-wal');
 const sibling=join(f.root,'sibling'),other=createUnitEngine(sibling,'Other fictional memory',key(),{systemPages:loadSystem()});other.engine.close();
 const siblingBytes=bytes(sibling);
 const catalog=unitHostDirectory(f.directory);renameSync(catalog,catalog+'.offline');
 const opens=join(f.root,'opens.jsonl'),env={...process.env,MEMOIR_RESTORE_OPEN_LOG:opens,MEMOIR_RESTORE_DENY_DATABASES:JSON.stringify([catalog,sibling])};
 const command=['--import','./test/fixtures/unit-restore-observe.ts','src/unit-routine-backup.ts','run',f.directory,f.routine];
 const run=spawnSync(process.execPath,command,{cwd,env,encoding:'utf8',timeout:120000});
 assert.equal(run.status,0,run.stderr);const result=JSON.parse(run.stdout);
 assert.equal(result.state,'backed_up');assert.equal(result.dataCheck.executableSchema,'matches-checkout');assert.equal(result.dataCheck.embedded.memoir,f.unit.memoir);
 assert.equal(result.hostAuthority,'not-checked');assert.equal(result.activation,'not-authorized');assert.doesNotMatch(run.stdout,/Ordinary exact|Private editor|Fictional owner|EXACT WAL ORIGINAL/);
 assert.equal(result.database.sha256,fileDigest(join(packet(f.routine,1),'database.sqlite')));
 inspect(f,1,db=>assert.deepEqual(rows(db),before));assert.deepEqual(rows(f.e.store.db),before);
 assert.equal(fileDigest(f.database),main);assert.equal(fileDigest(f.database+'-wal'),wal);
 assert.deepEqual(bytes(sibling),siblingBytes);
 const constructors=readFileSync(opens,'utf8').trim().split('\n').map(line=>JSON.parse(line).path);
 assert.equal(constructors.length,5);assert.equal(constructors.filter(path=>path===f.database).length,1);assert.equal(constructors.filter(path=>path===':memory:').length,1);
 assert.ok(constructors.every(path=>[f.database,join(packet(f.routine,1),'database.sqlite'),':memory:'].includes(path)));
 assert.equal(constructors.filter(path=>path===join(packet(f.routine,1),'database.sqlite')).length,3);

});

test('unchanged path is metadata-only, concurrent later write is captured next and only owned complete copies rotate',async t=>{
 const f=fixture(t);change(f,'one');
 const first=await backupUnitRoutine(f.directory,f.routine);assert.equal(first.state,'backed_up');
 // A real new snapshot begins later than prior file timestamps. No clock mutation.
 await afterWrite(f);
 change(f,'two');await backupUnitRoutine(f.directory,f.routine);
 // Capture start must precede any after-snapshot write, so that write cannot be skipped.
 await afterWrite(f);change(f,'three');
 const third=await backupUnitRoutine(f.directory,f.routine,{afterSnapshot:()=>change(f,'during-capture')});assert.equal(third.state,'backed_up');
 inspect(f,3,db=>assert.equal(db.prepare("SELECT value FROM config WHERE key='fictional-wal'").get()!.value,'three'));
 await afterWrite(f);const fourth=await backupUnitRoutine(f.directory,f.routine);assert.equal(fourth.state,'backed_up');assert.deepEqual(fourth.removed,[1]);
 inspect(f,4,db=>assert.equal(db.prepare("SELECT value FROM config WHERE key='fictional-wal'").get()!.value,'during-capture'));
 assert.deepEqual(readdirSync(f.routine).sort(),['backup-000000000002','backup-000000000003','backup-000000000004','routine.json']);
 await afterWrite(f);
 // A harmless earlier source read can touch SHM, but not main/WAL timestamps.
 const skipped=await backupUnitRoutine(f.directory,f.routine);assert.equal(skipped.state,'unchanged');assert.equal(skipped.started,fourth.started);assert.equal(skipped.sequence,4);
 assert.equal(skipped.retainedChecksum,'not-rechecked');
 const opens=join(f.root,'skip-opens.jsonl'),run=spawnSync(process.execPath,['--import','./test/fixtures/unit-restore-observe.ts','src/unit-routine-backup.ts','run',f.directory,f.routine],{cwd,env:{...process.env,MEMOIR_RESTORE_OPEN_LOG:opens,MEMOIR_RESTORE_DENY_DATABASES:JSON.stringify([f.database,f.routine,unitHostDirectory(f.directory)])},encoding:'utf8',timeout:120000});
 assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout).state,'unchanged');assert.equal(existsSync(opens),false);
});

test('held and fenced data stays preservable with restrictions intact and no admission authority',async t=>{
 const f=fixture(t);f.e.store.db.exec("INSERT INTO config VALUES('restore-hold','PRIVATE-RESTRICTION')");f.e.close();fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fictional-fence'});
 const result=await backupUnitRoutine(f.directory,f.routine);assert.equal(result.state,'backed_up');
 assert.equal(result.dataCheck.embedded.lifecycle,'fenced');assert.deepEqual(result.dataCheck.holds,['restore-hold']);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE-RESTRICTION|fictional-fence/);
 inspect(f,1,db=>assert.equal(db.prepare("SELECT value FROM config WHERE key='restore-hold'").get()!.value,'PRIVATE-RESTRICTION'));
});

test('unknown, held and incomplete artifacts, checksum drift and changed source binding refuse without deletion',async t=>{
 for(const artifact of ['held-copy.hold','unknown','backup-000000000099']){
  const f=fixture(t);await backupUnitRoutine(f.directory,f.routine);const retained=fileDigest(join(packet(f.routine,1),'database.sqlite'));
  if(artifact.startsWith('backup-'))mkdirSync(join(f.routine,artifact),{mode:0o700});else writeFileSync(join(f.routine,artifact),'HELD',{mode:0o600});
  change(f,'later');await assert.rejects(backupUnitRoutine(f.directory,f.routine),{code:artifact.startsWith('backup-')?'unit_routine_incomplete':'unit_routine_inventory'});
  assert.equal(fileDigest(join(packet(f.routine,1),'database.sqlite')),retained);assert.equal(existsSync(join(f.routine,artifact)),true);
 }
 const f=fixture(t);await backupUnitRoutine(f.directory,f.routine);const file=join(packet(f.routine,1),'database.sqlite');writeFileSync(file,'TAMPERED',{mode:0o600});
 await assert.rejects(backupUnitRoutine(f.directory,f.routine),{code:'unit_routine_artifact_changed'});assert.equal(readFileSync(file,'utf8'),'TAMPERED');
 const g=fixture(t);await backupUnitRoutine(g.directory,g.routine);await assert.rejects(backupUnitRoutine(g.directory,g.routine,{keep:2}),{code:'unit_routine_binding'});
 writeFileSync(join(g.directory,'unit.json'),JSON.stringify({...g.unit,generation:2}),{mode:0o600});await assert.rejects(backupUnitRoutine(g.directory,g.routine),{code:'unit_routine_binding'});
});

test('partial failure is retained, and drift introduced during capture refuses rotation before any deletion',async t=>{
 const f=fixture(t);for(let i=0;i<3;i++){change(f,String(i));await backupUnitRoutine(f.directory,f.routine);}
 const originals=[1,2,3].map(n=>fileDigest(join(packet(f.routine,n),'database.sqlite')));change(f,'failure');
 await assert.rejects(backupUnitRoutine(f.directory,f.routine,{afterSnapshot:()=>{throw Error('PRIVATE-FAILURE');}}),{code:'unit_routine_failed'});
 assert.equal(existsSync(join(packet(f.routine,4),'database.sqlite')),true);assert.equal(existsSync(join(packet(f.routine,4),'manifest.json')),false);
 await assert.rejects(backupUnitRoutine(f.directory,f.routine),{code:'unit_routine_incomplete'});
 for(const [i,hash] of originals.entries())assert.equal(fileDigest(join(packet(f.routine,i+1),'database.sqlite')),hash);
 const g=fixture(t);for(let i=0;i<3;i++){change(g,String(i));await backupUnitRoutine(g.directory,g.routine);}
 change(g,'fourth');await assert.rejects(backupUnitRoutine(g.directory,g.routine,{afterPublication:()=>writeFileSync(join(g.routine,'review.hold'),'HELD',{mode:0o600})}),{code:'unit_routine_inventory'});
 for(const n of [1,2,3,4])assert.equal(existsSync(packet(g.routine,n)),true);
});

test('source and output path protection, inode replacement, stale lock and private CLI refusal stay explicit',async t=>{
 const f=fixture(t),alias=join(f.root,'alias');symlinkSync(f.directory,alias);await assert.rejects(backupUnitRoutine(alias,f.routine));
 await assert.rejects(backupUnitRoutine(f.directory,join(f.directory,'backups')),{code:'unit_routine_overlap'});
 const publicRoot=join(f.root,'public');
 mkdirSync(publicRoot,{mode:0o700});
 chmodSync(publicRoot,0o755);
 assert.equal(statSync(publicRoot).mode&0o777,0o755);
 await assert.rejects(backupUnitRoutine(f.directory,join(publicRoot,'routine')),{code:'private_directory_required'});
 await backupUnitRoutine(f.directory,f.routine);f.e.close();const replacement=join(f.root,'replacement.sqlite');copyFileSync(f.database,replacement);renameSync(replacement,f.database);chmodSync(f.database,0o600);
 const next=await backupUnitRoutine(f.directory,f.routine);assert.equal(next.state,'backed_up');
 mkdirSync(join(f.routine,'.lock'),{mode:0o700});writeFileSync(join(f.routine,'.lock','owner.json'),'private dead owner',{mode:0o600});
 await assert.rejects(backupUnitRoutine(f.directory,f.routine),{code:'unit_routine_locked'});assert.equal(readFileSync(join(f.routine,'.lock','owner.json'),'utf8'),'private dead owner');
 const bad=spawnSync(process.execPath,['src/unit-routine-backup.ts','run',f.directory,f.routine],{cwd,encoding:'utf8',timeout:120000});assert.equal(bad.status,1);assert.match(bad.stderr,/unit_routine_locked/);assert.doesNotMatch(bad.stderr,new RegExp(f.root));
});

test('postpublication error retains completed output without fresh-time fiction; competing invocation and full owner substitution refuse',async t=>{
 const f=fixture(t);change(f,'before');await afterWrite(f);let rival:Promise<any>|undefined;
 await assert.rejects(backupUnitRoutine(f.directory,f.routine,{beforeSnapshot:()=>{rival=backupUnitRoutine(f.directory,f.routine).catch(error=>error);},afterPublication:()=>{throw Error('PRIVATE-LOST-RESPONSE');}}),{code:'unit_routine_failed'});
 assert.equal((await rival!).code,'unit_routine_locked');
 const retained=JSON.parse(readFileSync(join(packet(f.routine,1),'manifest.json'),'utf8')).manifest;
 // That copy is complete. A normal metadata observation keeps its recorded time.
 await afterWrite(f);const observed=await backupUnitRoutine(f.directory,f.routine);
 assert.equal(observed.state,'unchanged');assert.equal(observed.started,retained.started);assert.equal(observed.sequence,1);
 assert.equal(existsSync(packet(f.routine,1)),true);
 const g=fixture(t);writeFileSync(join(g.directory,'unit.json'),JSON.stringify({...g.unit,editor:{...g.unit.editor,root:'p_'+crypto.randomUUID().replaceAll('-','')}}),{mode:0o600});
 await assert.rejects(backupUnitRoutine(g.directory,g.routine),{code:'unit_routine_source_binding'});
 assert.equal(existsSync(join(packet(g.routine,1),'manifest.json')),false);
});
