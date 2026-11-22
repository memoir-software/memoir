import {DatabaseSync} from 'node:sqlite';
import {fail,schemaVersion} from './store.ts';
import {taskStopPlan} from './task-stop-state.ts';
export interface TaskStopConfirmation {processesStopped:boolean;effectsReviewed:boolean;stopSelectedTask:boolean;reason:string;}
/** Private host library. Opening a preview never constructs an Engine. */
export function previewTaskStop(database:string,task:string){
  const db=new DatabaseSync(database,{readOnly:true});
  try{if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('recovery_schema');
    db.exec('BEGIN');const p=taskStopPlan(db,task);db.exec('COMMIT');return p;
  }finally{db.close();}
}
