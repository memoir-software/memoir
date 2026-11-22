import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync,existsSync,mkdirSync,copyFileSync,realpathSync,chmodSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createUnitEngine,openUnitEngine,holdUnitForRestore,unitHostDirectory} from '../src/unit.ts';
import {row} from '../src/store.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,prepareUnitHandover,answerUnitHandoverChallenge,stageUnitHandover,verifyStagedUnitHandover,verifyUnitHandoverProof,activateUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
async function fixture() {
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-handover-')),source=join(root,'source'),destination=join(root,'destination');
  const {engine,unit}=createUnitEngine(source,'Fictional source','create-source');
  const credential=engine.createCredential(unit.memoir,'Fictional participant');
  engine.store.put(row('source','retained-source',unit.memoir,{content:'Exact retained evidence '.repeat(100)}));
  engine.close();
  const predecessor=bindUnitPlacementAuthority(source,{memoir:unit.memoir,generation:1,privateKey:key()}),privateKey=key();
  const seen:any[]=[];
  let handler=(body:any)=>answerUnitHandoverChallenge(destination,body);
  const server=createServer(async(req,res)=>{
    try{const chunks=[];for await(const c of req)chunks.push(c);const body=JSON.parse(Buffer.concat(chunks).toString());seen.push({headers:req.headers,body});
      const result=handler(body);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));
    }catch{res.writeHead(400);res.end('{}');}
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/m/handover/v1/commands`,successor={generation:2,publicKey:publicSigningKey(privateKey),endpoint};
  const reservation=reserveUnitHandoverDestination(destination,{memoir:unit.memoir,operation:'move',predecessor,successor,privateKey});
  const bound=reservation.successor;
  const input={memoir:unit.memoir,generation:1,operation:'move',successor:bound,processesStopped:true as const};
  return {root,source,destination,unit,credential,predecessor,successor:bound,reservation,privateKey,input,seen,server,
    setHandler:(h:typeof handler)=>{handler=h;},
    close:async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}};
}
test('authenticated preparation, exact retained snapshot and staged restart remain non-serving',async()=>{
  const old=process.umask(0o022),f=await fixture();process.umask(old);
  const sibling=createUnitEngine(join(f.root,'sibling'),'Fictional sibling','create-sibling');
  try{
    assert.equal(statSync(join(f.source,'unit.sqlite')).mode&0o077,0);
    const pkg=await prepareUnitHandover(f.source,f.input);
    assert.equal(f.seen.length,1);assert.equal(f.seen[0].headers.authorization,undefined);
    assert.equal(JSON.stringify(f.seen).includes(f.credential.token),false);
    assert.equal(f.seen[0].body.signed.document.format,'memoir-handover-offer-1');
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    assert.deepEqual(await prepareUnitHandover(f.source,f.input),pkg);
    assert.equal(stageUnitHandover(f.destination,pkg).state,'staged');
    assert.equal(existsSync(join(f.destination,'unit.json')),false);
    assert.throws(()=>openUnitEngine(f.destination));assert.throws(()=>openUnitEngine(join(f.destination,'handover-in','received')));
    const staged=join(f.destination,'handover-in','received','unit.sqlite');
    assert.deepEqual(readFileSync(staged),readFileSync(join(pkg.directory,'unit.sqlite')));
    const db=new DatabaseSync(staged);db.function('unit_source_fencing',()=>0);try{
      assert.throws(()=>db.exec("INSERT INTO config VALUES('attack','true')"),/unit_host_admitted/);
      db.function('unit_host_admitted',()=>1);
      assert.throws(()=>db.exec("INSERT INTO config VALUES('attack','true')"),/unit_fenced/);
      assert.equal(db.prepare("SELECT count(*) n FROM records WHERE id='retained-source'").get()!.n,1);
    }finally{db.close();}
    assert.deepEqual(stageUnitHandover(f.destination,pkg),{state:'staged',memoir:f.unit.memoir,generation:2,commitment:pkg.signed.document.commitment});
    const proof=await verifyStagedUnitHandover(pkg);assert.equal(proof.proof.phase,'staged');
    sibling.engine.fund(sibling.unit.memoir,10,'still-works');
    assert.equal(sibling.engine.store.list('incident').length,0);
  }finally{sibling.engine.close();await f.close();}
});
test('stopped native load telemetry stays exact at the source and outside portable artifacts',async()=>{
  for(const body of ['{"at":"2026-11-03T08:00:00.000Z","capacity":1,"perMemoirLimit":8,"inUse":0,"waiting":0,"byMemoir":{}}\n','Opaque private telemetry; no payload interpretation is needed.']){
    const f=await fixture();try{
      const path=join(f.source,'processing-load.json');writeFileSync(path,body,{mode:0o600});
      const pkg=await prepareUnitHandover(f.source,f.input);assert.equal(readFileSync(path,'utf8'),body);
      assert.equal(pkg.signed.document.files.some(file=>file.path==='processing-load.json'),false);
      stageUnitHandover(f.destination,pkg);
      assert.equal(existsSync(join(f.destination,'handover-in','received','processing-load.json')),false);
      assert.equal(readFileSync(path,'utf8'),body);assert.deepEqual(await prepareUnitHandover(f.source,f.input),pkg);
    }finally{await f.close();}
  }
});
for(const shape of ['public','linked','dangling-link','directory','unfinished'] as const)test(`unsafe or unfinished load artifact ${shape} still refuses before fencing`,async()=>{
  const f=await fixture();try{
    const path=join(f.source,'processing-load.json');
    if(shape==='directory')mkdirSync(path,{mode:0o700});
    else if(shape==='linked')symlinkSync(join(f.source,'creation'),path);
    else if(shape==='dangling-link')symlinkSync(join(f.source,'absent-load'),path);
    else if(shape==='unfinished')writeFileSync(path+'.123.tmp','retain partial',{mode:0o600});
    else{writeFileSync(path,'retain private telemetry',{mode:0o600});chmodSync(path,0o644);}
    await assert.rejects(prepareUnitHandover(f.source,f.input),{code:shape==='linked'||shape==='dangling-link'?'symlink_refused':shape==='unfinished'?'handover_artifact_unsupported':'private_file_required'});
    assert.equal(f.seen.length,0);const active=openUnitEngine(f.source);active.close();
  }finally{await f.close();}
});
test('wrong possession and endpoint fail before source fence; no private data sent',async()=>{
  const f=await fixture();try{
    f.setHandler(body=>({...answerUnitHandoverChallenge(f.destination,body),nonce:'0'.repeat(64)}));
    await assert.rejects(prepareUnitHandover(f.source,f.input),/handover_destination_proof/);
    const e=openUnitEngine(f.source);e.close();
    assert.equal(existsSync(join(f.source,'handover','prepared.json')),false);
    await assert.rejects(prepareUnitHandover(f.source,{...f.input,successor:{...f.successor,endpoint:f.successor.endpoint.replace('/v1/commands','/m/changed/v1/commands')}}),/operation_key_reused/);
  }finally{await f.close();}
});
test('tampered package, proof and changed destination binding refuse without activation',async()=>{
  const f=await fixture();try{
    const pkg=await prepareUnitHandover(f.source,f.input);
    const changed=structuredClone(pkg);changed.signed.document.successor.generation=3;
    assert.throws(()=>stageUnitHandover(f.destination,changed));
    assert.throws(()=>verifyUnitHandoverProof({...pkg.permission.challenge,phase:'staged'},pkg.permission.proof,f.successor),/handover_destination_proof/);
    assert.throws(()=>reserveUnitHandoverDestination(f.destination,{...f.reservation,operation:'other',privateKey:f.privateKey}),/operation_key_reused/);
    writeFileSync(join(pkg.directory,'creation'),'tampered',{mode:0o600});
    assert.throws(()=>stageUnitHandover(f.destination,pkg),/handover_artifact_mismatch/);
    assert.equal(existsSync(join(f.destination,'handover-in','received')),false);
  }finally{await f.close();}
});
for(const kind of ['task','usage','file','holder'] as const)test(`unsettled or unsupported ${kind} refuses before fencing`,async()=>{
  const f=await fixture();try{
    if(kind==='file')writeFileSync(join(f.source,'unknown-runtime'),'preserve',{mode:0o600});
    else {const e=openUnitEngine(f.source);try{
      if(kind==='task')e.store.put(row('task','pending-task',f.unit.memoir,{reserved:1},'actor','','pending'));
      if(kind==='usage')e.store.put(row('usage','unknown-usage',f.unit.memoir,{amount:null},'actor','','unknown'));
      if(kind==='holder')e.store.put(row('worker-read-authority','holder',f.unit.memoir,{}));
    }finally{e.close();}}
    await assert.rejects(prepareUnitHandover(f.source,f.input),/handover_(unsettled|artifact_unsupported|runtime_unsupported)/);
    const e=openUnitEngine(f.source);e.close();assert.equal(f.seen.length,0);
  }finally{await f.close();}
});
test('post-proof new unsettled work refuses after fence without claiming preparation',async()=>{
  const f=await fixture();try{
    f.setHandler(body=>{const e=openUnitEngine(f.source);try{e.store.put(row('usage','race-usage',f.unit.memoir,{amount:null},'actor','','unknown'));}finally{e.close();}return answerUnitHandoverChallenge(f.destination,body);});
    await assert.rejects(prepareUnitHandover(f.source,f.input),/handover_unsettled/);
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    assert.equal(existsSync(join(f.source,'handover','prepared.json')),false);
  }finally{await f.close();}
});
test('verified received directory resumes interrupted staged receipt without recopy',async()=>{
  const f=await fixture();try{
    const pkg=await prepareUnitHandover(f.source,f.input);
    mkdirSync(join(f.destination,'handover-in','received'),{mode:0o700});
    for(const file of pkg.signed.document.files)copyFileSync(join(pkg.directory,file.path),join(f.destination,'handover-in','received',file.path));
    assert.equal(stageUnitHandover(f.destination,pkg).state,'staged');
    const proof=await verifyStagedUnitHandover(pkg);assert.notEqual(proof.proof.document,pkg.permission.proof.document);
    writeFileSync(join(f.destination,'handover-in','received','creation'),'changed',{mode:0o600});
    await assert.rejects(verifyStagedUnitHandover(pkg),/handover_destination_unavailable/);
  }finally{await f.close();}
});

for(const hold of ['restore-hold','integrity-halt','development-pause'])test(`held ${hold} source cannot prepare`,async()=>{
  const f=await fixture();try{
    const e=openUnitEngine(f.source);e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(hold,'{}');e.close();
    await assert.rejects(prepareUnitHandover(f.source,f.input),{code:'handover_held'});assert.equal(f.seen.length,0);
    const db=new DatabaseSync(join(f.source,'unit.sqlite'),{readOnly:true});
    try{assert.equal(JSON.parse(String(db.prepare("SELECT value FROM config WHERE key='unit-placement'").get()!.value)).lifecycle,'active');}finally{db.close();}
  }finally{await f.close();}
});


test('verified successor activates once, preserves later writes and retires only the old copy',async()=>{
  const f=await fixture();try{
    const pkg=await prepareUnitHandover(f.source,f.input);stageUnitHandover(f.destination,pkg);
    const input={memoir:f.unit.memoir,operation:f.input.operation,commitment:pkg.signed.document.commitment,processesStopped:true as const};
    const result=await activateUnitHandover(f.destination,input);assert.equal(result.state,'active');assert.equal(result.unit.generation,2);
    const e=openUnitEngine(f.destination);try{assert.equal(e.connectionAccess(f.credential.token).permission,'ordinary');e.fund(f.unit.memoir,10,'after-move');
      const before=e.store.db.prepare('SELECT * FROM records ORDER BY id').all();assert.deepEqual(await activateUnitHandover(f.destination,input),result);
      assert.deepEqual(e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);
    }finally{e.close();}
    assert.equal(retireUnitHandoverSource(f.source,result.receipt).state,'retired');assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    const active=openUnitEngine(f.destination);active.close();assert.equal(retireUnitHandoverSource(f.source,result.receipt).state,'retired');
  }finally{await f.close();}
});
test('interrupted atomic host activation leaves installed bytes held and exact retry completes',async t=>{
  const f=await fixture();try{
    const pkg=await prepareUnitHandover(f.source,f.input);stageUnitHandover(f.destination,pkg);
    const input={memoir:f.unit.memoir,operation:f.input.operation,commitment:pkg.signed.document.commitment,processesStopped:true as const};
    const original=DatabaseSync.prototype.prepare;let injected=false;
    const mock=t.mock.method(DatabaseSync.prototype,'prepare',function(this:DatabaseSync,sql:string){if(!injected&&sql.startsWith('INSERT INTO heads')){injected=true;throw Error('fictional host commit interruption');}return original.call(this,sql);});
    await assert.rejects(activateUnitHandover(f.destination,input),/fictional host commit interruption/);mock.mock.restore();assert.equal(injected,true);
    assert.throws(()=>openUnitEngine(f.destination),{code:'unit_fenced'});assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
    assert.equal((await activateUnitHandover(f.destination,input)).state,'active');const active=openUnitEngine(f.destination);active.close();
  }finally{await f.close();}
});

test('restore preparation uses committed incoming ownership after movement, without reopening damaged content',async()=>{
  const f=await fixture();try{
    const pkg=await prepareUnitHandover(f.source,f.input);stageUnitHandover(f.destination,pkg);
    const holdInput={memoir:f.unit.memoir,generation:2,operation:'restore-moved',processesStopped:true as const};
    assert.throws(()=>holdUnitForRestore(f.destination,holdInput),'staged destination has no restore activation authority');
    const result=await activateUnitHandover(f.destination,{memoir:f.unit.memoir,operation:f.input.operation,commitment:pkg.signed.document.commitment,processesStopped:true});
    assert.throws(()=>holdUnitForRestore(f.source,{...holdInput,generation:1}),'prepared predecessor cannot become a restore');
    retireUnitHandoverSource(f.source,result.receipt);
    assert.throws(()=>holdUnitForRestore(f.source,{...holdInput,generation:1}),'retired predecessor cannot become a restore');
    const descriptor=join(f.destination,'unit.json'),before=readFileSync(descriptor);
    const changed={...result.unit,editor:{...result.unit.editor,root:'p_'+'1'.repeat(32)}};
    writeFileSync(descriptor,JSON.stringify(changed));
    assert.throws(()=>holdUnitForRestore(f.destination,holdInput),'incoming full descriptor remains authoritative');
    writeFileSync(descriptor,before);
    const catalog=join(unitHostDirectory(f.destination),'catalog.sqlite'),db=new DatabaseSync(catalog);
    const incoming=db.prepare("SELECT value FROM operations WHERE memoir=? AND generation=2 AND kind='incoming'").get(f.unit.memoir)!.value;
    db.prepare("DELETE FROM operations WHERE memoir=? AND generation=2 AND kind='incoming'").run(f.unit.memoir);db.close();
    assert.throws(()=>holdUnitForRestore(f.destination,holdInput),'missing incoming commitment is not reconstructed');
    const repair=new DatabaseSync(catalog);repair.prepare("INSERT INTO operations VALUES(?,2,'incoming',?)").run(f.unit.memoir,incoming);repair.close();
    const database=join(f.destination,'unit.sqlite'),pristine=readFileSync(database),damaged=Buffer.from('Fictional corrupt moved database');
    writeFileSync(database,damaged);const hold=holdUnitForRestore(f.destination,holdInput);
    assert.equal(hold.kind,'restore');assert.deepEqual(readFileSync(database),damaged);
    assert.deepEqual(holdUnitForRestore(f.destination,holdInput),hold);
    writeFileSync(database,pristine);assert.throws(()=>openUnitEngine(f.destination),{code:'unit_fenced'});
  }finally{await f.close();}
});
