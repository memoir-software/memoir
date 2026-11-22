/** Fictional authority regression cases: retained host evidence cannot be
 * reconstructed from portable copies or silently changed by historical retry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,mkdirSync,cpSync,chmodSync,renameSync,rmSync,readFileSync,readdirSync,statSync,realpathSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createUnitEngine,openUnitEngine,unitHostDirectory} from '../src/unit.ts';
import * as imported from '../src/unit-handover.ts';
import {publicSigningKey} from '../src/delegated-read-auth.ts';
const h=imported as any;
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function copy(from:string,to:string){cpSync(from,to,{recursive:true});chmodSync(to,0o700);}
async function fixture(reserveNow=true){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-host-review-'));
  const h1=join(root,'host1'),h2=join(root,'host2');mkdirSync(h1,{mode:0o700});mkdirSync(h2,{mode:0o700});
  const source=join(h1,'source'),destination=join(h2,'destination');
  const {engine,unit}=createUnitEngine(source,'Fictional authority probe','create-probe');engine.close();
  const predecessor=h.bindUnitPlacementAuthority(source,{memoir:unit.memoir,generation:1,privateKey:key()});
  const before=join(root,'older-source');copy(source,before);
  const fresh=openUnitEngine(source);fresh.fund(unit.memoir,31,'later-committed-funding');fresh.close();
  let requests=0;const server=createServer(async(req,res)=>{requests++;try{const chunks=[];for await(const b of req)chunks.push(b);const result=h.answerUnitHandoverChallenge(destination,JSON.parse(Buffer.concat(chunks).toString()));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));}catch{res.writeHead(400);res.end('{}');}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const privateKey=key(),endpoint=`http://127.0.0.1:${(server.address() as any).port}/m/handover/v1/commands`;
  const reserveInput={memoir:unit.memoir,operation:'move-review',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint},privateKey};
  const reservation=reserveNow?h.reserveUnitHandoverDestination(destination,reserveInput):reserveInput;
  const input={memoir:unit.memoir,generation:1,operation:'move-review',successor:reservation.successor,processesStopped:true};
  return {root,h1,h2,source,destination,before,unit,input,reservation,reserveInput,requests:()=>requests,
    close:async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}};
}
function metadataFiles(root:string):Record<string,string>{
  const out:Record<string,string>={};
  function walk(path:string,relative=''){for(const name of readdirSync(path)){const p=join(path,name),r=relative?`${relative}/${name}`:name;if(statSync(p).isDirectory())walk(p,r);else if(!/-wal$|-shm$/.test(name))out[r]=readFileSync(p).toString('base64');}}
  walk(root);return out;
}
test('source-only rollback cannot change separately committed final transition',async()=>{
  const f=await fixture();try{
    const pkg=await h.prepareUnitHandover(f.source,f.input),original=JSON.stringify(pkg.signed.document);
    const authority=metadataFiles(unitHostDirectory(f.source));
    renameSync(f.source,join(f.root,'committed-source'));copy(f.before,f.source);
    let retry:any,error:any;try{retry=await h.prepareUnitHandover(f.source,f.input);}catch(e){error=e;}
    if(!error)assert.equal(JSON.stringify(retry.signed.document),original,'rollback signed a different final snapshot');
    assert.throws(()=>openUnitEngine(f.source));
    assert.deepEqual(metadataFiles(unitHostDirectory(f.source)),authority,'retry rewrote host authority');
    console.log('source rollback result',error?String(error):'exact retained commitment');
  }finally{await f.close();}
});
test('source local receipt loss cannot rebind the signed successor',async()=>{
  const f=await fixture();try{
    await h.prepareUnitHandover(f.source,f.input);
    renameSync(join(f.source,'handover'),join(f.root,'old-local-receipts'));
    const count=f.requests();
    const changed={...f.input,successor:{...f.input.successor,endpoint:f.input.successor.endpoint.replace('/v1/commands','/m/different/v1/commands')}};
    await assert.rejects(h.prepareUnitHandover(f.source,changed));
    assert.equal(f.requests(),count,'changed operation reached endpoint rather than refusing host binding');
    assert.throws(()=>openUnitEngine(f.source));
  }finally{await f.close();}
});

function alterCatalog(directory:string,change:(db:DatabaseSync)=>void){
  const db=new DatabaseSync(join(unitHostDirectory(directory),'catalog.sqlite'));
  try{change(db);}finally{db.close();}
}
for(const lost of ['head','activation','placement'] as const)test(`missing ${lost} row cannot be reconstructed by historical activation retry`,async()=>{
  const f=await fixture();try{
    const pkg=await h.prepareUnitHandover(f.source,f.input);h.stageUnitHandover(f.destination,pkg);
    const input={memoir:f.unit.memoir,operation:f.input.operation,commitment:pkg.signed.document.commitment,processesStopped:true};
    const activated=await h.activateUnitHandover(f.destination,input);assert.equal(activated.state,'active');
    alterCatalog(f.destination,db=>{
      if(lost==='head')db.prepare('DELETE FROM heads WHERE memoir=?').run(f.unit.memoir);
      else if(lost==='activation')db.prepare("DELETE FROM operations WHERE memoir=? AND generation=2 AND kind='activated'").run(f.unit.memoir);
      else db.prepare('DELETE FROM placements WHERE memoir=? AND generation=2').run(f.unit.memoir);
    });
    assert.throws(()=>openUnitEngine(f.destination));
    const damaged=metadataFiles(unitHostDirectory(f.destination));
    await assert.rejects(h.activateUnitHandover(f.destination,input));
    assert.deepEqual(metadataFiles(unitHostDirectory(f.destination)),damaged,'damaged authority was rewritten by retry');
    assert.throws(()=>openUnitEngine(f.destination));
  }finally{await f.close();}
});
test('missing final source commitment cannot be reconstructed from local prepared receipt',async()=>{
  const f=await fixture();try{
    await h.prepareUnitHandover(f.source,f.input);
    alterCatalog(f.source,db=>db.prepare("DELETE FROM operations WHERE memoir=? AND generation=1 AND kind='prepared'").run(f.unit.memoir));
    const damaged=metadataFiles(unitHostDirectory(f.source));
    await assert.rejects(h.prepareUnitHandover(f.source,f.input),{code:'handover_host_commitment_missing'});
    assert.deepEqual(metadataFiles(unitHostDirectory(f.source)),damaged);
    assert.throws(()=>openUnitEngine(f.source));
  }finally{await f.close();}
});

test('reservation resumes committed host inputs after interruption before directory publication',async()=>{
  const f=await fixture(false);try{
    const original=DatabaseSync.prototype.exec;let interrupted=false;
    DatabaseSync.prototype.exec=function(sql:string){
      const result=original.call(this,sql);
      if(sql==='COMMIT'&&!interrupted){interrupted=true;throw Error('injected postcommit reservation interruption');}
      return result;
    };
    try{assert.throws(()=>h.reserveUnitHandoverDestination(f.destination,f.reserveInput),/injected postcommit/);}
    finally{DatabaseSync.prototype.exec=original;}
    assert.equal(interrupted,true);assert.equal(existsSync(f.destination),false);
    const bound=metadataFiles(unitHostDirectory(f.destination));
    assert.throws(()=>h.reserveUnitHandoverDestination(f.destination,{...f.reserveInput,operation:'changed'}),{code:'operation_key_reused'});
    assert.equal(existsSync(f.destination),false);assert.deepEqual(metadataFiles(unitHostDirectory(f.destination)),bound);
    const r=h.reserveUnitHandoverDestination(f.destination,f.reserveInput);
    assert.equal(existsSync(join(f.destination,'host-placement.json')),true);
    const pkg=await h.prepareUnitHandover(f.source,{...f.input,successor:r.successor});h.stageUnitHandover(f.destination,pkg);
    const active=await h.activateUnitHandover(f.destination,{memoir:f.unit.memoir,operation:f.input.operation,commitment:pkg.signed.document.commitment,processesStopped:true});
    assert.equal(active.state,'active');const e=openUnitEngine(f.destination);e.fund(f.unit.memoir,5,'post-reservation-recovery');e.close();
  }finally{await f.close();}
});
test('reservation refuses an unrelated existing empty directory',async()=>{
  const f=await fixture(false);try{
    mkdirSync(f.destination,{mode:0o700});
    assert.throws(()=>h.reserveUnitHandoverDestination(f.destination,f.reserveInput));
    assert.deepEqual(readdirSync(f.destination),[]);
    assert.equal(existsSync(unitHostDirectory(f.destination)),false);
  }finally{await f.close();}
});

test('retained handover commitment forbids admission if its required source hold is lost',async()=>{
  const f=await fixture();try{
    await h.prepareUnitHandover(f.source,f.input);
    alterCatalog(f.source,db=>db.prepare("DELETE FROM operations WHERE memoir=? AND generation=1 AND kind='hold'").run(f.unit.memoir));
    renameSync(f.source,join(f.root,'prepared-source'));copy(f.before,f.source);
    assert.throws(()=>openUnitEngine(f.source),{code:'unit_fenced'});
  }finally{await f.close();}
});
