import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine,holdUnitForRestore} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {HttpCommandBackend} from '../src/command-http.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover} from '../src/unit-handover.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {unitMovementNotice,registerUnitLifecycleRoute,reconcileUnitLifecycleRoutes,resolveUnitLifecycleRoute,validateMovementNotice,type UnitLifecycleIdentity} from '../src/unit-lifecycle.ts';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
async function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-lifecycle-')),source=join(root,'source'),destination=join(root,'destination'),db=join(root,'routes.sqlite');
  const {engine,unit}=createUnitEngine(source,'Fictional navigation','create');const credential=engine.createCredential(unit.memoir,'Reader');engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:unit.memoir,generation:1,privateKey:key()}),privateKey=key();
  const traffic:{authorization?:string;body:any}[]=[];let active:ReturnType<typeof openUnitEngine>|undefined,handler:ReturnType<typeof createCommandEndpoint>|undefined;
  const server=createServer(async(req,res)=>{if(handler){if(req.headers.authorization)traffic.push({authorization:req.headers.authorization,body:null});return handler(req,res);}
    try{const chunks=[];for await(const c of req)chunks.push(c);const body=JSON.parse(Buffer.concat(chunks).toString());traffic.push({authorization:req.headers.authorization,body});res.end(JSON.stringify(answerUnitHandoverChallenge(destination,body)));}catch{res.writeHead(400);res.end('{}');}});
  server.listen(0,'127.0.0.1');await once(server,'listening');const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const oldRoute:UnitLifecycleIdentity={...predecessor,placement:inspectUnitHostReservation(source,unit).placement.placement};registerUnitLifecycleRoute(db,oldRoute);
  const reservation=reserveUnitHandoverDestination(destination,{memoir:unit.memoir,operation:'move',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint},privateKey});
  const pkg=await prepareUnitHandover(source,{memoir:unit.memoir,generation:1,operation:'move',successor:reservation.successor,processesStopped:true});stageUnitHandover(destination,pkg);
  return {root,source,destination,db,unit,credential,pkg,traffic,endpoint,
    activate:async()=>{const result=await activateUnitHandover(destination,{memoir:unit.memoir,operation:'move',commitment:pkg.signed.document.commitment,processesStopped:true});active=openUnitEngine(destination);handler=createCommandEndpoint(active,{delegated:{endpoint,issuers:[]}});return result;},
    close:async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));active?.close();rmSync(root,{recursive:true,force:true});}};
}
test('notice requires committed activation and contains no private snapshot metadata',async()=>{
  const f=await fixture();try{
    assert.throws(()=>unitMovementNotice(f.destination));await f.activate();const n=unitMovementNotice(f.destination),wire=JSON.stringify(n);
    assert.equal(validateMovementNotice(n).memoir,f.unit.memoir);
    for(const privateValue of [f.credential.token,f.unit.editor.scope,f.unit.editor.root,f.unit.ordinary.root,f.source,f.destination,'unit.sqlite','files','privateKey'])assert.equal(wire.includes(privateValue),false,privateValue);
    const before=resolveUnitLifecycleRoute(f.db,f.unit.memoir);assert.equal(before?.generation,1);
    assert.equal(reconcileUnitLifecycleRoutes(f.db,[n])[0].generation,2);assert.deepEqual(reconcileUnitLifecycleRoutes(f.db,[n]),[validateMovementNotice(n)]);
  }finally{await f.close();}
});
test('actual command endpoint proves current active placement before each guarded account request',async()=>{
  const f=await fixture();try{
    await f.activate();const n=unitMovementNotice(f.destination);reconcileUnitLifecycleRoutes(f.db,[n]);const p=resolveUnitLifecycleRoute(f.db,f.unit.memoir)!;
    const backend=new HttpCommandBackend(p.address!.endpoint,f.credential.token,p);const contract=await backend.contract();assert.equal(contract.identity,f.unit.memoir);
    const before=f.traffic.filter(t=>t.authorization).length;holdUnitForRestore(f.destination,{memoir:f.unit.memoir,generation:2,operation:'hold',processesStopped:true});
    await assert.rejects(backend.contract(),/lifecycle_endpoint_unavailable/);assert.equal(f.traffic.filter(t=>t.authorization).length,before);
    assert.deepEqual(unitMovementNotice(f.destination),n,'historical notice remains exportable while serving is held');
  }finally{await f.close();}
});
