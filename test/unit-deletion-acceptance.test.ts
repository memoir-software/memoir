import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {loadPrivateReadingConfiguration} from '../src/delegated-config.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {grantDelegatedReading,publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {unitMovementNotice,registerUnitLifecycleRoute,resolveUnitLifecycleRoute,reconcileUnitLifecycleRoutes,registerUnitLifecycleRecipient,inspectUnitLifecycleRoute,changeUnitAddress} from '../src/unit-lifecycle.ts';
import {deleteUnitIdentity,unitDeletionNotice} from '../src/unit-deletion.ts';
import {deliverUnitLifecycleConcerns} from '../src/unit-lifecycle-editor.ts';
import {worker,prepare,markdown,scriptedRead} from './helpers.ts';
import {workerTools} from '../src/runner.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const uuid=()=>crypto.randomUUID();
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const context=(r:any)=>{assert.equal(r.isError,undefined,text(r));const m=/Context ID: (c-[a-z0-9]+)/.exec(text(r));assert.ok(m,text(r));return m[1];};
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
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(answerUnitHandoverChallenge(directory,JSON.parse(Buffer.concat(chunks).toString()))));
}catch{res.writeHead(400);res.end('{}');}};}
function actor(e:ReturnType<typeof openUnitEngine>,memoir:string,batch?:string){
  const w=worker(e,memoir,batch),tools=workerTools(e,w.token,'report');
  const raw=async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;assert.ok(tool,name);
    const input=tool.prepareArguments?await tool.prepareArguments(args):args;
    return JSON.parse((await tool.execute(uuid(),input as any) as any).content[0].text);};
  return {w,call:(name:string,args:any)=>name==='read'?scriptedRead(raw,args):raw(name,args)};
}
const calibrationContext='The workshop preserves calibration observations to help volunteers interpret equipment records after a collaboration changes. This page distinguishes useful local knowledge from permission to read another memoir: a connection can end without making the testimony already retained here disappear. The observations below remain tied to their original context, and later readers should preserve their uncertainty instead of assuming that a network address supplies new evidence. Practical guidance can be repaired when its route becomes unavailable, while the useful meaning and historical sources remain available within their original audience.';
function publish(e:ReturnType<typeof openUnitEngine>,memoir:string,page:string,body:string){
  const w=worker(e,memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);
  e.draft(w.token,page,markdown('Index',calibrationContext+'\n\n'+body),uuid());
  e.publish(w.token,e.review(w.token,'Retain fictional calibration','Preserve the supplied fictional observation.',[],uuid()).token,uuid());
  e.tasks.finish(w.token,'success','Saved fictional calibration.',uuid());
}
function preserved(e:ReturnType<typeof openUnitEngine>){
  return ['page','revision','publication','source','review','review-snapshot-page','foreign-reference'].map(kind=>({kind,rows:e.store.list(kind)}));
}

for(const sameHost of [true,false])test(`offline deletion preserves recipient knowledge and reaches editor once: ${sameHost?'same host and source URL':'separate hosts and source URLs'}`,{timeout:120_000},async t=>{
  // This scenario checks lifecycle preservation, not wall-clock availability.
  // Deadline tests advance their own clocks; the real test timeout guards hangs.
  t.mock.method(performance,'now',()=>0);t.mock.timers.enable({apis:['setTimeout']});
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-deletion-acceptance-'))),hostA=join(root,'host-a'),hostB=join(root,'host-b');
  mkdirSync(hostA,{mode:0o700});mkdirSync(hostB,{mode:0o700});
  const source=join(hostA,'source'),destinationHost=sameHost?hostA:hostB,destination=join(destinationHost,'destination'),recipientDir=join(root,'alpha');
  const initial=createUnitEngine(source,'Beta','create-beta'),alpha=createUnitEngine(recipientDir,'Alpha','create-alpha'),gamma=createUnitEngine(join(destinationHost,'gamma'),'Gamma','create-gamma');
  let current:ReturnType<typeof openUnitEngine>|undefined=initial.engine,recipient:ReturnType<typeof openUnitEngine>|undefined=alpha.engine;
  const sourceServer=await listener(),destinationServer=sameHost?sourceServer:await listener(),alphaServer=await listener(),gammaServer=await listener();
  const clients:NonNullable<ReturnType<typeof loadClientConfiguration>['client']>[]=[];
  const traffic:{endpoint:string;authorization?:string;body:any}[]=[];
  const originalFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(input:any,init:any)=>{traffic.push({endpoint:String(input),authorization:init?.headers?.authorization,body:JSON.parse(String(init?.body))});return originalFetch(input,init);});
  try{
    const betaMember=current.createCredential(initial.unit.memoir,'Fictional Beta reader'),alphaOwner=recipient.createCredential(alpha.unit.memoir,'Fictional Alpha owner','owner'),gammaMember=gamma.engine.createCredential(gamma.unit.memoir,'Fictional Gamma reader');
    current.fund(initial.unit.memoir,100000,'fund-beta');recipient.fund(alpha.unit.memoir,100000,'fund-alpha');
    publish(current,initial.unit.memoir,initial.unit.ordinary.root,'The fictional calibration dial was blue in the first trial.');
    publish(current,initial.unit.memoir,initial.unit.ordinary.root,'The fictional calibration dial is blue, and its verified setting is seven.');
    const signing=key(),grant=grantDelegatedReading(current,initial.unit.memoir,alpha.unit.memoir,'alpha-key',publicSigningKey(signing));
    const gammaGrant=grantDelegatedReading(gamma.engine,gamma.unit.memoir,alpha.unit.memoir,'alpha-key',publicSigningKey(signing));
    const predecessor=bindUnitPlacementAuthority(source,{memoir:initial.unit.memoir,generation:1,privateKey:key()}),routes=join(root,'routes.sqlite');
    const identity={...predecessor,placement:inspectUnitHostReservation(source,initial.unit).placement.placement};
    registerUnitLifecycleRoute(routes,identity);
    reconcileUnitLifecycleRoutes(routes,[changeUnitAddress(source,{memoir:initial.unit.memoir,generation:1,sequence:1,endpoint:sourceServer.endpoint})]);
    const first={...identity,address:{endpoint:sourceServer.endpoint,sequence:1}};
    registerUnitLifecycleRecipient(routes,{source:initial.unit.memoir,recipient:alpha.unit.memoir});
    sourceServer.set(createCommandEndpoint(current,{delegated:{endpoint:sourceServer.endpoint,issuers:[]}}));
    gammaServer.set(createCommandEndpoint(gamma.engine,{delegated:{endpoint:gammaServer.endpoint,issuers:[]}}));
    save(join(root,'alpha-authority.json'),{format:'memoir-authority-1',memoir:alpha.unit.memoir,kid:'alpha-key',privateJwk:signing,routes:[
      {target:initial.unit.memoir,grant,name:'beta'},{target:gamma.unit.memoir,grant:gammaGrant,name:'gamma'}]});
    const readingPath=join(root,'reading.json');save(readingPath,{connections:[
      {from:alpha.unit.memoir,name:'beta',target:initial.unit.memoir,grant},
      {from:alpha.unit.memoir,name:'gamma',target:gamma.unit.memoir,grant:gammaGrant}],
      addresses:{[initial.unit.memoir]:{lifecycle:'routes.sqlite'},[gamma.unit.memoir]:gammaServer.endpoint},
      delegated:{endpoint:alphaServer.endpoint,issuers:[{authority:'alpha-authority.json'}]}});
    const oldReading=loadPrivateReadingConfiguration(readingPath,recipient),oldReadingBytes=JSON.stringify(oldReading);
    recipient.remoteReads=new RemoteWorkerReads(recipient,()=>oldReading.connections!,{privateStateRoot:recipientDir,configuration:()=>oldReading.delegated!});
    const reader=actor(recipient,alpha.unit.memoir),observed=await reader.call('read',{memoir:'beta',page:'index'});
    assert.match(observed.result.markdown,/verified setting is seven/);
    recipient.tasks.finish(reader.w.token,'success','Inspected the authorized fictional source.',uuid());
    const owner=recipient.contexts.open(alphaOwner.token,uuid());prepare(recipient,owner.token,owner.entry);prepare(recipient,owner.token,alpha.unit.ordinary.root);
    recipient.unsent.source(owner.token,alpha.unit.memoir,{title:'Fictional Beta observation before deletion',content:observed.result.markdown},uuid());
    recipient.unsent.add(owner.token,alpha.unit.memoir,{kind:'report',text:'Alpha retained the observed setting seven as evidence and keeps its own independent test procedure.'},uuid());
    const batch=recipient.unsent.send(owner.token,alpha.unit.memoir,uuid()).batches[0].batch;
    const writer=actor(recipient,alpha.unit.memoir,batch);
    await writer.call('read',{page:'index'});await writer.call('batch_read',{});await writer.call('read',{memoir:'beta',page:'index'});await writer.call('edit_prepare',{page:'index'});
    await writer.call('draft_write',{page:'index',markdown:markdown('Index',calibrationContext+'\n\nAlpha keeps its independent test procedure and the observed setting seven.\n\nFor the original calibration context, open → [[beta:index]].')});
    const review=await writer.call('publication_review',{summary:'Retain useful local procedure and source route',explanation:'The authorized source was read; the receiver owns its admitted evidence.',sources:[]});
    await writer.call('publication_commit',{token:review.token});
    recipient.batches.confirm(writer.w.token,{item:1,result:'saved',pages:[alpha.unit.ordinary.root]},uuid());
    recipient.tasks.finish(writer.w.token,'success','Preserved the fictional procedure and source evidence.',uuid());
    const before=preserved(recipient),siblingBefore=preserved(gamma.engine);
    const oldClientConfig=join(root,'old-client.json');save(oldClientConfig,{connections:[{name:'beta',identity:initial.unit.memoir,token:betaMember.token,lifecycle:'routes.sqlite'}]});
    const staleClient=loadClientConfiguration(oldClientConfig,false).client!;clients.push(staleClient);const staleContext=context(await staleClient.call({command:'startup'}));
    recipient.close();recipient=undefined;alphaServer.set(unavailable);
    current.close();current=undefined;sourceServer.set(unavailable);destinationServer.set(handover(destination));
    const successorKey=key(),reservation=reserveUnitHandoverDestination(destination,{memoir:initial.unit.memoir,operation:'move-beta',predecessor,
      successor:{generation:2,publicKey:publicSigningKey(successorKey),endpoint:destinationServer.endpoint},privateKey:successorKey});
    const pkg=await prepareUnitHandover(source,{memoir:initial.unit.memoir,generation:1,operation:'move-beta',successor:reservation.successor,processesStopped:true});
    stageUnitHandover(destination,pkg);const activated=await activateUnitHandover(destination,{memoir:initial.unit.memoir,operation:'move-beta',commitment:pkg.signed.document.commitment,processesStopped:true});
    retireUnitHandoverSource(source,activated.receipt);const movement=unitMovementNotice(destination);
    assert.throws(()=>deleteUnitIdentity(source,{memoir:initial.unit.memoir,generation:1,operation:'stale-delete',processesStopped:true}));
    const deletionInput={memoir:initial.unit.memoir,generation:2,operation:'delete-beta',processesStopped:true as const},mark=traffic.length;
    const deletion=deleteUnitIdentity(destination,deletionInput);
    assert.equal(traffic.length,mark,'source completion never contacts offline recipients');
    assert.throws(()=>openUnitEngine(destination));assert.deepEqual(preserved(gamma.engine),siblingBefore);
    const noticeBytes=JSON.stringify(deletion);
    for(const privateValue of [betaMember.token,alphaOwner.token,successorKey.d!,signing.d!,initial.unit.editor.scope,initial.unit.ordinary.root,root,'verified setting is seven','unit.sqlite'])assert.equal(noticeBytes.includes(privateValue),false,privateValue);
    assert.ok(Buffer.byteLength(noticeBytes)<4096);
    // The primitive commits logical deletion only. Physical removal below is
    // deliberate disposable-fixture work, not an installed erasure API claim.
    rmSync(destination,{recursive:true});assert.equal(existsSync(destination),false);
    assert.equal(JSON.stringify(unitDeletionNotice(destinationHost,{memoir:initial.unit.memoir,generation:2})),noticeBytes);
    assert.equal(JSON.stringify(deleteUnitIdentity(destination,deletionInput)),noticeBytes,'completed retry needs neither directory nor secret');
    destinationServer.set(unavailable);
    assert.deepEqual(resolveUnitLifecycleRoute(routes,initial.unit.memoir),first,'offline recipient has not inferred deletion');
    reconcileUnitLifecycleRoutes(routes,[movement,deletion]);
    assert.throws(()=>resolveUnitLifecycleRoute(routes,initial.unit.memoir),{code:'lifecycle_deleted'});
    const terminal=inspectUnitLifecycleRoute(routes,initial.unit.memoir);assert.equal((terminal as any).lifecycle,'deleted');assert.equal(terminal!.generation,3);
    reconcileUnitLifecycleRoutes(routes,[deletion,movement,deletion]);assert.deepEqual(inspectUnitLifecycleRoute(routes,initial.unit.memoir),terminal);
    recipient=openUnitEngine(recipientDir);assert.deepEqual(preserved(recipient),before);
    const delivered=deliverUnitLifecycleConcerns(routes,recipient);assert.equal(delivered.length,1);
    const message=delivered[0].message;assert.equal(recipient.store.get(message)!.data.kind,'lifecycle');assert.equal(recipient.store.get(message)!.data.replyRequired,true);
    assert.equal(recipient.editor.eligibility(alpha.unit.memoir).reason,'no_qualifying_activity','lifecycle intake preserves the ordinary cadence');
    assert.deepEqual(deliverUnitLifecycleConcerns(routes,recipient),[]);assert.deepEqual(preserved(recipient),before,'callback cannot rewrite current prose or retained history/evidence');
    assert.equal(JSON.stringify(oldReading),oldReadingBytes,'resolved pre-deletion configuration is immutable');
    const reading=loadPrivateReadingConfiguration(readingPath,recipient);
    recipient.remoteReads=new RemoteWorkerReads(recipient,()=>reading.connections!,{privateStateRoot:recipientDir,configuration:()=>reading.delegated!});
    const freshWorker=actor(recipient,alpha.unit.memoir),freshMark=traffic.length;
    await assert.rejects(()=>freshWorker.call('read',{memoir:'beta',page:'index'}),{code:'lifecycle_deleted'});
    assert.equal(traffic.length,freshMark,'known terminal source does no proof or credential request');
    assert.equal((await freshWorker.call('read',{memoir:'gamma',page:'index'})).result.status,'delivered','unrelated worker route remains usable');
    alphaServer.set(createCommandEndpoint(recipient,{delegated:reading.delegated}));
    const mixedClientConfig=join(root,'mixed-client.json');save(mixedClientConfig,{connections:[
      {name:'alpha',identity:alpha.unit.memoir,endpoint:alphaServer.endpoint,token:alphaOwner.token},
      {name:'beta',identity:initial.unit.memoir,token:betaMember.token,lifecycle:'routes.sqlite',startup:false},
      {name:'gamma',identity:gamma.unit.memoir,endpoint:gammaServer.endpoint,token:gammaMember.token,startup:false}]});
    const mixed=loadClientConfiguration(mixedClientConfig,false).client!;clients.push(mixed);const mixedStartup=await mixed.call({command:'startup'});
    assert.match(text(mixedStartup),/Startup partially complete/);assert.match(text(mixedStartup),/beta.*deleted/);assert.match(text(mixedStartup),/lifecycle_deleted/);
    const mixedMatch=/Context ID: (c-[a-z0-9]+)/.exec(text(mixedStartup));assert.ok(mixedMatch);const mixedContext=mixedMatch[1];
    const beforeDeletedRead=traffic.length,deletedRead=await mixed.call({command:'read',context:mixedContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(deletedRead.isError,true);assert.match(text(deletedRead),/lifecycle_deleted/);assert.equal(traffic.length,beforeDeletedRead,'known deleted loaded account cannot fall back to delegated access');
    assert.equal((await mixed.call({command:'read',context:mixedContext,arguments:{memoir:'gamma',page:'index'}})).isError,undefined);
    const inheritedClientConfig=join(root,'inherited-client.json');save(inheritedClientConfig,{connections:[{name:'alpha',identity:alpha.unit.memoir,endpoint:alphaServer.endpoint,token:alphaOwner.token}]});
    const inherited=loadClientConfiguration(inheritedClientConfig,false).client!;clients.push(inherited);const inheritedContext=context(await inherited.call({command:'startup'}));
    const inheritedMark=traffic.length,inheritedDenied=await inherited.call({command:'read',context:inheritedContext,arguments:{memoir:'beta',page:'index'}});
    assert.equal(inheritedDenied.isError,true);assert.match(text(inheritedDenied),/lifecycle_deleted/);
    assert.ok(traffic.slice(inheritedMark).every(x=>x.endpoint===alphaServer.endpoint),'issuer refuses terminal source without contacting that source');
    assert.equal((await inherited.call({command:'read',context:inheritedContext,arguments:{memoir:'gamma',page:'index'}})).isError,undefined,'unrelated inherited route stays usable');
    const staleMark=traffic.length;assert.equal((await staleClient.call({command:'read',context:staleContext,arguments:{memoir:'beta',page:'index'}})).isError,true);
    assert.equal(traffic.slice(staleMark).some(x=>x.authorization),false,'stale readers prove placement before releasing secrets');
    const ownerAgain=recipient.contexts.open(alphaOwner.token,uuid());prepare(recipient,ownerAgain.token,ownerAgain.entry);
    recipient.unsent.add(ownerAgain.token,alpha.unit.memoir,{kind:'message',text:'Consider the independent test procedure.'},uuid());recipient.unsent.send(ownerAgain.token,alpha.unit.memoir,uuid());
    const task=recipient.editor.launch(alpha.unit.memoir,{},uuid()).task!;assert.ok(task);
    const editor=recipient.tasks.start(task,uuid(),uuid());prepare(recipient,editor.token,editor.entry);for(const p of editor.required)prepare(recipient,editor.token,p);
    const editorTools=workerTools(recipient,editor.token,'editor');
    const editorCall=async(name:string,args:any)=>{const tool=editorTools.find(x=>x.name===name)!;assert.ok(tool);
      const input=tool.prepareArguments?await tool.prepareArguments(args):args;
      return JSON.parse((await tool.execute(uuid(),input) as any).content[0].text);};
    const inbox=(await editorCall('editor_inbox',{})).messages;
    const entry=inbox.find((x:any)=>/delet/i.test(x.line??''));assert.ok(entry,'actual rendered inbox identifies the deletion concern');
    const concern=await editorCall('editor_message_read',{message:entry.id});assert.match(concern.information,/delet/i);
    assert.match(concern.information,/beta/i,'editor receives the known source name, not only an opaque ID or unavailable placeholder');
    await editorCall('editor_conclude',{message:entry.id,text:'Retained knowledge and evidence remain useful; current navigation cleanup will follow ordinary commissioned work.'});
    const concluded=recipient.store.get(message);recipient.close();recipient=openUnitEngine(recipientDir);
    reconcileUnitLifecycleRoutes(routes,[movement,deletion]);registerUnitLifecycleRecipient(routes,{source:initial.unit.memoir,recipient:alpha.unit.memoir});
    assert.deepEqual(deliverUnitLifecycleConcerns(routes,recipient),[]);assert.deepEqual(recipient.store.get(message),concluded);
    assert.equal(recipient.store.list('message').filter(x=>x.data.kind==='lifecycle').length,1);
    // Later authorized Gamma reading can add its own inert reference. Every
    // pre-deletion page, revision and evidence record remains byte-for-byte in
    // its logical representation; new evidence is not forbidden by preservation.
    for(const group of before)for(const record of group.rows)assert.deepEqual(recipient.store.get(record.id),record);
  }finally{t.mock.timers.reset();for(const c of clients)c.close();current?.close();recipient?.close();gamma.engine.close();await sourceServer.close();await alphaServer.close();await gammaServer.close();if(!sameHost)await destinationServer.close();rmSync(root,{recursive:true,force:true});}
});
