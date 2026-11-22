import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,cpSync,existsSync,lstatSync,mkdtempSync,readFileSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inspectUnit} from '../src/unit-inspection.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {fenceUnitSource,unitHostDirectory} from '../src/unit.ts';
import {holdUnitHostPlacement} from '../src/unit-placement.ts';
import {addressOf,encodeJson,refsCell,resolveJson} from '../src/content.ts';
import type {SystemPage} from '../src/system.ts';
import {fixtureTeaching} from './helpers.ts';

const key=()=>crypto.randomUUID();
function fixture(full=false,pages:SystemPage[]=fixtureTeaching){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-inspection-')),directory=join(root,'unit');
  const created=createLocalUnit(directory,'fictional-create',{name:'PRIVATE-NAME',account:'PRIVATE-ACCOUNT',endpoint:'http://127.0.0.1:8199/v1/commands'},full?{}:{systemPages:pages});
  return {root,directory,created,database:join(directory,'unit.sqlite')};
}
function mutate(f:ReturnType<typeof fixture>,fn:(db:DatabaseSync)=>void){
  const db=new DatabaseSync(f.database);
  try{for(const r of db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger'").all())db.exec(`DROP TRIGGER "${String(r.name).replaceAll('"','""')}"`);fn(db);}finally{db.close();}
}

test('native private inspection reads committed WAL metadata without scanning ordinary/private records',()=>{
  const f=fixture(true),e=openUnitEngine(f.directory),unit=e.store.unit!;
  e.admitSource(unit.memoir,f.created.account!,'PRIVATE-SOURCE','PRIVATE-ORDINARY-BODY');
  e.admitSource(unit.editor.scope,f.created.account!,'PRIVATE-EDITOR','PRIVATE-EDITOR-BODY');
  // A deliberately unusable unrelated source proves inspection is no data check.
  const source=e.store.db.prepare("SELECT id FROM records WHERE kind='source' LIMIT 1").get()!;
  e.store.db.prepare("UPDATE records SET data=?,refs=? WHERE id=?").run(JSON.stringify({text:'a'.repeat(64)}),'["/text"]',source.id);
  e.store.db.exec('PRAGMA wal_autocheckpoint=0');
  for(const hold of ['restore-hold','integrity-halt','development-pause'])e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(hold,'PRIVATE-HOLD-REASON');
  assert.ok(readFileSync(f.database+'-wal').length>0);
  const before=e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),config=e.store.db.prepare('SELECT * FROM config ORDER BY key').all();
  const main=readFileSync(f.database),wal=readFileSync(f.database+'-wal');
  const sibling=join(f.root,'sibling.sqlite');writeFileSync(sibling,'PRIVATE-CORRUPT-SIBLING',{mode:0o600});
  const originalPrepare=DatabaseSync.prototype.prepare,originalExec=DatabaseSync.prototype.exec,queries:string[]=[];
  DatabaseSync.prototype.prepare=function(sql:string){queries.push(sql);return originalPrepare.call(this,sql);};
  DatabaseSync.prototype.exec=function(sql:string){queries.push(sql);return originalExec.call(this,sql);};
  let result:ReturnType<typeof inspectUnit>;
  try{result=inspectUnit(f.directory);}finally{DatabaseSync.prototype.prepare=originalPrepare;DatabaseSync.prototype.exec=originalExec;}
  assert.equal(result.memoir,unit.memoir);assert.equal(result.generation,1);assert.equal(result.teachingMatchesCheckout,true);
  assert.deepEqual(result.holds,{restore:true,integrity:true,development:true});
  assert.deepEqual(result.localPlacement,{headMatchesSelected:true,hold:null,retired:false,deleted:false});
  assert.equal(result.availability,'not-checked');assert.equal(result.integrity,'not-checked');assert.equal(result.executableSchema,'not-checked');
  assert.equal(result.globalFreshness,'not-checked');assert.equal(result.restoration,'not-checked');assert.equal(result.activation,'not-authorized');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|source|account|token|operation|directory/);
  assert.ok(queries.some(sql=>sql.includes("WHERE id='system'")));
  assert.ok(queries.every(sql=>!/\b(INSERT|UPDATE|DELETE|CREATE|DROP|VACUUM|CHECKPOINT|IMMEDIATE|integrity_check|foreign_key_check)\b/i.test(sql)));
  assert.ok(queries.filter(sql=>/FROM records/i.test(sql)).every(sql=>sql.includes("WHERE id='system'")));
  assert.deepEqual(e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);assert.deepEqual(e.store.db.prepare('SELECT * FROM config ORDER BY key').all(),config);
  assert.deepEqual(readFileSync(f.database),main);assert.deepEqual(readFileSync(f.database+'-wal'),wal);
  assert.equal(readFileSync(sibling,'utf8'),'PRIVATE-CORRUPT-SIBLING');e.close();
});

test('stale teaching and database holds are observations, while a real source fence stays held',()=>{
  const f=fixture();assert.equal(inspectUnit(f.directory).teachingMatchesCheckout,false);
  fenceUnitSource(f.directory,{memoir:f.created.memoir,generation:1,operation:'PRIVATE-FENCE-OPERATION'});
  const result=inspectUnit(f.directory);assert.equal(result.embeddedLifecycle,'fenced');assert.equal(result.localPlacement.hold,'fenced');
  assert.equal(result.localPlacement.headMatchesSelected,true);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
});

test('a host restoration hold remains inspectable without its release',()=>{
  const f=fixture();holdUnitHostPlacement(f.directory,{memoir:f.created.memoir,generation:1},'restore','PRIVATE-RESTORE');
  const result=inspectUnit(f.directory);assert.equal(result.localPlacement.hold,'restore');assert.equal(result.embeddedLifecycle,'active');
  assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
});

test('missing or mismatched host authority refuses without enrollment or alternate content opens',()=>{
  const f=fixture(),host=unitHostDirectory(f.directory);renameSync(host,host+'.offline');
  assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});assert.equal(existsSync(host),false);
  renameSync(host+'.offline',host);
  const copy=join(f.root,'copy');cpSync(f.directory,copy,{recursive:true});chmodSync(copy,0o700);
  assert.equal(lstatSync(copy).mode&0o777,0o700);assert.equal(lstatSync(copy).isDirectory(),true);
  for(const name of ['unit.json','unit.sqlite','creation','host-placement.json',...['-wal','-shm','-journal'].filter(s=>lstatSync(join(copy,'unit.sqlite'+s),{throwIfNoEntry:false})).map(s=>'unit.sqlite'+s)]){
    const stat=lstatSync(join(copy,name));assert.equal(stat.isFile(),true);assert.equal(stat.mode&0o077,0);
  }
  const original=DatabaseSync.prototype.prepare,queries:string[]=[];
  DatabaseSync.prototype.prepare=function(sql:string){queries.push(sql);return original.call(this,sql);};
  try{assert.throws(()=>inspectUnit(copy),{code:'unit_inspection'});}finally{DatabaseSync.prototype.prepare=original;}
  assert.ok(queries.includes('SELECT value FROM placements WHERE memoir=? AND generation=?'));
  assert.ok(queries.every(sql=>!(/FROM config|FROM records/i.test(sql))));
});

test('native producer system-view references resolve without exposing their text; missing required metadata refuses',()=>{
  const replacement='Fictional system passage. '.repeat(48),alternate='Fictional external passage. '.repeat(48);
  const pages=fixtureTeaching.map(p=>p.name==='dated-review'?{...p,body:replacement,views:[{readers:['external'],replace:replacement,with:alternate}]}:p);
  const f=fixture(false,pages),db=new DatabaseSync(f.database,{readOnly:true});
  try{
    const raw=db.prepare("SELECT data,refs FROM records WHERE id='system'").get()!;
    assert.ok(JSON.parse(String(raw.refs)).some((p:string)=>p.startsWith('/views/')));
    assert.equal(String(raw.data).includes(replacement),false);assert.equal(String(raw.data).includes(alternate),false);
    const logical=resolveJson(db,raw);assert.equal(logical.views['sys_dated-review'][0].replace,replacement);assert.equal(logical.views['sys_dated-review'][0].with,alternate);
  }finally{db.close();}
  const result=inspectUnit(f.directory);assert.equal(result.teachingMatchesCheckout,false);
  assert.equal(JSON.stringify(result).includes(replacement),false);assert.equal(JSON.stringify(result).includes(alternate),false);
  mutate(f,db=>{assert.equal(db.prepare('DELETE FROM content WHERE hash=?').run(Buffer.from(addressOf(replacement),'hex')).changes,1);});
  assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});
});

test('logical long fingerprints cannot masquerade as their valid-looking stored content address',()=>{
  const f=fixture(),e=openUnitEngine(f.directory),long='f'.repeat(2048),system=e.store.get('system')!;
  e.store.updateCorpus(()=>{
    const encoded=encodeJson(e.store.db,{...system.data,fingerprint:long});
    assert.ok(encoded.refs.includes('/fingerprint'));
    assert.match(JSON.parse(encoded.json).fingerprint,/^[a-f0-9]{64}$/);
    e.store.db.prepare("UPDATE records SET data=?,refs=? WHERE id='system'").run(encoded.json,refsCell(encoded.refs));
  });
  assert.equal(e.store.get('system')!.data.fingerprint,long);e.close();
  assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});
});

for(const part of ['owner','generation','schema','system'])test(`native inspection refuses mismatched ${part} metadata without disclosing it`,()=>{
  const f=fixture();mutate(f,db=>{
    if(part==='owner')db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run('{"PRIVATE-INVALID":true}');
    if(part==='generation')db.prepare("UPDATE config SET value=? WHERE key='unit-placement'").run(JSON.stringify({memoir:f.created.memoir,generation:2,lifecycle:'active'}));
    if(part==='schema')db.prepare("UPDATE config SET value='PRIVATE-SCHEMA' WHERE key='schema'").run();
    if(part==='system')db.prepare("UPDATE records SET data=? WHERE id='system'").run('{"fingerprint":"PRIVATE-BAD-FINGERPRINT"}');
  });
  assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});
});

for(const family of ['unit','catalog'])for(const suffix of ['-wal','-shm','-journal'])test(`${family} dangling ${suffix} refuses before SQLite opens`,()=>{
  const f=fixture(),database=family==='unit'?f.database:join(unitHostDirectory(f.directory),'catalog.sqlite');
  symlinkSync(join(f.root,'PRIVATE-MISSING'),database+suffix);
  const original=DatabaseSync.prototype.prepare;let prepared=0;
  DatabaseSync.prototype.prepare=function(sql:string){prepared++;return original.call(this,sql);};
  try{assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});}finally{DatabaseSync.prototype.prepare=original;}
  assert.equal(prepared,0);
});

test('private modes, selected links, absent inputs and CLI failures preserve private contents',()=>{
  const f=fixture();chmodSync(join(f.directory,'unit.json'),0o644);assert.throws(()=>inspectUnit(f.directory),{code:'unit_inspection'});
  chmodSync(join(f.directory,'unit.json'),0o600);const link=join(f.root,'link');symlinkSync(f.directory,link);assert.throws(()=>inspectUnit(link),{code:'unit_inspection'});
  const missing=join(f.root,'PRIVATE-MISSING');assert.throws(()=>inspectUnit(missing),{code:'unit_inspection'});assert.equal(existsSync(missing),false);
  const good=spawnSync(process.execPath,['src/local-admin.ts','unit-inspect',f.directory],{cwd:process.cwd(),encoding:'utf8'});
  assert.equal(good.status,0,good.stderr);assert.deepEqual(JSON.parse(good.stdout),inspectUnit(f.directory));
  writeFileSync(join(f.directory,'unit.json'),'{"PRIVATE-JSON-SENTINEL":',{mode:0o600});
  const bad=spawnSync(process.execPath,['src/local-admin.ts','unit-inspect',f.directory],{cwd:process.cwd(),encoding:'utf8'});
  assert.equal(bad.status,1);assert.equal(JSON.parse(bad.stderr.split('\n').find(line=>line.startsWith('{'))!).error,'unit_inspection');
  assert.doesNotMatch(bad.stdout+bad.stderr,/PRIVATE-JSON-SENTINEL/);assert.equal((bad.stdout+bad.stderr).includes(f.root),false);
});
