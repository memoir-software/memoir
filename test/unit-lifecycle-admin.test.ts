import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {chmodSync,existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unitLifecycleAdmin,unitLifecycleCommands} from '../src/unit-lifecycle-admin.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {openUnitEngine} from '../src/unit.ts';
import {ownLocalInstance} from '../src/local-ownership.ts';
import {DatabaseSync} from 'node:sqlite';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-lifecycle-admin-')),source=join(root,'source'),destination=join(root,'destination');
  const created=createLocalUnit(source,'create',{name:'Fictional source',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  const predecessor=bindUnitPlacementAuthority(source,{memoir:created.memoir,generation:1,privateKey:key()}),privateKey=key();
  const input={memoir:created.memoir,operation:'move',predecessor,successor:{generation:2,publicKey:publicSigningKey(privateKey),endpoint:'http://127.0.0.1:9/v1/commands'},privateKey};
  const request=join(root,'request.json'),save=(value:unknown=input)=>writeFileSync(request,JSON.stringify(value),{mode:0o600});save();
  return {root,source,destination,created,input,request,save,close:()=>rmSync(root,{recursive:true,force:true})};
}
test('private reservation command reuses exact operation and publishes no secret',async()=>{
  const f=fixture();try{
    const result:any=await unitLifecycleAdmin(['unit-reserve',f.destination,f.request]);
    assert.equal(result.memoir,f.created.memoir);assert.equal(result.successor.placement.length,64);
    assert.equal(JSON.stringify(result).includes(f.input.privateKey.d!),false);
    assert.deepEqual(await unitLifecycleAdmin(['unit-reserve',f.destination,f.request]),result);
    const before=readFileSync(join(f.destination,'handover-in','reservation.json'));
    f.save({...f.input,operation:'changed'});await assert.rejects(unitLifecycleAdmin(['unit-reserve',f.destination,f.request]),{code:'operation_key_reused'});
    assert.deepEqual(readFileSync(join(f.destination,'handover-in','reservation.json')),before);
    assert.equal(existsSync(join(f.destination,'unit.json')),false);
  }finally{f.close();}
});
test('strict private envelopes, parser and arity reject before reservation',async()=>{
  const f=fixture();try{
    for(const value of [null,[],{}, {...f.input,extra:'private'}, {...f.input,successor:{...f.input.successor,extra:true}}]){
      f.save(value);await assert.rejects(unitLifecycleAdmin(['unit-reserve',f.destination,f.request]),{code:'lifecycle_admin_inputs'});
    }
    f.save();chmodSync(f.request,0o644);await assert.rejects(unitLifecycleAdmin(['unit-reserve',f.destination,f.request]));chmodSync(f.request,0o600);
    const link=join(f.root,'link.json');symlinkSync(f.request,link);await assert.rejects(unitLifecycleAdmin(['unit-reserve',f.destination,link]));
    for(const raw of ['{"private":', '{"memoir":"one","memoir":"two"}', ' '.repeat(256*1024)+'{}']){
      writeFileSync(f.request,raw);await assert.rejects(unitLifecycleAdmin(['unit-reserve',f.destination,f.request]),{code:'delegated_configuration'});
    }
    for(const command of unitLifecycleCommands){
      await assert.rejects(unitLifecycleAdmin([command]),{code:'usage'});
      await assert.rejects(unitLifecycleAdmin([command,f.destination,f.request,'extra','extra']),{code:'usage'});
    }
    assert.equal(existsSync(f.destination),false);
  }finally{f.close();}
});
test('route commands pin exact selected authority, return explicit absence, and do not grant participation',async()=>{
  const f=fixture();try{
    const route={...f.input.predecessor,placement:'a'.repeat(64)},routes=join(f.root,'routes.sqlite');f.save(route);
    assert.deepEqual(await unitLifecycleAdmin(['unit-route-pin',routes,f.request]),route);
    assert.deepEqual(await unitLifecycleAdmin(['unit-route',routes,f.created.memoir]),route);
    assert.equal(await unitLifecycleAdmin(['unit-route',routes,'m_'+'0'.repeat(32)]),null);
    await assert.rejects(unitLifecycleAdmin(['unit-route',routes,'not-an-identity']),{code:'lifecycle_admin_inputs'});
    f.save({...route,generation:2});await assert.rejects(unitLifecycleAdmin(['unit-route-pin',routes,f.request]),{code:'lifecycle_pin_conflict'});
    const e=openUnitEngine(f.source);try{assert.equal(e.store.list('message',{actor:'unit-lifecycle'}).length,0);}finally{e.close();}
  }finally{f.close();}
});
test('recipient delivery refuses ownership before writable construction and preserves database holds',async t=>{
  const f=fixture();try{
    const release=ownLocalInstance(f.source),owner=readFileSync(join(f.source,'processing-owner.json'));
    const original=DatabaseSync.prototype.exec,sql:string[]=[];
    const mock=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,statement:string){sql.push(statement);return original.call(this,statement);});
    try{
      await assert.rejects(unitLifecycleAdmin(['unit-deliver',f.source,join(f.root,'missing-routes.sqlite')]),{code:'processing_owned'});
      assert.deepEqual(readFileSync(join(f.source,'processing-owner.json')),owner);
      assert.equal(sql.some(s=>/BEGIN IMMEDIATE|CREATE |ALTER |INSERT |UPDATE |DELETE |PRAGMA synchronous/i.test(s)),false,'readonly preflight performs no writable setup before ownership refusal');
    }finally{mock.mock.restore();release();}
    const e=openUnitEngine(f.source);e.store.db.prepare("INSERT INTO config VALUES('restore-hold','{}')").run();e.close();
    await assert.rejects(unitLifecycleAdmin(['unit-deliver',f.source,join(f.root,'missing-routes.sqlite')]),{code:'restore_held'});
    assert.equal(existsSync(join(f.source,'processing-owner.json')),false);
    const held=new DatabaseSync(join(f.source,'unit.sqlite'),{readOnly:true});try{assert.equal(held.prepare("SELECT value FROM config WHERE key='restore-hold'").get()!.value,'{}');}finally{held.close();}
  }finally{f.close();}
});
