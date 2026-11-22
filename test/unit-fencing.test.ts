import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {request} from 'node:http';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {createUnitEngine,openUnitEngine,fenceUnitSource} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {row} from '../src/store.ts';
import {runWorker,fixtureScribe} from './helpers.ts';
const key=()=>crypto.randomUUID();
const fixture=()=>{const root=mkdtempSync(join(tmpdir(),'memoir-fencing-')),directory=join(root,'a');return {root,directory,...createUnitEngine(directory,'Fictional source',key())};};
const fence=(f:ReturnType<typeof fixture>,operation:string=key())=>fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:f.unit.generation,operation});
const fingerprint=(e:ReturnType<typeof openUnitEngine>)=>JSON.stringify(['records','events','history_order','receipts','credits','content','content_pack'].map(table=>e.store.db.prepare(`SELECT * FROM ${table}`).all()));

test('local source fence holds pre-opened engines and service, exact retries and restart; sibling remains active',async()=>{
  const f=fixture(),e=f.engine,peer=openUnitEngine(f.directory),b=createUnitEngine(join(f.root,'b'),'Fictional sibling',key());
  const credential=e.createCredential(f.unit.memoir,'Fictional reader');
  const server=createMemoryService(peer);server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  const client=new MemoirClient([{name:'source',backend:new HttpCommandBackend(`${base}/v1/commands`,credential.token)}]);
  try{
    assert.equal((await client.call({command:'startup'})).isError,undefined);
    assert.throws(()=>fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:2,operation:'retry'}),{code:'unit_generation_mismatch'});
    assert.throws(()=>fenceUnitSource(f.directory,{memoir:b.unit.memoir,generation:1,operation:'retry'}),{code:'unit_identity_mismatch'});
    const result=fence(f,'retry'),before=fingerprint(e);
    assert.deepEqual(fence(f,'retry'),result);
    assert.throws(()=>fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:2,operation:'retry'}),{code:'operation_key_reused'});
    assert.throws(()=>fence(f,'changed'),{code:'unit_already_fenced'});
    for(const engine of [e,peer]){
      assert.throws(()=>engine.fund(f.unit.memoir,1,key()),{code:'unit_fenced'});
      assert.throws(()=>engine.store.put(row('source','blocked',f.unit.memoir,{content:'Never saved'})),{code:'unit_fenced'});
      assert.throws(()=>engine.store.effect('x',key(),{},()=>42),{code:'unit_fenced'});
      assert.throws(()=>engine.store.snapshot(()=>engine.store.put(row('source','snapshot',f.unit.memoir,{}))),{code:'unit_fenced'});
      assert.equal(engine.store.list('incident').length,0);
    }
    for(const path of ['/v1/commands','/unknown']){
      const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${credential.token}`},body:JSON.stringify({operation:'contract'})});
      assert.equal(response.status,503);assert.equal((await response.json() as any).error,'unit_fenced');
    }
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    assert.throws(()=>openUnitEngine(f.directory,{readOnly:true}),{code:'unit_fenced'});
    b.engine.fund(b.unit.memoir,10,key());assert.equal(b.engine.store.list('incident').length,0);
    assert.equal(fingerprint(e),before);
    assert.equal(existsSync(join(f.directory,'memoir-unavailable.json')),false);
  }finally{client.close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});peer.close();e.close();b.engine.close();rmSync(f.root,{recursive:true,force:true});}
});

test('direct SQL cannot mutate any unit table or erase/replace the placement hold',()=>{
  const f=fixture(),e=f.engine,db=e.store.db;
  try{
    e.store.effect('fixture','receipt',{},()=>1);
    fence(f);const before=fingerprint(e);
    const inserts=[
      ()=>db.prepare("INSERT INTO records VALUES('raw','source',?,'','','active','{}',NULL)").run(f.unit.memoir),
      ()=>db.prepare("INSERT INTO events(memoir,actor,audience,subject,type,at,data) VALUES(?,'','','','','','{}')").run(f.unit.memoir),
      ()=>db.prepare("INSERT INTO history_order(revision,memoir,page,reason) VALUES('none',?,'none','')").run(f.unit.memoir),
      ()=>db.exec("INSERT INTO receipts VALUES('raw','key','{}','{}',NULL)"),
      ()=>db.exec("INSERT INTO credits VALUES('raw','page','revision','now')"),
      ()=>db.prepare('INSERT INTO content(hash,size,codec,body) VALUES(?,1,0,?)').run(Buffer.alloc(32),Buffer.from('x')),
      ()=>db.prepare('INSERT INTO content_pack VALUES(1,1,?)').run(Buffer.from('x')),
      ()=>db.exec("INSERT INTO config VALUES('raw','x')")
    ];
    for(const insert of inserts)assert.throws(insert,/unit_fenced/);
    assert.throws(()=>db.prepare("UPDATE records SET state='changed' WHERE id=?").run(f.unit.ordinary.root),/unit_fenced/);
    assert.throws(()=>db.exec("DELETE FROM receipts"),/unit_fenced/);
    for(const sql of ["DELETE FROM config WHERE key='unit-placement'","UPDATE config SET value='{}' WHERE key='unit-placement'","INSERT OR REPLACE INTO config VALUES('unit-placement','{}')"])
      assert.throws(()=>db.exec(sql),/unit_(fenced|placement_immutable)/);
    assert.equal(fingerprint(e),before);
  }finally{e.close();rmSync(f.root,{recursive:true,force:true});}
});

test('a WAL reader opened before fencing cannot promote its stale snapshot to a write',async()=>{
  const f=fixture();
  const worker=new Worker(`const {parentPort,workerData}=require('node:worker_threads');const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(workerData.path);db.function('unit_installing_corpus',()=>0);db.function('unit_updating_corpus',()=>0);db.function('unit_host_admitted',()=>1);db.exec('BEGIN');db.prepare('SELECT * FROM records LIMIT 1').get();parentPort.postMessage('snapshot');parentPort.once('message',()=>{try{db.prepare("INSERT INTO records VALUES('racer','source',?,'','','active','{}',NULL)").run(workerData.memoir);db.exec('COMMIT');parentPort.postMessage('WRONG');}catch(error){if(db.isTransaction)db.exec('ROLLBACK');parentPort.postMessage({code:error.errcode,message:error.message});}finally{db.close();}});`,{eval:true,workerData:{path:join(f.directory,'unit.sqlite'),memoir:f.unit.memoir}});
  try{
    assert.deepEqual(await once(worker,'message'),['snapshot']);fence(f);worker.postMessage('write');
    const [result]=await once(worker,'message');assert.notEqual(result,'WRONG');assert.equal(result.code&255,5);
    assert.equal(f.engine.store.get('racer'),undefined);assert.equal(f.engine.store.list('incident').length,0);
  }finally{await worker.terminate();f.engine.close();rmSync(f.root,{recursive:true,force:true});}
});

const model:Model<Api>={id:'fencing-script',name:'Fictional fencing script',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
for(const boundary of ['provider-result','tool'] as const)test(`already-running durable worker stops at ${boundary} without another call or unit mutation`,async()=>{
  const f=fixture(),e=f.engine;attachFixtureResources(e,join(f.root,'resources.sqlite'));e.setResource('simulation',true);e.configureInternalExecution(f.unit.memoir,'simulation');e.fund(f.unit.memoir,100000,key());
  const task=fixtureScribe(e,f.unit.memoir,{assignment:'Fictional fenced worker'}).task;
  let calls=0,before='';
  try{
    const result=await runWorker(e,task,{model,thinkingLevel:'medium',contextCeiling:100000,maxCalls:5,charge:()=>1,beforeOperation:()=>{if(boundary==='tool'){fence(f);before=fingerprint(e);}},stream:()=>{
      calls++;if(boundary==='provider-result'){fence(f);before=fingerprint(e);}
      const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'forbidden-tool',name:'read',arguments:{page:'index'}}],api:model.api,provider:model.provider,model:model.id,usage:{input:10,output:10,cacheRead:0,cacheWrite:0,totalTokens:20,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
      const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
    }});
    assert.equal(result.state,'paused');assert.equal(result.reason,'unit_fenced');assert.equal(calls,1);
    assert.equal(fingerprint(e),before);assert.equal(e.store.list('incident').length,0);
    assert.equal(e.store.list('usage',{state:'unknown'}).length,boundary==='provider-result'?1:0,'fencing does not fabricate charge settlement');
    const runner=e.store.list('runner')[0];assert.ok(existsSync(runner.data.durable.file),'preserve runtime evidence');
    assert.equal(existsSync(join(f.directory,'memoir-unavailable.json')),false);
  }finally{e.close();rmSync(f.root,{recursive:true,force:true});}
});

test('missing placement refuses reopening for current and pre-fencing foundation descriptors',()=>{
  for(const legacy of [false,true]){
    const f=fixture(),db=f.engine.store.db;
    try{
      // Simulate a lost current placement, or the exact pre-fencing foundation
      // schema. Privileged DDL is fixture construction, outside the runtime guard.
      for(const r of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE 'unit_fence_%' OR name LIKE 'unit_placement_%')").all())db.exec(`DROP TRIGGER ${r.name}`);
      db.exec("DELETE FROM config WHERE key='unit-placement'");
      if(legacy){db.exec('DROP TRIGGER unit_descriptor_update');db.prepare("UPDATE config SET value=? WHERE key='unit-descriptor'").run(JSON.stringify(f.unit));}
      assert.throws(()=>openUnitEngine(f.directory),{code:'unit_placement_missing'});
    }finally{f.engine.close();rmSync(f.root,{recursive:true,force:true});}
  }
});


test('a command body admitted before fencing cannot return contract metadata afterward',async()=>{
  const f=fixture(),credential=f.engine.createCredential(f.unit.memoir,'Fictional reader');
  const server=createMemoryService(f.engine);server.listen(0,'127.0.0.1');await once(server,'listening');
  const body=JSON.stringify({operation:'contract'});
  try{
    let incoming!:()=>void;const began=new Promise<void>(r=>incoming=r);server.once('request',()=>setImmediate(incoming));
    let client!:ReturnType<typeof request>;
    const response=new Promise<{status:number;body:string}>((resolve,reject)=>{
      client=request({host:'127.0.0.1',port:(server.address() as any).port,path:'/v1/commands',method:'POST',headers:{authorization:`Bearer ${credential.token}`,'content-type':'application/json','content-length':Buffer.byteLength(body)}},res=>{
        let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode!,body:text}));
      });client.on('error',reject);
    });
    client.write(body.slice(0,3));await began;fence(f);client.end(body.slice(3));
    const result=await response;assert.equal(result.status,503);assert.equal(JSON.parse(result.body).error,'unit_fenced');
    assert.equal(JSON.parse(result.body).result,undefined);assert.doesNotMatch(result.body,/participant|routes/);assert.equal(f.engine.store.list('incident').length,0);
  }finally{await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});f.engine.close();rmSync(f.root,{recursive:true,force:true});}
});
