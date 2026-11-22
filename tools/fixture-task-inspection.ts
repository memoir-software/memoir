/** Local fictional fixtures retain their actor trace independently of the view
 * an account receives. Never register this helper as a reader operation. */
import type {Engine,Task} from '../src/engine/core.ts';
import {storedRow} from '../src/content.ts';
import {publicTaskEvent} from '../src/export-snapshot.ts';
import {modelInputEvent} from '../src/model-input.ts';

export function fixtureTaskInspection(engine:Engine,task:string){
  const record=engine.record<Task>(task,'task');
  const db=engine.store.db;
  const events=db.prepare('SELECT * FROM events WHERE subject=? ORDER BY seq').all(task).map(row=>{
    const event=storedRow(db,row);
    return {seq:Number(row.seq),at:String(row.at),type:event.type as string,
      data:publicTaskEvent(event.type,modelInputEvent(db,event))};
  });
  return {...record.data,id:task,state:record.state,parent:record.parent||null,events};
}
