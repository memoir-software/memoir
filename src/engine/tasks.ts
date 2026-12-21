import {isDeepStrictEqual} from 'node:util';
import {requireProcessing,memoirAvailability,recordAvailabilityIncident} from '../availability.ts';
/** Internal tasks: creation and dispatch, sessions, handoff and finishing,
 * failure, stop and repair, and inspection. Execution funding lives in funding.ts. */
import {activeMaintenanceWait,maintenanceBlocker,type MaintenanceWait} from '../maintenance-wait.ts';
import {dogfoodStatus} from '../test-feedback.ts';
import {modelInputEvent} from '../model-input.ts';
import {presentText,readerNames} from '../presentation.ts';
import {publicTaskEvent} from '../export-snapshot.ts';
import {mayInspectBatch,reportWorkView,reportTaskStatus} from '../report-evidence.ts';
import {nextDatedReview,type DatedReview} from '../dated-reviews.ts';
import {admissionRefusal} from '../context.ts';
import {failurePlan,requireRunnerCessation} from '../failure-state.ts';
import {overloadRetryPlan} from '../subscription-overload-recovery.ts';
import {streamFaultPlan} from '../stream-fault-recovery.ts';
import {emergencyHalted} from '../availability.ts';
import {taskStopPlan} from '../task-stop-state.ts';
import type {TaskStopConfirmation} from '../task-stop.ts';
import {repairPlan,repairSelection,incidentReleasePlan,stalledReviewPlan,STRANDED_PROTECTION,type RepairSelection} from '../repair-state.ts';
import type {RepairConfirmation} from '../host-repair.ts';
import {Store,row,id,fail,SeriousAlarmError,type SeriousAlarmHold,type RecordRow} from '../store.ts';
import {proseLength,type Page} from '../pages.ts';
import {type Engine,type Context,type Task,type Launch,type EditorCycle,internal,terminal,nonempty,requireExecutableRole} from './core.ts';
import type {Batch} from './batches.ts';
import {pauseHolds,nextProviderRetry} from '../provider-retry.ts';
import {waitLimits} from '../batch-wait.ts';
import {batchProgress,handlingStatus} from '../batch-progress.ts';
import {changedParagraphsLimit} from '../paragraph-diff.ts';
import {resolveJson,storedRow} from '../content.ts';
type TaskInspection=Pick<Task,'role'|'outcome'>&Partial<Omit<Task,'failure'|'processingPause'>>&{
  id:string;state:string;parent:string|null;view?:'status';assignmentRecord?:string;
  failure?:Pick<NonNullable<Task['failure']>,'kind'|'at'>&{record?:string};
  processingPause?:Pick<NonNullable<Task['processingPause']>,'next'>&Partial<NonNullable<Task['processingPause']>>;
  events?:{seq:number;type:string;at:string;data:any}[];reviewFeedback?:any;publications?:string[];
  morePublications?:{operation:string;arguments:{task:string;type?:string}};
};
export class Tasks {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  inspectionAccess(s:RecordRow<Context>,t:RecordRow<Task>){
    if(!['report','editor','reviewer'].includes(t.data.role)||!this.core.allowed(s,t.memoir))fail('unavailable');
    if(s.data.role==='external'&&t.data.role!=='editor'){
      const view=reportWorkView(t,id=>this.store.get(id),this.core.reportAudience(s,t.memoir));
      if(view==='unavailable')fail('unavailable');
      if(view==='status')return view;
    }
    const task=t.id;
    if(s.data.role==='reviewer'){this.core.ready(s);if(s.data.task!==task&&(!['report'].includes(t.data.role)||task===this.owned(s).parent||!this.core.allowed(s,t.memoir)))fail('unavailable');}
    if(s.data.role==='report'&&(!['report','reviewer'].includes(t.data.role)||!this.core.allowed(s,t.memoir)))fail('unavailable');
    if(t.actor!==s.actor&&!(t.data.role!=='external'&&t.data.role!=='editor'&&this.core.allowed(s,t.memoir))&&!this.editorOwner(s,t))fail('unavailable');
    const handlesWork=s.data.task===task||!!t.parent&&s.data.task===t.parent;
    return t.data.restrictedIntake&&!handlesWork?'status':'working';
  }
  /** The owner acting as editor inspects the background editor's own tasks
   * on its memoir; that private parent stays restricted from everyone else. */
  private editorOwner(s:RecordRow<Context>,t:RecordRow<Task>) {
    if(t.data.role!=='editor'||s.data.role!=='external'||s.memoir!==this.core.budgetMemoir(t.memoir)||this.store.get(s.actor)?.data.owner!==true)return false;
    const owners=this.store.list('account',{memoir:s.memoir}).filter(a=>a.data.owner);
    return owners.length===1&&owners[0].state==='active'&&owners[0].id===s.actor;
  }
  history(token:string,task:string,after=0,limit=20,type?:string){
    const s=this.core.session(token);this.core.ready(s);const t=this.core.record<Task>(task,'task');if(this.inspectionAccess(s,t)!=='working')fail('unavailable');
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('history_window');
    const rows=this.store.db.prepare(`SELECT seq,type,at,CASE WHEN type IN ('alarm','failed','inference_failure') THEN NULL ELSE length(data) END AS storedCharacters,
      CASE WHEN type IN ('alarm','failed','inference_failure') THEN NULL ELSE refs END AS refs,data FROM events WHERE subject=? AND seq>?${type?' AND type=?':''} ORDER BY seq LIMIT ?`).all(task,after,...(type?[type]:[]),limit+1);
    // The size of the event as written: text kept once in the content store counts in full.
    const events=rows.slice(0,limit).map(({refs,data,...r})=>refs===null?r:{...r,storedCharacters:[...JSON.stringify(resolveJson(this.store.db,{data,refs}))].length});
    // Every type this task recorded, so a guessed filter that matches nothing
    // is visibly not proof of absence (#361).
    const eventTypes=Object.fromEntries(this.store.db.prepare('SELECT type,count(*) AS n FROM events WHERE subject=? GROUP BY type ORDER BY type').all(task).map(r=>[r.type,Number(r.n)]));
    return {task,events,next:rows.length>limit?events.at(-1)!.seq:null,eventTypes,...(type?{typeFilter:{type,taskEvents:eventTypes[type as string]??0}}:{}),reading:'event_metadata_only',operation:'task_history_event'};
  }
  /** One event as JSON text, its pages and memoirs named for this reader
   * (`labels` for an outside reader) before it is cut into parts. */
  historyEvent(token:string,task:string,event:number,offset=0,limit=8000,labels?:Record<string,string>){
    const s=this.core.session(token);this.core.ready(s);const t=this.core.record<Task>(task,'task');if(this.inspectionAccess(s,t)!=='working')fail('unavailable');
    if(!Number.isSafeInteger(event)||event<1||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>16000)fail('history_window');
    const record=this.store.db.prepare('SELECT * FROM events WHERE subject=? AND seq=?').get(task,event);if(!record)fail('unavailable');
    // Names enter JSON text, so they are escaped as JSON string content.
    const names=readerNames(this.core,s,labels,t.memoir),escaped=(name:string|undefined)=>name&&JSON.stringify(name).slice(1,-1);
    const text=presentText(JSON.stringify(publicTaskEvent(record.type as string,modelInputEvent(this.store.db,storedRow(this.store.db,record)))),{page:id=>escaped(names.page(id)),memoir:id=>escaped(names.memoir(id))});
    if(offset>text.length)fail('history_window');const chunk=text.slice(offset,offset+limit),end=offset+chunk.length;
    return {task,event,type:record.type,at:record.at,offset,totalCharacters:text.length,text:chunk,nextOffset:end<text.length?end:null,offsetUnits:'UTF-16 code units',format:'JSON text'};
  }
  inspect(token:string,task:string,includeEvents=true):TaskInspection {
    const s=this.core.session(token);if(includeEvents)this.core.ready(s);
    const t=this.core.record<Task>(task,'task');
    if(this.inspectionAccess(s,t)==='status') {
      const publications=this.publicationIds(task);
      return {...reportTaskStatus(t),publications:publications.slice(0,20),
        ...(publications.length>20&&t.data.batch?{morePublications:{operation:'task_inspect',arguments:{task:t.data.batch}}}:{}),view:'status' as const};
    }
    const events=includeEvents?this.store.db.prepare('SELECT * FROM events WHERE subject=? ORDER BY seq').all(task).map((e:any)=>({seq:e.seq,type:e.type,at:e.at,data:publicTaskEvent(e.type,modelInputEvent(this.store.db,storedRow(this.store.db,e)))} as any)):undefined;
    if(s.data.task&&terminal(t.state)) {
      const result=this.store.list('child-result',{parent:s.data.task,state:'pending'}).find(r=>r.data.child===task);
      if(result&&result.state==='pending'){result.state='delivered';this.store.put(result);}
    }
    if(terminal(t.state))for(const result of this.store.list('child-result',{actor:s.actor,parent:'',state:'pending'}).filter(r=>r.data.child===task)){result.state='delivered';this.store.put(result);}
    const reviewFeedback=this.reviewFeedback(t);
    // Automatic recovery is ordinary processing, not public attention.
    const {processingPause,assignmentSource,...data}=t.data,pause=processingPause?.next==='administrator_review'?{processingPause}:{};
    return {id:task,state:t.state,...data,...(assignmentSource?{assignmentRecord:assignmentSource}:{}),...pause,parent:t.parent||null,...(reviewFeedback?{reviewFeedback}:{}),events};
  }
  private reviewFeedback(t:RecordRow<Task>,stage?:RecordRow){
    const verdict=t.data.role==='reviewer'&&t.data.stage?this.store.get(`verdict:${t.id}:${t.data.stage}`)?.data:undefined;
    // A successful approval can authorize commit while the reviewer waits for dependency changes.
    if(!verdict)return;
    const reviewRound=(stage??this.store.get(t.data.stage!))?.data.reviewRound??1;
    return {...verdict,reviewRound,lastReview:reviewRound===2,commitEligible:!!verdict.approved&&['finished','approved'].includes(t.state)&&t.data.outcome==='success'};
  }
  /** Inside publication, deliver a short terminal result only for an approval
   * already admitted to this editor session. The same child can review another
   * stage. Neither an earlier session nor the reviewer's verdict proves receipt. */
  publishedReviewResult(s:RecordRow<Context>,review:RecordRow){
    if(s.data.role!=='editor'||!s.data.task||review.state!=='published'||review.data.finalJudgment||review.data.reviewers?.length!==1)return;
    const task=review.data.reviewers[0],t=this.core.record<Task>(task,'task');
    if(t.state!=='finished'||t.parent!==s.data.task||t.actor!==s.actor||t.data.role!=='reviewer'||t.data.stage!==review.id||
       t.data.outcome!=='success'||!t.data.completion||t.data.failure||t.data.stopCause||t.data.processingPause)return;
    const pending=this.store.list('child-result',{parent:t.parent,actor:s.actor,state:'pending'}).find(r=>r.data.child===task);
    if(!pending||pending.data.state!=='finished'||pending.data.outcome!=='success')return;
    // The worker retains each admitted tool response with its instructions.
    // Search only this session's receipts and expand only the matching result.
    const db=this.store.db,raw=db.prepare(`SELECT input,output,refs FROM receipts WHERE actor=?
      AND json_extract(input,'$[1].task')=? AND json_extract(output,'$.reviewFeedback.review')=?
      ORDER BY rowid DESC LIMIT 1`).get('instruction-delivery:'+s.data.tokenHash,task,review.id);
    if(!raw)return;
    const [name,args]=resolveJson(db,raw,'input'),seen=resolveJson(db,raw,'output');
    if(!['task_wait','task_inspect'].includes(name)||args.archive||seen.remote||seen.state!=='approved'||
       seen.id!==task||seen.parent!==t.parent||seen.role!=='reviewer'||seen.outcome!==t.data.outcome||
       seen.completion!==t.data.completion||!seen.reviewFeedback?.commitEligible||
       !isDeepStrictEqual(seen.reviewFeedback,this.reviewFeedback(t,review)))return;
    pending.state='delivered';this.store.put(pending);
    return {task,state:t.state,outcome:t.data.outcome,unchanged:true,resultDelivery:{status:pending.state,recipientTask:t.parent}};
  }
  private publicationIds(task:string){
    return this.store.db.prepare("SELECT id FROM records WHERE kind='publication' AND parent=? ORDER BY id LIMIT 21").all(task).map(row=>row.id as string);
  }
  /** Worker result view; full working state remains an explicit inspection. */
  inspectResult(token:string,task:string,full=false) {
    const result=this.inspect(token,task,false),s=this.core.session(token);
    // Fetch identifiers only, never publication candidates or retained inputs.
    const publications=result.publications??this.publicationIds(task);
    const childResult=this.store.db.prepare("SELECT state FROM records WHERE kind='child-result' AND parent=? AND actor=? AND state!='superseded' AND json_extract(data,'$.child')=?").get(s.data.task??'',s.actor,task);
    const {id,state,role,parent,outcome,completion,failure,processingPause,stopCause,reviewFeedback}=result;
    const waitingForMaintenance=this.waitingForMaintenance(task);
    return {...(full||result.view==='status'?result:{id,state,role,parent,outcome,completion,failure,processingPause,stopCause,reviewFeedback}),
      ...(waitingForMaintenance?{waitingForMaintenance}:{}),
      publications:publications.slice(0,20),
      ...(publications.length>20?{morePublications:{operation:'task_history',arguments:{task,type:'publication'}}}:{}),
      ...(state==='approved'&&role==='reviewer'&&s.data.role==='editor'&&parent===s.data.task?{
        afterPublication:'Check reviewerResult at publication_commit for final delivery. Use task_wait for reviewer results still listed in closing.'
      }:{}),
      ...(childResult?{resultDelivery:{status:childResult.state,recipientTask:s.data.task}}:{}),
      // An optional follow-up, not something this call requested (#531).
      ...(!full&&result.view!=='status'?{moreDetails:{operation:'task_inspect',arguments:{task,full:true},adds:'assignment, scratchpad, handoff and funding'}}:{})};
  }
  /** Handling task, progress, verdict and publications of a batch in this
   * memoir, as its sender's view records them; no items or reply text. An
   * assignment can name a batch where a task is expected (#764). */
  batchHandling(token:string,batch:string) {
    const s=this.core.session(token),b=this.core.record<Batch>(batch,'batch');
    if(!this.core.allowed(s,b.memoir)||s.data.role==='external'&&!mayInspectBatch(this.core.reportAudience(s,b.memoir),b))fail('unavailable');
    const handling=handlingStatus(this.core,b,this.core.now()).task;
    if(handling)this.inspectionAccess(s,handling as RecordRow<Task>);
    return {batch:b.id,kind:b.data.kind,sent:b.data.sent,...(handling?{task:handling.id}:{}),...batchProgress(this.core,b,this.core.now(),s.data.role==='external')};
  }
  create(account:string,memoir:string,input:Launch,resource:string) {
    requireExecutableRole(input.role);
    this.core.integrityGate();
    if(this.core.processingPaused)fail('resource_pause');
    if(!input.parent){
      const configured=this.core.internalExecution.get(memoir);if(configured)({resource}=configured);
    }
    nonempty(input.assignment);
    const role=input.role,parent=input.parent?this.core.record<Task>(input.parent,'task'):undefined;
    if(parent) {
      const stage=input.stage?this.store.get(input.stage):undefined;
      const publicationReviewer=role==='reviewer'&&stage?.kind==='review'&&stage.memoir===parent.memoir&&
        !!stage.data.reviewScope&&this.store.get<Context>(stage.data.session)?.data.task===parent.id;
      if(terminal(parent.state))fail('child_authority');
      if(!publicationReviewer||memoir!==parent.memoir)fail('child_authority');
    }
    this.core.funding.requireAvailable(memoir);
    const task=id('task');
    // A batch is assigned once; its lane account answers it.
    let restrictedIntake=parent?.data.restrictedIntake;
    if(input.batch){
      const p=this.core.record<Batch>(input.batch,'batch');
      if(p.memoir!==memoir||p.state!=='pending'||p.data.task||account!==`report:${memoir}`||role!==account.split(':')[0])fail('batch_unavailable');
      restrictedIntake=p.data.restrictedIntake;
      p.data.task=task;this.store.put(p);
    }
    const required=[...(input.required??[])];
    if(this.core.internalExecution.get(memoir)?.testMode&&!required.includes('sys_testing'))required.push('sys_testing');
    const destination=this.core.memoir(memoir).data;
    if(role==='report'&&destination.kind==='editor')required.unshift('sys_editor-memory-writing');
    this.store.put(row<Task>('task',task,memoir,{accountingBasis:this.store.get(`budget:${this.core.budgetMemoir(memoir)}`)?.data.accountingBasis??'legacy-configured-units',assignment:input.assignment,role,required,...(restrictedIntake?{restrictedIntake:true as const}:{}),...(input.batch?{batch:input.batch}:{}),spent:0,activeSession:null,scratchpad:'',handoff:'',outcome:null,completion:null,owner:account,resource,created:this.core.now()},account,parent?.id??'','pending'));
    this.core.event(memoir,account,role!=='editor'?'memoir':'private',task,'task_launched',{assignment:input.assignment,role,required,batch:input.batch??null,parent:parent?.id??null});
    return {task,status:'pending'};
  }
  /** One scribe task for one sent batch: its whole handling, across
   * sessions. The dispatcher launches each pending batch once, first in,
   * first out; a released task or execution failure never makes it eligible again. */
  launchBatch(batch:string,key:string){
    return this.store.effect('dispatcher',key,['batch',batch],()=>{this.core.integrityGate();return this.batchTask(batch);});
  }
  private batchTask(batch:string){
    const p=this.core.record<Batch>(batch,'batch'),role='report',account=`${role}:${p.memoir}`;
    if(!this.store.get(account))this.store.put(row('account',account,p.memoir,{name:role,owner:false}));
    const launched=this.create(account,p.memoir,{role,batch,assignment:'Handle the complete session report: integrate supported memories, repair reported problems, and record useful reader experience with curation_issue, including positive feedback and repaired friction. Read every item with batch_read before composing one coherent publication. Confirm every item and finish with one reply. Continue drafts in this same task across sessions; publish at most once for the entire task.'},'simulation');
    this.store.put(row('report-dispatch',`report-dispatch:${launched.task}`,p.memoir,{batch},account,launched.task));
    return launched;
  }
  /** Private host view: one indexed next deadline; no writes or page scan. */
  datedReviewStatus(memoir:string) {
    this.core.memoir(memoir);if(memoir==='system')fail('system_immutable');
    const work=nextDatedReview(this.store,memoir);
    return work?{review:work.id,date:work.data.date,notBefore:`${work.data.date}T00:00:00.000Z`}:{review:null};
  }
  /** Atomic allocation and claim; repeated receipts return the same task. */
  launchDatedReview(memoir:string,key:string) {
    if(!key)fail('operation_key_required');
    const args=['dated-review',memoir],prior=this.store.receipt('dated-dispatcher',key);
    if(prior){if(prior.input!==JSON.stringify(args))fail('operation_key_reused');return prior.output as {task:string|null;status:string};}
    const status=this.datedReviewStatus(memoir);
    if(!status.review||Date.parse(status.notBefore!)>Date.parse(this.core.now()))return {task:null,status:'not_due'};
    return this.store.effect('dated-dispatcher',key,args,()=>{
      this.core.integrityGate();
      requireProcessing(this.store,memoir);
      const work=nextDatedReview(this.store,memoir);
      if(!work||Date.parse(`${work.data.date}T00:00:00.000Z`)>Date.parse(this.core.now()))return {task:null,status:'not_due'};
      const account=`report:${memoir}`;
      if(!this.store.get(account))this.store.put(row('account',account,memoir,{name:'report',owner:false}));
      const launched=this.create(account,memoir,{role:'report',required:['sys_dated-review'],assignment:`Review dated memory care due ${work.data.date} for tag ${work.data.tag}, on the page ${JSON.stringify(this.store.get(work.data.page)?.data.title??'')}. Inspect dated_review for its current location and read current relevant memory and retained evidence under normal preparation. Align the passage with what is then known, preserving useful history and uncertainty. A no-change or inability result is valid when explained. This task performs internal memory care only. Return its result through task_finish; it has no original message to answer.`},'simulation');
      const task=this.core.record<Task>(launched.task,'task');task.data.datedReview=work.id;this.store.put(task);
      work.state='assigned';work.data.task=task.id;this.store.put(work);
      this.core.event(memoir,account,'memoir',task.id,'dated_review_dispatched',{review:work.id,tag:work.data.tag,date:work.data.date});
      return launched;
    });
  }
  private datedReviewData(t:RecordRow<Task>){
    if(!t.data.datedReview)fail('no_dated_review');
    const work=this.core.record<DatedReview>(t.data.datedReview,'dated-review'),tag=this.core.record(work.data.tag,'dated-tag');
    return {review:work.id,assigned:{...work.data},current:{present:tag.state==='active',page:this.core.pageSpelling(t.memoir,tag.data.page),date:tag.data.date,review:tag.data.current,offset:tag.data.offset},readingCredit:false};
  }
  datedReviewRead(token:string){
    const s=this.core.session(token);this.core.ready(s,false);const t=this.owned(s);
    return this.datedReviewData(t);
  }
  start(task:string,context:string,key:string) {
    return this.store.effect('runner',key,['start',task,context],()=>{
      const t=this.core.record<Task>(task,'task');
      if(t.state!=='pending'||t.data.activeSession)fail('task_not_pending');this.core.funding.checkTaskResources(t.id);
      const maintenance=activeMaintenanceWait(this.store,t);
      if(maintenance)fail('maintenance_waiting',{maintenance});
      delete t.data.maintenanceWait;
      const admission=this.core.contexts.newSession(t.actor,t.memoir,t.data.role,t.id,context);
      t.data.activeSession=admission.session;
      t.state='running';this.store.put(t);
      return {...admission,assignment:t.data.assignment,required:t.data.required,scratchpad:t.data.scratchpad,handoff:t.data.handoff,
        ...(t.data.role==='report'?{unfinishedWriting:this.unfinishedWriting(this.core.record<Context>(admission.session,'session'))}:{}),
        ...(t.data.role==='editor'?{editor:this.core.editor.opening(t.id)}:{}),

        ...(t.data.stage?{stage:t.data.stage}:{}),
        ...(t.data.datedReview?{datedReview:this.datedReviewData(t)}:{}),
        unfinishedChildren:this.store.list<Task>('task',{parent:t.id}).filter(c=>!terminal(c.state)).map(c=>c.id)};
    });
  }
  owned(s:RecordRow<Context>):RecordRow<Task> {
    if(!s.data.task)fail('task_required');const t=this.core.record<Task>(s.data.task,'task');
    if(t.data.activeSession!==s.id||terminal(t.state))fail('task_not_running');return t;
  }
  scratchpad(token:string,text:string,key:string) {
    const s=this.core.session(token);return this.store.effect(s.id,key,['scratchpad',text],()=>{
      if(text.length>16000)fail('scratchpad_limit');const t=this.owned(s);t.data.scratchpad=text;this.store.put(t);
      this.core.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',t.id,'scratchpad',{text});return {saved:true};
    });
  }
  /** Memory and report writing closes at publication, or at finish when
   * nothing is drafted: a no-change finish needs no empty commit (#808).
   * The finish's own transaction keeps the close only if the finish lands. */
  private closeWriting(s:RecordRow<Context>) {
    if(s.data.closedWriting)return;
    const activeDrafts=this.activeDrafts(s);
    if(activeDrafts.length)fail('writing_unfinished',JSON.stringify({error:'writing_unfinished',closedWriting:false,activeDrafts,requiredOperations:['publication_review','publication_commit'],closing:this.closingSteps(s),help:{operation:'read',arguments:{page:'sys_publish'}}}));
    s.data.closedWriting=true;this.store.put(s);
  }
  private activeDrafts(s:RecordRow<Context>) {return [...this.store.list('draft',{actor:this.core.draftOwner(s),state:'active'}),...this.core.companions.drafts(s)].map(d=>d.parent);}
  /** The required closing steps an ordinary scribe or editor
   * session has left, in order. Results and closing refusals return it so the
   * writer sees what remains instead of discovering each gate by refusal
   * (#133, #462). Lists are bounded: count gives the total, ids the first 20. */
  closingSteps(s:RecordRow<Context>) {
    if(!['report','editor'].includes(s.data.role))return undefined;
    const t=this.owned(s),steps:{step:string;operation:string;items?:number[];count?:number;ids?:string[];prose?:number}[]=[];
    const listed=(ids:string[])=>({count:ids.length,ids:ids.slice(0,20)});
    if(s.data.role==='report')steps.push({step:'Reflect on the writing and organization of every page you read along your path. Retain meaningful self-discovered observations not already recorded, even beyond the supplied items; if none, say so in your completion.',operation:this.core.batches.sessionReport(t.id)?'curation_issue':'task_finish'});
    else steps.push({step:'Reflect on every ordinary and private page you read along your path. Repair within assigned work; contribute unrelated audience-safe observations to the affected memoir explicitly. An ordinary-page concern kept only in private editor memory does not reach its issue records.',operation:'contribute'});
    if(s.data.role==='report'){
      if(!s.data.closedWriting&&this.activeDrafts(s).length)steps.push({step:'Review and commit page writing.',operation:'publication_commit'});
      const p=t.data.batch?this.core.record<Batch>(t.data.batch,'batch'):undefined,items=p?this.core.batches.unconfirmed(p):[];
      if(items.length)steps.push({step:'Confirm each contribution with its actual result and any unsupported claims.',operation:'item_confirm',items});
    }
    if(this.core.structuralWriter(s)){
      const open=[...new Set(['draft','retire-draft','freeze'].flatMap(kind=>this.store.list(kind,{actor:t.id,state:'active'}).map(d=>d.parent)))];
      if(open.length)steps.push({step:'Commit or abandon the open stage: no draft or protection may remain at finish.',operation:'publication_commit',...listed(open)});
    }
    if(s.data.role==='editor'){
      const cycle=this.core.record<EditorCycle>(`cycle:${t.id}`,'editor-cycle');
      const unread=cycle.data.incoming.filter(id=>!cycle.data.delivered.includes(id));
      if(unread.length)steps.push({step:'Open each remaining assigned message.',operation:'editor_message_read',...listed(unread)});
      const owed=cycle.data.incoming.filter(id=>{const m=this.core.record(id,'message');return m.data.claim===t.id&&m.data.replyRequired===true&&m.state!=='replied';});
      if(owed.length)steps.push({step:'Conclude each message that needs a reply.',operation:'editor_conclude',...listed(owed)});
      const work=cycle.data.editorWork;
      if(work?.kind==='size'&&work.page&&!this.core.editor.sizeSatisfied(work)){const target=this.store.get<Page>(work.page),prose=target?.state==='active'?proseLength(target.data.body):0;steps.push({step:`A successful finish requires the assigned target at most ${work.maximum??4000} prose characters. Split by subject; never make sentences denser to fit.`,operation:'publication_commit',...listed([work.page]),prose});}
      if(work&&!work.considered)steps.push({step:'Read the assigned issues and their available evidence, then record consideration. Unconsidered work remains eligible after this task.',operation:'editor_consider'});
      steps.push({step:'Save conclusions, reasons and reopening conditions in shared editor memory. Report anything that made that memory difficult to use.',operation:'contribute'});
      const saving=this.editorSavingState(s);
      if(saving.unsent)steps.push({step:'Send your unsent memory items.',operation:'send',count:saving.unsent});
      const batches=[...new Set([...saving.unfinished,...saving.failed.filter(id=>!saving.received.includes(id)),...saving.unread])];
      if(batches.length)steps.push({step:'Wait for each memory batch you sent to be saved and receive its reply.',operation:'wait',...listed(batches)});
      const missed=saving.failed.filter(id=>saving.received.includes(id));
      if(missed.length)steps.push({step:'A memory batch whose reply you received was not saved in full. Check the current pages, add what is missing again as memory items with its support, send them and wait for that batch.',operation:'contribute',...listed(missed)});
      if(saving.omitted.length)steps.push({step:'A memory batch was saved except for claims its scribe left out on purpose; its reply lists them. Add again, with the support asked for, each claim later editors still need, and send; or accept the omissions of that batch with your reason.',operation:'omissions_accept',...listed(saving.omitted)});
    }
    const running=this.store.list<Task>('task',{parent:t.id}).filter(c=>!terminal(c.state)).map(c=>c.id);
    if(running.length)steps.push({step:'Wait for each reviewer task to end.',operation:'task_wait',...listed(running)});
    if(s.data.role==='editor'){
      const results=this.store.list('child-result',{parent:t.id,state:'pending'}).map(r=>r.data.child as string);
      if(results.length)steps.push({step:'Receive each unread final result with task_wait or task_inspect. An earlier verdict can change or belong to a different review token.',operation:'task_wait',...listed(results)});
    }
    // Reader reflection above is advice, not an issue quota or completion gate.
    if(this.reflectionMissing(s))steps.push({step:'Add your test-mode reflection to your unsent items as a feedback item.',operation:'feedback'});
    const unsent=s.data.role==='editor'?0:this.core.unsent.items(s).length;
    if(unsent)steps.push({step:'Check your unsent items; remove anything unwanted.',operation:'unsent',count:unsent});
    steps.push({step:'Finish against the assignment with the actual result, or hand off remaining work; both send your unsent items. An unchanged page was not repaired; an accepted item was not saved.',operation:'task_finish'});
    return steps;
  }
  /** In test mode a context ends only after its reflection: sent, or unsent in its unsent items. */
  private reflectionMissing(s:RecordRow<Context>) {
    const testing=dogfoodStatus(this.core,s.id);
    return testing.enabled&&!testing.reflected&&!this.core.unsent.items(s).some(m=>m.kind==='feedback');
  }
  private savingBarrier(s:RecordRow<Context>,handoff=false) {
    if(s.data.role==='editor')return this.editorSaving(s);
    if(handoff&&s.data.role==='report')return;
    if(s.data.role==='report')this.closeWriting(s);
  }
  /** An editor session ends only once its new knowledge is saved (Editor:
   * saving barrier): no memory item unsent, and every memory batch its task
   * sent answered, saved and its reply received with wait. A batch not
   * fully saved still blocks until a later batch to the same memory, sent
   * after its reply was received, carries what was missing. Claims a scribe
   * deliberately left out of a batch it otherwise saved block until the
   * editor resends them or accepts that batch's omissions with its reason. */
  private editorSaving(s:RecordRow<Context>) {
    const state=this.editorSavingState(s);
    if(state.unsent)fail('editor_saving_unsent',{operation:'send'});
    if(state.unfinished.length)fail('editor_saving_unfinished',{batches:state.unfinished,operation:'wait'});
    if(state.failed.length)fail('editor_saving_failed',{batches:state.failed,operation:state.failed.every(id=>state.received.includes(id))?'contribute':'wait'});
    if(state.unread.length)fail('editor_saving_result_unread',{batches:state.unread,operation:'wait'});
    if(state.omitted.length)fail('editor_saving_omitted',{batches:state.omitted,operation:'omissions_accept'});
  }
  /** What the saving barrier still waits for: unsent memory items, then sent
   * memory batches unfinished, failed and unreplaced, with replies unread, or
   * received with deliberate omissions neither resent nor accepted. */
  private editorSavingState(s:RecordRow<Context>) {
    const unsent=this.store.list<import('./messages.ts').UnsentList>('unsent_items',{parent:s.id}).filter(box=>this.core.memoir(box.memoir).data.kind==='editor').flatMap(box=>box.data.items).filter(m=>m.kind==='report').length;
    const sent=this.store.list('session',{parent:s.data.task!}).flatMap(x=>this.store.list<Batch>('batch',{parent:x.id})).filter(p=>this.core.memoir(p.memoir).data.kind==='editor');
    const unfinished=sent.filter(p=>p.state==='pending').map(p=>p.id);
    const deliberate=(p:RecordRow<Batch>)=>this.core.batches.omissions(p).length>0;
    const saved=(p:RecordRow<Batch>)=>p.data.reply?.outcome==='success'&&!p.data.reply.failed&&p.data.items.every(i=>p.data.confirmations[i.item]&&p.data.confirmations[i.item].result!=='not_saved'&&!p.data.confirmations[i.item].omitted.length);
    const replaced=(p:RecordRow<Batch>)=>!!p.data.received&&sent.some(q=>q.memoir===p.memoir&&q.data.sent>p.data.received!);
    const failed=sent.filter(p=>p.state!=='pending'&&!saved(p)&&!deliberate(p)&&!replaced(p)).map(p=>p.id);
    const unread=sent.filter(p=>p.state!=='pending'&&!p.data.received).map(p=>p.id);
    const omitted=sent.filter(p=>!!p.data.received&&deliberate(p)&&!p.data.omissionsAccepted&&!replaced(p)).map(p=>p.id);
    const received=sent.filter(p=>!!p.data.received).map(p=>p.id);
    return {unsent,unfinished,failed,unread,omitted,received};
  }
  handoff(token:string,text:string,key:string,waitForMaintenance?:MaintenanceWait|MaintenanceWait[]) {
    const s=this.core.session(token,false);return this.store.effect(s.id,key,waitForMaintenance?['handoff',text,waitForMaintenance]:['handoff',text],()=>{
      this.core.session(token);
      this.core.ready(s,s.data.role!=='report');nonempty(text);if(text.length>4000)fail('handoff_limit');this.savingBarrier(s,true);
      if(this.reflectionMissing(s))fail('test_final_reflection_missing',{operation:'feedback',help:'sys_testing'});
      if(this.core.structuralWriter(s)&&!this.owned(s).data.scratchpad.trim())fail('reorganization_plan_required');
      const t=this.owned(s);
      if(waitForMaintenance){
        // Every protection now blocking this context (#765); a reorganization
        // may not wait into a cycle of waits on its own protection.
        const waits=[waitForMaintenance].flat();
        if(!(s.data.role==='report'||this.core.structuralWriter(s))||!waits.length||waits.length>100)fail('unavailable');
        t.data.maintenanceWait=waits.map(wait=>{
          const page=this.store.get(this.core.readTarget(s,wait.page));
          if(page?.kind!=='page'||page.memoir!==s.memoir)fail('unavailable');
          this.core.requireRead(s,page.id,this.core.preparation(s,page.id));
          const blocker=maintenanceBlocker(this.store,page.id,t.id);
          if(!blocker||blocker.task!==wait.task||blocker.revision!==wait.revision)
            fail('maintenance_changed',{page:page.id,message:'That protection changed; the handoff did not occur. Continue from current memory or hand off remaining work without this wait.'});
          this.refuseWaitCycle(t.id,blocker.task);
          return {page:page.id,task:blocker.task,revision:blocker.revision};
        });
      }
      if(s.data.role==='report'){
        // Explicit same-task adoption only: retain the existing namespace. No
        // history, credit or review token is moved.
        t.data.draftOwner??=s.id;
        this.core.event(s.memoir,s.actor,'memoir',t.id,'writing_continued',{session:s.id,draftOwner:t.data.draftOwner,publication:false,replies:false});
      }
      const sent=this.core.unsent.sendInternal(s);
      t.data.handoff=text;t.data.activeSession=null;t.state=t.state==='waiting_revision'?'waiting_revision':'pending';s.state='handed_off';
      for(const run of this.store.list('runner',{parent:t.id,state:'waiting_revision'})){run.state='pending';this.store.put(run);}
      this.store.put(t);this.store.put(s);this.core.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',t.id,'handoff',{session:s.id,text,...(t.data.maintenanceWait?{maintenanceWait:t.data.maintenanceWait}:{})});return {task:t.id,status:t.state,...(sent?{sent}:{}),...(t.data.maintenanceWait?{waitingForMaintenance:activeMaintenanceWait(this.store,t)}:{})};
    });
  }
  /** What a task answers for its sender: its batch. */
  private answered(t:RecordRow<Task>):RecordRow[] {
    return t.data.batch?[this.core.record(t.data.batch,'batch')]:[];
  }
  private clearInferenceAttention(t:RecordRow<Task>) {
    delete t.data.processingPause;
    for(const run of this.store.list('runner',{parent:t.id}))if(run.data.inferenceAttention){delete run.data.inferenceAttention;run.data.pauseReason=null;this.store.put(run);}
    for(const m of this.answered(t))if(m.data.processingPause?.task===t.id){delete m.data.processingPause;this.store.put(m);}
  }
  settle(t:RecordRow<Task>) {
    this.core.funding.releaseTask(t.id);
    this.clearInferenceAttention(t);
    this.store.put(t); // Publish terminal state before routing descendant responsibility.
    for(const child of this.store.list<Task>('task',{parent:t.id,state:'approved'}))this.releaseApproved(child.id);
    for(const state of ['waiting_revision','paused'])for(const run of this.store.list('runner',{parent:t.id,state})){
      run.state=t.state;this.store.put(run);
    }
    if(['failed','stopped'].includes(t.state)) {
      const inherited=this.store.list('child-result',{parent:t.id}).map(r=>this.core.record<Task>(r.data.child,'task'));
      const children=this.store.list<Task>('task',{parent:t.id}).filter(c=>!terminal(c.state));
      for(const child of new Map([...inherited,...children].map(c=>[c.id,c])).values())this.routeChildResult(child);
    }
    if(t.data.role==='editor'&&['failed','stopped'].includes(t.state)) {
      const cycle=this.store.get<EditorCycle>(`cycle:${t.id}`);
      if(cycle&&t.state==='failed')this.store.put(row('editor-recovery',`editor-recovery:${t.id}`,t.memoir,{task:t.id,from:cycle.data.from,fromSeq:cycle.data.fromSeq},t.actor,'','pending'));
      for(const r of this.store.list('editor-recovery',{parent:t.id})){r.parent='';r.state='pending';this.store.put(r);}
      for(const work of this.store.list('maintenance',{memoir:t.memoir})) {
        if(work.data.editorTask===t.id){delete work.data.editorTask;work.actor='';this.store.put(work);}
      }
    }
    if(t.data.datedReview){const work=this.core.record<DatedReview>(t.data.datedReview,'dated-review');work.state='finished';work.data.ended=this.core.now();work.data.taskState=t.state;work.data.outcome=t.data.outcome??undefined;this.store.put(work);}
    if(t.data.role==='editor'){
      // The stage abandonment of host repair releases this protection and
      // resolves this incident with it (repair-state.ts).
      if(this.store.list('freeze',{actor:t.id,state:'active'}).length)this.store.put(row('incident',id('incident'),t.memoir,{task:t.id,reason:'Stranded reorganization protection requires host recovery.',cause:STRANDED_PROTECTION,at:this.core.now()},t.actor,t.id));
    }
    // An ended editor returns its unanswered incoming messages to the next one.
    if(t.data.role==='editor')for(const original of this.store.get<EditorCycle>(`cycle:${t.id}`)?.data.incoming??[]){const m=this.core.record(original,'message');if(m.data.claim===t.id){m.data.claim=null;this.store.put(m);}}
    if(t.data.role==='editor')this.core.editor.release(t);
    if(t.data.activeSession){const s=this.core.record(t.data.activeSession,'session');s.state='ended';this.store.put(s);t.data.activeSession=null;}
    this.store.put(t);
    if(t.parent)this.routeChildResult(t);
    else this.core.event(t.memoir,t.data.owner,'private',t.data.owner,'task_result',{task:t.id,state:t.state,outcome:t.data.outcome});
  }
  private routeChildResult(t:RecordRow<Task>) {
    let parent=t.parent,account=t.actor,memoir=t.memoir;
    while(parent){const p=this.core.record<Task>(parent,'task');account=terminal(p.state)?p.data.owner:p.actor;memoir=p.memoir;if(!terminal(p.state))break;parent=p.parent;}
    if(!parent){
      const current=this.store.get(`editor-state:${memoir}`),successor=current?this.core.record<Task>(current.data.task,'task'):undefined;
      if(successor&&successor.actor===account&&!terminal(successor.state))parent=successor.id;
    }
    // Older stores can have both parent and account records for one result.
    // Retain them as superseded; keep one current responsibility per child.
    const previous=this.store.db.prepare("SELECT id FROM records WHERE kind='child-result' AND json_extract(data,'$.child')=?").all(t.id);
    const key=(previous[0]?.id as string|undefined)??`result:${t.id}`;
    for(const r of previous.slice(1)){const old=this.core.record(r.id as string,'child-result');old.state='superseded';old.parent='';this.store.put(old);}
    this.store.put(row('child-result',key,memoir,{child:t.id,state:t.state,outcome:t.data.outcome},account,parent,'pending'));
    this.core.event(memoir,account,'private',parent||account,'child_result',{child:t.id,state:t.state,outcome:t.data.outcome});
  }
  finish(token:string,outcome:'success'|'partial'|'unable',completion:string,key:string) {
    const s=this.core.session(token,false);return this.store.effect(s.id,key,['finish',outcome,completion],()=>{
      this.core.session(token);
      this.core.ready(s,!(outcome!=='success'&&s.data.role==='reviewer'));nonempty(completion);if(completion.length>4000||!['success','partial','unable'].includes(outcome))fail('completion');
      this.savingBarrier(s);const t=this.owned(s);
      if(t.data.batch){
        const items=this.core.batches.unconfirmed(this.core.record<Batch>(t.data.batch,'batch'));
        if(items.length)fail('items_unconfirmed',{items,operation:'item_confirm',closing:this.closingSteps(s)});
      }
      if(this.reflectionMissing(s))fail('test_final_reflection_missing',{operation:'feedback',help:'sys_testing'});
      if(this.core.structuralWriter(s)){
        if(this.store.list('freeze',{actor:t.id,state:'active'}).length||this.store.list('draft',{actor:t.id,state:'active'}).length||this.store.list('retire-draft',{actor:t.id,state:'active'}).length)fail('reorganization_stage_unfinished');
      }
      const verdict=s.data.role==='reviewer'?this.store.get(`verdict:${t.id}:${t.data.stage}`):undefined;
      const lastReview=s.data.role==='reviewer'&&this.store.get(t.data.stage!)?.data.reviewRound===2;
      if(s.data.role==='reviewer'&&outcome==='success'&&!verdict?.data.approved&&!(lastReview&&verdict))fail('review_approval_required');
      // Withdrawing every ordinary draft is a legitimate no-change result.
      // A sleeping correction review must not trap that result behind a child
      // that can only wake when another candidate exists.
      if(s.data.role==='report'&&!this.store.list('draft',{actor:this.core.draftOwner(s),state:'active'}).length&&!this.core.companions.drafts(s).length){
        for(const child of this.store.list<Task>('task',{parent:t.id})){
          if(child.data.role!=='reviewer'||!['waiting_revision','approved'].includes(child.state))continue;
          const review=this.store.get(child.data.stage!);if(review?.state==='active'){review.state='abandoned';this.store.put(review);}
          if(child.state==='approved')this.releaseApproved(child.id);
          else {child.state='stopped';this.settle(child);this.core.event(s.memoir,s.actor,'memoir',child.id,'cessation',{reason:'Writer withdrew all unpublished drafts.',writer:t.id});}
        }
        Object.assign(t.data,this.owned(s).data);delete t.data.publicationReview;
      }
      if(this.store.list<Task>('task',{parent:t.id}).some(c=>!terminal(c.state))||this.store.list('child-result',{parent:t.id,state:'pending'}).some(r=>!terminal(this.core.record(r.data.child,'task').state)))fail('children_unfinished');
      if(t.data.role==='editor'&&this.store.list('child-result',{parent:t.id,state:'pending'}).length)fail('child_results_unread');
      if(t.data.role==='editor')this.core.editor.finishCheck(t,outcome);
      if(s.data.role==='editor') {
        const cycle=this.core.record<EditorCycle>(`cycle:${t.id}`,'editor-cycle');
        const unread=cycle.data.incoming.filter(id=>!cycle.data.delivered.includes(id));
        if(unread.length)fail('editor_messages_unread',JSON.stringify({error:'editor_messages_unread',count:unread.length,operation:'editor_inbox'}));
        if(cycle.data.incoming.some(id=>{const m=this.core.record(id,'message');return m.data.claim===t.id&&m.data.replyRequired===true&&m.state!=='replied';}))fail('original_unanswered');
        if(this.store.list('child-result',{parent:t.id,state:'pending'}).length)fail('child_results_unread');
        for(const input of cycle.data.incoming){const m=this.core.record(input,'message');if(m.data.replyRequired!==true&&(cycle.data.editorWork?.id!==input||cycle.data.editorWork.considered)){m.state='read';this.store.put(m);}}
      }
      // The unsent items go with the finish. A batch's one reply follows only after every barrier above has passed.
      const sent=this.core.unsent.sendInternal(s);
      if(t.data.batch){this.core.batches.answer(t,completion,outcome);}
      // An approving reviewer waits with its context intact until the stage
      // publishes, in case only its dependencies change first (#528).
      const waits=s.data.role==='reviewer'&&outcome==='success'&&verdict?.data.approved&&this.store.get(t.data.stage!)?.state==='active';
      t.data.outcome=outcome;t.data.completion=completion;t.state=waits?'approved':'finished';if(waits)this.store.put(t);else this.settle(t);
      if(t.data.role==='editor')for(const r of this.store.list('editor-recovery',{parent:t.id})){r.state='finished';this.store.put(r);}
      this.core.event(t.memoir,t.actor,internal(t.data.role)&&t.data.role!=='editor'?'memoir':'private',t.id,'completed',{outcome,completion});return {task:t.id,status:t.state,outcome,...(sent?{sent}:{})};
    });
  }
  /** End an approving reviewer's wait for a dependency recheck (#528): its
   * stage published or was abandoned, or its context cannot take a recheck. */
  releaseApproved(task:string) {
    this.store.transaction(()=>{const t=this.core.record<Task>(task,'task');if(t.state!=='approved')return;
      t.state='finished';this.settle(t);this.core.event(t.memoir,t.actor,'memoir',t.id,'approval_wait_ended',{review:t.data.stage});});
    // The next host reconciliation removes this terminal conversation from
    // its selected runtime directory. A task's historical path grants no
    // filesystem authority, and file deletion cannot join this transaction.
  }
  /** An intact session waits for delayed recovery or administrator review. */
  pauseForInference(task:string,run:string,call:string,retry?:{nextRetryAt:string;attempt:number},scope?:'report') {
    const t=this.core.record<Task>(task,'task');
    const pause={task,run,...(scope?{scope}:{}),at:this.core.now(),reason:'inference_attention' as const,next:retry?'automatic_retry' as const:'administrator_review' as const,...(retry?{nextRetryAt:retry.nextRetryAt,attempt:retry.attempt}:{})};
    t.data.processingPause=pause;this.store.put(t);
    for(const m of this.answered(t))if(m.state==='pending'){m.data.processingPause=pause;this.store.put(m);}
    this.core.event(t.memoir,t.actor,t.data.role==='editor'?'private':'memoir',task,'processing_paused',{...pause,call});
    if(retry)return; // Successful automatic recovery is deliberately quiet.
    if(scope!=='report')recordAvailabilityIncident(this.store,{memoir:t.memoir,state:'processing_paused',code:'inference_attention',origin:'inference',task,run,at:this.core.now()});
    // Reuse account-scoped execution notices, including automatic work with no
    // sent contribution. Only safe state/pointers leave the private record.
    const recipients=new Set(this.store.list('account',{memoir:this.core.budgetMemoir(t.memoir)}).filter(a=>a.data.owner).map(a=>a.id));
    if(!t.parent)for(const m of this.answered(t))if(m.state==='pending')recipients.add(m.actor);
    for(const recipient of recipients){
      const key=`attention-notice:${run}:${call}:${recipient}`;if(this.store.get(key))continue;
      this.store.put(row('message',key,this.core.record(recipient,'account').memoir,{kind:'execution-attention',information:scope==='report'?'This report is held for administrator review after an unrecognized provider response. Other reports can continue.':'AI processing is paused for this memoir until an administrator repairs a problem. Reading and sending still work; accepted requests remain queued.',sources:[],reference:null,revision:1,sender:'engine',recipient,claim:null,reply:null,replyRequired:false,task,taskState:t.state,run,at:pause.at},'engine',task,'pending'));
    }
  }
  clearProcessingPause(task:string,run:string) {
    const t=this.core.record<Task>(task,'task');if(t.data.processingPause?.run!==run)return;
    delete t.data.processingPause;this.store.put(t);
    for(const m of this.answered(t))if(m.data.processingPause?.run===run){delete m.data.processingPause;this.store.put(m);}
    this.core.event(t.memoir,t.actor,t.data.role==='editor'?'private':'memoir',task,'processing_continued',{task,run});
  }
  private reportFailure(t:RecordRow<Task>,state:'fault'|'failed') {
    const recipients=new Map<string,{requests:string[];duty:string}>();
    const add=(account:string,duty:string,request?:string)=>{const r=recipients.get(account)??{requests:[],duty};if(request&&!r.requests.includes(request))r.requests.push(request);recipients.set(account,r);};
    // A root request informs its sender; a commissioned child never adopts its
    // role's broader account access.
    for(const m of this.answered(t)){
      if(m.state==='pending'){m.data.executionFailure={task:t.id,state,at:this.core.now()};this.store.put(m);}
      if(!t.parent&&t.data.role==='report')add(m.actor,'request-contributor',m.id);
    }

    // Critical local failures reach configured owners without private exception
    // strings or retained conversations in the notification body.
    for(const a of this.store.list('account',{memoir:this.core.budgetMemoir(t.memoir)}))if(a.data.owner)add(a.id,'memoir-owner');
    for(const [recipient,scope] of recipients){
      const key=`failure-notice:${t.id}:${state}:${recipient}`,prior=this.store.get(key);
      if(prior)continue;
      const notice=row('message',key,this.core.record(recipient,'account').memoir,{kind:'execution-failure',information:`Memoir execution ${state==='fault'?'halted for investigation':'failed'}. Recorded effects remain; commissioned work has not been relaunched.`,sources:[],reference:null,revision:1,sender:'engine',recipient,claim:null,reply:null,replyRequired:false,task:t.id,taskState:state,...(t.data.stopCause?{cause:t.data.stopCause}:{}),...scope},'engine',t.id,'pending');
      this.store.put(notice);
    }
  }
  /** Account-scoped informational notices; no raw failure reasons or private work. */
  failureNotices(token:string,after=0,limit=20) {
    const s=this.core.session(token);if(s.data.role!=='external')fail('unavailable');this.core.ready(s);
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('recovery_window');
    const rows=this.store.db.prepare(`SELECT rowid AS cursor,id,data,refs FROM records WHERE kind='message' AND parent<>'' AND json_extract(data,'$.kind') IN ('execution-failure','execution-attention') AND json_extract(data,'$.recipient')=? AND rowid>? ORDER BY rowid LIMIT ?`).all(s.actor,after,limit+1);
    // A due automatic retry only waits for a slot: no longer paused.
    const stillPaused=(data:{task:string;run:string})=>{const t=this.store.get<Task>(data.task);
      return t?.state==='running'&&t.data.processingPause?.run===data.run&&pauseHolds(t.data.processingPause,this.core.now());};
    const items=rows.slice(0,limit).map(r=>{const data=resolveJson(this.store.db,r);return {cursor:r.cursor,id:r.id,...data,
      ...(data.kind==='execution-attention'?{currentTaskState:this.store.get(data.task)?.state??null,stillPaused:stillPaused(data)}:{})};});
    return {items,next:rows.length>limit?Number(items.at(-1)!.cursor):null};
  }
  private markFailed(t:RecordRow<Task>,reason:string) {
    if(terminal(t.state))return;
    const at=this.core.now(),record=`failure:${t.id}`;
    this.store.put(row('failure',record,t.memoir,{task:t.id,reason,at,recordedBy:'host'},t.actor,t.id));
    t.data.failure={kind:'infrastructure',at,record};t.state='failed';this.settle(t);this.reportFailure(t,'failed');
    for(const run of this.store.list('runner',{parent:t.id})){if(!terminal(run.state)){run.state='failed';run.data.owner=null;this.store.put(run);}}
    this.core.event(t.memoir,t.actor,'private',t.id,'failed',{reason,record});
  }
  /** Low-level host callback after cessation, never exposed to a worker. */
  failTask(task:string,reason:string) {
    this.store.transaction(()=>{nonempty(reason);const t=this.core.record<Task>(task,'task');if(terminal(t.state))return;requireRunnerCessation(failurePlan(this.store.db,task).runners);this.markFailed(t,reason);});
  }
  settleFailure(task:string,review:string,confirmation:{processesStopped:boolean;effectsReviewed:boolean;reason:string},key:string) {
    return this.store.effect('host-recovery',key,['settleFailure',task,review,confirmation],()=>{
      if(confirmation.processesStopped!==true||confirmation.effectsReviewed!==true)fail('recovery_acknowledgments');nonempty(confirmation.reason);
      if(confirmation.reason.length>4000)fail('recovery_reason_limit');
      const plan=failurePlan(this.store.db,task);if(plan.review!==review)fail('stale_failure_review');if(!plan.eligible)fail('task_terminal');requireRunnerCessation(plan.runners);
      const t=this.core.record<Task>(task,'task');this.markFailed(t,confirmation.reason);
      const answered=this.answerFailedContributions(t);
      this.store.put(row('failure-settlement',id('settlement'),t.memoir,{task,review,...confirmation,at:this.core.now()},'host',task));
      return {task,status:'failed',completion:null,answered,relaunched:false,incidentsCleared:false,protectionReleased:false};
    });
  }
  /** Reviewed host conclusion, never an invented scribe result or incident repair. */
  private answerFailedContributions(t:RecordRow<Task>) {
    const answered:string[]=[];
    for(const m of this.answered(t)){
      if(m.state!=='pending')continue;
      if(m.data.task!==t.id||m.data.executionFailure?.task&&m.data.executionFailure.task!==t.id)fail('original_reassigned');
      m.data.reply={text:'Not completed: the task handling this request failed before answering. This is a system failure notice, not a scribe result. Anything already saved remains in memory; inspect its recorded effects before deciding whether more work is needed. Memoir will not retry this request. A replacement may already have handled it. This reply does not resolve any system incident.',at:this.core.now(),task:t.id,failed:true,author:'engine',outcome:'unable'};
      m.state='replied';this.store.put(m);answered.push(m.id);
    }
    this.core.event(t.memoir,'host','private',t.id,'failure_replies',{answered,completion:null,incidentsCleared:false});
    return answered;
  }
  /** Explicit reconciliation of one previously settled failed task's batch. */
  settleFailureReplies(task:string,review:string,c:{processesStopped:boolean;effectsReviewed:boolean;reason:string},key:string) {
    return this.store.effect('host-recovery',key,['settleFailureReplies',task,review,c],()=>{
      if(c.processesStopped!==true||c.effectsReviewed!==true)fail('recovery_acknowledgments');nonempty(c.reason);
      if(c.reason.length>4000)fail('recovery_reason_limit');
      const plan=failurePlan(this.store.db,task);if(plan.review!==review)fail('stale_failure_review');
      if(plan.state!=='failed')fail('task_not_failed');requireRunnerCessation(plan.runners);
      const t=this.core.record<Task>(task,'task'),answered=this.answerFailedContributions(t),record=id('failure-replies');
      this.store.put(row('failure-reply-settlement',record,t.memoir,{task,review,...c,answered,at:this.core.now()},'host',task));
      return {record,task,status:'failed',completion:null,answered,relaunched:false,incidentsCleared:false,protectionReleased:false};
    });
  }
  /** Private administrative disposition of one healthy paused ordinary root. */
  stopTaskAfterReview(task:string,review:string,c:TaskStopConfirmation,key:string) {
    if(typeof key!=='string'||!key.trim()||key.length>200)fail('recovery_confirmation');
    return this.store.effect('host-recovery',key,['stopTaskAfterReview',task,review,c],()=>{
      if(c.processesStopped!==true||c.effectsReviewed!==true||c.stopSelectedTask!==true)fail('task_stop_acknowledgments');
      nonempty(c.reason);if(c.reason.length>4000)fail('recovery_reason_limit');
      const plan=taskStopPlan(this.store.db,task);if(plan.review!==review)fail('stale_task_stop_review');
      if(!plan.eligible)fail(plan.blockers[0]);requireRunnerCessation(plan.runners);
      const t=this.core.record<Task>(task,'task'),record=id('task-stop');
      this.store.put(row('task-stop',record,t.memoir,{plan,confirmation:c,at:this.core.now()},'host',task));
      t.state='stopped';this.settle(t);
      for(const run of this.store.list('runner',{parent:task})){
        if(!terminal(run.state)){run.state='stopped';}
        run.data.owner=null;this.store.put(run);
      }
      // A deliberate stop ends the work, so its unanswered batch ends too:
      // its assignment keeps it from being relaunched, and the sender, not
      // Memoir, decides whether to send it again.
      const answered:string[]=[];
      for(const m of this.answered(t)){
        if(m.state!=='pending')continue;
        m.data.reply={text:'Not completed: an administrator stopped the task handling this request before it answered. Anything it had already saved stays in memory. Memoir will not retry it; send the request again if it is still needed.',at:this.core.now(),task,stopped:true};
        m.state='replied';this.store.put(m);answered.push(m.id);
      }
      this.core.event(t.memoir,'host','private',task,'cessation',{record,deliberate:true,completion:null,answered});
      return {record,task,status:'stopped',completion:null,answered,effectsRetained:true,relaunched:false,incidentsCleared:false,protectionReleased:false};
    });
  }
  retrySubscriptionOverload(directory:string,incident:string,review:string,evidence:string,key:string){
    nonempty(evidence);nonempty(key);
    if(evidence.length>4000||key.length>200)fail('recovery_reason_limit');
    return this.store.effect('host-recovery',key,['retrySubscriptionOverload',incident,review,evidence],()=>{
      const plan=overloadRetryPlan(this.store.db,directory,incident);
      if(!plan.eligible)fail(plan.blockers[0]);
      if(plan.review!==review)fail('stale_release_review');
      const at=this.core.now(),retry={...nextProviderRetry(at),scope:'task' as const};
      const run=this.core.record(plan.run,'runner');
      run.data.providerRetry=retry;run.data.providerBackoff=retry;this.store.put(run);
      this.pauseForInference(plan.task,run.id,plan.call,retry);
      const selected=this.core.record(incident,'incident');
      selected.state='resolved';selected.data.release={review,evidence,at};this.store.put(selected);
      this.core.event(selected.memoir,'host','private',plan.task,'overload_retry_scheduled',{incident,run:run.id,call:plan.call});
      return {incident,task:plan.task,run:run.id,batch:plan.batch,nextRetryAt:retry.nextRetryAt};
    });
  }
  settleStreamFault(task:string,incident:string,review:string,evidence:string,key:string) {
    nonempty(evidence);nonempty(key);
    if(evidence.length>4000||key.length>200)fail('recovery_reason_limit');
    return this.store.effect('host-recovery',key,['settleStreamFault',task,incident,review,evidence],()=>{
      if(emergencyHalted(this.store))fail('stream_fault_host_hold');
      const plan=streamFaultPlan(this.store.db,task,incident);
      if(review!==plan.review)fail('stale_release_review');
      if(!plan.eligible)fail(plan.blockers[0]);
      const t=this.core.record<Task>(task,'task');
      this.markFailed(t,'Reviewed interrupted response. Original work retained.');
      const answered=this.answerFailedContributions(t);
      const r=this.core.record(incident,'incident');
      r.state='resolved';r.data.release={review,evidence,at:this.core.now()};this.store.put(r);
      this.core.event(t.memoir,'host','private',task,'stream_fault_settled',{incident,review,answered});
      return {task,incident,status:'failed',answered,retainedDrafts:plan.retainedDrafts,relaunched:false};
    });
  }
  /** Private release of one task-less host incident after its cause is
   * repaired; never registered as an ordinary or worker tool. */
  releaseIncident(incident:string,review:string,confirmation:{processesStopped:boolean;causeRepaired:boolean;evidence:string},key:string) {
    return this.store.effect('host-recovery',key,['releaseIncident',incident,review],()=>{
      if(confirmation.processesStopped!==true||confirmation.causeRepaired!==true)fail('release_acknowledgments');
      nonempty(confirmation.evidence);if(confirmation.evidence.length>4000)fail('recovery_reason_limit');
      const plan=incidentReleasePlan(this.store.db,incident);
      if(plan.review!==review)fail('stale_release_review');
      if(!plan.eligible)fail(plan.blockers[0]);
      const r=this.core.record(incident,'incident'),at=this.core.now();
      r.state='resolved';r.data.release={evidence:confirmation.evidence,review,at};this.store.put(r);
      this.core.event(r.memoir,'host','private',incident,'availability_released',{code:r.data.code??null,origin:r.data.origin??null});
      return {incident,status:'resolved',remainingActiveIncidents:plan.otherActiveIncidents.map(o=>o.id),relaunched:false};
    });
  }
  /** Private release of a reviewer halted by a stage review it could not read
   * whole in one session, before any verdict; never an ordinary or worker
   * tool. A review that recorded no verdict completed no round, so the writer
   * returns to its earlier round and its next publication_review starts a
   * fresh reviewer for the current candidate (stalledReviewPlan). */
  releaseStalledReview(task:string,incident:string,review:string,confirmation:{processesStopped:boolean;causeRepaired:boolean;evidence:string},key:string) {
    if(typeof key!=='string'||!key.trim()||key.length>200)fail('recovery_confirmation');
    return this.store.effect('host-recovery',key,['releaseStalledReview',task,incident,review],()=>{
      if(confirmation.processesStopped!==true||confirmation.causeRepaired!==true)fail('release_acknowledgments');
      nonempty(confirmation.evidence);if(confirmation.evidence.length>4000)fail('recovery_reason_limit');
      const plan=stalledReviewPlan(this.store.db,task,incident);
      if(plan.review!==review)fail('stale_release_review');
      if(!plan.eligible)fail(plan.blockers[0]);requireRunnerCessation(plan.runners);
      const t=this.core.record<Task>(task,'task'),stage=this.core.record(plan.stage!.review,'review'),writer=this.core.record<Task>(plan.writer!.task,'task');
      const record=id('review-release'),at=this.core.now();
      this.store.put(row('review-release',record,t.memoir,{plan,confirmation,at},'host',task));
      const r=this.core.record(incident,'incident');r.state='resolved';r.data.release={record,evidence:confirmation.evidence,review,at};this.store.put(r);
      stage.state='abandoned';this.store.put(stage);
      if(plan.writerReviewAfter)writer.data.publicationReview=plan.writerReviewAfter;else delete writer.data.publicationReview;
      this.store.put(writer);
      t.state='stopped';t.data.outcome=null;t.data.completion=null;this.settle(t);
      for(const run of this.store.list('runner',{parent:task})){if(!terminal(run.state))run.state='stopped';run.data.owner=null;this.store.put(run);}
      this.core.event(t.memoir,'host','private',task,'cessation',{record,deliberate:true,completion:null,review:stage.id,
        reason:'An administrator ended a stage review that could not be read whole in one session. No verdict was given and no review round was used.'});
      return {record,task,incident,status:'stopped',review:stage.id,writer:writer.id,writerPublicationReview:writer.data.publicationReview??null,
        incidentResolved:true,remainingActiveIncidents:plan.otherActiveIncidents,relaunched:false,publishedPagesUnchanged:true};
    });
  }
  /** Private host repair; never registered as an ordinary or worker tool. */
  repair(input:RepairSelection,review:string,confirmation:RepairConfirmation,key:string) {
    const selection=repairSelection(input);
    return this.store.effect('host-recovery',key,['repairTask',selection,review,confirmation],()=>{
      if(confirmation.processesStopped!==true||confirmation.effectsReviewed!==true||confirmation.causeRepaired!==true)fail('repair_acknowledgments');
      nonempty(confirmation.evidence);if(confirmation.evidence.length>4000)fail('recovery_reason_limit');
      const plan=repairPlan(this.store.db,selection);
      if(plan.review!==review)fail('stale_repair_review');
      if(!plan.eligible)fail(plan.blockers[0]);
      requireRunnerCessation(plan.runners);
      const task=this.core.record<Task>(selection.task,'task'),record=id('repair'),at=this.core.now();
      // Retain the before-selection and private explanation. Published pages,
      // task results, branch text, review findings and conversations stay intact.
      this.store.put(row('host-repair',record,task.memoir,{plan,confirmation,at},'host',task.id));
      // Abandoning the stage releases the stranded protection, so the incident
      // that settlement recorded for it is resolved in the same transaction.
      const resolved=[...selection.incidents,...plan.activeIncidents.filter(i=>i.resolvedByAbandonment&&!selection.incidents.includes(i.id)).map(i=>i.id)];
      for(const incident of resolved){const r=this.core.record(incident,'incident');r.state='resolved';r.data.repair=record;this.store.put(r);}
      if(selection.abandonStage){
        for(const item of plan.retainedStage){const r=this.core.record(item.id);r.state='abandoned';this.store.put(r);}
        for(const item of plan.protections){const r=this.core.record(item.id,'freeze');r.state='released';this.store.put(r);}
      }
      // The public task event carries no operator diagnostic text. Clearing a
      // blocker emits no launch hint: host reconciliation is an explicit step.
      this.core.event(task.memoir,'host','private',task.id,'host_repaired',{record,incidents:resolved,
        stageAbandoned:selection.abandonStage,protectionReleased:plan.protections.map(p=>p.page)});
      return {record,task:task.id,status:'repaired',incidentsResolved:resolved,incidentsRemaining:plan.remainingIncidents,
        stageAbandoned:selection.abandonStage,protectionReleased:plan.protections.map(p=>p.page),
        taskState:task.state,publishedPagesUnchanged:true,relaunched:false};
    });
  }
  /** A worker can report a serious failure only for its own authenticated task.
   * The incident and halt share the tool's replay identity. */
  sessionAlarm(token:string,reason:string,key:string) {
    const s=this.core.session(token,false);if(!internal(s.data.role)||!s.data.task)fail('unavailable');
    return this.store.effect(s.id,key,['sessionAlarm',reason],()=>{nonempty(reason);if(reason.length>4000)fail('text_too_large');return this.alarm(s.data.task!,reason);});
  }
  /** Trusted host bookkeeping may join the alarm transaction. Never AI input.
   * heldBy names another incident whose hold ended this task's run (#470). */
  alarm(task:string,reason:string,recordHostFailure?:()=>void,admission?:unknown,heldBy?:SeriousAlarmHold) {
    return this.store.transaction(()=>{const t=this.core.record<Task>(task,'task');
      recordHostFailure?.();
      const cause=admissionRefusal(admission);
      // A complete first request that cannot fit is a known capacity setting,
      // not lost context. Any prior admitted call keeps the conservative alarm.
      const initialCapacity=reason==='context_admission'&&cause?.measuredTokens===0&&
        !this.store.list('usage',{parent:task}).length&&!this.store.list('runner',{parent:task}).some(r=>r.data.calls>0);
      const incident=initialCapacity?recordAvailabilityIncident(this.store,{memoir:t.memoir,state:'processing_paused',code:'context_admission',origin:'context-admission',task,at:this.core.now()}):id('incident');
      if(!initialCapacity)this.store.put(row('incident',incident,t.memoir,{task,reason,at:this.core.now(),...(heldBy?{heldBy}:{})},t.actor,task));
      if(!terminal(t.state)){if(cause)t.data.stopCause=cause;
        this.clearInferenceAttention(t);t.state='fault';this.store.put(t);this.reportFailure(t,'fault');}
      this.core.event(t.memoir,t.actor,'private',task,'alarm',{incident,reason,taskState:t.state,...(heldBy?{heldBy}:{})});return {incident,status:'halted'};
    });
  }
  private tree(task:string):RecordRow<Task>[] {
    const root=this.core.record<Task>(task,'task'),all=[root];for(let i=0;i<all.length;i++)all.push(...this.store.list<Task>('task',{parent:all[i].id}));return all;
  }
  stopPreview(token:string,task:string,key:string) {
    const s=this.core.session(token);return this.store.effect(s.id,key,['stopPreview',task],()=>{
      const tree=this.tree(task);if(tree[0].actor!==s.actor)fail('unavailable');
      const affected=tree.filter(t=>!terminal(t.state)).map(t=>t.id);const token=id('stop');
      this.store.put(row('stop',token,s.memoir,{root:task,affected},s.actor));
      return {token,affected,warning:'Effects are not rolled back. Requested stop is not confirmed cessation; cleanup may remain.'};
    });
  }
  stopConfirm(token:string,review:string,key:string) {
    const s=this.core.session(token);return this.store.effect(s.id,key,['stopConfirm',review],()=>{
      const r=this.core.record(review,'stop');if(r.actor!==s.actor)fail('unavailable');
      const affected=this.tree(r.data.root).filter(t=>!terminal(t.state)).map(t=>t.id);
      if(JSON.stringify(affected)!==JSON.stringify(r.data.affected))fail('stale_stop');
      for(const task of affected){const t=this.core.record<Task>(task,'task');t.state='stop_requested';this.store.put(t);}
      return {affected,status:'stop_requested'};
    });
  }
  confirmCessation(task:string) {
    this.store.transaction(()=>{const t=this.core.record<Task>(task,'task');if(t.state!=='stop_requested')fail('stop_not_requested');t.state='stopped';this.settle(t);this.core.event(t.memoir,t.actor,'private',task,'cessation',{});});
  }
  async childWait(token:string,task:string,deliver:<T>(read:()=>T)=>T=read=>read(),signal?:AbortSignal) {
    signal?.throwIfAborted();
    // A scheduled automatic retry is waited through like processing, up to
    // the outside wait's bound, which then returns it (#710, #762).
    const deadline=Date.now()+waitLimits.boundMs;let retrying=false;
    const holdRetry=(next:unknown)=>next==='automatic_retry'&&Date.now()<deadline&&(retrying=true);
    // Every live editor wait on other work participates in protection-cycle
    // checks, even when it began before a protection refusal.
    let waiter:string|undefined;
    // The editor waits on a batch it sent as on a child (Editor: saving barrier).
    const inspect=this.store.get(task)?.kind==='batch'?()=>{const r:any=this.core.batches.held(token,task,deliver);
      return r&&holdRetry(r.progress==='paused'?r.processingPause?.next:r.processing&&r.next)?null:r;}:()=>{
      const s=this.core.session(token),t=this.owned(s),child=this.core.record<Task>(task,'task');
      if(child.parent!==t.id&&!this.store.list('child-result',{parent:t.id}).some(r=>r.data.child===task)){
        // Editors may wait on other inspectable tasks; ordinary writers wait
        // only on their own reviewers/results.
        if(s.data.role!=='editor'||task===t.id)fail('unavailable');
        this.inspectionAccess(s,child);
        waiter=t.id;
      }
      if(terminal(child.state))return deliver(()=>this.inspectResult(token,task));
      if(['waiting_revision','approved'].includes(child.state))return deliver(()=>this.inspectResult(token,task));
      const pause=child.data.processingPause;
      if(pauseHolds(pause,this.core.now())&&!holdRetry(pause?.next)){
        // A bounded wait can return a verdict before the reviewer completes.
        // Keep automatic recovery private and administrator holds distinct.
        const pending=pause?.next==='automatic_retry'&&child.parent===t.id&&child.data.role==='reviewer'&&['running','pending'].includes(child.state);
        return deliver(()=>({...this.inspectResult(token,task),...(pending?{
          next:{operation:'task_wait',arguments:{task},reason:'The wait ended before the reviewer completed. Wait again on this task before publishing or requesting another review.'}
        }:{})}));
      }
      if(['fault','stop_requested'].includes(child.state))return {id:task,state:child.state,processing:'attention_or_resource_pause',...this.waitRelease(child)};
      // Pending children can also be resource-blocked. Waiting must release
      // when the foreground host stops before that child's first session.
      try{this.core.funding.checkTaskResources(child.id);}catch(error){const code=(error as any).code,release=code==='usage_unknown'?undefined:this.waitRelease(child,code);
        if(release&&!holdRetry(release.next))return {id:task,state:child.state,processing:'attention_or_resource_pause',...release};}

      return null;
    };
    const current=inspect();if(current)return current;
    if(waiter)this.refuseWaitCycle(waiter,task);
    return new Promise<any>((resolve,reject)=>{
      let timer:ReturnType<typeof setTimeout>|undefined;
      let ended=false;
      const end=()=>{ended=true;unsubscribe();resource();this.core.resultListeners.delete(check);clearTimeout(timer);signal?.removeEventListener('abort',abort);if(waiter)this.liveTaskWaits.delete(waiter);};
      const abort=()=>{end();reject(signal!.reason);};
      if(waiter)this.liveTaskWaits.set(waiter,task);
      const check=()=>{if(ended)return;try{signal?.throwIfAborted();const r=inspect();if(r){end();resolve(r);}else if(retrying)timer??=setTimeout(check,Math.max(0,deadline-Date.now()));}catch(error){end();reject(error);}};
      const unsubscribe=this.core.onWorkChange(check),resource=this.core.onResourceChange(check);this.core.resultListeners.add(check);
      signal?.addEventListener('abort',abort,{once:true});check();
    });
  }
  /** Pending editor waits on other tasks, by waiting task. */
  private readonly liveTaskWaits=new Map<string,string>();
  /** Refuse a wait that, through retained maintenance waits or live
   * task waits, would come back to this task and never end. */
  private refuseWaitCycle(own:string,target:string){
    const seen=new Set<string>();
    for(const next=[target];next.length;){
      const task=next.pop()!;if(task===own)fail('maintenance_wait_cycle',{task:target,message:'That task waits on this one. Release protection with reorganization_abandon, or continue without this wait.'});
      if(seen.has(task))continue;seen.add(task);
      const row=this.store.get(task),live=this.liveTaskWaits.get(task);
      next.push(...(row?.kind==='task'?activeMaintenanceWait(this.store,row)??[]:[]).map(w=>w.task),...(live?[live]:[]));
    }
  }
  /** Why a wait released on unfinished work (#531): a reason code, who acts
   * next and any scheduled retry time; never alarm text or provider detail.
   * Mirrors funding.checkTaskResources's order for its resource_pause causes. */
  waitRelease(t:RecordRow<Task>,code?:string){
    if(t.state==='fault')return {reason:'task_fault',next:'administrator_review'};
    if(t.state==='stop_requested')return {reason:'stop_requested',next:'wait_again'};
    if(code!=='resource_pause')return {reason:code??'resource_pause',next:'administrator_review'};
    if(this.core.processingPaused)return {reason:'processor_stopping',next:'processor_restart'};
    if(memoirAvailability(this.store,t.memoir))return {reason:'memoir_paused',next:'administrator_review'};
    const resource=this.core.resource(t.data.resource),retry=resource?.data.providerRetry;
    if(retry&&Date.parse(retry.nextRetryAt)>Date.parse(this.core.now()))return {reason:'provider_retry_scheduled',next:'automatic_retry',nextRetryAt:retry.nextRetryAt as string};
    if(resource&&!resource.data.available)return {reason:'provider_unavailable',next:'administrator_review'};
    if(this.core.record(`budget:${this.core.budgetMemoir(t.memoir)}`,'budget').data.balance<=0)return {reason:'funds_exhausted',next:'owner_funding'};
    return {reason:'resource_pause',next:'administrator_review'};
  }
  /** Startup counts current retained ordinary work without loading draft bodies
   * or scanning account history. A nonempty count requires bounded discovery. */
  private unfinishedWriting(s:RecordRow<Context>) {
    const pageDrafts=Number(this.store.db.prepare("SELECT COUNT(*) AS n FROM records INDEXED BY records_actor WHERE kind='draft' AND actor=? AND state='active'").get(this.core.draftOwner(s))!.n);
    const companionDrafts=this.core.companions.drafts(s).length;
    return {operation:'draft_list',required:pageDrafts+companionDrafts>0,pageDrafts,...(this.store.unit?{companionDrafts}:{}),readingCredit:false};
  }
  /** Bounded discovery of active task work, never the full retained history.
   * A draft whose published page changed says so, with what changed (#463). */
  draftList(token:string,after='',limit=25){
    const s=this.core.session(token);this.core.ready(s);this.owned(s);
    if(!['report','editor'].includes(s.data.role))fail('unavailable');
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('invalid_limit');
    const pages=this.store.list<Page>('draft',{actor:this.core.draftOwner(s),state:'active'}).map(d=>({id:d.parent,revision:d.data.revision}));
    const policies=this.core.companions.drafts(s),ids=new Set([...pages.map(p=>p.id),...policies.map(p=>p.parent)]);
    const items=[...ids].map(id=>({...pages.find(p=>p.id===id),id,...(policies.some(p=>p.parent===id)?{editorialRules:{operation:'draft_read',arguments:{page:id,document:'editorial-rules'}}}:{})})).filter(item=>item.id>after).sort((a,b)=>a.id.localeCompare(b.id));
    // Listed drafts' paragraph comparisons share one bound (#463).
    const budget={left:changedParagraphsLimit};
    const selected=items.slice(0,limit).map(item=>{
      const maintenance=maintenanceBlocker(this.store,item.id,s.data.task!),baseChanged=item.revision?this.core.draftBaseChange(s,item.id,budget):undefined;
      return {...item,...(baseChanged?{baseChanged}:{}),...(maintenance?{maintenance}:{})};
    });
    // One handoff waits on every listed blocker, not one at a time (#765).
    const waits=selected.flatMap(item=>item.maintenance?[{page:item.maintenance.page,task:item.maintenance.task,revision:item.maintenance.revision}]:[]);
    return {items:selected,next:items.length>limit?selected.at(-1)!.id:null,readingCredit:false,
      ...(waits.length?{resume:{operation:'session_handoff',arguments:{waitForMaintenance:waits},needs:'text naming unconfirmed items and remaining work'}}:{}),closing:this.closingSteps(s)};
  }
  waitingForMaintenance(task:string){return activeMaintenanceWait(this.store,this.core.record<Task>(task,'task'));}
  runnable():string[] {return this.store.list<Task>('task',{state:'pending'}).filter(t=>!activeMaintenanceWait(this.store,t)).map(t=>t.id);}
  status(task:string) {const t=this.core.record<Task>(task,'task'),waitingForMaintenance=activeMaintenanceWait(this.store,t);return {state:t.state,session:t.data.activeSession,...(waitingForMaintenance?{waitingForMaintenance}:{})};}
}
