import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUnitEngine} from '../src/unit.ts';
import {createCommandApi,type CommandRequest} from '../src/command-api.ts';
import {clientCallKey} from '../src/command-delivery.ts';
import {digest,MemoirError,row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {UpdateAvailability} from '../src/update-availability.ts';
import {memoirAvailability,recordAvailabilityIncident} from '../src/availability.ts';

function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-startup-atomic-')));
  const {engine,unit}=createUnitEngine(join(root,'unit'),'Fictional atomic startup',crypto.randomUUID());
  const member=engine.createCredential(unit.memoir,'Fictional reader');
  t.after(()=>{engine.close();rmSync(root,{recursive:true,force:true});});
  return {engine,unit,member,database:join(root,'unit','unit.sqlite'),api:createCommandApi(engine)};
}
function state(e:ReturnType<typeof fixture>['engine']){
  return e.store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({name})=>[name,e.store.db.prepare(`SELECT * FROM "${String(name).replaceAll('"','""')}"`).all()]);
}
const text=(r:any)=>r.content.map((p:any)=>p.text??'').join('\n');
const plain=(value:any)=>JSON.parse(JSON.stringify(value));
const request=(api:ReturnType<typeof createCommandApi>,id:string):CommandRequest=>({contract:api.contract(),alias:'fictional',requestId:id,input:{command:'startup'},received:[]});

test('new local startup rolls back context, session and complete preparation with its response',async t=>{
  for(const boundary of ['reservation','session','packet'] as const)await t.test(boundary,async t=>{
    const f=fixture(t),before=state(f.engine),input=request(f.api,`rollback-${boundary}`);
    let restore:()=>void;
    if(boundary==='reservation'){
      const original=f.engine.contexts.newId.bind(f.engine.contexts);
      const mock=t.mock.method(f.engine.contexts,'newId',(...args:any[])=>{original(...args as [string[]]);throw new MemoirError('fixture_failure','fixture_failure');});
      restore=()=>mock.mock.restore();
    }else if(boundary==='session'){
      const original=f.engine.setTeachingView.bind(f.engine);
      const mock=t.mock.method(f.engine,'setTeachingView',(...args:any[])=>{original(...args as [string,any,boolean]);throw new MemoirError('fixture_failure','fixture_failure');});
      restore=()=>mock.mock.restore();
    }else{
      const original=f.engine.store.put.bind(f.engine.store);
      const mock=t.mock.method(f.engine.store,'put',(value:any)=>{if(value.kind==='client-call'&&value.data.packet)throw new MemoirError('fixture_failure','fixture_failure');return original(value);});
      restore=()=>mock.mock.restore();
    }
    await assert.rejects(f.api.command(f.member.token,input),/fixture_failure/);
    assert.deepEqual(state(f.engine),before,'no selected database startup effect survives the failed transaction');
    restore();
    const completed=await f.api.command(f.member.token,input);
    assert.equal(completed.result.isError,undefined,text(completed.result));assert.ok(completed.context);
    assert.match(text(completed.result),/# system \/ purpose/);assert.match(text(completed.result),/# fictional \/ index/);
    assert.equal(f.engine.store.list('session').filter(s=>s.data.role==='external').length,1);
    assert.equal(f.engine.store.list('context-id').length,1);assert.equal(f.engine.store.list('client-call').length,1);
    assert.ok(completed.teaching.length);assert.equal(f.engine.store.list('client-pending').length,1);
    const committed=state(f.engine);
    assert.deepEqual(await createCommandApi(f.engine).command(f.member.token,input),plain(completed));
    assert.deepEqual(state(f.engine),committed,'complete replay neither executes startup nor changes credit');
  });
});

test('same startup request replays its whole original packet after current page changes',async t=>{
  const f=fixture(t),input=request(f.api,'whole-packet'),completed=await f.api.command(f.member.token,input);
  const index=f.engine.store.get(f.unit.ordinary.root)!;index.data.body='Later fictional body.';index.data.revision=contentRevision(index.data);f.engine.store.put(index);
  const committed=state(f.engine),replayed=await createCommandApi(f.engine).command(f.member.token,input);
  assert.deepEqual(replayed,plain(completed));assert.doesNotMatch(text(replayed.result),/Later fictional body/);
  assert.deepEqual(state(f.engine),committed);
  await assert.rejects(f.api.command(f.member.token,{...input,input:{command:'startup',arguments:{indexes:false}}}),/request_conflict/);
  f.engine.revokeCredential(f.member.credential);await assert.rejects(f.api.command(f.member.token,input));
});

test('existing context startup commits its prior output acknowledgment with the new packet',async t=>{
  const f=fixture(t),first=await f.api.command(f.member.token,request(f.api,'original-start'));
  const memory=await f.api.command(f.member.token,{contract:f.api.contract(),alias:'fictional',requestId:'prior-memory',acknowledge:first.requestId,input:{command:'contribute',context:first.context,arguments:{memoir:'fictional',text:'Retained once.',sources:'own account'}}});
  assert.equal(memory.result.isError,undefined,text(memory.result));
  const input={...request(f.api,'continued-start'),acknowledge:memory.requestId,input:{command:'startup',context:first.context}},before=state(f.engine);
  const original=f.engine.setTeachingView.bind(f.engine),mock=t.mock.method(f.engine,'setTeachingView',(...args:any[])=>{original(...args as [string,any,boolean]);throw new MemoirError('fixture_failure','fixture_failure');});
  await assert.rejects(f.api.command(f.member.token,input),/fixture_failure/);assert.deepEqual(state(f.engine),before);
  mock.mock.restore();
  const continued=await f.api.command(f.member.token,input);assert.equal(continued.context,first.context);
  assert.equal(f.engine.store.get(clientCallKey(f.member.token,'fictional',memory.requestId))!.data.acknowledged,true);
  assert.equal(f.engine.store.list('session').filter(s=>s.data.role==='external').length,1);
  assert.equal(f.engine.store.list('unsent_items')[0].data.items.length,1);
});

test('an old packetless request keeps its no-replay boundary; a failed mutation leaves nothing and its request then runs once',async t=>{
  // A reservation without a result can only come from an earlier release,
  // which committed it before running the command. Its effect stays unknown.
  const f=fixture(t),old=request(f.api,'old-packetless'),key=clientCallKey(f.member.token,old.alias,old.requestId!);
  f.engine.store.put(row('client-call',key,f.unit.memoir,{signature:digest(JSON.stringify(old)),command:'startup',context:null,contentMemoirs:[f.unit.memoir]},f.member.credential));
  const before=state(f.engine);await assert.rejects(f.api.command(f.member.token,old),{code:'command_incomplete'});assert.deepEqual(state(f.engine),before);
  const first=await f.api.command(f.member.token,request(f.api,'new-independent-start'));
  const mutation:CommandRequest={contract:f.api.contract(),alias:'fictional',requestId:'interrupted-memory',acknowledge:first.requestId,input:{command:'contribute',context:first.context,arguments:{memoir:'fictional',text:'Committed once with its result.',sources:'own account'}}};
  for(const boundary of ['effect','packet'] as const){
    const prepared=state(f.engine);
    const mock=boundary==='effect'
      ?t.mock.method(f.engine.unsent,'activity',()=>{throw new MemoirError('fixture_failure','fixture_failure');})
      :t.mock.method(f.engine.store,'put',function(this:any,value:any){if(value.kind==='client-call'&&value.data.packet?.requestId===mutation.requestId)throw new MemoirError('fixture_failure','fixture_failure');return Object.getPrototypeOf(this).put.call(this,value);});
    await assert.rejects(f.api.command(f.member.token,mutation),/fixture_failure/);mock.mock.restore();
    assert.deepEqual(state(f.engine),prepared,`a failure at the ${boundary} leaves neither the item nor a reservation`);
    // The context is not left waiting for that request: other work proceeds.
    const read=await f.api.command(f.member.token,{contract:f.api.contract(),alias:'fictional',requestId:`read-after-${boundary}`,acknowledge:first.requestId,input:{command:'unsent',context:first.context,arguments:{memoir:'fictional'}}});
    assert.equal(read.result.isError,undefined,text(read.result));assert.doesNotMatch(text(read.result),/Committed once/);
  }
  const completed=await createCommandApi(f.engine).command(f.member.token,mutation);
  assert.equal(completed.result.isError,undefined,text(completed.result));assert.equal(completed.requestId,mutation.requestId);
  assert.equal(f.engine.store.list('unsent_items')[0].data.items.length,1);
  assert.equal(f.engine.store.list('client-call').filter(call=>call.data.command==='contribute'&&!call.data.packet).length,0);
  const committed=state(f.engine);
  assert.deepEqual(await createCommandApi(f.engine).command(f.member.token,mutation),plain(completed),'the same request replays its packet');
  assert.deepEqual(state(f.engine),committed,'and never adds the item again');
});

test('a protected command refused by a safety stop reserves nothing and runs once after the repair',async t=>{
  const f=fixture(t),first=await f.api.command(f.member.token,request(f.api,'start-before-stop'));
  // `received` is what the shipped client sends with every request: the stop then answers before any command runs.
  const mutation:CommandRequest={contract:f.api.contract(),alias:'fictional',requestId:'memory-during-stop',acknowledge:first.requestId,received:[],input:{command:'contribute',context:first.context,arguments:{memoir:'fictional',text:'Sent during a stop.',sources:'own account'}}};
  const read=(id:string):CommandRequest=>({contract:f.api.contract(),alias:'fictional',requestId:id,acknowledge:first.requestId,received:[],input:{command:'unsent',context:first.context,arguments:{memoir:'fictional'}}});
  const incident=recordAvailabilityIncident(f.engine.store,{memoir:f.unit.memoir,state:'unavailable',code:'fictional_fault',origin:'fixture',at:f.engine.now()});
  const stopped=state(f.engine);
  await assert.rejects(f.api.command(f.member.token,mutation),{code:'memoir_unavailable'});
  await assert.rejects(f.api.command(f.member.token,mutation),{code:'memoir_unavailable'},'the stop keeps answering, never an incomplete earlier request');
  assert.deepEqual(state(f.engine),stopped,'the refused command changed nothing and cleared nothing');
  await assert.rejects(f.api.command(f.member.token,read('read-during-stop')),{code:'memoir_unavailable'});
  assert.deepEqual(f.engine.store.list('incident',{state:'active'}).map(r=>r.id),[incident]);
  const record=f.engine.store.get(incident)!;record.state='resolved';f.engine.store.put(record);
  const after=await f.api.command(f.member.token,read('read-after-repair'));
  assert.equal(after.result.isError,undefined,text(after.result));assert.doesNotMatch(text(after.result),/Sent during a stop/);
  const completed=await f.api.command(f.member.token,mutation);
  assert.equal(completed.result.isError,undefined,text(completed.result));
  assert.equal(f.engine.store.list('unsent_items')[0].data.items.length,1);
  assert.deepEqual(await f.api.command(f.member.token,mutation),plain(completed));
  assert.equal(f.engine.store.list('unsent_items')[0].data.items.length,1);
});

test('a stop raised inside a protected command is delivered with its result and survives that command\'s rollback',async t=>{
  for(const boundary of ['delivered','rolled back'] as const)await t.test(boundary,async t=>{
    const f=fixture(t),first=await f.api.command(f.member.token,request(f.api,'start-before-fault'));
    const mutation:CommandRequest={contract:f.api.contract(),alias:'fictional',requestId:'memory-meets-fault',acknowledge:first.requestId,received:[],input:{command:'contribute',context:first.context,arguments:{memoir:'fictional',text:'Never saved.',sources:'own account'}}};
    t.mock.method(f.engine.unsent,'contribute',()=>{throw Error('PRIVATE fictional defect');});
    t.mock.method(console,'error',()=>{});
    if(boundary==='rolled back')t.mock.method(f.engine.store,'put',function(this:any,value:any){if(value.kind==='client-call'&&value.data.packet?.requestId===mutation.requestId)throw new MemoirError('fixture_failure','fixture_failure');return Object.getPrototypeOf(this).put.call(this,value);});
    if(boundary==='delivered'){
      const packet=await f.api.command(f.member.token,mutation);
      assert.equal(JSON.parse(text(packet.result)).error,'memoir_unavailable');assert.doesNotMatch(text(packet.result),/PRIVATE/);
      assert.deepEqual(f.engine.store.get(clientCallKey(f.member.token,'fictional',mutation.requestId!))!.data.packet,plain(packet),'the context holds a complete result, not an open request');
    }else{
      await assert.rejects(f.api.command(f.member.token,mutation),/fixture_failure/);
      assert.equal(f.engine.store.get(clientCallKey(f.member.token,'fictional',mutation.requestId!)),undefined);
    }
    const incidents=f.engine.store.list('incident',{state:'active'});
    assert.deepEqual(incidents.map(r=>[r.data.code,r.data.availability,r.data.origin]),[['unexpected_error','unavailable','reader']]);
    assert.equal(memoirAvailability(f.engine.store,f.unit.memoir)?.state,'unavailable','the rollback removed the command, not the reason service stopped');
    assert.equal(f.engine.store.list('unsent_items').flatMap(r=>r.data.items).length,0);
    t.mock.restoreAll();
    await assert.rejects(f.api.command(f.member.token,{...mutation,requestId:'memory-after-fault',acknowledge:boundary==='delivered'?mutation.requestId:first.requestId}),{code:'memoir_unavailable'},'no later save carries on until an administrator repairs the stop');
  });
});

test('startup validation help, deferred indexes and current safety stops remain explicit',async t=>{
  const f=fixture(t),invalid=await f.api.command(f.member.token,{...request(f.api,'invalid-start'),input:{command:'startup',arguments:{unexpected:true}}});
  const detail=JSON.parse(text(invalid.result));assert.equal(detail.error,'invalid_arguments');assert.ok(detail.arguments.indexes);assert.ok(detail.teaching);assert.equal(invalid.context,undefined);
  const deferred=await f.api.command(f.member.token,{...request(f.api,'deferred-start'),input:{command:'startup',arguments:{indexes:false}}});
  assert.doesNotMatch(text(deferred.result),/# fictional \/ index/);assert.match(text(deferred.result),/# system \/ purpose/);
  const denied=await f.api.command(f.member.token,{contract:f.api.contract(),alias:'fictional',requestId:'unprepared-memory',acknowledge:deferred.requestId,input:{command:'contribute',context:deferred.context,arguments:{memoir:'fictional',text:'Must wait.',sources:'own account'}}});
  assert.equal(JSON.parse(text(denied.result)).error,'memoir_preparation');
});


test('optional update notices remain in exact packets while their sidecar stays outside rollback',async t=>{
  const f=fixture(t),owner=f.engine.createCredential(f.unit.memoir,'Fictional owner','owner');
  let calls=0;
  const updates=new UpdateAvailability(f.database,{repository:'fictional/memoir',patchThreshold:7,checkHours:24},{version:'v0.4.1',commit:'0'.repeat(40)},async()=>{calls++;return ['v0.4.9'];});
  let currentUpdates=updates;t.after(()=>currentUpdates.close());await updates.check();assert.equal(calls,1);
  const api=createCommandApi(f.engine,{updates}),input=request(api,'notice-packet'),packet=await api.command(owner.token,input);
  assert.match(text(packet.result),/Memoir update available/);
  assert.deepEqual(await createCommandApi(f.engine,{updates}).command(owner.token,input),plain(packet));
  // Another eligible version produces a fresh optional notice. Its suppression
  // is host metadata in a separate DB, as before; selected-unit effects roll back.
  const now=Date.now()+25*3600000;
  await updates.close();
  const next=new UpdateAvailability(f.database,{repository:'fictional/memoir',patchThreshold:7,checkHours:24},{version:'v0.4.1',commit:'0'.repeat(40)},async()=>['v0.4.17'],()=>now);
  currentUpdates=next;await next.check();
  const failing=createCommandApi(f.engine,{updates:next}),retry=request(failing,'notice-rollback'),before=state(f.engine);
  let sawNotice=false;
  const original=f.engine.store.put.bind(f.engine.store),mock=t.mock.method(f.engine.store,'put',(value:any)=>{
    if(value.kind==='client-call'&&value.data.packet?.requestId===retry.requestId){sawNotice=/Memoir update available/.test(text(value.data.packet.result));throw new MemoirError('fixture_failure','fixture_failure');}
    return original(value);
  });
  await assert.rejects(failing.command(owner.token,retry),/fixture_failure/);assert.equal(sawNotice,true);assert.deepEqual(state(f.engine),before);
  mock.mock.restore();
  const completed=await failing.command(owner.token,retry);assert.ok(completed.context);
  assert.doesNotMatch(text(completed.result),/Memoir update available/,'preexisting separate-sidecar suppression may survive selected Store rollback');
  assert.deepEqual(await createCommandApi(f.engine,{updates:next}).command(owner.token,retry),plain(completed));
});
