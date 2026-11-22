import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {chmodSync,copyFileSync,mkdtempSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {createUnitEngine,fenceUnitSource,unitHostDirectory} from '../src/unit.ts';
import {releasedStorage} from './released-storage.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {storedRow} from '../src/content.ts';
import {digest} from '../src/store.ts';
import {createHash} from 'node:crypto';
import {archiveInput,type UnitArchiveSeed} from '../src/archive-storage.ts';
import {fixtureTeaching} from './helpers.ts';

const key=()=>crypto.randomUUID();
const root=()=>mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-schema-'));
const check=(path:string)=>checkUnitDatabase(path,{executableSchema:true});
function snapshot(db:DatabaseSync,parent:string){
  const path=join(parent,key()+'.sqlite');db.exec(`VACUUM INTO '${path.replaceAll("'","''")}'`);chmodSync(path,0o600);return path;
}
function fixture(){
  const parent=root(),directory=join(parent,'unit'),{engine,unit}=createUnitEngine(directory,'Fictional schema workshop','create',{systemPages:fixtureTeaching});
  return {parent,directory,engine,unit};
}
function changed(source:string,sql:string){
  const copy=source+'.'+key();copyFileSync(source,copy);
  const db=new DatabaseSync(copy);
  // Corruption belongs only to this disposable fixture. These callbacks permit
  // SQLite to compile its existing guards; they grant no serving admission.
  db.function('unit_placement_change',(_before,_after)=>0);db.function('unit_host_admitted',()=>1);
  try{db.exec(sql);}finally{db.close();}return copy;
}

test('exact native schema and content check needs only a disposable database, not host authority or source',()=>{
  const f=fixture();f.engine.admitSource(f.unit.editor.scope,'fictional','Private original','PRIVATE-SCHEMA-CHECK-SENTINEL');
  const copy=snapshot(f.engine.store.db,f.parent);f.engine.close();const before=readFileSync(copy);
  renameSync(f.directory,f.directory+'.offline');renameSync(unitHostDirectory(f.directory),unitHostDirectory(f.directory)+'.offline');
  const sibling=join(f.parent,'opaque-sibling');writeFileSync(sibling,'never opened',{mode:0o600});
  const result=check(copy);
  assert.equal(result.validation,'unit-database-schema-and-content');assert.equal(result.executableSchema,'matches-checkout');assert.match(result.schemaSha256!,/^[a-f0-9]{64}$/);
  assert.equal(result.hostAuthority,'not-checked');assert.equal(result.activation,'not-authorized');assert.equal(result.restoration,'not-checked');assert.equal(result.workersStarted,false);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-SCHEMA-CHECK-SENTINEL|offline|opaque-sibling/);
  assert.deepEqual(readFileSync(copy),before);assert.equal(readFileSync(sibling,'utf8'),'never opened');
});

test('schema mode refuses missing, altered and extra executable objects while default data checking stays separate',()=>{
  const f=fixture(),copy=snapshot(f.engine.store.db,f.parent);f.engine.close();
  const cases=[
    'DROP TRIGGER unit_host_kinds_INSERT',
    "DROP TRIGGER unit_host_kinds_INSERT; CREATE TRIGGER unit_host_kinds_INSERT BEFORE INSERT ON records BEGIN SELECT 1; END",
    "CREATE TRIGGER private_extra BEFORE INSERT ON config BEGIN SELECT RAISE(ABORT,'PRIVATE-SCHEMA-PAYLOAD'); END",
    'DROP INDEX records_kind',
    'DROP INDEX records_kind; CREATE INDEX records_kind ON records(state)',
    'CREATE INDEX private_extra ON records(parent)',
    'CREATE VIEW private_extra AS SELECT id FROM records',
    'DROP TABLE credits; CREATE TABLE credits(session TEXT NOT NULL,page TEXT NOT NULL,revision TEXT NOT NULL,delivered TEXT NOT NULL,PRIMARY KEY(session,page),CHECK(length(session)>0)) STRICT; CREATE INDEX credits_page_session ON credits(page,session)',
    // Recreate the same visible shape and primary key without its STRICT rule.
    'DROP TABLE credits; CREATE TABLE credits(session TEXT NOT NULL,page TEXT NOT NULL,revision TEXT NOT NULL,delivered TEXT NOT NULL,PRIMARY KEY(session,page)); CREATE INDEX credits_page_session ON credits(page,session)',
  ];
  for(const sql of cases){
    const target=changed(copy,sql),before=readFileSync(target);
    assert.equal(checkUnitDatabase(target).executableSchema,'not-checked',sql);
    assert.throws(()=>check(target),{code:'unit_backup_schema'},sql);
    assert.deepEqual(readFileSync(target),before,sql);
  }
});

test('matching executable schema still requires valid retained content',()=>{
  const f=fixture();f.engine.admitSource(f.unit.memoir,'fictional','Fictional original','x'.repeat(4000));
  // Controlled data corruption through this fixture's already admitted handle;
  // every executable object remains unchanged.
  f.engine.store.db.exec("UPDATE content SET body=x'00' WHERE body IS NOT NULL");
  const copy=snapshot(f.engine.store.db,f.parent);f.engine.close();assert.throws(()=>check(copy),{code:'unit_backup_data'});
});

test('held and fenced copies match the same schema without releasing restrictions',()=>{
  const f=fixture();for(const hold of ['restore-hold','integrity-halt','development-pause'])f.engine.store.db.prepare('INSERT INTO config VALUES(?,?)').run(hold,'PRIVATE-HOLD');
  f.engine.close();fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fixture-fence'});
  const db=new DatabaseSync(join(f.directory,'unit.sqlite'),{readOnly:true});let copy:string;try{copy=snapshot(db,f.parent);}finally{db.close();}
  const before=readFileSync(copy!),result=check(copy!);assert.equal(result.embedded.lifecycle,'fenced');
  assert.deepEqual(result.holds,['restore-hold','integrity-halt','development-pause']);assert.equal(result.activation,'not-authorized');assert.deepEqual(readFileSync(copy!),before);
});

test('native retained archive schema is checked independently of the one-time memory import',()=>{
  const {dir:parent,m,store}=releasedStorage();
  const seed:UnitArchiveSeed={memoir:m.memoir,ordinaryRoot:m.index,editorScope:m.manager,editorRoot:store.get(m.manager)!.data.index,
    archives:([['guidance',m.guidance],['writing',m.writing]] as const).map(([kind,scope])=>({scope,root:store.get(scope)!.data.index,kind,
      records:store.db.prepare('SELECT * FROM records WHERE memoir=? ORDER BY rowid').all(scope).map(r=>storedRow(store.db,r)),
      history:store.db.prepare('SELECT seq,revision,memoir,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(scope),
      events:store.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(scope).map(r=>storedRow(store.db,r))}))} as unknown as UnitArchiveSeed;
  store.close();
  const installed=createUnitEngine(join(parent,'archived'),'Fictional archived workshop','archive',{archiveSeed:seed,systemPages:fixtureTeaching});
  let copy:string;
  try{
    assert.equal(installed.unit.archivalScopes.length,2);
    for(const archive of installed.unit.archivalScopes)assert.deepEqual(archiveInput(installed.engine.store.db,archive),seed.archives.find(a=>a.scope===archive.scope));
    copy=snapshot(installed.engine.store.db,parent);
  }finally{installed.engine.close();}
  const before=readFileSync(copy!),result=check(copy!);
  assert.equal(result.counts.archive_seals,2);assert.equal(result.executableSchema,'matches-checkout');assert.match(result.schemaSha256!,/^[a-f0-9]{64}$/);
  assert.equal(result.hostAuthority,'not-checked');assert.equal(result.activation,'not-authorized');assert.equal(result.restoration,'not-checked');assert.equal(result.workersStarted,false);
  assert.deepEqual(readFileSync(copy!),before);
  for(const sql of ['DROP TRIGGER archive_records_update','DROP INDEX archive_history_page']){
    const target=changed(copy!,sql),bytes=readFileSync(target);assert.throws(()=>check(target),{code:'unit_backup_schema'});assert.deepEqual(readFileSync(target),bytes);
  }
});

test('reviewed memory import has its own bound provenance schema without resurrecting guidance archives',()=>{
  const {dir:parent,m,store}=releasedStorage(),source=snapshot(store.db,parent);
  const pages=store.list('page').filter(p=>[m.memoir,m.manager].includes(p.memoir));assert.ok(pages.length>=2);store.close();
  const sourceBytes=readFileSync(source),mapping={format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional schema reviewer',reviewedAt:'2026-11-15T00:00:00.000Z',
    rationale:'Check the native imported-memory schema and its immutable provenance.',history:{mode:'preserve',rationale:'The selected released page history maps reliably.'},
    guidanceDisposition:'Omit obsolete generic guidance; preserve the reviewed policy in the current ordinary rules.',
    companions:[{page:m.index,rules:{thisPage:'Preserve qualified testimony.',everythingBelow:''}}],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const installed=convertLegacyUnit(source,createHash('sha256').update(sourceBytes).digest('hex'),join(parent,'converted'),'convert',mapping,{systemPages:fixtureTeaching});
  let copy:string;
  try{
    assert.deepEqual(installed.unit.archivalScopes,[]);
    for(const page of pages)assert.deepEqual(installed.engine.store.get(page.id),page);
    const provenance=String(installed.engine.store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()!.value);
    assert.equal(digest(provenance),installed.unit.migrationManifest);assert.deepEqual(JSON.parse(provenance).mapping,mapping);
    assert.match(installed.engine.store.get('companion:'+m.index)!.data.text,/Preserve qualified testimony\./);
    assert.equal(installed.engine.store.list('account').length,1);assert.equal(installed.engine.store.list('account')[0].data.owner,true);
    copy=snapshot(installed.engine.store.db,parent);
  }finally{installed.engine.close();}
  assert.deepEqual(readFileSync(source),sourceBytes);
  const before=readFileSync(copy!),result=check(copy!);assert.equal(result.counts.archive_seals,undefined);assert.equal(result.executableSchema,'matches-checkout');assert.match(result.schemaSha256!,/^[a-f0-9]{64}$/);
  assert.equal(result.hostAuthority,'not-checked');assert.equal(result.activation,'not-authorized');assert.equal(result.restoration,'not-checked');assert.equal(result.workersStarted,false);assert.deepEqual(readFileSync(copy!),before);
  const target=changed(copy!,'DROP TRIGGER unit_conversion_update'),bytes=readFileSync(target);assert.throws(()=>check(target),{code:'unit_backup_schema'});assert.deepEqual(readFileSync(target),bytes);
});

test('CLI schema mode reports bounded results and refuses private malformed or mismatched schema',()=>{
  const f=fixture(),copy=snapshot(f.engine.store.db,f.parent);f.engine.close();
  const run=(path:string)=>spawnSync(process.execPath,['--no-warnings','src/unit-backup.ts','check-schema',path],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:120000});
  const good=run(copy);assert.equal(good.status,0,good.stderr);assert.equal(JSON.parse(good.stdout).executableSchema,'matches-checkout');
  const bad=run(changed(copy,"CREATE TRIGGER private_extra BEFORE INSERT ON config BEGIN SELECT RAISE(ABORT,'PRIVATE-SCHEMA-PAYLOAD'); END"));
  assert.equal(bad.status,1);assert.deepEqual(JSON.parse(bad.stderr),{error:'unit_backup_schema'});assert.doesNotMatch(bad.stdout+bad.stderr,/PRIVATE-SCHEMA-PAYLOAD|memoir-unit-schema/);
  const malformed=changed(copy,"DROP TRIGGER unit_descriptor_update; UPDATE config SET value='{PRIVATE-SCHEMA-PAYLOAD' WHERE key='unit-descriptor'");
  const injected=changed(copy,"DROP TRIGGER unit_descriptor_update; UPDATE config SET value=json_set(value,'$.memoir','m_'||char(39)||'; CREATE TABLE injected(secret); --') WHERE key='unit-descriptor'");
  assert.throws(()=>check(injected),{code:'unit_backup_data'});
  const refused=run(malformed);assert.equal(refused.status,1);assert.deepEqual(JSON.parse(refused.stderr),{error:'unit_backup_data'});
});
