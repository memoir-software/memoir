import type {DatabaseSync} from 'node:sqlite';
import {digest,type RecordRow} from './store.ts';
import {failurePlan,requireRunnerCessation} from './failure-state.ts';
import {storedRow} from './content.ts';

/** Committed read-only projection; hash full eligibility records, return no context bodies. */
export function taskStopPlan(db:DatabaseSync,task:string) {
  return pausedPlan(db,task,'stop');
}
/** Releasing a pre-admission outage preserves the running task. It gives
 * no authority to stop an editor or to discard completed child work. */
export function catalogPausePlan(db:DatabaseSync,task:string) {
  return pausedPlan(db,task,'catalog');
}
function pausedPlan(db:DatabaseSync,task:string,purpose:'stop'|'catalog') {
  const base=failurePlan(db,task);
  const records=(sql:string,...args:string[])=>db.prepare(sql).all(...args).map(r=>(storedRow(db,r) as unknown as RecordRow));
  const t=records("SELECT * FROM records WHERE kind='task' AND id=?",task)[0];
  const memoir=records("SELECT * FROM records WHERE kind='memoir' AND id=?",String(t.memoir))[0];
  const sessions=records("SELECT * FROM records WHERE kind='session' AND parent=? ORDER BY rowid",task);
  const runs=records("SELECT * FROM records WHERE kind='runner' AND parent=? ORDER BY rowid",task);
  const responsibilities=records("SELECT * FROM records WHERE kind='child-result' AND parent=? ORDER BY rowid",task);
  const incidents=records("SELECT * FROM records WHERE kind='incident' AND state='active' AND (parent=? OR json_extract(data,'$.task')=?) ORDER BY rowid",task,task);
  const usage=records("SELECT * FROM records WHERE kind='usage' AND state='unknown' AND parent=? ORDER BY rowid",task);
  const blockers:string[]=[];const block=(code:string)=>blockers.push(code);
  const editor=purpose==='catalog'&&t.data.role==='editor';
  if(editor){
    if(t.parent||memoir?.data.kind!=='ordinary'||!db.prepare("SELECT 1 FROM records WHERE kind='editor-cycle' AND parent=? AND state='active' AND memoir=?").get(task,t.memoir))
      block('catalog_editor_scope');
  }else if(t.parent||t.data.role!=='report'||(memoir?.data.kind!=='ordinary'&&!(memoir?.data.kind==='editor'&&(purpose==='catalog'||t.data.processingPause?.scope==='report'))))block('task_stop_scope');
  if(t.state!=='running'||t.data.failure||t.data.completion!==null||t.data.outcome!==null)block('task_stop_not_healthy');
  if(editor?base.children.some(c=>c.state!=='finished')||responsibilities.some(c=>c.state!=='delivered'):
    base.children.length||responsibilities.length)block('task_stop_responsibility');
  if(base.protectedPages.length||t.data.stage||t.data.maintenance)block('task_stop_structural');
  // A known provider hold leaves this intact task safe to end deliberately.
  // Stopping preserves every incident; it is never repair or permission to resume.
  if(incidents.some(i=>i.data.availability!=='processing_paused'))block('task_stop_incident');
  if(usage.length)block('task_stop_allocation_unsettled');
  const active=sessions.filter(s=>s.state==='active');
  if(active.length!==1||active[0].id!==t.data.activeSession||active[0].data.task!==task||active[0].data.role!==t.data.role||active[0].memoir!==t.memoir||active[0].actor!==t.actor)block('task_stop_session');
  const unfinished=runs.filter(r=>!['finished','failed','stopped'].includes(String(r.state)));
  if(unfinished.length!==1||unfinished[0].state!=='paused'||unfinished[0].data.session!==t.data.activeSession)block('task_stop_runner');
  // A paused session's conversation is in its own Pi Durable file, removed at
  // the next processor start, and every effect is already stored under its tool
  // call ID: nothing else to validate.
  for(const r of unfinished)if(r.data.task!==task||r.memoir!==t.memoir||r.actor!==t.actor)block('task_stop_unsettled_boundary');
  try{requireRunnerCessation(base.runners);}catch(error){block((error as {code:string}).code);}
  const controls=db.prepare("SELECT * FROM config WHERE key IN ('restore-hold','integrity-halt') ORDER BY key").all();
  const review=digest(JSON.stringify({base:base.review,t,memoir,sessions,runs,responsibilities,incidents,usage,controls}));
  return {...base,boundary:'private-host-task-stop-review',review,eligible:!blockers.length,blockers:[...new Set(blockers)],
    sessions:sessions.map(s=>({id:s.id,state:s.state})),responsibilities:responsibilities.map(r=>({id:r.id,state:r.state})),
    effects:'Effects are not rolled back. Saving or cleanup may remain incomplete. No completion, failure, replay, replacement, incident clearance or protection release.'};
}
