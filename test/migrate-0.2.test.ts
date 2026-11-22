import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,mkdtempSync,readFileSync,existsSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {census,migrate,verify} from '../tools/migrate-0.2.ts';
import {Store,digest} from '../src/store.ts';
import {convertToContentStore} from '../src/content-migration.ts';

// A fictional 0.1.68 instance built with b01da52's own code (tools/migrate-0.2-fixture.ts).
const fixtureDir=new URL('./fixtures/migration-0.1.68/',import.meta.url);
const fixture=JSON.parse(readFileSync(new URL('fixture.json',fixtureDir),'utf8'));
const key=()=>crypto.randomUUID();
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
function input(){
  const dir=mkdtempSync(join(tmpdir(),'memoir-migrate-')),path=join(dir,'old.sqlite');
  const db=new DatabaseSync(path);db.exec(gunzipSync(readFileSync(new URL('instance.sql.gz',fixtureDir))).toString('utf8'));db.close();
  return {dir,path,output:join(dir,'new.sqlite')};
}

test('the 0.2 migration refuses undrained work and an existing output, and never changes its input',()=>{
  const f=input(),before=sha(f.path);
  const c=census(f.path);
  assert.deepEqual(c.storage,[]);assert.equal(c.unfinishedTasks.length,0);
  // The outside save at the end of the fixture was never processed.
  assert.deepEqual(c.pendingRequests.map(r=>[r.kind,r.state]),[['memory','pending']]);
  assert.throws(()=>migrate(f.path,f.output,{}),/Work is not drained: 0 unfinished tasks, 1 unhandled memory or issue requests/);
  assert.throws(()=>migrate(f.path,f.path,{dropPending:true}),/never the input/);
  assert.equal(existsSync(f.output),false);
  migrate(f.path,f.output,{dropPending:true});
  assert.throws(()=>migrate(f.path,f.output,{dropPending:true}),/exists; the migration writes a new database only/);
  // A migrated database is not 0.1.68 storage.
  assert.throws(()=>migrate(f.output,join(f.dir,'again.sqlite'),{dropPending:true}),/Not a 0.1.68 database: schema is 2, expected 1; history-order is missing/);
  assert.equal(sha(f.path),before);
});

test('the 0.2 migration keeps page history, cited sources and connections byte for byte, drops the rest and verifies raw storage',async()=>{
  const f=input(),at='2026-10-20T12:00:00.000Z';
  const result=migrate(f.path,f.output,{dropPending:true,now:at});
  // Kept kinds, and what the fixture holds of them.
  assert.deepEqual(Object.keys(result.kept).sort(),['account','budget','credential','dated-review','dated-tag','grant','memoir','page','publication','resource','retirement','revision','source']);
  for(const kind of ['task','message','session','model-input','usage','runner','draft','review','teaching-update','request-handling','conversation','events','receipts','credits'])
    assert.ok(result.dropped[kind]>0,`${kind} dropped`);
  // The uncited flyer and the unprocessed save's source go; the cited notice stays.
  assert.equal(result.dropped.source,2);
  assert.deepEqual(result.droppedWork,{unfinishedTasks:0,pendingRequests:1});
  assert.deepEqual(result.saving[fixture.memoirs.shared],{name:'Fictional integrated workshop',mode:'auto',idleMinutes:30});
  assert.deepEqual(result.saving[fixture.memoirs.alice],{name:'Fictional Alice private',mode:'auto',idleMinutes:30});
  assert.equal((statSync(f.output).mode&0o777),0o600);

  const checked=await verify(f.path,f.output);
  assert.equal(checked.state,'verified',JSON.stringify(checked.checks.filter(c=>!c.ok)));
  assert.equal(checked.checks.some(c=>c.check.includes('/v1/mcp')),false,'historical storage verification launches no runtime');
  assert.ok(checked.checks.some(c=>c.check==='processing resources match apart from provider backoff (1)'&&c.ok));
  // A resource the migration lost is caught, and only that: the processor
  // would refuse its configured resource (#596).
  const noResource=join(f.dir,'no-resource.sqlite');copyFileSync(f.output,noResource);
  {const d=new DatabaseSync(noResource);d.exec("DELETE FROM records WHERE kind='resource'");d.close();}
  assert.deepEqual((await verify(f.path,noResource)).checks.filter(c=>!c.ok).map(c=>c.check),['processing resources match apart from provider backoff (1)']);
  // A paused resource stays paused; the provider backoff of dropped work goes.
  const backoffIn=join(f.dir,'backoff-in.sqlite'),backoffOut=join(f.dir,'backoff-out.sqlite');copyFileSync(f.path,backoffIn);
  {const d=new DatabaseSync(backoffIn);d.exec(`UPDATE records SET data='{"available":false,"providerRetry":{"attempt":2,"nextRetryAt":"2026-10-20T12:05:00.000Z"}}' WHERE kind='resource'`);d.close();}
  migrate(backoffIn,backoffOut,{dropPending:true,now:at});
  {const d=new DatabaseSync(backoffOut,{readOnly:true});assert.deepEqual(d.prepare("SELECT id,data FROM records WHERE kind='resource'").all().map(r=>({...r})),[{id:'fixture-resource',data:'{"available":false}'}]);d.close();}
  const backoff=await verify(backoffIn,backoffOut);assert.equal(backoff.state,'verified',JSON.stringify(backoff.checks.filter(c=>!c.ok)));
  // A reminder whose tag went missing is caught, and only that.
  const damaged=join(f.dir,'damaged.sqlite');copyFileSync(f.output,damaged);
  const db=new DatabaseSync(damaged);db.exec("DELETE FROM records WHERE kind='dated-tag' AND state='active'");db.close();
  assert.deepEqual((await verify(f.path,damaged)).checks.filter(c=>!c.ok).map(c=>c.check),['every dated reminder in current page text has a kept tag and a live generation (1)']);
  // A citation the input could not resolve either (a teaching example's
  // fictional source) passes; a cited source the migration lost fails.
  const exampleIn=join(f.dir,'example-in.sqlite'),exampleOut=join(f.dir,'example-out.sqlite');copyFileSync(f.path,exampleIn);copyFileSync(f.output,exampleOut);
  for(const path of [exampleIn,exampleOut]){const d=new DatabaseSync(path);
    d.exec(`UPDATE records SET data=json_set(data,'$.body',json_extract(data,'$.body')||char(10)||char(10)||'[^ex]: s_example') WHERE id=(SELECT id FROM records WHERE kind='page' ORDER BY id LIMIT 1)`);d.close();}
  const example=await verify(exampleIn,exampleOut);assert.equal(example.state,'verified',JSON.stringify(example.checks.filter(c=>!c.ok)));
  assert.match(example.checks.find(c=>c.check.startsWith('every citation'))!.check,/1 unresolved in the input too: s_example/);
  const lostSource=join(f.dir,'lost.sqlite');copyFileSync(f.output,lostSource);
  {const d=new DatabaseSync(lostSource);d.exec("DELETE FROM records WHERE kind='source'");d.close();}
  assert.ok((await verify(f.path,lostSource)).checks.some(c=>c.check.startsWith('every citation')&&!c.ok&&/lost: s_/.test(c.detail??'')));

  // A historical database is converted as raw storage, never opened as Engine.
  assert.throws(()=>new Store(f.output),{code:'schema_version'});convertToContentStore(f.output);
  const store=new Store(f.output);
  try{
    assert.deepEqual(store.get(fixture.memoirs.shared)!.data.saving,{mode:'auto',idleMinutes:30});
    assert.deepEqual(store.get(fixture.memoirs.alice)!.data.saving,{mode:'auto',idleMinutes:30});
    const writing=store.get(fixture.memoirs.alice)!.data.writing;assert.equal(store.get(writing)!.data.kind,'writing');
    const tail=Number(store.db.prepare("SELECT max(h.seq) AS n FROM history_order h JOIN records m ON m.id=h.memoir WHERE json_extract(m.data,'$.kind')<>'writing'").get()!.n);
    assert.equal(store.get(`alignment:${fixture.memoirs.alice}`)!.data.reviewed,tail);
    assert.equal(store.db.prepare('SELECT value FROM config WHERE key=?').get(`usage-since:${fixture.memoirs.alice}`)!.value,at);
    for(const token of Object.values(fixture.tokens) as string[])assert.equal(store.get(digest(token))?.state,'active');
    assert.equal(store.list('credential',{state:'revoked'}).length,1);
    const old=new DatabaseSync(f.path,{readOnly:true});
    try{
      const retired=store.list('page',{memoir:fixture.memoirs.alice,state:'retired'});assert.equal(retired.length,1);
      const stored=old.prepare("SELECT r.id,r.data FROM history_order h JOIN records r ON r.id=h.revision WHERE h.page=? ORDER BY h.seq DESC").all(retired[0].id);
      for(const r of stored)assert.deepEqual(store.get(String(r.id))?.data,JSON.parse(String(r.data)));
      assert.deepEqual(store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC').all(retired[0].id).map(r=>r.revision),stored.map(r=>r.id));
    }finally{old.close();}
    const tag=store.list('dated-tag',{memoir:fixture.memoirs.alice,state:'active'})[0];
    assert.equal(store.get(tag.data.current)!.state,'pending');
    assert.equal(store.list('dated-review',{memoir:fixture.memoirs.alice,state:'pending'}).length,1);
    assert.equal(store.list('session').length,0,'raw verification creates no reading or writer session');
  }finally{store.close();}
});
