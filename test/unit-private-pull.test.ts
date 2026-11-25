import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {HttpCommandBackend} from '../src/command-http.ts';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {unitLifecycleAdmin} from '../src/unit-lifecycle-admin.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';

const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});

test('private operator checks both pins, exact custody and staged bytes, without issuing a remote route',async t=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'private-pull-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const host of ['source','mac'])mkdirSync(join(root,host),{mode:0o700});
  const source=join(root,'source','workshop'),mac=join(root,'mac','workshop');
  const {engine,unit}=createUnitEngine(source,'Fictional workshop','found');
  const participant=engine.createCredential(unit.memoir,'Fictional participant');
  engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:unit.memoir,generation:1,privateKey:key()});
  const privateKey=key(),publicKey=publicSigningKey(privateKey);
  const command=async(name:string,at:string,...args:string[]):Promise<any>=>await unitLifecycleAdmin([name,at,...args]);
  let next=0;
  const file=(v:unknown)=>{const path=join(root,'request-'+(++next));writeFileSync(path,JSON.stringify(v),{mode:0o600});return path;};
  const requests:(string|undefined)[]=[];
  let handler:RequestListener=(_req,res)=>{res.writeHead(400);res.end('{}');};
  const listener=createServer((req,res)=>{requests.push(req.headers.authorization);handler(req,res);});
  listener.listen(0,'127.0.0.1');await once(listener,'listening');
  t.after(()=>new Promise<void>(done=>{listener.closeAllConnections();listener.close(()=>done());}));
  const address=listener.address();assert.ok(address&&typeof address!=='string');
  const endpoint=`http://127.0.0.1:${address.port}/v1/commands`;
  const reserve={memoir:unit.memoir,operation:'move-workshop',predecessor,successor:{generation:2,publicKey,endpoint},privateKey};
  for(const address of ['https://example.org/v1/commands','http://localhost:3/v1/commands','http://127.0.0.1:0/v1/commands']){
    await assert.rejects(command('unit-private-reserve',mac,file({...reserve,successor:{...reserve.successor,endpoint:address}})));
    assert.equal(existsSync(mac),false);
  }
  const reservation=await command('unit-private-reserve',mac,file(reserve));
  const input={memoir:unit.memoir,generation:1,operation:reserve.operation,successor:reservation.successor,processesStopped:true};
  const selected=file(input),issue=(phase:string)=>command('unit-private-challenge',source,selected,phase);
  const answer=(ticket:unknown)=>command('unit-private-answer',mac,file(ticket));
  const prep=(reply:unknown)=>command('unit-private-prepare',source,selected,file(reply));
  const profile=file({source,request:input});
  const service=(action:string,value:unknown)=>spawnSync(process.execPath,
    [fileURLToPath(new URL('../src/unit-private-source.ts',import.meta.url)),profile,action],
    {input:JSON.stringify(value),maxBuffer:8*1024*1024});
  const call=(action:string,value:unknown)=>{
    const result=service(action,value);assert.equal(result.status,0,result.stderr.toString());
    return JSON.parse(result.stdout.toString());
  };
  assert.notEqual(service('challenge',{phase:'reserved',source:mac}).status,0);
  assert.notEqual(service('file',{path:join(source,'unit.sqlite')}).status,0);
  assert.notEqual(service('file',{commitment:'0'.repeat(64),index:0}).status,0);
  const ticket=call('challenge',{phase:'reserved'}),reply=await answer(ticket);
  const fresh=await issue('reserved');assert.notEqual(fresh.challenge.nonce,ticket.challenge.nonce);
  await assert.rejects(prep({...reply,ticket:fresh}),{code:'handover_destination_proof'});
  await assert.rejects(prep({...reply,ticket:{...ticket,expires:ticket.expires+100}}),{code:'handover_private_challenge'});
  const clock=t.mock.method(Date,'now',()=>ticket.expires+1);
  try{await assert.rejects(prep(reply),{code:'handover_private_challenge'});}finally{clock.mock.restore();}
  const wrong=structuredClone(ticket);wrong.challenge.signed.document.predecessor.publicKey=publicSigningKey(key());
  await assert.rejects(answer(wrong));
  const changed=file({...input,operation:'different'});await assert.rejects(command('unit-private-challenge',source,changed,'reserved'));
  await assert.rejects(command('unit-prepare',source,selected),{code:'operation_key_reused'});
  openUnitEngine(source).close();
  const pkg=call('prepare',reply);assert.equal(pkg.movement,null);assert.deepEqual(await prep(await answer(fresh)),pkg);
  assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
  const packed=file(pkg),inventory=await command('unit-private-inventory',mac,packed);
  for(const [index,entry] of inventory.files.entries()){
    const result=service('file',{commitment:inventory.commitment,index});
    assert.equal(result.status,0,result.stderr.toString());
    assert.deepEqual(result.stdout,readFileSync(join(pkg.directory,entry.path)));
  }
  for(const message of [{commitment:inventory.commitment,index:-1},{commitment:inventory.commitment,index:inventory.files.length},
    {commitment:'0'.repeat(64),index:0},{commitment:inventory.commitment,index:0,path:'../other/unit.sqlite'}]){
    const response=service('file',message);assert.notEqual(response.status,0);assert.equal(response.stdout.length,0);
  }
  const changedPkg=structuredClone(pkg);changedPkg.signed.document.files[0].path='../outside';
  await assert.rejects(command('unit-private-inventory',mac,file(changedPkg)));
  await assert.rejects(command('unit-verify',packed),{code:'handover_private_only'});
  const activateRequest=file({memoir:unit.memoir,operation:reserve.operation,commitment:inventory.commitment,processesStopped:true});
  await assert.rejects(command('unit-activate',mac,activateRequest),{code:'handover_private_activation'});
  const stagedTicket=await issue('staged');
  await assert.rejects(answer(stagedTicket));
  const creation=join(pkg.directory,'creation'),original=readFileSync(creation);
  writeFileSync(creation,'incomplete');
  await assert.rejects(command('unit-stage',mac,packed,pkg.directory),{code:'handover_artifact_mismatch'});
  writeFileSync(creation,original);await command('unit-stage',mac,packed,pkg.directory);
  assert.throws(()=>openUnitEngine(mac));
  const proof=await answer(stagedTicket);
  await assert.rejects(command('unit-private-confirm',source,selected,file(reply)),{code:'handover_private_challenge'});
  const permit=call('confirm',proof);
  await assert.rejects(command('unit-private-activate',mac,activateRequest,file({...permit,document:{...permit.document,commitment:'0'.repeat(64)}})),{code:'handover_private_activation'});
  const activate=()=>command('unit-private-activate',mac,activateRequest,file(permit));
  const active=await activate(),opened=openUnitEngine(mac);
  try{
    assert.deepEqual(requests,[],'private preparation and activation never called the selected local address');
    const placement={memoir:unit.memoir,publicKey,generation:2,placement:reservation.successor.placement,address:{sequence:0,endpoint}};
    const client=new HttpCommandBackend(endpoint,participant.token,placement);
    await assert.rejects(client.contract());assert.deepEqual(requests,[undefined],'a different loopback service receives no credential');
    const {loadConnection,accountResponse}=await import(new URL('../visualizations/atlas/server.mjs',import.meta.url).href);
    const accounts=loadConnection(file({connections:[{name:'workshop',identity:unit.memoir,placement,token:participant.token,endpoint}]}));
    const viewer=accounts.routes.get('workshop');assert.ok(viewer);
    await assert.rejects(accountResponse(viewer,{operation:'contract'},fetch,AbortSignal.timeout(1000)));
    assert.equal(requests.at(-1),undefined,'viewer checks the placement before sending the saved account');
    requests.pop();
    handler=createCommandEndpoint(opened,{delegated:{endpoint,issuers:[]}});
    await client.contract();assert.deepEqual(requests.slice(1),[undefined,'Bearer '+participant.token]);
    assert.equal((await accountResponse(viewer,{operation:'contract'},fetch,AbortSignal.timeout(1000))).status,200);
    assert.deepEqual(requests.slice(-2),[undefined,'Bearer '+participant.token]);
    opened.fund(unit.memoir,7,'later-write');
    const before=opened.store.db.prepare('SELECT * FROM records ORDER BY id').all();
    assert.deepEqual(await activate(),active);assert.deepEqual(opened.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);
  }finally{opened.close();}
  const receipt=file(active.receipt);
  assert.deepEqual(call('retire',active.receipt),await command('unit-retire',source,receipt));
  await assert.rejects(command('unit-movement-notice',mac),{code:'handover_private_only'});
  const routes=join(root,'source','routes.sqlite');
  await command('unit-route-pin',routes,file({...predecessor,placement:inspectUnitHostReservation(source,unit).placement.placement}));
  await assert.rejects(command('unit-reconcile',routes,file([{movement:pkg.movement,activation:active.receipt}])));
  const old=await command('unit-route',routes,unit.memoir);
  assert.equal(old.generation,1);assert.equal(old.address,undefined);
  assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
});
