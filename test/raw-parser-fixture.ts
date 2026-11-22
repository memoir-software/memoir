/** Synthetic parser input only. Copy current logical rows to the generic raw
 * schema, omitting native host ownership. This is neither historical evidence,
 * a backup/restore format nor input approved for conversion or writer admission.
 * The source database remains untouched; only negative parser cases use this. */
import type {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.ts';
export function rawParserFixture(source:DatabaseSync,path:string){
 const target=new Store(path);
 try{target.db.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
  for(const table of ['content_pack','content','records','events','receipts','credits','history_order','config','sqlite_sequence']){
   target.db.prepare(`DELETE FROM ${table}`).run();
   for(const r of source.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate()){
    if(table==='config'&&r.key==='unit-descriptor')continue;
    const values=Object.values(r);target.db.prepare(`INSERT INTO ${table} VALUES(${values.map(()=>'?').join(',')})`).run(...values as (string|number|null|Uint8Array)[]);
   }
  }
  target.db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE');
 }finally{target.close();}
}
