import {DatabaseSync} from 'node:sqlite';
import {failurePlan} from './failure-state.ts';
import {fail,schemaVersion} from './store.ts';

/** Private host inspection: no Engine initialization, migration or write lock. */
export function previewFailure(database:string,task:string) {
  const db=new DatabaseSync(database,{readOnly:true});
  try {
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('recovery_schema');
    db.exec('BEGIN');const result=failurePlan(db,task);db.exec('COMMIT');return result;
  } finally {db.close();}
}
