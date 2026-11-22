/** Offline compaction of stage snapshots (#172; docs/snapshot-storage.md).
 * Review and publication rows written before shared snapshot references hold
 * whole inline copies of every authorized page, old and proposed. This
 * converts those rows in place to the references new writes use, keeping each
 * distinct page once. Every converted row must reconstruct byte for byte to
 * its original JSON (same SHA-256) before its batch commits; any mismatch
 * rolls the batch back and stops. Rows already converted are skipped, so an
 * interrupted run resumes by running it again.
 *
 * It takes an exclusive lock on the database first and refuses when another
 * connection, such as the running service, has it open. Run it on a stopped
 * instance or on a copy. --dry-run reports counts and byte totals only, never
 * content, and writes nothing. Freed pages stay in the file until a VACUUM.
 *
 * Usage:
 *   node tools/compact-review-snapshots.ts DATABASE [--dry-run] [--batch N] */
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {digest,fail,schemaVersion} from '../src/store.ts';
import {encodeJson,refsCell,resolveJson} from '../src/content.ts';
import {storeSnapshot,inlineSnapshots} from '../src/review-snapshots.ts';
import type {Page} from '../src/pages.ts';

const versions=['old','proposed'] as const;
const pending="kind IN ('review','publication') AND (json_type(data,'$.snapshots.old')='array' OR json_type(data,'$.snapshots.proposed')='array')";
function open(path:string){
  if(!existsSync(path))fail('compaction_database','No database at that path.');
  const db=new DatabaseSync(path);
  try{
    // A WAL connection holds a shared lock while open; an exclusive one cannot
    // be taken beside it, and once taken it keeps the service out until close.
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA busy_timeout=0;');
    try{db.exec('BEGIN EXCLUSIVE');db.exec('COMMIT');}
    catch{fail('compaction_database_in_use','Another connection has this database open. Stop the service, or compact a copy.');}
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('compaction_schema','This database is not at the storage version this release reads.');
    return db;
  }catch(error){db.close();throw error;}
}
export function compactReviewSnapshots(path:string,options:{dryRun?:boolean;batch?:number}={}) {
  const db=open(path),batch=options.batch??50;
  try{
    if(options.dryRun){
      const pages=new Map<string,number>();let rows=0,inlineBytes=0;
      for(const r of db.prepare(`SELECT data,refs FROM records WHERE ${pending} ORDER BY rowid`).iterate()){
        const d=resolveJson(db,r);rows++;
        for(const v of versions)if(Array.isArray(d.snapshots[v])){
          inlineBytes+=JSON.stringify(d.snapshots[v]).length;
          for(const p of d.snapshots[v] as Page[]){const text=JSON.stringify(p);pages.set(digest(text),text.length);}
        }
      }
      const kept=db.prepare("SELECT id FROM records WHERE kind='review-snapshot-page'").all().map(r=>String(r.id).slice('review-snapshot-page:'.length));
      for(const hash of kept)pages.delete(hash);
      return {state:'dry-run',rows,inlineSnapshotBytes:inlineBytes,newDistinctPages:pages.size,newPageBytes:[...pages.values()].reduce((a,b)=>a+b,0)};
    }
    const select=db.prepare(`SELECT rowid,memoir,data,refs FROM records WHERE ${pending} AND rowid>? ORDER BY rowid LIMIT ?`),update=db.prepare('UPDATE records SET data=?,refs=? WHERE rowid=?');
    let after=0,rows=0,before=0,afterBytes=0;
    for(;;){
      const found=select.all(after,batch);if(!found.length)break;
      db.exec('BEGIN');
      try{
        for(const r of found){
          const d=resolveJson(db,r),original=JSON.stringify(d);
          const snapshots={...d.snapshots};
          for(const v of versions)if(Array.isArray(snapshots[v]))snapshots[v]=storeSnapshot(db,String(r.memoir),snapshots[v]);
          const next=JSON.stringify({...d,snapshots});
          if(digest(JSON.stringify(inlineSnapshots(db,JSON.parse(next))))!==digest(original))fail('compaction_verification','A converted row did not reconstruct to its original; nothing in its batch was changed.');
          const stored=encodeJson(db,JSON.parse(next));
          update.run(stored.json,refsCell(stored.refs),r.rowid);rows++;before+=original.length;afterBytes+=next.length;after=Number(r.rowid);
        }
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
    return {state:'compacted',rows,rowBytesBefore:before,rowBytesAfter:afterBytes,remaining:Number(db.prepare(`SELECT count(*) AS n FROM records WHERE ${pending}`).get()!.n)};
  }finally{db.close();}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2),path=args.shift();let dryRun=false,batch:number|undefined;
    if(!path||path.startsWith('--'))fail('compaction_usage','See the usage at the top of tools/compact-review-snapshots.ts.');
    for(let i=0;i<args.length;i++){
      if(args[i]==='--dry-run')dryRun=true;
      else if(args[i]==='--batch'&&/^[1-9]\d*$/.test(args[i+1]??''))batch=Number(args[++i]);
      else fail('compaction_usage',`Unknown argument ${args[i]}.`);
    }
    console.log(JSON.stringify(compactReviewSnapshots(resolve(path),{dryRun,batch}),null,2));
  }catch(error){console.error(JSON.stringify({error:(error as any).code??'compaction_failed',message:(error as Error).message}));process.exitCode=1;}
}
