/** One fictional operator story. Scripted publication is not model-quality evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {generateKeyPairSync,createHash,randomUUID} from 'node:crypto';
import {copyFileSync,chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {openUnitEngine} from '../src/unit.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {HttpCommandBackend} from '../src/command-http.ts';
import {LocalProcessing} from '../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor,type ScriptAction} from './fixtures/local-processing-script.ts';
import {preparedClientContext} from './client-startup.ts';
import {prepare as prepareReading} from './helpers.ts';
import {citations} from '../src/pages.ts';
const deliveryOpening='Delivery arrangements connect the workshop with the people bringing materials to it. A useful delivery instruction explains the time or place a driver needs, while keeping the original note available when someone needs to check its wording. A closing time and an entrance instruction answer different practical questions and can be supplied separately; neither implies that the other has changed. This record brings those instructions together for planning a visit, with each statement attributed to its own note. It also retains earlier versions so that a reader can distinguish the information available before an additional instruction arrived.';
const deadline='The fictional workshop accepts deliveries until 17:00.';
const entrance='Delivery drivers use the east entrance of the fictional workshop.';
const deliveryBody=(source:string)=>`${deliveryOpening}\n\n${deadline}[^note]\n\n[^note]: ${source}`;
const entranceBody=(source:string)=>`\n\n${entrance}[^entrance]\n\n[^entrance]: ${source}`;
function retainedHistory(e:ReturnType<typeof openUnitEngine>){
  return {revisions:e.store.list('revision'),order:e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all()};
}
function assertUsedHistory(e:ReturnType<typeof openUnitEngine>,page:string){
  const sources=e.store.list('source'),publications=e.store.list('publication');
  const first=sources.filter(s=>s.data.content===deadline),second=sources.filter(s=>s.data.content===entrance);
  assert.equal(first.length,1);assert.equal(second.length,1);assert.equal(publications.length,2);
  const bodies=[deliveryBody(first[0].id),deliveryBody(first[0].id)+entranceBody(second[0].id)];
  const versions=e.store.list('revision',{parent:page}).filter(r=>publications.some(p=>p.id===r.data.reason));
  assert.equal(versions.length,2,'both actual publications retain their own revision');
  assert.equal(new Set(versions.map(r=>r.data.page.revision)).size,2,'the retained versions have distinct content');
  assert.deepEqual(versions.map(r=>r.data.page.body).sort(),[...bodies].sort(),'history preserves exact earlier/current prose and source references');
  assert.equal(e.page(page).body,bodies[1],'current content includes both independently sourced instructions');
  const history=retainedHistory(e);
  for(const version of versions)assert.equal(history.order.filter(row=>row.revision===version.id&&row.page===page).length,1,'each retained version has one history-order entry');
  return history;
}
const text=(r:any)=>r.content.map((p:any)=>p.text??'').join('\n');
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const save=(p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{mode:0o600});
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function hashes(directory:string,prefix=''):Record<string,string>{
  return Object.fromEntries(readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(e=>{
    const name=prefix+e.name,path=join(directory,e.name);
    return e.isDirectory()?Object.entries(hashes(path,name+'/')):[[name,createHash('sha256').update(readFileSync(path)).digest('hex')]];
  }));
}
async function freePort(){
  const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const port=(s.address() as {port:number}).port;
  await new Promise<void>(r=>s.close(()=>r()));return port;
}
const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>!['MEMOIR_DELEGATED_CONFIGURATION','MEMOIR_UPDATE_CONFIGURATION','MEMOIR_FEEDBACK_CONFIGURATION','MEMOIR_REMOTE_WORKER_CONNECTIONS'].includes(k)));
type Running={child:ReturnType<typeof spawn>;output:()=>string;closed:Promise<{code:number|null;signal:NodeJS.Signals|null}>;stop:()=>Promise<{code:number|null;signal:NodeJS.Signals|null}>};

test('private CLI moves a used unit, retires only its old copy, and reconciles deletion once without losing receiving evidence',async t=>{
  const retained=process.env.MEMOIR_MOVEMENT_EVIDENCE_DIR;
  const root=mkdtempSync(join(realpathSync(retained??tmpdir()),'memoir-operator-movement-'));
  const events:unknown[]=[];const record=(v:unknown)=>{events.push(v);save(join(root,'commands.json'),events);};
  if(retained)console.error('Retained fictional movement story: '+root);
  const hostA=join(root,'host-a'),hostB=join(root,'host-b'),clientRoot=join(root,'client');
  for(const p of [hostA,hostB,clientRoot])mkdirSync(p,{mode:0o700});
  const source=join(hostA,'workshop'),destination=join(hostB,'workshop'),recipient=join(hostA,'research'),sibling=join(hostB,'unrelated');
  const routes=join(clientRoot,'routes.sqlite'),clients:NonNullable<ReturnType<typeof loadClientConfiguration>['client']>[]=[];
  const children:Running[]=[];
  const admin=(...args:string[])=>{
    const p=spawnSync(process.execPath,['--no-warnings','src/local-admin.ts',...args],{env:cleanEnv(),encoding:'utf8',timeout:120_000});
    record({command:args,status:p.status,signal:p.signal,stdout:p.stdout,stderr:p.stderr});
    assert.equal(p.error,undefined);assert.equal(p.signal,null,p.stderr);assert.equal(p.status,0,p.stderr);
    return JSON.parse(p.stdout);
  };
  const loseCommittedOutput=(...args:string[])=>{
    const p=spawnSync(process.execPath,['--no-warnings','--import','./test/fixtures/unit-movement-lost-output.ts','src/local-admin.ts',...args],{env:cleanEnv(),encoding:'utf8',timeout:120_000});
    record({interruption:'SIGKILL at first stdout result write',command:args,status:p.status,signal:p.signal,stdout:p.stdout,stderr:p.stderr});
    assert.equal(p.error,undefined);assert.equal(p.signal,'SIGKILL',p.stderr);assert.equal(p.stdout,'');
  };
  const request=(name:string,value:unknown)=>{const p=join(root,name+'.json');save(p,value);return p;};
  async function start(script:string,args:string[],ready:RegExp,extra:Record<string,string>={}):Promise<Running>{
    const child=spawn(process.execPath,['--no-warnings',script,...args],{env:{...cleanEnv(),...extra},stdio:['ignore','pipe','pipe']});
    let output='';let exited=false;
    child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
    const closed=once(child,'exit').then(([code,signal])=>{exited=true;record({process:script,pid:child.pid,code,signal,output});return {code,signal};});
    const readyPromise=new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Readiness deadline: '+output)),60_000);
      const check=()=>{if(ready.test(output)){clearTimeout(timer);resolve();}};
      child.stdout.on('data',check);child.stderr.on('data',check);
      child.once('error',e=>{clearTimeout(timer);reject(e);});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Exited before readiness: '+output));});
    });
    const p={child,output:()=>output,closed,async stop(){
      if(!exited)child.kill('SIGTERM');
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{const result=await Promise.race([closed,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Cessation not observed: '+output)),120_000);})]);
        assert.deepEqual(result,{code:0,signal:null});return result;
      }finally{clearTimeout(timer);}
    }};
    children.push(p);await readyPromise;record({process:script,pid:child.pid,ready:true});return p;
  }
  function load(entry:unknown,name:string){
    const p=request(name,{connections:[entry]}),client=loadClientConfiguration(p,false).client!;assert.ok(client);clients.push(client);return client;
  }
  async function observation(client:NonNullable<ReturnType<typeof loadClientConfiguration>['client']>,alias:string){
    const context=await preparedClientContext(client,[alias]);
    const result=await client.call({command:'read',context,arguments:{memoir:alias,page:'index'}});
    assert.equal(result.isError,undefined,text(result));assert.match(text(result),/deliveries until 17:00/);
    assert.equal((await client.call({command:'read',context,arguments:{memoir:alias+'-editor-memory',page:'index'}})).isError,true);
    return context;
  }
  try{
    // The destination is reached only at a public-style path-prefix address. Its
    // operator routes that prefix first to the responder, then to the reader.
    // The proxy is a separate process: synchronous CLI children block this one.
    const sourcePort=await freePort(),destinationPort=await freePort(),responderPort=await freePort(),upstream=join(root,'front-upstream');
    const front=await start('test/fixtures/path-proxy.ts',['workshop',upstream],/path proxy listening at/);
    const route=(port:number)=>writeFileSync(upstream,String(port),{mode:0o600});
    const sourceEndpoint=`http://127.0.0.1:${sourcePort}/v1/commands`,destinationEndpoint=/listening at (\S+)/.exec(front.output())![1],responderListen=`http://127.0.0.1:${responderPort}/v1/commands`;
    const created=admin('unit-create',source,'workshop',request('create',{name:'Fictional workshop',account:'Fictional owner',endpoint:sourceEndpoint}));
    const research=admin('unit-create',recipient,'research',request('research',{name:'Fictional research',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'}));
    admin('unit-create',sibling,'unrelated',request('sibling',{name:'Fictional unrelated memoir',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'}));
    const siblingBefore=hashes(sibling);
    const grant={operation:'grant',memoir:created.memoir,name:'Fictional participant',scope:null,endpoint:sourceEndpoint,connection:'workshop'};
    const first=admin('unit-access',source,'participant',request('grant',grant)),firstEntry=read(first.connection);
    const replaced=admin('unit-access',source,'replacement',request('replace',{operation:'replace',credential:first.credential,scope:null,endpoint:sourceEndpoint,connection:'workshop'})),entry=read(replaced.connection);
    const revoked=admin('unit-access',source,'revoked-participant',request('grant-revoked',{...grant,name:'Revoked fictional participant'}));
    const revokedEntry=read(revoked.connection);
    admin('unit-access',source,'revoke',request('revoke',{operation:'revoke',credential:revoked.credential}));
    const authority=admin('unit-bind',source,request('bind',{memoir:created.memoir,generation:1,privateKey:key()}));
    const sourceUnit=read(join(source,'unit.json'));
    // The pin is identity only; the placement key separately signs its address.
    const identity={...authority,placement:inspectUnitHostReservation(source,sourceUnit).placement.placement};
    admin('unit-route-pin',routes,request('pin',identity));
    const sourceAddress=admin('unit-address',source,request('address',{memoir:created.memoir,generation:1,sequence:1,endpoint:sourceEndpoint}));
    assert.deepEqual(admin('unit-address-notice',source),sourceAddress);
    admin('unit-reconcile',routes,request('address-notices',[sourceAddress]));
    const initialRoute={...identity,address:{endpoint:sourceEndpoint,sequence:1}};
    assert.deepEqual(admin('unit-route',routes,created.memoir),initialRoute);
    admin('unit-recipient',routes,request('recipient',{source:created.memoir,recipient:research.memoir}));
    const reader=await start('src/memory-service.ts',['--unit',source,String(sourcePort)],/listening on 127\.0\.0\.1/);
    const client=load(entry,'contributor'),context=await preparedClientContext(client,['workshop']);
    for(const [command,args] of [
      ['source',{memoir:'workshop',title:'Fictional signed delivery note',excerpt:deadline}],
      ['contribute',{memoir:'workshop',text:'Remember that the fictional workshop accepts deliveries until 17:00.',sources:[1]}],
      ['send',{memoir:'workshop'}],
    ] as const){const r=await client.call({command,context,arguments:args});assert.equal(r.isError,undefined,text(r));}
    admin('unit-fund',source,'100000','initial-funding');
    const hostState=join(root,'resource.sqlite');admin('host-resource',hostState,fixtureConfig.resource,'available');
    const execute=scriptedExecutor({buildActions:(e,task)=>{
      const work=e.store.get(task)!;if(work.data.role!=='report')return;
      const batch=e.store.get(work.data.batch)!,sources:string[]=batch.data.sources,index=e.store.unit!.ordinary.root;
      const notes=sources.filter(source=>[deadline,entrance].includes(e.store.get(source)!.data.content));
      assert.equal(notes.length,1,'one supplied original note accompanies the report testimony');
      const original=e.store.get(notes[0])!.data.content;
      const body=original===deadline?deliveryBody(notes[0]):e.page(index).body+entranceBody(notes[0]);
      const retainedSources=[...new Set([...sources,...citations(body).values()])];
      const call=(name:string,args:any):ScriptAction=>()=>({name,arguments:args});
      const result=(c:any,name:string)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
      return [call('read',{page:index}),call('batch_read',{}),...retainedSources.map(source=>call('source_read',{source})),call('edit_prepare',{page:index}),
        call('draft_write',{page:index,markdown:`---\nrequires: []\n---\n# Index\n\n${body}`}),
        call('publication_review',{summary:'Save delivery instruction',explanation:'Keep the delivery time followed by the independently supplied entrance instruction, retaining each original note.',sources:retainedSources}),
        c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
        ...batch.data.items.map((i:any)=>call('item_confirm',{item:i.item,result:'saved',pages:[index]})),
        call('task_finish',{outcome:'success',completion:'Saved the fictional delivery instruction with its original note.'})];
    }});
    async function publish(directory:string){
      const processing=new LocalProcessing(directory,fixtureConfig,execute,{unitHostState:hostState});
      try{const summary=await processing.drain();record({scriptedPublication:summary});assert.deepEqual(summary.errors,[]);assert.equal(summary.reason,'drained');assert.ok(summary.calls>0);}
      finally{await processing.close();}
    }
    await publish(source);
    for(const [command,args] of [
      ['source',{memoir:'workshop',title:'Fictional entrance note',excerpt:entrance}],
      ['contribute',{memoir:'workshop',text:'Remember the entrance instruction alongside the unchanged delivery deadline.',sources:[2]}],
      ['send',{memoir:'workshop'}],
    ] as const){const r=await client.call({command,context,arguments:args});assert.equal(r.isError,undefined,text(r));}
    await publish(source);
    await observation(load(entry,'published-reader'),'workshop');
    await assert.rejects(()=>new HttpCommandBackend(sourceEndpoint,firstEntry.token).contract());
    await assert.rejects(()=>new HttpCommandBackend(sourceEndpoint,revokedEntry.token).contract());
    const unit=openUnitEngine(source);let before:any;
    try{before={page:unit.page(created.index),sources:unit.store.list('source'),publications:unit.store.list('publication'),history:assertUsedHistory(unit,created.index)};assert.ok(before.publications.length);}
    finally{unit.close();}
    // The recipient legitimately retains its own source, independent of later origin availability.
    admin('unit-fund',recipient,'100000','receiving-funding');
    for(const original of [deadline,entrance]){
      const receiving=openUnitEngine(recipient);try{
        const owner=receiving.contexts.open(read(research.connection).token,randomUUID());prepareReading(receiving,owner.token,owner.entry);
        receiving.unsent.source(owner.token,research.memoir,{title:'Fictional observed delivery instruction',content:original},randomUUID());
        receiving.unsent.add(owner.token,research.memoir,{kind:'report',text:'Remember the fictional observed delivery instruction.'},randomUUID());
        receiving.unsent.send(owner.token,research.memoir,randomUUID());
      }finally{receiving.close();}
      await publish(recipient);
    }
    const received=openUnitEngine(recipient);let receivedEvidence:any;
    try{receivedEvidence={page:received.page(research.index),sources:received.store.list('source'),publications:received.store.list('publication'),tasks:received.store.list('task'),history:assertUsedHistory(received,research.index)};}
    finally{received.close();}
    const recipientBefore=hashes(recipient);
    // Start the real processor entry with its resource paused: no provider dispatch or credentials.
    admin('host-resource',hostState,fixtureConfig.resource,'paused');
    const config=request('processing',{...fixtureConfig,runtime:resolve('runtime.json'),privateStateRoot:join(root,'absent-provider-state'),limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null}});
    const processor=await start('src/local-process.ts',['watch','--unit',source,config,'--host-state',hostState],/"processing":"ready"/);
    assert.equal(existsSync(join(source,'processing-owner.json')),true);
    const processorExit=await processor.stop(),readerExit=await reader.stop();
    assert.equal(existsSync(join(source,'processing-owner.json')),false);
    record({cessation:{reader:readerExit,processor:processorExit,scope:'only these two foreground fixture children',boundedStopGuarantee:false}});
    await assert.rejects(()=>fetch(sourceEndpoint,{method:'POST',signal:AbortSignal.timeout(1000)}));
    const successorKey=key();
    const reserved=admin('unit-reserve',destination,request('reserve',{memoir:created.memoir,operation:'move-workshop',predecessor:authority,successor:{generation:2,publicKey:publicSigningKey(successorKey),endpoint:destinationEndpoint},privateKey:successorKey}));
    const responder=await start('src/unit-handover-service.ts',[destination,responderListen],/listening/);route(responderPort);
    const prepare=request('prepare',{memoir:created.memoir,generation:1,operation:'move-workshop',successor:reserved.successor,processesStopped:true});
    loseCommittedOutput('unit-prepare',source,prepare);assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    const retainedPackage=read(join(source,'handover','prepared.json'));
    const pkg=admin('unit-prepare',source,prepare);assert.deepEqual(pkg,retainedPackage);
    assert.deepEqual(admin('unit-prepare',source,prepare),pkg,'exact retry preserves its already committed package after output interruption');
    const packageFile=request('package',pkg),transport=join(root,'private-transport');
    mkdirSync(transport,{mode:0o700});
    for(const file of pkg.signed.document.files){
      const target=join(transport,file.path);if(file.path.startsWith('durable/'))mkdirSync(dirname(target),{mode:0o700,recursive:true});
      copyFileSync(join(pkg.directory,file.path),target);chmodSync(target,0o600);
    }
    assert.deepEqual(hashes(transport),hashes(pkg.directory),'operator copies exact manifested private files to a new local path');
    assert.equal(admin('unit-stage',destination,packageFile,transport).state,'staged');
    assert.equal(existsSync(join(destination,'unit.json')),false);assert.throws(()=>openUnitEngine(destination));
    assert.equal(admin('unit-verify',packageFile).proof.phase,'staged');
    // A responder restart does not manufacture activation; exact staged evidence survives.
    await responder.stop();const restartedResponder=await start('src/unit-handover-service.ts',[destination,responderListen],/listening/);
    assert.equal(admin('unit-stage',destination,packageFile,transport).state,'staged');
    const activationRequest=request('activate',{memoir:created.memoir,operation:'move-workshop',commitment:pkg.signed.document.commitment,processesStopped:true});
    loseCommittedOutput('unit-activate',destination,activationRequest);
    const retainedReceipt=inspectUnitHostReservation(destination,read(join(destination,'unit.json'))).activation!.receipt;
    const committed=openUnitEngine(destination);committed.fund(created.memoir,2,'after-output-interruption');committed.close();
    const activated=admin('unit-activate',destination,activationRequest);assert.equal(activated.state,'active');assert.equal(activated.generation,2);assert.deepEqual(activated.receipt,retainedReceipt);
    const receipt=request('activation-receipt',activated.receipt);
    assert.equal(admin('unit-retire',source,receipt).state,'retired');assert.equal(admin('unit-retire',source,receipt).state,'retired');
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    const movement=admin('unit-movement-notice',destination);
    assert.deepEqual(admin('unit-route',routes,created.memoir),initialRoute,'offline recipient did not infer a move');
    assert.deepEqual(hashes(recipient),recipientBefore,'movement touches no receiving content');assert.deepEqual(hashes(sibling),siblingBefore);
    admin('unit-reconcile',routes,request('movement-notices',[movement,movement]));
    await restartedResponder.stop();route(destinationPort);
    const readingConfig=request('destination-reading',{delegated:{endpoint:destinationEndpoint,issuers:[]}});
    const destinationReader=await start('src/memory-service.ts',['--unit',destination,String(destinationPort)],/listening on 127\.0\.0\.1/,{MEMOIR_DELEGATED_CONFIGURATION:readingConfig});
    // The movement notice carried the successor's initial public address.
    assert.deepEqual(admin('unit-route',routes,created.memoir).address,{endpoint:destinationEndpoint,sequence:0});
    const {endpoint:_,...movedEntry}=entry;const moved=load({...movedEntry,identity:created.memoir,lifecycle:routes},'moved-reader');
    await observation(moved,'workshop');
    assert.equal(new URL(destinationEndpoint).pathname,'/m/workshop/v1/commands','the moved reader is reached through its path-prefix public address');
    await assert.rejects(()=>new HttpCommandBackend(destinationEndpoint,firstEntry.token).contract());
    await assert.rejects(()=>new HttpCommandBackend(destinationEndpoint,revokedEntry.token).contract());
    const active=openUnitEngine(destination);try{
      assert.deepEqual(active.page(created.index),before.page);assert.deepEqual(active.store.list('source'),before.sources);assert.deepEqual(active.store.list('publication'),before.publications);
      assert.deepEqual(assertUsedHistory(active,created.index),before.history,'movement preserves exact retained revision records and history order');
      active.fund(created.memoir,3,'after-activation');
      const records=active.store.db.prepare('SELECT * FROM records ORDER BY id').all();
      assert.deepEqual(admin('unit-activate',destination,activationRequest),activated);assert.deepEqual(active.store.db.prepare('SELECT * FROM records ORDER BY id').all(),records,'activation replay keeps later writes');
    }finally{active.close();}
    await destinationReader.stop();
    const deletionRequest=request('delete',{memoir:created.memoir,generation:2,operation:'delete-workshop',processesStopped:true});
    const deleted=admin('unit-delete',destination,deletionRequest);assert.deepEqual(admin('unit-delete',destination,deletionRequest),deleted);
    const deletionExport=admin('unit-deletion-notice',hostB,request('delete-selector',{memoir:created.memoir,generation:2}));assert.deepEqual(deletionExport,deleted);
    assert.equal(existsSync(join(destination,'unit.sqlite')),true,'logical deletion retains content');assert.throws(()=>openUnitEngine(destination),{code:'unit_fenced'});
    const notices=request('terminal-notices',[movement,deleted,movement,deleted]);admin('unit-reconcile',routes,notices);
    const terminal=admin('unit-route',routes,created.memoir);assert.equal(terminal.lifecycle,'deleted');
    assert.deepEqual(hashes(recipient),recipientBefore,'route reconciliation edits no receiving content');
    const delivery=admin('unit-deliver',recipient,routes);assert.equal(delivery.length,1);assert.deepEqual(admin('unit-deliver',recipient,routes),[]);
    admin('unit-reconcile',routes,notices);assert.deepEqual(admin('unit-deliver',recipient,routes),[]);
    const ending=openUnitEngine(recipient);try{
      assert.equal(ending.store.list('message').filter(r=>r.data.kind==='lifecycle').length,1);
      const concern=ending.store.list('message').find(r=>r.data.kind==='lifecycle')!;
      assert.equal(concern.data.recipient,`editor:${research.memoir}`);
      assert.deepEqual(ending.store.db.prepare("SELECT audience FROM events WHERE subject=? AND type='message_delivered'").all(concern.id).map(r=>r.audience),['private']);
      assert.deepEqual(ending.store.list('task'),receivedEvidence.tasks,'editor concern delivery starts no inference');
      assert.deepEqual(ending.page(research.index),receivedEvidence.page);assert.deepEqual(ending.store.list('source'),receivedEvidence.sources);assert.deepEqual(ending.store.list('publication'),receivedEvidence.publications);
      assert.deepEqual(assertUsedHistory(ending,research.index),receivedEvidence.history,'terminal lifecycle delivery preserves both recipient revisions and their order');
      assert.ok(ending.store.list('source').some(r=>r.data.content==='The fictional workshop accepts deliveries until 17:00.'));
    }finally{ending.close();}
    assert.deepEqual(hashes(sibling),siblingBefore);const unrelated=openUnitEngine(sibling);unrelated.close();
    record({result:'pass',scope:'fictional source commands, actual foreground children, scripted writer, in-process path-prefix proxy; no installed service, TLS, model or remote transport acceptance'});
  }finally{
    for(const c of clients)c.close();
    // A test hang guard is not a product stop guarantee. Retain any failure before cleanup.
    for(const p of children)if(p.child.exitCode===null&&p.child.signalCode===null){
      try{await p.stop();}catch(e){record({cleanupFailure:String(e)});p.child.kill('SIGKILL');await p.closed;}
    }
    if(!retained)rmSync(root,{recursive:true,force:true});
  }
});
