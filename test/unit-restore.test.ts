import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,openUnitEngine,holdUnitForRestore,unitHostDirectory} from '../src/unit.ts';
import {prepareUnitRestore,restoreUnit} from '../src/unit-restore.ts';
import {fileDigest} from '../src/snapshot-files.ts';
import {readUnitHostOperation,completeUnitHostRestore} from '../src/unit-placement.ts';
import {row,id,type MemoirError} from '../src/store.ts';
import {renderPage} from '../src/pages.ts';
import {fixtureTeaching,prepare,worker} from './helpers.ts';
const key=()=>crypto.randomUUID();
function fixture(){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-restore-')),directory=join(root,'unit');
  const {engine:e,unit}=createUnitEngine(directory,'Fictional restoration',key(),{systemPages:fixtureTeaching});
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner');e.fund(unit.memoir,10000,key());
  const member=e.createCredential(unit.memoir,'Fictional reader');
  e.close();
  // The existing producer publishes two independently sourced revisions in each
  // audience. Restoration must preserve used memory, not orphan source rows.
  const producer=spawnSync(process.execPath,['test/fixtures/unit-package-history.ts',directory],{encoding:'utf8',timeout:120_000});
  assert.equal(producer.error,undefined);assert.equal(producer.signal,null);assert.equal(producer.status,0,producer.stderr);
  const used=openUnitEngine(directory);
  const histories=[unit.ordinary.root,unit.editor.root].map(page=>{
    const revisions=used.store.list('revision',{parent:page}).filter(r=>r.data.reason.startsWith('pub_'));
    assert.equal(revisions.length,2);
    const sources=used.store.list('source',{memoir:used.page(page).memoir});assert.equal(sources.length,2);
    return {page,body:used.page(page).body,revisions,sources};
  });
  assert.equal(used.store.list('publication').length,4);
  assert.ok(used.store.list('task').every(t=>t.state==='finished'));
  used.close();
  const request={memoir:unit.memoir,generation:1,operation:'same-placement-restore',processesStopped:true as const,destination:join(root,'recovery')};
  return {root,directory,unit,owner,member,histories,request,database:join(directory,'unit.sqlite')};
}
/** Fresh contexts exercise both restored audiences with the retained credentials. */
function freshUse(f:ReturnType<typeof fixture>){
  const e=openUnitEngine(f.directory);
  try{
    const reader=e.contexts.open(f.member.token,key()),owner=e.contexts.open(f.owner.token,key());
    for(const s of [reader,owner])prepare(e,s.token,s.entry);
    for(const [i,expected] of f.histories.entries()){
      const token=i===0?reader.token:owner.token;
      // The roots have no canonical ancestor. Entry preparation is already read.
      const current=e.read(token,expected.page);assert.equal(current.status,'delivered');
      if(current.status!=='delivered')throw Error('Restored current page was withheld');
      assert.equal(current.markdown,renderPage({...e.page(expected.page),body:expected.body},true));
      const listed=e.pageHistory(token,expected.page).revisions;
      assert.deepEqual(listed.filter(r=>r.publication).map(r=>r.revision).sort(),expected.revisions.map(r=>r.id).sort());
      for(const revision of expected.revisions){
        const historical=e.historyRead(token,expected.page,revision.id);assert.equal(historical.status,'delivered');
        if(historical.status!=='delivered')throw Error('Restored published history was withheld');
        assert.equal(historical.markdown,renderPage(revision.data.page,true));
        assert.equal(historical.publication,revision.data.reason);
        assert.deepEqual(e.store.get(revision.id),revision);
      }
      for(const source of expected.sources){
        assert.equal(e.sourceRead(token,source.id).content,source.data.content);
        assert.deepEqual(e.store.get(source.id),source);
      }
    }
    const privateHistory=f.histories[1];
    const refusal=(action:()=>unknown)=>{
      let caught:MemoirError|undefined;try{action();}catch(error){caught=error as MemoirError;}
      assert.equal(caught?.code,'unavailable');return {code:caught!.code,message:caught!.message};
    };
    for(const [privateCall,unknownCall] of [
      [()=>e.read(reader.token,privateHistory.page),()=>e.read(reader.token,'p_'+'0'.repeat(32))],
      [()=>e.pageHistory(reader.token,privateHistory.page),()=>e.pageHistory(reader.token,'p_'+'0'.repeat(32))],
      [()=>e.historyRead(reader.token,privateHistory.page,privateHistory.revisions[0].id),()=>e.historyRead(reader.token,'p_'+'0'.repeat(32),'rev_unknown')],
      [()=>e.sourceRead(reader.token,privateHistory.sources[0].id),()=>e.sourceRead(reader.token,'s_'+'0'.repeat(32))],
    ])assert.deepEqual(refusal(privateCall),refusal(unknownCall));
    assert.doesNotMatch(JSON.stringify(e.exportMemoir(reader.token,f.unit.memoir)),/Private editor exact|Private editor fictional knowledge/);
  }finally{e.close();}
}
function rows(path:string){const db=new DatabaseSync(path,{readOnly:true});try{return Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r=>[String(r.name),db.prepare(`SELECT * FROM "${String(r.name).replaceAll('"','""')}" ORDER BY rowid`).all()]));}finally{db.close();}}
function binding(f:ReturnType<typeof fixture>){return {...f.request,commitment:prepareUnitRestore(f.directory,f.request).commitment};}

for(const damage of ['corrupt','missing','empty','sidecars'] as const)test(`bound restore recovers ${damage} contents, exact private/source/history state and preserves raw damage`,()=>{
  const f=fixture(),sibling=createUnitEngine(join(f.root,'sibling'),'Fictional sibling','sibling',{systemPages:fixtureTeaching});sibling.engine.close();
  try{
    const before=rows(f.database),siblingBefore=readFileSync(join(f.root,'sibling','unit.sqlite')),input=binding(f),snapshot=fileDigest(join(f.request.destination,'snapshot.sqlite'));
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    if(damage==='missing')renameSync(f.database,join(f.root,'retained-before-damage.sqlite'));
    else writeFileSync(f.database,damage==='empty'?'':'Fictional damaged main');
    if(damage==='sidecars')for(const suffix of ['-wal','-shm','-journal'])writeFileSync(f.database+suffix,'Fictional raw '+suffix,{mode:0o600});
    const damaged=['unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.sqlite-journal'].filter(p=>existsSync(join(f.directory,p))).map(path=>({path,bytes:readFileSync(join(f.directory,path))}));
    assert.equal(restoreUnit(f.directory,input).state,'active');assert.deepEqual(rows(f.database),before);
    for(const old of damaged){assert.deepEqual(readFileSync(join(f.request.destination,'preserved',old.path)),old.bytes);assert.deepEqual(readFileSync(join(f.request.destination,'displaced',old.path)),old.bytes);}
    assert.equal(fileDigest(join(f.request.destination,'snapshot.sqlite')),snapshot);assert.deepEqual(readFileSync(join(f.root,'sibling','unit.sqlite')),siblingBefore);
    freshUse(f);
    const receipt=readUnitHostOperation(f.directory,f.unit,'restore-completed');assert.equal(receipt.hold.kind,'restore');assert.equal(readUnitHostOperation(f.directory,f.unit,'hold'),undefined);
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('completed retry preserves newer writes and observes a later hold without clearing it',()=>{
  const f=fixture();try{
    const input=binding(f);restoreUnit(f.directory,input);const e=openUnitEngine(f.directory);e.fund(f.unit.memoir,7,'later-write');e.close();const newer=readFileSync(f.database);
    assert.equal(restoreUnit(f.directory,input).state,'active');assert.deepEqual(readFileSync(f.database),newer);
    holdUnitForRestore(f.directory,{...f.request,operation:'later-hold'});
    assert.equal(restoreUnit(f.directory,input).state,'held');assert.deepEqual(readFileSync(f.database),newer);assert.equal(readUnitHostOperation(f.directory,f.unit,'hold').operation,'later-hold');
    assert.throws(()=>holdUnitForRestore(f.directory,f.request),{code:'operation_key_reused'});
    assert.throws(()=>prepareUnitRestore(f.directory,{...f.request,operation:'new-capture',destination:join(f.root,'other')}),{code:'unit_restore_binding'});
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

for(const stage of ['installation-planned','family-preserved','files-installed','released'] as const)test(`interruption at ${stage} preserves a recoverable exact installation`,()=>{
  const f=fixture();try{
    const before=rows(f.database),input=binding(f),snapshot=fileDigest(join(f.request.destination,'snapshot.sqlite'));writeFileSync(f.database,'Fictional damaged main');
    assert.throws(()=>restoreUnit(f.directory,input,{at:at=>{if(at===stage)throw Error('fictional interruption');}}),/fictional interruption/);
    if(stage!=='released')assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    assert.equal(restoreUnit(f.directory,input).state,'active');assert.equal(readFileSync(join(f.request.destination,'preserved','unit.sqlite'),'utf8'),'Fictional damaged main');
    assert.deepEqual(rows(f.database),before);assert.equal(fileDigest(join(f.request.destination,'snapshot.sqlite')),snapshot);freshUse(f);
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('postcommit capture retry uses retained bytes; precommit interrupted capture never recaptures changed data',()=>{
  for(const stage of ['capture-requested','capture-committed'] as const){const f=fixture();try{
    const before=rows(f.database);
    assert.throws(()=>prepareUnitRestore(f.directory,f.request,{at:at=>{if(at===stage)throw Error('fictional interruption');}}),/fictional interruption/);
    writeFileSync(f.database,'Damaged after capture attempt');
    if(stage==='capture-requested'){
      assert.throws(()=>prepareUnitRestore(f.directory,f.request),{code:'unit_restore_interrupted'});
      assert.equal(readFileSync(f.database,'utf8'),'Damaged after capture attempt');
      assert.equal(readUnitHostOperation(f.directory,f.unit,'restore-capture'),undefined);
      assert.equal(readUnitHostOperation(f.directory,f.unit,'hold').operation,f.request.operation);
      assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
    }else{
      const snapshot=fileDigest(join(f.request.destination,'snapshot.sqlite')),retry=prepareUnitRestore(f.directory,f.request);
      assert.equal(restoreUnit(f.directory,{...f.request,commitment:retry.commitment}).state,'active');
      assert.deepEqual(rows(f.database),before);assert.equal(fileDigest(join(f.request.destination,'snapshot.sqlite')),snapshot);freshUse(f);
    }
  }finally{rmSync(f.root,{recursive:true,force:true});}}
});

test('unbound older data, changed artifact set/modes, damaged snapshot and missing/current authority refuse held',()=>{
  for(const change of ['request','snapshot','artifact','mode','catalog','head','hold','creation','descriptor','missing-snapshot'] as const){const f=fixture();try{
    const input=binding(f),catalog=join(unitHostDirectory(f.directory),'catalog.sqlite');
    if(change==='snapshot')writeFileSync(join(f.request.destination,'snapshot.sqlite'),'Unbound older data');
    if(change==='missing-snapshot')renameSync(join(f.request.destination,'snapshot.sqlite'),join(f.root,'retained-snapshot.sqlite'));
    if(change==='artifact')writeFileSync(join(f.directory,'new-private-file'),'new work',{mode:0o600});
    if(change==='mode')chmodSync(join(f.directory,'creation'),0o400);
    if(change==='creation')writeFileSync(join(f.directory,'creation'),'changed creation');
    if(change==='descriptor')writeFileSync(join(f.directory,'unit.json'),JSON.stringify({...f.unit,editor:{...f.unit.editor,root:'p_'+'0'.repeat(32)}}));
    if(change==='catalog')renameSync(unitHostDirectory(f.directory),join(f.root,'retained-catalog'));
    if(change==='head'||change==='hold'){const db=new DatabaseSync(catalog);db.prepare(change==='head'?'DELETE FROM heads WHERE memoir=?':"DELETE FROM operations WHERE memoir=? AND kind='hold'").run(f.unit.memoir);db.close();}
    const expectedCode={request:'unit_restore_binding',snapshot:'unit_restore_artifact_changed',artifact:'unit_restore_binding',mode:'unit_restore_binding',catalog:'ENOENT',head:'unit_restore_binding',hold:'unit_host_invalid',creation:'unit_restore_binding',descriptor:'unit_restore_binding','missing-snapshot':'ENOENT'}[change];
    const before=readFileSync(f.database);
    assert.throws(()=>restoreUnit(f.directory,change==='request'?{...input,operation:'another'}:input),{code:expectedCode},change);
    assert.deepEqual(readFileSync(f.database),before);
    if(change!=='catalog'&&change!=='hold'){
      assert.equal(readUnitHostOperation(f.directory,f.unit,'hold').operation,f.request.operation);
      assert.equal(readUnitHostOperation(f.directory,f.unit,'restore-completed'),undefined);
    }
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});

  }finally{rmSync(f.root,{recursive:true,force:true});}}
});

test('active incidents, DB holds, unsettled/unknown work, nonempty runtime and source fencing cannot be restored by this scope',()=>{
  for(const restriction of ['incident','hold','task','malformed-task','usage','runtime','fenced'] as const){const f=fixture();try{
    const e=openUnitEngine(f.directory);
    if(restriction==='incident')e.store.put(row('incident',id('incident'),f.unit.memoir,{reason:'Fictional active incident'}));
    if(restriction==='hold')e.store.db.exec("INSERT INTO config VALUES('integrity-halt','fictional')");
    if(restriction==='task'){const active=worker(e,f.unit.memoir,undefined,'report');assert.equal(e.store.get(active.task)!.state,'running');assert.ok(e.store.get(active.task)!.data.activeSession);}
    if(restriction==='malformed-task')e.store.put(row('task',id('task'),f.unit.memoir,{activeSession:'unfinished'}));
    if(restriction==='usage'){const completed=e.store.list('task',{memoir:f.unit.memoir})[0];assert.equal(completed.state,'finished');e.funding.recordUsage(completed.id,'fictional-unknown-call',null);assert.equal(e.store.get(`usage:${completed.id}:fictional-unknown-call`)!.state,'unknown');}
    e.close();
    if(restriction==='runtime'){mkdirSync(join(f.directory,'durable'),{mode:0o700});writeFileSync(join(f.directory,'durable','retained.sqlite'),'Opaque retained runtime',{mode:0o600});}
    if(restriction==='fenced'){const db=new DatabaseSync(f.database);db.function('unit_host_admitted',()=>1);db.function('unit_placement_change',(_before,_after)=>1);db.prepare("UPDATE config SET value=? WHERE key='unit-placement'").run(JSON.stringify({memoir:f.unit.memoir,generation:1,lifecycle:'fenced',operation:'other'}));db.close();}
    const expectedCode={incident:'unit_restore_held',hold:'unit_restore_held',task:'handover_unsettled','malformed-task':'handover_unsettled',usage:'handover_unsettled',runtime:'unit_restore_runtime_unsupported',fenced:'unit_restore_held'}[restriction];
    const before=rows(f.database);
    assert.throws(()=>prepareUnitRestore(f.directory,f.request),{code:expectedCode},restriction);
    assert.deepEqual(rows(f.database),before,'capture refusal does not settle or discard unsafe work');
    assert.equal(readUnitHostOperation(f.directory,f.unit,'hold').operation,f.request.operation);
    assert.equal(readUnitHostOperation(f.directory,f.unit,'restore-completed'),undefined);
    assert.throws(()=>openUnitEngine(f.directory),{code:'unit_fenced'});
  }finally{rmSync(f.root,{recursive:true,force:true});}}
});

test('direct final-release helper refuses a planned installation before damaged content is replaced',()=>{
  const f=fixture();try{
    const input=binding(f);writeFileSync(f.database,'Fictional damaged database');
    assert.throws(()=>restoreUnit(f.directory,input,{at:at=>{if(at==='installation-planned')throw Error('fictional interruption');}}),/fictional interruption/);
    assert.throws(()=>completeUnitHostRestore(f.directory,f.unit,input.commitment),{code:'unit_restore_artifact_changed'});
    assert.equal(readUnitHostOperation(f.directory,f.unit,'hold').kind,'restore');
    assert.equal(restoreUnit(f.directory,input).state,'active');
  }finally{rmSync(f.root,{recursive:true,force:true});}
});

test('live and dangling symlink database family members refuse before SQLite opens or raw preservation',()=>{
  for(const phase of ['prepare','restore'] as const)for(const suffix of ['-wal','-shm','-journal'])for(const dangling of [true,false]){
    const f=fixture();try{
      const input=phase==='restore'?binding(f):null,outside=join(f.root,'outside');if(!dangling)writeFileSync(outside,'Outside sentinel',{mode:0o600});
      if(existsSync(f.database+suffix))renameSync(f.database+suffix,join(f.root,'retained-original'+suffix));
      symlinkSync(outside,f.database+suffix);const before=readFileSync(f.database);
      assert.throws(()=>phase==='prepare'?prepareUnitRestore(f.directory,f.request):restoreUnit(f.directory,input!),{code:'symlink_refused'});
      assert.deepEqual(readFileSync(f.database),before);if(!dangling)assert.equal(readFileSync(outside,'utf8'),'Outside sentinel');
    }finally{rmSync(f.root,{recursive:true,force:true});}
  }
});
