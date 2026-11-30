import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,readdirSync,statSync,realpathSync,mkdirSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer,type Server} from 'node:http';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {storedRow} from '../src/content.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,verifyStagedUnitHandover} from '../src/unit-handover.ts';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {runWorker,markdown} from './helpers.ts';
import {row} from '../src/store.ts';

const key=()=>crypto.randomUUID();
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
async function startClient(client:MemoirClient){
 const first=await client.call({command:'startup'}),initial=text(first);
 assert.equal(first.isError,undefined,initial);
 const context=/Context ID: (c-[a-z0-9]+)/.exec(initial)?.[1];assert.ok(context,initial);
 const result=initial.endsWith('Startup partially complete. Failed selections remain unavailable; prepared memoirs remain usable.')
   ?await client.call({command:'startup',context}):first;
 assert.equal(result.isError,undefined,text(result));assert.match(text(result),/Startup complete\.$/,text(result));
 return context;
}
const json=(r:any)=>{assert.equal(r.isError,undefined,text(r));return JSON.parse(text(r));};
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
async function serve(e:ReturnType<typeof openUnitEngine>){
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  return {server,endpoint:`http://127.0.0.1:${(server.address() as any).port}/v1/commands`};
}
const simulation:Model<Api>={id:'v04-fictional-writer',name:'Scripted v0.4 acceptance',api:'openai-responses',provider:'simulation',
  baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
type Action={name:string;arguments:any};
type Step=(previous:any)=>Action;
/** The model replacement chooses one tool at a time from actual delivered results.
 * No provider is contacted, and no test code writes the published knowledge. */
function scripted(steps:Step[],observed:Action[]):StreamFn {
  let step=0,serial=0;
  return (_model,c)=>{
    const last=c.messages.findLast((m:any)=>m.role==='toolResult') as any;
    const previous=last?JSON.parse(last.content[0].text):undefined;
    if(previous?.error)throw new Error(`Scripted actor received ${JSON.stringify(previous)}`);
    const action=steps[step++]?.(previous);assert.ok(action,'The worker must finish before exhausting its script');observed.push(action);
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`v04-${++serial}`,name:action.name,arguments:action.arguments}],
      api:'openai-responses',provider:'simulation',model:simulation.id,
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  };
}
const call=(name:string,args:any):Step=>()=>({name,arguments:args});
const calibration='The calibration dial is blue. The fictional workshop records that observation so later volunteers can distinguish the calibration instrument from the red pressure gauge on the same bench. The dial colour identifies the instrument; it does not establish that a measurement is accurate or that the equipment is safe to operate. The calibration log gives no inspection date, measured tolerance or approval for use. A future equipment check therefore needs the actual calibration reading and its date alongside this identification note. Keep those missing facts explicit when explaining what the workshop knows.';
// Frozen handover artifacts are inspected as bytes, never opened for test SQL.
function artifactBytes(directory:string) {
  return Object.fromEntries(readdirSync(directory).sort().map(name=>[name,readFileSync(join(directory,name))]));
}
function inspectionCopy(directory:string,target:string) {
  mkdirSync(target,{mode:0o700});
  const names=['unit.sqlite','unit.sqlite-wal','unit.sqlite-shm'].filter(name=>existsSync(join(directory,name)));
  for(const name of names)copyFileSync(join(directory,name),join(target,name));
  assert.deepEqual(readdirSync(target).sort(),names.sort());
  for(const name of names)assert.deepEqual(readFileSync(join(target,name)),readFileSync(join(directory,name)));
  return join(target,'unit.sqlite');
}


const signingKey=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function snapshot(db:DatabaseSync) {
  const result:Record<string,unknown[]>={};
  for(const row of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()) {
    const name=String(row.name);assert.match(name,/^[a-z_]+$/);
    result[name]=db.prepare(`SELECT * FROM ${name}`).all().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return result;
}
async function receiver(root:string,memoir:string,source:string) {
  const destination=join(root,'destination'),seen:any[]=[];
  let corruptProof=false;
  const predecessor=bindUnitPlacementAuthority(source,{memoir,generation:1,privateKey:signingKey()});
  const server=createServer(async(req,res)=>{
    try {
      const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const challenge=JSON.parse(Buffer.concat(chunks).toString());seen.push({headers:req.headers,challenge});
      const proof=answerUnitHandoverChallenge(destination,challenge);
      res.setHeader('content-type','application/json');res.end(JSON.stringify(corruptProof?{...proof,nonce:'0'.repeat(64)}:proof));
    }catch{res.statusCode=400;res.end('{}');}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/m/handover/v1/commands`,privateKey=signingKey();
  let successor={generation:2,publicKey:publicSigningKey(privateKey),endpoint,placement:''};
  const reservation={memoir,operation:'fictional-move',predecessor,successor,privateKey};
  try{successor=reserveUnitHandoverDestination(destination,{...reservation,successor:{generation:2,publicKey:successor.publicKey,endpoint}}).successor;}catch(error){await close(server);throw error;}
  return {destination,seen,server,reservation,input:{memoir,generation:1,operation:reservation.operation,successor,processesStopped:true as const},corrupt:()=>{corruptProof=true;}};
}

test('independent handover preserves actual HTTP contribution, durable publication, private evidence and revocation exactly',async()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-adversarial-')),source=join(root,'source');
  const a=createUnitEngine(source,'Workshop',key()),e=a.engine;
  attachFixtureResources(e,join(root,'resources.sqlite'));e.setResource('simulation',true);e.configureInternalExecution(a.unit.memoir,'simulation');
  const sibling=createUnitEngine(join(root,'sibling'),'Unrelated C',key());
  const owner=e.createCredential(a.unit.memoir,'Fictional owner','owner'),member=e.createCredential(a.unit.memoir,'Fictional participant');
  const retired=e.createCredential(a.unit.memoir,'Fictional revoked participant');
  const privateText='Fictional private editor deliberation. '.repeat(50);
  // Deliberately seeded private evidence tests byte/audience preservation, not an editor model judgment.
  e.store.put(row('source','private-evidence',a.unit.editor.scope,{content:privateText},'editor'));
  e.store.event(a.unit.editor.scope,'editor','private','private-evidence','fixture_evidence',{text:privateText},e.now());
  const service=await serve(e);let readerServer:Server|undefined=service.server;
  let destination:Awaited<ReturnType<typeof receiver>>|undefined,closed=false;
  const client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(service.endpoint,member.token)}]);
  try {
    const c=await startClient(client);
    json(await client.call({command:'source',context:c,arguments:{memoir:'workshop',title:'Fictional calibration log',excerpt:calibration}}));
    json(await client.call({command:'contribute',context:c,arguments:{memoir:'workshop',text:'Remember the fictional calibration log’s instrument identification and the stated limits of that evidence for future checks.',sources:[1]}}));
    json(await client.call({command:'send',context:c,arguments:{memoir:'workshop'}}));
    const batch=e.store.list('batch',{memoir:a.unit.memoir,state:'pending'})[0];assert.ok(batch);
    e.fund(a.unit.memoir,100000,key());const task=e.tasks.launchBatch(batch.id,key());
    let sourceHandle='';const observed:Action[]=[];
    const steps:Step[]=[call('read',{page:'index'}),call('batch_read',{}),previous=>{
      const body=JSON.parse(previous.text);sourceHandle=body.sources.find((s:any)=>s.title==='Fictional calibration log').source;
      return {name:'source_read',arguments:{source:sourceHandle}};
    },call('edit_prepare',{page:'index'}),()=>({name:'draft_write',arguments:{page:'index',markdown:markdown('Index',`According to the fictional calibration log, ${calibration[0].toLowerCase()+calibration.slice(1)}[^dial]\n\n[^dial]: ${sourceHandle} Fictional calibration log.`)}}),
    call('read',{page:'system:publish'}),()=>({name:'publication_review',arguments:{summary:'Save calibration',explanation:'Retain the exact supplied evidence.',sources:[sourceHandle]}}),
    previous=>({name:'publication_commit',arguments:{token:previous.token}}),call('item_confirm',{item:1,result:'saved',pages:['index']}),
    call('task_finish',{outcome:'success',completion:'Saved the fictional observation with evidence.'})];
    const result=await runWorker(e,task.task,{model:simulation,thinkingLevel:'medium',stream:scripted(steps,observed),maxCalls:30,contextCeiling:100000,charge:()=>1});
    assert.equal(result.state,'finished');assert.equal(e.store.list('publication').length,1);
    assert.ok(e.store.db.prepare('SELECT 1 FROM history_order LIMIT 1').get());
    assert.ok(e.store.list('model-input').length>0);
    assert.equal(e.store.get(batch.id)!.state,'replied');
    assert.equal(e.store.list('publication',{parent:task.task}).length,1);
    assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='reply'").get(task.task)!.n,1);
    assert.deepEqual(observed.map(action=>action.name),['read','batch_read','source_read','edit_prepare','draft_write','read','publication_review','publication_commit','item_confirm','task_finish']);
    const admitted=e.store.list('source').find(r=>r.data.description==='Fictional calibration log')!;
    assert.ok(admitted);assert.equal(admitted.memoir,a.unit.memoir);assert.equal(admitted.actor,member.credential);assert.equal(admitted.data.content,calibration);
    assert.equal(e.store.get(a.unit.ordinary.root)!.data.body,`According to the fictional calibration log, ${calibration[0].toLowerCase()+calibration.slice(1)}[^dial]\n\n[^dial]: ${admitted.id} Fictional calibration log.`);
    assert.deepEqual(readdirSync(join(source,'durable')),[],'terminal worker cleanup leaves its permanent inputs and history in the unit');
    const privateRead=await client.call({command:'read',context:c,arguments:{memoir:'workshop-editor-memory',page:'index'}});
    assert.equal(privateRead.isError,true);assert.doesNotMatch(text(privateRead),/Fictional private editor/);
    const replacement=e.replaceCredentialSecret(member.credential,null);e.revokeCredential(retired.credential);
    assert.throws(()=>e.connectionAccess(member.token));assert.throws(()=>e.connectionAccess(retired.token));
    assert.equal(e.connectionAccess(replacement.token).permission,'ordinary');assert.equal(e.connectionAccess(owner.token).permission,'owner');
    const before=snapshot(e.store.db),siblingBefore=snapshot(sibling.engine.store.db);
    await close(readerServer);readerServer=undefined;client.close();e.close();closed=true;
    destination=await receiver(root,a.unit.memoir,source);
    const pkg=await prepareUnitHandover(source,destination.input);
    assert.equal(destination.seen.length,1);
    const wire=JSON.stringify(destination.seen);
    for(const secret of [privateText,owner.token,member.token,replacement.token,retired.token,'The calibration dial is blue.'])assert.equal(wire.includes(secret),false);
    assert.equal(destination.seen[0].headers.authorization,undefined);
    assert.equal(destination.seen[0].challenge.signed.document.format,'memoir-handover-offer-1');
    assert.deepEqual(pkg.signed.document.files.map(f=>f.path).sort(),['creation','unit.sqlite'],'completed workers remove runtime DBs; retained runner paths are history');
    const packageBytes=artifactBytes(pkg.directory);
    assert.deepEqual([...packageBytes['unit.sqlite'].subarray(18,20)],[1,1],'VACUUM snapshot uses rollback-journal format, not WAL');
    assert.equal(stageUnitHandover(destination.destination,pkg).state,'staged');
    const received=join(destination.destination,'handover-in','received'),receivedBytes=artifactBytes(received);
    assert.deepEqual(receivedBytes,packageBytes);
    const db=new DatabaseSync(inspectionCopy(received,join(root,'inspection')),{readOnly:true});
    try {
      const after=snapshot(db);
      // The one deliberate source mutation is the authoritative fence. No history, credential, grant or evidence rewrite.
      after.config=after.config.filter((r:any)=>r.key!=='unit-placement');before.config=before.config.filter((r:any)=>r.key!=='unit-placement');
      assert.deepEqual(after,before);
      assert.equal(JSON.parse(String(db.prepare("SELECT value FROM config WHERE key='unit-placement'").get()!.value)).lifecycle,'fenced');
      const privateRow=storedRow(db,db.prepare("SELECT * FROM records WHERE id='private-evidence'").get()!);
      assert.equal(privateRow.memoir,a.unit.editor.scope);assert.equal(privateRow.data.content,privateText);
      const runner=storedRow(db,db.prepare("SELECT * FROM records WHERE kind='runner' LIMIT 1").get()!);
      assert.ok(runner.data.durable.file.startsWith(source),'historical absolute source path remains exact; no resume claim');
    }finally{db.close();}
    assert.deepEqual(artifactBytes(received),receivedBytes,'test SQL inspection leaves the original family untouched');
    assert.deepEqual(readFileSync(join(received,'unit.sqlite')),readFileSync(join(pkg.directory,'unit.sqlite')));
    for(const f of pkg.signed.document.files)assert.equal(statSync(join(received,f.path)).mode&0o077,0);
    assert.equal(statSync(received).mode&0o077,0);assert.equal(existsSync(join(received,'unit.json')),false);
    assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});assert.throws(()=>openUnitEngine(received));
    assert.equal((await verifyStagedUnitHandover(pkg)).proof.phase,'staged');
    assert.equal((await verifyStagedUnitHandover(pkg)).proof.phase,'staged');
    assert.deepEqual(artifactBytes(received),receivedBytes,'fresh product validation preserves every received artifact byte and inventory');
    assert.deepEqual(artifactBytes(pkg.directory),packageBytes,'staging and proof preserve the original signed package');
    assert.deepEqual(snapshot(sibling.engine.store.db),siblingBefore,'handover does not mutate unrelated C');
    sibling.engine.fund(sibling.unit.memoir,1,key());
    // Reopening verification uses actual artifacts each request, not a cached success receipt.
    writeFileSync(join(received,'creation'),'tampered',{mode:0o600});
    await assert.rejects(verifyStagedUnitHandover(pkg));
  } finally {client.close();if(readerServer)await close(readerServer);if(destination)await close(destination.server);if(!closed)e.close();sibling.engine.close();rmSync(root,{recursive:true,force:true});}
});

test('independent rejected destination proof receives no private package and leaves no received artifacts',async()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-rejection-')),source=join(root,'source');
  const a=createUnitEngine(source,'Fictional source',key()),secret=a.engine.createCredential(a.unit.memoir,'Fictional member');a.engine.close();
  const f=await receiver(root,a.unit.memoir,source);f.corrupt();
  try {
    const before=readdirSync(f.destination);
    await assert.rejects(prepareUnitHandover(source,f.input),/handover_destination_proof/);
    assert.deepEqual(readdirSync(f.destination),before);
    assert.equal(existsSync(join(source,'handover','prepared.json')),false);
    assert.equal(readdirSync(join(source,'handover')).some(x=>x.startsWith('snapshot-')),false);
    assert.equal(JSON.stringify(f.seen).includes(secret.token),false);
    const reopened=openUnitEngine(source);reopened.close();
  }finally{await close(f.server);rmSync(root,{recursive:true,force:true});}
});

test('independent reservation retry preserves an interrupted unpublished sibling directory',async()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-reservation-gap-')),source=join(root,'source');
  const a=createUnitEngine(source,'Fictional source',key());a.engine.close();
  const f=await receiver(root,a.unit.memoir,source);
  try {
    // Host reservation committed, but private reservation-key delivery was interrupted.
    const incoming=join(f.destination,'handover-in');rmSync(join(incoming,'reservation.json'));
    assert.deepEqual(readdirSync(incoming),[]);
    const recovered=reserveUnitHandoverDestination(f.destination,{...f.reservation,successor:{generation:2,publicKey:f.reservation.successor.publicKey,endpoint:f.reservation.successor.endpoint}});
    assert.equal(recovered.operation,f.input.operation);
    assert.equal(recovered.memoir,a.unit.memoir);assert.equal(recovered.successor.placement,f.input.successor.placement);
  }finally{await close(f.server);rmSync(root,{recursive:true,force:true});}
});

test('independent prepared receipt interruption retains prior snapshot and retries same final commitment',async()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-prepared-gap-')),source=join(root,'source');
  const a=createUnitEngine(source,'Fictional source',key());a.engine.close();
  const f=await receiver(root,a.unit.memoir,source);
  try {
    const first=await prepareUnitHandover(source,f.input),retained=readFileSync(join(first.directory,'unit.sqlite'));
    // Simulate a fully built snapshot whose prepared receipt was not published.
    rmSync(join(source,'handover','prepared.json'));
    const second=await prepareUnitHandover(source,f.input);
    assert.equal(second.signed.document.commitment,first.signed.document.commitment);
    assert.deepEqual(second.signed.document.files,first.signed.document.files);
    assert.deepEqual(readFileSync(join(first.directory,'unit.sqlite')),retained);
    assert.equal(stageUnitHandover(f.destination,second).state,'staged');
    assert.equal((await verifyStagedUnitHandover(second)).proof.phase,'staged');
  }finally{await close(f.server);rmSync(root,{recursive:true,force:true});}
});
