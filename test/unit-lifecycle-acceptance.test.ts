import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {HttpCommandBackend} from '../src/command-http.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {loadPrivateReadingConfiguration} from '../src/delegated-config.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {unitMovementNotice,registerUnitLifecycleRoute,resolveUnitLifecycleRoute,reconcileUnitLifecycleRoutes,changeUnitAddress} from '../src/unit-lifecycle.ts';
import {worker,prepare,markdown} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
import {preparedClientContext} from './client-startup.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value),{mode:0o600});
type Handler=(req:IncomingMessage,res:ServerResponse)=>void|Promise<void>;
const unavailable:Handler=(_req,res)=>{res.writeHead(503);res.end('{}');};
async function listener(){
  let handler:Handler=unavailable;
  const server=createServer((req,res)=>{void handler(req,res);});server.listen(0,'127.0.0.1');await once(server,'listening');
  return {endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,set:(next:Handler)=>{handler=next;},
    close:()=>new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();})};
}
function handover(directory:string):Handler{return async(req,res)=>{try{const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);
  const result=answerUnitHandoverChallenge(directory,JSON.parse(Buffer.concat(chunks).toString()));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));
}catch{res.writeHead(400);res.end('{}');}};}
function actor(e:ReturnType<typeof openUnitEngine>,memoir:string){
  const w=worker(e,memoir),tools=workerTools(e,w.token,'report');return async(name:string,args:any)=>{
    const tool=tools.find(t=>t.name===name)!;const input=tool.prepareArguments?await tool.prepareArguments(args):args;
    return JSON.parse((await tool.execute(crypto.randomUUID(),input as any) as any).content[0].text);
  };
}

for(const sameEndpoint of [true,false])test(`offline recipient reconciles an actual move and freshly reads: ${sameEndpoint?'same host and endpoint':'separate hosts and endpoints'}`,async t=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-movement-acceptance-'))),hostA=join(root,'host-a'),hostB=join(root,'host-b');
  mkdirSync(hostA,{mode:0o700});mkdirSync(hostB,{mode:0o700});
  const source=join(hostA,'source'),destination=join(sameEndpoint?hostA:hostB,'destination');
  const initial=createUnitEngine(source,'Beta','create-beta'),recipient=createUnitEngine(join(root,'recipient'),'Alpha','create-alpha');
  const sibling=createUnitEngine(join(sameEndpoint?hostA:hostB,'sibling'),'Gamma','create-gamma');
  let current:ReturnType<typeof openUnitEngine>|undefined=initial.engine;
  const clients:NonNullable<ReturnType<typeof loadClientConfiguration>['client']>[]=[];
  const sourceServer=await listener(),destinationServer=sameEndpoint?sourceServer:await listener(),alphaServer=await listener();
  const traffic:{endpoint:string;authorization?:string;dpop?:string;body:any}[]=[];
  const originalFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(input:any,init:any)=>{traffic.push({endpoint:String(input),authorization:init?.headers?.authorization,dpop:init?.headers?.dpop,body:JSON.parse(String(init?.body))});return originalFetch(input,init);});
  try{
    const member=current.createCredential(initial.unit.memoir,'Fictional member'),revoked=current.createCredential(initial.unit.memoir,'Fictional revoked member');
    current.revokeCredential(revoked.credential);current.fund(initial.unit.memoir,100000,'fund');
    const writer=worker(current,initial.unit.memoir);prepare(current,writer.token,initial.unit.ordinary.root);current.prepareEdit(writer.token,initial.unit.ordinary.root);
    current.draft(writer.token,initial.unit.ordinary.root,markdown('Index','The workshop records its calibration observations so a future volunteer can compare the same equipment after it moves between locations. These observations describe what was supplied to the record, with no assumption that moving the memoir changes the physical equipment or updates the measurement. The entry keeps the practical finding separate from the machinery that routes a reader to the current host. Later observations may revise the result, while its original wording and uncertainty remain available for investigation. The retained finding below therefore stays useful even when the server address changes.'+'\n\nThe fictional calibration dial is blue.'),crypto.randomUUID());
    current.publish(writer.token,current.review(writer.token,'Retain calibration','Preserve fictional observation.',[],crypto.randomUUID()).token,crypto.randomUUID());
    current.tasks.finish(writer.token,'success','Saved fictional calibration.',crypto.randomUUID());
    const pageBefore=current.page(initial.unit.ordinary.root),publications=current.store.list('publication');
    const alphaMember=recipient.engine.createCredential(recipient.unit.memoir,'Fictional Alpha reader');
    const signing=key(),grant=grantDelegatedReading(current,initial.unit.memoir,recipient.unit.memoir,'alpha-key',publicSigningKey(signing));
    const predecessor=bindUnitPlacementAuthority(source,{memoir:initial.unit.memoir,generation:1,privateKey:key()});
    // The pin names identity only; the placement key separately signs where it answers.
    const identity={...predecessor,placement:inspectUnitHostReservation(source,initial.unit).placement.placement};
    const routes=join(root,'routes.sqlite');registerUnitLifecycleRoute(routes,identity);
    reconcileUnitLifecycleRoutes(routes,[changeUnitAddress(source,{memoir:initial.unit.memoir,generation:1,sequence:1,endpoint:sourceServer.endpoint})]);
    const route={...identity,address:{endpoint:sourceServer.endpoint,sequence:1}};
    const clientConfig=join(root,'client.json'),raw={connections:[{name:'beta',token:member.token,identity:initial.unit.memoir,lifecycle:'routes.sqlite'}]};save(clientConfig,raw);
    const load=()=>{const c=loadClientConfiguration(clientConfig,false).client!;clients.push(c);return c;};
    sourceServer.set(createCommandEndpoint(current,{delegated:{endpoint:sourceServer.endpoint,issuers:[]}}));
    const oldClient=load(),oldContext=await preparedClientContext(oldClient,['beta']);
    const oldRead=await oldClient.call({command:'read',context:oldContext,arguments:{memoir:'beta',page:'index'}});assert.match(text(oldRead),/calibration dial is blue/);
    // Worker runtime configuration and portable issuer authority are separate files.
    save(join(root,'alpha-authority.json'),{format:'memoir-authority-1',memoir:recipient.unit.memoir,kid:'alpha-key',privateJwk:signing,routes:[{target:initial.unit.memoir,grant,name:'beta'}]});
    const readingPath=join(root,'reading.json');save(readingPath,{connections:[{from:recipient.unit.memoir,name:'beta',target:initial.unit.memoir,grant}],
      addresses:{[initial.unit.memoir]:{lifecycle:'routes.sqlite'}},delegated:{endpoint:alphaServer.endpoint,issuers:[{authority:'alpha-authority.json'}]}});
    const oldReading=loadPrivateReadingConfiguration(readingPath,recipient.engine),oldReadingBytes=JSON.stringify(oldReading);
    recipient.engine.fund(recipient.unit.memoir,100000,'fund-alpha');
    recipient.engine.remoteReads=new RemoteWorkerReads(recipient.engine,()=>oldReading.connections!,{privateStateRoot:join(root,'recipient'),configuration:()=>oldReading.delegated!});
    const beforeActor=actor(recipient.engine,recipient.unit.memoir);assert.match((await beforeActor('read',{memoir:'beta',page:'index'})).result.markdown,/calibration dial is blue/);
    // Recipient stays offline throughout preparation/activation; no recipient callback exists.
    current.close();current=undefined;sourceServer.set(unavailable);destinationServer.set(handover(destination));
    const successorKey=key(),reserved=reserveUnitHandoverDestination(destination,{memoir:initial.unit.memoir,operation:'move-beta',predecessor,
      successor:{generation:2,publicKey:publicSigningKey(successorKey),endpoint:destinationServer.endpoint},privateKey:successorKey});
    const pkg=await prepareUnitHandover(source,{memoir:initial.unit.memoir,generation:1,operation:'move-beta',successor:reserved.successor,processesStopped:true});
    stageUnitHandover(destination,pkg);assert.throws(()=>unitMovementNotice(destination));
    const activated=await activateUnitHandover(destination,{memoir:initial.unit.memoir,operation:'move-beta',commitment:pkg.signed.document.commitment,processesStopped:true});
    retireUnitHandoverSource(source,activated.receipt);assert.throws(()=>openUnitEngine(source));
    const notice=unitMovementNotice(destination),noticeBytes=JSON.stringify(notice);
    for(const secret of [member.token,revoked.token,successorKey.d!,signing.d!,'calibration dial','unit.sqlite'])assert.equal(noticeBytes.includes(secret),false);
    assert.ok(Buffer.byteLength(noticeBytes)<4096);assert.deepEqual(resolveUnitLifecycleRoute(routes,initial.unit.memoir),route);
    current=openUnitEngine(destination);destinationServer.set(createCommandEndpoint(current,{delegated:{endpoint:destinationServer.endpoint,issuers:[]}}));
    assert.deepEqual(current.page(initial.unit.ordinary.root),pageBefore);assert.deepEqual(current.store.list('publication'),publications);
    assert.throws(()=>current!.connectionAccess(revoked.token));assert.equal(current.connectionAccess(member.token).memoir,initial.unit.memoir);
    const next=reconcileUnitLifecycleRoutes(routes,[notice])[0];assert.equal(next.generation,2);assert.ok(!('lifecycle' in next),'a movement remains an active route');
    assert.deepEqual(reconcileUnitLifecycleRoutes(routes,[notice,notice]),[next,next]);assert.deepEqual(resolveUnitLifecycleRoute(routes,initial.unit.memoir),next);
    assert.equal(readFileSync(clientConfig,'utf8'),JSON.stringify(raw));assert.equal(JSON.stringify(oldReading),oldReadingBytes);
    const mark=traffic.length,failedOld=await oldClient.call({command:'read',context:oldContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(failedOld.isError,true);assert.equal(traffic.slice(mark).some(x=>x.authorization),false,'old snapshot cannot disclose a secret to the changed placement');
    const fresh=load(),oldOnFresh=await fresh.call({command:'read',context:oldContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(oldOnFresh.isError,true,'even SAME endpoint placement change creates a fresh context namespace');assert.match(text(oldOnFresh),/context_unknown/);
    const freshContext=await preparedClientContext(fresh,['beta']);assert.notEqual(freshContext,oldContext);
    assert.match(text(await fresh.call({command:'read',context:freshContext,arguments:{memoir:'beta',page:'index'}})),/calibration dial is blue/);
    assert.equal((await fresh.call({command:'read',context:freshContext,arguments:{memoir:'beta-editor-memory',page:'index'}})).isError,true);
    await assert.rejects(()=>new HttpCommandBackend(next.address!.endpoint,revoked.token,next).contract());
    fresh.close();const restarted=load();
    assert.match(text(await restarted.call({command:'read',context:freshContext,arguments:{memoir:'beta',page:'index'}})),/calibration dial is blue/,'unchanged configuration resumes its durable current context');
    if(sameEndpoint){
      // Each identity-bearing field independently separates retained contexts.
      for(const changed of [{...next,generation:next.generation+1},{...next,publicKey:publicSigningKey(key())},{...next,placement:'f'.repeat(64)}]){
        const {lifecycle,...base}=raw.connections[0];save(clientConfig,{connections:[{...base,endpoint:next.address!.endpoint,placement:changed}]});
        const variant=load(),before=traffic.length,result=await variant.call({command:'read',context:freshContext,arguments:{memoir:'beta',page:'index'}});
        assert.equal(result.isError,true);assert.match(text(result),/context_unknown/);assert.equal(traffic.length,before,'namespace mismatch refuses before network');
      }
      save(clientConfig,raw);
    }
    const reading=loadPrivateReadingConfiguration(readingPath,recipient.engine);
    assert.equal(reading.connections![0].endpoint,next.address!.endpoint);assert.deepEqual(reading.connections![0].placement,next);
    assert.equal(reading.delegated!.issuers[0].routes[0].endpoint,next.address!.endpoint);assert.deepEqual(reading.delegated!.issuers[0].routes[0].placement,next);
    recipient.engine.remoteReads=new RemoteWorkerReads(recipient.engine,()=>reading.connections!,{privateStateRoot:join(root,'recipient'),configuration:()=>reading.delegated!});
    await assert.rejects(()=>beforeActor('read',{memoir:'beta',page:'index'}),'an old worker cannot migrate its selected route');
    const freshActor=actor(recipient.engine,recipient.unit.memoir),workerResult=await freshActor('read',{memoir:'beta',page:'index'});
    assert.match(workerResult.result.markdown,/calibration dial is blue/);assert.equal(JSON.stringify(workerResult).includes(member.token),false);
    const permissions=traffic.filter(x=>x.dpop&&x.authorization).map(x=>({request:x,claims:JSON.parse(Buffer.from(x.authorization!.slice(7).split('.')[1],'base64url').toString())}));
    assert.ok(permissions.length>0);for(const {request,claims} of permissions){assert.equal(claims.aud,initial.unit.memoir,'a pass names the memoir, never the address called');assert.equal('source' in claims,false);assert.ok(claims.exp<=claims.root_iat+1800);}
    await assert.rejects(()=>freshActor('read',{memoir:'beta-editor-memory',page:'index'}));
    // Actual external inherited reading consumes the advertised placement descriptor,
    // then reloads its retained delegated context through the unchanged Alpha login.
    alphaServer.set(createCommandEndpoint(recipient.engine,{delegated:reading.delegated}));
    const alphaClientConfig=join(root,'alpha-client.json');save(alphaClientConfig,{connections:[{name:'alpha',endpoint:alphaServer.endpoint,token:alphaMember.token,identity:recipient.unit.memoir}]});
    const loadAlpha=()=>{const c=loadClientConfiguration(alphaClientConfig,false).client!;clients.push(c);return c;};
    const inherited=loadAlpha(),inheritedContext=await preparedClientContext(inherited,['alpha']);
    const inheritedRead=await inherited.call({command:'read',context:inheritedContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(inheritedRead.isError,undefined,text(inheritedRead));assert.match(text(inheritedRead),/calibration dial is blue/);
    inherited.close();const resumedInherited=loadAlpha();
    const resumedRead=await resumedInherited.call({command:'read',context:inheritedContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(resumedRead.isError,undefined,text(resumedRead));assert.match(text(resumedRead),/calibration dial is blue/);
    const beforeContribution={
      source:current.store.db.prepare('SELECT * FROM records ORDER BY id').all(),
      recipient:recipient.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all(),
      requests:traffic.length
    };
    const contribution=await resumedInherited.call({command:'contribute',context:inheritedContext,arguments:{memoir:'beta',text:'No source participation is granted.'}});
    assert.equal(contribution.isError,true);
    assert.equal(JSON.parse(text(contribution)).error,'remote_read_only','current contribution is refused by inherited reading authority');
    assert.equal(traffic.length,beforeContribution.requests,'read-only refusal sends no request to either server');
    assert.deepEqual(current.store.db.prepare('SELECT * FROM records ORDER BY id').all(),beforeContribution.source);
    assert.deepEqual(recipient.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all(),beforeContribution.recipient);
    assert.equal((await resumedInherited.call({command:'read',context:inheritedContext,arguments:{memoir:'beta-editor-memory',page:'index'}})).isError,true);
    revokeDelegatedReading(current,grant);await assert.rejects(()=>freshActor('read',{memoir:'beta',page:'index'}));
    assert.equal((await resumedInherited.call({command:'read',context:inheritedContext,arguments:{memoir:'beta',page:'index'}})).isError,true);
    sibling.engine.fund(sibling.unit.memoir,1,'unrelated-still-works');assert.equal(sibling.engine.store.list('incident').length,0);
    // Each credential-bearing request to the protected B endpoint has its own fresh proof.
    const nonces=new Set<string>();
    for(let i=0;i<traffic.length;i++){const item=traffic[i];if(item.body.operation==='unit_placement_proof'){
      assert.equal(item.authorization,undefined);assert.equal(item.dpop,undefined);assert.equal(nonces.has(item.body.nonce),false);nonces.add(item.body.nonce);
    }if(item.authorization&&item.endpoint!==alphaServer.endpoint){assert.equal(traffic[i-1]?.body.operation,'unit_placement_proof');assert.equal(traffic[i-1].endpoint,item.endpoint);}}
    const db=new DatabaseSync(routes,{readOnly:true});try{assert.equal(db.prepare('SELECT count(*) n FROM transitions').get()!.n,1);}finally{db.close();}
  }finally{for(const c of clients)c.close();current?.close();recipient.engine.close();sibling.engine.close();await sourceServer.close();await alphaServer.close();if(!sameEndpoint)await destinationServer.close();rmSync(root,{recursive:true,force:true});}
});
