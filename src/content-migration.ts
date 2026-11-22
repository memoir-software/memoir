/** Converts a storage version 2 database to version 3 (the content store,
 * content.ts), inside the routine update after its backup (local-update.ts).
 * It writes a new file with this release's schema, reading the old one in a
 * transaction that is never committed, and replaces the old file only once
 * every row is copied, proven to resolve to its original text byte for byte,
 * and the caller's checks pass on the result. A failure leaves the old file
 * untouched. The new file holds each long text once and needs no VACUUM.
 * Model-input nodes keep their message as a JSON value instead of a JSON
 * string (model-input.ts), so its long strings share content with the events
 * that carried the same text; their addresses stay the same. */
import {DatabaseSync} from 'node:sqlite';
import {closeSync,fsyncSync,linkSync,openSync,renameSync,rmSync,statSync,statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import {fail,Store} from './store.ts';
import {healthy} from './backup.ts';
import {version2TableNames} from './storage-version-2.ts';
import {encodeJson,refsCell,resolveJson} from './content.ts';
import {storedNode,logicalNode} from './model-input.ts';
import {migrateReportNames} from './report-names.ts';
import {migratePageNames} from './page-names.ts';
import {migrateWritingGuidance} from './auxiliary-memories.ts';

const batch=2000;
/** Once-per-database conversions that version 2 ran when a database was
 * opened. They read version 2 rows, so any still pending runs first. */
function pendingVersion2(db:DatabaseSync) {
  const has=(key:string)=>!!db.prepare('SELECT 1 FROM config WHERE key=?').get(key);
  if(has('read-decay-v1')){db.prepare("DELETE FROM records WHERE kind='page-read-decay'").run();db.prepare("DELETE FROM config WHERE key='read-decay-v1'").run();}
  if(!has('report-names')){migrateReportNames(db);db.prepare("INSERT INTO config VALUES('report-names','1')").run();}
  if(!has('page-names'))db.prepare("INSERT INTO config VALUES('page-names',?)").run(JSON.stringify({at:new Date().toISOString(),memoirs:migratePageNames(db)}));
  if(!has('writing-guidance'))db.prepare("INSERT INTO config VALUES('writing-guidance',?)").run(JSON.stringify({at:new Date().toISOString(),founded:migrateWritingGuidance(db)}));
}
const mismatch=(where:string):never=>fail('storage_migration',`Converted ${where} does not reproduce its original text; nothing was changed.`);
/** Every table, with the columns copied as they are; content columns are converted. */
const tables=[
  ['config',['key','value'],[]],['history_order',['seq','revision','memoir','page','reason'],[]],
  ['credits',['session','page','revision','delivered'],[]],
  ['records',['id','kind','memoir','actor','parent','state'],['data']],
  ['events',['seq','memoir','actor','audience','subject','type','at'],['data']],
  ['receipts',['actor','key'],['input','output']],
] as const;
/** Disk the conversion needs beside the database: the new file is smaller
 * than the old one, which stays until the swap. */
const spare=64<<20;
/** Version 2 at `path` to 3. `check` runs on the converted database, after
 * the same checks as a backup's (backup.ts healthy), before it replaces the
 * old one; a refusal there leaves the old one in place. With `keep`, the old
 * file stays under that name, for the caller to remove once it no longer needs
 * it or to put back (restoreVersion2). Returns counts, sizes and times only. */
export function convertToContentStore(path:string,options:{check?:(db:DatabaseSync)=>void;keep?:string}={}) {
  const started=performance.now(),next=`${path}.content-store`;
  const stats={rows:0,converted:0,texts:0,textBytes:0,beforeBytes:0,afterBytes:0,fileBytesBefore:statSync(path).size,fileBytes:0,ms:0};
  const disk=statfsSync(dirname(path)),free=disk.bavail*disk.bsize,mb=(n:number)=>Math.ceil(n/1e6);
  if(free<stats.fileBytesBefore+spare)fail('storage_disk',`Converting needs about ${mb(stats.fileBytesBefore+spare)} MB free beside the database; ${mb(free)} MB are free. Nothing was changed.`);
  {const db=new DatabaseSync(path,{readOnly:true});
    try{if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!=='2')fail('storage_change','This conversion reads storage version 2.');}finally{db.close();}}
  for(const suffix of ['','-wal','-shm','-journal'])rmSync(next+suffix,{force:true});
  const source=new DatabaseSync(path);let target:DatabaseSync|undefined;
  try{
    // Exclusive through the swap: a write another connection made after it
    // would reach only the old file.
    source.exec('PRAGMA busy_timeout=0; PRAGMA locking_mode=EXCLUSIVE');
    try{source.exec('BEGIN EXCLUSIVE');}
    catch{fail('storage_busy','Another process has the database open. Stop the reader, the processor and any other process using it; nothing was changed.');}
    if(source.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!=='2')fail('storage_change','This conversion reads storage version 2.');
    const names=source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name<>'sqlite_sequence' ORDER BY name").all().map(r=>String(r.name));
    if(names.join()!==version2TableNames.filter(n=>n!=='sqlite_sequence').join())fail('storage_change',`This conversion reads version 2's tables only; the database has ${names.join(', ')}. Nothing was changed.`);
    // Never committed: pending version 2 conversions are seen only by this copy.
    pendingVersion2(source);
    // Owner-only, as every instance file (local-admin.ts).
    closeSync(openSync(next,'wx',0o600));new Store(next).close();
    target=new DatabaseSync(next);
    // One fresh file written once: a rollback journal, synced at the commit.
    target.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=OFF; BEGIN; DELETE FROM config;");
    for(const [table,plain,content] of tables){
      const columns=[...plain,...content],node=table==='records';
      // Row order is kept: readers order by rowid. `seq` is the rowid where present.
      const keyed=!(plain as readonly string[]).includes('seq'),names=[...(keyed?['rowid']:[]),...columns,...(content.length?['refs']:[])];
      const read=source.prepare(`SELECT rowid AS k,${columns.join(',')} FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT ${batch}`);
      const write=target.prepare(`INSERT INTO ${table}(${names.join(',')}) VALUES(${names.map(()=>'?').join(',')})`);
      for(let last=0;;){
        const rows=read.all(last) as any[];if(!rows.length)break;
        for(const r of rows){
          last=r.k;stats.rows++;
          const cells:string[]=[],refs:string[]=[],model=node&&r.kind==='model-input';
          for(const c of content){
            const original=String(r[c]);stats.beforeBytes+=Buffer.byteLength(original);
            const encoded=encodeJson(target,model?storedNode(JSON.parse(original)):JSON.parse(original),c);
            cells.push(encoded.json);refs.push(...encoded.refs);stats.afterBytes+=Buffer.byteLength(encoded.json);
          }
          const stored={...Object.fromEntries(content.map((c,i)=>[c,cells[i]])),refs:refsCell(refs)};
          for(const c of content){
            const logical=resolveJson(target,stored,c);
            if(JSON.stringify(model?logicalNode(logical):logical)!==String(r[c]))mismatch(`${table} row ${r.k}`);
          }
          if(refs.length||model)stats.converted++;
          write.run(...(keyed?[r.k]:[]),...plain.map(c=>r[c]),...cells,...(content.length?[stored.refs]:[]));
        }
      }
      const counts=[source,target].map(db=>Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n));
      if(counts[0]!==counts[1])mismatch(`${table} (row count)`);
    }
    target.exec('DELETE FROM sqlite_sequence');
    const sequence=target.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)');
    for(const r of source.prepare('SELECT name,seq FROM sqlite_sequence').all())sequence.run(r.name,r.seq);
    target.prepare("UPDATE config SET value='3' WHERE key='schema'").run();
    const content=target.prepare('SELECT count(*) AS n,coalesce(sum(size),0) AS bytes FROM content').get()!;
    stats.texts=Number(content.n);stats.textBytes=Number(content.bytes);
    if(target.prepare('PRAGMA foreign_key_check').all().length)mismatch('history (foreign keys)');
    healthy(target);
    options.check?.(target);
    target.exec('COMMIT; PRAGMA journal_mode=WAL');target.close();target=undefined;
    source.exec('ROLLBACK');
    const fd=openSync(next,'r');try{fsyncSync(fd);}finally{closeSync(fd);}
    // The old file stays whole under `keep` (a second name for it); the new one replaces its name.
    if(options.keep){rmSync(options.keep,{force:true});linkSync(path,options.keep);}
    renameSync(next,path);syncDirectory(path);
    // Only now may another connection open the path, which is the new file.
    // The old file's write-ahead log was folded in by the update's backup.
    source.close();
    for(const suffix of ['-wal','-shm'])rmSync(path+suffix,{force:true});
  }catch(error){
    if(target?.isTransaction)target.exec('ROLLBACK');target?.close();
    if(source.isOpen){if(source.isTransaction)source.exec('ROLLBACK');source.close();}
    for(const suffix of ['','-wal','-shm','-journal'])rmSync(next+suffix,{force:true});
    throw error;
  }
  stats.fileBytes=statSync(path).size;stats.ms=Math.round(performance.now()-started);
  return stats;
}
const syncDirectory=(path:string)=>{const fd=openSync(dirname(path),'r');try{fsyncSync(fd);}finally{closeSync(fd);}};
/** Puts the version 2 file kept by a conversion back under `path`, replacing
 * the converted one; every connection to it must be closed. */
export function restoreVersion2(path:string,keep:string) {
  renameSync(keep,path);
  for(const suffix of ['-wal','-shm'])rmSync(path+suffix,{force:true});
  syncDirectory(path);
}
/** The inverse, inside the caller's transaction: every row back to its logical
 * text and the version 2 layout. Only for producing version 2 input:
 * tools/migrate-0.2.ts, whose output is 0.2 storage, and tests. */
export function toVersion2(db:DatabaseSync) {
  for(const [table,key,columns] of [['records','rowid',['data']],['events','seq',['data']],['receipts','rowid',['input','output']]] as const){
    const write=db.prepare(`UPDATE ${table} SET ${columns.map(c=>`${c}=?`).join(',')} WHERE ${key}=?`);
    const kind=table==='records'?'kind':`'' AS kind`;
    for(const r of db.prepare(`SELECT ${key} AS k,${kind},${columns.join(',')},refs FROM ${table} WHERE refs IS NOT NULL OR ${table==='records'?"kind='model-input'":'0'}`).all() as any[])
      write.run(...columns.map(c=>{const v=resolveJson(db,r,c);return JSON.stringify(r.kind==='model-input'?logicalNode(v):v);}),r.k);
    db.exec(`ALTER TABLE ${table} DROP COLUMN refs`);
  }
  db.exec("DROP TABLE content; DROP TABLE content_pack; UPDATE config SET value='2' WHERE key='schema'");
}
