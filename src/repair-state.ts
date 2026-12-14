import type {DatabaseSync} from 'node:sqlite';
import {digest,fail,type RecordRow,type SeriousAlarmHold} from './store.ts';
import {failurePlan,requireRunnerCessation} from './failure-state.ts';
import {inlineSnapshots} from './review-snapshots.ts';
import {dirname,join} from 'node:path';
import {existsSync} from 'node:fs';
import {hasSettledModelError} from './durable-files.ts';
import {catalogPausePlan} from './task-stop-state.ts';
import {PROVIDER_RECOVERY_MS} from './provider-retry.ts';
import {operationalHolds} from './operational-holds.ts';
import {EMERGENCY_HALT_FILE} from './availability.ts';
import {storedRow,resolveJson} from './content.ts';

export interface RepairSelection {task:string; incidents:string[]; abandonStage:boolean;}
const terminal=(state:unknown)=>['finished','failed','stopped'].includes(state as string);
/** `cause` of the incident settlement records when a terminal reorganization
 * task still protects pages; releasing that protection repairs it. */
export const STRANDED_PROTECTION='stranded_protection';

export function repairSelection(input:unknown):RepairSelection {
  const s=input as RepairSelection;
  if(!s||typeof s!=='object'||Object.keys(s).sort().join(',')!=='abandonStage,incidents,task'
    ||typeof s.task!=='string'||!s.task.trim()||typeof s.abandonStage!=='boolean'
    ||!Array.isArray(s.incidents)||s.incidents.some(i=>typeof i!=='string'||!i.trim())
    ||new Set(s.incidents).size!==s.incidents.length||(!s.incidents.length&&!s.abandonStage))fail('repair_selection');
  return {task:s.task,incidents:[...s.incidents].sort(),abandonStage:s.abandonStage};
}

/** Explicit host inspection of one task and selected blockers. Full draft/review
 * data binds the review but is not echoed. No transcript or history scan. */
export function repairPlan(db:DatabaseSync,input:RepairSelection) {
  const selection=repairSelection(input),task=selection.task;
  const record=(id:string,kind:string):RecordRow=>{
    const r=db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind);
    if(!r)fail('recovery_record_unavailable');return storedRow(db,r) as RecordRow;
  };
  const t=record(task,'task'),failure=failurePlan(db,task);
  const incidents=selection.incidents.map(id=>{
    const r=record(id,'incident');
    if(r.parent!==task||r.data.task!==task||r.memoir!==t.memoir)fail('repair_incident_scope');return r;
  });
  // Every active incident of the task, selected or not: an unselected one
  // keeps the memoir's processing held after this repair, unless the stage
  // abandonment releases the stranded protection it records (#513).
  const activeIncidents=(db.prepare("SELECT * FROM records WHERE kind='incident' AND parent=? AND state='active' ORDER BY rowid").all(task)
    .map(r=>(storedRow(db,r) as RecordRow)))
    .map(r=>({id:r.id,reason:String(r.data.reason??''),...(r.data.heldBy?{heldBy:r.data.heldBy as SeriousAlarmHold}:{}),selected:selection.incidents.includes(r.id),
      resolvedByAbandonment:selection.abandonStage&&r.data.cause===STRANDED_PROTECTION}));
  const remainingIncidents=activeIncidents.filter(i=>!i.selected&&!i.resolvedByAbandonment).map(i=>i.id);
  const sessions=db.prepare("SELECT id,state FROM records WHERE kind='session' AND parent=? ORDER BY rowid").all(task);
  const children=db.prepare("SELECT * FROM records WHERE kind='task' AND parent=? ORDER BY rowid").all(task);
  const childRunners=selection.abandonStage?children.flatMap(c=>failurePlan(db,c.id as string).runners):[];
  const stage=db.prepare("SELECT * FROM records WHERE actor=? AND state='active' AND kind IN ('freeze','draft','retire-draft','review') ORDER BY rowid").all(task)
    .map(r=>{const s=storedRow(db,r);return {...s,data:inlineSnapshots(db,s.data)} as RecordRow;});
  const protections=stage.filter(r=>r.kind==='freeze');
  const pages=protections.map(p=>record(p.data.page,'page'));
  const blockers:string[]=[];
  if(!terminal(t.state))blockers.push('repair_task_unfinished');
  if(t.data.activeSession||sessions.some(s=>s.state==='active'))blockers.push('repair_session_active');
  if(incidents.some(i=>i.state!=='active'))blockers.push('repair_incident_inactive');
  if(stage.length&&!selection.abandonStage)blockers.push('repair_stage_requires_abandonment');
  if(selection.abandonStage){
    if(t.data.role!=='editor')blockers.push('repair_structural_task_required');
    if(!stage.length)blockers.push('repair_no_stage');
    if(children.some(c=>!terminal(c.state)))blockers.push('repair_children_unfinished');
    if(stage.some(r=>r.memoir!==t.memoir))blockers.push('repair_stage_scope');
    for(const p of protections){
      const page=pages.find(r=>r.id===p.data.page)!;
      if(p.memoir!==t.memoir||page.memoir!==t.memoir||p.parent!==page.id||p.id!==`freeze:${page.id}`
        ||page.state!=='active'||page.data.revision!==p.data.revision)blockers.push('repair_protection_changed');
    }
  }
  const review=digest(JSON.stringify({selection,t,failure:failure.review,incidents,activeIncidents,sessions,children,childRunners,stage,pages}));
  return {boundary:'private-host-repair-review',selection,review,taskState:t.state,role:t.data.role,
    eligible:blockers.length===0,blockers:[...new Set(blockers)],restoreHeld:failure.restoreHeld,
    incidents:incidents.map(i=>({id:i.id,state:i.state,reason:i.data.reason})),
    activeIncidents,remainingIncidents,
    ...(remainingIncidents.length?{warning:`${remainingIncidents.length} active incident(s) of this task are not selected and would stay active after this repair, keeping the memoir's processing held: ${remainingIncidents.join(', ')}.`}:{}),
    protections:protections.map(p=>({id:p.id,page:p.data.page,revision:p.data.revision})),
    retainedStage:stage.filter(r=>r.kind!=='freeze').map(r=>({id:r.id,kind:r.kind,state:r.state})),
    children:children.map(c=>({id:c.id,state:c.state})),
    runners:[...failure.runners,...(selection.abandonStage?childRunners:[])],
    effects:'Resolve only selected incidents; optionally abandon the retained unpublished stage and release its protection. No publication, replay or task launch.'};
}

function editorMemoir(db:DatabaseSync,memoir:string){
  const home=db.prepare("SELECT data,refs FROM records WHERE kind='memoir' AND id=?").get(memoir);
  return home?resolveJson(db,home).editor??null:null;
}

/** Catalog resolution precedes runner admission, including on resume. An
 * existing automatic retry may remain exactly as it was while only the
 * subsequent catalog incident is released. Never convert an administrator hold. */
function resumableCatalogTask(db:DatabaseSync,incident:RecordRow){
  const editor=editorMemoir(db,incident.memoir);
  const task=incident.parent,raw=db.prepare("SELECT * FROM records WHERE id=? AND kind='task' AND state='running' AND memoir IN (?,?)").get(task,incident.memoir,editor);
  if(!raw)return;
  const t=storedRow(db,raw),pause=t.data.processingPause;
  if(pause?.task!==task||pause.next!=='automatic_retry'||pause.reason!=='inference_attention'||typeof pause.run!=='string')return;
  const base=catalogPausePlan(db,task),batch=base.requests[0],location=db.location();
  if(t.data.role==='editor'?base.requests.length!==0:
     base.requests.length!==1||batch.task!==task||batch.state!=='pending'||batch.reply||batch.executionFailure)return;
  if(!location||!base.eligible||
     operationalHolds(db).length||existsSync(join(dirname(location),EMERGENCY_HALT_FILE)))return;
  const rr=db.prepare("SELECT * FROM records WHERE id=? AND kind='runner' AND state='paused' AND parent=?").get(pause.run,task);
  if(!rr)return;
  const run=storedRow(db,rr),retry=run.data.providerRetry,failure=run.data.inferenceAttention,call=run.id+':'+run.data.calls;
  if(run.data.session!==t.data.activeSession||run.data.durable?.format!=='pi-durable-1.2.0'||run.data.pauseReason!=='inference_attention'||
     !retry||retry.nextRetryAt!==pause.nextRetryAt||retry.attempt!==pause.attempt||failure?.call!==call||failure.toolDispatches!==0||
     !db.prepare("SELECT 1 FROM records WHERE kind='usage' AND id=? AND parent=? AND state='known'").get('usage:'+task+':'+call,task))return;
  if(!hasSettledModelError(dirname(location),run.id))return;
  // Older processors stored the shared wait on just one of the callers.
  // Another task may use it only for the same unit, resource and spent wait.
  const catalog=db.prepare(`SELECT seq,subject,at,data,refs FROM events WHERE memoir IN (?,?) AND type='catalog_retry_scheduled'
    AND at>=? AND at<=? AND json_extract(data,'$.resource')=? ORDER BY seq DESC LIMIT 1`).get(incident.memoir,editor,pause.at,incident.data.at,t.data.resource);
  if(!catalog)return;
  const wait=resolveJson(db,catalog),duration=Date.parse(wait.nextRetryAt)-Date.parse(wait.at);
  const spent=Number.isSafeInteger(wait.catalogWaitMs)&&wait.catalogWaitMs>=0&&duration>0&&
    wait.catalogWaitMs+duration===PROVIDER_RECOVERY_MS&&Date.parse(wait.nextRetryAt)<=Date.parse(incident.data.at);
  if(!spent&&(catalog.subject!==task||t.data.role!=='report'||t.memoir!==incident.memoir))return;
  return {review:base.review,task,run:run.id,batch:batch?.id,catalog,spent};
}

function legacyCatalogIncident(row:RecordRow){
  return row.actor==='host'&&row.data.origin==='connection'&&row.data.code==='provider_recovery_exhausted'&&
    row.data.availability==='processing_paused'&&row.data.scope==='memoir'&&row.parent&&row.parent===row.data.task&&!row.data.run;
}

/** Host incident (no task) such as `unexpected_error` recorded by a processor
 * or reader: the task repair above cannot select it. Read-only plan; the
 * review binds the incident and every other active incident of the unit. */
export function incidentReleasePlan(db:DatabaseSync,incident:string) {
  if(typeof incident!=='string'||!incident.trim())fail('release_selection');
  const r=db.prepare("SELECT * FROM records WHERE id=? AND kind='incident'").get(incident);
  if(!r)fail('recovery_record_unavailable');
  const row=storedRow(db,r) as RecordRow;
  const peers=db.prepare("SELECT * FROM records WHERE kind='incident' AND state='active' AND id<>? ORDER BY rowid").all(incident)
    .map(o=>storedRow(db,o) as RecordRow);
  const others=peers.map(o=>({id:o.id,memoir:o.memoir,code:o.data.code??null,task:o.data.task??o.parent??null}));
  const blockers:string[]=[];
  if(row.state!=='active')blockers.push('release_incident_inactive');
  let admission:unknown;
  if(!row.data.task&&!row.parent&&row.data.code==='provider_recovery_exhausted'){
    const {resource,deadline}=row.data,location=db.location();
    if(row.actor!=='host'||row.data.origin!=='connection'||row.data.availability!=='processing_paused'||row.data.scope!=='memoir'||
       row.data.run||!location||operationalHolds(db).length||existsSync(join(dirname(location),EMERGENCY_HALT_FILE))||
       typeof resource!=='string'||!resource||!(Date.parse(deadline)<=Date.parse(row.data.at)))blockers.push('release_catalog_evidence');
    else{
      const evidence=db.prepare(`SELECT seq,subject,at,data,refs FROM events WHERE memoir IN (?,?)
        AND type='catalog_recovery_exhausted' AND actor='runner' AND at>=? AND json_extract(data,'$.resource')=?
        ORDER BY seq`).all(row.memoir,editorMemoir(db,row.memoir),row.data.at,resource).filter(event=>{
          const observed=resolveJson(db,event);
          return observed.incident===row.id&&observed.deadline===deadline;
        });
      if(!evidence.length)blockers.push('release_catalog_evidence');
      admission=evidence;
    }
  }
  if(row.data.task||row.parent){
    // Catalog exhaustion can name the report waiting to start. Releasing
    // that availability incident leaves its original assignment untouched.
    if(legacyCatalogIncident(row)){
      const rawTask=db.prepare("SELECT * FROM records WHERE id=? AND kind='task' AND state='pending' AND parent='' AND memoir=?").get(row.parent,row.memoir);
      if(rawTask){
        const task=storedRow(db,rawTask);
        const rawBatch=task.data.batch&&db.prepare("SELECT * FROM records WHERE kind='batch' AND id=? AND memoir=? AND state='pending'").get(task.data.batch,task.memoir);
        const batch=rawBatch&&storedRow(db,rawBatch);
        const started=db.prepare("SELECT 1 FROM records WHERE parent=? AND kind IN ('session','runner','usage','task') LIMIT 1").get(task.id);
        const retry=db.prepare("SELECT seq FROM events WHERE subject=? AND type='catalog_retry_scheduled' LIMIT 1").get(task.id);
        if(task.data.role==='report'&&!task.data.activeSession&&!started&&batch?.data.task===task.id&&!batch.data.reply&&retry)
          admission={task:rawTask,batch:rawBatch,retry};
      }
      if(!admission){
        const current=resumableCatalogTask(db,row);
        if(current&&!peers.length)admission=current;
        else if(current?.spent&&peers.every(p=>legacyCatalogIncident(p)&&p.memoir===row.memoir)){
          const group=peers.map(p=>resumableCatalogTask(db,p));
          if(group.every(p=>p?.spent&&p.catalog.seq===current.catalog.seq))admission={current,group};
        }
      }
    }
    if(!admission)blockers.push('release_task_incident');
  }
  const review=digest(JSON.stringify({row,others,admission}));
  return {boundary:'private-incident-release-review',incident:row.id,review,eligible:blockers.length===0,blockers,
    state:row.state,memoir:row.memoir,code:row.data.code??null,origin:row.data.origin??null,scope:row.data.scope??null,
    availability:row.data.availability??null,at:row.data.at??null,otherActiveIncidents:others,
    ...(row.data.resource?{resource:row.data.resource,deadline:row.data.deadline}:{}),
    ...(others.length?{warning:`${others.length} other active incident(s) stay active and may keep processing held.`}:{}),
    effects:'Resolve only this host incident. No task launch, replay, publication or protection release.'};
}

/** A reviewer task halted because its stage review could not be read whole in
 * one session (incident of 2026-11-17), with no verdict given. Read-only plan:
 * the review binds the task, the selected incident, its stage review, the
 * writer's review round and every other active incident of the task. */
export function stalledReviewPlan(db:DatabaseSync,task:string,incident:string) {
  if(typeof task!=='string'||!task.trim()||typeof incident!=='string'||!incident.trim())fail('release_selection');
  const get=(id:string,kind:string)=>{const r=db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind);return r?storedRow(db,r) as RecordRow:undefined;};
  const t=get(task,'task'),i=get(incident,'incident');
  if(!t||!i)fail('recovery_record_unavailable');
  const failure=failurePlan(db,task),blockers:string[]=[],block=(code:string)=>blockers.push(code);
  if(t!.data.role!=='reviewer')block('review_release_not_reviewer');
  if(t!.state!=='fault')block('review_release_task_not_halted');
  if(i!.state!=='active')block('release_incident_inactive');
  if(i!.parent!==task||i!.data.task!==task)block('repair_incident_scope');
  const others=db.prepare("SELECT id FROM records WHERE kind='incident' AND state='active' AND id<>? AND (parent=? OR json_extract(data,'$.task')=?) ORDER BY rowid").all(incident,task,task).map(r=>String(r.id));
  if(others.length)block('review_release_other_incidents');
  const stage=t!.data.stage?get(t!.data.stage,'review'):undefined;
  if(!stage)block('review_release_no_stage');
  else if(stage.state!=='active'||!(stage.data.reviewers??[]).includes(task))block('review_release_stage_changed');
  const verdicts=db.prepare("SELECT id FROM records WHERE kind IN ('verdict','verdict-part') AND parent=? AND json_extract(data,'$.review')=? ORDER BY rowid").all(task,stage?.id??'').map(r=>String(r.id));
  if(verdicts.length)block('review_release_verdict_recorded');
  const writer=t!.parent?get(t!.parent,'task'):undefined,cycle=writer?.data.publicationReview;
  if(!writer||terminal(writer.state))block('review_release_writer_unavailable');
  else if(cycle?.review!==stage?.id)block('review_release_cycle_changed');
  try{requireRunnerCessation(failure.runners);}catch(error){block((error as {code:string}).code);}
  const controls=db.prepare("SELECT * FROM config WHERE key IN ('restore-hold','integrity-halt') ORDER BY key").all();
  if(controls.length)block('review_release_host_held');
  const round=Number(stage?.data.reviewRound??1),previous=stage?.data.previousReview??null;
  const cycleAfter=round>1&&previous?{review:previous,round:round-1}:null;
  const review=digest(JSON.stringify({failure:failure.review,t,i,others,stage:stage&&{id:stage.id,state:stage.state,reviewers:stage.data.reviewers,round,previous},writer:writer&&{id:writer.id,state:writer.state,cycle},verdicts,controls}));
  return {boundary:'private-stalled-review-release',task,incident,review,eligible:!blockers.length,blockers:[...new Set(blockers)],
    taskState:t!.state,reason:String(i!.data.reason??''),stage:stage?{review:stage.id,state:stage.state,round,previousReview:previous,parts:(stage.data.parts as string[][]|undefined)?.length??null}:null,
    writer:writer?{task:writer.id,state:writer.state,publicationReview:cycle??null}:null,writerReviewAfter:cycleAfter,runners:failure.runners,otherActiveIncidents:others,
    effects:'Resolve only this incident; stop this reviewer task with no verdict; abandon its unjudged stage review; return the writer to the review round it was in, so its next publication_review prepares a current candidate and starts a fresh reviewer. Drafts, protections, sources and published pages are unchanged. No publication, replay or relaunch.'};
}
