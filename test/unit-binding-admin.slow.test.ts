import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {chmodSync,existsSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {localAdmin} from '../src/local-admin.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine,unitHostDirectory} from '../src/unit.ts';
import {holdUnitHostPlacement} from '../src/unit-placement.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {validateDeletionNotice,type UnitPlacementTrust} from '../src/unit-lifecycle-contract.ts';
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-bind-admin-')),directory=join(root,'workshop');
  const endpoint='http://127.0.0.1:9/v1/commands';
  const created=createLocalUnit(directory,'workshop',{name:'Private workshop name',account:'Private owner name',endpoint});
  const input={memoir:created.memoir,generation:1,privateKey:key()},request=join(root,'request.json'),authority=join(directory,'placement-authority.json');
  const write=(value:unknown=input)=>writeFileSync(request,JSON.stringify(value),{mode:0o600});write();
  const call=()=>localAdmin(['unit-bind',directory,request]) as UnitPlacementTrust;
  return {root,directory,created,endpoint,input,request,authority,write,call,close(){rmSync(root,{recursive:true,force:true});}};
}
const admin=fileURLToPath(new URL('../src/local-admin.ts',import.meta.url));
function cli(directory:string,request:string){
  const result=spawnSync(process.execPath,['--no-warnings',admin,'unit-bind',directory,request],{encoding:'utf8',timeout:120_000});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);return result;
}
function rows(directory:string){
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{return db.prepare('SELECT * FROM records ORDER BY id').all();}finally{db.close();}
}

test('private native binding publishes only the deliberate key and preserves exact retry',()=>{
  const f=fixture();try{
    assert.equal(existsSync(f.authority),false);
    const engine=openUnitEngine(f.directory);engine.close();assert.equal(existsSync(f.authority),false);
    const before=rows(f.directory),connection=readFileSync(join(f.directory,'connection.json'),'utf8');
    const trust=f.call();assert.deepEqual(trust,{memoir:f.created.memoir,generation:1,publicKey:publicSigningKey(f.input.privateKey)});
    const body=readFileSync(f.authority,'utf8');
    assert.deepEqual(JSON.parse(body),{format:'memoir-placement-authority-1',...f.input});
    assert.deepEqual(f.call(),trust);assert.equal(readFileSync(f.authority,'utf8'),body);
    f.write({...f.input,privateKey:key()});assert.throws(f.call,{code:'operation_key_reused'});
    assert.equal(readFileSync(f.authority,'utf8'),body);assert.deepEqual(rows(f.directory),before);
    assert.equal(readFileSync(join(f.directory,'connection.json'),'utf8'),connection);
  }finally{f.close();}
});

test('native binding rejects envelope, selected identity/generation and invalid signing material',()=>{
  const f=fixture();try{
    for(const value of [null,[],{}, {...f.input,extra:'private'}, {memoir:f.input.memoir,generation:1}]){
      f.write(value);assert.throws(f.call,{code:'binding_inputs'});assert.equal(existsSync(f.authority),false);
    }
    for(const value of [{...f.input,memoir:'m_'+'0'.repeat(32)},{...f.input,generation:2},{...f.input,generation:'1'}]){
      f.write(value);assert.throws(f.call,{code:'unit_generation_mismatch'});assert.equal(existsSync(f.authority),false);
    }
    for(const privateKey of [null,publicSigningKey(f.input.privateKey),{...f.input.privateKey,d:key().d},{...f.input.privateKey,kid:'extra'}]){
      f.write({...f.input,privateKey});assert.throws(f.call,{code:'delegated_configuration'});assert.equal(existsSync(f.authority),false);
    }
  }finally{f.close();}
});

test('native binding retains private-path/parser/arity refusal without publishing a key',()=>{
  const f=fixture();try{
    chmodSync(f.request,0o644);assert.throws(f.call,{code:'private_file_required'});chmodSync(f.request,0o600);
    const link=join(f.root,'linked.json');symlinkSync(f.request,link);
    assert.throws(()=>localAdmin(['unit-bind',f.directory,link]),{code:'symlink_refused'});
    for(const raw of ['{"private":"unfinished','{"memoir":"one","memoir":"two"}',' '.repeat(256*1024)+'{}']){
      writeFileSync(f.request,raw);assert.throws(f.call,{code:'invalid_private_manifest'});
    }
    f.write();assert.throws(()=>localAdmin(['unit-bind',f.directory]),{code:'usage'});
    assert.throws(()=>localAdmin(['unit-bind',f.directory,f.request,'--dry-run']),{code:'usage'});
    assert.equal(existsSync(f.authority),false);
  }finally{f.close();}
});

test('binding never reconstructs missing host authority or bypasses retained host holds',()=>{
  const missing=fixture();try{
    const catalog=join(unitHostDirectory(missing.directory),'catalog.sqlite');renameSync(catalog,catalog+'.held');
    assert.throws(missing.call);assert.equal(existsSync(catalog),false);assert.equal(existsSync(missing.authority),false);
  }finally{missing.close();}
  for(const kind of ['restore','fenced'] as const){
    const f=fixture();try{
      const unit=JSON.parse(readFileSync(join(f.directory,'unit.json'),'utf8'));
      holdUnitHostPlacement(f.directory,unit,kind,'hold-workshop');
      assert.throws(f.call,{code:'unit_fenced'});assert.equal(existsSync(f.authority),false);
    }finally{f.close();}
  }
});

test('actual CLI clean creation, binding and logical deletion preserve keys and safe failure output',()=>{
  const f=fixture();try{
    const first=cli(f.directory,f.request);assert.equal(first.status,0);assert.equal(first.stderr,'');
    const trust=JSON.parse(first.stdout);assert.deepEqual(trust,{memoir:f.created.memoir,generation:1,publicKey:publicSigningKey(f.input.privateKey)});
    const credential=JSON.parse(readFileSync(join(f.directory,'connection.json'),'utf8')).token;
    for(const value of [f.input.privateKey.d!,credential,f.directory,f.request,f.created.editor,'Private workshop name','Private owner name'])assert.equal(first.stdout.includes(value),false);
    const body=readFileSync(f.authority,'utf8'),replay=cli(f.directory,f.request);
    assert.equal(replay.status,0);assert.deepEqual(JSON.parse(replay.stdout),trust);assert.equal(readFileSync(f.authority,'utf8'),body);
    f.write({...f.input,privateKey:key()});const refused=cli(f.directory,f.request);
    assert.equal(refused.status,1);assert.equal(refused.stdout,'');
    const error=JSON.parse(refused.stderr);assert.equal(error.error,'operation_key_reused');
    assert.match(error.message,/key may already be published/);assert.match(error.message,/retry the same inputs/);assert.doesNotMatch(error.message,/use a new name/);
    for(const value of [f.input.privateKey.d!,credential,f.directory,f.request])assert.equal(refused.stderr.includes(value),false);
    f.write();const deletion=join(f.root,'delete.json');writeFileSync(deletion,JSON.stringify({memoir:f.created.memoir,generation:1,operation:'delete-workshop',processesStopped:true}),{mode:0o600});
    assert.equal(validateDeletionNotice(localAdmin(['unit-delete',f.directory,deletion]) as any).generation,2);
    assert.equal(readFileSync(f.authority,'utf8'),body);assert.equal(existsSync(join(f.directory,'unit.sqlite')),true);
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});assert.throws(f.call,{code:'unit_fenced'});
  }finally{f.close();}
});
