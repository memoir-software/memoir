/** Deliberate mutations over exact released fixtures reach the validator
 * responsible for retained history, or are accounted for as omitted input. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {releasedStorage,reviewedReleasedMemory} from './released-storage.ts';
import type {Store} from '../src/store.ts';
import {fixtureTeaching} from './helpers.ts';
import {receiptCells} from '../src/store.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';

type Fixture=ReturnType<typeof releasedStorage>;
function capture(mutate:(store:Store,m:Fixture['m'])=>void){
  const f=releasedStorage(),{dir,m,store}=f,snapshot=join(dir,'snapshot.sqlite'),destination=join(dir,'converted');
  try{
    mutate(store,m);
    store.db.prepare('VACUUM INTO ?').run(snapshot);
  }finally{store.close();}
  chmodSync(snapshot,0o600);
  const before=readFileSync(snapshot),sha256=createHash('sha256').update(before).digest('hex');
  const install=()=>convertLegacyUnit(snapshot,sha256,destination,'convert',reviewedReleasedMemory(f),{systemPages:fixtureTeaching});
  return {dir,m,snapshot,destination,before,install};
}

test('reviewed import rejects a retained revision with the wrong identity namespace',()=>{
  const f=capture((store,m)=>{
    const revision=store.list('revision',{parent:m.index})[0],changed='companion:'+m.index;
    store.db.exec('PRAGMA foreign_keys=OFF');
    store.db.prepare('UPDATE records SET id=? WHERE id=?').run(changed,revision.id);
    store.db.prepare('UPDATE history_order SET revision=? WHERE revision=?').run(changed,revision.id);
  });
  assert.throws(f.install,{code:'legacy_unit_profile',message:'Invalid immutable revision identity.'});
  assert.equal(existsSync(f.destination),false);
  assert.equal(existsSync(join(f.dir,'.memoir-placements')),false);
  assert.deepEqual(readFileSync(f.snapshot),f.before);
});

test('reviewed import rejects duplicate history allocators at snapshot admission',()=>{
  const f=capture(store=>{store.db.prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('history_order',1)").run();});
  assert.throws(f.install,{code:'legacy_conversion_integrity'});
  assert.equal(existsSync(f.destination),false);
  assert.equal(existsSync(join(f.dir,'.memoir-placements')),false);
  assert.deepEqual(readFileSync(f.snapshot),f.before);
});

test('import reconstructs the history allocator from retained boundaries when its legacy value is low',()=>{
  const f=capture(store=>{store.db.prepare("UPDATE sqlite_sequence SET seq=1 WHERE name='history_order'").run();});
  const source=new DatabaseSync(f.snapshot,{readOnly:true});
  try{assert.equal(source.prepare("SELECT seq FROM sqlite_sequence WHERE name='history_order'").get()!.seq,1);}
  finally{source.close();}
  const r=f.install(),db=r.engine.store.db;
  try{
    const max=Number(db.prepare('SELECT MAX(seq) AS n FROM history_order').get()!.n);
    assert.ok(max>1);
    assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='history_order'").get()!.seq,max);
  }finally{r.engine.close();}
  assert.deepEqual(readFileSync(f.snapshot),f.before);
});

test('fractional legacy funding evidence does not set the fresh unit budget or replay authority',()=>{
  const f=capture((store,m)=>{
    const budget=store.get('budget:'+m.memoir)!;budget.data.balance=1.5;store.put(budget);
    store.db.prepare("UPDATE events SET data=? WHERE type='funded'").run('{"amount":1.5}');
    store.db.prepare("UPDATE receipts SET input=?,output=?,refs=? WHERE key='first-fund'")
      .run(...receiptCells(store.db,['fund',m.memoir,1.5],{balance:1.5}));
  });
  const r=f.install(),{store}=r.engine;
  try{
    assert.equal(store.get('budget:'+f.m.memoir)!.data.balance,0);
    assert.equal(store.receipt('admin','first-fund'),undefined);
    assert.equal(store.db.prepare("SELECT 1 FROM events WHERE type='funded'").get(),undefined);
    assert.ok(r.conversion.omitted.receipts>0);
  }finally{r.engine.close();}
  assert.deepEqual(readFileSync(f.snapshot),f.before);
});

// The released teaching name and link mutations are exercised against an exact
// control in v0325-conversion-acceptance.test.ts. They now verify omission and
// unchanged current teaching, as required by the one-time transition.
