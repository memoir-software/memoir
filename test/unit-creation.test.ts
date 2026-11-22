import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalUnit,type UnitCreationStage} from '../src/unit-creation.ts';
import {openUnitEngine,createUnitEngine} from '../src/unit.ts';
import {fixtureTeaching} from './helpers.ts';
const req={name:'Fictional workshop',account:'Fictional owner with spaces',endpoint:'http://127.0.0.1:8199/v1/commands'};
const options={systemPages:fixtureTeaching};
function directory(){return join(mkdtempSync(join(realpathSync(tmpdir()),'memoir-test-unit-create-')),'unit');}
const stages:UnitCreationStage[]=['host','staged','reserved','manifest','files','schema','prepared','data-committed','committed','delivered','descriptor','activation-committed','activated'];
for(const stage of stages)test(`clean unit creation resumes at ${stage} without duplicating ownership`,()=>{
 const path=directory();let failed=false;
 assert.throws(()=>createLocalUnit(path,'unit-installation',req,{...options,at:point=>{if(point===stage){failed=true;throw Error('injected');}}}),/injected/);assert.equal(failed,true);
 if(!['activation-committed','activated'].includes(stage))assert.throws(()=>openUnitEngine(path));
 const r=createLocalUnit(path,'unit-installation',req,options);assert.equal(r.state,'complete');
 const c=JSON.parse(readFileSync(r.connection!,'utf8'));assert.equal(c.name,'unit-installation');assert.equal(c.identity,r.memoir);
 const e=openUnitEngine(path);try{
  assert.equal(e.store.list('account').length,1);assert.equal(e.store.list('credential').length,1);assert.equal(e.designatedOwner(r.memoir).id,r.account);
  assert.equal(e.connectionAccess(c.token).account,r.account);assert.equal(e.store.list('memoir').length,3);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='founded'").get()!.n,1);
 }finally{e.close();}
 assert.deepEqual(createLocalUnit(path,'unit-installation',req,options),r);
});
test('factory completed retry returns a writable engine without founding again',()=>{
 const path=directory(),first=createUnitEngine(path,'Fictional', 'unit-installation',options);first.engine.fund(first.unit.memoir,12,'fund');first.engine.close();
 const second=createUnitEngine(path,'Fictional','unit-installation',options);try{assert.equal(second.unit.memoir,first.unit.memoir);second.engine.fund(second.unit.memoir,7,'fund2');assert.equal(second.engine.store.list('memoir').length,3);}finally{second.engine.close();}
});
test('completed private output rejects changed exact bytes and reports superseded access',()=>{
 const path=directory(),r=createLocalUnit(path,'workshop',req,options),original=readFileSync(r.connection!,'utf8');
 writeFileSync(r.connection!,original+' ');assert.throws(()=>createLocalUnit(path,'workshop',req,options),{code:'unit_creation_file_changed'});writeFileSync(r.connection!,original);
 const e=openUnitEngine(path);try{e.replaceCredentialSecret(r.account!,null);}finally{e.close();}
 const again=createLocalUnit(path,'workshop',req,options);assert.equal(again.state,'superseded');assert.equal(again.connection,undefined);assert.equal(readFileSync(r.connection!,'utf8'),original);
});

test('lost committed database cannot mint a replacement owner before host commit marker',()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='data-committed')throw Error('injected');}}),/injected/);
 writeFileSync(join(path,'unit.sqlite'),'');
 assert.throws(()=>createLocalUnit(path,'create',req,options),{code:'unit_creation_database_missing'});
});

test('incomplete installation refuses unknown retained files before activation',()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='manifest')throw Error('injected');}}),/injected/);
 writeFileSync(join(path,'unknown-private-file'),'preserve this evidence',{mode:0o600});
 assert.throws(()=>createLocalUnit(path,'create',req,options),{code:'unit_creation_artifact_unsupported'});assert.throws(()=>openUnitEngine(path));
 assert.equal(readFileSync(join(path,'unknown-private-file'),'utf8'),'preserve this evidence');
});

test('pre-reservation private staging binds one request to the destination',()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='staged')throw Error('injected');}}),/injected/);
 for(const changed of [{...req,name:'Another name'},{...req,account:'Another owner'},{...req,endpoint:'http://127.0.0.1:8200/v1/commands'}])
  assert.throws(()=>createLocalUnit(path,'create',changed,options),{code:'unit_creation_invalid'});
 assert.throws(()=>createLocalUnit(path,'different-key',req,options),{code:'unit_creation_invalid'});
 assert.equal(createLocalUnit(path,'create',req,options).state,'complete');
});

test('orphaned host creation operations cannot reconstruct a lost placement',()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='reserved')throw Error('injected');}}),/injected/);
 const db=new DatabaseSync(join(path,'..','.memoir-placements','catalog.sqlite'));db.exec('DELETE FROM placements');db.close();
 assert.throws(()=>createLocalUnit(path,'create',req,options),{code:'unit_host_enrollment_refused'});
});
test('unfinished database with unreceipted retained effects is never adopted as pristine',()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='schema')throw Error('injected');}}),/injected/);
 const db=new DatabaseSync(join(path,'unit.sqlite'));db.function('unit_host_admitted',()=>1);db.function('unit_installing_corpus',()=>0);db.function('unit_updating_corpus',()=>0);
 const unit=JSON.parse(readFileSync(join(path,'installation.json'),'utf8')).unit;
 db.prepare("INSERT INTO records VALUES('unexpected','source',?,'','','active','{}',NULL)").run(unit.memoir);db.close();
 assert.throws(()=>createLocalUnit(path,'create',req,options),{code:'unit_creation_receipt_missing'});
});

for(const zeroed of [false,true])test(`retained creation commit refuses missing schema evidence before database writes (${zeroed?'zeroed':'intact'} database)`,()=>{
 const path=directory();assert.throws(()=>createLocalUnit(path,'create',req,{...options,at:s=>{if(s==='committed')throw Error('injected');}}),/injected/);
 const host=join(path,'..','.memoir-placements','catalog.sqlite'),catalog=new DatabaseSync(host);
 catalog.exec("DELETE FROM operations WHERE kind='creation-schema'");catalog.close();
 const database=join(path,'unit.sqlite');if(zeroed)writeFileSync(database,'');const before=readFileSync(database);
 assert.throws(()=>createLocalUnit(path,'create',req,options),{code:'unit_creation_evidence_missing'});
 assert.deepEqual(readFileSync(database),before);
 const retained=new DatabaseSync(host,{readOnly:true});try{
  assert.equal(retained.prepare("SELECT count(*) n FROM operations WHERE kind='creation-schema'").get()!.n,0);
  assert.equal(retained.prepare('SELECT count(*) n FROM heads').get()!.n,0);
 }finally{retained.close();}
});
