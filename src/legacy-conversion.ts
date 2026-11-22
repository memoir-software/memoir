import {openLegacyConversionSnapshot,snapshotFile} from './legacy-snapshot.ts';
export {openLegacyConversionSnapshot} from './legacy-snapshot.ts';
/** Private, read-only v0.3 conversion analysis. This creates no unit, credential,
 * configuration or activation authority. The manifest is deliberately not an import. */
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,mkdtempSync,openSync,realpathSync,rmSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {digest,fail,type RecordRow} from './store.ts';
import {readText,resolveJson,storedRow,validateContentReferences} from './content.ts';
import {checkedPath,privateDirectory,privateFile,syncDirectory} from './private-files.ts';
import {LegacyOwnership,classification,type ConversionClassification} from './legacy-conversion-ownership.ts';

export interface LegacyConversionSummary {
  format:'memoir-legacy-preflight-1';state:'analysis-complete';conversionReady:false;
  logicalDigest:string;storageDigest:string;recordOrderDigest:string;manifestDigest:string;entries:number;blockers:number;units:number;
  gates:string[];capture:'operator-supplied-snapshot';readView:'sqlite-transaction';
}
const gates=['verified-unit-installer','reviewed-active-companion-mapping','external-artifact-and-host-client-preservation','rehearsed-cutover-and-rollback'];
const schema=(db:DatabaseSync)=>db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
const rawValue=(v:unknown):unknown=>v instanceof Uint8Array?{bytes:Buffer.from(v).toString('base64')}:typeof v==='bigint'?{integer:v.toString()}:v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,rawValue(x)])):v;
const rawHash=(v:unknown)=>digest(JSON.stringify(rawValue(v)));
const json=(v:unknown)=>JSON.stringify(v);
const quote=(v:string)=>'"'+v.replaceAll('"','""')+'"';
const manifestSchema=`CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
 CREATE TABLE entries(table_name TEXT NOT NULL,object_key TEXT NOT NULL,logical_hash TEXT NOT NULL,raw_hash TEXT NOT NULL,
 owner TEXT,audience TEXT NOT NULL,disposition TEXT NOT NULL,blockers TEXT NOT NULL,reason TEXT NOT NULL,
 PRIMARY KEY(table_name,object_key)) STRICT;
 CREATE TABLE destinations(table_name TEXT NOT NULL,object_key TEXT NOT NULL,owner TEXT NOT NULL,scope TEXT NOT NULL,audience TEXT NOT NULL,root TEXT NOT NULL,
 PRIMARY KEY(table_name,object_key,owner,scope,audience,root)) STRICT;
 CREATE TABLE content_refs(table_name TEXT NOT NULL,object_key TEXT NOT NULL,content_hash TEXT NOT NULL,
 PRIMARY KEY(table_name,object_key,content_hash)) STRICT;
 CREATE INDEX content_ref_hash ON content_refs(content_hash);
 CREATE TABLE issues(object_key TEXT PRIMARY KEY,code TEXT NOT NULL) STRICT;`;

function putMeta(db:DatabaseSync,key:string,value:unknown){db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(key,json(value));}
function summary(db:DatabaseSync):LegacyConversionSummary {
  const r=db.prepare("SELECT value FROM meta WHERE key='summary'").get();if(!r)fail('legacy_conversion_incomplete');
  const v=JSON.parse(String(r.value));if(v.format!=='memoir-legacy-preflight-1'||v.state!=='analysis-complete'||v.conversionReady!==false)fail('legacy_conversion_incomplete');return v;
}
function digestRows(db:DatabaseSync,tables:string[]){const h=createHash('sha256');for(const table of tables){h.update(json(table)+'\n');for(const r of db.prepare(`SELECT * FROM ${quote(table)} ORDER BY ${table==='entries'?'table_name,object_key':table==='destinations'?'table_name,object_key,owner,scope,audience,root':table==='content_refs'?'table_name,object_key,content_hash':'object_key'}`).iterate())h.update(json(r)+'\n');}return h.digest('hex');}

/** Analyze the supported schema one record at a time. Payloads are read and
 * hashed, never copied into the private manifest. Unknown semantics block. */
export function inspectLegacyConversion(snapshotPath:string,manifestPath:string):LegacyConversionSummary {
  snapshotPath=checkedPath(snapshotPath);manifestPath=checkedPath(manifestPath,true);
  if(resolve(snapshotPath)===resolve(manifestPath))fail('legacy_conversion_destination');
  if(['-wal','-shm','-journal'].some(s=>existsSync(manifestPath+s)))fail('legacy_conversion_destination');
  privateDirectory(dirname(manifestPath));
  const input=openLegacyConversionSnapshot(snapshotPath);
  try{return inspectLegacyConversionView(input,manifestPath);}finally{input.close();}
}
/** Analyze the already checked, retained source transaction used by conversion. */
function inspectLegacyConversionView(input:DatabaseSync,manifestPath:string):LegacyConversionSummary {
  let output:DatabaseSync|undefined;
  try{
    const fd=openSync(manifestPath,'wx',0o600);closeSync(fd);
    output=new DatabaseSync(manifestPath);output.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; '+manifestSchema);
    putMeta(output,'state','building');output.exec('BEGIN');
    const out=output,ownership=new LegacyOwnership(input),logical=createHash('sha256'),storage=createHash('sha256');
    const insert=out.prepare('INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?)');
    const ref=out.prepare('INSERT OR IGNORE INTO content_refs VALUES(?,?,?)');
    const destination=out.prepare('INSERT OR IGNORE INTO destinations VALUES(?,?,?,?,?,?)');
    let entries=0,blockers=0,units=0;
    const add=(table:string,key:string,value:unknown,raw:unknown,c:ConversionClassification)=>{
      const l=digest(json(value)),r=rawHash(raw),bs=[...new Set(c.blockers)].sort();
      insert.run(table,key,l,r,c.owner,c.audience,c.disposition,json(bs),c.reason);entries++;blockers+=bs.length;
      if(!['sqlite_master','content_pack'].includes(table))logical.update(json([table,key,l])+'\n');
      storage.update(json([table,key,r])+'\n');
    };
    const references=(table:string,key:string,r:any)=>{for(const hash of validateContentReferences(r,hash=>readText(input,hash)))ref.run(table,key,hash);};
    // Only a validated public scribe or manager-scope scribe root can confer a
    // destination on deduplicated evidence. First-writer scope is irrelevant.
    for(const raw of input.prepare("SELECT * FROM records WHERE kind IN ('review','publication') ORDER BY id").iterate()){
      const r=storedRow<RecordRow>(input,raw);if(!r.data?.snapshots)continue;
      const owner=ownership.snapshotRoot(r),old=ownership.snapshotRef(r.data.snapshots.old),proposed=ownership.snapshotRef(r.data.snapshots.proposed);
      if(!owner||!old||!proposed){out.prepare('INSERT INTO issues VALUES(?,?)').run(r.id,'snapshot-root-or-closure-unverified');continue;}
      let privateLeak=false;
      if(owner.audience==='ordinary')for(const s of [old,proposed])for(const id of s.pages){const page=ownership.get(id)!;if(ownership.scope(page.data?.memoir)?.kind==='manager')privateLeak=true;}
      if(privateLeak){out.prepare('INSERT INTO issues VALUES(?,?)').run(r.id,'snapshot-private-audience-conflict');continue;}
      for(const s of [old,proposed])for(const id of [s.list.id,...s.pages])destination.run('records',id,owner.owner,owner.scope,owner.audience,owner.root);
    }
    for(const r of schema(input))add('sqlite_master',json([r.type,r.name]),r,r,classification(null,'host-private','storage-schema','Exact supported schema; not installation authority.'));
    for(const raw of input.prepare('SELECT * FROM records ORDER BY id').iterate()){
      const r=storedRow<RecordRow>(input,raw),c=ownership.record(r);references('records',r.id,raw);
      if(r.kind==='memoir'&&ownership.scope(r.id)?.kind==='ordinary'){units++;c.blockers.push('active-companion-mapping-required');}
      const issue=out.prepare('SELECT code FROM issues WHERE object_key=?').get(r.id);if(issue)c.blockers.push(String(issue.code));
      if(['review-snapshot','review-snapshot-page'].includes(r.kind)&&!out.prepare("SELECT 1 FROM destinations WHERE table_name='records' AND object_key=? LIMIT 1").get(r.id)){c.disposition='blocked';c.blockers.push('snapshot-no-validated-receiver');}
      add('records',r.id,r,raw,c);
    }
    for(const raw of input.prepare('SELECT * FROM history_order ORDER BY seq').iterate()){
      const revision=ownership.get(raw.revision),page=ownership.get(raw.page),scope=ownership.scope(String(raw.memoir));
      const ok=revision?.kind==='revision'&&revision.memoir===raw.memoir&&revision.parent===raw.page&&revision.data?.reason===raw.reason&&page?.kind==='page'&&page.memoir===raw.memoir;
      add('history_order',String(raw.seq),raw,raw,classification(scope?.owner??null,scope?.kind==='manager'?'manager-private':scope?.kind==='system'?'system':'ordinary','retain-history-order','Preserve sparse legacy sequence as source-local provenance; canonical-history validation remains required.',ok&&scope?['historical-canonical-validation-required']:['history-lineage-invalid']));
    }
    for(const raw of input.prepare('SELECT * FROM events ORDER BY seq').iterate()){
      const e=storedRow<any>(input,raw),scope=ownership.scope(e.memoir);references('events',String(e.seq),raw);
      // Event audience is explicit producer metadata, not implied by row scope.
      add('events',String(e.seq),e,raw,classification(scope?.owner??null,e.audience==='private'?'actor-private':e.audience==='memoir'?(scope?.kind==='manager'?'manager-private':'ordinary'):'unknown','retain-event','Preserve actor, original audience, subject, timestamp and sequence; event-type semantics still require review.',['event-producer-semantics-unverified',...(!scope?['event-owner-unresolved']:[])]));
    }
    for(const raw of input.prepare('SELECT * FROM receipts ORDER BY actor,key').iterate()){
      const key=json([raw.actor,raw.key]),value={actor:raw.actor,key:raw.key,input:resolveJson(input,raw,'input'),output:resolveJson(input,raw,'output')},actor=ownership.get(raw.actor),scope=actor&&ownership.scope(actor.memoir);references('receipts',key,raw);
      add('receipts',key,value,raw,classification(scope?.owner??null,'host-private','blocked','Retain exact spent operation key and result; actor identity alone cannot authorize replay or choose a public audience.',[scope?'receipt-operation-semantics-unverified':'receipt-actor-unmapped']));
    }
    for(const r of input.prepare('SELECT * FROM credits ORDER BY session,page').iterate()){
      // Session suffixes name distinct historical credit namespaces.
      const s=ownership.get(String(r.session).split(':',1)[0]),owner=s?.kind==='session'?ownership.scope(s.memoir):undefined;
      add('credits',json([r.session,r.page]),r,r,classification(owner?.owner??null,'context-private','historical-context','Keep exact historical credit; never grant fresh-context preparation.',owner?['credit-namespace-retirement-required']:['credit-owner-unresolved']));
    }
    for(const r of input.prepare('SELECT * FROM config ORDER BY key').iterate())add('config',String(r.key),r,r,classification(null,'host-private',r.key==='schema'?'storage-schema':'blocked',r.key==='schema'?'Storage format version, not memoir content.':'Unknown or version-specific configuration must be explicitly mapped.',r.key==='schema'?[]:['config-key-unmapped']));
    for(const r of input.prepare('SELECT * FROM sqlite_sequence ORDER BY name').iterate())add('sqlite_sequence',String(r.name),r,r,classification(null,'host-private','rebuild-sequence','Preserve source allocator evidence; derive safe local next sequence.',r.name==='history_order'?[]:['sequence-owner-unmapped']));
    for(const r of input.prepare('SELECT * FROM content ORDER BY hash').iterate()){
      const hash=Buffer.from(r.hash as Uint8Array).toString('hex'),text=readText(input,hash),referenced=!!out.prepare('SELECT 1 FROM content_refs WHERE content_hash=? LIMIT 1').get(hash);
      add('content',hash,{hash,text},r,classification(null,'enclosing-records',referenced?'copy-per-receiver':'blocked','Text ownership derives from every retaining record; physical deduplication grants no audience.',referenced?[]:['unreferenced-content-disposition-required']));
    }
    for(const r of input.prepare('SELECT * FROM content_pack ORDER BY id').iterate())add('content_pack',String(r.id),{id:r.id},r,classification(null,'host-private','repack-reachable-text','Opaque physical encoding only; never copy a whole pack to a unit.'));
    // Store.list's insertion order is retained behavior (including earlier
    // review delivery). Commit ordered identities, not portable numeric rowids.
    const order=createHash('sha256');for(const r of input.prepare('SELECT id FROM records ORDER BY rowid').iterate())order.update(json(r.id)+'\n');
    const recordOrderDigest=order.digest('hex');logical.update(json(['record-order',recordOrderDigest])+'\n');storage.update(json(['record-order',recordOrderDigest])+'\n');
    // Classifications/closure are covered separately from source payload hashes.
    const result:LegacyConversionSummary={format:'memoir-legacy-preflight-1',state:'analysis-complete',conversionReady:false,logicalDigest:logical.digest('hex'),storageDigest:storage.digest('hex'),recordOrderDigest,manifestDigest:digestRows(out,['entries','destinations','content_refs','issues']),entries,blockers,units,gates,capture:'operator-supplied-snapshot',readView:'sqlite-transaction'};
    putMeta(out,'summary',result);putMeta(out,'state','analysis-complete');out.exec('COMMIT');
    out.close();output=undefined;
    const fd2=openSync(manifestPath,'r');try{fsyncSync(fd2);}finally{closeSync(fd2);}syncDirectory(dirname(manifestPath));return result;
  }catch(error){if(output?.isTransaction)output.exec('ROLLBACK');throw error;}
  finally{output?.close();}
}

/** Recompute all source identities, hashes, classifications and closure, then
 * compare every manifest relation. Matching summaries alone are insufficient. */
export function verifyLegacyConversionManifest(snapshotPath:string,manifestPath:string):LegacyConversionSummary {
  const input=openLegacyConversionSnapshot(snapshotPath);
  try{return verifyLegacyConversionManifestView(input,manifestPath);}finally{input.close();}
}
/** Verification and downstream copying share this exact read transaction. */
export function verifyLegacyConversionManifestView(input:DatabaseSync,manifestPath:string):LegacyConversionSummary {
  manifestPath=checkedPath(manifestPath);snapshotFile(manifestPath);
  const existing=new DatabaseSync(manifestPath,{readOnly:true}),dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-preflight-')));
  try{
    existing.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    const expected=new DatabaseSync(':memory:');
    try{expected.exec(manifestSchema);if(json(schema(existing))!==json(schema(expected)))fail('legacy_conversion_manifest_mismatch');}finally{expected.close();}
    const prior=summary(existing),actual=inspectLegacyConversionView(input,join(dir,'verification.sqlite'));
    if(json(prior)!==json(actual)||digestRows(existing,['entries','destinations','content_refs','issues'])!==actual.manifestDigest)fail('legacy_conversion_manifest_mismatch');
    const generated=new DatabaseSync(join(dir,'verification.sqlite'),{readOnly:true});
    try{if(json(schema(existing))!==json(schema(generated))||json(existing.prepare('SELECT * FROM meta ORDER BY key').all())!==json(generated.prepare('SELECT * FROM meta ORDER BY key').all()))fail('legacy_conversion_manifest_mismatch');}finally{generated.close();}
    return prior;
  }finally{existing.close();rmSync(dir,{recursive:true,force:true});}
}
