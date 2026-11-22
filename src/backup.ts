import {validateUnitArchives} from './archive-storage.ts';
import {validateModelInputs} from './model-input.ts';
import {validateReviewSnapshots} from './review-snapshots.ts';
import {version2SchemaDigest,version2TableNames} from './storage-version-2.ts';
import {addressOf,readText,resolveJson,resolveWith,rowAddresses,storeText,validateContent} from './content.ts';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, digest, fail, id, schemaVersion } from './store.ts';
import { renderPage, type Page } from './pages.ts';
import { BackupJSON } from './backup-json.ts';
import {markRestoredFeedbackUncertain} from './feedback-delivery.ts';

// This module is a private server-administration interface, never a worker tool.
// Rows keep their stored form and refs; `content` carries each text they
// address once, as its exact text, last so a streaming check knows which
// texts current pages need before it reaches them.
const columns = {
  records:['id','kind','memoir','actor','parent','state','data','refs'],
  history_order:['seq','revision','memoir','page','reason'],
  events:['seq','memoir','actor','audience','subject','type','at','data','refs'],
  receipts:['actor','key','input','output','refs'],
  credits:['session','page','revision','delivered'],
  config:['key','value'],
  sqlite_sequence:['name','seq'],
  content:['hash','text'],
} as const;
const format='memoir-instance-backup-2';
type Table = keyof typeof columns;
type Cell = string | number | null;
type Tables = Record<Table, Cell[][]>;
interface Archive {
  format:typeof format; boundary:'private-entire-instance';
  schema:string; created:string; tables:Tables;
  pages:{id:string;memoir:string;revision:string;markdown:string}[];
}
interface Packet { checksum:string; archive:Archive }
function schema(db:DatabaseSync) {
  return digest(JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name").all()));
}
function currentSchema() { const s=new Store(':memory:');try{return schema(s.db);}finally{s.close();} }
function* rows(db:DatabaseSync,name:Table):Generator<Record<string,Cell>> {
  // Each text once, decoded whatever its codec; restore stores it raw.
  if(name==='content'){for(const r of db.prepare('SELECT hash FROM content ORDER BY rowid').iterate()){const hash=Buffer.from(r.hash as Uint8Array).toString('hex');yield {hash,text:readText(db,hash)};}return;}
  yield* db.prepare(`SELECT ${columns[name].join(',')} FROM ${name} ORDER BY rowid`).iterate() as Iterable<Record<string,Cell>>;
}
/** A cell may be NULL only in refs, which lists JSON pointers. */
function validCell(field:string,value:unknown) {
  if(field==='seq')return Number.isSafeInteger(value)&&(value as number)>=0;
  if(field!=='refs')return typeof value==='string';
  if(value===null)return true;
  try{const refs=JSON.parse(value as string);return Array.isArray(refs)&&refs.length>0&&refs.every(p=>typeof p==='string');}catch{return false;}
}
/** SQLite's own checks: page structure, indexes and foreign keys. */
function intact(db:DatabaseSync) {
  const integrity=db.prepare('PRAGMA integrity_check').all();
  if(integrity.length!==1||integrity[0].integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)fail('backup_database_integrity');
}
/** Every check a stored database passes: content, model inputs, snapshots and SQLite's own. */
export function healthy(db:DatabaseSync) {
  validateContent(db);validateModelInputs(db);validateReviewSnapshots(db);validateUnitArchives(db);intact(db);
}
function readOnly(path:string) {return new DatabaseSync(path,{readOnly:true});}
/** An archived record row's logical data, from the archive's own texts. */
const archivedData=(texts:Map<string,string>,r:Cell[])=>resolveWith(a=>texts.get(a)??fail('backup_content'),{data:r[6],refs:r[7]});
function pageCopies(tables:Tables,texts:Map<string,string>) {
  return tables.records.filter(r=>r[1]==='page'&&r[5]==='active').map(r=>{
    const p=archivedData(texts,r) as Page;
    return {id:p.id,memoir:p.memoir,revision:p.revision,markdown:renderPage(p)};
  });
}
/** Every text matches its address, and every address a row holds is present. */
function archiveTexts(tables:Tables) {
  const texts=new Map<string,string>();
  for(const [hash,text] of tables.content as string[][]){if(addressOf(text)!==hash||texts.has(hash))fail('backup_content');texts.set(hash,text);}
  for(const table of ['records','events','receipts'] as const){
    const names=columns[table] as readonly string[];
    for(const r of tables[table])for(const a of rowAddresses(Object.fromEntries(names.map((n,i)=>[n,r[i]]))))if(!texts.has(a))fail('backup_content');
  }
  return texts;
}
/** A validated archive's records by id, with their logical data. */
export function archivedRecords(packet:Packet) {
  const texts=new Map((packet.archive.tables.content as string[][]).map(([hash,text])=>[hash,text]));
  const rows=new Map(packet.archive.tables.records.map(r=>[r[0] as string,r]));
  return (id:string)=>{const r=rows.get(id);return r?{kind:String(r[1]),memoir:String(r[2]),data:archivedData(texts,r)}:undefined;};
}
function syncDirectory(path:string) {const fd=openSync(dirname(resolve(path)),'r');try{fsyncSync(fd);}finally{closeSync(fd);} }
function publishNew(staged:string,target:string) {
  // Linking is atomic and refuses an existing target, including a symlink.
  linkSync(staged,target);syncDirectory(target);unlinkSync(staged);
}
function freshDatabase(path:string) {
  for(const suffix of ['','-wal','-shm','-journal']) {
    try {lstatSync(path+suffix);}catch(error) {if((error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
    fail('restore_target_exists');
  }
}
function parseBackup(path:string):Packet {
  let packet:Packet;
  try {packet=JSON.parse(readFileSync(path,'utf8'));}catch{fail('backup_invalid_json');}
  const a=packet?.archive;
  if(!a||a.format!==format||a.boundary!=='private-entire-instance')fail('backup_format');
  if(packet.checksum!==digest(JSON.stringify(a)))fail('backup_checksum');
  if(a.schema!==currentSchema())fail('backup_schema');
  if(typeof a.created!=='string'||!Number.isFinite(Date.parse(a.created)))fail('backup_metadata');
  if(!a.tables||Object.keys(a.tables).sort().join()!==Object.keys(columns).sort().join())fail('backup_tables');
  for(const [name,fields] of Object.entries(columns)) {
    const rows=a.tables[name as Table];if(!Array.isArray(rows))fail('backup_rows');
    for(const r of rows) {
      if(!Array.isArray(r)||r.length!==fields.length)fail('backup_rows');
      for(let i=0;i<fields.length;i++)if(!validCell(fields[i],r[i]))fail('backup_cell');
    }
  }
  for(const [table,fields] of [['records',['data']],['events',['data']],['receipts',['input','output']]] as const) {
    for(const r of a.tables[table])for(const field of fields) {
      try{JSON.parse(r[(columns[table] as readonly string[]).indexOf(field)] as string);}catch{fail('backup_record_json');}
    }
  }
  const config=new Map(a.tables.config.map(r=>[r[0],r[1]]));
  if(config.get('schema')!==schemaVersion)fail('backup_schema');
  if(JSON.stringify(a.pages)!==JSON.stringify(pageCopies(a.tables,archiveTexts(a.tables))))fail('backup_page_copies');
  return packet;
}
function summary(packet:Packet) {
  const a=packet.archive;
  return archiveSummary(a,packet.checksum,Object.fromEntries(Object.entries(a.tables).map(([k,v])=>[k,v.length])),a.pages.length);
}
function archiveSummary(a:Pick<Archive,'format'|'boundary'|'created'>,checksum:string,counts:Record<string,number>,pages:number) {
  return {format:a.format,boundary:a.boundary,checksum,created:a.created,
    counts,pages,validation:'container',
    includes:['all memoirs including private manager memory','held drafts and complete retained work','Memoir authentication and session records'],
    excludes:['provider credentials and connection configuration outside SQLite','outside files and binaries','running processes and unrecorded provider effects']};
}
/** Private full durable snapshot. The caller supplies its read snapshot or
 * write reservation; this never migrates. */
export function instanceSnapshot(db:DatabaseSync) {
  const storageSchema=schema(db);
  if(storageSchema!==currentSchema())fail('backup_schema');
  const tables={} as Tables;
  for(const [name,fields] of Object.entries(columns))tables[name as Table]=[...rows(db,name as Table)].map(r=>fields.map(c=>r[c] as Cell));
  return {schema:storageSchema,tables};
}
/** Consistent read-only export. Retains one row or readable page at a time. */
export function backupInstance(database:string, destination:string) {
  const db=readOnly(database),staged=`${destination}.${id('partial')}`;
  let fd:number|undefined;
  try {
    db.exec('BEGIN');
    const storageSchema=schema(db);if(storageSchema!==currentSchema())fail('backup_schema');
    healthy(db);fd=openSync(staged,'wx',0o600);
    // Reserve fixed-width checksum bytes, filled before fsync/publication.
    writeFileSync(fd,'{"checksum":"'+'0'.repeat(64)+'","archive":');
    const hash=createHash('sha256');let pending='';
    const flush=()=>{if(pending){writeFileSync(fd!,pending);pending='';}};
    const add=(text:string)=>{hash.update(text);if(pending.length+text.length>65536)flush();
      if(text.length>65536)writeFileSync(fd!,text);else pending+=text;};
    const metadata={format,boundary:'private-entire-instance',created:new Date().toISOString()} as const;
    add('{"format":'+JSON.stringify(metadata.format)+',"boundary":'+JSON.stringify(metadata.boundary)+',"schema":'+JSON.stringify(storageSchema)+',"created":'+JSON.stringify(metadata.created)+',"tables":{');
    const counts:Record<string,number>={};let first=true;
    for(const name of Object.keys(columns) as Table[]) {
      if(!first)add(',');first=false;add(JSON.stringify(name)+':[');let rowFirst=true,count=0;
      for(const row of rows(db,name)) {
        if(!rowFirst)add(',');rowFirst=false;add(JSON.stringify(columns[name].map(field=>row[field])));count++;
      }
      add(']');counts[name]=count;
    }
    add('},"pages":[');let pageFirst=true,pages=0;
    for(const row of db.prepare("SELECT data,refs FROM records WHERE kind='page' AND state='active' ORDER BY rowid").iterate()) {
      const p=resolveJson(db,row) as Page;if(!pageFirst)add(',');pageFirst=false;
      add(JSON.stringify({id:p.id,memoir:p.memoir,revision:p.revision,markdown:renderPage(p)}));pages++;
    }
    add(']}');flush();writeFileSync(fd,'}\n');const checksum=hash.digest('hex');
    // Finish all 64 ASCII bytes even if a positional write is partial.
    const bytes=Buffer.from(checksum);let written=0;
    while(written<bytes.length)written+=writeSync(fd,bytes,written,bytes.length-written,13+written);
    fsyncSync(fd);closeSync(fd);fd=undefined;
    db.exec('COMMIT');publishNew(staged,destination);
    return archiveSummary(metadata,checksum,counts,pages);
  } finally {if(fd!==undefined)closeSync(fd);db.close();}
}
/** Validate without a database or whole archive. Field offsets preserve
 * JSON.parse's last-key-wins/property ordering; only per-page digests accumulate. */
export function inspectInstanceBackup(path:string) {
  const reader=new BackupJSON(path),hash=createHash('sha256'),format_=format;
  const index=()=>{
    const fields:Record<string,ReturnType<BackupJSON['position']>>=Object.create(null);
    reader.object(key=>{fields[key]=reader.position();reader.skip();},false);return fields;
  };
  const put=(value:unknown)=>hash.update(JSON.stringify(value));
  try {
    const packet=index();reader.end();if(!Object.hasOwn(packet,'archive'))fail('backup_format');
    reader.seek(packet.archive);const archive=index();
    const at=(field:string)=>{if(!Object.hasOwn(archive,field))fail('backup_format');reader.seek(archive[field]);return reader.value();};
    const format=at('format'),boundary=at('boundary');
    if(format!==format_||boundary!=='private-entire-instance')fail('backup_format');
    const counts:Record<string,number>={},actualPages:string[]=[];
    // Current pages in archive order, and the texts they need, kept until content arrives.
    const pageRows:Cell[][]=[],needed=new Map<string,string|undefined>(),addressed=new Set<string>(),present=new Set<string>();
    const config=new Map<string,string>();let storageSchema:unknown,created:unknown;
    hash.update('{');let first=true;
    for(const field of Object.keys(archive)) {
      if(!first)hash.update(',');first=false;put(field);hash.update(':');reader.seek(archive[field]);
      if(field==='tables') {
        const tables=index();if(Object.keys(tables).sort().join()!==Object.keys(columns).sort().join())fail('backup_tables');
        hash.update('{');let tableFirst=true;
        for(const table of Object.keys(tables)) {
          if(!tableFirst)hash.update(',');tableFirst=false;put(table);hash.update(':[');reader.seek(tables[table]);
          const name=table as Table,fields=columns[name];let rowFirst=true,count=0;
          reader.array(()=>{
            const row=reader.value();if(!rowFirst)hash.update(',');rowFirst=false;put(row);count++;
            if(!Array.isArray(row)||row.length!==fields.length)fail('backup_rows');
            for(let i=0;i<fields.length;i++) {
              if(!validCell(fields[i],row[i]))fail('backup_cell');
              if((name==='records'||name==='events')&&fields[i]==='data'||name==='receipts'&&['input','output'].includes(fields[i])) {
                try{JSON.parse(row[i]);}catch{fail('backup_record_json');}
              }
            }
            if(name==='config'&&row[0]==='schema')config.set(row[0],row[1]);
            if(name==='records'||name==='events'||name==='receipts'){
              const r=Object.fromEntries(fields.map((n,i)=>[n,row[i]]));
              const addresses=rowAddresses(r);for(const a of addresses)addressed.add(a);
              if(name==='records'&&row[1]==='page'&&row[5]==='active'){pageRows.push(row);for(const a of addresses)needed.set(a,undefined);}
            }
            if(name==='content'){
              if(addressOf(row[1])!==row[0]||present.has(row[0]))fail('backup_content');
              present.add(row[0]);if(needed.has(row[0]))needed.set(row[0],row[1]);
            }
          });counts[table]=count;hash.update(']');
        }
        hash.update('}');
      }else if(field==='pages') {
        hash.update('[');let pageFirst=true;
        reader.array(()=>{const page=reader.value();if(!pageFirst)hash.update(',');pageFirst=false;put(page);actualPages.push(digest(JSON.stringify(page)));});
        hash.update(']');
      }else {
        const value=reader.value();put(value);
        if(field==='schema')storageSchema=value;if(field==='created')created=value;
      }
    }
    hash.update('}');
    let checksum:unknown;if(Object.hasOwn(packet,'checksum')){reader.seek(packet.checksum);checksum=reader.value();}
    if(checksum!==hash.digest('hex'))fail('backup_checksum');
    if(storageSchema!==currentSchema()||config.get('schema')!==schemaVersion)fail('backup_schema');
    if(typeof created!=='string'||!Number.isFinite(Date.parse(created)))fail('backup_metadata');
    if(!Object.hasOwn(archive,'tables'))fail('backup_tables');
    for(const a of addressed)if(!present.has(a))fail('backup_content');
    const expectedPages=pageRows.map(r=>{const p=resolveWith(a=>needed.get(a)!,{data:r[6],refs:r[7]}) as Page;
      return digest(JSON.stringify({id:p.id,memoir:p.memoir,revision:p.revision,markdown:renderPage(p)}));});
    if(!Object.hasOwn(archive,'pages')||expectedPages.length!==actualPages.length||expectedPages.some((page,i)=>page!==actualPages[i]))fail('backup_page_copies');
    return archiveSummary({format,boundary,created},checksum as string,counts,actualPages.length);
  } finally {reader.close();}
}
/** Check a SQLite backup copy, such as a routine-update backup restored to a
 * scratch path: current storage schema, integrity, foreign keys, content and
 * model inputs. A version 2 copy, the backup of the update that converts it,
 * is checked against version 2's schema, integrity and foreign keys. Reports
 * row counts only, never content. Opens it read-only. */
export function checkDatabase(path:string) {
  if(!existsSync(path))fail('backup_missing');
  const db=readOnly(path);
  try {
    db.exec('BEGIN');
    // The update that converts version 2 backs it up first: that copy is the rollback (content-migration.ts).
    const version2=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='config'").get()&&db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value==='2';
    if(version2){if(schema(db)!==version2SchemaDigest(schema))fail('backup_schema');intact(db);}
    else{
      if(schema(db)!==currentSchema())fail('backup_schema');
      if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('backup_schema');
      healthy(db);
    }
    const counts=Object.fromEntries(Object.keys(columns).filter(name=>!version2||version2TableNames.includes(name))
      .map(name=>[name,Number(db.prepare(`SELECT count(*) AS n FROM ${name}`).get()!.n)]));
    const pages=Number(db.prepare("SELECT count(*) AS n FROM records WHERE kind='page' AND state='active'").get()!.n);
    db.exec('COMMIT');
    return {database:path,validation:'database',schema:version2?'version 2, which this release converts':'current',integrity:'ok',foreignKeys:'ok',counts,pages};
  } finally {db.close();}
}
/** Private packaging reuse: validate once, then bind outside local metadata to
 * this archive's committed snapshot rather than to a later live database. */
export function validatedInstanceBackup(path:string) {return parseBackup(path);}
/** Restore creates a new database, held against Engine opening until host review. */
export function restoreInstance(archivePath:string,destination:string) {
  const packet=parseBackup(archivePath);freshDatabase(destination);
  const staged=`${destination}.${id('partial')}`;
  closeSync(openSync(staged,'wx',0o600));
  const s=new Store(staged);
  try {
    s.transaction(()=>{
      for(const name of ['history_order','records','events','receipts','credits','config','sqlite_sequence','content'])s.db.exec(`DELETE FROM ${name}`);
      for(const [name,fields] of Object.entries(columns)) {
        if(name==='content'){for(const [hash,text] of packet.archive.tables.content as string[][])if(storeText(s.db,text)!==hash)fail('backup_content');continue;}
        const put=s.db.prepare(`INSERT INTO ${name}(${fields.join(',')}) VALUES(${fields.map(()=>'?').join(',')})`);
        // Inserting history rows updates sqlite_sequence; restore its exact value last.
        if(name==='sqlite_sequence')s.db.exec('DELETE FROM sqlite_sequence');
        for(const r of packet.archive.tables[name as Table])put.run(...r);
      }
      healthy(s.db);
      const prior=s.db.prepare("SELECT value FROM config WHERE key='restore-hold'").get();
      if(prior)s.db.prepare('INSERT INTO config VALUES(?,?)').run(`restore-prior-hold:${id('restore')}`,prior.value!);
      s.db.prepare("INSERT OR REPLACE INTO config VALUES('restore-hold',?)").run(JSON.stringify({checksum:packet.checksum,restored:new Date().toISOString()}));
    });
    s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {s.close();}
  freshDatabase(destination);
  const fd=openSync(staged,'r');try{fsyncSync(fd);}finally{closeSync(fd);}
  publishNew(staged,destination);
  return {...summary(packet),database:destination,state:'held_for_host_review',validation:'restored-database'};
}
/** Host attestation, not proof of distributed fencing or permission to replay uncertain work. */
export function authorizeRestoredInstance(database:string,checksum:string,confirmation:{sourceStopped:boolean;recoveryReviewed:boolean}) {
  if(confirmation.sourceStopped!==true||confirmation.recoveryReviewed!==true)fail('restore_confirmation');
  // A misspelled path must not create a database as a side effect of activation.
  const existing=readOnly(database);existing.close();
  const db=new DatabaseSync(database);
  try {
    db.exec('BEGIN IMMEDIATE');
    const hold=db.prepare("SELECT value FROM config WHERE key='restore-hold'").get();
    if(!hold||JSON.parse(hold.value as string).checksum!==checksum)fail('restore_receipt');
    healthy(db);
    const restoreAuthorization=`restore-authorization:${id('restore')}`;
    // Database-only restore intentionally omits these exact active contexts.
    // The authorization is not a blanket allowance for later missing files.
    const expectedLoss=db.prepare(`SELECT r.id AS run,r.parent AS task,json_extract(r.data,'$.session') AS session
      FROM records r JOIN records t ON t.id=r.parent AND t.kind='task'
      WHERE r.kind='runner' AND r.state IN ('running','paused','waiting_revision')
      AND t.state NOT IN ('finished','failed','stopped') AND json_extract(r.data,'$.durable') IS NOT NULL
      AND json_extract(t.data,'$.activeSession')=json_extract(r.data,'$.session')`).all();
    db.prepare('INSERT INTO config VALUES(?,?)').run(restoreAuthorization,JSON.stringify({...JSON.parse(hold.value as string),at:new Date().toISOString(),...confirmation,expectedLoss}));
    for(const loss of expectedLoss)db.prepare('INSERT OR REPLACE INTO config VALUES(?,?)').run(`restore-durable-loss:${loss.run}`,JSON.stringify({...loss,restoreAuthorization}));
    // A pending row in this old snapshot may have been created remotely after
    // capture. Preserve confirmed receipts/oversize blocks; no absence proof.
    markRestoredFeedbackUncertain(db);
    db.exec("DELETE FROM config WHERE key='restore-hold'; COMMIT");
  } finally {db.close();}
  return {database,state:'authorized',checksum,workersStarted:false};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [command,first,second,...flags]=process.argv.slice(2);
  try {
    let result;
    if(command==='export'&&first&&second&&!flags.length)result=backupInstance(first,second);
    else if(command==='inspect'&&first&&!second)result=inspectInstanceBackup(first);
    else if(command==='check'&&first&&!second)result=checkDatabase(first);
    else if(command==='restore'&&first&&second&&!flags.length)result=restoreInstance(first,second);
    else if(command==='activate'&&first&&second&&flags.length===2&&flags.includes('--source-stopped')&&flags.includes('--recovery-reviewed'))result=authorizeRestoredInstance(first,second,{sourceStopped:true,recoveryReviewed:true});
    else fail('backup_usage','node src/backup.ts export DB JSON | inspect JSON | check DB | restore JSON NEW_DB | activate DB CHECKSUM --source-stopped --recovery-reviewed');
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
  } catch(error) {process.stderr.write((error instanceof Error?error.message:String(error))+'\n');process.exitCode=1;}
}
