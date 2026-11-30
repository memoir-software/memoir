import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Engine} from '../src/engine/core.ts';
import type {RecordRow} from '../src/store.ts';
import {loadSystem} from '../src/system.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {waitLimits} from '../src/batch-wait.ts';
import {emergencyHalted,unavailableMessage} from '../src/availability.ts';

// The reading service and the processor are separate processes on one
// SQLite file (#809). A second connection stands in for the processor.
const key=()=>crypto.randomUUID(),decode=(r:any)=>JSON.parse(r.content[0].text);
const busy='Memoir was briefly busy with other work and stopped this call; it changed nothing. Repeat the same call. If it fails again, wait a minute and repeat it.';
function fixture(){
  const native=nativeSetup(undefined,{systemPages:loadSystem(),title:'Private workshop'}),e=native.e,database=native.path,a=e.createAccount(native.m.memoir,'Fictional private');
  const bridge=new ConnectionBridge(e,{name:'personal',credential:a.token});
  const call=(name:string,args:any={})=>bridge.callAsync(name,args,'main',key());
  // The processor's lock is held for the whole call; waiting 5 s first adds nothing.
  e.store.db.exec('PRAGMA busy_timeout=0');
  const processor=new DatabaseSync(database);
  const holding=async<T>(fn:()=>Promise<T>)=>{processor.exec('BEGIN IMMEDIATE');try{return await fn();}finally{processor.exec('ROLLBACK');}};
  return {e,a,bridge,call,holding,processor,close:()=>{processor.close();e.close();}};
}
const unchanged=(e:Engine)=>JSON.stringify(['records','events','receipts','credits'].map(t=>e.store.db.prepare(`SELECT * FROM ${t}`).all()));

test('a write lock held by another process is a transient memoir_busy that changed nothing; the same call then succeeds',async()=>{
  const f=fixture();try{
    await f.call('startup',{});
    for(const [name,args] of [['contribute',{memoir:'personal',text:'Remember the fictional fact.',pages:['index'],sources:'own account'}],['source',{memoir:'personal',title:'Fictional note',excerpt:'A fictional excerpt.'}],
      ['contribute',{memoir:'personal',text:'A fictional question.',sources:[1]}],['send',{memoir:'personal'}]] as [string,any][]){
      const before=unchanged(f.e);
      const refused=await f.holding(()=>f.call(name,args));
      assert.equal(refused.isError,true,name);
      assert.deepEqual(decode(refused),{error:'memoir_busy',message:busy,transient:true},name);
      assert.equal(unchanged(f.e),before,name);
      assert.equal((await f.call(name,args)).isError,undefined,name);
    }
    // A call that writes nothing no longer needs the lock (#868).
    for(const [name,args] of [['sent',{memoir:'personal'}],['status',{memoir:'personal'}]] as [string,any][]){
      const before=unchanged(f.e);
      assert.equal((await f.holding(()=>f.call(name,args))).isError,undefined,name);
      assert.equal(unchanged(f.e),before,name);
    }
    const batch=decode(await f.call('sent',{memoir:'personal'})).batches[0].batch;
    const bound=waitLimits.boundMs;waitLimits.boundMs=100;
    try{assert.equal(decode(await f.holding(()=>f.call('wait',{memoir:'personal',batch}))).progress,'queued');}finally{waitLimits.boundMs=bound;}
  }finally{f.close();}
});

test('a single-memoir connection answers the same memoir_busy',async()=>{
  const f=fixture();try{
    const single=new MemoryBridge(f.e,f.a.token);
    assert.equal(single.call('startup',{},'single',key()).isError,undefined);
    const {memoir}=decode(single.call('status',{memoir:'memoir'},'single',key()));
    const refused=await f.holding(()=>single.callAsync('contribute',{memoir,text:'Remember the fictional fact.',sources:'own account'},'single',key()));
    assert.deepEqual(decode(refused),{error:'memoir_busy',message:busy,transient:true});
  }finally{f.close();}
});

for(const conflict of ['held writer','changed snapshot'] as const)test(`history reading rolls back a ${conflict} conflict without stopping the memoir`,async t=>{
  const f=fixture();try{
    await f.call('startup',{});
    const history=decode(await f.call('page_history',{memoir:'personal',page:'index'}));
    const args={memoir:'personal',page:'index',snapshot:history.revisions[0].revision};
    const before=unchanged(f.e),put=f.e.store.put.bind(f.e.store);let conflicted=false;
    if(conflict==='changed snapshot')t.mock.method(f.e.store,'put',(r:RecordRow)=>{
      if(r.kind==='history-read'&&!conflicted){
        conflicted=true;
        f.processor.function('unit_host_admitted',()=>1);
        f.processor.exec("BEGIN IMMEDIATE; INSERT INTO config(key,value) VALUES('fictional-concurrent-write','1'); COMMIT");
      }
      return put(r);
    });
    const refused=conflict==='held writer'?await f.holding(()=>f.call('history_read',args)):await f.call('history_read',args);
    assert.equal(refused.isError,true);
    assert.deepEqual(decode(refused),{error:'memoir_busy',message:busy,transient:true});
    assert.equal(unchanged(f.e),before,'The refused delivery retains no reading credit, event or receipt.');
    assert.equal(f.e.store.list('incident',{state:'active'}).length,0);
    assert.equal(emergencyHalted(f.e.store),false);
    assert.equal(f.e.store.db.isTransaction,false);
    assert.equal(f.e.store.inTransaction,false);
    if(conflict==='changed snapshot')assert.equal(conflicted,true);
    const retried=await f.call('history_read',args);
    assert.equal(retried.isError,undefined);
    const delivered=JSON.parse(retried.content[0].text.split('\n')[0]);
    assert.equal(delivered.status,'delivered');assert.equal(delivered.historical,true);assert.equal(delivered.currentReadingCredit,false);
    assert.equal(f.e.store.list('history-read').length,1);
  }finally{f.close();}
});

test('an unrecognized error stops its native memoir and is logged once without private arguments',async t=>{
  const f=fixture();try{
    await f.call('startup',{});
    const logged:string[]=[];t.mock.method(console,'error',(line:string)=>{logged.push(line);});
    t.mock.method(f.e.unsent,'contribute',()=>{throw new TypeError('Fictional defect');});
    const result=await f.call('contribute',{memoir:'personal',text:'Private fictional text.',pages:['index'],sources:'own account'});
    assert.deepEqual(decode(result),{error:'memoir_unavailable',message:unavailableMessage});
    assert.equal(logged.length,1);
    const line=JSON.parse(logged[0]);
    assert.equal(line.reader,'unexpected_error');assert.equal(line.command,'contribute');assert.equal(line.name,'TypeError');assert.equal(line.message,'Fictional defect');
    assert.doesNotMatch(logged[0],/Private fictional text/);
    const incidents=f.e.store.list('incident',{state:'active'});assert.equal(incidents.length,1);assert.equal(incidents[0].data.scope,'memoir');
  }finally{f.close();}
});
