import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,unlinkSync,renameSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createUnitEngine,openUnitEngine,unitHostDirectory,holdUnitForRestore} from '../src/unit.ts';
import {Engine} from '../src/engine/core.ts';
import {healthy} from '../src/backup.ts';
import {readUnitHostOperation} from '../src/unit-placement.ts';
const fixture=()=>{const root=mkdtempSync(join(tmpdir(),'memoir-placement-')),directory=join(root,'unit');return {root,directory,...createUnitEngine(directory,'Fictional placement','create')};};

test('incomplete host activation and missing or uninitialized database cannot bootstrap through descriptor constructors',()=>{
  for(const phase of ['activation','database-missing','database-empty','database-nonzero','ownership','descriptor'] as const){
    const f=fixture();f.engine.close();
    try{
      if(phase==='activation'){const db=new DatabaseSync(join(unitHostDirectory(f.directory),'catalog.sqlite'));db.prepare("DELETE FROM operations WHERE memoir=? AND kind='activated'").run(f.unit.memoir);db.close();}
      if(phase==='database-missing')renameSync(join(f.directory,'unit.sqlite'),join(f.root,'preserved.sqlite'));
      if(phase==='database-empty')writeFileSync(join(f.directory,'unit.sqlite'),'');
      if(phase==='database-nonzero'){
        renameSync(join(f.directory,'unit.sqlite'),join(f.root,'preserved.sqlite'));writeFileSync(join(f.directory,'unit.sqlite'),'',{mode:0o600});
        const db=new DatabaseSync(join(f.directory,'unit.sqlite'));db.exec('CREATE TABLE temporary_probe(x); DROP TABLE temporary_probe');db.close();
      }
      if(phase==='ownership'){
        const db=new DatabaseSync(join(f.directory,'unit.sqlite'));db.function('unit_host_admitted',()=>1);
        db.exec("DROP TRIGGER unit_descriptor_delete; DELETE FROM config WHERE key='unit-descriptor'");db.close();
      }
      if(phase==='descriptor')unlinkSync(join(f.directory,'unit.json'));
      assert.throws(()=>new Engine(join(f.directory,'unit.sqlite'),undefined,{unit:f.unit}),{code:'unit_fenced'});
      if(phase==='database-missing')assert.equal(existsSync(join(f.directory,'unit.sqlite')),false);
      assert.throws(()=>openUnitEngine(f.directory));
    }finally{rmSync(f.root,{recursive:true,force:true});}
  }
});

test('read-only integrity decoding needs no write admission function and raw unbound mutation refuses',()=>{
  const f=fixture();f.engine.close();
  try{
    const db=new DatabaseSync(join(f.directory,'unit.sqlite'),{readOnly:true});
    try{assert.doesNotThrow(()=>healthy(db));assert.throws(()=>db.exec("INSERT INTO config VALUES('raw','x')"),/unit_host_admitted/);}finally{db.close();}
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('unit binding and creation identity tampering refuse without repairing host authority',()=>{
  for(const file of ['creation','host-placement.json']){
    const f=fixture();f.engine.close();
    try{
      const host=join(unitHostDirectory(f.directory),'catalog.sqlite'),before=readFileSync(host);
      writeFileSync(join(f.directory,file),'{}');
      assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});assert.deepEqual(readFileSync(host),before);
    }finally{rmSync(f.root,{recursive:true,force:true});}
  }
});

test('restore hold is content-free and immutable, and ordinary writes stop while private retained inspection remains possible',()=>{
  const f=fixture();
  try{
    const input={memoir:f.unit.memoir,generation:1,operation:'reviewed-restore',processesStopped:true as const};
    const before=f.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all();
    const held=holdUnitForRestore(f.directory,input);assert.equal(held.kind,'restore');
    assert.deepEqual(holdUnitForRestore(f.directory,input),held);
    assert.throws(()=>holdUnitForRestore(f.directory,{...input,operation:'different'}),{code:'unit_already_fenced'});
    assert.throws(()=>f.engine.fund(f.unit.memoir,1,'blocked'),{code:'unit_fenced'});
    assert.throws(()=>f.engine.store.db.exec("INSERT INTO config VALUES('raw','x')"),/unit_fenced/);
    assert.deepEqual(f.engine.store.db.prepare('SELECT * FROM records ORDER BY id').all(),before);
    assert.equal(JSON.stringify(readUnitHostOperation(f.directory,f.unit,'hold')).includes('Fictional'),false);
  }finally{f.engine.close();rmSync(f.root,{recursive:true,force:true});}
});

for(const damage of ['corrupt','missing','empty'] as const)test(`restore hold preserves ${damage} contents without needing their database`,()=>{
  const f=fixture(),sibling=createUnitEngine(join(f.root,'sibling'),'Fictional sibling','create-sibling');
  const database=join(f.directory,'unit.sqlite');f.engine.close();
  const pristine=readFileSync(database);
  try{
    if(damage==='missing')renameSync(database,join(f.root,'preserved.sqlite'));
    else writeFileSync(database,damage==='empty'?'':'Fictional corrupt SQLite bytes');
    const damaged=existsSync(database)?readFileSync(database):null;
    const input={memoir:f.unit.memoir,generation:1,operation:'repair-damaged',processesStopped:true as const};
    const hold=holdUnitForRestore(f.directory,input);assert.equal(hold.kind,'restore');
    assert.deepEqual(holdUnitForRestore(f.directory,input),hold);
    assert.deepEqual(existsSync(database)?readFileSync(database):null,damaged);
    for(const suffix of ['-wal','-shm','-journal'])assert.equal(existsSync(database+suffix),false);
    assert.throws(()=>holdUnitForRestore(f.directory,{...input,operation:'different'}),{code:'unit_already_fenced'});
    sibling.engine.fund(sibling.unit.memoir,1,'sibling-continues');
    // Diagnostic external file replacement cannot clear the separately retained hold.
    writeFileSync(database,pristine,{mode:0o600});
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    assert.deepEqual(holdUnitForRestore(f.directory,input),hold);
  }finally{sibling.engine.close();rmSync(f.root,{recursive:true,force:true});}
});

test('restore hold requires the complete committed descriptor and surviving host authority',()=>{
  for(const damage of ['descriptor','descriptor-missing','manifest','creation','binding','activation','commit','head','superseded','catalog','staged'] as const){
    const f=fixture();f.engine.close();
    try{
      const catalog=join(unitHostDirectory(f.directory),'catalog.sqlite');
      if(damage==='descriptor'){
        const changed={...f.unit,editor:{...f.unit.editor,root:'p_'+'1'.repeat(32)}};
        writeFileSync(join(f.directory,'unit.json'),JSON.stringify(changed));
      }else if(damage==='descriptor-missing')renameSync(join(f.directory,'unit.json'),join(f.root,'retained-descriptor.json'));
      else if(damage==='manifest'){
        const path=join(f.directory,'installation.json'),m=JSON.parse(readFileSync(path,'utf8'));
        m.request.name='Uncommitted name';writeFileSync(path,JSON.stringify(m,null,2)+'\n');
      }else if(damage==='creation'||damage==='binding')writeFileSync(join(f.directory,damage==='binding'?'host-placement.json':damage),'{}');
      else if(damage==='catalog')renameSync(unitHostDirectory(f.directory),join(f.root,'retained-catalog'));
      else{
        const db=new DatabaseSync(catalog);
        try{
          if(damage==='superseded')db.prepare('UPDATE heads SET generation=2 WHERE memoir=?').run(f.unit.memoir);
          else if(damage==='head')db.prepare('DELETE FROM heads WHERE memoir=?').run(f.unit.memoir);
          else db.prepare('DELETE FROM operations WHERE memoir=? AND kind=?').run(f.unit.memoir,damage==='commit'?'creation-commit':'activated');
          if(damage==='staged')db.prepare('DELETE FROM heads WHERE memoir=?').run(f.unit.memoir);
        }finally{db.close();}
      }
      const before=existsSync(catalog)?readFileSync(catalog):null;
      assert.throws(()=>holdUnitForRestore(f.directory,{memoir:f.unit.memoir,generation:1,operation:'restore',processesStopped:true}),damage);
      assert.deepEqual(existsSync(catalog)?readFileSync(catalog):null,before,'refusal creates no authority');
    }finally{rmSync(f.root,{recursive:true,force:true});}
  }
});

test('restore hold works after activation even when creation completion publication was interrupted',()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-restore-activation-')),directory=join(root,'unit');
  try{
    assert.throws(()=>createUnitEngine(directory,'Fictional interrupted creation','create',{at:stage=>{if(stage==='activation-committed')throw Error('fictional crash');}}),/fictional crash/);
    assert.equal(existsSync(join(directory,'installation-complete.json')),false);
    const unit=JSON.parse(readFileSync(join(directory,'unit.json'),'utf8'));
    assert.equal(holdUnitForRestore(directory,{memoir:unit.memoir,generation:1,operation:'restore',processesStopped:true}).kind,'restore');
    assert.throws(()=>openUnitEngine(directory),{code:'unit_fenced'});
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('interruption after the host restore hold commits retries the same durable restriction',t=>{
  const f=fixture();f.engine.close();
  try{
    writeFileSync(join(f.directory,'unit.sqlite'),'Fictional corrupt bytes');
    const input={memoir:f.unit.memoir,generation:1,operation:'restore-crash',processesStopped:true as const};
    const catalog=join(unitHostDirectory(f.directory),'catalog.sqlite'),exec=DatabaseSync.prototype.exec;let injected=false;
    const mock=t.mock.method(DatabaseSync.prototype,'exec',function(this:DatabaseSync,sql:string){
      const result=exec.call(this,sql);
      if(this.location()===catalog&&sql==='COMMIT'&&!injected){injected=true;throw Error('fictional postcommit interruption');}
      return result;
    });
    assert.throws(()=>holdUnitForRestore(f.directory,input),/fictional postcommit/);mock.mock.restore();assert.equal(injected,true);
    const retained=readUnitHostOperation(f.directory,f.unit,'hold');
    assert.equal(retained.operation,input.operation);assert.deepEqual(holdUnitForRestore(f.directory,input),retained);
    assert.equal(readFileSync(join(f.directory,'unit.sqlite'),'utf8'),'Fictional corrupt bytes');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});
