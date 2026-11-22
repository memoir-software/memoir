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
import {openUnitEngine} from '../src/unit.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {readUnitHostDeletion} from '../src/unit-placement.ts';
import {unitDeletionNotice,type UnitDeletionInput} from '../src/unit-deletion.ts';
import {validateDeletionNotice,type UnitDeletionNotice} from '../src/unit-lifecycle-contract.ts';

function fixture(bound=true){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-delete-admin-')),directory=join(root,'workshop');
  const endpoint='http://127.0.0.1:9/v1/commands';
  const created=createLocalUnit(directory,'workshop',{name:'Private workshop name',account:'Private owner name',endpoint});
  const privateKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
  if(bound)bindUnitPlacementAuthority(directory,{memoir:created.memoir,generation:1,privateKey});
  const input:UnitDeletionInput={memoir:created.memoir,generation:1,operation:'delete-workshop',processesStopped:true};
  const request=join(root,'request.json');
  const write=(value:unknown=input)=>writeFileSync(request,JSON.stringify(value),{mode:0o600});write();
  const call=()=>localAdmin(['unit-delete',directory,request]) as UnitDeletionNotice;
  return {root,directory,created,privateKey,input,request,write,call,close(){rmSync(root,{recursive:true,force:true});}};
}
function rows(directory:string){
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  try{return db.prepare('SELECT * FROM records ORDER BY id').all();}finally{db.close();}
}
const admin=fileURLToPath(new URL('../src/local-admin.ts',import.meta.url));
function cli(directory:string,request:string){
  const result=spawnSync(process.execPath,['--no-warnings',admin,'unit-delete',directory,request],{encoding:'utf8',timeout:120_000});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);return result;
}

test('native admin deletion preserves selected records and files while fencing existing handles',()=>{
  const f=fixture(),engine=openUnitEngine(f.directory);try{
    const before=rows(f.directory),names=['unit.json','placement-authority.json','connection.json','connection.prepared.json'];
    const files=names.map(name=>[name,readFileSync(join(f.directory,name),'utf8')] as const);
    const notice=f.call();assert.equal(validateDeletionNotice(notice).generation,2);
    assert.deepEqual(rows(f.directory),before);
    for(const [name,body] of files)assert.equal(readFileSync(join(f.directory,name),'utf8'),body);
    assert.throws(()=>engine.store.requireActiveUnit(),{code:'unit_fenced'});
    assert.throws(()=>engine.store.transaction(()=>undefined),{code:'unit_fenced'});
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    assert.deepEqual(f.call(),notice);
    assert.deepEqual(unitDeletionNotice(f.root,{memoir:f.created.memoir,generation:1}),notice);
  }finally{engine.close();f.close();}
});

test('native admin reuses exact five-field validation and cannot invent placement signing authority',()=>{
  const f=fixture();try{
    for(const value of [{...f.input,processesStopped:false},{...f.input,extra:'private payload'},{memoir:f.input.memoir}]){
      f.write(value);assert.throws(f.call,{code:'deletion_inputs'});
      assert.equal(readUnitHostDeletion(f.root,f.input),undefined);
    }
    f.write({...f.input,generation:2});assert.throws(f.call,{code:'unit_generation_mismatch'});
    f.write();assert.equal(validateDeletionNotice(f.call()).generation,2);
  }finally{f.close();}
  const unbound=fixture(false);try{
    assert.equal(existsSync(join(unbound.directory,'placement-authority.json')),false);
    assert.throws(unbound.call,{code:'delegated_configuration'});
    assert.equal(existsSync(join(unbound.directory,'placement-authority.json')),false);
    assert.equal(readUnitHostDeletion(unbound.root,unbound.input),undefined);
    const engine=openUnitEngine(unbound.directory);engine.close();
  }finally{unbound.close();}
});

test('native admin refuses nonprivate, linked and malformed requests before deletion; arity never applies',()=>{
  const f=fixture();try{
    chmodSync(f.request,0o644);assert.throws(f.call,{code:'private_file_required'});chmodSync(f.request,0o600);
    const linked=join(f.root,'linked.json');symlinkSync(f.request,linked);
    assert.throws(()=>localAdmin(['unit-delete',f.directory,linked]),{code:'symlink_refused'});
    writeFileSync(f.request,'{"private":"unfinished');assert.throws(f.call,{code:'invalid_private_manifest'});
    f.write();assert.throws(()=>localAdmin(['unit-delete',f.directory,f.request,'--dry-run']),{code:'usage'});
    assert.throws(()=>localAdmin(['unit-delete',f.directory]),{code:'usage'});
    assert.equal(readUnitHostDeletion(f.root,f.input),undefined);
  }finally{f.close();}
});

test('actual CLI returns the retained notice after absent unit files and keeps failures private',()=>{
  const f=fixture();try{
    const first=cli(f.directory,f.request);assert.equal(first.status,0);assert.equal(first.stderr,'');
    const notice=JSON.parse(first.stdout) as UnitDeletionNotice;assert.equal(validateDeletionNotice(notice).generation,2);
    const credential=JSON.parse(readFileSync(join(f.directory,'connection.json'),'utf8')).token;
    for(const value of [f.directory,f.created.editor,f.created.index,credential,f.privateKey.d!,'Private workshop name','Private owner name'])
      assert.equal(first.stdout.includes(value),false);
    const retained=join(f.root,'held-workshop');renameSync(f.directory,retained);
    const replay=cli(f.directory,f.request);assert.equal(replay.status,0);assert.deepEqual(JSON.parse(replay.stdout),notice);
    assert.equal(existsSync(join(retained,'unit.sqlite')),true);
    f.write({...f.input,operation:'changed-private-operation'});
    const refused=cli(f.directory,f.request);assert.equal(refused.status,1);assert.equal(refused.stdout,'');
    const error=JSON.parse(refused.stderr);assert.equal(error.error,'operation_key_reused');
    assert.match(error.message,/terminal decision may already be committed/);assert.match(error.message,/retry the same request/);
    assert.doesNotMatch(error.message,/use a new name/);
    for(const value of [f.directory,f.request,'changed-private-operation',f.privateKey.d!])assert.equal(refused.stderr.includes(value),false);
  }finally{f.close();}
});
