/** Independent operator-path acceptance. All data and credentials are fictional. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,renameSync,rmSync,readdirSync,statSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {createLocalUnit} from '../src/unit-creation.ts';
import {createUnitEngine,openUnitEngine,unitHostDirectory,holdUnitForRestore} from '../src/unit.ts';
import {validateClientConfiguration} from '../src/client-config.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {deleteUnitIdentity,unitDeletionNotice} from '../src/unit-deletion.ts';
import {fixtureTeaching,worker,prepare,markdown} from './helpers.ts';

const key=()=>crypto.randomUUID();
const request={name:'Fictional operator name sentinel',account:'Fictional owner name sentinel',endpoint:'http://127.0.0.1:9/v1/commands'};
const options={systemPages:fixtureTeaching};
function root(t:test.TestContext){const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-create-acceptance-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
function snapshot(db:DatabaseSync){
  const result:Record<string,unknown[]>={};
  for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()){
    assert.match(String(name),/^[a-z_]+$/);result[String(name)]=db.prepare(`SELECT * FROM ${name}`).all().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return result;
}
function fileText(path:string):string{return readdirSync(path,{withFileTypes:true}).map(p=>p.isDirectory()?fileText(join(path,p.name)):readFileSync(join(path,p.name)).toString()).join('\n');}
function connection(path:string){return JSON.parse(readFileSync(path,'utf8')) as {token:string;identity:string;name:string;endpoint:string;startup:boolean};}
function install(directory:string){return createLocalUnit(directory,'workshop',request,options);}

test('delivered owner connection is canonical, private and usable; host catalog contains no private inputs',t=>{
  const directory=join(root(t),'workshop'),r=install(directory),c=connection(r.connection!);
  assert.equal(r.state,'complete');assert.equal(r.configuration,'not_installed_by_this_operation');assert.equal(r.service,'not_started_by_this_operation');assert.equal(r.funding,'unchanged');assert.equal(r.providers,'unchanged');
  assert.doesNotThrow(()=>validateClientConfiguration({connections:[c]},false));assert.equal(c.identity,r.memoir);
  assert.equal(statSync(r.connection!).mode&0o077,0);assert.equal(statSync(directory).mode&0o077,0);
  assert.equal(JSON.stringify(r).includes(c.token),false,'operator result exposes the path, never the secret');
  const host=fileText(unitHostDirectory(directory));
  for(const value of [request.name,request.account,c.token,...fixtureTeaching.map(p=>p.body)])assert.equal(host.includes(value),false,'content-free catalog');
  const e=openUnitEngine(directory);try{
    assert.equal(e.connectionAccess(c.token).permission,'owner');assert.equal(e.connectionAccess(c.token).account,r.account);
    const bridge=new MemoryBridge(e,c.token,false,Infinity,'workshop');
    const started=bridge.call('startup',{},'fresh-installed-reader',key());assert.equal(started.isError,undefined);
    assert.equal(e.store.list('memoir').filter(m=>['guidance','writing'].includes(m.data.kind)).length,0);
    assert.equal(e.store.list('account').filter(a=>a.data.owner).length,1);assert.equal(e.internalExecution.size,0);assert.equal(e.store.list('resource').length,0);assert.equal(e.store.get(`budget:${r.memoir}`)!.data.balance,0);
  }finally{e.close();}
});

test('completed factory replay preserves later publication, funding and all exact logical records',t=>{
  const directory=join(root(t),'factory'),name='Fictional workshop factory',operation='factory';
  const first=createUnitEngine(directory,name,operation,options),e=first.engine;
  e.createAccount(first.unit.memoir,'Owner',true);e.fund(first.unit.memoir,100000,key());
  const w=worker(e,first.unit.memoir);prepare(e,w.token,first.unit.ordinary.root);e.prepareEdit(w.token,first.unit.ordinary.root);
  e.draft(w.token,first.unit.ordinary.root,markdown('Index','This fictional workshop preserves calibration knowledge for future readers who need to understand how the team assesses its instruments. The index explains what the workshop records, where evidence belongs and how a reader can distinguish an observed result from an interpretation. Calibration observations retain their uncertainty and identify the conditions in which they were made. Later contributions can refine those accounts while preserving the original support. The workshop keeps operational records separate from curated understanding so that a new reader can follow the reasoning without reconstructing every past task.'),key());
  e.publish(w.token,e.review(w.token,'Workshop orientation','Clarify the workshop purpose.',[],key()).token,key());e.tasks.finish(w.token,'success','Published the orientation.',key());
  e.fund(first.unit.memoir,17,key());const before=snapshot(e.store.db);e.close();
  const replay=createUnitEngine(directory,name,operation,options);try{assert.deepEqual(replay.unit,first.unit);assert.deepEqual(snapshot(replay.engine.store.db),before);}finally{replay.engine.close();}
});

for(const change of ['replace','revoke'] as const)test(`completed owner delivery replay never reverses ${change}`,t=>{
  const directory=join(root(t),'workshop'),r=install(directory),bytes=readFileSync(r.connection!),old=connection(r.connection!),e=openUnitEngine(directory);
  let replacement:string|undefined;
  try{if(change==='replace')replacement=e.replaceCredentialSecret(r.account!,null).token;else e.revokeCredential(r.account!);
    const before=snapshot(e.store.db),again=install(directory);assert.equal(again.state,'superseded');assert.equal(again.connection,undefined);
    assert.deepEqual(readFileSync(r.connection!),bytes);assert.deepEqual(snapshot(e.store.db),before);assert.throws(()=>e.connectionAccess(old.token));
    if(replacement)assert.equal(e.connectionAccess(replacement).account,r.account);
  }finally{e.close();}
});

test('invalid request leaves no installation and changed bound inputs never overwrite committed bytes',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',{...request,endpoint:'https://example.invalid/wrong'},options));assert.equal(existsSync(directory),false);
  const r=install(directory),before=readFileSync(r.connection!),manifest=readFileSync(join(directory,'installation.json'));
  for(const input of [{...request,name:'Different'},{...request,account:'Different'},{...request,endpoint:'http://127.0.0.1:10/v1/commands'}])assert.throws(()=>createLocalUnit(directory,'workshop',input,options),{code:'operation_key_reused'});
  assert.throws(()=>createLocalUnit(directory,'different',request,options),{code:'operation_key_reused'});
  assert.deepEqual(readFileSync(r.connection!),before);assert.deepEqual(readFileSync(join(directory,'installation.json')),manifest);
});

test('valid operator key cannot collide with the internal creation receipt namespace',t=>{
  const directory=join(root(t),'workshop'),r=createLocalUnit(directory,'unit-installation',request,options);
  assert.equal(r.state,'complete');assert.equal(connection(r.connection!).name,'unit-installation');
  assert.deepEqual(createLocalUnit(directory,'unit-installation',request,options),r);
});

test('loss of committed database before host commit cannot mint replacement access',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',request,{...options,at:stage=>{if(stage==='data-committed')throw Error('fictional post-data interruption');}}),/fictional post-data/);
  const prepared=readFileSync(join(directory,'connection.prepared.json'));
  writeFileSync(join(directory,'unit.sqlite'),'');
  assert.throws(()=>install(directory),'committed data loss requires reconciliation, never fresh creation');
  assert.deepEqual(readFileSync(join(directory,'connection.prepared.json')),prepared,'retain the exact evidence of the committed credential');
  assert.equal(existsSync(join(directory,'unit.json')),false);assert.throws(()=>openUnitEngine(directory));
});

test('pre-reservation staging binds the request before a changed retry can allocate another identity',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',request,{...options,at:stage=>{if(stage==='staged')throw Error('fictional staged interruption');}}),/fictional staged/);
  const path=join(directory+'.creation','installation.json'),before=readFileSync(path),unit=JSON.parse(before.toString()).unit;
  for(const [operation,input] of [['different',request],['workshop',{...request,name:'Different name'}]] as const)assert.throws(()=>createLocalUnit(directory,operation,input,options));
  assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(directory),false);assert.equal(install(directory).memoir,unit.memoir);
});

test('an uncommitted schema containing unexplained retained records cannot be adopted as clean creation',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',request,{...options,at:stage=>{if(stage==='schema')throw Error('fictional pristine-schema interruption');}}),/fictional pristine-schema/);
  const manifest=JSON.parse(readFileSync(join(directory,'installation.json'),'utf8')),db=new DatabaseSync(join(directory,'unit.sqlite'));
  db.function('unit_host_admitted',()=>1);db.function('unit_installing_corpus',()=>0);db.function('unit_updating_corpus',()=>0);
  try{db.prepare("INSERT INTO records VALUES('fictional-unexplained-source','source',?,'','','active',?,NULL)").run(manifest.unit.memoir,JSON.stringify({content:'Fictional retained material with no creation receipt.'}));}finally{db.close();}
  assert.throws(()=>install(directory),'non-pristine retained state needs explicit reconciliation');
  const retained=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});try{assert.equal(retained.prepare("SELECT count(*) n FROM records WHERE id='fictional-unexplained-source'").get()!.n,1);assert.equal(retained.prepare("SELECT count(*) n FROM records WHERE kind='account'").get()!.n,0);}finally{retained.close();}
  assert.equal(existsSync(join(directory,'unit.json')),false);
});

for(const loss of ['catalog','head','activation','database','receipt'] as const)test(`completed installer cannot reconstruct lost ${loss}`,t=>{
  const directory=join(root(t),'workshop'),r=install(directory),host=join(unitHostDirectory(directory),'catalog.sqlite');
  if(loss==='catalog')renameSync(unitHostDirectory(directory),unitHostDirectory(directory)+'.held');
  else if(loss==='database')renameSync(join(directory,'unit.sqlite'),join(directory,'unit.sqlite.held'));
  else if(loss==='receipt'){const e=openUnitEngine(directory);try{const removed=e.store.db.prepare("DELETE FROM receipts WHERE json_extract(output,'$.format')='memoir-unit-created-1'").run();assert.equal(removed.changes,1);}finally{e.close();}}
  else{const db=new DatabaseSync(host);try{if(loss==='head')db.prepare('DELETE FROM heads WHERE memoir=?').run(r.memoir);else db.prepare("DELETE FROM operations WHERE memoir=? AND kind='activated'").run(r.memoir);}finally{db.close();}}
  const before=existsSync(host)?readFileSync(host):null,output=readFileSync(r.connection!);
  assert.throws(()=>install(directory));assert.deepEqual(readFileSync(r.connection!),output);
  if(before)assert.deepEqual(readFileSync(host),before);else assert.equal(existsSync(unitHostDirectory(directory)),false);
  if(loss==='database')assert.equal(existsSync(join(directory,'unit.sqlite')),false);
  if(loss!=='receipt')assert.throws(()=>openUnitEngine(directory));
});

test('committed private credential tampering is not repaired or activated on retry',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',request,{...options,at:stage=>{if(stage==='committed')throw Error('fictional stopped before delivery');}}),/fictional stopped/);
  const path=join(directory,'connection.prepared.json'),c=connection(path);writeFileSync(path,JSON.stringify({...c,token:'fictional-tamper'}),{mode:0o600});const changed=readFileSync(path);
  assert.throws(()=>install(directory),{code:'unit_creation_file_changed'});assert.deepEqual(readFileSync(path),changed);assert.equal(existsSync(join(directory,'unit.json')),false);assert.throws(()=>openUnitEngine(directory));
});

test('unfinished installation preserves and refuses unknown artifacts',t=>{
  const directory=join(root(t),'workshop');
  assert.throws(()=>createLocalUnit(directory,'workshop',request,{...options,at:stage=>{if(stage==='files')throw Error('fictional file boundary');}}),/fictional file boundary/);
  const unknown=join(directory,'unclassified-private-evidence');writeFileSync(unknown,'Fictional evidence must not be adopted or discarded.',{mode:0o600});const before=readFileSync(unknown);
  assert.throws(()=>install(directory));assert.deepEqual(readFileSync(unknown),before);assert.equal(existsSync(join(directory,'unit.json')),false);
});

test('restoration hold and logical deletion remain terminal to creation retry',t=>{
  const parent=root(t);
  for(const disposition of ['restore','delete'] as const){
    const directory=join(parent,disposition),r=install(directory),e=openUnitEngine(directory),unit=e.store.unit!;e.close();
    if(disposition==='restore')holdUnitForRestore(directory,{memoir:r.memoir,generation:1,operation:'restore',processesStopped:true});
    else{
      const privateKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});bindUnitPlacementAuthority(directory,{memoir:r.memoir,generation:1,privateKey});
      deleteUnitIdentity(directory,{memoir:r.memoir,generation:1,operation:'delete',processesStopped:true});
    }
    const host=readFileSync(join(unitHostDirectory(directory),'catalog.sqlite'));
    assert.throws(()=>install(directory));assert.throws(()=>openUnitEngine(directory));assert.deepEqual(readFileSync(join(unitHostDirectory(directory),'catalog.sqlite')),host);
    if(disposition==='delete'){
      const notice=unitDeletionNotice(parent,{memoir:r.memoir,generation:unit.generation});renameSync(directory,directory+'.held');
      assert.throws(()=>install(directory));assert.equal(existsSync(directory),false);assert.deepEqual(unitDeletionNotice(parent,{memoir:r.memoir,generation:1}),notice);
    }
  }
});

test('new installation artifacts permit a verified move and old creation cannot reactivate its source',async t=>{
  const parent=root(t),directory=join(parent,'source'),destination=join(parent,'destination'),r=install(directory),old=connection(r.connection!);
  const predecessorKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'}),privateKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
  const predecessor=bindUnitPlacementAuthority(directory,{memoir:r.memoir,generation:1,privateKey:predecessorKey});
  const server=createServer(async(req,res)=>{try{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const answer=answerUnitHandoverChallenge(destination,JSON.parse(Buffer.concat(chunks).toString()));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(answer));}catch{res.writeHead(400);res.end('{}');}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/m/handover/v1/commands`,reservation=reserveUnitHandoverDestination(destination,{memoir:r.memoir,operation:'move',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint},privateKey});
    const pkg=await prepareUnitHandover(directory,{memoir:r.memoir,generation:1,operation:'move',successor:reservation.successor,processesStopped:true});
    assert.ok(!pkg.signed.document.files.some(f=>/installation|connection/.test(f.path)),'source credential delivery is not portable content');
    stageUnitHandover(destination,pkg);const active=await activateUnitHandover(destination,{memoir:r.memoir,operation:'move',commitment:pkg.signed.document.commitment,processesStopped:true});retireUnitHandoverSource(directory,active.receipt);
    assert.throws(()=>install(directory));assert.throws(()=>openUnitEngine(directory));
    const moved=openUnitEngine(destination);try{assert.equal(moved.connectionAccess(old.token).account,r.account);assert.equal(moved.connectionAccess(old.token).permission,'owner');}finally{moved.close();}
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
