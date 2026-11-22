/** Current import boundaries using a released ordinary/private corpus.
 * The former all-producer matrix mixed these with obsolete operational claims.
 * See the one-time transition policy in manual/cutover.md. Native history modes,
 * retirement, publication and retry live in legacy-unit-conversion.test.ts;
 * the separate account profile lives in account-current-input.test.ts. */
import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,realpathSync,chmodSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {storedRow,encodeJson,refsCell} from '../src/content.ts';
import {digest,type RecordRow} from '../src/store.ts';
import {convertLegacyUnit,type LegacyUnitMapping} from '../src/legacy-unit-conversion.ts';
import {contentRevision} from '../src/pages.ts';
import {storeSnapshot} from '../src/review-snapshots.ts';
import {fixtureTeaching,prepare} from './helpers.ts';
const rich=new URL('./fixtures/v0325-manager-saving/two-saves.json',import.meta.url);
const canary='OMITTED-PRIVATE-STATE-CANARY',internalSecret='fictional-omitted-internal-secret';
type Mutation=(db:DatabaseSync,rows:RecordRow[],home:RecordRow)=>void;
function put(db:DatabaseSync,r:RecordRow){
  const d=encodeJson(db,r.data);
  db.prepare('UPDATE records SET memoir=?,actor=?,state=?,data=?,refs=? WHERE id=?').run(r.memoir,r.actor,r.state,d.json,refsCell(d.refs),r.id);
}
function fixture(mutate?:Mutation){
  const f=JSON.parse(readFileSync(rich,'utf8'));
  assert.equal(digest(JSON.stringify(f.payload)),f.digest);
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-protected-'))),snapshot=join(dir,'source.sqlite'),destination=join(dir,'unit');
  const db=new DatabaseSync(snapshot);
  db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
  for(const t of f.payload.schema.filter((r:any)=>r.type==='table'&&r.name!=='sqlite_sequence'))db.exec(t.sql);
  for(const [table,rows] of Object.entries(f.payload.tables) as [string,any[]][]){
    if(table==='sqlite_sequence')db.exec('DELETE FROM sqlite_sequence');
    for(const r of rows){const values=Object.values(r).map((v:any)=>v&&typeof v==='object'?Buffer.from(v.$bytes,'base64'):v);db.prepare(`INSERT INTO "${table}" VALUES(${values.map(()=>'?').join(',')})`).run(...values);}
  }
  for(const i of f.payload.schema.filter((r:any)=>r.type==='index'&&r.sql))db.exec(i.sql);
  db.exec('COMMIT');
  const readRows=()=>db.prepare('SELECT * FROM records ORDER BY rowid').all().map(r=>storedRow<RecordRow>(db,r));
  const initial=readRows(),home=initial.find(r=>r.id===f.scenario.memoir.memoir)!;
  mutate?.(db,initial,home);
  const rows=readRows(),history=db.prepare('SELECT * FROM history_order ORDER BY seq').all();
  const oldReceipts=db.prepare('SELECT actor,key FROM receipts').all();
  const omittedCounts=Object.fromEntries(['events','credits','receipts','config'].map(table=>[table,Number(db.prepare(`SELECT count(*) n FROM ${table}`).get()!.n)]));
  db.close();chmodSync(snapshot,0o600);
  const before=readFileSync(snapshot);
  const mapping:LegacyUnitMapping={format:'memoir-memory-import-1',memoir:home.id,
    reviewedBy:'Fictional reviewer',reviewedAt:'2026-11-14T00:00:00.000Z',
    rationale:'Preserve the released ordinary and private knowledge without reviving old work.',
    history:{mode:'preserve',rationale:'This released corpus has compatible page history.'},
    guidanceDisposition:'The fictional retired guidance is generic obsolete teaching; current private judgment remains in editor memory.',
    companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}};
  const run=()=>convertLegacyUnit(snapshot,createHash('sha256').update(before).digest('hex'),destination,'import',mapping,{systemPages:fixtureTeaching});
  return {f,dir,snapshot,destination,before,home,rows,history,oldReceipts,omittedCounts,run};
}
/** Assert exact memory separately from historical execution and access. */
function assertImported(x:ReturnType<typeof fixture>){
  const r=x.run(),e=r.engine,scopes=new Set([x.home.id,x.home.data.manager]);
  try{
    assert.equal(r.conversion.profile,'memory-and-attribution-v1');
    assert.equal(r.conversion.conversionReady,false);
    const retained=new Set<string>(scopes);
    for(const original of x.rows.filter(r=>scopes.has(r.memoir))){
      if(['page','revision','retirement'].includes(original.kind)){
        retained.add(original.id);assert.deepEqual(e.store.get(original.id),original);
      }
      if(original.kind==='source'){
        retained.add(original.id);const imported=e.store.get(original.id)!;
        const {importedAttribution,...data}=imported.data;
        assert.deepEqual({...imported,data},original);
        assert.deepEqual(importedAttribution,{submittedBy:original.actor,
          submitterName:x.rows.find(a=>a.id===original.actor)?.data.name??null,
          origin:original.data.origin,recordDigest:digest(JSON.stringify(original))});
      }
    }
    for(const scope of scopes){
      assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order WHERE memoir=? ORDER BY seq').all(scope),x.history.filter(h=>h.memoir===scope));
      for(const kind of ['page','revision','retirement','source'])assert.deepEqual(
        e.store.list(kind,{memoir:scope}).map(r=>r.id).sort(),
        x.rows.filter(r=>r.memoir===scope&&r.kind===kind).map(r=>r.id).sort());
    }
    // Import supplies neither read credit nor replayed historical events.
    assert.equal(e.store.db.prepare('SELECT count(*) n FROM credits').get()!.n,0);
    assert.equal(e.store.db.prepare('SELECT count(*) n FROM events').get()!.n,0);
    for(const kind of ['task','session','session_credential','runner','manager-state','manager-cycle','unsent_items','draft','held','publication','credential','account']){
      for(const old of x.rows.filter(r=>r.kind===kind))assert.equal(e.store.get(old.id),undefined,`${kind} ${old.id} must not return`);
    }
    assert.equal(e.store.list('account').length,1);assert.equal(e.store.list('grant').length,1);
    assert.equal(e.store.get('budget:'+x.home.id)!.data.balance,0);
    const expectedOmissions:Record<string,number>={};
    for(const old of x.rows)if(!retained.has(old.id))expectedOmissions['records:'+old.kind]=(expectedOmissions['records:'+old.kind]??0)+1;
    for(const [kind,count] of Object.entries(expectedOmissions))assert.equal(r.conversion.omitted[kind],count,kind);
    for(const [table,count] of Object.entries(x.omittedCounts))assert.equal(r.conversion.omitted[table]??0,count,table);
    for(const receipt of x.oldReceipts)assert.equal(e.store.receipt(String(receipt.actor),String(receipt.key)),undefined);
    assert.match(r.conversion.omissionDigest,/^[a-f0-9]{64}$/);
    const provenance=String(e.store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()!.value);
    assert.equal(digest(provenance),r.unit.migrationManifest);
    assert.equal(e.store.get('system')!.data.fingerprint,digest(JSON.stringify(fixtureTeaching)));
    assert.equal(e.store.get('unknown-log'),undefined);assert.equal(e.store.receipt('old-context','future'),undefined);
    for(const token of [x.f.scenario.owner.token,x.f.scenario.member.token,internalSecret])assert.throws(()=>e.connectionAccess(token),{code:'unavailable'});
    const ownerToken=JSON.parse(readFileSync(join(r.directory,'connection.json'),'utf8')).token;
    assert.equal(e.connectionAccess(ownerToken).permission,'owner');
    const member=e.createAccount(x.home.id,'New ordinary reader'),s=e.contexts.open(member.token,'fresh-member');
    prepare(e,s.token,s.entry);
    const exported=JSON.stringify(e.exportForAccount(member.token));
    assert.equal(exported.includes(canary),false);
    for(const p of x.rows.filter(r=>r.memoir===x.home.data.manager&&r.kind==='page'))assert.throws(()=>e.read(s.token,p.id),{code:'unavailable'});
    for(const source of x.rows.filter(r=>r.memoir===x.home.data.manager&&r.kind==='source')){
      assert.throws(()=>e.sourceRead(s.token,source.id),{code:'unavailable'});assert.equal(exported.includes(source.data.content),false);
    }
    const owner=e.contexts.open(ownerToken,'fresh-owner');prepare(e,owner.token,owner.entry);
    const privateRoot=e.memoir(x.home.data.manager).data.index;
    prepare(e,owner.token,privateRoot);assert.equal(e.read(owner.token,privateRoot).status,'delivered');
    for(const source of x.rows.filter(r=>r.memoir===x.home.data.manager&&r.kind==='source'))assert.equal(e.sourceRead(owner.token,source.id).content,source.data.content);
    assert.equal(JSON.stringify(e.exportForAccount(ownerToken)).includes(canary),false);
    return {coverage:r.conversion.coverageDigest,omissions:r.conversion.omissionDigest};
  }finally{e.close();assert.deepEqual(readFileSync(x.snapshot),x.before);}
}
const rejected:Record<string,{mutate:Mutation;message:string}>={
  'missing-source':{mutate:(db,rows,home)=>{db.prepare('DELETE FROM records WHERE id=?').run(rows.find(r=>r.kind==='source'&&r.memoir===home.id)!.id);},message:'Citation source is missing or crosses its audience.'},
  'private-source-retagged':{mutate:(db,rows,home)=>{const r=rows.find(r=>r.kind==='source'&&r.memoir===home.data.manager)!;r.memoir=home.id;put(db,r);},message:'Citation source is missing or crosses its audience.'},
  'history-missing':{mutate:(db,_rows,home)=>{db.prepare('DELETE FROM history_order WHERE seq=(SELECT max(seq) FROM history_order WHERE memoir=?)').run(home.id);},message:'Current page differs from its final history.'},
  'canonical-cycle':{mutate:(db,rows,home)=>{const r=rows.find(r=>r.kind==='revision'&&r.memoir===home.id&&r.data.reason==='founding')!;r.data.page.parent=r.parent;r.data.page.revision=contentRevision(r.data.page);put(db,r);},message:'Invalid historical canonical ancestry.'},
  'source-actor':{mutate:(db,rows,home)=>{const source=rows.find(r=>r.kind==='source'&&r.memoir===home.id)!;source.actor=rows.find(r=>r.kind==='account'&&r.memoir===home.id&&r.data.owner)!.id;source.data.origin=source.actor;put(db,source);},message:'Retained source conflicts with its recorded sender.'},
};
for(const [name,{mutate,message}] of Object.entries(rejected))test('retained memory rejects '+name+' at its own validation',()=>{
  const x=fixture(mutate);
  assert.throws(x.run,{code:'legacy_unit_profile',message});
  assert.equal(existsSync(x.destination),false);assert.equal(existsSync(join(x.dir,'.memoir-placements')),false);
  assert.deepEqual(readFileSync(x.snapshot),x.before);
});
const omitted:Record<string,Mutation>={
  'unknown-optional':(db,_rows,home)=>{
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,NULL)').run('unknown-log','future-log',home.id,'','','active',JSON.stringify({unmodeled:canary}));
    db.prepare('INSERT INTO receipts VALUES(?,?,?,?,NULL)').run('old-context','future','{}',JSON.stringify({private:canary}));
  },
  'history-candidate':(db,rows,home)=>{const r=rows.find(r=>r.kind==='publication'&&r.memoir===home.id)!;r.data.candidate[0].body+=' '+canary;put(db,r);},
  'private-snapshot':(db,rows,home)=>{
    const p=rows.find(r=>r.kind==='publication'&&r.memoir===home.id)!,privatePage=rows.find(r=>r.kind==='page'&&r.memoir===home.data.manager)!;
    const frozen=storeSnapshot(db,home.id,[{...privatePage.data,body:privatePage.data.body+' '+canary}]);p.data.snapshots={old:frozen,proposed:frozen};put(db,p);
  },
  'internal-login':(db,rows,home)=>{
    const a=rows.find(r=>r.kind==='account'&&r.id.startsWith('manager:'))!;
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,NULL)').run(digest(internalSecret),'credential',home.id,'','','active',JSON.stringify({account:a.id}));
  },
  'private-passage':(db,rows,home)=>{
    const p=rows.find(r=>r.kind==='publication'&&r.memoir===home.id)!,source=rows.find(r=>r.kind==='source'&&r.memoir===home.data.manager)!;
    p.data.evidencePassages=[{receipt:canary,source:source.id,version:digest(source.data.content),offset:0,end:source.data.content.length}];put(db,p);
  },
  'missing-guide-grant':(db,_rows,home)=>{db.prepare('DELETE FROM records WHERE id=?').run(home.id+':'+home.data.guidance);},
  'revoked-guide-grant':(db,rows,home)=>{const r=rows.find(r=>r.id===home.id+':'+home.data.guidance)!;r.state='revoked';put(db,r);},
};
test('omitted state cannot alter retained memory, leak private packets or revive authority',async t=>{
  const baseline=assertImported(fixture());
  for(const [name,mutate] of Object.entries(omitted))await t.test(name,()=>{
    const result=assertImported(fixture(mutate));
    assert.equal(result.coverage,baseline.coverage,'The exact retained corpus and history stay unchanged.');
    assert.notEqual(result.omissions,baseline.omissions,'The omission commitment accounts for the changed old state.');
  });
});
