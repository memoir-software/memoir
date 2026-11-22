/** Private data inspection and explicit release-schema comparison of disposable
 * native database copies. Neither mode establishes placement admission. */
import {DatabaseSync} from 'node:sqlite';
import {operationalHolds} from './operational-holds.ts';
import {lstatSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {healthy} from './backup.ts';
import {archiveSchema} from './archive-storage.ts';
import {storageSchema,unitRecordGuards,unitFixedGuards,unitPlacementGuards,unitConversionSchema} from './store-schema.ts';
import {resolveJson,storedRow} from './content.ts';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {digest,fail,schemaVersion} from './store.ts';
import {parseUnitPlacement,validateUnit,type UnitDescriptor,type UnitOwnership} from './unit-descriptor.ts';

// The columns consumed by the existing data validators, not a copy of the
// executable schema. Default checking leaves those semantics unchecked.
const tables:Record<string,string>={
  records:'id:TEXT kind:TEXT memoir:TEXT actor:TEXT parent:TEXT state:TEXT data:TEXT refs:TEXT',
  history_order:'seq:INTEGER revision:TEXT memoir:TEXT page:TEXT reason:TEXT',
  events:'seq:INTEGER memoir:TEXT actor:TEXT audience:TEXT subject:TEXT type:TEXT at:TEXT data:TEXT refs:TEXT',
  receipts:'actor:TEXT key:TEXT input:TEXT output:TEXT refs:TEXT',
  credits:'session:TEXT page:TEXT revision:TEXT delivered:TEXT',
  config:'key:TEXT value:TEXT',sqlite_sequence:'name: seq:',
  content:'hash:BLOB size:INTEGER codec:INTEGER body:BLOB pack:INTEGER start:INTEGER',
  content_pack:'id:INTEGER size:INTEGER body:BLOB',
};
const archives:Record<string,string>={
  archive_records:'archive:TEXT id:TEXT kind:TEXT memoir:TEXT actor:TEXT parent:TEXT state:TEXT data:TEXT refs:TEXT ordinal:INTEGER',
  archive_history_order:'archive:TEXT seq:INTEGER revision:TEXT memoir:TEXT page:TEXT reason:TEXT ordinal:INTEGER',
  archive_events:'archive:TEXT seq:INTEGER memoir:TEXT actor:TEXT audience:TEXT subject:TEXT type:TEXT at:TEXT data:TEXT refs:TEXT ordinal:INTEGER',
  archive_seals:'archive:TEXT digest:TEXT',
};
const primaryKeys:Record<string,string[]>={records:['id'],history_order:['seq'],events:['seq'],receipts:['actor','key'],
  credits:['session','page'],config:['key'],content_pack:['id'],archive_records:['archive','id'],
  archive_history_order:['archive','seq'],archive_events:['archive','seq'],archive_seals:['archive']};
const nullable=new Set(['records.refs','history_order.seq','events.seq','events.refs','receipts.refs',
  'sqlite_sequence.name','sqlite_sequence.seq','content.body','content.pack','content.start','content_pack.id',
  'archive_records.refs','archive_events.refs']);
const invalid=():never=>fail('unit_backup_data','The selected copy does not pass native unit data checks. Preserve it for private investigation.');
const keys=(value:unknown,expected:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join()===expected.sort().join();
function shape(db:DatabaseSync,expected:Record<string,string>){
  for(const [name,columns] of Object.entries(expected)){
    const table=db.prepare("SELECT type FROM sqlite_master WHERE name=?").get(name);
    if(table?.type!=='table')invalid();
    const actual=db.prepare(`PRAGMA table_xinfo(${name})`).all();
    if(actual.some(r=>r.hidden!==0||r.notnull!==Number(!nullable.has(`${name}.${r.name}`))||r.pk!==(primaryKeys[name]??[]).indexOf(String(r.name))+1)||
      actual.map(r=>`${r.name}:${r.type}`).join(' ')!==columns)invalid();
    // Views and virtual tables cannot stand in for the relations being checked.
    if(db.prepare('PRAGMA table_list').all().find(r=>r.name===name)?.type!=='table')invalid();
  }
}
/** Compare schema text from SQLite, never execute SQL supplied by the copy.
 * Build the selected release's expected schema in memory from its own producers. */
const schemaDigest=(db:DatabaseSync)=>digest(JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name").all()));
function checkSchema(db:DatabaseSync,unit:UnitDescriptor){
  const expected=new DatabaseSync(':memory:');
  try{
    expected.exec(storageSchema(schemaVersion));
    for(const sql of unitPlacementGuards())expected.exec(sql);
    archiveSchema(expected,unit,()=>false);
    if(unit.migrationManifest)expected.exec(unitConversionSchema);
    for(const sql of Object.values(unitRecordGuards(unit)))expected.exec(sql);
    for(const sql of unitFixedGuards)expected.exec(sql);
    const fingerprint=schemaDigest(expected);
    if(schemaDigest(db)!==fingerprint)fail('unit_backup_schema','The selected copy does not match this checkout\'s native executable schema. Preserve it for private investigation.');
    return fingerprint;
  }finally{expected.close();}
}
const hostKinds=new Set(['resource','dogfood-context','dogfood-session','developer-feedback','feedback-delivery','ownership-recovery','teaching-update']);

/** The caller supplies a consistent disposable copy, never a retained backup or
 * live database. Read-only SQLite may still write sidecars in its directory. */
export function checkUnitDatabase(path:string,options:{executableSchema?:boolean}={}){
  const database=checkedPath(path);privateDirectory(dirname(database));privateFile(database);
  for(const suffix of ['-wal','-shm','-journal'])if(lstatSync(database+suffix,{throwIfNoEntry:false}))privateFile(database+suffix);
  const db=new DatabaseSync(database,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    shape(db,tables);
    const value=(key:string)=>db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;
    if(value('schema')!==schemaVersion)invalid();
    const owner=JSON.parse(String(value('unit-descriptor'))) as UnitOwnership;
    if(!keys(owner,['format','memoir','ordinary','editor','archivalScopes',...(owner?.migrationManifest!==undefined?['migrationManifest']:[])]))invalid();
    const placement=parseUnitPlacement(value('unit-placement'),owner.memoir);
    if(!keys(placement,['memoir','generation','lifecycle',...(placement.lifecycle==='fenced'?['operation']:[])]))invalid();
    const unit=validateUnit({...owner,generation:placement.generation,lifecycle:'active'});
    const schemaSha256=options.executableSchema?checkSchema(db,unit):undefined;
    const expected={...tables,...(unit.archivalScopes.length?archives:{})};shape(db,expected);
    const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>String(r.name));
    if(names.join()!==Object.keys(expected).sort().join())invalid();
    if(unit.migrationManifest!==undefined){const provenance=value('legacy-conversion-provenance');if(typeof provenance!=='string'||digest(provenance)!==unit.migrationManifest)invalid();}
    else if(value('legacy-conversion-provenance')!==undefined)invalid();
    const scopes=[unit.memoir,unit.editor.scope,'system'];
    const get=(id:string)=>{const r=db.prepare('SELECT * FROM records WHERE id=?').get(id);return r&&storedRow(db,r);};
    for(const [scope,root,kind] of [[unit.memoir,unit.ordinary.root,'ordinary'],[unit.editor.scope,unit.editor.root,'editor']]){
      const home=get(scope),page=get(root);
      if(home?.kind!=='memoir'||home.memoir!==scope||home.state!=='active'||home.data.kind!==kind||home.data.index!==root||home.data.budget!==unit.memoir||home.data.editor!==unit.editor.scope||
        page?.kind!=='page'||page.state!=='active'||page.memoir!==scope||page.data.id!==root||page.data.memoir!==scope||page.data.parent!==null)invalid();
    }
    for(const raw of db.prepare('SELECT * FROM records').iterate()){
      const r=storedRow(db,raw),d=r.data;
      if(!scopes.includes(r.memoir)||hostKinds.has(r.kind)||r.kind==='memoir'&&(r.id!==r.memoir||!scopes.includes(r.id))||
        r.kind==='unit-teaching-update'&&r.memoir!=='system'||
        ['page','session','draft'].includes(r.kind)&&d?.memoir!==r.memoir||r.kind==='page'&&d?.id!==r.id||
        r.kind==='revision'&&d?.page?.memoir!==r.memoir)invalid();
    }
    for(const table of ['events','history_order'])if(db.prepare(`SELECT 1 FROM ${table} WHERE memoir IS NULL OR memoir NOT IN (?,?,?) LIMIT 1`).get(...scopes))invalid();
    // Resolve all payloads, including rows with no out-of-line content. Never
    // interpret arbitrary strings as identities or filesystem locations.
    for(const r of db.prepare('SELECT data,refs FROM events').iterate())resolveJson(db,r);
    for(const r of db.prepare('SELECT input,output,refs FROM receipts').iterate()){resolveJson(db,r,'input');resolveJson(db,r,'output');}
    healthy(db);
    const counts=Object.fromEntries(Object.keys(expected).map(name=>[name,Number(db.prepare(`SELECT count(*) AS n FROM ${name}`).get()!.n)]));
    const holds=operationalHolds(db);
    const activeIncidents=Number(db.prepare("SELECT count(*) AS n FROM records WHERE kind='incident' AND state='active'").get()!.n);
    db.exec('COMMIT');
    return {validation:options.executableSchema?'unit-database-schema-and-content' as const:'unit-database-content' as const,storageVersion:schemaVersion,integrity:'ok',foreignKeys:'ok',
      embedded:{memoir:unit.memoir,generation:placement.generation,lifecycle:placement.lifecycle},counts,holds,activeIncidents,
      workersStarted:false,executableSchema:options.executableSchema?'matches-checkout':'not-checked',...(schemaSha256?{schemaSha256}:{}),hostAuthority:'not-checked',captureCompleteness:'not-checked',
      runtimeFiles:'not-checked',restoration:'not-checked',activation:'not-authorized'};
  }catch(error){if((error as {code?:string})?.code==='unit_backup_schema')throw error;return invalid();}finally{db.close();}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const [command,path,...extra]=process.argv.slice(2);
    if(!['check','check-schema'].includes(command)||!path||extra.length)fail('unit_backup_usage','node src/unit-backup.ts check|check-schema DISPOSABLE_DB_COPY');
    console.log(JSON.stringify(checkUnitDatabase(path,{executableSchema:command==='check-schema'})));
  }catch(error){console.error(JSON.stringify({error:(error as {code?:string}).code??'unit_backup_data'}));process.exitCode=1;}
}
