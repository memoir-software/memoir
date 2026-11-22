import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {appendFileSync,chmodSync,copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {restoreV0325Fixture,releaseFixture} from './v0325-fixture.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {backupInstance,restoreInstance} from '../src/backup.ts';
const cli=fileURLToPath(new URL('../src/local-admin.ts',import.meta.url));
const base=process.env.MEMOIR_ADMIN_EVIDENCE??tmpdir();
function fixture(){const dir=mkdtempSync(join(realpathSync(base),'local admin '));return {dir,instance:join(dir,'Workshop one')};}
function run(args:string[],cwd=tmpdir(),prefix:string[]=[]){
  const result=spawnSync(process.execPath,[...prefix,cli,...args],{cwd,encoding:'utf8',timeout:120_000});
  if(process.env.MEMOIR_ADMIN_EVIDENCE)appendFileSync(join(base,'commands.jsonl'),JSON.stringify({args,prefix,cwd,status:result.status,stdout:result.stdout,stderr:result.stderr})+'\n',{mode:0o600});
  return result;
}
function init(instance:string){
  mkdirSync(instance,{mode:0o700});const original=restoreV0325Fixture(db(instance));
  const manifest={format:'memoir-local-instance-1',state:'complete',database:'instance.sqlite',connection:'connection.json',...original.memoir,account:original.owner.account,teaching:releaseFixture.teaching.fingerprint,created:original.at,timezone:'UTC'};
  writeFileSync(join(instance,'admin.json'),JSON.stringify(manifest),{mode:0o600});
  writeFileSync(join(instance,'initialization.json'),JSON.stringify({format:'memoir-local-instance-1',created:original.at,timezone:'UTC'}),{mode:0o600});
  writeFileSync(join(instance,'connection.json'),JSON.stringify({database:'instance.sqlite',credential:original.owner.token}),{mode:0o600});
  return manifest;
}
function native(instance:string){return createLocalUnit(instance,'workshop',{name:'Fictional workshop',account:'Local owner',endpoint:'http://127.0.0.1:9/v1/commands'});}
function inspect(instance:string){const result=run(['inspect',instance]);assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);}
function db(instance:string){return join(instance,'instance.sqlite');}
function snapshot(database:DatabaseSync){return ['records','events','receipts','credits','config','history_order','sqlite_master'].map(table=>database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());}
function treeBytes(dir:string){return Object.fromEntries(readdirSync(dir).sort().map(name=>[name,readFileSync(join(dir,name)).toString('base64')]));}
const decode=(result:any)=>JSON.parse(result.content[0].text.split('\n')[0]);

test('retired instance creation commands refuse before creating or changing files',()=>{
  const f=fixture(),missing=join(f.dir,'never-created');
  for(const path of [missing,f.instance]){
    if(path===f.instance)init(path);
    const before=existsSync(path)?treeBytes(path):null;
    for(const args of [
      ['init',path,'--name','Workshop','--account','Owner'],
      ['create',path,'research','--name','Research','--account','Owner','--endpoint','http://127.0.0.1:9/v1/commands','--processing','none','--search','none']
    ]){
      const result=run(args);assert.equal(result.status,1);assert.match(result.stderr,/"error":"usage"/);
      assert.equal(existsSync(path),before!==null);if(before)assert.deepEqual(treeBytes(path),before);
    }
  }
});

test('legacy read-only inspection refuses symlink selection',()=>{
  const f=fixture();init(f.instance);const before=treeBytes(f.instance),link=join(f.dir,'link');symlinkSync(f.instance,link);
  for(const args of [['inspect',link]])assert.match(run(args).stderr,/symlink_refused/);
  assert.deepEqual(treeBytes(f.instance),before);
  renameSync(join(f.instance,'instance.sqlite'),join(f.instance,'original.sqlite'));
  symlinkSync(join(f.instance,'original.sqlite'),join(f.instance,'instance.sqlite'));
  assert.match(run(['inspect',f.instance]).stderr,/symlink_refused/);
});

test('native funding uses exact durable receipts and does not activate the editor',()=>{
  const f=fixture(),created=native(f.instance),first=run(['unit-fund',f.instance,'12500','test-topup']);assert.equal(first.status,0,first.stderr);
  assert.deepEqual(JSON.parse(run(['unit-fund',f.instance,'12500','test-topup']).stdout),JSON.parse(first.stdout));
  const changed=run(['unit-fund',f.instance,'12501','test-topup']);assert.equal(changed.status,1);assert.match(changed.stderr,/operation_key_reused/);
  assert.equal(run(['unit-fund',f.instance,'1.5','bad']).status,1);assert.equal(run(['unit-fund',f.instance,'9007199254740992','bad']).status,1);
  const e=openUnitEngine(f.instance);try{
    assert.equal(e.store.get(`budget:${created.memoir}`)!.data.balance,12500);
    assert.equal(e.store.list('task').length,0);assert.equal(e.store.list('runner').length,0);
    assert.equal(e.editor.launch(created.memoir,{},'editor-not-due').status,'no_qualifying_activity');
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type='funded'").get()!.n,1);
  }finally{e.close();}
});

test('inspection reads committed state during a writer transaction without schema or history writes',()=>{
  const f=fixture();init(f.instance);const database=new DatabaseSync(db(f.instance));
  database.exec('PRAGMA journal_mode=WAL');
  try{
    const before=snapshot(database),bytes=readFileSync(db(f.instance)),wal=readFileSync(db(f.instance)+'-wal');
    const initial=inspect(f.instance);database.exec('BEGIN IMMEDIATE');
    database.prepare("UPDATE records SET data=json_set(data,'$.balance',99) WHERE id=?").run(`budget:${initial.memoir}`);
    assert.equal(inspect(f.instance).balance,initial.balance);database.exec('ROLLBACK');
    assert.deepEqual(snapshot(database),before);assert.deepEqual(readFileSync(db(f.instance)),bytes);assert.deepEqual(readFileSync(db(f.instance)+'-wal'),wal);
  }finally{database.close();}
});

test('closed-instance inspection preserves durable bytes and permits only private SQLite coordination sidecars',()=>{
  const f=fixture();init(f.instance);
  const before=treeBytes(f.instance),result=inspect(f.instance);
  const after=treeBytes(f.instance);
  for(const [name,bytes] of Object.entries(before))assert.equal(after[name],bytes,name);
  for(const name of Object.keys(after).filter(name=>!(name in before))){
    assert.ok(['instance.sqlite-wal','instance.sqlite-shm'].includes(name),name);
    assert.equal(lstatSync(join(f.instance,name)).mode&0o777,0o600);
    if(name.endsWith('-wal'))assert.equal(lstatSync(join(f.instance,name)).size,0);
  }
  assert.equal(result.initialization,'complete');
  if(process.env.MEMOIR_ADMIN_EVIDENCE)writeFileSync(join(f.dir,'readonly-files.json'),JSON.stringify({before:Object.keys(before),after:Object.keys(after)},null,2)+'\n',{mode:0o600});
});

test('native funding refuses aggregate integer overflow atomically without consuming a receipt',()=>{
  const f=fixture();native(f.instance);
  const first=run(['unit-fund',f.instance,String(Number.MAX_SAFE_INTEGER),'maximum']);assert.equal(first.status,0,first.stderr);
  const e=openUnitEngine(f.instance);try{
    const before=snapshot(e.store.db),overflow=run(['unit-fund',f.instance,'1','overflow']);
    assert.equal(overflow.status,1);assert.match(overflow.stderr,/invalid_amount/);
    assert.deepEqual(snapshot(e.store.db),before);assert.equal(e.store.list('budget')[0].data.balance,Number.MAX_SAFE_INTEGER);
    assert.deepEqual(JSON.parse(run(['unit-fund',f.instance,String(Number.MAX_SAFE_INTEGER),'maximum']).stdout),JSON.parse(first.stdout));
    assert.equal(run(['unit-fund',f.instance,'0','overflow']).status,0);
  }finally{e.close();}
});

test('legacy compact inspection survives a real held restore; retired funding cannot write',()=>{
  const f=fixture();init(f.instance);const archive=join(f.dir,'backup.json');backupInstance(db(f.instance),archive);
  const restored=join(f.dir,'restored');mkdirSync(restored,{mode:0o700});restoreInstance(archive,db(restored));
  for(const name of ['admin.json','initialization.json','connection.json']){copyFileSync(join(f.instance,name),join(restored,name));chmodSync(join(restored,name),0o600);}
  const database=new DatabaseSync(db(restored));try{
    const before=snapshot(database),bytes=readFileSync(db(restored)),wal=readFileSync(db(restored)+'-wal');
    assert.equal(inspect(restored).restoreHeld,true);
    assert.match(run(['fund',restored,'100','held']).stderr,/usage/);
    assert.deepEqual(snapshot(database),before);assert.deepEqual(readFileSync(db(restored)),bytes);assert.deepEqual(readFileSync(db(restored)+'-wal'),wal);
  }finally{database.close();}
});
