/** Fictional rehearsal: a memoir changes the address where it answers within
 * one placement generation. Identity (memoir, generation, placement key) stays
 * pinned; the signed address is reconciled like a movement notice. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request,type IncomingMessage,type ServerResponse} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SignJWT,importJWK,calculateJwkThumbprint,decodeJwt,type JWK} from 'jose';
import {createUnitEngine} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {commandHttp} from '../src/command-http.ts';
import {grantDelegatedReading,publicSigningKey,signDelegatedProof} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {registerUnitLifecycleRoute,reconcileUnitLifecycleRoutes,inspectUnitLifecycleRoute,changeUnitAddress,unitAddressNotice,unitCurrentAddress,answerUnitPlacementChallenge,signLifecycle,type UnitAddressNotice,type UnitLifecycleRoute} from '../src/unit-lifecycle.ts';
import {loadRemoteWorkerReads} from '../src/remote-worker-client.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {workerTools} from '../src/runner.ts';
import {worker} from './helpers.ts';
import {preparedClientContext} from './client-startup.ts';
import {pathProxy} from './fixtures/path-proxy.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'}) as JWK;
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value),{mode:0o600});
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
function actor(e:ReturnType<typeof createUnitEngine>['engine'],memoir:string){
  const w=worker(e,memoir),tools=workerTools(e,w.token,'report');
  return async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;const input=tool.prepareArguments?await tool.prepareArguments(args):args;
    return JSON.parse((await tool.execute(randomUUID(),input as any) as any).content[0].text);};
}
async function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-address-'))),routes=join(root,'routes.sqlite');
  const beta=createUnitEngine(join(root,'beta'),'Beta','create-beta'),alpha=createUnitEngine(join(root,'alpha'),'Alpha','create-alpha');
  const placementKey=key(),signing=key(),holder=key();
  const pin=bindUnitPlacementAuthority(join(root,'beta'),{memoir:beta.unit.memoir,generation:1,privateKey:placementKey});
  const identity={...pin,placement:inspectUnitHostReservation(join(root,'beta'),beta.unit).placement.placement};
  const grant=grantDelegatedReading(beta.engine,beta.unit.memoir,alpha.unit.memoir,'alpha-key',publicSigningKey(signing));
  alpha.engine.fund(alpha.unit.memoir,100000,'fund-alpha');
  // One reader on loopback, reachable through an old and a new front door, as
  // a hosted memoir is before its operator retires the old entry point.
  let handler:(req:IncomingMessage,res:ServerResponse)=>unknown=(_q,r)=>{r.writeHead(503);r.end('{}');};
  const reader=createServer((req,res)=>{void handler(req,res);});reader.listen(0,'127.0.0.1');await once(reader,'listening');
  const port=(reader.address() as {port:number}).port,oldFront=await pathProxy('beta-old'),newFront=await pathProxy('beta'),impostor=await pathProxy('beta-mirror');
  for(const front of [oldFront,newFront,impostor])front.route(port);
  const serve=(address:string)=>{handler=createCommandEndpoint(beta.engine,{delegated:{endpoint:address,issuers:[]}});};
  const traffic:{url:string;authorization?:string;dpop?:string;body:any}[]=[],original=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(input:any,init:any)=>{traffic.push({url:String(input),authorization:init?.headers?.authorization,dpop:init?.headers?.dpop,body:JSON.parse(String(init?.body))});return original(input,init);});
  return {root,routes,beta,alpha,placementKey,signing,holder,identity,grant,oldFront,newFront,impostor,serve,traffic,
    async close(){for(const front of [oldFront,newFront,impostor])await front.close();reader.closeAllConnections();await new Promise<void>(r=>reader.close(()=>r()));beta.engine.close();alpha.engine.close();rmSync(root,{recursive:true,force:true});}};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
/** A pass signed directly by Alpha's issuer key, with any claims overridden. */
async function pass(f:Fixture,claims:Record<string,unknown>={}){
  const at=Math.floor(Date.now()/1000),jkt=await calculateJwkThumbprint(publicSigningKey(f.holder),'sha256');
  return new SignJWT({iss:f.alpha.unit.memoir,aud:f.beta.unit.memoir,grant:f.grant,ctx:'fictional-context',role:'external',cnf:{jkt},iat:at,nbf:at,exp:at+600,root_iat:at,...claims})
    .setProtectedHeader({alg:'ES256',typ:'memoir-read+jwt',kid:'alpha-key'}).sign(await importJWK(f.signing,'ES256'));
}
/** One signed read at `url`, with a possession proof naming `htu`. */
async function signedRead(f:Fixture,url:string,token:string,htu=url){
  const body={operation:'delegated_read',contract:{api:'0.4',teaching:f.beta.engine.store.get('system')!.data.fingerprint},target:f.beta.unit.memoir,context:'fictional-context',role:'external',
    requestId:randomUUID(),command:'read',arguments:{page:'index'},received:[],maxBytes:1024*1024,handleScope:'beta/0123456789abcdef'};
  const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,dpop:await signDelegatedProof(f.holder,token,htu,body,Math.floor(Date.now()/1000))},body:JSON.stringify(body)});
  return {status:response.status,...await response.json() as any};
}
const routeAt=(f:Fixture,endpoint:string,sequence:number):UnitLifecycleRoute=>({...f.identity,address:{endpoint,sequence}});

test('an address change keeps identity, passes and recipients; the old address, stale statements and relays refuse',async t=>{
  const f=await fixture(t);try{
    const A=f.oldFront.address,B=f.newFront.address,beta=f.beta.unit.memoir,alpha=f.alpha.unit.memoir;
    f.serve(A);
    // Recipient host: pin identity only, then accept the first signed address.
    registerUnitLifecycleRoute(f.routes,f.identity);
    assert.equal(inspectUnitLifecycleRoute(f.routes,beta)!.address,undefined,'a pin carries no address');
    const first=changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:1,endpoint:A});
    assert.deepEqual(changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:1,endpoint:A}),first,'exact retry returns the retained statement');
    reconcileUnitLifecycleRoutes(f.routes,[first]);assert.deepEqual(inspectUnitLifecycleRoute(f.routes,beta),routeAt(f,A,1));
    save(join(f.root,'alpha-authority.json'),{format:'memoir-authority-1',memoir:alpha,kid:'alpha-key',privateJwk:f.signing,routes:[{target:beta,grant:f.grant,name:'beta'}]});
    const readingPath=join(f.root,'reading.json');
    // Issuer and worker name only identity and grant; the address is given once.
    save(readingPath,{connections:[{from:alpha,name:'beta',target:beta,grant:f.grant}],addresses:{[beta]:{lifecycle:'routes.sqlite'}},
      delegated:{endpoint:'https://alpha.example/v1/commands',issuers:[{authority:'alpha-authority.json'}]}});
    // The processor rereads its configuration for each remote operation.
    loadRemoteWorkerReads(f.alpha.engine,readingPath,join(f.root,'alpha'));
    assert.equal((await actor(f.alpha.engine,alpha)('read',{memoir:'beta',page:'index'})).result.status,'delivered');
    const issued=f.traffic.filter(x=>x.dpop&&x.authorization).map(x=>decodeJwt(x.authorization!.slice(7)));
    assert.ok(issued.length>0);for(const claims of issued)assert.equal(claims.aud,beta,'a worker pass names the memoir');
    const token=await pass(f);assert.equal((await signedRead(f,A,token)).status,200);

    // The operator publishes a newer address, then restarts the reader with it.
    const second=changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:2,endpoint:B});
    assert.throws(()=>changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:1,endpoint:B}),{code:'unit_address_order'});
    assert.throws(()=>changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:3,endpoint:B.replace('/v1/commands','/handover')}),{code:'lifecycle_admin_inputs'},'an address is a command address');
    assert.throws(()=>changeUnitAddress(join(f.root,'beta'),{memoir:beta,generation:1,sequence:2,endpoint:A}),{code:'operation_key_reused'});
    assert.deepEqual(unitAddressNotice(join(f.root,'beta')),second);assert.deepEqual(unitCurrentAddress(join(f.root,'beta')),{endpoint:B,sequence:2});
    f.serve(B);

    // Stale address: a recipient that has not reconciled proves placement at A
    // and is refused there before any credential leaves it.
    let mark=f.traffic.length;
    await assert.rejects(()=>actor(f.alpha.engine,alpha)('read',{memoir:'beta',page:'index'}));
    assert.ok(f.traffic.slice(mark).some(x=>x.url===A&&x.body.operation==='unit_placement_proof'));
    assert.equal(f.traffic.slice(mark).some(x=>x.authorization),false,'no credential reaches the stale address');
    assert.throws(()=>answerUnitPlacementChallenge(join(f.root,'beta'),A,{operation:'unit_placement_proof',nonce:'1'.repeat(64),identity:f.identity,endpoint:A}),{code:'lifecycle_address_mismatch'});

    // (a) The recipient reconciles the signed statement with the key it pinned and keeps working.
    reconcileUnitLifecycleRoutes(f.routes,[second,second]);
    assert.deepEqual(inspectUnitLifecycleRoute(f.routes,beta),routeAt(f,B,2));
    mark=f.traffic.length;
    assert.equal((await actor(f.alpha.engine,alpha)('read',{memoir:'beta',page:'index'})).result.status,'delivered');
    assert.ok(f.traffic.slice(mark).filter(x=>x.authorization).every(x=>x.url===B));
    // A pass names the memoir, so the same unexpired pass is valid at the new address.
    assert.equal((await signedRead(f,B,token)).status,200,'the address change needs no new pass');
    const client=join(f.root,'client.json'),reader=f.beta.engine.createCredential(beta,'Fictional reader');
    save(client,{connections:[{name:'beta',token:reader.token,identity:beta,lifecycle:'routes.sqlite'}]});
    const mcp=loadClientConfiguration(client,false).client!;try{
      const context=await preparedClientContext(mcp,['beta']);
      assert.equal((await mcp.call({command:'read',context,arguments:{memoir:'beta',page:'index'}})).isError,undefined);
    }finally{mcp.close();}

    // (c) Refusals.
    // An old-shaped pass whose audience is an address, with or without its retired source claim.
    for(const claims of [{aud:A},{aud:B},{aud:B,source:beta},{source:beta}]){
      const refused=await signedRead(f,B,await pass(f,claims));assert.equal(refused.error,'delegated_denied',JSON.stringify(claims));
    }
    // The old entry point still routes here, but the proof names A, not the configured B.
    assert.equal((await signedRead(f,A,token)).error,'delegated_proof');
    // A relaying impostor: the client signs the impostor's URL; the relayed request cannot pass.
    assert.equal((await signedRead(f,f.impostor.address,token)).error,'delegated_proof');
    mark=f.traffic.length;
    await assert.rejects(commandHttp(f.impostor.address,'fictional-secret',{operation:'contract'},undefined,undefined,routeAt(f,f.impostor.address,2)),{code:'lifecycle_endpoint_unavailable'});
    // A rewriting relay presents the true address to the reader; the signed proof then names B, not what the client called.
    const rewriting=createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);const body=JSON.parse(Buffer.concat(chunks).toString());
      const forward=request(B,{method:'POST',headers:{'content-type':'application/json'}},reply=>{res.writeHead(reply.statusCode??502,reply.headers);reply.pipe(res);});
      forward.end(JSON.stringify(body.operation==='unit_placement_proof'?{...body,endpoint:B}:body));});
    rewriting.listen(0,'127.0.0.1');await once(rewriting,'listening');const relay=`http://127.0.0.1:${(rewriting.address() as {port:number}).port}/v1/commands`;
    try{await assert.rejects(commandHttp(relay,'fictional-secret',{operation:'contract'},undefined,undefined,routeAt(f,relay,2)),{code:'lifecycle_endpoint_unavailable'});}
    finally{rewriting.closeAllConnections();await new Promise<void>(r=>rewriting.close(()=>r()));}
    assert.equal(f.traffic.slice(mark).some(x=>x.authorization),false,'relays receive no credential');
    // Stale, conflicting and foreign statements refuse; exact replay is inert.
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.routes,[first]),{code:'lifecycle_order'});
    const conflict={address:{document:{...second.address.document,endpoint:A},signature:''}} as UnitAddressNotice;conflict.address.signature=signLifecycle(conflict.address.document,f.placementKey);
    assert.throws(()=>reconcileUnitLifecycleRoutes(f.routes,[conflict]),{code:'lifecycle_conflict'});
    for(const forged of [{...second.address.document,sequence:3},{...second.address.document,sequence:3,placement:'f'.repeat(64)},{...second.address.document,sequence:3,generation:2}]){
      const notice={address:{document:forged,signature:signLifecycle(forged,forged.placement===second.address.document.placement&&forged.generation===1?key():f.placementKey)}};
      assert.throws(()=>reconcileUnitLifecycleRoutes(f.routes,[notice]),/lifecycle_(notice|order)/);
    }
    assert.deepEqual(reconcileUnitLifecycleRoutes(f.routes,[second]),[routeAt(f,B,2)]);assert.deepEqual(inspectUnitLifecycleRoute(f.routes,beta),routeAt(f,B,2));
    // An old pin shape that names an endpoint is refused rather than read.
    assert.throws(()=>registerUnitLifecycleRoute(join(f.root,'other-routes.sqlite'),{...f.identity,endpoint:A} as any),{code:'lifecycle_route'});
  }finally{await f.close();}
});
