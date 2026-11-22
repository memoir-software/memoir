import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,realpathSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {inspectUnitHostReservation,retainUnitHostOperation,unitHostDirectory,requireUnitHostPlacement} from '../src/unit-placement.ts';
import {deleteUnitIdentity,unitDeletionNotice} from '../src/unit-deletion.ts';
import {registerUnitLifecycleRoute,registerUnitLifecycleRecipient,reconcileUnitLifecycleRoutes,resolveUnitLifecycleRoute,inspectUnitLifecycleRoute,pendingUnitLifecycleConcerns,validateDeletionNotice,changeUnitAddress,lifecycleEndpoint} from '../src/unit-lifecycle.ts';
import {deliverUnitLifecycleConcerns} from '../src/unit-lifecycle-editor.ts';
import {HttpCommandBackend} from '../src/command-http.ts';
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-deletion-')),directory=join(root,'source'),routes=join(root,'routes.sqlite');
  const {engine,unit}=createUnitEngine(directory,'Source','create'),credential=engine.createCredential(unit.memoir,'Reader');
  const privateKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'}),pin=bindUnitPlacementAuthority(directory,{memoir:unit.memoir,generation:1,privateKey});
  const route={...pin,placement:inspectUnitHostReservation(directory,unit).placement.placement},endpoint='http://127.0.0.1:9/v1/commands';
  registerUnitLifecycleRoute(routes,route);reconcileUnitLifecycleRoutes(routes,[changeUnitAddress(directory,{memoir:unit.memoir,generation:1,sequence:1,endpoint})]);
  const input={memoir:unit.memoir,generation:1,operation:'delete',processesStopped:true as const};
  let closed=false;const closeEngine=()=>{if(!closed){engine.close();closed=true;}};
  return {root,directory,routes,engine,unit,credential,route,input,privateKey,closeEngine,close(){closeEngine();rmSync(root,{recursive:true,force:true});}};
}
test('logical terminal commit fences all handles and exports identical content-free evidence without unit files',async()=>{
  const f=fixture(),server=createServer(createCommandEndpoint(f.engine));server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;try{
    const notice=deleteUnitIdentity(f.directory,f.input);assert.equal(validateDeletionNotice(notice).generation,2);
    // The existing credential metadata helper remains readable for inspection;
    // admission and all writes from the already open handle must stop.
    assert.throws(()=>f.engine.store.requireActiveUnit(),{code:'unit_fenced'});
    assert.throws(()=>f.engine.store.transaction(()=>undefined),{code:'unit_fenced'});
    assert.throws(()=>f.engine.store.db.prepare("UPDATE records SET state='active' WHERE kind='account'").run(),/unit_fenced/);
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${f.credential.token}`},body:JSON.stringify({operation:'contract'})});
    assert.equal(response.status,503);assert.equal((await response.json() as any).error,'unit_fenced');
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    assert.throws(()=>requireUnitHostPlacement(f.directory,f.unit,'delete'),{code:'unit_fenced'});
    assert.throws(()=>retainUnitHostOperation(f.directory,f.unit,'handover-request',{operation:'delete'}),{code:'unit_deleted'});
    assert.deepEqual(deleteUnitIdentity(f.directory,f.input),notice);
    assert.throws(()=>deleteUnitIdentity(f.directory,{...f.input,operation:'other'}),{code:'operation_key_reused'});
    assert.throws(()=>deleteUnitIdentity(f.directory,{...f.input,endpoint:'http://127.0.0.1:9/v1/commands'} as any),{code:'deletion_inputs'},'a deletion names no address');
    assert.equal(Object.hasOwn(notice.deletion.document.predecessor,'endpoint'),false);
    const wire=JSON.stringify(notice);for(const value of [f.unit.editor.scope,f.unit.ordinary.root,f.directory,f.credential.token,f.privateKey.d!,'privateKey'])assert.equal(wire.includes(value),false);
    f.closeEngine();rmSync(f.directory,{recursive:true});
    assert.deepEqual(unitDeletionNotice(f.root,{memoir:f.unit.memoir,generation:1}),notice);
    assert.deepEqual(deleteUnitIdentity(f.directory,f.input),notice);
    assert.throws(()=>deleteUnitIdentity(join(f.root,'other'),f.input),{code:'operation_key_reused'});
    reconcileUnitLifecycleRoutes(f.routes,[notice]);assert.throws(()=>resolveUnitLifecycleRoute(f.routes,f.unit.memoir),{code:'lifecycle_deleted'});
    const state=inspectUnitLifecycleRoute(f.routes,f.unit.memoir)!;let calls=0;const fetchBefore=globalThis.fetch;globalThis.fetch=async()=>{calls++;throw Error('network should not run');};
    // The terminal route keeps its last accepted address only as a label for local refusal.
    assert.equal(lifecycleEndpoint(state),'http://127.0.0.1:9/v1/commands');
    try{await assert.rejects(new HttpCommandBackend(lifecycleEndpoint(state)!,'secret',state).contract(),{code:'lifecycle_deleted'});assert.equal(calls,0);}finally{globalThis.fetch=fetchBefore;}
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));f.close();}
});
test('recipient outbox survives offline intake and a lost acknowledgment without a duplicate editor concern',()=>{
  const f=fixture(),receiver=createUnitEngine(join(f.root,'receiver'),'Receiver','receiver');try{
    const before=receiver.engine.store.list('page').map(p=>[p.id,p.data]);
    registerUnitLifecycleRecipient(f.routes,{source:f.unit.memoir,recipient:receiver.unit.memoir});
    const notice=deleteUnitIdentity(f.directory,f.input);reconcileUnitLifecycleRoutes(f.routes,[notice,notice]);
    const pending=pendingUnitLifecycleConcerns(f.routes,receiver.unit.memoir);assert.equal(pending.length,1);
    assert.equal(receiver.engine.store.list('message').length,0,'source and route reconcile do not need an open receiver');
    const result=deliverUnitLifecycleConcerns(f.routes,receiver.engine);assert.equal(result.length,1);
    assert.equal(receiver.engine.editor.eligibility(receiver.unit.memoir).reason,'no_qualifying_activity');
    assert.deepEqual(deliverUnitLifecycleConcerns(f.routes,receiver.engine),[]);
    const db=new DatabaseSync(f.routes);try{db.prepare('UPDATE concerns SET message=NULL').run();}finally{db.close();}
    assert.deepEqual(deliverUnitLifecycleConcerns(f.routes,receiver.engine),result);assert.equal(receiver.engine.store.list('message').length,1);
    assert.deepEqual(receiver.engine.store.list('page').map(p=>[p.id,p.data]),before);
    const late=createUnitEngine(join(f.root,'late'),'Late','late');try{
      registerUnitLifecycleRecipient(f.routes,{source:f.unit.memoir,recipient:late.unit.memoir});assert.equal(deliverUnitLifecycleConcerns(f.routes,late.engine).length,1);
    }finally{late.engine.close();}
  }finally{receiver.engine.close();f.close();}
});
test('single-row loss cannot turn terminal fence into historical move permission or drop a registered concern',()=>{
  const f=fixture();try{
    const receiver='m_'+'a'.repeat(32);registerUnitLifecycleRecipient(f.routes,{source:f.unit.memoir,recipient:receiver});
    const notice=deleteUnitIdentity(f.directory,f.input);reconcileUnitLifecycleRoutes(f.routes,[notice]);
    const routes=new DatabaseSync(f.routes);try{routes.prepare('DELETE FROM concerns').run();}finally{routes.close();}
    assert.throws(()=>pendingUnitLifecycleConcerns(f.routes,receiver),{code:'lifecycle_state'});
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.routes,[notice]),{code:'lifecycle_state'});
    const host=new DatabaseSync(join(unitHostDirectory(f.directory),'catalog.sqlite'));try{host.prepare("DELETE FROM operations WHERE kind='deleted'").run();}finally{host.close();}
    assert.throws(()=>requireUnitHostPlacement(f.directory,f.unit,'delete'),{code:'unit_fenced'});
    assert.throws(()=>deleteUnitIdentity(f.directory,f.input),{code:'unit_host_invalid'});
  }finally{f.close();}
});

test('terminal lookup accepts the same non-writable owned host container as unit admission',()=>{
  const f=fixture();try{
    chmodSync(f.root,0o755);const notice=deleteUnitIdentity(f.directory,f.input);
    f.closeEngine();rmSync(f.directory,{recursive:true});assert.deepEqual(unitDeletionNotice(f.root,{memoir:f.unit.memoir,generation:1}),notice);
  }finally{f.close();}
});

test('retained recipient evidence prevents repinning when the entire source route chain is lost',()=>{
  const f=fixture();try{
    const receiver='m_'+'b'.repeat(32);registerUnitLifecycleRecipient(f.routes,{source:f.unit.memoir,recipient:receiver});
    const notice=deleteUnitIdentity(f.directory,f.input);reconcileUnitLifecycleRoutes(f.routes,[notice]);
    const db=new DatabaseSync(f.routes);try{for(const table of ['pins','routes','transitions','addresses'])db.prepare(`DELETE FROM ${table}`).run();}finally{db.close();}
    assert.throws(()=>registerUnitLifecycleRoute(f.routes,f.route),{code:'lifecycle_state'});
    assert.throws(()=>inspectUnitLifecycleRoute(f.routes,f.unit.memoir),{code:'lifecycle_state'});
    assert.throws(()=>pendingUnitLifecycleConcerns(f.routes,receiver),{code:'lifecycle_state'});
  }finally{f.close();}
});
