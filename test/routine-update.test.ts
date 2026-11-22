import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {closeSync,copyFileSync,chmodSync,existsSync,rmSync,mkdirSync,mkdtempSync,openSync,readdirSync,readFileSync,realpathSync,statSync,writeFileSync,writeSync} from 'node:fs';
import {hostname,tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {zstdDecompressSync} from 'node:zlib';
import {Engine} from '../src/engine/core.ts';

import {createUnitInstallation} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {backupDatabase,backupRunningDatabase,compressOlderBackups,updateUnit} from '../src/local-update.ts';
import {DURABLE_FORMAT} from '../src/durable-runner.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {checkDatabase} from '../src/backup.ts';
import {loadSystem} from '../src/system.ts';
import {digest} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {prepare,worker,source as admit} from './helpers.ts';
import {releasedStorage} from './released-storage.ts';

function fixture(){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'routine update ')),instance=join(dir,'Workshop');
  const {engine,unit}=createUnitInstallation(instance,'Fictional workshop','found',null),owner=engine.createCredential(unit.memoir,'Owner','owner');
  const created={memoir:unit.memoir,index:unit.ordinary.root},connection={database:join(instance,'unit.sqlite'),credential:owner.token};engine.close();
  const teaching=loadSystem().map(p=>({...p,body:p.body+(p.name==='external'?'\n\nFictional release two teaching.':'')}));
  return {instance,created,connection,database:connection.database,teaching};
}
function rawBackupFixture(){const f=releasedStorage();f.store.close();return {instance:f.dir,database:f.path};}
/** Deliberately malformed historical input: raw SQL bypasses this fixture's
 * native guards; the next native open restores them before checking the update. */
function syntheticCorruption(e:Engine){for(const r of e.store.db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'unit_%'").all())e.store.db.exec(`DROP TRIGGER ${r.name}`);}
const count=(database:string,kind:string)=>{const db=new DatabaseSync(database,{readOnly:true});try{return Number(db.prepare('SELECT count(*) AS n FROM records WHERE kind=?').get(kind)!.n);}finally{db.close();}};
const deadPid=()=>spawnSync(process.execPath,['-e','']).pid!;

test('routine update ends stranded work, installs teaching and keeps saved memory and outside sessions',()=>{
  const f=fixture(),e=openUnitEngine(f.instance),c=f.connection.credential;
  const s=e.contexts.open(c,'ordinary reader');prepare(e,s.token,s.entry);e.fund(f.created.memoir,100000,'fund');
  const source=admit(e,s.token,'Fictional supplier notice','Deliveries close at 17:00.');
  // Runner rows without a Pi Durable format, one left running by a killed
  // processor and one paused, cannot resume: their tasks end.
  const w=worker(e,f.created.memoir),t=e.store.get(w.task)!;
  e.store.put({id:'run_fictional',kind:'runner',memoir:t.memoir,actor:t.actor,parent:w.task,state:'running',data:{task:w.task,owner:{pid:deadPid(),host:hostname()}}});
  const paused=worker(e,f.created.memoir),p=e.store.get(paused.task)!;
  e.store.put({id:'run_paused',kind:'runner',memoir:p.memoir,actor:p.actor,parent:paused.task,state:'paused',data:{task:paused.task,owner:null}});
  e.close();
  writeFileSync(join(f.instance,'processing-owner.json'),JSON.stringify({token:'old',pid:deadPid(),host:hostname(),operation:'processing',started:'2026-01-01T00:00:00Z'}),{mode:0o600});
  const pages=count(f.database,'page'),sources=count(f.database,'source');

  const result=updateUnit(f.instance,{teaching:f.teaching});
  assert.equal(result.staleOwnerCleared,true);assert.equal(existsSync(join(f.instance,'processing-owner.json')),false);
  assert.deepEqual(result.changedPages,['sys_external']);
  assert.deepEqual(result.failedTasks,[w.task,paused.task]);assert.equal('retiredSessions' in result,false);
  assert.equal(statSync(result.backup.file).mode&0o777,0o600);
  assert.equal(createHash('sha256').update(readFileSync(result.backup.file)).digest('hex'),result.backup.sha256);
  assert.match(readFileSync(result.backup.file+'.sha256','utf8'),new RegExp(`^${result.backup.sha256}  `));
  assert.equal(count(f.database,'page'),pages);assert.equal(count(f.database,'source'),sources);
  const after=openUnitEngine(f.instance);try{
    assert.equal(after.store.get('system')!.data.fingerprint,digest(JSON.stringify(f.teaching)));
    assert.equal(after.store.get(source)!.kind,'source');
    assert.equal(after.store.get(w.task)!.state,'failed');assert.equal(after.store.get(s.session)!.state,'active');
    // The outside context finds its session again (D-524). Credit is per
    // revision, so the changed teaching page is unread, but it is not
    // required again before the context continues (#868).
    const same=after.contexts.open(c,'ordinary reader');assert.equal(same.session,s.session);
    assert.equal(after.read(same.token,f.created.index).status,'delivered');
    assert.equal(after.preparationStatus(same.token,'sys_external').at(-1)!.delivered,false);
    assert.match(after.read(same.token,'sys_external').markdown!,/release two teaching/);
  }finally{after.close();}
  // A paused Pi Durable session of the current format survives; one this
  // release cannot read ends. A repeat is harmless.
  const e2=openUnitEngine(f.instance),kept=worker(e2,f.created.memoir),k=e2.store.get(kept.task)!,old=worker(e2,f.created.memoir),o=e2.store.get(old.task)!;
  e2.store.put({id:'run_kept',kind:'runner',memoir:k.memoir,actor:k.actor,parent:kept.task,state:'paused',data:{task:kept.task,owner:null,durable:{format:DURABLE_FORMAT,file:'unused'}}});
  e2.store.put({id:'run_old',kind:'runner',memoir:o.memoir,actor:o.actor,parent:old.task,state:'paused',data:{task:old.task,owner:null,durable:{format:'pi-durable-0.9.0',file:'unused'}}});e2.close();
  const again=updateUnit(f.instance,{teaching:f.teaching});
  assert.deepEqual([again.changedPages,again.failedTasks],[[],[old.task]]);
  const e3=openUnitEngine(f.instance);try{
    assert.equal(e3.store.get(kept.task)!.state,'running');assert.equal(e3.store.get(old.task)!.state,'failed');
  }finally{e3.close();}
  const third=updateUnit(f.instance,{teaching:f.teaching});
  assert.deepEqual(third.failedTasks,[]);
});

test('routine update keeps a bounded set of backups',()=>{
  const f=fixture();for(let i=0;i<3;i++)updateUnit(f.instance,{keep:2});
  const files=readdirSync(join(f.instance,'backups'));
  assert.equal(files.filter(n=>n.endsWith('.sqlite')).length,2);assert.equal(files.filter(n=>n.endsWith('.sha256')).length,2);
  assert.equal(statSync(join(f.instance,'backups')).mode&0o777,0o700);
});

test('a routine backup copy passes the restore check; a damaged or foreign copy does not',()=>{
  const f=fixture(),backup=updateUnit(f.instance).backup.file;
  const r=checkUnitDatabase(backup);
  assert.equal(r.integrity,'ok');assert.equal(r.storageVersion,'3');assert.ok(r.counts.records>0);assert.ok(r.counts.records>0&&r.counts.events>0);
  assert.equal(readFileSync(backup).toString('latin1').includes('Fictional workshop'),true);
  assert.doesNotMatch(JSON.stringify(r),/Fictional workshop/);
  const damaged=backup+'.damaged.sqlite';copyFileSync(backup,damaged);
  const bytes=readFileSync(damaged);bytes.fill(0x55,4096,statSync(damaged).size);writeFileSync(damaged,bytes);
  assert.throws(()=>checkUnitDatabase(damaged));
  const foreign=backup+'.foreign.sqlite',db=new DatabaseSync(foreign);db.exec('CREATE TABLE notes(x)');db.close();chmodSync(foreign,0o600);
  assert.throws(()=>checkUnitDatabase(foreign),{code:'unit_backup_data'});
  assert.throws(()=>checkUnitDatabase(backup+'.missing'));
});

test('a backup is a byte copy of the checkpointed database, with commits still in the write-ahead log',()=>{
  const f=rawBackupFixture(),dir=join(f.instance,'backups');
  mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,'2026-01-01T00-00-00-000Z.sqlite.partial'),'interrupted copy',{mode:0o600});
  // An open connection without automatic checkpoints keeps its commit in the log only.
  const writer=new DatabaseSync(f.database);writer.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO config VALUES('fictional-log-only','kept')");
  try{
    assert.ok(statSync(f.database+'-wal').size>0);
    const backup=backupDatabase(f.database,dir,3);
    assert.equal(statSync(f.database+'-wal').size,0);assert.deepEqual(readFileSync(backup.file),readFileSync(f.database));
    const copy=new DatabaseSync(backup.file,{readOnly:true});
    try{assert.equal(copy.prepare("SELECT value FROM config WHERE key='fictional-log-only'").get()?.value,'kept');}finally{copy.close();}
    assert.equal(checkDatabase(backup.file).integrity,'ok');
    assert.deepEqual(readdirSync(dir).filter(n=>n.endsWith('.partial')),[]);
  }finally{writer.close();}
});

test('a scheduled backup copies the committed state while a writer holds its lock, and skips an unchanged database (#276)',async()=>{
  const f=rawBackupFixture(),dir=join(f.instance,'backups'),files=()=>readdirSync(dir).filter(n=>/\.sqlite(\.zst|\.sha256)?$/.test(n)).sort();
  const value=(file:string,key:string)=>{const db=new DatabaseSync(file,{readOnly:true});try{return db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;}finally{db.close();}};
  // A running service: a commit still in the write-ahead log, and an open write
  // transaction, which the deploy's byte copy would have to wait for.
  const writer=new DatabaseSync(f.database);writer.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO config VALUES('fictional-log-only','kept')");
  try{
    writer.exec("BEGIN IMMEDIATE; INSERT INTO config VALUES('fictional-uncommitted','absent')");
    await new Promise(r=>setTimeout(r,5));
    const first=await backupRunningDatabase(f.database,dir,2);
    assert.equal(first.state,'backed_up');if(first.state!=='backed_up')return;
    assert.equal(writer.isTransaction,true,'the backup waited for no writer');
    // Only the copy and its checksum: no staging or journal file is left.
    assert.deepEqual(readdirSync(dir).sort(),[basename(first.file),basename(first.file)+'.sha256']);
    assert.equal(value(first.file,'fictional-log-only'),'kept');assert.equal(value(first.file,'fictional-uncommitted'),undefined);
    assert.equal(statSync(first.file).mode&0o777,0o600);
    assert.equal(createHash('sha256').update(readFileSync(first.file)).digest('hex'),first.sha256);
    assert.match(readFileSync(first.file+'.sha256','utf8'),new RegExp(`^${first.sha256}  ${basename(first.file)}\n$`));
    assert.equal(checkDatabase(first.file).integrity,'ok');
    writer.exec('ROLLBACK');
    // Nothing was written since: no copy, no read of the database.
    assert.deepEqual(await backupRunningDatabase(f.database,dir,2),{state:'unchanged',newest:first.file});
    assert.deepEqual(files(),[basename(first.file),basename(first.file)+'.sha256']);
    writer.exec("INSERT INTO config VALUES('fictional-later','kept')");
    const second=await backupRunningDatabase(f.database,dir,2);
    assert.equal(second.state,'backed_up');if(second.state!=='backed_up')return;
    assert.equal(value(second.file,'fictional-later'),'kept');
    // The newest stays raw; the older copy is compressed to its own checksum.
    assert.deepEqual(second.compressed,[basename(first.file)]);
    assert.deepEqual(files(),[first.file+'.sha256',first.file+'.zst',second.file,second.file+'.sha256'].map(p=>basename(p)).sort());
    assert.equal(createHash('sha256').update(zstdDecompressSync(readFileSync(first.file+'.zst'))).digest('hex'),first.sha256);
    assert.equal(statSync(first.file+'.zst').mode&0o777,0o600);
    // Retention is shared with the deploy's backups, raw or compressed.
    const third=backupDatabase(f.database,dir,2);
    assert.deepEqual(third.removed,[basename(first.file)]);
    assert.deepEqual(files(),[second.file,second.file+'.sha256',third.file,third.file+'.sha256'].map(p=>basename(p)).sort());
  }finally{writer.close();}
});

test('after a deploy, older backups are compressed and the newest stays raw; a copy that does not match its checksum stays raw',async()=>{
  const f=rawBackupFixture(),dir=join(f.instance,'backups'),names=()=>readdirSync(dir).sort();
  const [a,b,c]=[1,2,3].map(()=>backupDatabase(f.database,dir,3)),n=(file:string)=>basename(file);
  // An interrupted compression leaves a partial file, which a new run replaces.
  writeFileSync(a.file+'.zst.partial','interrupted');
  writeFileSync(b.file+'.sha256',`${'0'.repeat(64)}  ${n(b.file)}\n`);
  await assert.rejects(compressOlderBackups(dir),{code:'backup_compression'});
  assert.deepEqual(names(),[a.file+'.sha256',a.file+'.zst',b.file,b.file+'.sha256',c.file,c.file+'.sha256'].map(n).sort(),'the older copy is compressed; the damaged one stays raw, with no partial file');
  writeFileSync(b.file+'.sha256',`${b.sha256}  ${n(b.file)}\n`);
  assert.deepEqual(await compressOlderBackups(dir),[n(b.file)]);
  assert.deepEqual(names(),[a.file+'.sha256',a.file+'.zst',b.file+'.sha256',b.file+'.zst',c.file,c.file+'.sha256'].map(n).sort());
  assert.deepEqual(await compressOlderBackups(dir),[],'nothing left to compress');
  assert.deepEqual(zstdDecompressSync(readFileSync(a.file+'.zst')),readFileSync(c.file),'nothing was written between the fictional backups');
  // The command the deploy runs once the services are back.
  const d=backupDatabase(f.database,dir,3);
  assert.deepEqual(d.removed,[n(a.file)]);
  assert.deepEqual(await compressOlderBackups(dir),[n(c.file)]);
  assert.deepEqual(names(),[b.file+'.sha256',b.file+'.zst',c.file+'.sha256',c.file+'.zst',d.file,d.file+'.sha256'].map(n).sort());
});

test('a backup larger than zstd\'s input buffer compresses whole, whatever the host\'s cores (#840)',async()=>{
  // 96 MB of fictional words. With zstd worker threads the stream ended early
  // after about 8 MB per worker plus 24 MB, at the speed of a host with few cores.
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-compress-')),older=join(dir,'2026-01-01T00-00-00-000Z.sqlite'),newest=join(dir,'2026-01-02T00-00-00-000Z.sqlite');
  const words=randomBytes(1<<16).toString('base64').match(/.{1,7}/g)!,block=Buffer.from(Array.from({length:(8<<20)/6},()=>words[Math.random()*words.length|0]).join(' ')).subarray(0,8<<20);
  const hash=createHash('sha256'),to=openSync(older,'w',0o600);
  try{for(let i=0;i<12;i++){block.write(`fictional page ${i}`);hash.update(block);writeSync(to,block);}}finally{closeSync(to);}
  const sha256=hash.digest('hex');
  writeFileSync(older+'.sha256',`${sha256}  ${basename(older)}\n`);writeFileSync(newest,'newest');writeFileSync(newest+'.sha256',`0  ${basename(newest)}\n`);
  try{
    assert.deepEqual(await compressOlderBackups(dir),[basename(older)]);
    assert.deepEqual(readdirSync(dir).sort(),[basename(older)+'.sha256',basename(older)+'.zst',basename(newest),basename(newest)+'.sha256']);
    assert.equal(createHash('sha256').update(zstdDecompressSync(readFileSync(older+'.zst'))).digest('hex'),sha256);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('the daily copy on the Mac pulls and checks a new server backup once (#276)',{skip:spawnSync('zstd',['--version']).status!==0&&'needs zstd'},()=>{
  // A fictional server reached through `bash -c`, with sudo as a pass-through.
  // Its paths, the copies and TMPDIR hold spaces, as a host's Application Support does (#371).
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-copy-')),server=join(dir,"fictional server's instance"),bin=join(dir,'bin'),copies=join(dir,'Application Support','copies'),scratch=join(dir,'scratch space');
  mkdirSync(join(server,'backups'),{recursive:true});mkdirSync(bin);mkdirSync(copies,{recursive:true});mkdirSync(scratch);
  const raw=releasedStorage();raw.store.close();
  const backup=backupDatabase(raw.path,join(raw.dir,'backups'),3).file;
  for(const file of [backup,backup+'.sha256'])copyFileSync(file,join(server,'backups',basename(file)));
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\nexec "$@"\n',{mode:0o755});
  const config=join(dir,'deploy.json');
  writeFileSync(config,JSON.stringify({ssh:['bash','-c'],server:{instance:server},local:{releases:join(dir,'releases'),node:process.execPath,backups:copies}}));
  writeFileSync(join(copies,`${basename(backup)}.zst.incoming`),'interrupted pull');
  writeFileSync(join(copies,`${basename(backup)}.zst.incoming.${process.pid}`),'a pull still running');
  const script=fileURLToPath(new URL('../deploy/memoir-backup.sh',import.meta.url));
  const run=()=>spawnSync('bash',[script,'scheduled'],{encoding:'utf8',timeout:120_000,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:config,TMPDIR:scratch}});
  const first=run();assert.equal(first.status,0,first.stderr);
  assert.match(first.stderr,/copied .*\.sqlite/);assert.match(first.stderr,/checksum, schema, integrity and foreign keys ok/);
  assert.deepEqual(readdirSync(copies).sort(),[`${basename(backup)}.sha256`,`${basename(backup)}.zst`,`${basename(backup)}.zst.incoming.${process.pid}`]);
  const second=run();assert.equal(second.status,0,second.stderr);
  assert.match(second.stderr,/already copied/);assert.doesNotMatch(second.stderr,/restored/);
  assert.deepEqual(readdirSync(scratch),[],'the restore check removed its scratch copy');
  // An older server backup is kept compressed there, and is sent as it is.
  spawnSync('zstd',['-q','--rm',join(server,'backups',basename(backup))]);
  for(const file of [`${basename(backup)}.zst`,`${basename(backup)}.sha256`])rmSync(join(copies,file));
  const named=spawnSync('bash',[script,'pull',basename(backup)],{encoding:'utf8',timeout:120_000,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:config,TMPDIR:scratch}});
  assert.equal(named.status,0,named.stderr);assert.match(named.stderr,/copied .*\.sqlite/);
  assert.deepEqual(readFileSync(join(copies,`${basename(backup)}.zst`)),readFileSync(join(server,'backups',`${basename(backup)}.zst`)));
});

test('routine update refuses a running processor, storage changes and invalid teaching without changing anything',()=>{
  const f=fixture(),owner=join(f.instance,'processing-owner.json');
  writeFileSync(owner,JSON.stringify({token:'live',pid:process.pid,host:hostname(),operation:'processing',started:new Date().toISOString()}),{mode:0o600});
  assert.throws(()=>updateUnit(f.instance,{teaching:f.teaching}),{code:'processing_owned'});
  assert.ok(existsSync(owner));spawnSync('rm',[owner]);
  // A database from 0.1 (storage version 1) needs tools/migrate-0.2.ts first.
  const db=new DatabaseSync(f.database);for(const r of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'unit_%'").all())db.exec(`DROP TRIGGER ${r.name}`);db.exec("UPDATE config SET value='1' WHERE key='schema'");
  assert.throws(()=>updateUnit(f.instance,{teaching:f.teaching}),{code:'schema_version'});
  db.exec("UPDATE config SET value='3' WHERE key='schema'");db.close();
  const before=count(f.database,'revision');
  assert.throws(()=>updateUnit(f.instance,{teaching:f.teaching.map(p=>p.name==='external'?{...p,requires:['external']}:p)}),{code:'preparation_cycle'});
  assert.equal(count(f.database,'revision'),before);assert.equal(existsSync(join(f.instance,'backups')),false);
  assert.equal(existsSync(owner),false);
  const e=openUnitEngine(f.instance);try{assert.equal(e.store.get('system')!.data.fingerprint,digest(JSON.stringify(loadSystem())));}finally{e.close();}
});

test('routine update retires a system page the new teaching drops and keeps its history',()=>{
  const f=fixture(),extra={name:'fictional-help',title:'Fictional help',parent:null,body:'Useful optional teaching.'};
  updateUnit(f.instance,{teaching:[...loadSystem(),extra]});
  const dropped=loadSystem();
  const result=updateUnit(f.instance,{teaching:dropped});
  assert.ok(result.changedPages.includes('sys_fictional-help'));
  const e=openUnitEngine(f.instance);try{
    assert.equal(e.store.get('sys_fictional-help')!.state,'retired');assert.ok(e.store.list('revision',{parent:'sys_fictional-help'}).length>0);
    const fresh=e.contexts.open(f.connection.credential,'fresh reader');prepare(e,fresh.token,fresh.entry);
    assert.throws(()=>e.read(fresh.token,'sys_fictional-help'),{code:'page_retired'});
    const retirement=e.store.get('retirement:sys_fictional-help')!;
    assert.equal(retirement.data.publication,result.update);
    assert.equal(e.historyRead(fresh.token,'sys_fictional-help',retirement.data.snapshot).status,'delivered');
    const observation=e.store.get(`${fresh.session}:history:${retirement.data.snapshot}:sys_fictional-help`)!;
    assert.equal(observation.memoir,f.created.memoir,'the actor owns historical observation; fixed system history stays immutable');
  }finally{e.close();}
  assert.deepEqual(updateUnit(f.instance,{teaching:dropped}).changedPages,[]);
});

test('a release that returns to retired system page names revives them with new revisions and append-only history (#686)',()=>{
  // An earlier release's report pages, retired by the next one, as on a
  // server that had report pages before they were called issue pages.
  const f=fixture(),earlier=[{name:'earlier-report',title:'Earlier report',parent:null,body:'Earlier report wording.'},
    {name:'earlier-report-help',title:'Earlier report help',parent:null,requires:['earlier-report'],body:'Earlier help wording.'}];
  updateUnit(f.instance,{teaching:[...loadSystem(),...earlier]});
  updateUnit(f.instance,{teaching:loadSystem()});
  const history=(e:Engine,page:string)=>e.store.db.prepare('SELECT r.data FROM history_order h JOIN records r ON r.id=h.revision WHERE h.page=? ORDER BY h.seq').all(page).map((r:any)=>JSON.parse(r.data));
  const before=new Map<string,any[]>();
  let e=openUnitEngine(f.instance);try{for(const p of earlier){before.set(`sys_${p.name}`,history(e,`sys_${p.name}`));assert.equal(e.store.get(`sys_${p.name}`)!.state,'retired');}}finally{e.close();}
  const returned=earlier.map(p=>({...p,body:p.body.replace('Earlier','Returned')}));
  const result=updateUnit(f.instance,{teaching:[...loadSystem(),...returned]});
  assert.deepEqual(result.changedPages.sort(),['sys_earlier-report','sys_earlier-report-help']);
  e=openUnitEngine(f.instance);try{
    for(const page of ['sys_earlier-report','sys_earlier-report-help']){
      const r=e.store.get(page)!;assert.equal(r.state,'active');assert.match(r.data.body,/^Returned/);
      const versions=history(e,page);
      // Old revisions and the retirement read back unchanged; one new revision follows.
      assert.deepEqual(versions.slice(0,-1),before.get(page));
      assert.deepEqual(versions.map(v=>!!v.retired),[false,true,false]);
      assert.equal(versions.at(-1).page.revision,r.data.revision);
      assert.ok(e.store.get(`retirement:${page}`));
    }
    const fresh=e.contexts.open(f.connection.credential,'fresh reader');prepare(e,fresh.token,fresh.entry);
    assert.match(e.read(fresh.token,'sys_earlier-report').markdown!,/Returned report wording/);
  }finally{e.close();}
  // Retired again, the newer retirement replaces the record; history keeps both.
  const again=updateUnit(f.instance,{teaching:loadSystem()});
  e=openUnitEngine(f.instance);try{
    assert.equal(e.store.get('sys_earlier-report')!.state,'retired');assert.equal(e.store.get('retirement:sys_earlier-report')!.data.publication,again.update);
    assert.deepEqual(history(e,'sys_earlier-report').map(v=>!!v.retired),[false,true,false,true]);
  }finally{e.close();}
});

test('a release page whose id another record holds still refuses: a non-page or a retired page of another name (#686)',()=>{
  for(const holder of ['record','renamed']){
    const f=fixture(),extra={name:'fictional-help',title:'Fictional help',parent:null,body:'Optional teaching that may be retired.'};
    if(holder==='renamed'){updateUnit(f.instance,{teaching:[...loadSystem(),extra]});updateUnit(f.instance,{teaching:loadSystem()});}
    const e=openUnitEngine(f.instance);try{syntheticCorruption(e);
      if(holder==='record')e.store.put({id:'sys_fictional-help',kind:'grant',memoir:'system',actor:'',parent:'',state:'active',data:{}});
      else{const r=e.store.get('sys_fictional-help')!;r.data.name='other-help';e.store.put(r);}
    }finally{e.close();}
    const before=databaseState(f.database);
    assert.throws(()=>updateUnit(f.instance,{teaching:[...loadSystem(),extra]}),{code:'teaching_structure_change',message:/system_structure/});
    assert.deepEqual(databaseState(f.database),before);
  }
});

test('routine update adds an optional teaching page without changing existing preparation',()=>{
  const f=fixture(),teaching=[...f.teaching,{name:'fictional-import-help',title:'Fictional import help',parent:null,body:'Explain the intended knowledge and its sources. Existing preparation is unchanged.'}];
  assert.deepEqual(updateUnit(f.instance,{teaching}).changedPages.sort(),['sys_external','sys_fictional-import-help']);
  const e=openUnitEngine(f.instance);try{
    const s=e.contexts.open(f.connection.credential,'fresh added-help reader');prepare(e,s.token,s.entry);
    assert.equal(e.read(s.token,f.created.index).status,'delivered');
    prepare(e,s.token,'sys_fictional-import-help');assert.match(e.read(s.token,'sys_fictional-import-help').markdown!,/Existing preparation is unchanged/);
  }finally{e.close();}
});

test('a coherent system DAG update preserves identities, history and unchanged credits while refreshing changed preparation',()=>{
  const f=fixture(),baseline=[...loadSystem().map(p=>p.name==='external'?{...p,parent:'index',requires:['fictional-shared']}:p),
    {name:'fictional-shared',title:'Fictional shared preparation',parent:null,requires:[],body:'Keep this already delivered preparation unchanged.'}];
  updateUnit(f.instance,{teaching:baseline});
  const e=openUnitEngine(f.instance),s=e.contexts.open(f.connection.credential,'continuing reader');
  prepare(e,s.token,s.entry);
  const old=e.store.list<any>('page',{memoir:'system'}),history=e.store.list('revision'),ordinary=e.store.get(f.created.index);
  const oldExternal=e.store.get('sys_external')!.data;
  const oldIndex=e.store.get('sys_index')!.data;
  e.close();
  const teaching=[...baseline.map(p=>p.name==='external'?{...p,parent:null,requires:['fictional-shared','fictional-required'],body:p.body+'\n\nUse the release-specific preparation.'}:p),
    {name:'fictional-required',title:'Fictional prerequisite',parent:null,requires:[],body:'This prerequisite must arrive before the revised entry. Optional help: [[sys_external]].'}];
  const result=updateUnit(f.instance,{teaching});
  assert.deepEqual(result.changedPages.sort(),['sys_external','sys_fictional-required']);
  const after=openUnitEngine(f.instance);try{
    for(const p of old)assert.equal(after.store.get(p.id)!.data.id,p.id);
    for(const r of history)assert.deepEqual(after.store.get(r.id),r);
    assert.deepEqual(after.store.get(f.created.index),ordinary);
    assert.equal(after.store.get('sys_index')!.data.revision,oldIndex.revision);
    assert.notEqual(after.store.get('sys_external')!.data.revision,oldExternal.revision);
    assert.equal(after.store.get('sys_external')!.data.parent,null);
    assert.equal(after.store.list('revision',{parent:'sys_external'}).length,history.filter(r=>r.parent==='sys_external').length+1);
    assert.equal(after.contexts.open(f.connection.credential,'continuing reader').session,s.session);
    const missing=after.preparationStatus(s.token,'sys_external').filter(p=>!p.delivered).map(p=>p.id);
    assert.deepEqual(missing,['sys_fictional-required','sys_external']);
    // A prepared outside context continues without them (#868).
    assert.equal(after.read(s.token,f.created.index).status,'delivered');
  }finally{after.close();}
});

const databaseState=(database:string)=>{
  const db=new DatabaseSync(database,{readOnly:true});try{return ['records','history_order','events'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());}finally{db.close();}
};

test('system retirement refuses live ordinary pages, held drafts and resumable context references without effects',()=>{
  for(const reference of ['page','draft','session','task']){
    const f=fixture(),extra={name:'fictional-help',title:'Fictional help',parent:null,body:'Optional teaching that may be retired.'};
    updateUnit(f.instance,{teaching:[...loadSystem(),extra]});
    const e=openUnitEngine(f.instance);try{
      if(reference==='page'||reference==='draft'){
        const r=e.store.get(f.created.index)!;r.data.requires=['sys_fictional-help'];r.data.revision=contentRevision(r.data);
        if(reference==='draft'){r.id='fictional-held-draft';r.kind='draft';r.parent=f.created.index;}
        e.store.put(r);
      }else if(reference==='session'){
        const s=e.contexts.open(f.connection.credential,'continuing reader'),r=e.store.get(s.session)!;
        r.data.entry='sys_fictional-help';e.store.put(r);
      }else{
        e.store.put({id:'fictional-task',kind:'task',memoir:f.created.memoir,actor:'fictional',parent:'',state:'running',data:{required:['sys_fictional-help']}});
      }
    }finally{e.close();}
    const before=databaseState(f.database);
    assert.throws(()=>updateUnit(f.instance,{teaching:loadSystem()}),{code:'teaching_structure_change'});
    assert.deepEqual(databaseState(f.database),before);
  }
});

test('a release cannot hide corrupt system content or missing current history by retiring the page',()=>{
  for(const corruption of ['body','history']){
    const f=fixture(),extra={name:'fictional-help',title:'Fictional help',parent:null,body:'Optional teaching that may be retired.'};
    updateUnit(f.instance,{teaching:[...loadSystem(),extra]});
    const e=openUnitEngine(f.instance);try{syntheticCorruption(e);
      if(corruption==='body'){const p=e.store.get('sys_fictional-help')!;p.data.body+=' Unrecorded alteration.';e.store.put(p);}
      else {
        e.store.db.prepare("DELETE FROM history_order WHERE page='sys_fictional-help'").run();
        e.store.db.prepare("DELETE FROM records WHERE kind='revision' AND parent='sys_fictional-help'").run();
      }
    }finally{e.close();}
    const before=databaseState(f.database);
    assert.throws(()=>updateUnit(f.instance,{teaching:loadSystem()}),/system_revision/);
    assert.deepEqual(databaseState(f.database),before);
  }
});

test('a late update failure rolls back task settlement, release records and history and leaves durable files',()=>{
  const f=fixture(),e=openUnitEngine(f.instance);e.fund(f.created.memoir,100000,'fund');
  const w=worker(e,f.created.memoir),t=e.store.get(w.task)!,dir=join(f.instance,'durable'),file=join(dir,'run_legacy.sqlite');
  mkdirSync(dir);writeFileSync(file,'retained fictional durable state');
  e.store.put({id:'run_legacy',kind:'runner',memoir:t.memoir,actor:t.actor,parent:w.task,state:'paused',data:{task:w.task,owner:null,durable:{format:'incompatible',file,session:w.session}}});
  e.store.db.exec("CREATE TRIGGER reject_update_receipt BEFORE INSERT ON records WHEN NEW.kind='unit-teaching-update' BEGIN SELECT RAISE(ABORT,'fictional late update refusal'); END");
  e.close();
  const before=databaseState(f.database);
  assert.throws(()=>updateUnit(f.instance,{teaching:f.teaching}),/fictional late update refusal/);
  assert.deepEqual(databaseState(f.database),before);
  assert.equal(readFileSync(file,'utf8'),'retained fictional durable state');
  assert.equal(existsSync(join(f.instance,'processing-owner.json')),false);
  assert.ok(readdirSync(join(f.instance,'backups')).some(file=>file.endsWith('.sqlite')));
});

// Reproduce the old updater's actual omission: only the page state changed;
// the subsequent 0.2 cutover kept pages/history but dropped update receipts.
function legacyRetirement(){
  const f=fixture(),page='sys_fictional-legacy';
  updateUnit(f.instance,{teaching:[...loadSystem(),{name:'fictional-legacy',title:'Fictional legacy',parent:null,body:'Earlier optional system teaching.'}]});
  const e=openUnitEngine(f.instance);
  try{syntheticCorruption(e);
    const r=e.store.get(page)!;r.state='retired';e.store.put(r);
    const system=e.store.get('system')!;system.data.fingerprint=digest(JSON.stringify(loadSystem()));e.store.put(system);
    e.store.db.exec("DELETE FROM records WHERE kind='unit-teaching-update'");
  }finally{e.close();}
  return {...f,page};
}
test('synthetic legacy retirement appends observed-now history while preserving exact earlier evidence',()=>{
  const f=legacyRetirement(),before=databaseState(f.database),file=join(f.instance,'transfer.json');
  const result=updateUnit(f.instance);
  assert.deepEqual(result.changedPages,[]);assert.deepEqual(result.reconciledRetirements,[f.page]);
  const e=openUnitEngine(f.instance);
  try{
    const [records,history]=before;
    for(const r of records)assert.deepEqual(e.store.db.prepare('SELECT * FROM records WHERE id=?').get(r.id!),r);
    assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all().slice(0,history.length),history);
    const latest=e.store.get(e.latestRevision(f.page))!;
    assert.equal(latest.data.retired,true);
    assert.equal(latest.data.reconciliation.observedAt,result.at);
    assert.equal(latest.data.reconciliation.originalRetirementTime,null);
    assert.equal(latest.data.reconciliation.originalRetirementReason,null);
    assert.equal(latest.data.reconciliation.retirementRecord,null);
    assert.deepEqual(latest.data.page,e.store.get(f.page)!.data);
    assert.equal(e.store.list('revision').length,records.filter(r=>r.kind==='revision').length+1);
    assert.equal(e.store.get(`retirement:${f.page}`)!.data.at,result.at);
    assert.equal(e.store.get('system')!.data.fingerprint,digest(JSON.stringify(loadSystem())));
  }finally{e.close();}
  const revisionCount=count(f.database,'revision');
  assert.deepEqual(updateUnit(f.instance).reconciledRetirements,[]);
  assert.equal(count(f.database,'revision'),revisionCount);
});
test('legacy reconciliation refuses ambiguous body, history, ownership, state and released-page shapes without effects',()=>{
  for(const corruption of ['body','missing-history','history-owner','history-parent','history-reason','unindexed-revision','page-owner','prior-retirement','existing-record','matching-retirement','released']){
    const f=legacyRetirement(),e=openUnitEngine(f.instance);
    try{syntheticCorruption(e);
      const p=e.store.get(f.page)!,v=e.store.get(e.latestRevision(f.page))!;
      if(corruption==='body'){p.data.body+=' Unrecorded.';p.data.revision=contentRevision(p.data);e.store.put(p);}
      if(corruption==='missing-history')e.store.db.prepare('DELETE FROM history_order WHERE page=?').run(f.page);
      if(corruption==='history-owner'){v.memoir=f.created.memoir;e.store.put(v);}
      if(corruption==='history-parent'){v.parent=f.created.index;e.store.put(v);}
      if(corruption==='history-reason'){v.data.reason='unknown';e.store.put(v);}
      if(corruption==='unindexed-revision'){
        e.store.put({...v,id:'rev_fictional_unindexed'});
        e.store.db.prepare('DELETE FROM history_order WHERE revision=?').run('rev_fictional_unindexed');
      }
      if(corruption==='page-owner'){p.actor='unexpected';e.store.put(p);}
      if(corruption==='prior-retirement'){
        v.data.retired=true;e.store.put(v);
        const newer={...v,id:'rev_fictional_newer',data:{page:p.data,reason:v.data.reason}};e.store.put(newer);
      }
      if(corruption==='existing-record')e.store.put({id:`retirement:${f.page}`,kind:'source',memoir:'system',actor:'',parent:'',state:'active',data:{}});
      if(corruption==='matching-retirement')e.store.put({id:`retirement:${f.page}`,kind:'retirement',memoir:'system',actor:'admin',parent:f.page,state:'active',
        data:{snapshot:v.id,publication:v.data.reason.slice('system-update:'.length),at:p.data.updated}});
    }finally{e.close();}
    const before=databaseState(f.database);
    const teaching=corruption==='released'?[...loadSystem(),{name:'fictional-legacy',title:'Fictional legacy',parent:null,body:'Earlier optional system teaching.'}]:loadSystem();
    assert.throws(()=>updateUnit(f.instance,{teaching}),{code:'teaching_structure_change'},corruption);
    assert.deepEqual(databaseState(f.database),before,corruption);
  }
});
test('legacy reconciliation rollback preserves every row and ordinary retired discrepancies are not repaired',()=>{
  const f=legacyRetirement(),e=openUnitEngine(f.instance);
  try{e.store.db.exec("CREATE TRIGGER reject_legacy_receipt BEFORE INSERT ON records WHEN NEW.kind='unit-teaching-update' BEGIN SELECT RAISE(ABORT,'fictional reconciliation failure'); END");}finally{e.close();}
  const before=databaseState(f.database);
  assert.throws(()=>updateUnit(f.instance),/fictional reconciliation failure/);
  assert.deepEqual(databaseState(f.database),before);
  assert.ok(readdirSync(join(f.instance,'backups')).some(f=>f.endsWith('.sqlite')));
  const ordinary=fixture(),o=openUnitEngine(ordinary.instance);let retained;
  try{const p=o.store.get(ordinary.created.index)!;p.state='retired';o.store.put(p);retained=o.store.get(p.id);}finally{o.close();}
  assert.deepEqual(updateUnit(ordinary.instance).reconciledRetirements,[]);
  const after=openUnitEngine(ordinary.instance);try{assert.deepEqual(after.store.get(ordinary.created.index),retained);}finally{after.close();}
});
