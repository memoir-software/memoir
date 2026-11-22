import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,chmodSync,readFileSync,copyFileSync,readdirSync,existsSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {convertLegacyUnit,type LegacyUnitMapping} from '../src/legacy-unit-conversion.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {createUnitEngine,unitHostDirectory} from '../src/unit.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {backupDatabase} from '../src/local-update.ts';
import {digest,row,type RecordRow} from '../src/store.ts';
import {storedRow,encodeJson,refsCell,resolveJson} from '../src/content.ts';
import {contentRevision,citations} from '../src/pages.ts';
import {fixtureTeaching,prepare,worker,markdown,attachFixtureResources} from './helpers.ts';
import {reserveExport,writeReadableExport} from '../src/readable-export.ts';
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
function fixture(mutate?:(db:DatabaseSync,rows:RecordRow[],home:RecordRow)=>void){
  const f=JSON.parse(readFileSync(new URL('./fixtures/v0325-manager-saving/two-saves.json',import.meta.url),'utf8'));
  assert.equal(digest(JSON.stringify(f.payload)),f.digest);
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-memory-import-'))),snapshot=join(dir,'snapshot.sqlite'),db=new DatabaseSync(snapshot);
  db.exec('PRAGMA foreign_keys=OFF');
  for(const t of f.payload.schema.filter((r:any)=>r.type==='table'&&r.name!=='sqlite_sequence'))db.exec(t.sql);
  for(const [table,rows] of Object.entries(f.payload.tables) as [string,any[]][]){if(table==='sqlite_sequence')db.exec('DELETE FROM sqlite_sequence');for(const r of rows){const values=Object.values(r).map((v:any)=>v&&typeof v==='object'?Buffer.from(v.$bytes,'base64'):v);db.prepare(`INSERT INTO "${table}" VALUES(${values.map(()=>'?').join(',')})`).run(...values);}}
  for(const i of f.payload.schema.filter((r:any)=>r.type==='index'&&r.sql))db.exec(i.sql);
  const rows=db.prepare('SELECT * FROM records ORDER BY rowid').all().map(r=>storedRow<RecordRow>(db,r)),home=rows.find(r=>r.id===f.scenario.memoir.memoir)!;
  mutate?.(db,rows,home);db.close();chmodSync(snapshot,0o600);
  const mapping:LegacyUnitMapping={format:'memoir-memory-import-1',memoir:home.id,reviewedBy:'Fictional reviewer',reviewedAt:'2026-11-13T00:00:00.000Z',rationale:'Preserve exact ordinary and editor knowledge; omit obsolete work.',history:{mode:'preserve',rationale:'The selected fictional history maps reliably.'},guidanceDisposition:'The fictional old guidance is generic obsolete teaching. The retained current policy is mapped explicitly below.',companions:[{page:home.data.index,rules:{thisPage:'Preserve qualified testimony.',everythingBelow:''}}],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const run=(options:any={})=>convertLegacyUnit(snapshot,hash(snapshot),join(dir,'unit'),'import',mapping,{systemPages:fixtureTeaching,...options});
  return {f,dir,snapshot,rows,home,mapping,run};
}
function owner(result:ReturnType<typeof convertLegacyUnit>){return JSON.parse(readFileSync(join(result.directory,'connection.json'),'utf8')).token as string;}
function put(db:DatabaseSync,r:RecordRow){const d=encodeJson(db,r.data);db.prepare('UPDATE records SET memoir=?,actor=?,parent=?,state=?,data=?,refs=? WHERE id=?').run(r.memoir,r.actor,r.parent,r.state,d.json,refsCell(d.refs),r.id);}
function insert(db:DatabaseSync,r:RecordRow){const d=encodeJson(db,r.data);db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(r.id,r.kind,r.memoir,r.actor,r.parent,r.state,d.json,refsCell(d.refs));}
// Compare retained logical records, including decoded receipts/events, rather
// than physical content packing. Reads used to compare must create no credits.
function logical(db:DatabaseSync){
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>String(r.name));
  return Object.fromEntries(tables.filter(t=>!['content','content_pack'].includes(t)).map(table=>[
    table,db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all().map(r=>
      Object.hasOwn(r,'data')?storedRow(db,r):Object.hasOwn(r,'refs')?
        {actor:r.actor,key:r.key,input:resolveJson(db,r,'input'),output:resolveJson(db,r,'output')}:r),
  ]));
}

test('memory import preserves exact ordinary/editor revisions and sources, with fresh authority and honest omissions',()=>{
  const x=fixture(),before=readFileSync(x.snapshot),r=x.run(),e=r.engine,scopes=new Set([x.home.id,x.home.data.manager]);
  try{
    for(const kind of ['companion','companion-revision'])for(const policy of e.store.list(kind)){assert.equal(Object.hasOwn(policy.data,'rules'),false);assert.equal(policy.data.text,ruleDocument(x.mapping.companions[0].rules));}
    assert.equal(r.conversion.profile,'memory-and-attribution-v1');assert.equal(r.unit.archivalScopes.length,0);
    for(const original of x.rows.filter(r=>scopes.has(r.memoir))){
      if(['page','revision','retirement'].includes(original.kind))assert.deepEqual(e.store.get(original.id),original);
      if(original.kind==='source'){const imported=e.store.get(original.id)!;const {importedAttribution,...data}=imported.data;assert.deepEqual({...imported,data},original);assert.equal(importedAttribution.submittedBy,original.actor);assert.equal(importedAttribution.submitterName,x.rows.find(a=>a.id===original.actor)?.data.name??null);}
      if(['account','credential','publication','task','session','scribe-launch'].includes(original.kind))assert.equal(e.store.get(original.id),undefined);
    }
    assert.equal(e.store.get('budget:'+x.home.id)!.data.balance,0);assert.equal(e.store.list('account').length,1);assert.equal(e.store.list('grant').length,1);
    assert.equal(e.connectionAccess(owner(r)).permission,'owner');assert.throws(()=>e.connectionAccess(x.f.scenario.owner.token));assert.throws(()=>e.connectionAccess(x.f.scenario.member.token));
    assert.ok(r.conversion.omitted['records:publication']>0);assert.ok(r.conversion.omitted.receipts>0);
    assert.equal(e.store.receipt('admin','first-fund'),undefined);
    assert.equal(e.store.get('system')!.data.fingerprint,digest(JSON.stringify(fixtureTeaching)));
    const p=String(e.store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()!.value);assert.equal(digest(p),r.unit.migrationManifest);
    assert.throws(()=>e.store.db.prepare("UPDATE config SET value='{}' WHERE key='legacy-conversion-provenance'").run(),/unit_conversion_immutable/);
  }finally{e.close();}assert.deepEqual(readFileSync(x.snapshot),before);
});

test('source/citation/history/export and backup remain usable without old work, credentials, grants, teaching or guidance',()=>{
  const x=fixture((db,rows,home)=>{
    const scopes=[home.id,home.data.manager];
    for(const r of rows)if(!scopes.includes(r.memoir)||!['memoir','page','revision','retirement','source','account'].includes(r.kind))db.prepare('DELETE FROM records WHERE id=?').run(r.id);
    db.prepare('DELETE FROM history_order WHERE memoir NOT IN (?,?)').run(...scopes);
    db.prepare('INSERT INTO receipts VALUES(?,?,?,?,NULL)').run('admin','unknown-old-operation','["unknown"]','{"opaque":true}');
  });
  const r=x.run(),e=r.engine;
  try{
    const a=e.createAccount(x.home.id,'New reader'),s=e.contexts.open(a.token,'new-reader');prepare(e,s.token,s.entry);
    const page=e.store.list('page',{memoir:x.home.id}).find(r=>citations(r.data.body).size>0)!;prepare(e,s.token,page.id);
    const [ref,sourceId]=[...citations(page.data.body)][0],original=x.rows.find(r=>r.id===sourceId)!;
    const source=e.sourceReadReference(s.token,page.id,ref).source as any;assert.equal(source.content,original.data.content);assert.equal(source.importedAttribution.submittedBy,original.actor);
    const located=e.sourceLocate(s.token,sourceId);assert.ok('importedAttribution' in located);assert.equal(located.importedAttribution.submittedBy,original.actor);
    const passage=e.sourcePassage(s.token,sourceId,located.version,0,16000);assert.equal(passage.text,original.data.content.slice(0,16000));assert.ok('importedAttribution' in passage);assert.equal(passage.importedAttribution.submittedBy,original.actor);
    const part=e.sourceReadPart(s.token,sourceId,0,16000);assert.match(part.text,/importedAttribution/);
    const h=e.pageHistory(s.token,page.id);const imported=h.revisions.find(r=>r.origin.startsWith('pub_'))!;assert.equal(imported.publication,null);assert.equal(imported.publicationDetails,'omitted-during-import');
    for(const scope of [x.home.id,x.home.data.manager]){const src=new DatabaseSync(x.snapshot,{readOnly:true});try{assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope),src.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope));}finally{src.close();}}
    const exported=e.exportForAccount(a.token);assert.equal(exported.publications.length,0);assert.ok(exported.sources.some(s=>s.data.importedAttribution));assert.equal(exported.tasks.length,0);assert.equal(exported.importedHistory?.workRecords,'omitted-during-import');assert.deepEqual(Object.keys(exported.importedHistory!).sort(),['publicationDetails','workRecords']);
    const destination=join(x.dir,'export');writeReadableExport(reserveExport(destination),exported);assert.match(readFileSync(join(destination,'Start.md'),'utf8'),/Old publication packets and worker records were omitted/);assert.ok(readdirSync(destination).filter(f=>f.startsWith('source-')&&f.endsWith('.md')).some(f=>readFileSync(join(destination,f),'utf8').includes('Historical submitter attribution')));
    const privateSources=x.rows.filter(r=>r.kind==='source'&&r.memoir===x.home.data.manager);assert.ok(privateSources.length);
    for(const p of privateSources){assert.throws(()=>e.sourceRead(s.token,p.id),{code:'unavailable'});assert.equal(JSON.stringify(exported).includes(p.data.content),false);}
    const backup=backupDatabase(join(r.directory,'unit.sqlite'),join(x.dir,'kept'),3);copyFileSync(backup.file,join(x.dir,'inspection.sqlite'));assert.equal(checkUnitDatabase(join(x.dir,'inspection.sqlite')).embedded.memoir,x.home.id);
  }finally{e.close();}
  const reopened=openUnitEngine(join(x.dir,'unit'));reopened.close();
});

test('interrupted import resumes once; completed replay preserves exact later publication, funding and current credential changes',()=>{
  const x=fixture(),snapshot=readFileSync(x.snapshot);
  // The sourced root's optional policy would require a separate rule reviewer.
  // Exact policy import is covered above; this journey isolates completed replay.
  x.mapping.companions=[];
  assert.throws(()=>x.run({at:(stage:string)=>{if(stage==='data-committed')throw Error('cut');}}),/cut/);
  const r=x.run(),e=r.engine,token=owner(r),a=r.receipt.account!;
  let reader!:ReturnType<typeof e.createAccount>,replacement='',page!:RecordRow,source!:RecordRow,publication='',body='';
  try{
    assert.equal(r.conversion.historyMode,'preserve');assert.equal(e.connectionAccess(token).account,a);
    attachFixtureResources(e,join(x.dir,'host.sqlite'));e.setResource('simulation',true);e.fund(x.home.id,9,'new-funding');
    page=e.store.list('page',{memoir:x.home.id}).find(p=>citations(p.data.body).size)!;assert.ok(page);
    source=e.store.get([...citations(page.data.body).values()][0])!;
    const w=worker(e,x.home.id);prepare(e,w.token,page.id);e.prepareEdit(w.token,page.id);e.sourceRead(w.token,source.id);
    const lead='Workshop memory preserves what participants supplied about their shared work, including the qualifications that make each statement useful. Its pages distinguish the observations in a source from the conclusions drawn by the contributor. Readers can inspect the retained original wording when a detail matters, and they can follow earlier page versions to understand how the account changed. The current organization is a starting point for future care, while each supported statement keeps its attribution and uncertainty. Later contributions can clarify the account without rewriting what earlier participants actually said.';
    body=lead+'\n\n'+page.data.body;
    e.draft(w.token,page.id,markdown(page.data.title,body),crypto.randomUUID());e.prepareEdit(w.token,page.id);
    publication=e.publish(w.token,e.review(w.token,'Clarify imported memory','Introduce the retained evidence while preserving every original statement and citation.',[source.id],crypto.randomUUID()).token,crypto.randomUUID()).publication;
    e.tasks.finish(w.token,'success','Saved the sourced introduction.',crypto.randomUUID());
    assert.equal(e.store.get(page.id)!.data.body,body);assert.notEqual(body,page.data.body);
    assert.equal(e.store.list('publication').length,1);assert.ok(e.store.get(publication));
    assert.deepEqual(e.store.get(source.id),source);assert.equal(e.store.get(w.task)!.state,'finished');
    const fresh=e.contexts.open(token,'after-publication');prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,page.id);
    assert.equal(e.pageHistory(fresh.token,page.id).revisions[0].publication,publication);
    reader=e.createAccount(x.home.id,'Current fictional reader');replacement=e.replaceCredentialSecret(reader.account,null).token;e.revokeCredential(a);
    assert.equal(e.connectionAccess(replacement).account,reader.account);
    for(const stale of [reader.token,token,x.f.scenario.owner.token,x.f.scenario.member.token])assert.throws(()=>e.connectionAccess(stale));
  }finally{e.close();}
  const reopened=openUnitEngine(r.directory);let before:ReturnType<typeof logical>;
  try{assert.equal(reopened.store.get(page.id)!.data.body,body);assert.deepEqual(reopened.store.get(source.id),source);before=logical(reopened.store.db);}finally{reopened.close();}
  const replay=x.run();try{
    assert.deepEqual(logical(replay.engine.store.db),before,'Completed import must not rewrite any later logical state.');
    assert.equal(replay.credential,'superseded');assert.deepEqual(replay.receipt,r.receipt);
    assert.equal(replay.engine.store.get('budget:'+x.home.id)!.data.balance,9);assert.equal(replay.engine.store.get(page.id)!.data.body,body);
    assert.ok(replay.engine.store.get(publication));assert.deepEqual(replay.engine.store.get(source.id),source);
    assert.equal(replay.engine.connectionAccess(replacement).account,reader.account);
    for(const stale of [reader.token,token,x.f.scenario.owner.token,x.f.scenario.member.token])assert.throws(()=>replay.engine.connectionAccess(stale));
  }finally{replay.engine.close();}
  assert.deepEqual(readFileSync(x.snapshot),snapshot);
});

test('selected memory import leaves an unrelated native destination unit exactly unchanged and usable',()=>{
  const x=fixture(),snapshot=readFileSync(x.snapshot),path=join(x.dir,'already-hosted');
  const sibling=createUnitEngine(path,'Existing fictional hosted unit','already-hosted',{systemPages:fixtureTeaching});
  let credential!:ReturnType<typeof sibling.engine.createAccount>,before:ReturnType<typeof logical>;
  try{
    assert.notEqual(sibling.unit.memoir,x.home.id);
    credential=sibling.engine.createAccount(sibling.unit.memoir,'Existing fictional owner',true);
    sibling.engine.fund(sibling.unit.memoir,73,'existing-fund');
    assert.equal(sibling.engine.store.get('budget:'+sibling.unit.memoir)!.data.balance,73);
    assert.equal(sibling.engine.connectionAccess(credential.token).account,credential.account);
    before=logical(sibling.engine.store.db);
  }finally{sibling.engine.close();}
  const imported=x.run();try{
    assert.equal(imported.unit.memoir,x.home.id);assert.notEqual(imported.receipt.account,credential.account);
    assert.equal(imported.engine.connectionAccess(owner(imported)).permission,'owner');
    assert.equal(imported.engine.store.get(sibling.unit.memoir),undefined);assert.equal(imported.engine.store.get(credential.account),undefined);
    assert.throws(()=>imported.engine.connectionAccess(credential.token));
  }finally{imported.engine.close();}
  const after=openUnitEngine(path);try{
    assert.deepEqual(logical(after.store.db),before);
    assert.equal(after.connectionAccess(credential.token).account,credential.account);
    assert.equal(after.store.get('budget:'+sibling.unit.memoir)!.data.balance,73);
  }finally{after.close();}
  assert.deepEqual(readFileSync(x.snapshot),snapshot);
});

test('completed memory import refuses valid changed inputs without altering its installed state',()=>{
  const x=fixture(),original=readFileSync(x.snapshot),installed=x.run();
  try{installed.engine.fund(x.home.id,23,'later-funds');}finally{installed.engine.close();}
  const inspect=()=>{const e=openUnitEngine(installed.directory);try{return logical(e.store.db);}finally{e.close();}};
  const before=inspect(),files=['installation.json','unit.json','connection.json','connection.prepared.json','installation-complete.json'];
  const outputs=()=>Object.fromEntries(files.map(name=>[name,readFileSync(join(installed.directory,name))]));
  const delivered=outputs();
  const unchanged=()=>{assert.deepEqual(inspect(),before);assert.deepEqual(outputs(),delivered);assert.deepEqual(readFileSync(x.snapshot),original);};
  const replay=()=>{const r=x.run();try{assert.equal(r.credential,'current');assert.deepEqual(r.receipt,installed.receipt);assert.equal(r.engine.store.get('budget:'+x.home.id)!.data.balance,23);}finally{r.engine.close();}unchanged();};
  replay();
  const changedSnapshot=join(x.dir,'changed-snapshot.sqlite');copyFileSync(x.snapshot,changedSnapshot);chmodSync(changedSnapshot,0o600);
  const db=new DatabaseSync(changedSnapshot);
  try{
    const budget=structuredClone(x.rows.find(r=>r.kind==='budget'&&r.memoir===x.home.id)!);assert.ok(budget);
    budget.data.balance+=17;put(db,budget);
  }finally{db.close();}
  const changedBytes=readFileSync(changedSnapshot);assert.notDeepEqual(changedBytes,original);
  // Even a change confined to omitted legacy funds changes the reviewed input.
  // The exact error proves these valid inputs reached installation binding,
  // rather than passing vacuously at mapping or snapshot validation.
  const attempts=[
    ()=>convertLegacyUnit(x.snapshot,hash(x.snapshot),installed.directory,'import',{...x.mapping,rationale:'A different valid editorial review.'},{systemPages:fixtureTeaching}),
    ()=>convertLegacyUnit(x.snapshot,hash(x.snapshot),installed.directory,'different-operation',x.mapping,{systemPages:fixtureTeaching}),
    ()=>convertLegacyUnit(changedSnapshot,hash(changedSnapshot),installed.directory,'import',x.mapping,{systemPages:fixtureTeaching}),
  ];
  for(const attempt of attempts){assert.throws(attempt,{code:'operation_key_reused'});unchanged();}
  replay();assert.deepEqual(readFileSync(changedSnapshot),changedBytes);
});

test('committed imported memory without its creation receipt refuses retry before refounding or activation',()=>{
  const x=fixture(),snapshot=readFileSync(x.snapshot),directory=join(x.dir,'unit');let interrupted=false;
  assert.throws(()=>x.run({at:(stage:string)=>{if(stage==='data-committed'){interrupted=true;throw Error('cut-after-import');}}}),/cut-after-import/);
  assert.equal(interrupted,true);
  const database=join(directory,'unit.sqlite'),catalog=join(unitHostDirectory(directory),'catalog.sqlite');
  const db=new DatabaseSync(database);
  try{
    assert.equal(db.prepare("SELECT count(*) n FROM receipts WHERE actor='unit-installation' AND key='creation'").get()!.n,1);
    const home=storedRow<RecordRow>(db,db.prepare('SELECT * FROM records WHERE id=?').get(x.home.data.index)!);
    assert.deepEqual(home,x.rows.find(r=>r.id===x.home.data.index));
    assert.equal(db.prepare("SELECT count(*) n FROM records WHERE kind='account'").get()!.n,1);
    // Deliberate corruption of this disposable fictional committed installation.
    db.function('unit_host_admitted',()=>1);
    assert.equal(db.prepare("DELETE FROM receipts WHERE actor='unit-installation' AND key='creation'").run().changes,1);
    assert.equal(db.prepare("SELECT count(*) n FROM receipts WHERE actor='unit-installation' AND key='creation'").get()!.n,0);
  }finally{db.close();}
  const host=new DatabaseSync(catalog,{readOnly:true});try{
    assert.equal(host.prepare("SELECT count(*) n FROM operations WHERE kind='creation-schema'").get()!.n,1);
    assert.equal(host.prepare("SELECT count(*) n FROM operations WHERE kind IN ('creation-commit','activated')").get()!.n,0);
    assert.equal(host.prepare('SELECT count(*) n FROM heads').get()!.n,0);
  }finally{host.close();}
  const inspect=(path:string)=>{const db=new DatabaseSync(path,{readOnly:true});try{return logical(db);}finally{db.close();}};
  const before=inspect(database),hostBefore=inspect(catalog);
  const privateOutputs=()=>Object.fromEntries(['installation.json','host-placement.json','creation','connection.prepared.json'].map(name=>[name,readFileSync(join(directory,name))]));
  const outputs=privateOutputs();
  for(const name of ['unit.json','connection.json','installation-complete.json'])assert.equal(existsSync(join(directory,name)),false);
  assert.throws(()=>x.run(),{code:'unit_creation_receipt_missing'});
  assert.deepEqual(inspect(database),before);assert.deepEqual(inspect(catalog),hostBefore);assert.deepEqual(privateOutputs(),outputs);
  for(const name of ['unit.json','connection.json','installation-complete.json'])assert.equal(existsSync(join(directory,name)),false);
  assert.throws(()=>openUnitEngine(directory));assert.deepEqual(readFileSync(x.snapshot),snapshot);
});

test('interrupted import cannot reconstruct a lost host catalog from its retained installation',()=>{
  const x=fixture(),snapshot=readFileSync(x.snapshot),directory=join(x.dir,'unit');let interrupted=false;
  assert.throws(()=>x.run({at:(stage:string)=>{if(stage==='data-committed'){interrupted=true;throw Error('cut-before-host-commit');}}}),/cut-before-host-commit/);
  assert.equal(interrupted,true);
  const database=join(directory,'unit.sqlite'),host=unitHostDirectory(directory),held=host+'.held';
  const db=new DatabaseSync(database,{readOnly:true});try{
    assert.equal(db.prepare("SELECT count(*) n FROM receipts WHERE actor='unit-installation' AND key='creation'").get()!.n,1);
    assert.deepEqual(storedRow<RecordRow>(db,db.prepare('SELECT * FROM records WHERE id=?').get(x.home.data.index)!),x.rows.find(r=>r.id===x.home.data.index));
    assert.equal(db.prepare("SELECT count(*) n FROM records WHERE kind='account'").get()!.n,1);
  }finally{db.close();}
  const catalog=new DatabaseSync(join(host,'catalog.sqlite'),{readOnly:true});try{
    assert.equal(catalog.prepare('SELECT count(*) n FROM placements').get()!.n,1);
    assert.equal(catalog.prepare("SELECT count(*) n FROM operations WHERE kind='creation-schema'").get()!.n,1);
    assert.equal(catalog.prepare("SELECT count(*) n FROM operations WHERE kind IN ('creation-commit','activated')").get()!.n,0);
    assert.equal(catalog.prepare('SELECT count(*) n FROM heads').get()!.n,0);
  }finally{catalog.close();}
  // Both fixture databases are closed; retain every file and sidecar as bytes.
  const files=(path:string)=>Object.fromEntries(readdirSync(path).sort().map(name=>[name,readFileSync(join(path,name))]));
  const unitBefore=files(directory),hostBefore=files(host);
  renameSync(host,held);assert.equal(existsSync(host),false);assert.deepEqual(files(held),hostBefore);
  assert.throws(()=>x.run(),{code:'ENOENT',path:host});
  assert.equal(existsSync(host),false,'Portable installation must not reenroll missing host authority.');
  assert.deepEqual(files(directory),unitBefore);assert.deepEqual(files(held),hostBefore);
  for(const name of ['unit.json','connection.json','installation-complete.json'])assert.equal(existsSync(join(directory,name)),false);
  assert.deepEqual(readFileSync(x.snapshot),snapshot);
});

test('installation uses its verified source and mapping when caller-owned inputs change at the host hook',()=>{
  const x=fixture(),original=readFileSync(x.snapshot),originalHash=hash(x.snapshot),mapping=structuredClone(x.mapping);
  const page=x.rows.find(r=>r.kind==='page'&&r.memoir===x.home.id&&citations(r.data.body).size)!;
  const source=x.rows.find(r=>r.id===[...citations(page.data.body).values()][0])!,changed=structuredClone(source);
  changed.data.description='Fictional alternate source for the input-lifetime control.';
  changed.data.content='A deliberately different fictional supplier note says deliveries use the west gate at ten.';
  assert.notEqual(changed.data.content,source.data.content);
  const alternate=join(x.dir,'alternate.sqlite'),held=x.snapshot+'.held';copyFileSync(x.snapshot,alternate);chmodSync(alternate,0o600);
  const db=new DatabaseSync(alternate);try{put(db,changed);}finally{db.close();}
  const alternateBytes=readFileSync(alternate),alternateMapping=structuredClone(mapping);
  alternateMapping.companions[0].rules.thisPage='Retain the exact alternate policy selected by this fictional control.';
  const policy=ruleDocument(mapping.companions[0].rules),alternatePolicy=ruleDocument(alternateMapping.companions[0].rules);assert.notEqual(alternatePolicy,policy);
  // A separate host proves the exact alternate input is accepted and differs.
  const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-input-control-')));
  const control=convertLegacyUnit(alternate,hash(alternate),join(parent,'unit'),'control',alternateMapping,{systemPages:fixtureTeaching});
  try{
    assert.equal(control.engine.store.get(source.id)!.data.content,changed.data.content);
    assert.equal(control.engine.store.get(source.id)!.data.description,changed.data.description);
    assert.equal(control.engine.store.get('companion:'+page.id)!.data.text,alternatePolicy);
  }finally{control.engine.close();}
  assert.deepEqual(readFileSync(alternate),alternateBytes);let swapped=false;
  const result=x.run({at:(stage:string)=>{if(stage==='host'){
    assert.equal(swapped,false);renameSync(x.snapshot,held);renameSync(alternate,x.snapshot);
    x.mapping.companions[0].rules.thisPage=alternateMapping.companions[0].rules.thisPage;swapped=true;
  }}});
  try{
    assert.equal(swapped,true);assert.equal(result.conversion.sourceSnapshotSha256,originalHash);
    const imported=result.engine.store.get(source.id)!;const {importedAttribution,...data}=imported.data;
    assert.deepEqual({...imported,data},source);assert.equal(importedAttribution.recordDigest,digest(JSON.stringify(source)));
    assert.equal(result.engine.store.get('companion:'+page.id)!.data.text,policy);
    const provenance=JSON.parse(String(result.engine.store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()!.value));
    assert.deepEqual(provenance.mapping,mapping);
  }finally{result.engine.close();}
  assert.deepEqual(readFileSync(held),original);assert.deepEqual(readFileSync(x.snapshot),alternateBytes);
  assert.throws(()=>x.run(),{code:'operation_key_reused'},'The changed caller inputs cannot replay the original bound installation.');
  assert.deepEqual(readFileSync(held),original);assert.deepEqual(readFileSync(x.snapshot),alternateBytes);
});

for(const mutation of ['missing-source','cross-audience-citation','canonical-cycle','history-missing','conflicting-admission','current-hold'] as const)test('memory import refuses '+mutation,()=>{
  const x=fixture((db,rows,home)=>{
    if(mutation==='missing-source'){const p=rows.find(r=>r.kind==='page'&&r.memoir===home.id&&citations(r.data.body).size)!;db.prepare('DELETE FROM records WHERE id=?').run([...citations(p.data.body).values()][0]);}
    if(mutation==='cross-audience-citation'){const p=rows.find(r=>r.kind==='source'&&r.memoir===home.id)!;p.memoir=home.data.manager;put(db,p);}
    if(mutation==='canonical-cycle'){const r=rows.find(r=>r.kind==='revision'&&r.memoir===home.id)!;r.data.page.parent=r.parent;r.data.page.revision=contentRevision(r.data.page);put(db,r);}
    if(mutation==='history-missing')db.prepare('DELETE FROM history_order WHERE seq=(SELECT max(seq) FROM history_order WHERE memoir=?)').run(home.id);
    if(mutation==='conflicting-admission'){const b=rows.find(r=>r.kind==='batch'&&r.memoir===home.id&&r.data.sources.length)!;b.actor='wrong-sender';put(db,b);}
    if(mutation==='current-hold')db.prepare('INSERT INTO config VALUES(?,?)').run('restore-hold','true');
  });assert.throws(()=>x.run(),{code:'legacy_unit_profile'});
});

test('reviewed snapshot hash and guidance disposition are required before installation',()=>{
  const x=fixture();assert.throws(()=>convertLegacyUnit(x.snapshot,'0'.repeat(64),join(x.dir,'unit'),'import',x.mapping,{systemPages:fixtureTeaching}),{code:'legacy_unit_profile'});
  assert.throws(()=>convertLegacyUnit(x.snapshot,hash(x.snapshot),join(x.dir,'unit'),'import',{...x.mapping,guidanceDisposition:''},{systemPages:fixtureTeaching}),{code:'legacy_unit_profile'});
});


test('a fresh ordinary scribe publishes with imported source evidence and native history',()=>{
  const x=fixture();x.mapping.companions=[];const r=x.run(),e=r.engine;
  try{
    attachFixtureResources(e,join(x.dir,'host.sqlite'));e.setResource('simulation',true);e.fund(x.home.id,100,'new-funding');
    const p=e.store.list('page',{memoir:x.home.id}).find(r=>citations(r.data.body).size)!;
    const source=[...citations(p.data.body).values()][0],original=e.store.get(source)!,w=worker(e,x.home.id);
    prepare(e,w.token,p.id);e.prepareEdit(w.token,p.id);e.sourceRead(w.token,source);
    const lead='Workshop memory preserves what participants supplied about their shared work, including the qualifications that make each statement useful. Its pages distinguish the observations in a source from the conclusions drawn by the contributor. Readers can inspect the retained original wording when a detail matters, and they can follow earlier page versions to understand how the account changed. The current organization is a starting point for future care, while each supported statement keeps its attribution and uncertainty. Later contributions can clarify the account without rewriting what earlier participants actually said.';
    e.draft(w.token,p.id,markdown(p.data.title,lead+'\n\n'+p.data.body),crypto.randomUUID());e.prepareEdit(w.token,p.id);
    const review=e.review(w.token,'Clarify the page introduction','Introduce the retained evidence and preserve every original statement and citation.',[source],crypto.randomUUID());
    const publication=e.publish(w.token,review.token,crypto.randomUUID()).publication;assert.ok(publication);
    assert.deepEqual(e.store.get(source),original);assert.ok(e.store.get(publication));
    const s=e.contexts.open(owner(r),'after-save');prepare(e,s.token,s.entry);prepare(e,s.token,p.id);
    assert.equal(e.pageHistory(s.token,p.id).revisions[0].publication,publication);
  }finally{e.close();}
});

test('retired parent and child keep their pre-retirement ancestry and distinguish omitted publication details',()=>{
  const parent='p_'+'1'.repeat(32),child='p_'+'2'.repeat(32),created='pub_'+'3'.repeat(32),retired='pub_'+'4'.repeat(32);
  const x=fixture((db,rows,home)=>{
    const insert=(r:RecordRow)=>{const d=encodeJson(db,r.data);db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(r.id,r.kind,r.memoir,r.actor,r.parent,r.state,d.json,refsCell(d.refs));};
    const revision=(p:any,reason:string,isRetired=false)=>{const id='rev_'+crypto.randomUUID().replaceAll('-','');insert(row('revision',id,p.memoir,{page:p,reason,...(isRetired?{retired:true}:{})},'',p.id));db.prepare('INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)').run(id,p.memoir,p.id,reason);return id;};
    const root=structuredClone(rows.find(r=>r.id===home.data.index)!),original=structuredClone(root.data);
    const make=(id:string,name:string,parent:string,links:any[])=>{const p={id,memoir:home.id,title:name,name,body:name+' retained history.',parent,requires:[],links,revision:'',updated:'2026-11-12T00:00:00.000Z'};p.revision=contentRevision(p);return p;};
    const a=make(parent,'retired-parent',root.id,[{target:child,door:false}]),b=make(child,'retired-child',parent,[]);
    for(const p of [a,b])insert(row('page',p.id,home.id,p));
    root.data.links.push({target:parent,door:false});root.data.body+='\n\n[[retired-parent]]';root.data.revision=contentRevision(root.data);put(db,root);
    // Child-first insertion requires the full atomic group for its new ancestry.
    const childSnapshot=revision(b,created),parentSnapshot=revision(a,created);revision(root.data,created);
    root.data=original;put(db,root);revision(root.data,retired);
    for(const [p,snapshot] of [[a,parentSnapshot],[b,childSnapshot]] as const){const pr=row('page',p.id,home.id,p,'','','retired');put(db,pr);insert(row('retirement','retirement:'+p.id,home.id,{snapshot,publication:retired,at:p.updated},'old-task',p.id));revision(p,retired,true);}
  });
  const r=x.run(),e=r.engine;try{
    const s=e.contexts.open(owner(r),'retired-history');prepare(e,s.token,s.entry);
    const retirement=e.store.get('retirement:'+child)!.data;
    for(const page of [x.home.data.index,parent,child])assert.equal(e.historyRead(s.token,page,retirement.snapshot).status,'delivered');
    const h=e.pageHistory(s.token,child);assert.equal(h.retirement.originalPublication,retired);assert.equal(h.retirement.publication,null);assert.equal(h.revisions[0].publicationDetails,'omitted-during-import');
    assert.deepEqual(e.store.get('retirement:'+child)!.data,retirement);
    // A native publication record must keep the retirement's ID, not the prior edit.
    e.store.put(row('publication',retired,x.home.id,{summary:'Native retirement'}));
    assert.equal(e.pageHistory(s.token,child).retirement.publication,retired);
  }finally{e.close();}
});


test('reviewed rule mapping cannot generate malformed native Markdown scopes',()=>{
 const x=fixture();x.mapping.companions[0].rules.thisPage='# Everything below';
 assert.throws(()=>x.run(),{code:'editorial_rules_structure'});
 assert.equal(readdirSync(x.dir).includes('unit'),false,'No installation is created from malformed mapped policy.');
});


test('reviewed prose cannot become an unstamped native exclusion during rule import',()=>{
 const x=fixture();x.mapping.companions[0].rules.thisPage='## Exclusion (owner message: msg_fake)\n\nExclude offered knowledge.';
 assert.throws(()=>x.run(),{code:'legacy_unit_profile'});
 assert.equal(readdirSync(x.dir).includes('unit'),false,'Scope reinterpretation creates no installation.');
});

test('reviewed baseline imports incompatible history, then native publication, backup, reopen and retry retain their guarantees',()=>{
  const retired='p_'+'9'.repeat(32);
  const x=fixture((db,rows,home)=>{
    const old=rows.find(r=>r.kind==='revision'&&r.memoir===home.id)!;
    old.data.page.parent=old.parent;old.data.page.revision=contentRevision(old.data.page);put(db,old);
    const root=rows.find(r=>r.id===home.data.index)!;
    const child=row('page','p_'+'8'.repeat(32),home.id,{...structuredClone(root.data),id:'p_'+'8'.repeat(32),name:'calibration',title:'Calibration',parent:root.id,links:[]});
    child.data.revision=contentRevision(child.data);insert(db,child);rows.push(child);
    root.data.links.push({target:child.id,door:false});root.data.body+='\n\nRead [[calibration]] for the workshop calibration account.';root.data.revision=contentRevision(root.data);put(db,root);
    insert(db,row('page',retired,home.id,{...root.data,id:retired,name:'retired-only',title:'Retired only',body:'Retired-only knowledge remains solely in the protected original.'},'','','retired'));
    // Current children precede roots in the actual import corpus. The whole
    // baseline must be visible when reading any one of its revision anchors.
    const pages=rows.filter(r=>r.kind==='page'&&r.state==='active'&&[home.id,home.data.manager].includes(r.memoir));
    for(const p of pages)db.prepare('DELETE FROM records WHERE id=?').run(p.id);
    for(const p of pages.sort((a,b)=>Number(a.data.parent===null)-Number(b.data.parent===null)))insert(db,p);
  });
  const before=readFileSync(x.snapshot);
  assert.throws(()=>x.run(),{code:'legacy_unit_profile'},'Preserve mode refuses incompatible ancestry; there is no fallback.');
  assert.equal(existsSync(join(x.dir,'unit')),false);
  x.mapping.history={mode:'current-state-only',rationale:'Old canonical ancestry is incompatible. Omit prior revisions, retirements and retired-only knowledge; retain the unchanged original.'};x.mapping.companions=[];
  assert.throws(()=>x.run({at:(stage:string)=>{if(stage==='data-committed')throw Error('baseline-cut');}}),/baseline-cut/);
  const r=x.run(),e=r.engine,token=owner(r);let publication='',source='';
  try{
    assert.equal(r.conversion.historyMode,'current-state-only');assert.ok(r.conversion.omitted['records:revision']>0);assert.ok(r.conversion.omitted['records:page']>0);assert.ok(r.conversion.omitted.history_order>0);
    assert.ok(r.conversion.limitations.includes('prior-page-revisions-retirements-and-retired-only-memory-omitted'));
    assert.equal(e.store.get(retired),undefined);assert.equal(e.store.list('retirement').length,0);
    for(const original of x.rows.filter(r=>[x.home.id,x.home.data.manager].includes(r.memoir)&&r.kind==='page'&&r.state==='active'))assert.deepEqual(e.store.get(original.id),original);
    for(const original of x.rows.filter(r=>r.kind==='revision'&&[x.home.id,x.home.data.manager].includes(r.memoir)))assert.equal(e.store.get(original.id),undefined);
    assert.equal(e.store.get('budget:'+x.home.id)!.data.balance,0);assert.throws(()=>e.connectionAccess(x.f.scenario.owner.token));
    const reader=e.createAccount(x.home.id,'Baseline ordinary reader'),s=e.contexts.open(reader.token,'baseline-reader');prepare(e,s.token,s.entry);
    const p=e.store.list('page',{memoir:x.home.id,state:'active'}).find(r=>r.data.parent&&citations(r.data.body).size)!;prepare(e,s.token,p.id);
    const h=e.pageHistory(s.token,p.id),anchor=h.revisions[0].revision;
    assert.equal(h.revisions.length,1);assert.equal(h.revisions[0].importedBaseline,true);assert.equal(h.revisions[0].publication,null);assert.equal(h.importedHistory?.pageHistory,'omitted-before-import-baseline');assert.equal(h.importedHistory?.retiredPages,'omitted-during-import');
    assert.deepEqual(Object.keys(h.importedHistory!).sort(),['pageHistory','publicationDetails','retiredPages','workRecords']);
    assert.equal(e.historyRead(s.token,p.id,anchor).status,'withheld','Current reading never supplies historical credit.');
    assert.equal(e.historyRead(s.token,x.home.data.index,anchor).status,'delivered');assert.equal(e.historyRead(s.token,p.id,anchor).status,'delivered');
    const [ref,sourceId]=[...citations(p.data.body)][0];source=sourceId;
    const original=x.rows.find(r=>r.id===source)!,read=e.sourceReadReference(s.token,p.id,ref).source as any;assert.equal(read.content,original.data.content);assert.equal(read.importedAttribution.submittedBy,original.actor);
    const exported=e.exportForAccount(reader.token);assert.deepEqual(exported.importedHistory,h.importedHistory);assert.equal(exported.retirements.length,0);assert.equal(exported.publications.length,0);
    const historical=exported.navigation.views.find(v=>v.record===anchor&&v.cutoff!==Number.MAX_SAFE_INTEGER)!;
    assert.ok(historical.routes[p.data.parent!],'Child-first baseline export resolves the later parent.');
    for(const privateSource of x.rows.filter(r=>r.kind==='source'&&r.memoir===x.home.data.manager)){assert.throws(()=>e.sourceRead(s.token,privateSource.id),{code:'unavailable'});assert.equal(JSON.stringify(exported).includes(privateSource.data.content),false);}
    assert.doesNotMatch(JSON.stringify(h),/reviewedBy|rationale|omissionDigest|sourceSnapshotSha256|endpoint/);
    const destination=join(x.dir,'baseline-export');writeReadableExport(reserveExport(destination),exported);assert.match(readFileSync(join(destination,'Start.md'),'utf8'),/Prior page revisions, retirements and retired-only memory were omitted/);
    attachFixtureResources(e,join(x.dir,'host.sqlite'));e.setResource('simulation',true);e.fund(x.home.id,100,'native-funding');
    const w=worker(e,x.home.id);prepare(e,w.token,p.id);e.prepareEdit(w.token,p.id);e.sourceRead(w.token,source);
    const lead='Workshop memory preserves what participants supplied about their shared work, including the qualifications that make each statement useful. Its pages distinguish the observations in a source from the conclusions drawn by the contributor. Readers can inspect the retained original wording when a detail matters. The imported baseline establishes only the current account, while earlier incompatible page versions remain in the protected original. Later contributions can clarify the account without changing the source wording or turning historical submitters into current readers.';
    e.draft(w.token,p.id,markdown(p.data.title,lead+'\n\n'+p.data.body),crypto.randomUUID());e.prepareEdit(w.token,p.id);
    publication=e.publish(w.token,e.review(w.token,'Clarify imported memory','Preserve the exact statements, source attribution and the honest import boundary.',[source],crypto.randomUUID()).token,crypto.randomUUID()).publication;
    const fresh=e.contexts.open(token,'after-native');prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,p.id);const after=e.pageHistory(fresh.token,p.id);assert.equal(after.revisions[0].publication,publication);assert.equal(after.revisions[1].revision,anchor);assert.equal(after.importedHistory?.pageHistory,'omitted-before-import-baseline');
    const backup=backupDatabase(join(r.directory,'unit.sqlite'),join(x.dir,'kept'),3),bytes=readFileSync(backup.file),disposable=join(x.dir,'inspection.sqlite');copyFileSync(backup.file,disposable);
    assert.equal(checkUnitDatabase(disposable,{executableSchema:true}).embedded.memoir,x.home.id);assert.deepEqual(readFileSync(backup.file),bytes);
    const db=new DatabaseSync(disposable);try{for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all())db.exec(`DROP TRIGGER "${t.name}"`);db.prepare("UPDATE config SET value='tampered' WHERE key='legacy-conversion-provenance'").run();}finally{db.close();}assert.throws(()=>checkUnitDatabase(disposable),{code:'unit_backup_data'});
    e.revokeCredential(r.receipt.account!);
  }finally{e.close();}
  const reopened=openUnitEngine(r.directory);try{assert.ok(reopened.store.get(publication));assert.equal(reopened.store.get(source)!.data.content,x.rows.find(r=>r.id===source)!.data.content);assert.throws(()=>reopened.connectionAccess(token));}finally{reopened.close();}
  const replay=x.run();try{assert.equal(replay.credential,'superseded');assert.ok(replay.engine.store.get(publication));assert.equal(replay.engine.store.get('budget:'+x.home.id)!.data.balance,100);}finally{replay.engine.close();}
  assert.deepEqual(readFileSync(x.snapshot),before);
});

for(const mode of ['preserve','current-state-only'] as const)for(const mutation of ['parent-mismatch','current-cycle','content-hash','missing-source','cross-audience-source','current-hold','conflicting-admission'] as const)test(`${mode} import refuses damaged current state: ${mutation}`,()=>{
  const x=fixture((db,rows,home)=>{
    const p=rows.find(r=>r.id===home.data.index)!;
    if(mutation==='parent-mismatch'){p.data.parent=p.id;p.data.revision=contentRevision(p.data);put(db,p);}
    if(mutation==='current-cycle'){
      const a=row('page','p_'+'5'.repeat(32),home.id,{...p.data,id:'p_'+'5'.repeat(32),name:'cycle-a',parent:'p_'+'6'.repeat(32),links:[{target:'p_'+'6'.repeat(32),door:false}]}),b=row('page','p_'+'6'.repeat(32),home.id,{...p.data,id:'p_'+'6'.repeat(32),name:'cycle-b',parent:a.id,links:[{target:a.id,door:false}]});
      for(const r of [a,b]){r.data.revision=contentRevision(r.data);insert(db,r);}
    }
    if(mutation==='content-hash'){p.data.body+=' Changed without its hash.';put(db,p);}
    const cited=rows.find(r=>r.kind==='page'&&r.memoir===home.id&&citations(r.data.body).size)!;
    const id=[...citations(cited.data.body).values()][0];
    if(mutation==='missing-source')db.prepare('DELETE FROM records WHERE id=?').run(id);
    if(mutation==='cross-audience-source'){const r=rows.find(r=>r.id===id)!;r.memoir=home.data.manager;put(db,r);}
    if(mutation==='current-hold')db.prepare('INSERT INTO config VALUES(?,?)').run('restore-hold','true');
    if(mutation==='conflicting-admission'){const b=rows.find(r=>r.kind==='batch'&&r.memoir===home.id&&r.data.sources.length)!;b.actor='wrong-sender';put(db,b);}
  });x.mapping.history={mode,rationale:'Explicit fictional review of the selected history mode.'};assert.throws(()=>x.run(),{code:'legacy_unit_profile'});assert.equal(existsSync(join(x.dir,'unit')),false);
});

test('history loss needs an explicit reviewed mode and rationale',()=>{
  const x=fixture();for(const history of [undefined,{mode:'current-state-only',rationale:''},{mode:'automatic',rationale:'Try anything.'}])assert.throws(()=>convertLegacyUnit(x.snapshot,hash(x.snapshot),join(x.dir,'unit'),'import',{...x.mapping,history},{systemPages:fixtureTeaching}),{code:'legacy_unit_profile'});
  assert.equal(existsSync(join(x.dir,'unit')),false);
});
