import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,realpathSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer,type Server} from 'node:http';
import {once} from 'node:events';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {createUnitEngine,holdUnitForRestore} from '../src/unit.ts';
import {inspectUnitHostPlacement} from '../src/unit-placement.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {registerUnitLifecycleRoute,resolveUnitLifecycleRoute,reconcileUnitLifecycleRoutes,unitMovementNotice,answerUnitPlacementChallenge,signLifecycle,type UnitLifecycleIdentity,type UnitLifecycleRoute,type UnitMovementNotice,type UnitMovement} from '../src/unit-lifecycle.ts';
import {commandHttp} from '../src/command-http.ts';
import {validateMemoirAuthority,selectWorkerIssuer} from '../src/delegated-config.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const root=()=>mkdtempSync(join(realpathSync(tmpdir()),'memoir-lifecycle-adversarial-'));
const memoir='m_'+'a'.repeat(32);
const signedNotice=(previous:UnitLifecycleIdentity,oldKey:ReturnType<typeof key>,newKey:ReturnType<typeof key>,endpoint=`https://fictional.invalid/m/${previous.generation+1}/v1/commands`):UnitMovementNotice=>{
  const document:UnitMovement={format:'memoir-movement-1',memoir:previous.memoir,operation:'move-'+previous.generation,
    predecessor:{memoir:previous.memoir,generation:previous.generation,publicKey:previous.publicKey},
    successor:{generation:previous.generation+1,publicKey:publicSigningKey(newKey),endpoint,placement:String(previous.generation+1).repeat(64)},
    handover:'b'.repeat(64),commitment:'c'.repeat(64)};
  const activation={format:'memoir-handover-activation-1' as const,memoir:document.memoir,operation:document.operation,
    generation:document.successor.generation,placement:document.successor.placement,handover:document.handover,commitment:document.commitment};
  return {movement:{document,signature:signLifecycle(document,oldKey)},activation:{document:activation,signature:signLifecycle(activation,newKey)}};
};
function routeFixture(){
  const directory=root(),path=join(directory,'routes.sqlite'),k1=key(),k2=key(),k3=key();
  const initial:UnitLifecycleIdentity={memoir,generation:1,publicKey:publicSigningKey(k1),placement:'1'.repeat(64)};
  registerUnitLifecycleRoute(path,initial);
  // A moved route is the successor identity plus its signed initial address.
  const routed=(n:UnitMovementNotice):UnitLifecycleRoute=>{const {endpoint,...s}=n.movement.document.successor;return {memoir,generation:s.generation,publicKey:s.publicKey,placement:s.placement,address:{endpoint,sequence:0}};};
  const first=signedNotice(initial,k1,k2),secondRoute=routed(first),second=signedNotice(secondRoute,k2,k3);
  return {directory,path,initial,k1,k2,k3,first,second,secondRoute,thirdRoute:routed(second),close:()=>rmSync(directory,{recursive:true,force:true})};
}

test('recipient applies a complete chain atomically and exact old replay never rolls its head back',()=>{
  const f=routeFixture();try{
    const wrong=structuredClone(f.second);wrong.activation.document.commitment='d'.repeat(64);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[f.first,wrong]));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.initial);
    // A valid tail for an unknown identity must also roll back the first write.
    const unknown=signedNotice({...f.secondRoute,memoir:'m_'+'f'.repeat(32)},f.k2,f.k3);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[f.first,unknown]));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.initial);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[f.second]));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.initial);
    reconcileUnitLifecycleRoutes(f.path,[f.first,f.second]);
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.thirdRoute);
    reconcileUnitLifecycleRoutes(f.path,[f.second,f.first,f.first]);
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.thirdRoute);
    const conflicting=signedNotice(f.initial,f.k1,f.k2,'https://other-fictional.invalid/v1/commands');
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[conflicting]));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.thirdRoute);
  }finally{f.close();}
});

test('a self-consistent attacker-signed movement cannot replace the recipient trust pin',()=>{
  const f=routeFixture();try{
    const attacker=key(),forged=signedNotice({...f.initial,publicKey:publicSigningKey(attacker)},attacker,f.k2);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[forged]));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.initial);
    assert.throws(()=>registerUnitLifecycleRoute(f.path,{...f.initial,publicKey:publicSigningKey(attacker)}));
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.initial);
  }finally{f.close();}
});

for(const damage of ['missing','stale','foreign-key'] as const)test(`retained transitions forbid ${damage} recipient-head repair by ordinary resolve or initial registration`,()=>{
  const f=routeFixture();try{
    reconcileUnitLifecycleRoutes(f.path,[f.first,f.second]);
    const db=new DatabaseSync(f.path);try{
      if(damage==='missing')db.prepare('DELETE FROM routes WHERE memoir=?').run(memoir);
      else db.prepare('UPDATE routes SET value=? WHERE memoir=?').run(JSON.stringify(damage==='stale'?f.initial:{...f.thirdRoute,publicKey:f.initial.publicKey}),memoir);
    }finally{db.close();}
    assert.throws(()=>resolveUnitLifecycleRoute(f.path,memoir));
    assert.throws(()=>registerUnitLifecycleRoute(f.path,f.initial));
  }finally{f.close();}
});

test('lost recipient COMMIT response preserves the accepted chain and exact replay',t=>{
  const f=routeFixture();try{
    const original=DatabaseSync.prototype.exec;let injected=false;
    const mock=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      const result=original.call(this,sql);
      if(!injected&&sql==='COMMIT'){injected=true;throw Error('fictional lost commit response');}
      return result;
    });
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.path,[f.first,f.second]),/fictional lost commit response/);mock.mock.restore();
    assert.equal(injected,true);assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.thirdRoute);
    reconcileUnitLifecycleRoutes(f.path,[f.first,f.second]);
    assert.deepEqual(resolveUnitLifecycleRoute(f.path,memoir),f.thirdRoute);
  }finally{f.close();}
});

test('portable reading authority refuses host placement metadata',()=>{
  const f=routeFixture();try{
    const authority={format:'memoir-authority-1',memoir:'m_'+'e'.repeat(32),kid:'fictional-key',privateJwk:key(),routes:[{target:memoir,grant:'fictional-grant',name:'source'}]};
    assert.doesNotThrow(()=>validateMemoirAuthority(authority));
    const altered=structuredClone(authority) as any;altered.routes[0].placement=f.initial;
    assert.throws(()=>validateMemoirAuthority(altered));
  }finally{f.close();}
});

for(const mismatch of ['worker-missing','issuer-missing','generation','key','placement'] as const)test(`worker and issuer placement must agree: ${mismatch}`,()=>{
  const f=routeFixture();try{
    const placed={...f.initial,address:{endpoint:'https://fictional.invalid/v1/commands',sequence:1}};
    const c:any={from:'m_'+'e'.repeat(32),name:'source',target:memoir,endpoint:placed.address.endpoint,grant:'fictional-grant',placement:placed};
    const route:any={target:memoir,endpoint:placed.address.endpoint,grant:c.grant,name:c.name,placement:placed};
    const config={endpoint:'https://issuer-fictional.invalid/commands',issuers:[{memoir:c.from,kid:'fictional-key',privateJwk:key(),routes:[route]}]};
    assert.doesNotThrow(()=>selectWorkerIssuer(c,config));
    if(mismatch==='worker-missing')delete c.placement;
    else if(mismatch==='issuer-missing')delete route.placement;
    else if(mismatch==='generation')c.placement={...placed,generation:2};
    else if(mismatch==='key')c.placement={...placed,publicKey:publicSigningKey(f.k2)};
    else c.placement={...placed,placement:'2'.repeat(64)};
    assert.throws(()=>selectWorkerIssuer(c,config));
  }finally{f.close();}
});

async function server(handler:(body:any,req:any,res:any)=>unknown){
  const seen:{body:any;authorization:unknown;dpop:unknown}[]=[];
  const service=createServer(async(req,res)=>{try{
    const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));seen.push({body,authorization:req.headers.authorization,dpop:req.headers.dpop});
    const answer=await handler(body,req,res);if(!res.writableEnded){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(answer));}
  }catch{res.writeHead(400,{'content-type':'application/json'});res.end('{}');}});
  service.listen(0,'127.0.0.1');await once(service,'listening');
  return {service,seen,endpoint:`http://127.0.0.1:${(service.address() as any).port}/v1/commands`};
}
async function close(service:Server){service.closeAllConnections();await new Promise<void>(resolve=>service.close(()=>resolve()));}

test('an interrupted host activation publishes neither a notice nor active proof from the precommit receipt',async t=>{
  const directory=root(),source=join(directory,'source'),destination=join(directory,'destination');
  const created=createUnitEngine(source,'Fictional pending source','create');created.engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:created.unit.memoir,generation:1,privateKey:key()}),nextKey=key();
  const s=await server(body=>answerUnitHandoverChallenge(destination,body));
  try{
    const reservation=reserveUnitHandoverDestination(destination,{memoir:created.unit.memoir,operation:'move',predecessor,
      successor:{generation:2,publicKey:publicSigningKey(nextKey),endpoint:s.endpoint},privateKey:nextKey});
    const pkg=await prepareUnitHandover(source,{memoir:created.unit.memoir,generation:1,operation:'move',successor:reservation.successor,processesStopped:true});
    stageUnitHandover(destination,pkg);
    const input={memoir:created.unit.memoir,operation:'move',commitment:pkg.signed.document.commitment,processesStopped:true as const};
    const original=DatabaseSync.prototype.prepare;let injected=false;
    const mock=t.mock.method(DatabaseSync.prototype,'prepare',function(this:DatabaseSync,sql:string){
      if(!injected&&sql.startsWith('INSERT INTO heads')){injected=true;throw Error('fictional precommit interruption');}
      return original.call(this,sql);
    });
    await assert.rejects(activateUnitHandover(destination,input),/fictional precommit interruption/);mock.mock.restore();assert.equal(injected,true);
    assert.throws(()=>unitMovementNotice(destination));
    const {endpoint:_,...successor}=reservation.successor;
    assert.throws(()=>answerUnitPlacementChallenge(destination,s.endpoint,{operation:'unit_placement_proof',nonce:'1'.repeat(64),identity:{memoir:created.unit.memoir,...successor},endpoint:s.endpoint}));
    await activateUnitHandover(destination,input);
    assert.equal(unitMovementNotice(destination).activation.document.generation,2);
  }finally{await close(s.service);rmSync(directory,{recursive:true,force:true});}
});

test('guard demands a fresh nonce for every credential use and rejects replay without forwarding secrets',async()=>{
  const directory=root(),source=join(directory,'source'),created=createUnitEngine(source,'Fictional guarded source','create');created.engine.close();
  const privateKey=key();bindUnitPlacementAuthority(source,{memoir:created.unit.memoir,generation:1,privateKey});
  let saved:any,replay=false,endpoint='';
  const s=await server((body,req)=>{
    if(body.operation==='unit_placement_proof'){
      if(replay)return saved;
      return saved=answerUnitPlacementChallenge(source,endpoint,body);
    }
    assert.equal(req.headers.authorization,'Bearer fictional-secret');return {result:{ok:true}};
  });endpoint=s.endpoint;
  const route={memoir:created.unit.memoir,generation:1,publicKey:publicSigningKey(privateKey),
    placement:inspectUnitHostPlacement(source,created.unit).placement.placement,address:{endpoint,sequence:1}};
  try{
    assert.deepEqual(await commandHttp(endpoint,'fictional-secret',{operation:'fictional'},undefined,'fictional-proof',route),{ok:true});
    assert.equal(s.seen.length,2);assert.equal(s.seen[0].authorization,undefined);assert.equal(s.seen[0].dpop,undefined);
    replay=true;
    await assert.rejects(commandHttp(endpoint,'fictional-secret',{operation:'fictional'},undefined,'fictional-proof',route));
    assert.equal(s.seen.length,3);assert.equal(s.seen[2].authorization,undefined);assert.notEqual(s.seen[2].body.nonce,s.seen[0].body.nonce);
    replay=false;
    holdUnitForRestore(source,{memoir:created.unit.memoir,generation:1,operation:'fictional-restore',processesStopped:true});
    await assert.rejects(commandHttp(endpoint,'fictional-secret',{operation:'fictional'},undefined,undefined,route));
    assert.equal(s.seen.length,4);assert.equal(s.seen[3].authorization,undefined);
  }finally{await close(s.service);rmSync(directory,{recursive:true,force:true});}
});

test('redirected placement proof never reaches a redirect destination and never carries credentials',async()=>{
  let destinationCalls=0;
  const destination=await server(()=>{destinationCalls++;return {};});
  const s=await server((_body,_req,res)=>{res.writeHead(307,{location:destination.endpoint});res.end();});
  const route={memoir,generation:1,publicKey:publicSigningKey(key()),placement:'1'.repeat(64),address:{endpoint:s.endpoint,sequence:1}};
  try{
    await assert.rejects(commandHttp(s.endpoint,'fictional-secret',{operation:'fictional'},undefined,'fictional-proof',route));
    assert.equal(destinationCalls,0);assert.equal(s.seen.length,1);assert.equal(s.seen[0].authorization,undefined);assert.equal(s.seen[0].dpop,undefined);
  }finally{await close(s.service);await close(destination.service);}
});

test('historical committed notices remain exportable after onward movement, while old placements cannot prove active',async()=>{
  const directory=root(),source=join(directory,'source'),middle=join(directory,'middle'),destination=join(directory,'destination');
  const created=createUnitEngine(source,'Fictional continuing source','create');created.engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:created.unit.memoir,generation:1,privateKey:key()}),k2=key(),k3=key();
  const middleServer=await server(body=>answerUnitHandoverChallenge(middle,body));
  const destinationServer=await server(body=>answerUnitHandoverChallenge(destination,body));
  try{
    const r2=reserveUnitHandoverDestination(middle,{memoir:created.unit.memoir,operation:'first',predecessor,
      successor:{generation:2,publicKey:publicSigningKey(k2),endpoint:middleServer.endpoint},privateKey:k2});
    const p2=await prepareUnitHandover(source,{memoir:created.unit.memoir,generation:1,operation:'first',successor:r2.successor,processesStopped:true});
    stageUnitHandover(middle,p2);assert.throws(()=>unitMovementNotice(middle));
    const a2=await activateUnitHandover(middle,{memoir:created.unit.memoir,operation:'first',commitment:p2.signed.document.commitment,processesStopped:true});
    retireUnitHandoverSource(source,a2.receipt);const n2=unitMovementNotice(middle);
    const r3=reserveUnitHandoverDestination(destination,{memoir:created.unit.memoir,operation:'second',
      predecessor:{memoir:created.unit.memoir,generation:2,publicKey:publicSigningKey(k2)},
      successor:{generation:3,publicKey:publicSigningKey(k3),endpoint:destinationServer.endpoint},privateKey:k3});
    const p3=await prepareUnitHandover(middle,{memoir:created.unit.memoir,generation:2,operation:'second',successor:r3.successor,processesStopped:true});
    stageUnitHandover(destination,p3);
    const a3=await activateUnitHandover(destination,{memoir:created.unit.memoir,operation:'second',commitment:p3.signed.document.commitment,processesStopped:true});
    retireUnitHandoverSource(middle,a3.receipt);
    assert.deepEqual(unitMovementNotice(middle),n2);
    const {endpoint:middleAddress,...identity2}=r2.successor;
    assert.throws(()=>answerUnitPlacementChallenge(middle,middleServer.endpoint,{operation:'unit_placement_proof',nonce:'1'.repeat(64),identity:{memoir:created.unit.memoir,...identity2},endpoint:middleAddress}));
    const routes=join(directory,'recipient.sqlite');
    registerUnitLifecycleRoute(routes,{memoir:created.unit.memoir,generation:1,publicKey:predecessor.publicKey,placement:'1'.repeat(64)});
    reconcileUnitLifecycleRoutes(routes,[unitMovementNotice(middle),unitMovementNotice(destination)]);
    assert.equal(resolveUnitLifecycleRoute(routes,created.unit.memoir)!.generation,3);
    retireUnitHandoverSource(source,a2.receipt);
    assert.equal(resolveUnitLifecycleRoute(routes,created.unit.memoir)!.generation,3);
    const wire=JSON.stringify(n2);
    for(const privateValue of [created.unit.editor.scope,created.unit.editor.root,created.unit.ordinary.root,directory,'unit.sqlite','privateKey','files'])assert.equal(wire.includes(privateValue),false);
    // Notice export depends on exact committed host metadata, not content or
    // the old placement secret. Keep the files, but make their old names absent.
    renameSync(join(middle,'unit.sqlite'),join(middle,'fictional-held.sqlite'));
    renameSync(join(middle,'placement-authority.json'),join(middle,'fictional-held-key.json'));
    assert.deepEqual(unitMovementNotice(middle),n2);
  }finally{await close(middleServer.service);await close(destinationServer.service);rmSync(directory,{recursive:true,force:true});}
});
