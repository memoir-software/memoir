/** Compresses rarely read history in the content store (content.ts): text
 * held only by the records of tasks that ended more than `days` ago (about 14,
 * decided 2026-10-24) moves from raw (codec 0) into zstd packs of about 1 MB
 * (codec 2), or into its own zstd frame (codec 1) when it is large. Addresses
 * never change; a read decompresses its pack and checks the text against its
 * address. Text any other record holds, such as current pages, sources and
 * teaching, stays raw.
 *
 * It runs after the daily scheduled backup, never on a timer of its own: one
 * pass removes text no row holds any longer (an overwritten draft's, say),
 * compresses what became cold since the last pass, and returns the freed pages
 * to the file system (incremental vacuum). Each pack commits in its own short
 * write transaction, so the services, which keep running, wait milliseconds at
 * most (#809). Node's zstd runs on one thread (no ZSTD_c_nbWorkers, see
 * compressOlderBackups in local-update.ts). */
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {constants as zlib,zstdCompressSync,zstdDecompressSync} from 'node:zlib';
import {forgetPacks,removeUnmarked,rowAddresses,contentRelations} from './content.ts';
import {fail} from './store.ts';

export const packDefaults={days:14,packBytes:1<<20,frameBytes:512<<10,level:12,
  /** Waits before each further try when the services write meanwhile: about half a minute in all. */
  retryWaitsMs:[1000,2000,4000,8000,15000]};
const busy=(error:unknown)=>[5,6].includes(((error as {errcode?:number}).errcode??0)&0xff);
const pause=(ms:number)=>{if(ms>0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);};
const terminal="('finished','failed','stopped')";
/** Ids of tasks that ended before the cutoff, with their sessions and runs. */
function endedWork(db:DatabaseSync,cutoff:string) {
  const tasks=new Set<string>();
  // A task's last event is when it ended; the subject index finds it directly.
  for(const r of db.prepare(`SELECT id FROM records t WHERE kind='task' AND state IN ${terminal}
    AND coalesce((SELECT at FROM events WHERE subject=t.id ORDER BY seq DESC LIMIT 1),'')<?`).iterate(cutoff))tasks.add(String(r.id));
  const parts=new Set<string>(),deliveries=new Set<string>();
  for(const r of db.prepare("SELECT id,parent,kind,json_extract(data,'$.tokenHash') AS token FROM records WHERE kind IN ('session','runner')").iterate())
    if(tasks.has(String(r.parent))){parts.add(String(r.id));if(r.token)deliveries.add(`instruction-delivery:${r.token}`);}
  return {tasks,parts,deliveries};
}
/** One consistent read of every address rows hold (`all`) and of those held
 * by rows other than the records of tasks ended before the cutoff (`hot`),
 * with the connection's data version at that read. */
function scan(db:DatabaseSync,cutoff:string) {
  db.exec('BEGIN');
  try{
    const version=Number(db.prepare('PRAGMA data_version').get()!.data_version);
    const {tasks,parts,deliveries}=endedWork(db,cutoff),hot=new Set<string>(),all=new Set<string>();
    const work=(id:unknown)=>tasks.has(String(id))||parts.has(String(id));
    const add=(row:any,cold:boolean)=>{for(const a of rowAddresses(row)){all.add(a);if(!cold)hot.add(a);}};
    for(const r of db.prepare('SELECT id,parent,actor,data,refs FROM records WHERE refs IS NOT NULL').iterate())add(r,work(r.id)||work(r.parent)||parts.has(String(r.actor)));
    for(const r of db.prepare('SELECT subject,data,refs FROM events WHERE refs IS NOT NULL').iterate())add(r,work(r.subject));
    for(const r of db.prepare('SELECT actor,input,output,refs FROM receipts WHERE refs IS NOT NULL').iterate())add(r,work(r.actor)||deliveries.has(String(r.actor)));
    for(const [table,columns] of contentRelations(db).filter(([table])=>table.startsWith('archive_')))for(const r of db.prepare(`SELECT ${columns},refs FROM ${table} WHERE refs IS NOT NULL`).iterate())add(r,false);
    return {hot,all,endedTasks:tasks.size,version};
  }finally{db.exec('COMMIT');}
}
/** Removes text no row holds any longer: a draft, scratchpad or other record
 * rewritten leaves its earlier long strings behind. Without holding the write
 * lock through the scan, the removal commits only if no other connection
 * committed since that scan. A row and the texts it holds are written in one
 * transaction (Store.put, content.ts storeText), so a row about to hold an
 * orphaned text either commits first, which the check sees, or waits for the
 * removal and stores the text again. Otherwise it waits and scans again, then
 * leaves the rest to the next pass. */
function sweep(db:DatabaseSync,cutoff:string,waits:readonly number[]) {
  for(let attempt=0;;attempt++){
    const scanned=scan(db,cutoff);
    let began=false;
    try{db.exec('BEGIN IMMEDIATE');began=true;}catch(error){if(!busy(error))throw error;}
    if(began)try{
      if(Number(db.prepare('PRAGMA data_version').get()!.data_version)===scanned.version){
        const removed=removeUnmarked(db,scanned.all);db.exec('COMMIT');return {scanned,removed,attempts:attempt+1};
      }
      db.exec('ROLLBACK');
    }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}
    if(attempt>=waits.length)return {scanned,removed:null,attempts:attempt+1};
    pause(waits[attempt]);
  }
}
/** The last pass, as the owner monitor shows it: when it ran, its cutoff and
 * whether its sweep was deferred, and since when. */
export function contentMaintenance(db:DatabaseSync) {
  const r=db.prepare("SELECT value FROM config WHERE key='content-packs'").get();
  return r?JSON.parse(String(r.value)) as {cutoff:string|null;at:string;days:number;sweep:'done'|'deferred';deferredSince?:string}:null;
}
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function compress(bytes:Buffer,level:number) {
  const body=zstdCompressSync(bytes,{params:{[zlib.ZSTD_c_compressionLevel]:level}});
  if(!zstdDecompressSync(body).equals(bytes))fail('content_integrity','A compressed text did not decompress to itself; nothing was changed.');
  return body;
}
/** Short write transactions beside the running services, waiting for them
 * when they hold the write lock past the busy timeout. */
function write<T>(db:DatabaseSync,fn:()=>T,waits:readonly number[]=packDefaults.retryWaitsMs):T {
  for(let attempt=0;;attempt++){
    try{db.exec('BEGIN IMMEDIATE');}
    catch(error){if(!busy(error)||attempt>=waits.length)throw error;pause(waits[attempt]);continue;}
    try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}
  }
}
/** One pass: removes text no row holds, when the database changed since the
 * last pass, then packs text that became rarely read. Returns counts, sizes
 * and times only. With neither to do it costs one indexed query. */
export function packColdContent(db:DatabaseSync,options:Partial<typeof packDefaults>&{now?:Date;changed?:boolean}={}) {
  const o={...packDefaults,...options},started=performance.now();
  const cutoff=new Date((options.now??new Date()).getTime()-o.days*86400000).toISOString();
  const previous=contentMaintenance(db),since=previous?.cutoff??null;
  const crossed=since===null||since<cutoff&&!!db.prepare(`SELECT 1 FROM records t INDEXED BY records_kind WHERE kind='task' AND state IN ${terminal}
    AND coalesce((SELECT at FROM events WHERE subject=t.id ORDER BY seq DESC LIMIT 1),'') BETWEEN ? AND ? LIMIT 1`).get(since,cutoff);
  // A deferred sweep is due again even when nothing changed since.
  if(!crossed&&options.changed===false&&previous?.sweep!=='deferred')return {state:'unchanged' as const,cutoff,since,ms:Math.round(performance.now()-started)};
  // Raw bodies replaced or removed are overwritten, so no copy lingers in the file.
  const secure=db.prepare('PRAGMA secure_delete').get()!.secure_delete;db.exec('PRAGMA secure_delete=ON');
  try{
    const {scanned,removed,attempts}=sweep(db,cutoff,o.retryWaitsMs);
    const stats=crossed?packTexts(db,o,scanned.hot,scanned.all):null;
    // The pass's cutoff, its time, against which the next pass judges what
    // changed, and a deferred sweep, which the monitor shows until one runs.
    const at=new Date().toISOString(),deferredSince=removed?undefined:previous?.deferredSince??at;
    write(db,()=>db.prepare("INSERT OR REPLACE INTO config VALUES('content-packs',?)").run(JSON.stringify({cutoff:crossed?cutoff:since,at,days:o.days,
      sweep:removed?'done':'deferred',...(deferredSince?{deferredSince}:{})})),o.retryWaitsMs);
    return {state:'maintained' as const,cutoff,endedTasks:scanned.endedTasks,hotTexts:scanned.hot.size,
      swept:removed?{texts:removed.texts,bytes:removed.bytes,packsRewritten:removed.packs.rewritten,attempts}:{deferred:'concurrent_writes',attempts,deferredSince},
      packed:stats??'no_task_newly_past_cutoff',freedPages:returnFreePages(db),ms:Math.round(performance.now()-started)};
  }finally{db.exec(`PRAGMA secure_delete=${Number(secure)}`);}
}
/** Every raw text rows hold (`all`) outside `hot`, in storage order: large
 * ones in their own frame, the others into packs of about packBytes, each in
 * one transaction. Text no row holds is left to the next sweep. */
function packTexts(db:DatabaseSync,o:typeof packDefaults,hot:Set<string>,all:Set<string>) {
  const stats={packs:0,framed:0,texts:0,bytes:0,storedBytes:0};
  const select=db.prepare(`SELECT rowid AS k,hash,size,body FROM content WHERE codec=0 AND rowid>? ORDER BY rowid LIMIT 500`);
  // Moved rows are written anew: the raw rows go, and so do the table pages
  // they filled, which an update in place would leave mostly empty.
  const remove=db.prepare('DELETE FROM content WHERE hash=? AND codec=0'),add=db.prepare('INSERT INTO content(hash,size,codec,body,pack,start) VALUES(?,?,?,?,?,?)');
  const toPack=(id:number,start:number,hash:Uint8Array,size:number)=>{if(remove.run(hash).changes)add.run(hash,size,2,null,id,start);};
  const toFrame=(body:Uint8Array,hash:Uint8Array,size:number)=>{if(!remove.run(hash).changes)return false;add.run(hash,size,1,body,null,null);return true;};
  const insertPack=db.prepare('INSERT INTO content_pack(size,body) VALUES(?,?)');
  let entries:{hash:Uint8Array;bytes:Buffer}[]=[],pending=0;
  const present=db.prepare('SELECT 1 FROM content WHERE hash=? AND codec=0');
  const flush=()=>{
    if(!entries.length)return;
    let bytes=Buffer.concat(entries.map(e=>e.bytes)),body=compress(bytes,o.level);
    write(db,()=>{
      // A text erased since it was read (another process's erasure) stays out of the pack.
      const live=entries.filter(e=>present.get(e.hash));
      if(live.length<entries.length){entries=live;bytes=Buffer.concat(live.map(e=>e.bytes));body=compress(bytes,o.level);}
      if(!entries.length)return;
      const id=Number(insertPack.run(bytes.length,body).lastInsertRowid);let start=0;
      for(const e of entries){toPack(id,start,e.hash,e.bytes.length);start+=e.bytes.length;}
      stats.packs++;stats.texts+=entries.length;stats.bytes+=bytes.length;stats.storedBytes+=body.length;
    },o.retryWaitsMs);
    entries=[];pending=0;
  };
  for(let last=0;;){
    const rows=select.all(last) as {k:number;hash:Uint8Array;size:number;body:Uint8Array}[];if(!rows.length)break;
    for(const r of rows){
      last=r.k;const address=Buffer.from(r.hash).toString('hex');
      if(hot.has(address)||!all.has(address))continue;
      const bytes=Buffer.from(r.body);if(sha(bytes)!==address)fail('content_integrity','A stored text does not match its address; nothing more was packed.');
      if(bytes.length>=o.frameBytes){
        const body=compress(bytes,o.level);
        if(write(db,()=>toFrame(body,r.hash,bytes.length),o.retryWaitsMs)){stats.framed++;stats.texts++;stats.bytes+=bytes.length;stats.storedBytes+=body.length;}
        continue;
      }
      entries.push({hash:r.hash,bytes});pending+=bytes.length;if(pending>=o.packBytes)flush();
    }
  }
  flush();
  return stats;
}
/** Returns free pages to the file system in short steps (auto_vacuum=INCREMENTAL,
 * set when the database file was created). Returns the number freed. */
export function returnFreePages(db:DatabaseSync) {
  if(Number(db.prepare('PRAGMA auto_vacuum').get()!.auto_vacuum)!==2)return 0;
  let freed=0;
  for(let free;(free=Number(db.prepare('PRAGMA freelist_count').get()!.freelist_count))>0;){
    write(db,()=>db.prepare('PRAGMA incremental_vacuum(4096)').all());
    freed+=free-Number(db.prepare('PRAGMA freelist_count').get()!.freelist_count);
  }
  return freed;
}
/** Rewrites packs that lost entries (a memoir's erasure), so no erased text
 * stays inside a pack: each keeps only its remaining entries, at new offsets,
 * or goes. In the caller's transaction. */
export function repackPacks(db:DatabaseSync,level=packDefaults.level) {
  const live=db.prepare('SELECT hash,size,start FROM content WHERE pack=? ORDER BY start');
  const move=db.prepare('UPDATE content SET pack=?,start=? WHERE hash=?');
  let rewritten=0,removed=0;
  // Read one original pack at a time; rewriting inserts new IDs. Bound the
  // scan before mutation so neither new packs nor deleted cursor rows interfere.
  const end=Number(db.prepare('SELECT coalesce(max(id),0) AS id FROM content_pack').get()!.id);
  const next=db.prepare(`SELECT id,size,body FROM content_pack p WHERE id>? AND id<=? AND size>(SELECT coalesce(sum(size),0) FROM content WHERE pack=p.id) ORDER BY id LIMIT 1`);
  for(let last=0;;){const p=next.get(last,end);if(!p)break;last=Number(p.id);
    const old=zstdDecompressSync(p.body as Uint8Array),entries=live.all(p.id) as {hash:Uint8Array;size:number;start:number}[];
    if(entries.length){
      const parts=entries.map(e=>old.subarray(e.start,e.start+e.size)),bytes=Buffer.concat(parts);
      for(const [i,e] of entries.entries())if(sha(parts[i])!==Buffer.from(e.hash).toString('hex'))fail('content_integrity','A packed text does not match its address; nothing was erased.');
      const id=Number(db.prepare('INSERT INTO content_pack(size,body) VALUES(?,?)').run(bytes.length,compress(bytes,level)).lastInsertRowid);
      let start=0;for(const e of entries){move.run(id,start,e.hash);start+=e.size;}
      rewritten++;
    }else removed++;
    db.prepare('DELETE FROM content_pack WHERE id=?').run(p.id);
  }
  if(rewritten||removed)forgetPacks(db);
  return {rewritten,removed};
}
