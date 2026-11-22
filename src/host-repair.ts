import {DatabaseSync} from 'node:sqlite';
import {repairPlan,type RepairSelection} from './repair-state.ts';
import {fail,schemaVersion} from './store.ts';

export interface RepairConfirmation {processesStopped:boolean; effectsReviewed:boolean; causeRepaired:boolean; evidence:string;}
export function previewRepair(database:string,selection:RepairSelection) {
  const db=new DatabaseSync(database,{readOnly:true});
  try {
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('recovery_schema');
    db.exec('BEGIN');const result=repairPlan(db,selection);db.exec('COMMIT');return result;
  } finally {db.close();}
}
