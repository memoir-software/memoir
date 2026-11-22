/** Independent operator-path acceptance. All accounts, secrets and files are fictional. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,renameSync,rmSync,existsSync,statSync,readdirSync,chmodSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine,unitHostDirectory,holdUnitForRestore} from '../src/unit.ts';
import {changeUnitAccess,previewUnitAccess} from '../src/unit-access.ts';
import {type AccessRequest} from '../src/access-operation.ts';
import {Engine} from '../src/engine/core.ts';
import {deliver} from '../src/engine/messages.ts';
import {digest} from '../src/store.ts';
import {validateClientConfiguration} from '../src/client-config.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {deleteUnitIdentity,unitDeletionNotice} from '../src/unit-deletion.ts';
import {prepare} from './helpers.ts';

const endpoint='http://127.0.0.1:9/v1/commands';
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
const signingKey=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function fixture(t:test.TestContext){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-access-acceptance-')),directory=join(root,'workshop');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const initial=createLocalUnit(directory,'workshop',{name:'Fictional workshop',account:'Fictional owner',endpoint});
  const grant:Extract<AccessRequest,{operation:'grant'}>={operation:'grant',memoir:initial.memoir,name:'Fictional participant',scope:null,endpoint,connection:'workshop'};
  return {root,directory,initial,grant};
}
function inspect<T>(directory:string,fn:(e:ReturnType<typeof openUnitEngine>)=>T){const e=openUnitEngine(directory);try{return fn(e);}finally{e.close();}}
function snapshot(db:DatabaseSync){
  const result:Record<string,unknown[]>={};
  for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()){
    assert.match(String(name),/^[a-z_]+$/);result[String(name)]=db.prepare(`SELECT * FROM ${name}`).all().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return result;
}
const cut=(stage:string)=>({at:(current:string)=>{if(current===stage)throw Error(`fictional interruption at ${stage}`);}});

test('unit preview is read-only; ordinary grant and restrictive scope create no owner rights or unrelated work',t=>{
  const f=fixture(t),before=readFileSync(join(f.directory,'unit.sqlite'));
  assert.equal(previewUnitAccess(f.directory,f.grant).applied,false);
  assert.deepEqual(readFileSync(join(f.directory,'unit.sqlite')),before);assert.equal(existsSync(join(f.directory,'access')),false);
  const unit=inspect(f.directory,e=>e.store.unit!),request={...f.grant,scope:[f.initial.memoir,unit.editor.scope]};
  const grants=inspect(f.directory,e=>e.store.list('grant')),result=changeUnitAccess(f.directory,'grant',request),entry=read(result.connection!);
  assert.equal(result.permission,'ordinary');assert.equal(result.access,'active');assert.notEqual(result.credential,f.initial.account);
  assert.doesNotThrow(()=>validateClientConfiguration({connections:[entry]},false));assert.equal(entry.identity,f.initial.memoir);
  assert.equal(statSync(result.directory).mode&0o077,0);assert.equal(statSync(result.connection!).mode&0o077,0);
  assert.equal(JSON.stringify(result).includes(entry.token),false);
  const catalog=readFileSync(join(unitHostDirectory(f.directory),'catalog.sqlite')).toString('latin1');
  for(const text of [entry.token,request.name])assert.equal(catalog.includes(text),false);
  inspect(f.directory,e=>{
    assert.equal(e.connectionAccess(entry.token).permission,'ordinary');
    const session=e.contexts.open(entry.token,'fictional-reader');prepare(e,session.token,session.entry);
    assert.throws(()=>e.read(session.token,unit.editor.root),{code:'unavailable'});
    assert.throws(()=>e.editor.overview(session.token),{code:'owner_required'});
    assert.deepEqual(e.store.list('grant'),grants);assert.equal(e.store.list('account').filter(a=>a.data.owner).length,1);
    assert.equal(e.store.list('task').length,0);assert.equal(e.store.list('resource').length,0);
    assert.equal(e.store.get(`budget:${f.initial.memoir}`)!.data.balance,0);assert.equal(e.internalExecution.size,0);
    assert.equal(JSON.stringify(e.store.db.prepare('SELECT * FROM receipts').all()).includes(entry.token),false);
  });
});

test('grant, replacement and old revoke replays preserve later access and every retained logical record',t=>{
  const f=fixture(t),grant=changeUnitAccess(f.directory,'grant',f.grant),old=read(grant.connection!),original=readFileSync(grant.connection!);
  const firstReplace:AccessRequest={operation:'replace',credential:grant.credential,scope:null,endpoint,connection:'workshop'};
  const replacement=changeUnitAccess(f.directory,'replace',firstReplace),intermediate=read(replacement.connection!);
  const revoke:AccessRequest={operation:'revoke',credential:grant.credential};changeUnitAccess(f.directory,'revoke',revoke);
  const latest=changeUnitAccess(f.directory,'restore',firstReplace),current=read(latest.connection!);
  inspect(f.directory,e=>{
    const before=snapshot(e.store.db);
    for(const [key,request] of [['grant',f.grant],['replace',firstReplace],['revoke',revoke]] as const){
      const replay=changeUnitAccess(f.directory,key,request);assert.equal(replay.access,'superseded');assert.equal(replay.connection,null);
      assert.deepEqual(snapshot(e.store.db),before,'replaying historical delivery has no data effect');
    }
    assert.equal(e.connectionAccess(current.token).account,grant.credential);
    for(const token of [old.token,intermediate.token])assert.throws(()=>e.connectionAccess(token),{code:'unavailable'});
    assert.equal(e.connectionAccess(read(f.initial.connection!).token).account,f.initial.account);
    assert.equal(e.store.list('account',{memoir:f.initial.memoir}).length,2);
  });
  assert.deepEqual(readFileSync(grant.connection!),original,'superseded private delivery remains exact evidence');
});

test('pending operations do not serialize unrelated participants; stale account binding refuses a newer secret',t=>{
  const f=fixture(t);
  assert.throws(()=>changeUnitAccess(f.directory,'pending',f.grant,cut('request')),/fictional interruption/);
  const independent=changeUnitAccess(f.directory,'independent',{...f.grant,name:'Independent participant'});
  assert.equal(independent.access,'active');
  const pending=changeUnitAccess(f.directory,'pending',f.grant);assert.notEqual(pending.credential,independent.credential);
  const revoke:AccessRequest={operation:'revoke',credential:pending.credential};
  assert.throws(()=>changeUnitAccess(f.directory,'stale-revoke',revoke,cut('request')),/fictional interruption/);
  const replacement=changeUnitAccess(f.directory,'newer',{operation:'replace',credential:pending.credential,scope:null,endpoint,connection:'workshop'});
  const before=inspect(f.directory,e=>snapshot(e.store.db));
  assert.throws(()=>changeUnitAccess(f.directory,'stale-revoke',revoke),{code:'access_state_changed'});
  inspect(f.directory,e=>{assert.deepEqual(snapshot(e.store.db),before);assert.equal(e.connectionAccess(read(replacement.connection!).token).account,pending.credential);});
});

test('invalid and changed requests cannot acquire another unit or overwrite a bound operation',t=>{
  const f=fixture(t),sibling=join(f.root,'other'),other=createLocalUnit(sibling,'other',{name:'Fictional other',account:'Other owner',endpoint});
  for(const request of [{...f.grant,memoir:other.memoir},{...f.grant,scope:[f.initial.memoir,other.memoir]},
    {operation:'replace',credential:other.account,scope:null,endpoint,connection:'workshop'},
    {...f.grant,permission:'owner'},{...f.grant,scope:[]},{...f.grant,endpoint:'http://example.invalid/v1/commands'}])assert.throws(()=>changeUnitAccess(f.directory,'correctable',request as AccessRequest));
  assert.equal(existsSync(join(f.directory,'access')),false);
  const result=changeUnitAccess(f.directory,'correctable',f.grant),bytes=readFileSync(result.connection!);
  const before=inspect(f.directory,e=>snapshot(e.store.db));
  assert.throws(()=>changeUnitAccess(f.directory,'correctable',{...f.grant,name:'Different participant'}));
  assert.deepEqual(readFileSync(result.connection!),bytes);assert.deepEqual(inspect(f.directory,e=>snapshot(e.store.db)),before);
});

for(const stage of ['committed','complete'] as const)for(const loss of ['receipt','account','credential','output'] as const)
test(`missing ${loss} after ${stage} is corruption, never a second grant or benign supersession`,t=>{
  const f=fixture(t);
  assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant,cut(stage)),/fictional interruption/);
  const operation=join(f.directory,'access','grant'),output=join(operation,stage==='committed'?'prepared.json':'connection.json');
  const value=read(output),entry=stage==='committed'?value.connection:value;
  inspect(f.directory,e=>{
    if(loss==='receipt'){const removed=e.store.db.prepare("DELETE FROM receipts WHERE actor='unit-access' AND key='grant'").run();assert.equal(removed.changes,1);}
    if(loss==='account'){const id=e.connectionAccess(entry.token).account;assert.equal(e.store.db.prepare('DELETE FROM records WHERE id=?').run(id).changes,1);}
    if(loss==='credential')assert.equal(e.store.db.prepare('DELETE FROM records WHERE id=?').run(digest(entry.token)).changes,1);
  });
  if(loss==='output')renameSync(output,join(f.root,'held-output.json'));
  const before=inspect(f.directory,e=>snapshot(e.store.db)),remaining=readdirSync(operation).sort();
  assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant),'missing committed authority requires investigation');
  assert.deepEqual(inspect(f.directory,e=>snapshot(e.store.db)),before);assert.deepEqual(readdirSync(operation).sort(),remaining);
});

test('tampered output, unsafe file modes, symlinks and unknown artifacts remain preserved on refusal',t=>{
  const f=fixture(t),result=changeUnitAccess(f.directory,'grant',f.grant),path=result.connection!,original=readFileSync(path);
  writeFileSync(path,Buffer.concat([original,Buffer.from(' ')]));assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant));assert.notDeepEqual(readFileSync(path),original);writeFileSync(path,original);
  chmodSync(path,0o644);assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant));chmodSync(path,0o600);
  const held=join(f.root,'held.json');renameSync(path,held);symlinkSync(held,path);assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant));rmSync(path);renameSync(held,path);
  save(join(result.directory,'unknown.json'),{evidence:'Fictional unknown evidence must stay held.'});
  const before=readFileSync(join(result.directory,'unknown.json'));assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant));assert.deepEqual(readFileSync(join(result.directory,'unknown.json')),before);
});

for(const corruption of ['state','permission'] as const)test(`unexpected account ${corruption} is damage rather than ordinary supersession`,t=>{
  const f=fixture(t),result=changeUnitAccess(f.directory,'grant',f.grant);
  inspect(f.directory,e=>{
    const account=e.store.get(result.credential)!;
    if(corruption==='state')account.state='fictional-corrupt-state';else account.data.owner=true;
    e.store.put(account);
  });
  const before=inspect(f.directory,e=>snapshot(e.store.db));
  assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant),{code:'access_credential_evidence'});
  assert.deepEqual(inspect(f.directory,e=>snapshot(e.store.db)),before);
});

test('unit access cannot turn a real editor-intake actor into an external participant',t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-internal-access-acceptance-')),directory=join(root,'instance');t.after(()=>rmSync(root,{recursive:true,force:true}));
  const initial=createLocalUnit(directory,'workshop',{name:'Fictional workshop',account:'Fictional owner',endpoint});
  const e=openUnitEngine(directory);
  const actor=`editor:${initial.memoir}`,change=changeUnitAccess,preview=previewUnitAccess;
  try{
    e.store.transaction(()=>deliver(e,{memoir:initial.memoir,sender:initial.account!,recipient:actor,text:'Fictional private editor intake to preserve.',kind:'message'}));
    const before=snapshot(e.store.db);
    for(const operation of ['replace','revoke'] as const){
      const request:AccessRequest=operation==='replace'?{operation,credential:actor,scope:null,endpoint,connection:'workshop'}:{operation,credential:actor};
      assert.throws(()=>preview(directory,request),{code:'access_credential'});
      assert.throws(()=>change(directory,operation,request),{code:'access_credential'});
      assert.deepEqual(snapshot(e.store.db),before);assert.equal(existsSync(join(directory,'access')),false);
      assert.equal(e.store.list('credential').filter(c=>c.data.account===actor).length,0);
    }
  }finally{e.close();}
});

for(const state of ['missing-catalog','restore','delete'] as const)test(`${state} cannot be undone by new access or exact completed replay`,t=>{
  const f=fixture(t),result=changeUnitAccess(f.directory,'grant',f.grant),output=readFileSync(result.connection!);
  if(state==='missing-catalog')renameSync(unitHostDirectory(f.directory),unitHostDirectory(f.directory)+'.held');
  if(state==='restore')holdUnitForRestore(f.directory,{memoir:f.initial.memoir,generation:1,operation:'restore',processesStopped:true});
  if(state==='delete'){
    bindUnitPlacementAuthority(f.directory,{memoir:f.initial.memoir,generation:1,privateKey:signingKey()});
    deleteUnitIdentity(f.directory,{memoir:f.initial.memoir,generation:1,operation:'delete',processesStopped:true});
  }
  const catalog=join(unitHostDirectory(f.directory),'catalog.sqlite'),before=existsSync(catalog)?readFileSync(catalog):null;
  for(const key of ['grant','new'])assert.throws(()=>changeUnitAccess(f.directory,key,f.grant));
  assert.deepEqual(readFileSync(result.connection!),output);
  if(before)assert.deepEqual(readFileSync(catalog),before);else assert.equal(existsSync(catalog),false);
  if(state==='delete'){
    const notice=unitDeletionNotice(f.root,{memoir:f.initial.memoir,generation:1});renameSync(f.directory,f.directory+'.held');
    assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant));assert.equal(existsSync(f.directory),false);
    assert.deepEqual(unitDeletionNotice(f.root,{memoir:f.initial.memoir,generation:1}),notice);
  }
});

test('pending access blocks handover; completed delivery stays source-owned while access and spent keys survive actual movement',async t=>{
  const f=fixture(t),destination=join(f.root,'destination');
  assert.throws(()=>changeUnitAccess(f.directory,'grant',f.grant,cut('committed')),/fictional interruption/);
  const predecessor=bindUnitPlacementAuthority(f.directory,{memoir:f.initial.memoir,generation:1,privateKey:signingKey()}),privateKey=signingKey();
  let challenges=0;
  const server=createServer(async(req,res)=>{try{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));challenges++;
    const result=answerUnitHandoverChallenge(destination,JSON.parse(Buffer.concat(chunks).toString()));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));
  }catch{res.writeHead(400);res.end('{}');}});server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const route=`http://127.0.0.1:${(server.address() as {port:number}).port}/m/handover/v1/commands`;
    const reservation=reserveUnitHandoverDestination(destination,{memoir:f.initial.memoir,operation:'move',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint:route},privateKey});
    const input={memoir:f.initial.memoir,generation:1,operation:'move',successor:reservation.successor,processesStopped:true as const};
    await assert.rejects(prepareUnitHandover(f.directory,input));assert.equal(challenges,0);inspect(f.directory,()=>{});
    const granted=changeUnitAccess(f.directory,'grant',f.grant),old=read(granted.connection!).token;
    const replace:AccessRequest={operation:'replace',credential:granted.credential,scope:null,endpoint,connection:'workshop'},replaced=changeUnitAccess(f.directory,'replace',replace),active=read(replaced.connection!).token;
    const dead=changeUnitAccess(f.directory,'dead',{...f.grant,name:'Revoked participant'}),deadToken=read(dead.connection!).token,revoke:AccessRequest={operation:'revoke',credential:dead.credential};changeUnitAccess(f.directory,'revoke',revoke);
    const pkg=await prepareUnitHandover(f.directory,input);assert.equal(pkg.signed.document.files.some(file=>file.path.startsWith('access/')||file.path.startsWith('connection')),false);
    stageUnitHandover(destination,pkg);const activated=await activateUnitHandover(destination,{memoir:f.initial.memoir,operation:'move',commitment:pkg.signed.document.commitment,processesStopped:true});retireUnitHandoverSource(f.directory,activated.receipt);
    for(const key of ['grant','new'])assert.throws(()=>changeUnitAccess(f.directory,key,f.grant));
    const before=inspect(destination,e=>{
      assert.equal(e.connectionAccess(active).account,granted.credential);
      for(const token of [old,deadToken])assert.throws(()=>e.connectionAccess(token));
      return snapshot(e.store.db);
    });
    for(const [key,request] of [['grant',f.grant],['replace',replace],['revoke',revoke]] as const)assert.throws(()=>changeUnitAccess(destination,key,request),{code:'access_placement_changed'});
    assert.equal(existsSync(join(destination,'access')),false,'historical keys do not create destination delivery artifacts');
    assert.deepEqual(inspect(destination,e=>snapshot(e.store.db)),before);
    assert.equal(changeUnitAccess(destination,'new-place',{...f.grant,name:'New placement participant'}).access,'active');
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
