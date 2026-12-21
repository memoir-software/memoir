import {submittedItems} from './report-evidence.ts';
import {inbox} from './inbox.ts';
import {modelInputEvent} from './model-input.ts';
/** Human inspection only: no session, read credit, processing control or effect. */
import {digest,fail,type RecordRow} from './store.ts';
import {publicTaskEvent} from './export-snapshot.ts';
import {release,version} from './release.ts';
import {processorLiveness} from './local-ownership.ts';
import {handlingStatus} from './batch-progress.ts';
import {memoirAvailability} from './availability.ts';
import {storageUsage} from './storage-usage.ts';
import {contentUsage,resolveJson,storedRow} from './content.ts';
import {contentMaintenance} from './content-packs.ts';
import {visibleRecovery,type ProviderRetry,type VisibleRecovery} from './provider-retry.ts';
import type {Engine} from './engine/core.ts';

export interface MonitorQuery {view:'open'|'done'|'request'|'task'|'events'|'event';id?:string;before?:number;event?:number;offset?:number;raw?:boolean;}
const workerRoles=['report','reviewer'];
// Status events exposed for submitted work. Their payloads can include source
// text, worker deliberations and provider records, so project only the timeline.
const reportEvents = ['task_launched','batch_read','item_confirmed','reply','completed',
  'session_opened','session_started','publication','curation_issue','handoff','failed','cessation','alarm'];
const ended=['finished','stopped','failed'];
/** Shown with `processingHealth.recovery` when nothing else is recorded. Neutral
 * on the cause: the field covers every automatic recovery that lasts, an
 * unanswered request as much as a rate limit or overload that keeps failing. */
export const RECOVERY_MESSAGE="Memoir is retrying the AI service automatically. Check your connection if the delay continues.";
const title=(v:unknown)=>String(v??'').slice(0,240);

/** `instance` is the reader's instance directory; with it, open and done report
 * whether the processor is running there. Without it the processor is unobserved. */
export function accountMonitor(engine:Engine,credential:string,q:MonitorQuery,instance?:string){
  if(!q||!['open','done','request','task','events','event'].includes(q.view)||
    Object.keys(q).some(k=>!['view','id','before','event','offset','raw'].includes(k))||
    (q.raw!==undefined&&typeof q.raw!=='boolean')||
    (q.id!==undefined&&(typeof q.id!=='string'||!q.id))||
    ['before','event','offset'].some(k=>q[k as keyof MonitorQuery]!==undefined&&(!Number.isSafeInteger(q[k as keyof MonitorQuery])||Number(q[k as keyof MonitorQuery])<0)))fail('monitor_query');
  const store=engine.store;
  return store.snapshot(()=>{
    const c=store.get(digest(credential));
    const a=c?.kind==='credential'&&c.state==='active'?store.get(c.data.account):undefined;
    if(a?.kind!=='account'||a.state!=='active')fail('unavailable');
    const memoir=store.get(a.memoir);
    if(memoir?.kind!=='memoir'||memoir.data.kind==='editor')fail('unavailable');
    const owner=a.data.owner===true && engine.designatedOwner(a.memoir).id===a.id;
    const availability=memoirAvailability(store,a.memoir);
    if(availability?.state==='unavailable')return {format:'memoir-monitor-1',release,version,observedAt:new Date().toISOString(),memoir:{id:a.memoir,name:memoir.data.name},availability,processingHealth:{state:'attention_required',message:availability.message,...(instance?processorLiveness(instance):{processor:'unobserved'}),problems:[{scope:'memoir',state:'attention_required'}],truncated:false},requests:[],workers:[],next:null,workersTruncated:false};
    const now=new Date().toISOString();
    const availabilityByResource=new Map<string,boolean>();
    const resourcePaused=(id:unknown)=>{
      if(typeof id!=='string')return false;
      if(!availabilityByResource.has(id))availabilityByResource.set(id,engine.pausedResources([id]).length>0);
      return availabilityByResource.get(id)!;
    };
    // Review children inherit the parent report's audience. Old and new
    // records use the same batch -> submitting account relationship.
    // A restricted task without a resolvable report stays unavailable. A review
    // inherits its parent's origin, including a restricted parent with no batch.
    const reportBinding = `coalesce(record_scalar(t.data,t.refs,'batch'),
      (SELECT coalesce(record_scalar(p.data,p.refs,'batch'),
        CASE WHEN record_scalar(p.data,p.refs,'restrictedIntake') THEN '' END)
       FROM records AS p WHERE p.id=t.parent AND p.kind='task' AND p.memoir=t.memoir),
      CASE WHEN record_scalar(t.data,t.refs,'restrictedIntake') THEN '' END)`;
    const audience = `AND (${reportBinding} IS NULL OR EXISTS (
      SELECT 1 FROM records AS b WHERE b.id=${reportBinding} AND b.id!='' AND b.kind='batch'
        AND b.memoir=t.memoir ${owner?'':'AND b.actor=?'}))`;
    const actor = owner ? [] : [a.id];
    const task=(id:string)=>{
      const r=store.db.prepare(`SELECT t.* FROM records AS t WHERE t.id=? AND t.kind='task' AND t.memoir=?
        AND json_extract(t.data,'$.role') IN ('report','reviewer') ${audience}`).get(id,a.memoir,...actor);
      if(!r)fail('unavailable');
      return storedRow(store.db,r) as RecordRow;
    };
    const processing=(r:RecordRow)=>{
      if(r.state==='finished')return null;
      if(r.state==='failed'||r.state==='stopped')return {state:'attention_required',reason:r.state==='failed'?'task_failed':'task_stopped'};
      const pause=r.data.processingPause;
      if(pause?.next==='administrator_review'||['fault','stop_requested'].includes(r.state))return {state:'attention_required'};
      if(resourcePaused(r.data.resource))return {state:'resource_paused'};
      // Expected automatic recovery is not a user-facing problem; one that
      // lasts is reported apart, in `processingHealth.recovery`.

      return null;
    };
    const submittedWork=(r:RecordRow)=>{
      if(r.data.batch||r.data.restrictedIntake)return true;
      const parent=r.parent?store.get(r.parent):undefined;
      return parent?.kind==='task'&&parent.memoir===r.memoir&&!!(parent.data.batch||parent.data.restrictedIntake);
    };
    const taskSummary=(r:RecordRow)=>({id:r.id,role:r.data.role,state:r.state,title:submittedWork(r)?'Submitted report':title(r.data.assignment),created:r.data.created,
      activeSession:!!r.data.activeSession,paused:!!pause||r.data.processingPause?.next==='administrator_review',processing:processing(r),outcome:r.data.outcome});
    const sent="kind='batch'" + (owner ? "" : " AND actor=?");
    const request=(id:string)=>{
      const r=store.get(id);
      if(r?.kind!=='batch'||r.memoir!==a.memoir||(!owner && r.actor!==a.id))fail('unavailable');
      return r;
    };
    const names=new Map<string,string>();
    const submitter=(actor:string)=>{
      // Internal workers' accounts are named by role; show people what they are.
      if(!names.has(actor)){const r=store.get(actor);names.set(actor,r?.kind!=='account'?'Unknown member':r.id===`editor:${r.memoir}`?'Memoir\'s editor':
        workerRoles.some(role=>r.id===`${role}:${r.memoir}`)?'A Memoir scribe':typeof r.data.name==='string'?r.data.name:'Unknown member');}
      return {name:names.get(actor)!,you:actor===a.id};
    };
    const requestSummary=(r:RecordRow)=>{
      let t:ReturnType<typeof taskSummary>|null=null;
      if(r.data.task){try{t=taskSummary(task(r.data.task));}catch{}}
      // A batch's wait reports this same status.
      const submitted=r.data.items[0]?.text;
      const preview=typeof submitted==='string'?{text:title(submitted),truncated:submitted.length>240}:null;
      return {id:r.id,kind:r.data.kind,wording:'available',itemCount:r.data.items.length,
        submissionPreview:preview,title:preview?.text??'',state:r.state,status:handlingStatus(engine,r,now).progress,sentAt:r.data.sent||null,answeredAt:r.data.reply?.at??null,task:t,submitter:submitter(r.actor)};
    };
    const contentRevision=store.db.prepare('SELECT MAX(seq) AS revision FROM history_order WHERE memoir=?').get(a.memoir)!.revision??0;
    const pause=memoirAvailability(store,a.memoir);
    const base={contentRevision,format:'memoir-monitor-1',release,version,observedAt:new Date().toISOString(),memoir:{id:a.memoir,name:memoir.data.name},
      note:'Recorded work status. processingHealth.processor reports whether the processor process is running on this server, not whether an AI is answering.',
      ...(pause?{availability:pause}:{})};
    if(q.view==='open'||q.view==='done'){
      // Visit resource identities of this audience's unfinished work, not host
      // records or private task bodies. Host state supplies availability only.
      const scopes=[a.memoir,...(owner?[memoir.data.editor].filter((id):id is string=>typeof id==='string'):[])];
      const unfinished=store.db.prepare(`SELECT t.id AS task,json_extract(data,'$.resource') AS id,
        (coalesce(json_extract(data,'$.processingPause.next'),'')='administrator_review' OR state IN ('fault','stop_requested')) AS held FROM records AS t INDEXED BY records_unfinished_tasks
        WHERE kind='task' AND memoir IN (SELECT value FROM json_each(?)) AND state NOT IN ('finished','failed','stopped')
        AND json_extract(data,'$.role') IN ('report','reviewer'${owner?",'editor'":''}) ${owner?'':audience}`).all(JSON.stringify(scopes),...actor);
      const ids=[...new Set(unfinished.map(r=>r.id).filter((id):id is string=>typeof id==='string'))];
      const pausedResources=engine.pausedResources(ids),paused=new Set(pausedResources);
      for(const id of ids)availabilityByResource.set(id,paused.has(id));
      const done=q.view==='done',cursor=q.before??Number.MAX_SAFE_INTEGER;
      // Reply time is when a batch was answered; its worker can finish later.
      // The numeric cursor remains a record rowid, resolved to that row's sort key.
      const rows=(done?store.db.prepare(`WITH finished AS NOT MATERIALIZED (
        SELECT rowid AS cursor,*,coalesce(json_extract(data,'$.reply.at'),'') AS answered
        FROM records WHERE ${sent} AND memoir=? AND state='replied')
        SELECT * FROM finished WHERE ? IS NULL OR (answered,cursor)<(SELECT answered,cursor FROM finished WHERE cursor=?)
        ORDER BY answered DESC,cursor DESC LIMIT 51`).all(...actor,a.memoir,q.before??null,q.before??null)
        :store.db.prepare(`SELECT rowid AS cursor,* FROM records WHERE ${sent} AND memoir=? AND state='pending'
        AND rowid<? ORDER BY rowid DESC LIMIT 51`).all(...actor,a.memoir,cursor)) as any[];
      const requests=rows.slice(0,50).map(r=>requestSummary(storedRow(store.db,r)));
      // Only unfinished workers are read during regular refresh. Completed
      // request cards retain their linked task without scanning old task history.
      const workers=done?[]:(store.db.prepare(`SELECT t.* FROM records AS t INDEXED BY records_unfinished_tasks WHERE kind='task' AND memoir=? AND state NOT IN ('finished','failed','stopped')
        AND json_extract(data,'$.role') IN ('report','reviewer') ${audience} ORDER BY t.rowid DESC LIMIT 51`).all(a.memoir,...actor) as any[]);
      const workerSummaries=workers.slice(0,50).map(r=>taskSummary(storedRow(store.db,r)));
      const problemRows=store.db.prepare(`SELECT t.* FROM records AS t INDEXED BY records_unfinished_tasks
        WHERE t.kind='task' AND t.memoir=? AND t.state NOT IN ('finished','failed','stopped')
        AND json_extract(t.data,'$.role') IN ('report','reviewer')
        AND (json_extract(t.data,'$.processingPause.next')='administrator_review' OR t.state IN ('fault','stop_requested')
          OR json_extract(t.data,'$.resource') IN (SELECT value FROM json_each(?)))
        ${audience} ORDER BY t.rowid DESC LIMIT 51`).all(a.memoir,JSON.stringify(pausedResources),...actor) as any[];
      // Owner cards include all accounts; other accounts' newer requests must
      // not push the owner's own stalled work out of the health calculation.
      const own=done||!owner?requests.filter(r=>r.submitter.you):(store.db.prepare(`SELECT * FROM records
        WHERE kind='batch' AND actor=? AND memoir=? AND state='pending' AND rowid<? ORDER BY rowid DESC LIMIT 50`)
        .all(a.id,a.memoir,cursor) as any[]).map(r=>requests.find(v=>v.id===r.id)??requestSummary(storedRow(store.db,r)));
      const problems=[...problemRows.slice(0,50).map(r=>taskSummary(storedRow(store.db,r))),...own.flatMap(r=>r.task&&(!ended.includes(r.task.state)||r.status==='needs_attention')?[r.task]:[])].filter(t=>t.processing);
      const unique:{task?:string;scope?:string;state:string;reason?:string;nextRetryAt?:string;attempt?:number}[]=[...new Map(problems.map(t=>[t.id,{task:t.id,...t.processing!}])).values()];
      // An owner sees only safe aggregate conditions for private care. Do not
      // load its task identifiers, assignments, transcripts or provider bodies.
      if(owner){
        const privateHealth=store.db.prepare(`SELECT DISTINCT CASE
          WHEN json_extract(t.data,'$.processingPause.next')='administrator_review' OR t.state IN ('fault','stop_requested') THEN 'attention_required'
          WHEN json_extract(t.data,'$.resource') IN (SELECT value FROM json_each(?)) THEN 'resource_paused'
          ELSE NULL END AS state
          FROM records AS t INDEXED BY records_unfinished_tasks
          WHERE t.kind='task' AND t.memoir IN (?,?) AND t.state NOT IN ('finished','failed','stopped')
          AND json_extract(t.data,'$.role') IN ('editor','report','reviewer')
          AND (t.memoir!=? OR json_extract(t.data,'$.role')='editor')`).all(JSON.stringify(pausedResources),a.memoir,memoir.data.editor??'',a.memoir);
        for(const p of privateHealth)if(p.state)unique.push({scope:'private_processing',state:String(p.state)});
      }
      // A system failure answer concludes the request, never its active incident.
      if(!pause&&!unique.some(p=>p.state==='attention_required'&&!p.reason)&&store.db.prepare("SELECT 1 FROM records WHERE kind='incident' AND memoir IN (?,?) AND state='active' LIMIT 1").get(a.memoir,owner?memoir.data.editor??'':''))
        unique.push({scope:'processing_incident',state:'attention_required'});
      if(pause)unique.push({scope:'memoir',state:'attention_required'});
      // A recovery whose first retry has also failed is reported while it
      // lasts, in the optional field `recovery`: one safe aggregate for this
      // audience's unfinished work (when it began, the attempt count and the
      // next retry time), with no task, provider detail or cause. It is not a
      // problem: `state` and `problems` stay what they were before the field
      // existed, so a client that ignores it behaves as before. It clears
      // when a request succeeds, and a pause that follows an exhausted
      // recovery replaces it. Work held for an administrator, or on a
      // resource someone switched off, is not being retried: a retry record
      // it retains reports nothing.
      let recovery:VisibleRecovery|null=null;
      if(!pause){
        const retrying=unfinished.filter(r=>!r.held&&!(typeof r.id==='string'&&paused.has(r.id)));
        const runs=(store.db.prepare(`SELECT * FROM records WHERE kind='runner' AND state NOT IN ('finished','failed','stopped')
          AND parent IN (SELECT value FROM json_each(?))`).all(JSON.stringify(retrying.map(r=>r.task))) as any[]).map(r=>storedRow(store.db,r));
        // A run waits for both its own clock and its resource. Keep tasks
        // without a runner too: a catalog failure can precede the first run.
        const shared=new Map<string,ProviderRetry|undefined>();
        const waits=new Map<string,ProviderRetry[]>();
        for(const {task,id} of retrying){
          const clocks:ProviderRetry[]=[];
          if(typeof id==='string'){
            if(!shared.has(id))shared.set(id,engine.resource(id)?.data.providerRetry);
            const retry=shared.get(id);if(retry)clocks.push(retry);
          }
          waits.set(String(task),clocks);
        }
        for(const run of runs)if(run.data.providerBackoff)waits.get(run.parent)!.push(run.data.providerBackoff);
        recovery=visibleRecovery(waits.values(),now);
      }
      const liveness=instance?processorLiveness(instance):{processor:'unobserved' as const};
      // A stopped processor is said plainly: recorded conditions alone would
      // report "no problem" while nothing is being processed at all.
      const processingHealth={state:unique.some(p=>p.state==='attention_required')?'attention_required':unique.some(p=>p.state==='retry_scheduled')?'retry_scheduled':unique.length?'resource_paused':'no_recorded_problem',
        ...liveness,problems:unique,truncated:problemRows.length>50,...(recovery?{recovery}:{}),
        message:(liveness.processor==='stopped'?'The processor is not running on this server: nothing is processed until an administrator starts it. ':'')+
          (pause?pause.message:unique.some(p=>p.state==='attention_required'&&!p.reason)?'Processing needs administrator attention.':unique.some(p=>p.state==='attention_required')?'Previous work ended without an answer and will not retry. Inspect the affected requests and recorded failures.':unique.some(p=>p.state==='retry_scheduled')?'Temporary provider problem; automatic retry is scheduled while the processor is running.':unique.length?'Processing is waiting for an unavailable resource.':
            // No time in the sentence: a client renders `recovery.since` in its own
            // time zone. A stopped processor retries nothing, so it keeps the plain message.
            recovery&&liveness.processor!=='stopped'?RECOVERY_MESSAGE:'No processing problem is recorded for visible work.')};
      // Owner only: sizes of the whole server, which no member needs (#174).
      const storage=owner?{storage:{...storageUsage(store.db.location()??undefined,instance),content:contentUsage(store.db),contentMaintenance:contentMaintenance(store.db)}}:{};
      return {...base,processingHealth,...storage,inbox:inbox(store,a.id,a.memoir),requests,next:rows.length>50?rows[49].cursor:null,workers:workerSummaries,workersTruncated:workers.length>50};
    }
    if(!q.id)fail('monitor_query');
    const id=q.id;
    if(q.view==='request'){
      const r=request(id);
      const items=submittedItems(r.data);
      return {...base,request:{...requestSummary(r),items,reply:r.data.reply}};
    }
    const t=task(id);
    if(submittedWork(t)){
      const summary=taskSummary(t);
      if(q.view==='task')return {...base,task:summary};
      const filter="subject=? AND memoir=? AND type IN (SELECT value FROM json_each(?))";
      const params=[t.id,a.memoir,JSON.stringify(reportEvents)];
      if(q.view==='events'){
        const rows=store.db.prepare(`SELECT seq,type,at FROM events WHERE ${filter} AND seq<? ORDER BY seq DESC LIMIT 51`)
          .all(...params,q.before??Number.MAX_SAFE_INTEGER);
        return {...base,task:summary,raw:false,statusEvents:true,events:rows.slice(0,50),next:rows.length>50?rows[49].seq:null};
      }
      const e=store.db.prepare(`SELECT seq,type,at FROM events WHERE ${filter} AND seq=?`).get(...params,q.event??-1);
      if(!e)fail('unavailable');
      const text=JSON.stringify({action:e.type,at:e.at},null,2);
      return {...base,task:summary,event:{...e,text,offset:0,totalCharacters:text.length,nextOffset:null}};
    }
    if(q.view==='task')return {...base,task:{...taskSummary(t),assignment:t.data.assignment,...(t.data.batch?{batch:t.data.batch}:{}),completion:t.data.completion}};
    if(q.view==='events'){
      // A model message previews its first text, resolved from the content store.
      const preview=(text:unknown)=>typeof text==='string'?[...text].slice(0,600).join(''):null;
      const rows=(store.db.prepare(`SELECT seq,type,at,CASE WHEN type='model_message' THEN data END AS data,CASE WHEN type='model_message' THEN refs END AS refs,
        CASE WHEN type='tool_result' THEN json_extract(data,'$.name') ELSE NULL END AS preview
        FROM events WHERE subject=? AND seq<? ${q.raw?'':"AND type!='model_request'"} ORDER BY seq DESC LIMIT 51`).all(t.id,q.before??Number.MAX_SAFE_INTEGER) as any[])
        .map(({data,refs,...r})=>data===null?r:{...r,preview:preview((resolveJson(store.db,{data,refs}).content??[]).find?.((c:any)=>c?.type==='text')?.text)});
      return {...base,task:{...taskSummary(t),assignment:t.data.assignment,completion:t.data.completion},raw:!!q.raw,events:rows.slice(0,50),next:rows.length>50?rows[49].seq:null};
    }
    if(!q.event)fail('monitor_query');
    const e=store.db.prepare('SELECT * FROM events WHERE subject=? AND seq=?').get(t.id,q.event);
    if(!e)fail('unavailable');
    const text=JSON.stringify(publicTaskEvent(String(e.type),modelInputEvent(store.db,storedRow(store.db,e))),null,2),offset=q.offset??0;
    if(offset>text.length)fail('monitor_query');
    return {...base,task:taskSummary(t),event:{seq:q.event,type:e.type,at:e.at,text:text.slice(offset,offset+16000),offset,totalCharacters:text.length,
      nextOffset:offset+16000<text.length?offset+16000:null}};
  });
}
