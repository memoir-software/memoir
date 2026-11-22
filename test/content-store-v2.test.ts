/** The routine update's conversion of storage version 2 (content-migration.ts)
 * on a file the last version 2 release wrote (test/fixtures/content-store-v2,
 * built by tools/content-store-v2-fixture.ts), and its safety around the swap
 * (review of #852). Fictional data only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs,{chmodSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';


import {convertToContentStore} from '../src/content-migration.ts';
import {checkDatabase} from '../src/backup.ts';
import {ownerPlan} from '../src/local-recovery-state.ts';
import {resolveJson} from '../src/content.ts';
import {logicalNode} from '../src/model-input.ts';

const fixtureDir=new URL('fixtures/content-store-v2/',import.meta.url);
const ids=JSON.parse(readFileSync(new URL('fixture.json',fixtureDir),'utf8'));
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
/** A local instance whose database is the genuine version 2 fixture. */
function v2Instance(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-v2-'))),instance=join(dir,'Workshop');
  mkdirSync(instance,{mode:0o700});
  const database=join(instance,'instance.sqlite');
  for(const suffix of ['','-wal','-shm'])rmSync(database+suffix,{force:true});
  // In WAL mode, as every Store opens it; a dump does not carry the mode.
  const db=new DatabaseSync(database);db.exec(gunzipSync(readFileSync(new URL('instance.sql.gz',fixtureDir))).toString('utf8'));db.exec('PRAGMA journal_mode=WAL');db.close();chmodSync(database,0o600);
  return {dir,instance,database};
}
/** Every row of every table, with its rowid, as logical text. */
function rows(database:string){
  const db=new DatabaseSync(database,{readOnly:true}),out:Record<string,string[]>={};
  try{
    for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('content','content_pack') ORDER BY name").all() as {name:string}[])
      out[name]=db.prepare(`SELECT rowid AS k,* FROM ${name} ORDER BY rowid`).all().map((r:any)=>{
        const {refs,...plain}=r;
        for(const c of ['data','input','output'])if(c in plain&&refs!==undefined){const v=resolveJson(db,r,c as any);plain[c]=JSON.stringify(name==='records'&&r.kind==='model-input'?logicalNode(v):v);}
        return JSON.stringify(plain);
      });
  }finally{db.close();}
  return out;
}
const leftovers=(database:string)=>readdirSync(join(database,'..')).filter(f=>f.includes('.content-store')||f.endsWith('.version-2'));

test('raw conversion of the released version 2 file preserves every logical row without running an old instance',()=>{
 const f=v2Instance();try{
  const before=rows(f.database),result=convertToContentStore(f.database);assert.ok(result.texts>0);
  const after=rows(f.database);
  for(const table of Object.keys(before)){
   const withoutSchema=(rs:string[])=>rs.filter(r=>!r.includes('"key":"schema"'));
   assert.deepEqual(withoutSchema(after[table]),withoutSchema(before[table]),table);
  }
  assert.equal(checkDatabase(f.database).schema,'current');assert.deepEqual(leftovers(f.database),[]);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});

test('the conversion refuses an open database, missing disk space and tables version 2 does not have, changing nothing (review 5, 9, 10)',t=>{
  const f=v2Instance();
  try{
    const original=sha(f.database);
    // Another connection open on the file (review 5).
    const other=new DatabaseSync(f.database);other.prepare('SELECT count(*) FROM records').get();
    try{assert.throws(()=>convertToContentStore(f.database),{code:'storage_busy'});}finally{other.close();}
    assert.equal(sha(f.database),original);
    // Too little free disk beside it (review 10).
    t.mock.method(fs,'statfsSync',()=>({bavail:1000,bsize:4096}));syncBuiltinESMExports();
    try{assert.throws(()=>convertToContentStore(f.database),{code:'storage_disk',message:/MB free beside the database/});}
    finally{t.mock.restoreAll();syncBuiltinESMExports();}
    // A table version 2 does not have (review 9).
    {const db=new DatabaseSync(f.database);db.exec('CREATE TABLE fictional_extra (x TEXT)');db.close();}
    const extra=sha(f.database);
    assert.throws(()=>convertToContentStore(f.database),{code:'storage_change',message:/fictional_extra/});
    assert.equal(sha(f.database),extra);assert.deepEqual(leftovers(f.database),[]);
  }finally{rmSync(f.dir,{recursive:true,force:true});}
});

test('a backup check refuses a version 2 file whose schema differs from version 2',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-v2-check-')),path=join(dir,'copy.sqlite');
  try{
    mkdirSync(dir,{recursive:true});
    const db=new DatabaseSync(path);db.exec(gunzipSync(readFileSync(new URL('instance.sql.gz',fixtureDir))).toString('utf8'));
    db.exec('DROP INDEX records_actor');db.close();
    assert.throws(()=>checkDatabase(path),{code:'backup_schema'});
    assert.ok(existsSync(path));
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('the deploy tells an interrupted conversion that left version 2 in place from one that replaced it (recheck R3)',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-conversion-state-')),db=join(dir,'instance.sqlite'),kept=`${db}.version-2`;
  const state=()=>execFileSync('bash',[fileURLToPath(new URL('../deploy/conversion-state.sh',import.meta.url)),dir],{encoding:'utf8'}).trim();
  try{
    writeFileSync(db,'fictional version 2');assert.equal(state(),'none');
    linkSync(db,kept);assert.equal(state(),'version-2-in-place');
    rmSync(db);writeFileSync(db,'fictional version 3');assert.equal(state(),'converted-in-place');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
