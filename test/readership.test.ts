import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store,row} from '../src/store.ts';
import {readership} from '../src/readership.ts';
import {seedRead} from './readership-fixture.ts';
import {asVersion2,convertVersion2} from './helpers.ts';
const day=(n:number)=>new Date(Date.UTC(2026,0,1)+n*86400000).toISOString();
const near=(a:number|null,b:number)=>assert.ok(a!==null&&Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('context sets deduplicate rereads and revisions across days; weights stay at context start',()=>{
 const s=new Store(':memory:');try{
  for(const p of ['center','a','b'])seedRead(s,'m',p,'old',day(0));
  seedRead(s,'m','a','old',day(30));seedRead(s,'m','a','old',day(60));
  for(const p of ['center','a'])seedRead(s,'m',p,'new',day(60));
  seedRead(s,'m','b','outside-center',day(60));
  seedRead(s,'m','a','internal',day(60),true);seedRead(s,'foreign','a','foreign',day(60));
  const r=readership(s,'m',['a','b','empty'],'center',day(60));
  near(r.pages.get('center')!.score,1.25);near(r.pages.get('center')!.reach,1);
  near(r.pages.get('a')!.score,1.25);assert.equal(r.pages.get('a')!.contexts,2);near(r.pages.get('a')!.reach,1);
  near(r.pages.get('b')!.score,1.25);near(r.pages.get('b')!.sharedScore,.25);near(r.pages.get('b')!.reach,.2);
  near(r.pages.get('empty')!.reach,0);
  const next=readership(s,'m',['a','b'],'center',day(90));near(next.pages.get('a')!.score,.625);near(next.pages.get('b')!.reach,.2);
  near(readership(s,'m',['b'],'a',day(60)).pages.get('b')!.reach,.2);
  assert.equal(readership(s,'m',['a'],'empty',day(60)).pages.get('a')!.reach,null);
  assert.throws(()=>s.transaction(()=>{seedRead(s,'m','b','failed',day(60));throw Error('rollback');}));
  assert.equal(readership(s,'m',['b'],'center',day(60)).pages.get('b')!.contexts,2);
 }finally{s.close();}
});

test('trusted grouped sessions share one weight and set; equal labels without a group do not',()=>{
 const s=new Store(':memory:');try{
  seedRead(s,'m','center','first',day(0),false,'group');seedRead(s,'m','a','second',day(30),false,'group');
  seedRead(s,'m','a','third',day(60));
  const third=s.get('third')!;third.data.context='first';s.put(third);
  const r=readership(s,'m',['a'],'center',day(60));
  near(r.pages.get('a')!.score,1.25);near(r.pages.get('a')!.sharedScore,.25);near(r.pages.get('a')!.reach,1);
  assert.equal(r.pages.get('a')!.contexts,2);
  // Retiring credentials/session does not erase a delivery that happened.
  const first=s.get('first')!;first.state='retired';s.put(first);
  near(readership(s,'m',['a'],'center',day(60)).pages.get('a')!.reach,1);
 }finally{s.close();}
});

test('unknown timestamps are explicit; the storage conversion preserves evidence and retires only old summaries',()=>{
 const dir=mkdtempSync(join(tmpdir(),'readership-')),file=join(dir,'test.sqlite');let s=new Store(file);
 try{
  seedRead(s,'m','a','context',day(0));
  s.put(row('page-read-decay','page-read-decay:a','m',{score:999,at:day(0)}));
  s.db.prepare("INSERT INTO config VALUES('read-decay-v1','utc_day_start')").run();
  const credits=s.db.prepare('SELECT * FROM credits').all(),events=s.db.prepare('SELECT * FROM events').all();asVersion2(s.db);s.close();convertVersion2(file);
  s=new Store(file,{readOnly:true});const before=s.writes;near(readership(s,'m',['a'],'a',day(30)).pages.get('a')!.score,.5);assert.equal(s.writes,before);s.close();
  s=new Store(file);assert.equal(s.get('page-read-decay:a'),undefined);assert.equal(s.db.prepare("SELECT 1 FROM config WHERE key='read-decay-v1'").get(),undefined);assert.deepEqual(s.db.prepare('SELECT * FROM credits').all(),credits);assert.deepEqual(s.db.prepare('SELECT * FROM events').all(),events);
  s.db.prepare("DELETE FROM events WHERE type='session_started'").run();
  const r=readership(s,'m',['a'],'a',day(30));assert.equal(r.activity.undatedContexts,1);assert.equal(r.activity.available,false);assert.equal(r.pages.get('a')!.score,null);
 }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test('queries use page and local-context indexes, stream only chosen memberships, and write nothing',()=>{
 const s=new Store(':memory:');try{
  s.transaction(()=>{for(let i=0;i<10000;i++)seedRead(s,'m',i%2?'unrelated':'center',`s${i}`,day(i%90));seedRead(s,'m','chosen','s0',day(90));});
  const prepare=s.db.prepare.bind(s.db);let sql='';s.db.prepare=((q:string)=>{sql=q;return prepare(q);}) as typeof s.db.prepare;
  const before=s.writes,start=performance.now(),r=readership(s,'m',['chosen'],'center',day(90));
  assert.equal(r.pages.get('chosen')!.contexts,1);assert.equal(s.writes,before);
  const plan=JSON.stringify(prepare('EXPLAIN QUERY PLAN '+sql).all({memoir:'m'},'center','chosen'));
  assert.match(plan,/credits_page_session/);assert.match(plan,/records_external_context/);assert.match(plan,/events_subject_type/);
  assert.doesNotMatch(sql,/page-day|markdown|\.body/);
  assert.ok(performance.now()-start<60000);
 }finally{s.close();}
});
