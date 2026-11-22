import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalUnit} from '../src/unit-creation.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,verifyUnitHandoverProof} from '../src/unit-handover.ts';
import {createUnitHandoverService} from '../src/unit-handover-service.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {signLifecycle} from '../src/unit-lifecycle-contract.ts';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
async function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-listener-')),source=join(root,'source'),destination=join(root,'destination');
  const selected=createServer();selected.listen(0,'127.0.0.1');await once(selected,'listening');const port=(selected.address() as any).port;await new Promise<void>(r=>selected.close(()=>r()));
  // The reservation names the public HTTPS address; the responder listens on a
  // separately selected loopback address the operator routes that address to.
  const endpoint=`http://127.0.0.1:${port}/v1/commands`,address='https://memoir.example/m/workshop/v1/commands';
  const created=createLocalUnit(source,'create',{name:'Fictional unit',account:'Fictional owner',endpoint});
  const oldKey=key(),predecessor=bindUnitPlacementAuthority(source,{memoir:created.memoir,generation:1,privateKey:oldKey}),privateKey=key();
  const r=reserveUnitHandoverDestination(destination,{memoir:created.memoir,operation:'move',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint:address},privateKey});
  const offer={format:'memoir-handover-offer-1' as const,...r},challenge={phase:'reserved' as const,nonce:randomBytes(32).toString('hex'),signed:{document:offer,signature:signLifecycle(offer,oldKey)}};
  return {root,destination,endpoint,address,r,challenge,privateKey,close:()=>rmSync(root,{recursive:true,force:true})};
}
test('temporary loopback responder proves the reserved public address without credentials',async()=>{
  const f=await fixture(),listener=createUnitHandoverService(f.destination,f.endpoint);try{
    listener.listen();await once(listener.server,'listening');
    const response=await fetch(f.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(f.challenge)});
    assert.equal(response.status,200);const proof=await response.json() as any;
    assert.deepEqual(verifyUnitHandoverProof(f.challenge,proof,f.r.successor),proof);assert.equal(proof.endpoint,f.address,'the proof binds the reserved public address, not the listener');
    assert.equal(JSON.stringify(proof).includes(f.privateKey.d!),false);
    for(const headers of [{authorization:'Bearer secret'},{cookie:'secret'},{origin:'http://127.0.0.1'},{dpop:'private-possession-proof'}] as Record<string,string>[]){
      const denied=await fetch(f.endpoint,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(f.challenge)});
      assert.equal(denied.status,400);assert.deepEqual(await denied.json(),{error:'handover_request'});
    }
    const wrong=await fetch(f.endpoint+'-other',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(f.challenge)});assert.equal(wrong.status,400);
    for(const body of ['{"private":','{"phase":"reserved","phase":"staged"}',JSON.stringify({operation:'startup'})]){
      const denied=await fetch(f.endpoint,{method:'POST',headers:{'content-type':'application/json'},body});assert.equal(denied.status,400);assert.deepEqual(await denied.json(),{error:'handover_request'});
    }
    const tooLarge=await fetch(f.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:' '.repeat(256*1024+1)});assert.equal(tooLarge.status,413);
  }finally{await new Promise<void>(r=>{listener.server.close(()=>r());listener.server.closeAllConnections();});f.close();}
});
test('responder listens only on a literal loopback address and refuses absent host authority before listen',async()=>{
  const f=await fixture();try{
    for(const endpoint of [f.endpoint.replace('127.0.0.1','0.0.0.0'),f.endpoint.replace('127.0.0.1','localhost'),f.endpoint.replace('http:','https:'),f.endpoint+'?private',f.endpoint+'#private','http://127.0.0.1:0/v1/commands'])assert.throws(()=>createUnitHandoverService(f.destination,endpoint),{code:'handover_listener_endpoint'});
    assert.throws(()=>reserveUnitHandoverDestination(join(f.root,'elsewhere'),{memoir:f.r.memoir,operation:'move-elsewhere',predecessor:f.r.predecessor,successor:{generation:2,publicKey:f.r.successor.publicKey,endpoint:'https://memoir.example/handover'},privateKey:f.privateKey}),{code:'handover_inputs'},'a successor address is a command address');
    assert.throws(()=>createUnitHandoverService(f.destination,f.address),{code:'handover_listener_endpoint'},'the public address is routed to the responder, never bound by it');
    assert.ok(createUnitHandoverService(f.destination,f.endpoint+'-other').server,'any loopback listener path may receive the routed address');
    assert.throws(()=>createUnitHandoverService(join(f.root,'missing'),f.endpoint));
  }finally{f.close();}
});
