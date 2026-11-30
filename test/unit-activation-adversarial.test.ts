import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,cpSync,chmodSync,renameSync,readFileSync,writeFileSync,existsSync,realpathSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer,type Server} from 'node:http';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {createUnitEngine,openUnitEngine,createUnitService,UnitCatalog,fenceUnitSource,unitHostDirectory} from '../src/unit.ts';
import {Engine} from '../src/engine/core.ts';
import {Store,row} from '../src/store.ts';
import {storedRow} from '../src/content.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend,type CommandBackend} from '../src/memoir-client.ts';
import {clientTimeouts} from '../src/client-deadline.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,
  stageUnitHandover,activateUnitHandover,retireUnitHandoverSource,type UnitPlacementTrust,type UnitHandoverPackage} from '../src/unit-handover.ts';
import {runWorker,markdown} from './helpers.ts';
import {preparedClientContext} from './client-startup.ts';

const op=()=>crypto.randomUUID();
const signingKey=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const okay=(r:any)=>{assert.equal(r.isError,undefined,text(r));return r;};
const context=(r:any)=>{const found=/Context ID: (c-[a-z0-9]+)/.exec(text(okay(r)));assert.ok(found,text(r));return found[1];};
const preparedContext=(client:MemoirClient)=>preparedClientContext(client,['workshop']);
function snapshot(db:DatabaseSync){
  const out:Record<string,unknown[]>={};
  for(const r of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()){
    const name=String(r.name);assert.match(name,/^[a-z_]+$/);
    out[name]=db.prepare(`SELECT * FROM ${name}`).all().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return out;
}
function contents(path:string){const db=new DatabaseSync(join(path,'unit.sqlite'),{readOnly:true});try{return snapshot(db);}finally{db.close();}}
function withoutPlacement(value:ReturnType<typeof snapshot>){
  const copy=structuredClone(value);copy.config=copy.config.filter((r:any)=>r.key!=='unit-placement');return copy;
}
function privateCopy(source:string,target:string){cpSync(source,target,{recursive:true});chmodSync(target,0o700);}
async function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-activation-independent-'));
  const hostA=join(root,'host-a'),hostB=join(root,'host-b');mkdirSync(hostA,{mode:0o700});mkdirSync(hostB,{mode:0o700});
  const source=join(hostA,'source'),a=createUnitEngine(source,'Workshop',op());
  attachFixtureResources(a.engine,join(hostA,'resources.sqlite'));a.engine.setResource('simulation',true);a.engine.configureInternalExecution(a.unit.memoir,'simulation');
  const sibling=createUnitEngine(join(hostB,'sibling'),'Unrelated C',op());
  const owner=a.engine.createCredential(a.unit.memoir,'Fictional owner','owner');
  const member=a.engine.createCredential(a.unit.memoir,'Fictional member');
  const revoked=a.engine.createCredential(a.unit.memoir,'Fictional revoked');
  const privateText='Fictional private editor evidence retained under its own audience. '.repeat(30);
  a.engine.store.put(row('source','private-evidence',a.unit.editor.scope,{content:privateText},'editor'));
  a.engine.store.event(a.unit.editor.scope,'editor','private','private-evidence','fixture_evidence',{text:privateText},a.engine.now());
  const replacement=a.engine.replaceCredentialSecret(member.credential,null);a.engine.revokeCredential(revoked.credential);
  let sourceClosed=false;
  const servers:Server[]=[],requests:any[]=[];
  async function reserve(directory:string,predecessor:UnitPlacementTrust,operation:string){
    const privateKey=signingKey();
    const server=createServer(async(req,res)=>{
      try{
        const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
        const challenge=JSON.parse(Buffer.concat(chunks).toString());requests.push({headers:req.headers,challenge});
        const result=answerUnitHandoverChallenge(directory,challenge);res.setHeader('content-type','application/json');res.end(JSON.stringify(result));
      }catch{res.statusCode=400;res.end('{}');}
    });server.listen(0,'127.0.0.1');await once(server,'listening');servers.push(server);
    const endpoint=`http://127.0.0.1:${(server.address() as any).port}/m/handover/v1/commands`;
    const reservation=reserveUnitHandoverDestination(directory,{memoir:predecessor.memoir,operation,predecessor,
      successor:{generation:predecessor.generation+1,publicKey:publicSigningKey(privateKey),endpoint},privateKey});
    return {directory,privateKey,reservation,input:{memoir:predecessor.memoir,generation:predecessor.generation,operation,successor:reservation.successor,processesStopped:true as const}};
  }
  async function initial(destination=join(hostB,'workshop')){
    if(!sourceClosed){a.engine.close();sourceClosed=true;}
    const predecessor=bindUnitPlacementAuthority(source,{memoir:a.unit.memoir,generation:1,privateKey:signingKey()});
    const receiver=await reserve(destination,predecessor,op());
    const pkg=await prepareUnitHandover(source,receiver.input);stageUnitHandover(destination,pkg);
    return {receiver,pkg};
  }
  return {root,hostA,hostB,source,a,sibling,owner,member,revoked,replacement,privateText,requests,reserve,initial,
    close:async()=>{if(!sourceClosed)a.engine.close();sibling.engine.close();for(const server of servers)await close(server);rmSync(root,{recursive:true,force:true});}};
}
const activate=(directory:string,pkg:UnitHandoverPackage)=>activateUnitHandover(directory,{memoir:pkg.signed.document.memoir,
  operation:pkg.signed.document.operation,commitment:pkg.signed.document.commitment,processesStopped:true});

const simulation:Model<Api>={id:'independent-move-writer',name:'Scripted handover acceptance',api:'openai-responses',provider:'simulation',
  baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
type Action={name:string;arguments:any};
type Step=(previous:any)=>Action;
const call=(name:string,args:any):Step=>()=>({name,arguments:args});
function scripted(steps:Step[]):StreamFn{
  let next=0;
  return (_model,c)=>{
    const last=c.messages.findLast((m:any)=>m.role==='toolResult') as any,previous=last?JSON.parse(last.content[0].text):undefined;
    if(previous?.error)throw Error(JSON.stringify(previous));
    const action=steps[next++]?.(previous);assert.ok(action,'script must finish through actual tools');
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`move-${next}`,name:action.name,arguments:action.arguments}],
      api:'openai-responses',provider:'simulation',model:simulation.id,
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  };
}
const calibration='The fictional calibration log records a blue dial. The workshop uses that observation to distinguish the calibration instrument from the red pressure gauge on the same bench. Its colour identifies the instrument; it does not establish that a measurement is accurate or that the equipment is safe to operate. The log gives no inspection date, measured tolerance or approval for use. A future equipment check therefore needs the actual calibration reading and its date alongside this identification note. Those missing facts remain unconfirmed, so moving this memory to another host must not turn the colour observation into a safety assurance.';
async function publish(f:Awaited<ReturnType<typeof fixture>>){
  const e=f.a.engine,server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,f.replacement.token)}]);
  try{
    const c=await preparedContext(client);
    okay(await client.call({command:'source',context:c,arguments:{memoir:'workshop',title:'Fictional calibration',excerpt:calibration}}));
    okay(await client.call({command:'contribute',context:c,arguments:{memoir:'workshop',text:'Remember the calibration log’s instrument identification and its stated evidence limitations for future checks.',sources:[1]}}));
    okay(await client.call({command:'send',context:c,arguments:{memoir:'workshop'}}));
    const batch=e.store.list('batch',{memoir:f.a.unit.memoir,state:'pending'})[0];assert.ok(batch);
    e.fund(f.a.unit.memoir,100000,op());const task=e.tasks.launchBatch(batch.id,op());let source='';
    const steps:Step[]=[call('read',{page:'index'}),call('batch_read',{}),previous=>{
      source=JSON.parse(previous.text).sources.find((s:any)=>s.title==='Fictional calibration').source;
      return {name:'source_read',arguments:{source}};
    },call('edit_prepare',{page:'index'}),()=>({name:'draft_write',arguments:{page:'index',markdown:markdown('Index',`${calibration}[^dial]\n\n[^dial]: ${source} Fictional calibration.`)}}),
    call('read',{page:'system:publish'}),()=>({name:'publication_review',arguments:{summary:'Record calibration',explanation:'Preserve the supplied evidence.',sources:[source]}}),
    previous=>({name:'publication_commit',arguments:{token:previous.token}}),call('item_confirm',{item:1,result:'saved',pages:['index']}),
    call('task_finish',{outcome:'success',completion:'Recorded the fictional calibration with its evidence.'})];
    const result=await runWorker(e,task.task,{model:simulation,thinkingLevel:'medium',stream:scripted(steps),maxCalls:30,contextCeiling:100000,charge:()=>1});
    assert.equal(result.state,'finished');assert.equal(e.store.list('publication').length,1);assert.ok(e.store.list('runner').length);
    assert.equal(e.store.get(batch.id)!.state,'replied');assert.equal(e.store.list('publication',{parent:task.task}).length,1);
    assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='reply'").get(task.task)!.n,1);
    const admitted=e.store.list('source').find(r=>r.data.description==='Fictional calibration')!;
    assert.ok(admitted);assert.equal(admitted.memoir,f.a.unit.memoir);assert.equal(admitted.actor,f.member.credential);assert.equal(admitted.data.content,calibration);
    assert.equal(e.store.get(f.a.unit.ordinary.root)!.data.body,`${calibration}[^dial]\n\n[^dial]: ${admitted.id} Fictional calibration.`);
    assert.ok(e.store.list('model-input').length);assert.deepEqual(readdirSync(join(f.source,'durable')),[]);

  }finally{client.close();await close(server);}
}

test('activation fixture completes a timed-out startup in the same context before one contribution',{timeout:60_000},async t=>{
 for(const phase of ['contract','index']){
  const f=await fixture(),server=createMemoryService(f.a.engine);server.listen(0,'127.0.0.1');await once(server,'listening');
  const http=new HttpCommandBackend(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,f.replacement.token);
  let now=0,first=true;const operations:string[]=[],starts:{context?:string;result:any}[]=[];
  t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});
  const delay=()=>{first=false;now+=clientTimeouts.startupConnectionMs+1;};
  const backend:CommandBackend={contract:async signal=>{
    const result=await http.contract(signal);if(first&&phase==='contract')delay();return result;
  },command:async(request,signal)=>{
    operations.push(request.input.command);const result=await http.command(request,signal);
    if(first&&phase==='index'&&request.input.command==='startup'&&request.input.arguments?.indexes!==false)delay();return result;
  }};
  const client=new MemoirClient([{name:'workshop',backend}]),original=client.call.bind(client);
  t.mock.method(client,'call',async(input:Parameters<MemoirClient['call']>[0])=>{const result=await original(input);if(input.command==='startup')starts.push({context:input.context,result});return result;});
  try{
    const c=await preparedContext(client);assert.equal(starts.length,phase==='contract'?2:3);assert.equal(starts[0].context,undefined);
    for(const start of starts){assert.equal(context(start.result),c);if(start!==starts[0])assert.equal(start.context,c);}
    assert.match(text(starts[0].result),/connection_timeout/);assert.match(text(starts[0].result),/Startup partially complete/);
    assert.doesNotMatch(text(starts[0].result),/# workshop \/ index/);assert.doesNotMatch(text(starts.at(-1)!.result),/Startup partially complete/);
    if(phase==='contract')assert.match(text(starts[1].result),/# workshop \/ index/);
    else{assert.match(text(starts[1].result),/# workshop \/ index/);assert.match(text(starts[1].result),/Startup partially complete/);assert.doesNotMatch(text(starts[2].result),/# workshop \/ index/,'completed startup need not duplicate an already delivered index');}
    okay(await client.call({command:'source',context:c,arguments:{memoir:'workshop',title:'Fictional calibration',excerpt:'The fictional calibration dial is blue.'}}));
    assert.equal(operations.filter(operation=>operation==='source').length,1,'contribution is sent once after prepared startup');
  }finally{client.close();t.mock.timers.reset();t.mock.restoreAll();await close(server);await f.close();}
 }
});

test('independent activated move preserves produced history, private evidence, credentials and actual sibling host placement',{timeout:120_000},async()=>{
  const f=await fixture();let e:ReturnType<typeof openUnitEngine>|undefined;
  try{
    await publish(f);const before=contents(f.source),siblingBefore=snapshot(f.sibling.engine.store.db);
    const {receiver,pkg}=await f.initial();
    const result=await activate(receiver.directory,pkg);assert.equal(result.state,'active');assert.equal(result.unit.memoir,f.a.unit.memoir);assert.equal(result.unit.generation,2);
    assert.deepEqual(withoutPlacement(contents(receiver.directory)),withoutPlacement(before));
    e=new UnitCatalog(f.hostB).open(f.a.unit.memoir);
    assert.equal(e.connectionAccess(f.owner.token).permission,'owner');assert.equal(e.connectionAccess(f.replacement.token).permission,'ordinary');
    assert.throws(()=>e!.connectionAccess(f.member.token));assert.throws(()=>e!.connectionAccess(f.revoked.token));
    const privateRow=e.store.get('private-evidence')!;assert.equal(privateRow.memoir,f.a.unit.editor.scope);assert.equal(privateRow.data.content,f.privateText);
    assert.ok(e.store.list('runner')[0].data.durable.file.startsWith(f.source),'old runtime path stays exact history');
    const service=createMemoryService(e);service.listen(0,'127.0.0.1');await once(service,'listening');
    const reader=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(`http://127.0.0.1:${(service.address() as any).port}/v1/commands`,f.replacement.token)}]);
    try{
      const fresh=await preparedContext(reader);
      const ordinary=okay(await reader.call({command:'read',context:fresh,arguments:{memoir:'workshop',page:'index'}}));
      assert.match(text(ordinary),/blue dial/);assert.ok(text(ordinary).includes(calibration),'fresh HTTP reader receives the exact observation and its limitations');
      const privateRead=await reader.call({command:'read',context:fresh,arguments:{memoir:'workshop-editor-memory',page:'index'}});
      assert.equal(privateRead.isError,true);assert.doesNotMatch(text(privateRead),/Fictional private editor evidence/);
    }finally{reader.close();await close(service);}
    assert.equal(e.store.list('incident').length,0);assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    assert.deepEqual(snapshot(f.sibling.engine.store.db),siblingBefore);f.sibling.engine.fund(f.sibling.unit.memoir,1,op());
    const wire=JSON.stringify(f.requests);for(const secret of [f.owner.token,f.member.token,f.revoked.token,f.replacement.token,f.privateText])assert.equal(wire.includes(secret),false);
    assert.ok(f.requests.every(r=>r.headers.authorization===undefined));
    assert.equal(retireUnitHandoverSource(f.source,result.receipt).state,'retired');
    e.fund(f.a.unit.memoir,1,op());assert.equal(e.store.list('incident').length,0);
  }finally{e?.close();await f.close();}
});

test('independent activation retry preserves later writes and secret changes and cannot release a newer fence',async()=>{
  const f=await fixture();let e:ReturnType<typeof openUnitEngine>|undefined;
  try{
    const {receiver,pkg}=await f.initial(),first=await activate(receiver.directory,pkg);assert.equal(first.state,'active');
    e=openUnitEngine(receiver.directory);e.fund(f.a.unit.memoir,17,op());const newest=e.replaceCredentialSecret(f.replacement.credential,null);
    const before=snapshot(e.store.db);const repeated=await activate(receiver.directory,pkg);assert.equal(repeated.state,'active');assert.deepEqual(repeated.receipt,first.receipt);
    assert.deepEqual(snapshot(e.store.db),before);assert.throws(()=>e!.connectionAccess(f.replacement.token));assert.equal(e.connectionAccess(newest.token).permission,'ordinary');
    fenceUnitSource(receiver.directory,{memoir:f.a.unit.memoir,generation:2,operation:'newer-move'});
    const held=await activate(receiver.directory,pkg);assert.ok(['held','superseded'].includes(held.state));
    assert.throws(()=>e!.fund(f.a.unit.memoir,1,op()),{code:'unit_fenced'});assert.throws(()=>openUnitEngine(receiver.directory),{code:'unit_fenced'});
  }finally{e?.close();await f.close();}
});

test('independent copied reservation, successor key and stage cannot activate at another host or path',async()=>{
  const f=await fixture();
  try{
    const {receiver,pkg}=await f.initial();const copied=join(f.hostA,'copied-destination');privateCopy(receiver.directory,copied);
    await assert.rejects(activate(copied,pkg));assert.throws(()=>openUnitEngine(copied));
    assert.equal((await activate(receiver.directory,pkg)).state,'active');
    const activeCopy=join(f.hostB,'copied-active');privateCopy(receiver.directory,activeCopy);
    assert.throws(()=>openUnitEngine(activeCopy),{code:'unit_fenced'});
    assert.throws(()=>new Engine(join(activeCopy,'unit.sqlite'),undefined,{unit:JSON.parse(readFileSync(join(activeCopy,'unit.json'),'utf8'))}),{code:'unit_fenced'});
    assert.throws(()=>new Store(join(activeCopy,'unit.sqlite'),{unit:JSON.parse(readFileSync(join(activeCopy,'unit.json'),'utf8'))}),{code:'unit_fenced'});
    await assert.rejects(activate(activeCopy,pkg));
  }finally{await f.close();}
});

test('independent repeated move returns to the prior host without reusing its retired authority or rewriting settled runner history',{timeout:120_000},async()=>{
  const f=await fixture();let current:ReturnType<typeof openUnitEngine>|undefined;
  try{
    await publish(f);const before=contents(f.source),{receiver,pkg}=await f.initial(),active=await activate(receiver.directory,pkg);retireUnitHandoverSource(f.source,active.receipt);
    const target=join(f.hostA,'returned-workshop'),next=await f.reserve(target,{memoir:f.a.unit.memoir,generation:2,publicKey:receiver.reservation.successor.publicKey},op());
    const second=await prepareUnitHandover(receiver.directory,next.input);stageUnitHandover(target,second);
    const returned=await activate(target,second);assert.equal(returned.state,'active');assert.equal(returned.unit.generation,3);
    assert.equal(retireUnitHandoverSource(receiver.directory,returned.receipt).state,'retired');
    current=new UnitCatalog(f.hostA).open(f.a.unit.memoir);assert.equal(current.store.unit!.generation,3);
    assert.deepEqual(withoutPlacement(snapshot(current.store.db)),withoutPlacement(before),'repeated movement preserves every produced ordinary/private record');
    assert.equal(current.connectionAccess(f.owner.token).permission,'owner');assert.equal(current.connectionAccess(f.replacement.token).permission,'ordinary');
    assert.throws(()=>current!.connectionAccess(f.member.token));assert.throws(()=>current!.connectionAccess(f.revoked.token));
    current.fund(f.a.unit.memoir,1,op());
    assert.ok(current.store.list('runner')[0].data.durable.file.startsWith(f.source));
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});assert.throws(()=>openUnitEngine(receiver.directory),{code:'unit_fenced'});
    const stale=await activate(receiver.directory,pkg);assert.ok(['held','superseded'].includes(stale.state));
    const reopened=new UnitCatalog(f.hostA).open(f.a.unit.memoir);assert.equal(reopened.store.unit!.generation,3);reopened.close();
  }finally{current?.close();await f.close();}
});

test('independent same-host move changes the catalog route while preserving the old hold',async()=>{
  const f=await fixture();let current:ReturnType<typeof openUnitEngine>|undefined;
  try{
    const target=join(f.hostA,'next-workshop'),{pkg}=await f.initial(target),active=await activate(target,pkg);
    assert.equal(active.state,'active');retireUnitHandoverSource(f.source,active.receipt);
    current=new UnitCatalog(f.hostA).open(f.a.unit.memoir);assert.equal(current.store.unit!.generation,2);current.fund(f.a.unit.memoir,1,op());
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    const changed=structuredClone(active.receipt);(changed as any).document.operation='different-operation';
    assert.throws(()=>retireUnitHandoverSource(f.source,changed));assert.equal(retireUnitHandoverSource(f.source,active.receipt).state,'retired');
  }finally{current?.close();await f.close();}
});


test('independent completed activation cannot reconstruct missing host authority from retained incoming files',async()=>{
  const f=await fixture();
  try{
    const {receiver,pkg}=await f.initial();assert.equal((await activate(receiver.directory,pkg)).state,'active');
    const before=contents(receiver.directory),host=unitHostDirectory(receiver.directory);renameSync(host,host+'.retained');
    assert.throws(()=>openUnitEngine(receiver.directory),{code:'unit_fenced'});
    let result:Awaited<ReturnType<typeof activate>>|undefined;
    try{result=await activate(receiver.directory,pkg);}catch{/* A refusal is the expected alternative to an explicit held result. */}
    if(result)assert.notEqual(result.state,'active');
    assert.equal(existsSync(host),false,'a completed retry must not initialize replacement host authority');
    assert.deepEqual(contents(receiver.directory),before,'failed admission preserves all unit data');
  }finally{await f.close();}
});

test('independent activation does not require an unrelated sibling content directory',async()=>{
  const f=await fixture();let e:ReturnType<typeof openUnitEngine>|undefined;
  const sibling=join(f.hostB,'sibling'),offline=sibling+'.offline';
  try{
    const {receiver,pkg}=await f.initial();renameSync(sibling,offline);
    assert.equal((await activate(receiver.directory,pkg)).state,'active');
    e=new UnitCatalog(f.hostB).open(f.a.unit.memoir);e.fund(f.a.unit.memoir,1,op());
    assert.equal(existsSync(sibling),false,'activation cannot rebuild a missing sibling');
  }finally{e?.close();if(existsSync(offline))renameSync(offline,sibling);await f.close();}
});


test('independent interrupted working-file delivery leaves no writer and exact activation finishes the same installation',async t=>{
  const f=await fixture();let e:ReturnType<typeof openUnitEngine>|undefined;
  const original=fs.renameSync;let restore:()=>void=()=>{};
  try{
    const {receiver,pkg}=await f.initial();let injected=false;
    const patched=t.mock.method(fs,'renameSync',function(from:fs.PathLike,to:fs.PathLike){
      if(String(to)===join(receiver.directory,'unit.sqlite')&&!injected){injected=true;throw Error('fictional partial activation delivery');}
      return original(from,to);
    });syncBuiltinESMExports();restore=()=>{patched.mock.restore();syncBuiltinESMExports();};
    await assert.rejects(activate(receiver.directory,pkg),/fictional partial activation delivery/);assert.equal(injected,true);restore();
    assert.equal(existsSync(join(receiver.directory,'creation')),true,'earlier working-file delivery really happened');
    assert.equal(existsSync(join(receiver.directory,'unit.json')),true,'descriptor delivery alone must not admit a writer');
    assert.equal(existsSync(join(receiver.directory,'unit.sqlite')),false);
    assert.throws(()=>openUnitEngine(receiver.directory));assert.throws(()=>createUnitService(receiver.directory));assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    const active=await activate(receiver.directory,pkg);assert.equal(active.state,'active');
    e=openUnitEngine(receiver.directory);assert.equal(e.connectionAccess(f.replacement.token).permission,'ordinary');
    assert.throws(()=>e!.connectionAccess(f.member.token));assert.throws(()=>e!.connectionAccess(f.revoked.token));
    e.fund(f.a.unit.memoir,1,op());assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
  }finally{restore();e?.close();await f.close();}
});

for(const point of ['before','after'] as const)test(`independent ${point} host activation COMMIT failure preserves atomic admission and later writes`,async t=>{
  const f=await fixture();let e:ReturnType<typeof openUnitEngine>|undefined;
  let restore:()=>void=()=>{};
  try{
    const {receiver,pkg}=await f.initial(),catalog=join(unitHostDirectory(receiver.directory),'catalog.sqlite'),original=DatabaseSync.prototype.exec;
    let injected=false;
    const patched=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      const selected=sql==='COMMIT'&&!injected&&this.prepare('PRAGMA database_list').all().some(r=>r.file===catalog);
      const activation=selected&&this.prepare("SELECT 1 FROM operations WHERE memoir=? AND generation=2 AND kind='activated'").get(f.a.unit.memoir);
      if(activation){
        assert.ok(this.prepare('SELECT 1 FROM heads WHERE memoir=? AND generation=2').get(f.a.unit.memoir),'receipt and head exist inside the same pending transaction');
        injected=true;
        if(point==='after')original.call(this,sql);
        throw Error(`fictional ${point} activation commit response`);
      }
      return original.call(this,sql);
    });restore=()=>patched.mock.restore();
    await assert.rejects(activate(receiver.directory,pkg),new RegExp(`fictional ${point} activation commit response`));assert.equal(injected,true);restore();
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    const inspection=new DatabaseSync(catalog,{readOnly:true});
    try{
      assert.equal(Boolean(inspection.prepare("SELECT 1 FROM operations WHERE memoir=? AND generation=2 AND kind='activated'").get(f.a.unit.memoir)),point==='after');
      assert.equal(Boolean(inspection.prepare('SELECT 1 FROM heads WHERE memoir=? AND generation=2').get(f.a.unit.memoir)),point==='after');
    }finally{inspection.close();}
    if(point==='before'){
      assert.throws(()=>openUnitEngine(receiver.directory));assert.throws(()=>createUnitService(receiver.directory));
      assert.equal((await activate(receiver.directory,pkg)).state,'active');
    }
    e=openUnitEngine(receiver.directory);e.fund(f.a.unit.memoir,23,op());const latest=e.replaceCredentialSecret(f.replacement.credential,null);
    const afterWrite=snapshot(e.store.db);const retry=await activate(receiver.directory,pkg);assert.equal(retry.state,'active');
    assert.deepEqual(snapshot(e.store.db),afterWrite);assert.equal(e.connectionAccess(latest.token).permission,'ordinary');
    assert.throws(()=>e!.connectionAccess(f.replacement.token));assert.throws(()=>e!.connectionAccess(f.revoked.token));
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
  }finally{restore();e?.close();await f.close();}
});
