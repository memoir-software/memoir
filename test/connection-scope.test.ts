import {loadSystem} from '../src/system.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setupUnit,prepare} from './native-helpers.ts';
import {openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {commandsClient,hostedClient} from './direct-client.ts';
import {digest} from '../src/store.ts';
const denied=(run:()=>unknown)=>assert.throws(run,(e:any)=>['unavailable','unavailable_preparation'].includes(e.code));
test('native credential restriction survives descriptor-bound reopen without granting editor or foreign access',()=>{
 const f=setupUnit(),peer=setupUnit();let e=f.e;
 try{
  const scoped=e.createCredential(f.m.memoir,'Collector','ordinary',[f.m.memoir]);
  const s=e.contexts.open(scoped.token,'scoped-reader');prepare(e,s.token,s.entry);prepare(e,s.token,f.m.index);
  assert.deepEqual(e.connectionAccess(scoped.token).memoirs,[f.m.memoir]);assert.equal(e.connectionAccess(f.owner.token).memoirs,null);
  assert.equal(e.read(s.token,f.m.index).status,'delivered');denied(()=>e.read(s.token,peer.m.index));denied(()=>e.read(s.token,e.memoir(f.m.editor).data.index));
  assert.throws(()=>e.editor.overview(s.token),{code:'owner_required'});
  assert.throws(()=>e.createCredential(f.m.memoir,'Invalid','ordinary',[]),{code:'connection_scope'});
  assert.throws(()=>e.createCredential(f.m.memoir,'Invalid','ordinary',[peer.m.memoir]),{code:'connection_scope'});
  const context=e.store.get(s.session)!.data.context;e.close();e=openUnitEngine(f.directory);
  const resumed=e.contexts.open(scoped.token,context);assert.equal(resumed.session,s.session);
  assert.equal(e.read(resumed.token,f.m.index).status,'delivered');denied(()=>e.read(resumed.token,peer.m.index));
 }finally{e.close();peer.e.close();}
});
test('native restricted source, history, export and private editor records retain their owning audience',()=>{
 const f=setupUnit(),{e,m}=f;
 try{
  const credential=e.createCredential(m.memoir,'Collector','ordinary',[m.memoir]),s=e.contexts.open(credential.token,'collector');prepare(e,s.token,s.entry);prepare(e,s.token,m.index);
  const source=e.admitSource(m.memoir,f.owner.credential,'Current statement','Ordinary exact evidence.'),privateSource=e.admitSource(m.editor,f.owner.credential,'Private reasoning','PRIVATE EDITOR CANARY');
  assert.equal(e.sourceRead(s.token,source).content,'Ordinary exact evidence.');denied(()=>e.sourceRead(s.token,privateSource));
  assert.ok(e.pageHistory(s.token,m.index));assert.ok(e.currentPagesForAccount(credential.token,m.memoir));assert.ok(e.exportForAccount(credential.token,m.memoir));
  denied(()=>e.currentPagesForAccount(credential.token,m.editor));denied(()=>e.exportForAccount(credential.token,m.editor));
  assert.doesNotMatch(JSON.stringify(e.exportForAccount(credential.token,m.memoir)),/PRIVATE EDITOR CANARY/);
 }finally{e.close();}
});
test('a client learns a restricted scope before startup; the Memoir MCP client cannot broaden it and revocation ends access',async()=>{
 const f=setupUnit(undefined,{systemPages:loadSystem()}),{e,m}=f,credential=e.createCredential(m.memoir,'Collector','ordinary',[m.memoir]),server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
 const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,ui=commandsClient(endpoint,credential.token);
 try{
  const before=e.store.list('session').length;
  const contract=(await (await ui.post({operation:'contract'})).json() as any).result;
  assert.equal(contract.identity,m.memoir);assert.equal(contract.view,'external');assert.deepEqual(contract.routes,[]);
  const catalog=(await ui.command('memoirs',{ids:true})).json;
  assert.deepEqual(catalog.items.filter((i:any)=>i.kind!=='system').map((i:any)=>i.id),[m.memoir],'the editor memory stays outside the scope');
  assert.equal(e.store.list('session').length,before);
  for(const name of ['memoir','personal','renamed']){
   const host=await hostedClient(endpoint,credential.token,name);
   try{
    await host.startup();
    for(const memoir of ['unavailable-peer','memoir-editor-memory'])assert.equal((await host.call('read',{memoir,page:'index'})).isError,true,memoir);
    assert.equal((await host.call('read',{memoir:name,page:'index'})).isError,undefined);
   }finally{await host.close();}
  }
  const record=e.store.get(digest(credential.token))!;record.state='revoked';e.store.put(record);
  assert.equal((await ui.post({operation:'contract'})).status,401);
 }finally{await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});e.close();}
});
