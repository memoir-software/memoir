/** What happened to one sent batch, from recorded state only (#113). The
 * menu shows the person these same words, so a contributing AI and its person
 * read one answer. No estimate: Memoir promises no integration deadline. */
import {activeMaintenanceWait} from './maintenance-wait.ts';
import {memoirAvailability} from './availability.ts';
import type {RecordRow,Store} from './store.ts';
import {resolveJson} from './content.ts';
import type {Engine,EditorCycle} from './engine/core.ts';

export type Progress='queued'|'processing'|'waiting'|'paused'|'needs_attention'|'stopped'|'failed'|'completed';
export const progressMeaning:Record<Progress,string>={
  queued:'Queued for a scribe; memory changes only when it publishes. No deadline.',
  processing:'A scribe is working on it; published lists any pages it has already saved.',
  waiting:'Its scribe is waiting for other work before continuing; updates says what, so you can tell the person.',
  paused:'Processing is paused by a lasting problem or resource limit. Requests are preserved; do not resend them.',
  needs_attention:'Its scribe stopped without answering and Memoir will not retry it. published lists what was saved first. Tell the person; do not assume the rest was saved, and after checking the published pages, send only what is still missing.',
  stopped:'An administrator stopped its scribe before it answered, and Memoir will not retry it; the reply says so. published lists what was saved first. Tell the person; do not assume the rest was saved, and after checking the published pages, send only what is still missing.',
  failed:'Answered by Memoir: its scribe failed before answering. The system reply is not a scribe result. Earlier effects remain; inspect them before deciding on further work. No automatic retry.',
  completed:'Answered: reply says what was saved, declined or left unfinished for each item. outcome is the scribe\'s verdict (success, partial or unable); published lists the pages it changed.',
};
const ended=['finished','failed','stopped','fault','stop_requested'];

export interface Published {publication:string;pages:string[];retired?:string[];}
export interface ProgressDetail {
  progress:Progress;
  /** success, partial or unable once known: the reply's or its task's verdict. */
  outcome?:string;
  /** Every publication its scribe task made, with the changed page names. */
  published?:Published[];
  /** Whether a paused scribe retries by itself. */
  processingPause?:unknown;
}

/** The status word of one batch,
 * without publication lookups (the menu's refresh). Its task is assigned once.
 * `now` is the reader's clock: an automatic retry whose time has passed is queued. */
export function handlingStatus(engine:Engine,m:RecordRow,now=new Date().toISOString()):{progress:Progress;task?:RecordRow} {
  const store=engine.store,t=m.data.task?store.get(m.data.task):undefined;
  const task=t?.kind==='task'&&t.memoir===m.memoir?t:undefined;
  if(m.state==='replied')return {progress:m.data.reply?.failed?'failed':m.data.reply?.stopped?'stopped':'completed',task};
  // All unfinished work shares the memoir availability boundary.
  if(!m.data.executionFailure&&!(task&&ended.includes(task.state))&&memoirAvailability(store,m.memoir))return {progress:'paused',...(task?{task}:{})};
  if(!task)return {progress:m.data.executionFailure?'needs_attention':'queued'};
  const resourcePaused=typeof task.data.resource==='string'&&engine.pausedResources([task.data.resource]).length>0;
  // A finished task with this batch still unanswered never returns to it.
  return {task,progress:ended.includes(task.state)?'needs_attention':
    task.data.processingPause?.next==='administrator_review'||resourcePaused?'paused':
    // Its runner resumes when a slot frees; until then the task is unstarted work.
    task.data.processingPause?'processing':
    ['waiting','waiting_revision'].includes(task.state)||activeMaintenanceWait(store,task)?'waiting':
    task.state==='running'?'processing':'queued'};
}
/** Recorded progress of one batch: its scribe's verdict and publications. */
export function batchProgress(engine:Engine,m:RecordRow,now?:string,statusOnly=false):ProgressDetail {
  const store=engine.store,{progress,task}=handlingStatus(engine,m,now),detail:ProgressDetail={progress};
  if(progress==='paused'&&m.data.processingPause?.next==='administrator_review')detail.processingPause=statusOnly||m.data.restrictedIntake?{next:'administrator_review'}:m.data.processingPause;
  if(!task)return detail;
  const outcome=m.data.reply?.outcome??(task.state==='finished'?task.data.outcome:undefined);if(outcome)detail.outcome=outcome;
  const published=publications(store,task.id,m.memoir);if(published.length)detail.published=published;
  return detail;
}
/** A few short, timed points about one batch's handling, newest last
 * (#411, D-548), for the contributor to relay when waiting takes long. Derived
 * from recorded events only: no page content, handoff text or other batches'
 * content. `title` names a page only when this reader may read it now. */
export function batchUpdates(engine:Engine,m:RecordRow,title:(page:string)=>string|undefined):string[] {
  const store=engine.store,{task}=handlingStatus(engine,m),points:string[]=[],clock=(at:string)=>`${at.slice(0,10)} ${at.slice(11,16)} UTC`;
  if(!task){
    if(m.state!=='pending')return points;
    const ahead=Number(store.db.prepare(`SELECT COUNT(*) AS n FROM records WHERE kind='batch' AND memoir=? AND state='pending'
      AND json_extract(data,'$.kind')=? AND json_extract(data,'$.task') IS NULL AND rowid<(SELECT rowid FROM records WHERE id=?)`).get(m.memoir,m.data.kind,m.id)!.n);
    return [ahead?`Waiting for a scribe. ${ahead} earlier ${ahead===1?'batch':'batches'} in this memoir ${ahead===1?'is':'are'} still unassigned.`:'Waiting for a scribe to start.'];
  }
  const answered:string|undefined=m.state==='replied'?m.data.reply?.at:undefined;
  const rows=store.db.prepare(`SELECT type,at,CASE WHEN type IN ('handoff','runner_paused','processing_paused') THEN data END AS data,refs,
    CASE WHEN type='processing_continued' THEN record_scalar(data,refs,'run') END AS released FROM events
    WHERE subject=? AND type IN ('session_started','draft_saved','handoff','runner_paused','processing_paused','processing_continued','publication') ORDER BY seq LIMIT 5000`).all(task.id) as {type:string;at:string;data:string|null;refs:string|null;released:string|null}[];
  if(!rows.some(r=>r.type==='session_started')&&typeof task.data.created==='string')points.push(`${clock(task.data.created)}: assigned to a scribe; it starts when one is free.`);
  // A task has one processing pause. Admission releases it before the outcome
  // is known. Pair a release only with a visible pause on the same run.
  let sessions=0,drafts=0,visiblePause:string|undefined;
  for(const r of rows){
    if(answered&&r.at>answered)break;
    const at=clock(r.at),data=r.data?resolveJson(store.db,r):{};
    const previous=points.length;
    if(r.type==='session_started')points.push(++sessions===1?`${at}: a scribe started; it reads the pages it needs before writing.`:`${at}: resumed in a new session (${sessions} so far); it re-reads before continuing.`);
    else if(r.type==='draft_saved'){drafts++;const text=`${at}: drafting; ${drafts} page draft${drafts===1?'':'s'} saved.`;if(drafts>1)points[points.length-1]=text;else points.push(text);}
    else if(r.type==='handoff')points.push(data.maintenanceWait?`${at}: waiting: ${reorganizing(store,[data.maintenanceWait].flat()[0],title,clock)}; the scribe resumes when that finishes.`:`${at}: handed off; a fresh session continues the work.`);
    else if(r.type==='runner_paused'&&data.reason==='resource_pause'&&data.server)points.push(`${at}: processing paused for this memoir pending administrator action.`);
    else if(r.type==='runner_paused'&&data.reason==='resource_pause')points.push(`${at}: processing paused.`);
    else if(r.type==='runner_paused'&&data.reason==='usage_unknown')points.push(`${at}: paused until usage accounting is settled.`);
    else if(r.type==='processing_paused'){
      if(data.next==='automatic_retry'){visiblePause=undefined;continue;}
      visiblePause=data.run;points.push(`${at}: paused for administrator review.`);
    }else if(r.type==='processing_continued'&&visiblePause&&visiblePause===r.released){
      points.push(`${at}: the pause ended.`);visiblePause=undefined;
    }else if(r.type==='publication')points.push(`${at}: published changes.`);
    // Hidden events must not break a run of consecutive draft updates.
    if(r.type!=='draft_saved'&&points.length!==previous)drafts=0;
  }
  if(task.state==='pending'&&task.data.maintenanceWait&&!activeMaintenanceWait(store,task))points.push('The reorganization it waited for has finished; the scribe resumes when one is free.');
  if(answered)points.push(`${clock(answered)}: ${m.data.reply?.failed?'execution failure answered by Memoir':m.data.reply?.stopped?'stopped by an administrator':'answered'}.`);
  return points.slice(-6);
}
function reorganizing(store:Store,wait:{page:string;task:string},title:(page:string)=>string|undefined,clock:(at:string)=>string){
  const name=title(wait.page),owner=store.get(wait.task),work=store.get<EditorCycle>(`cycle:${wait.task}`)?.data.editorWork;
  const since=typeof owner?.data.created==='string'?` (started ${clock(owner.data.created)})`:'';
  return `Memoir is reorganizing ${name?`the page “${name}”`:'a page in this memoir'}${work?.kind==='size'?' for size':''}${since}`;
}
/** Publication IDs and page names only; page bodies stay unread. */
function publications(store:Store,task:string,memoir:string):Published[] {
  const ids=store.db.prepare("SELECT id FROM records WHERE kind='publication' AND parent=? AND memoir=? ORDER BY rowid").all(task,memoir) as {id:string}[];
  const pages=store.db.prepare(`SELECT json_extract(p.data,'$.name') AS name,json_extract(r.data,'$.retired') AS retired
    FROM history_order h JOIN records p ON p.id=h.page JOIN records r ON r.id=h.revision WHERE h.memoir=? AND h.reason=? ORDER BY h.seq`);
  // A no-change publication retained from before #808 tells a reader nothing.
  return ids.flatMap(({id})=>{
    const rows=pages.all(memoir,id) as {name:string;retired:number|null}[];
    const changed=rows.filter(r=>!r.retired).map(r=>r.name),retired=rows.filter(r=>r.retired).map(r=>r.name);
    return rows.length?[{publication:id,pages:[...new Set(changed)],...(retired.length?{retired:[...new Set(retired)]}:{})}]:[];
  });
}
