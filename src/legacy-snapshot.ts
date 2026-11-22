/** Read-only admission of an isolated legacy SQLite snapshot. No workflow interpretation. */
import {DatabaseSync} from 'node:sqlite';
import {existsSync,openSync,readSync,closeSync} from 'node:fs';
import {Store,fail,schemaVersion} from './store.ts';
import {checkedPath,privateFile} from './private-files.ts';
const schema=(db:DatabaseSync)=>db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
const json=(v:unknown)=>JSON.stringify(v);
/** Opening a WAL database read-only can still create sidecars. Require the
 * supplied isolated snapshot to use rollback journaling before opening it.
 * This proves neither that its capture was consistent nor that writers stopped. */
export function snapshotFile(path:string) {
  privateFile(path);
  if(['-wal','-shm','-journal'].some(s=>existsSync(path+s)))fail('legacy_conversion_snapshot','Use an isolated, consistent rollback-journal SQLite snapshot without sidecars.');
  const fd=openSync(path,'r'),head=Buffer.alloc(100);try{if(readSync(fd,head,0,100,0)!==100||head.subarray(0,16).toString()!=='SQLite format 3\0'||head[18]!==1||head[19]!==1)fail('legacy_conversion_snapshot','Use an isolated, consistent rollback-journal SQLite snapshot.');}finally{closeSync(fd);}
}
export function openLegacyConversionSnapshot(path:string):DatabaseSync {
  path=checkedPath(path);
  snapshotFile(path);
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    const expected=new Store(':memory:');
    try{if(json(schema(db))!==json(schema(expected.db)))fail('legacy_conversion_schema','Unknown storage objects or schema. Preserve this snapshot for explicit version-specific analysis.');}finally{expected.close();}
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('legacy_conversion_schema');
    if(db.prepare('PRAGMA quick_check').all().some(r=>r.quick_check!=='ok'))fail('legacy_conversion_integrity');
    // sqlite_sequence has no uniqueness constraint. Duplicate names have no
    // unambiguous object key and cannot form a complete preservation manifest.
    if(db.prepare('SELECT name FROM sqlite_sequence GROUP BY name HAVING count(*)>1 LIMIT 1').get())fail('legacy_conversion_integrity');
    return db;
  }catch(error){db.close();throw error;}
}
