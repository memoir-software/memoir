/** Acceptance of reviewed memory import using exact released producer rows. */
import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs,{chmodSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import {releasedStorage,reviewedReleasedMemory} from './released-storage.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {digest} from '../src/store.ts';
import {openUnitEngine,unitHostDirectory} from '../src/unit.ts';
import {fixtureTeaching,prepare} from './helpers.ts';

const snapshotHash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const ownerToken=(directory:string)=>JSON.parse(readFileSync(join(directory,'connection.json'),'utf8')).token as string;
function fixture(t:TestContext){
  const old=releasedStorage(),{dir,store,m}=old;
  t.after(()=>store.close());
  const directory=join(dir,'converted'),snapshot=join(dir,'snapshot.sqlite');
  const mapping=reviewedReleasedMemory(old);
  mapping.companions=[{page:m.index,rules:{thisPage:'Preserve qualified testimony and useful navigation.',everythingBelow:''}}];
  return {...old,directory,snapshot,mapping};
}
type Fixture=ReturnType<typeof fixture>;

function capture(f:Fixture){
  f.store.db.prepare('VACUUM INTO ?').run(f.snapshot);
  chmodSync(f.snapshot,0o600);
  return readFileSync(f.snapshot);
}
function convert(f:Fixture,before:Buffer,extra:Parameters<typeof convertLegacyUnit>[5]={}){
  return convertLegacyUnit(f.snapshot,snapshotHash(before),f.directory,'convert-workshop',f.mapping,{systemPages:fixtureTeaching,...extra});
}
function noPlacement(f:Fixture){
  assert.equal(existsSync(f.directory),false);
  assert.equal(existsSync(f.directory+'.creation'),false);
  assert.equal(existsSync(unitHostDirectory(f.directory)),false);
}

test('both snapshot checks work when the file cannot be read into one buffer',t=>{
  const f=fixture(t),before=capture(f);
  // Model Node's whole-file read limit without hashing several GiB in every suite.
  const wholeFile=t.mock.method(fs,'readFileSync',new Proxy(fs.readFileSync,{
    apply(read,receiver,args){
      assert.notEqual(args[0],f.snapshot,'import attempted a whole-snapshot read');
      return Reflect.apply(read,receiver,args);
    }
  }));
  try{
    syncBuiltinESMExports();
    const result=convert(f,before);
    try{assert.equal(result.conversion.sourceSnapshotSha256,snapshotHash(before));}
    finally{result.engine.close();}
  }finally{
    wholeFile.mock.restore();
    syncBuiltinESMExports();
  }
});

test('conversion preserves released page identity and history under fresh owner, funds and teaching',t=>{
  const f=fixture(t),before=capture(f),result=convert(f,before),e=result.engine;
  try{
    assert.equal(result.unit.memoir,f.m.memoir);
    assert.equal(result.unit.ordinary.root,f.m.index);
    assert.equal(result.unit.editor.scope,f.m.manager);
    for(const scope of [f.m.memoir,f.m.manager]){
      for(const kind of ['page','revision','retirement'])for(const original of f.store.list(kind,{memoir:scope}))assert.deepEqual(e.store.get(original.id),original);
    }
    const history='SELECT * FROM history_order WHERE memoir IN (?,?) ORDER BY seq';
    assert.deepEqual(e.store.db.prepare(history).all(f.m.memoir,f.m.manager),f.store.db.prepare(history).all(f.m.memoir,f.m.manager));
    const fresh=ownerToken(f.directory),access=e.connectionAccess(fresh);
    assert.equal(access.permission,'owner');
    assert.notEqual(access.account,f.owner.account);
    for(const old of [f.owner,f.member,f.replacement,f.revoked,f.siblingOwner]){
      assert.throws(()=>e.connectionAccess(old.token),{code:'unavailable'});
      assert.equal(e.store.get(digest(old.token)),undefined);
    }
    assert.equal(e.store.get(`budget:${f.m.memoir}`)!.data.balance,0);
    for(const spent of ['found-orchard','first-fund','second-fund']){
      assert.ok(f.store.receipt('admin',spent));
      assert.equal(e.store.receipt('admin',spent),undefined);
    }
    assert.ok(result.conversion.omitted.receipts>0);
    assert.deepEqual(result.unit.archivalScopes,[]);
    for(const record of [f.sibling.memoir,f.sibling.index,f.siblingOwner.account,f.m.guidance,f.m.writing])assert.equal(e.store.get(record),undefined);
    const host=readFileSync(join(unitHostDirectory(f.directory),'catalog.sqlite'));
    for(const secret of [fresh,f.owner.token,f.replacement.token,f.revoked.token])assert.equal(host.includes(Buffer.from(secret)),false);
  }finally{e.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

for(const point of ['staged','reserved','schema','prepared','data-committed','committed','descriptor','activation-committed'] as const)test(`conversion resumes the same reviewed installation after ${point}`,t=>{
  const f=fixture(t),before=capture(f);
  assert.throws(()=>convert(f,before,{at:stage=>{if(stage===point)throw Error('fictional conversion interruption');}}),/fictional conversion interruption/);
  if(point!=='activation-committed')assert.throws(()=>openUnitEngine(f.directory));
  const result=convert(f,before),e=result.engine;
  try{
    assert.equal(result.unit.memoir,f.m.memoir);
    assert.equal(e.connectionAccess(ownerToken(f.directory)).permission,'owner');
    assert.throws(()=>e.connectionAccess(f.replacement.token),{code:'unavailable'});
    assert.equal(e.store.get(`budget:${f.m.memoir}`)!.data.balance,0);
    assert.deepEqual(e.store.get(f.m.index),f.store.get(f.m.index));
  }finally{e.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('committed conversion refuses lost database instead of refounding',t=>{
  const f=fixture(t),before=capture(f);
  assert.throws(()=>convert(f,before,{at:stage=>{if(stage==='data-committed')throw Error('fictional committed interruption');}}),/fictional committed interruption/);
  writeFileSync(join(f.directory,'unit.sqlite'),'');
  assert.throws(()=>convert(f,before),{code:'unit_creation_database_missing'});
  assert.throws(()=>openUnitEngine(f.directory));
  assert.equal(existsSync(join(f.directory,'installation-complete.json')),false);
  assert.deepEqual(readFileSync(f.snapshot),before);
});

for(const state of ['revoked','unavailable'] as const)test(`legacy public-guidance grant ${state} is omitted without broadening current access`,t=>{
  const f=fixture(t),grant=f.store.get(f.m.memoir+':'+f.m.guidance)!;
  grant.state=state==='revoked'?'revoked':'active';
  grant.data.available=state!=='unavailable';
  f.store.put(grant);
  const before=capture(f),result=convert(f,before),e=result.engine;
  try{
    assert.equal(e.store.get(grant.id),undefined);
    assert.ok(result.conversion.omitted['records:grant']>0);
    assert.deepEqual(result.unit.archivalScopes,[]);
    const s=e.contexts.open(ownerToken(f.directory),'fresh-owner');prepare(e,s.token,s.entry);
    assert.deepEqual(e.archiveCommand(s.token,f.m.memoir,undefined,'archives',{}).archives,[]);
    assert.throws(()=>e.archiveCommand(s.token,f.m.memoir,'report-guidance','page_history',{page:'index'}),{code:'unavailable'});
  }finally{e.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

for(const oldAuthority of ['unknown-receipt','budget-field','multiple-secrets','missing-owner'] as const)test(`omitted ${oldAuthority} carries no authority into the installed unit`,t=>{
  const f=fixture(t);
  if(oldAuthority==='unknown-receipt')f.store.effect('admin','future-operation',['future-operation',f.m.memoir],()=>({identity:f.m.memoir,private:'unmapped retained effect'}));
  else if(oldAuthority==='budget-field'){const r=f.store.get(`budget:${f.m.memoir}`)!;r.data.unmappedPrivate='unknown budget authority';f.store.put(r);}
  else if(oldAuthority==='multiple-secrets'){const r=f.store.get(digest(f.replacement.token))!;f.store.put({...r,id:digest('fictional additional secret')});}
  else{const r=f.store.get(f.owner.account)!;r.data.owner=false;f.store.put(r);}
  const before=capture(f),{engine:e}=convert(f,before);
  try{
    assert.equal(e.store.receipt('admin','future-operation'),undefined);
    assert.deepEqual(e.store.get(`budget:${f.m.memoir}`)!.data,{balance:0});
    assert.equal(e.store.get(f.owner.account),undefined);
    assert.throws(()=>e.connectionAccess(f.replacement.token),{code:'unavailable'});
    assert.throws(()=>e.connectionAccess('fictional additional secret'),{code:'unavailable'});
    assert.equal(e.connectionAccess(ownerToken(f.directory)).permission,'owner');
  }finally{e.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('a page hash mismatch refuses before placement with a reviewed checksum',t=>{
  const f=fixture(t),page=f.store.get(f.m.index)!;
  page.data.body+=' Changed without matching immutable history.';
  f.store.put(page);
  const before=capture(f);
  assert.throws(()=>convert(f,before),{code:'legacy_unit_profile',message:'Invalid retained page representation.'});
  noPlacement(f);
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('new ordinary access excludes private editor memory even if the source secret had owner privileges',t=>{
  const f=fixture(t),before=capture(f),{engine:e,unit}=convert(f,before);
  try{
    assert.throws(()=>e.connectionAccess(f.owner.token),{code:'unavailable'});
    const account=e.createCredential(f.m.memoir,'New fictional ordinary reader');
    const s=e.contexts.open(account.token,'ordinary-after-conversion');prepare(e,s.token,s.entry);prepare(e,s.token,f.m.index);
    assert.throws(()=>e.read(s.token,unit.editor.root),{code:'unavailable'});
    assert.deepEqual(e.archiveCommand(s.token,undefined,undefined,'archives',{}).archives,[]);
    assert.equal(e.exportForAccount(account.token).archives,undefined);
  }finally{e.close();}
  assert.deepEqual(readFileSync(f.snapshot),before);
});

test('a changed valid snapshot cannot use the original review checksum',t=>{
  const f=fixture(t),before=capture(f);
  const second=join(f.dir,'changed.sqlite');
  f.store.effect('admin','later-operation',['later-operation'],()=>({retained:true}));
  f.store.db.prepare('VACUUM INTO ?').run(second);
  chmodSync(second,0o600);
  const changed=readFileSync(second);
  assert.notEqual(snapshotHash(changed),snapshotHash(before));
  assert.throws(()=>convertLegacyUnit(second,snapshotHash(before),f.directory,'convert-workshop',f.mapping,{systemPages:fixtureTeaching}),
    {code:'legacy_unit_profile',message:'The snapshot differs from its reviewed SHA-256.'});
  noPlacement(f);
  assert.deepEqual(readFileSync(second),changed);
  assert.deepEqual(readFileSync(f.snapshot),before);
});
