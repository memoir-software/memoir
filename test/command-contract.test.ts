import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {setupUnit} from './native-helpers.ts';
import {createCommandApi} from '../src/command-api.ts';
import {validContract,compatible,releaseRank} from '../src/command-contract.ts';
import {validLegacyContract,validLegacySharedTeaching,compatibleLegacy} from '../src/legacy-command-contract.ts';
import {MemoirClient} from '../src/memoir-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');

test('native series 0.4 admits its patches and refuses 0.3 before effects or teaching credit',async()=>{
 const f=setupUnit(),{e}=f;try{
  const api=createCommandApi(e,{version:'v0.4.2'}),current=api.discover(f.owner.token),old={api:'0.3',version:'v0.3.25',teaching:current.teaching};
  assert.equal(current.api,'0.4');assert.ok(validContract(current));assert.ok(compatible(current,{...current,version:'0.4.9',teaching:'f'.repeat(64)}));assert.equal(compatible(old,current),false);assert.equal(validContract(old),false);
  assert.equal(releaseRank(current),2);assert.equal(releaseRank({...current,version:null}),-1);
  const before={writes:e.store.writes,credits:e.store.db.prepare('SELECT * FROM credits').all(),receipts:e.store.db.prepare('SELECT * FROM receipts').all()};
  await assert.rejects(api.command(f.owner.token,{contract:old as any,alias:'workshop',requestId:'old-request',acknowledge:'prior-output',received:[{page:'sys_external',revision:'a'.repeat(64),presentation:'b'.repeat(64)}],input:{command:'contribute',context:e.session(f.s.token).data.context,arguments:{memoir:'workshop',text:'Must not enter new native state.'}}}),{code:'contract_mismatch'});
  assert.deepEqual({writes:e.store.writes,credits:e.store.db.prepare('SELECT * FROM credits').all(),receipts:e.store.db.prepare('SELECT * FROM receipts').all()},before);
 }finally{e.close();}
});

test('frozen v0.3 contract and shared-teaching evidence retain a separate non-executable decoder',()=>{
 const original={source:{api:'0.3',version:'v0.3.25',teaching:'a'.repeat(64)},view:'owner',pages:[{page:'sys_manager',revision:'b'.repeat(64),presentation:'c'.repeat(64)}]},bytes=JSON.stringify(original);
 assert.ok(validLegacyContract(original.source,true));assert.ok(validLegacySharedTeaching(original));assert.ok(compatibleLegacy(original.source,{...original.source,version:'0.3.26'}));
 assert.equal(validContract(original.source),false);assert.equal(validLegacyContract({...original.source,api:'0.4'}),false);assert.equal(validLegacySharedTeaching({...original,pages:[{...original.pages[0],revision:'bad'}]}),false);assert.equal(JSON.stringify(original),bytes);
});

test('an old pending client envelope is retained and refused, never rewritten as a new-series mutation',async()=>{
 const f=setupUnit(),api=createCommandApi(f.e),path=join(f.root,'client','state.sqlite');let calls=0;
 const backend={contract:async()=>api.discover(f.owner.token),command:async(r:any)=>{calls++;return api.command(f.owner.token,r);}};
 let client=new MemoirClient([{name:'workshop',backend}],{store:new ClientStateStore(path,'series-test')});
 try{
  const startup=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];client.close();
  // Synthetic retained v0.3 envelope: it is input evidence, not replay authority.
  const store=new ClientStateStore(path,'series-test'),lease=store.claim(context)!;const saved=lease.value;
  saved.state.contract={api:'0.3',version:'v0.3.25',teaching:api.contract().teaching};
  const pending={contract:saved.state.contract,alias:'workshop',requestId:'old-pending',input:{command:'memory',context:saved.state.contexts[0][1],arguments:{memoir:'workshop',text:'Retained old uncertain contribution.'}}};
  saved.state.inflight=[['workshop',pending]];lease.save(saved);lease.release();store.close();
  const original=JSON.stringify(pending),before=f.e.store.writes;calls=0;
  client=new MemoirClient([{name:'workshop',backend}],{store:new ClientStateStore(path,'series-test')});
  const result=await client.call({command:'contribute',context,arguments:{memoir:'workshop',text:'New work must wait.'}});assert.match(text(result),/contract_mismatch|unsupported API series/);client.close();
  const retained=new ClientStateStore(path,'series-test'),read=retained.claim(context)!;assert.equal(JSON.stringify(read.value.state.inflight[0][1]),original);assert.equal(read.value.state.contract.api,'0.3');read.release();retained.close();
  assert.equal(f.e.store.writes,before);assert.equal(calls,0);
 }finally{client.close();f.e.close();}
});
