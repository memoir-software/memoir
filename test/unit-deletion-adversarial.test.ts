import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {createUnitEngine,openUnitEngine,holdUnitForRestore} from '../src/unit.ts';
import {inspectUnitHostPlacement,unitHostDirectory} from '../src/unit-placement.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover} from '../src/unit-handover.ts';
import {registerUnitLifecycleRoute,resolveUnitLifecycleRoute,reconcileUnitLifecycleRoutes,registerUnitLifecycleRecipient,inspectUnitLifecycleRoute,signLifecycle,type UnitLifecycleIdentity,type UnitMovementNotice,type UnitMovement} from '../src/unit-lifecycle.ts';
import {deleteUnitIdentity,unitDeletionNotice} from '../src/unit-deletion.ts';
import {deliverUnitLifecycleConcerns} from '../src/unit-lifecycle-editor.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {HttpCommandBackend} from '../src/command-http.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const root=()=>mkdtempSync(join(realpathSync(tmpdir()),'memoir-deletion-adversarial-'));
const memoir='m_'+'a'.repeat(32);
const signedDelete=(predecessor:UnitLifecycleIdentity,privateKey:ReturnType<typeof key>,operation='delete-source')=>{
  const document={format:'memoir-deletion-2' as const,memoir:predecessor.memoir,operation,predecessor};
  return {deletion:{document,signature:signLifecycle(document,privateKey)}};
};
function signedMove(previous:UnitLifecycleIdentity,oldKey:ReturnType<typeof key>,newKey:ReturnType<typeof key>):UnitMovementNotice{
  const document:UnitMovement={format:'memoir-movement-1',memoir:previous.memoir,operation:'move-'+previous.generation,
    predecessor:{memoir:previous.memoir,generation:previous.generation,publicKey:previous.publicKey},
    successor:{generation:previous.generation+1,publicKey:publicSigningKey(newKey),endpoint:'https://fictional.invalid/m/next/v1/commands',placement:'2'.repeat(64)},handover:'b'.repeat(64),commitment:'c'.repeat(64)};
  const activation={format:'memoir-handover-activation-1' as const,memoir,operation:document.operation,generation:document.successor.generation,
    placement:document.successor.placement,handover:document.handover,commitment:document.commitment};
  return {movement:{document,signature:signLifecycle(document,oldKey)},activation:{document:activation,signature:signLifecycle(activation,newKey)}};
}
function routeFixture(){
  const directory=root(),path=join(directory,'routes.sqlite'),k1=key(),k2=key(),k3=key();
  const first:UnitLifecycleIdentity={memoir,generation:1,publicKey:publicSigningKey(k1),placement:'1'.repeat(64)};
  registerUnitLifecycleRoute(path,first);const move=signedMove(first,k1,k2),{endpoint:_,...successor}=move.movement.document.successor,second:UnitLifecycleIdentity={memoir,...successor};
  return {directory,path,k1,k2,k3,first,second,move,terminal:signedDelete(second,k2),close:()=>rmSync(directory,{recursive:true,force:true})};
}
function sourceFixture(){
  const directory=root(),source=join(directory,'source'),created=createUnitEngine(source,'Fictional source','create'),privateKey=key();created.engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:created.unit.memoir,generation:1,privateKey});
  const endpoint='https://source-fictional.invalid/v1/commands',route={...predecessor,placement:inspectUnitHostPlacement(source,created.unit).placement.placement};
  const input={memoir:created.unit.memoir,generation:1,operation:'delete-source',processesStopped:true as const};
  return {directory,source,created,privateKey,predecessor,route,endpoint,input,close:()=>rmSync(directory,{recursive:true,force:true})};
}

test('terminal notices require the exact current placement, reject conflicting order, and cannot resurrect identity',()=>{
  const f=routeFixture();try{
    const altered=signedDelete({...f.second,placement:'f'.repeat(64)},f.k2);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[f.move,altered]));assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.first,'batch rolls back valid move before invalid terminal');
    for(const bad of [signedDelete({...f.first,publicKey:publicSigningKey(f.k3)},f.k3),signedDelete({...f.first,placement:'e'.repeat(64)},f.k1),signedDelete({...f.first,memoir:'m_'+'b'.repeat(32)},f.k1)]){
      assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[bad]));assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.first);
    }
    reconcileUnitLifecycleRoutes(f.path,[f.move]);assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[signedDelete(f.first,f.k1)]));
    const terminal=signedDelete(f.second,f.k2);reconcileUnitLifecycleRoutes(f.path,[terminal]);const state=inspectUnitLifecycleRoute(f.path,memoir);
    assert.equal((state as any).lifecycle,'deleted');assert.throws(()=>resolveUnitLifecycleRoute(f.path,memoir),{code:'lifecycle_deleted'});
    reconcileUnitLifecycleRoutes(f.path,[f.move,terminal,terminal]);assert.deepEqual(inspectUnitLifecycleRoute(f.path,memoir),state);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[signedDelete(f.second,f.k2,'other-delete')]));
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[signedMove(f.second,f.k2,f.k3)]));
    assert.throws(()=>registerUnitLifecycleRoute(f.path,f.first));assert.deepEqual(inspectUnitLifecycleRoute(f.path,memoir),state);
  }finally{f.close();}
});

for(const afterCommit of [false,true])test(`source terminal transaction interruption ${afterCommit?'after':'before'} durable commit`,t=>{
  const f=sourceFixture();try{
    const catalog=join(unitHostDirectory(f.source),'catalog.sqlite'),original=DatabaseSync.prototype.exec;let injected=false,write=false;
    const mock=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      if(this.location()===catalog){if(sql==='BEGIN IMMEDIATE')write=true;
        if(!injected&&write&&sql==='COMMIT'){injected=true;if(afterCommit)original.call(this,sql);throw Error('fictional terminal commit interruption');}}
      return original.call(this,sql);
    });
    assert.throws(()=>deleteUnitIdentity(f.source,f.input),/fictional terminal commit interruption/);mock.mock.restore();assert.equal(injected,true);
    if(afterCommit){
      const first=unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}),bytes=JSON.stringify(first);
      assert.throws(()=>openUnitEngine(f.source));rmSync(f.source,{recursive:true});
      assert.equal(JSON.stringify(deleteUnitIdentity(f.source,f.input)),bytes,'retry returns committed signature without reopening deleted files');
      assert.throws(()=>deleteUnitIdentity(f.source,{...f.input,operation:'other-delete'}));
      assert.throws(()=>deleteUnitIdentity(f.source,{...f.input,endpoint:f.endpoint} as any),{code:'deletion_inputs'});
    }else{
      assert.throws(()=>unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}));
      const open=openUnitEngine(f.source);open.close();const first=deleteUnitIdentity(f.source,f.input);
      assert.deepEqual(unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}),first);
    }
  }finally{f.close();}
});

test('identity deletion prevents higher-generation reservation and a new host head at the same host',()=>{
  const f=sourceFixture();try{
    deleteUnitIdentity(f.source,f.input);
    assert.throws(()=>holdUnitForRestore(f.source,{memoir:f.created.unit.memoir,generation:1,operation:'restore-deleted',processesStopped:true}),'terminal authority cannot become a restore hold');
    for(const generation of [2,3,100]){
      const destination=join(f.directory,'future-'+generation),nextKey=key();
      assert.throws(()=>reserveUnitHandoverDestination(destination,{memoir:f.created.unit.memoir,operation:'resurrect-'+generation,
        predecessor:{...f.predecessor,generation:generation-1},successor:{generation,publicKey:publicSigningKey(nextKey),endpoint:f.endpoint},privateKey:nextKey}));
      assert.equal(existsSync(destination),false,'terminal identity is rejected before a new private directory appears');
    }
    assert.throws(()=>openUnitEngine(f.source));assert.equal(unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}).deletion.document.operation,'delete-source');
  }finally{f.close();}
});

test('a retained handover intent excludes deletion even when destination possession failed before fencing',async()=>{
  const f=sourceFixture(),destination=join(f.directory,'destination'),nextKey=key();
  const server=createServer((_req,res)=>{res.writeHead(503);res.end('{}');});server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  try{
    const reservation=reserveUnitHandoverDestination(destination,{memoir:f.created.unit.memoir,operation:'move-first',predecessor:f.predecessor,
      successor:{generation:2,publicKey:publicSigningKey(nextKey),endpoint},privateKey:nextKey});
    await assert.rejects(prepareUnitHandover(f.source,{memoir:f.created.unit.memoir,generation:1,operation:'move-first',successor:reservation.successor,processesStopped:true}));
    assert.throws(()=>deleteUnitIdentity(f.source,f.input));assert.throws(()=>unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}));
    const opened=openUnitEngine(f.source);opened.close();
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));f.close();}
});

test('restore hold is not a deletion and cannot be turned into one by an ordinary delete retry',()=>{
  const f=sourceFixture();try{
    holdUnitForRestore(f.source,{memoir:f.created.unit.memoir,generation:1,operation:'restore-first',processesStopped:true});
    assert.throws(()=>deleteUnitIdentity(f.source,f.input));assert.throws(()=>unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}));
    const path=join(f.directory,'routes.sqlite');registerUnitLifecycleRoute(path,f.route);assert.deepEqual(resolveUnitLifecycleRoute(path,f.created.unit.memoir),f.route);
  }finally{f.close();}
});

test('a command endpoint created before deletion refuses its valid credential after the terminal commit',async()=>{
  const f=sourceFixture(),engine=openUnitEngine(f.source),credential=engine.createCredential(f.created.unit.memoir,'Fictional existing reader');
  const server=createServer(createCommandEndpoint(engine));server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,backend=new HttpCommandBackend(endpoint,credential.token);
  try{
    assert.ok(await backend.contract());
    deleteUnitIdentity(f.source,f.input);
    await assert.rejects(()=>backend.contract(),'server admission checks the new host terminal state even through its already-created engine');
    assert.throws(()=>engine.fund(f.created.unit.memoir,1,'post-deletion-write'));
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));engine.close();f.close();}
});

for(const lost of ['deleted','hold'] as const)test(`lost host ${lost} row cannot authorize same-operation deletion or handover replay`,async()=>{
  const f=sourceFixture();try{
    deleteUnitIdentity(f.source,f.input);
    const db=new DatabaseSync(join(unitHostDirectory(f.source),'catalog.sqlite'));
    try{db.prepare('DELETE FROM operations WHERE memoir=? AND generation=? AND kind=?').run(f.created.unit.memoir,1,lost);}finally{db.close();}
    assert.throws(()=>openUnitEngine(f.source));
    assert.throws(()=>deleteUnitIdentity(f.source,f.input));
    assert.throws(()=>unitDeletionNotice(f.directory,{memoir:f.created.unit.memoir,generation:1}));
    await assert.rejects(prepareUnitHandover(f.source,{memoir:f.created.unit.memoir,generation:1,operation:f.input.operation,
      successor:{generation:2,publicKey:publicSigningKey(key()),endpoint:f.endpoint,placement:'a'.repeat(64)},processesStopped:true}));
  }finally{f.close();}
});

test('missing registered recipient outbox is damaged state, never an empty completed delivery',()=>{
  const f=sourceFixture(),recipient=createUnitEngine(join(f.directory,'recipient'),'Fictional receiver','create-recipient'),path=join(f.directory,'routes.sqlite');
  try{
    registerUnitLifecycleRoute(path,f.route);registerUnitLifecycleRecipient(path,{source:f.created.unit.memoir,recipient:recipient.unit.memoir});
    const notice=deleteUnitIdentity(f.source,f.input);reconcileUnitLifecycleRoutes(path,[notice]);
    const db=new DatabaseSync(path);try{db.prepare('DELETE FROM concerns WHERE source=? AND recipient=?').run(f.created.unit.memoir,recipient.unit.memoir);}finally{db.close();}
    assert.throws(()=>resolveUnitLifecycleRoute(path,f.created.unit.memoir),{code:'lifecycle_state'});
    assert.throws(()=>deliverUnitLifecycleConcerns(path,recipient.engine),{code:'lifecycle_state'});
    assert.throws(()=>reconcileUnitLifecycleRoutes(path,[notice]),{code:'lifecycle_state'});
    assert.throws(()=>registerUnitLifecycleRecipient(path,{source:f.created.unit.memoir,recipient:recipient.unit.memoir}),{code:'lifecycle_state'});
    assert.equal(recipient.engine.store.list('message').length,0);
  }finally{recipient.engine.close();f.close();}
});

for(const phase of ['before-editor','after-editor','after-ack'] as const)test(`recipient concern survives ${phase} commit interruption without duplicate editor intake`,t=>{
  const f=sourceFixture(),recipientDir=join(f.directory,'recipient'),recipient=createUnitEngine(recipientDir,'Fictional receiver','create-recipient'),path=join(f.directory,'routes.sqlite');
  try{
    registerUnitLifecycleRoute(path,f.route);const notice=deleteUnitIdentity(f.source,f.input);reconcileUnitLifecycleRoutes(path,[notice]);
    // Late explicit registration is a supported recovery path. Registration is
    // not source discovery, reading permission or permission to edit prose.
    registerUnitLifecycleRecipient(path,{source:f.created.unit.memoir,recipient:recipient.unit.memoir});
    const original=DatabaseSync.prototype.exec;let injected=false,write=false;
    const selected=phase==='after-ack'?path:join(recipientDir,'unit.sqlite');
    const mock=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      if(this.location()===selected){if(sql==='BEGIN IMMEDIATE')write=true;
        if(phase!=='after-editor'&&!injected&&write&&sql==='COMMIT'){injected=true;if(phase!=='before-editor')original.call(this,sql);throw Error('fictional concern commit interruption');}}
      return original.call(this,sql);
    });
    const effect=recipient.engine.store.effect.bind(recipient.engine.store);
    const effectMock=t.mock.method(recipient.engine.store,'effect',((...args:any[])=>{
      const result=(effect as any)(...args);
      if(phase==='after-editor'&&!injected&&args[0]==='unit-lifecycle'){injected=true;throw Error('fictional concern commit interruption');}
      return result;
    }) as typeof recipient.engine.store.effect);
    assert.throws(()=>deliverUnitLifecycleConcerns(path,recipient.engine),/fictional concern commit interruption/);mock.mock.restore();effectMock.mock.restore();assert.equal(injected,true);
    deliverUnitLifecycleConcerns(path,recipient.engine);reconcileUnitLifecycleRoutes(path,[notice]);registerUnitLifecycleRecipient(path,{source:f.created.unit.memoir,recipient:recipient.unit.memoir});deliverUnitLifecycleConcerns(path,recipient.engine);
    const messages=recipient.engine.store.list('message').filter(m=>m.data.kind==='lifecycle');assert.equal(messages.length,1);
    assert.equal(recipient.engine.editor.eligibility(recipient.unit.memoir).reason,'no_qualifying_activity');
    assert.equal(recipient.engine.store.list('task').length,0,'unfunded receiver records concern without launching work');
    const writes=recipient.engine.store.writes;assert.deepEqual(deliverUnitLifecycleConcerns(path,recipient.engine),[]);assert.equal(recipient.engine.store.writes,writes,'acknowledged delivery is read-only');
  }finally{recipient.engine.close();f.close();}
});
