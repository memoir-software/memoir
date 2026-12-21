import {memoirAvailability} from './availability.ts';
import {pendingCharge,dollarCharge,dollarReservation,type ChargeEvidence} from './dollar-accounting.ts';
/** The runner of internal worker sessions, persisted and resumed by Pi Durable
 * (`@earendil-works/pi-durable`, pinned 1.2.0; D-518, D-522). Plan and findings:
 * workspace/brainstorms/2026-10-15-system-task-simplification/pi-durable-adoption.md.
 *
 * One Memoir session is one Pi Durable root conversation in its own SQLite file
 * in the instance's `durable` directory. The file holds only in-flight work and
 * is deleted when the session ends; Memoir's database keeps every effect and the
 * evidence. Pi Durable keeps the transcript and where a turn stopped; Memoir's
 * rules attach at two seams it leaves to its host:
 * - a model facade (`streamSimple`) that admits, funds, records and charges each
 *   request before and after the provider call;
 * - each Memoir tool, declared `replay: "safe"` because every effect is a
 *   database transaction keyed by the tool call ID, so a rerun after a crash
 *   returns the stored result instead of acting twice.
 * The context anchor, reminder, notices and test reflection are derived from
 * the transcript or Memoir's records, so nothing but the file and a small
 * runner row needs storing.
 *
 * Only this file imports Pi Durable. Its crash drill in
 * test/pi-durable-runner.slow.test.ts is the acceptance test for any upgrade. */
import {closeSync,existsSync,mkdirSync,openSync,readdirSync,rmSync} from 'node:fs';
import {hostname} from 'node:os';
import {BACKGROUND_CONTEXT} from '@earendil-works/chord/context';
import {Harness,createRegistry,defineExtension,defineTool,hook,section,GenerationTask,
  type HarnessOptions,type ToolRegistration,type Conversation} from '@earendil-works/pi-durable';
import {openNodeSqliteStorage} from '@earendil-works/pi-durable/storage/sqlite/node';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage,type Message} from '@earendil-works/pi-ai';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {Check} from 'typebox/value';
import type {Engine,Task} from './engine/core.ts';
import {workerTools,oneToolCallPayload,multipleToolReason,checkDelivery,contextNoticeData,type RunnerOptions} from './runner.ts';
import {deliverInstructions,instructionReads,workerInstructionPlan,eventReading} from './instruction-delivery.ts';
import {ContextAdmission,messageAllowance} from './context.ts';
import {ModelInputWriter} from './model-input.ts';
import {MemoirError,SeriousAlarmError,fail,id,row,digest,type SeriousAlarmHold} from './store.ts';
import {refusalText} from './refusals.ts';
import {InferenceNotDispatched,type AttemptFact} from './inference-attempt.ts';
import {temporaryProviderFailure,nextProviderRetry,retryExhausted,recoveryEnds,knownProviderFailure,clusterFailures,overloadSignal,PROVIDER_CLUSTER_WINDOW_MS,PROVIDER_CLUSTER_FAILURES} from './provider-retry.ts';
import {enrollDogfood,closeDogfood,dogfoodStatus} from './test-feedback.ts';
import {presentResult,readerNames} from './presentation.ts';
import {durableFile,durableStorageDirectory} from './durable-files.ts';

/** Recorded on each runner row. A release that cannot read an older format ends
 * that session's task at the routine update (dogfood mode). */
export const DURABLE_FORMAT='pi-durable-1.2.0';
export interface DurableHost {
  /** Directory for per-session files, in the instance directory. */
  storageDir:string;
  /** Charge settled for a request a dead process left with unknown usage; see
   * lostRequestCharge. */
  lostRequestCharge:number;
  /** How often Pi Durable may save a partial answer while it streams. */
  partialIntervalMs?:number;
}
/** D-519: a request lost in a crash and resent is charged the configured
 * per-call amount, like any other request. Both requests really happened, and
 * the call limit and funding check also apply to resent requests, so a crash
 * loop stops at the limit. This is the only place the rule lives. */
export function lostRequestCharge(perCall:number){return perCall;}

/** Memoir shows no live worker view; a partial answer is kept only as evidence
 * of a request cut off by a crash. Pi Durable's 100 ms default would write up to
 * ten times a second per streaming session. */
const PARTIAL_INTERVAL_MS=10_000;
const context=BACKGROUND_CONTEXT;
const text=(value:string)=>[{type:'text' as const,text:value}];
const pauseCodes=['resource_pause','usage_unknown','processing_paused','memoir_unavailable','unit_fenced','integrity_halt','serious_alarm'];
const live=['running','paused','waiting_revision'];
const terminalTask=['finished','failed','stopped'];
const fileSet=(file:string)=>['','-wal','-shm'].map(suffix=>file+suffix);
const removeFile=(file:string)=>{for(const f of fileSet(file))rmSync(f,{force:true});};

/** Whether the process that last owned a durable runner is gone. */
export function durableOwnerGone(r:{data:any}):boolean {
  const owner=r.data.owner;if(!owner)return true;
  if(owner.host!==hostname())return false;
  try{process.kill(owner.pid,0);return false;}catch(error){return (error as NodeJS.ErrnoException).code==='ESRCH';}
}
const usageRows=(e:Engine,task:string,run:string)=>e.store.db.prepare("SELECT id,state FROM records WHERE kind='usage' AND parent=? AND id LIKE ? ORDER BY rowid").all(task,`usage:${task}:${run}:%`) as {id:string;state:string}[];
/** The state a durable runner row takes when its session can no longer resume. */
const endedState=(t:{state:string}|undefined)=>t&&terminalTask.includes(t.state)?t.state:'pending';
/** Settle the requests a dead process left with unknown usage (D-519), before
 * any check that unknown usage would block. Returns how many were settled. */
export function settleLostRequests(e:Engine,run:string,amount:number){
  const r=e.store.get(run);if(!r?.data.durable)return 0;
  const lost=usageRows(e,r.data.task,run).filter(u=>u.state==='unknown');
  let settledCount=0;
  for(const u of lost){
    const call=u.id.slice(`usage:${r.data.task}:`.length),t=e.store.get<Task>(r.data.task)!;
    const pending=e.store.get(u.id)?.data.accounting as ChargeEvidence|undefined;
    if(pending&&pending.basis!=='api-equivalent-pending-v1')continue;
    e.store.transaction(()=>{
      const accounting=pending?{...pending,basis:'api-equivalent-unknown-estimate-v1' as const}:undefined;
      const settled=pending?.unknownUsageMicrodollars??amount;
      settledCount++;
      e.funding.recordUsage(r.data.task,call,settled,undefined,accounting);
      e.store.event(t.memoir,t.actor,t.data.role==='editor'?'private':'memoir',r.data.task,'interrupted_call_settled',{call,amount:settled,rule:'D-519',...(accounting?{accounting}:{})},e.now());
    });
  }
  // Only pending dispatches count; unresolved completed usage remains held.
  return settledCount;
}
/** Host start (and routine update): visit the durable directory, which holds
 * only in-flight and paused sessions. The caller holds the instance's
 * processing ownership, so no other process can be running a session: a
 * session left `running` was cut off. Its lost requests are settled (with
 * `charge`) and it is returned in `orphans` to resume; its recorded owner is
 * cleared, since a reused PID or a changed host name must not hold it forever.
 * Files whose session can no longer resume (its task ended or handed off) are
 * deleted, after settling their lost requests too; without `charge` such a file
 * is left for the processor. A live session whose file is gone, as after
 * restoring a database backup (backups hold no durable files, #200), cannot
 * continue. Only a reviewed restore authorization for that exact run/session
 * permits expected loss; unexpected missing context raises a serious incident.
 * The cost grows
 * with live-session and unresolved-accounting metadata; no transcript history
 * is loaded. This reconciliation runs only at host start or explicit update. */
export function reconcileDurableRunners(e:Engine,storageDir:string,charge?:number,cleanup=true){
  e.store.requireActiveUnit();
  storageDir=durableStorageDirectory(storageDir);
  let settled=0;const removed:string[]=[],orphans:string[]=[],failed:string[]=[],faulted:string[]=[];
  for(const {id:run} of e.store.db.prepare(`SELECT r.id FROM records t JOIN records r ON r.kind='runner' AND r.parent=t.id
    WHERE t.kind='task' AND json_extract(r.data,'$.durable') IS NOT NULL AND (
      (t.state NOT IN ('finished','failed','stopped') AND r.state IN ('running','paused','waiting_revision'))
      OR (json_extract(r.data,'$.missingDurableContext')=1 AND EXISTS(
        SELECT 1 FROM records u WHERE u.kind='usage' AND u.parent=t.id AND u.state='unknown'
        AND u.id LIKE 'usage:'||t.id||':'||r.id||':%')))
    ORDER BY r.rowid`).all() as {id:string}[]){
    const r=e.store.get(run)!,t=e.store.get<Task>(r.data.task)!;
    // An update may discover loss before it has the configured D-519 charge.
    // Later startup settles that lost request while leaving the fault intact.
    if(r.data.missingDurableContext){if(charge!==undefined)settled+=settleLostRequests(e,run,charge);continue;}
    const authorizationKey=`restore-durable-loss:${run}`,raw=e.store.db.prepare('SELECT value FROM config WHERE key=?').get(authorizationKey);
    let authorization:any=null;try{authorization=raw?JSON.parse(String(raw.value)):null;}catch{/* Invalid authorization never excuses lost context. */}
    const expected=authorization?.task===t.id&&authorization?.session===r.data.session;
    if(existsSync(durableFile(storageDir,run))){if(raw)e.store.db.prepare('DELETE FROM config WHERE key=?').run(authorizationKey);continue;}
    const closed=t.data.activeSession!==r.data.session;
    if(usageRows(e,t.id,run).some(u=>u.state==='unknown')){
      if(charge!==undefined)settled+=settleLostRequests(e,run,charge);
      else if(expected||closed)continue;
    }
    // Closed/handoff sessions no longer require this file and remain harmless.
    if(closed){r.data.owner=null;r.state=endedState(t);e.store.put(r);if(raw)e.store.db.prepare('DELETE FROM config WHERE key=?').run(authorizationKey);continue;}
    r.data.owner=null;
    if(!expected){
      // Persist the runner boundary with the incident so restart cannot resume
      // this session or produce another alarm for the same missing file.
      e.tasks.alarm(t.id,'Required durable conversation file is unexpectedly missing. Preserve effects and investigate before resuming processing.',()=>{r.state='fault';r.data.missingDurableContext=true;e.store.put(r);});
      faulted.push(t.id);continue;
    }
    e.store.transaction(()=>{
      e.store.put(r);e.tasks.failTask(t.id,'Its durable conversation file was omitted by the explicitly reviewed database restore; the work must be recommissioned.');
      e.store.db.prepare('DELETE FROM config WHERE key=?').run(authorizationKey);
      e.store.event(t.memoir,'host','private',t.id,'restored_context_loss',{run,session:r.data.session,authorization:authorization.restoreAuthorization},e.now());
    });failed.push(t.id);
  }
  // Offline updates reconcile records inside their release transaction. File
  // deletion cannot roll back, so leave cleanup to the restarted processor.
  if(!cleanup||!existsSync(storageDir))return {settled,removed,orphans,failed,faulted};
  for(const name of readdirSync(storageDir).filter(f=>f.endsWith('.sqlite'))){
    const run=name.slice(0,-'.sqlite'.length),r=e.store.get(run),t=r?e.store.get<Task>(r.data.task):undefined;
    const file=durableFile(storageDir,run);
    const durable=r?.kind==='runner'&&!!r.data.durable;
    if(durable&&t&&live.includes(r!.state)&&!terminalTask.includes(t.state)&&t.data.activeSession===r!.data.session){
      if(r!.state==='running'){
        orphans.push(run);if(r!.data.owner){r!.data.owner=null;e.store.put(r!);}
        if(charge!==undefined)settled+=settleLostRequests(e,run,charge);
      }
      continue;
    }
    if(durable&&usageRows(e,r!.data.task,run).some(u=>u.state==='unknown')){if(charge===undefined)continue;settled+=settleLostRequests(e,run,charge);}
    if(durable&&live.includes(r!.state)){r!.state=endedState(t);r!.data.owner=null;e.store.put(r!);}
    removeFile(file);removed.push(run);
  }
  return {settled,removed,orphans,failed,faulted};
}

/** Rebuild context admission from the transcript itself: the last measured
 * provider total anchors it. Nothing to store. */
function admissionFor(messages:readonly Message[],ceiling:number,reserve:number){
  const admission=new ContextAdmission(ceiling,reserve);
  const last=messages.findLastIndex(m=>m.role==='assistant'&&m.stopReason!=='error'&&m.stopReason!=='aborted'&&(m.usage?.totalTokens??0)>0);
  if(last>=0)admission.observe(messages.slice(0,last+1) as Message[],(messages[last] as AssistantMessage).usage.totalTokens);
  return admission;
}
const lastTokens=(messages:readonly Message[])=>(messages.findLast(m=>m.role==='assistant'&&m.stopReason!=='error'&&m.stopReason!=='aborted'&&(m.usage?.totalTokens??0)>0) as AssistantMessage|undefined)?.usage.totalTokens??0;
/** Pi Durable writes its own error results as `<harness>` diagnostics: an
 * unknown tool, or arguments Memoir's check refused before the call. The model
 * sees them as Memoir writes refusals (refusals.ts), and the evidence records
 * what was sent. A pure, prefix-stable mapping of each message. */
const harnessError=/^<harness>\n\[error\] ([\s\S]*)\n<\/harness>$/;
/** Earlier names of current tools, which a session resumed across a release
 * may still call (#742). */
const renamedTools:Record<string,string>={page_read:'read',page_find:'find',page_preparation:'preparation',publication_prepare:'publication_review'};
export function memoirView(messages:readonly Message[]):Message[] {
  return messages.map(m=>{
    if(m.role!=='toolResult'||!m.isError||m.content.length!==1||m.content[0]!.type!=='text')return m;
    const found=harnessError.exec(m.content[0]!.text);if(!found)return m;
    const unavailable=/^Tool ([\s\S]*) is not available$/.exec(found[1]!);
    const name=unavailable?.[1]??'';
    return {...m,content:text(unavailable?refusalText('tool_unavailable',{tool:name.length>64?name.slice(0,64)+'…':name,...(Object.hasOwn(renamedTools,name)?{renamedTo:renamedTools[name]}:{})}):found[1]!)};
  });
}
const noticeEvents=['context_usage','context_warning','mandatory_closing'];
/** A user message's runtime event, if it is one. */
const eventOf=(m:Message)=>{
  if(m.role!=='user'||typeof m.content!=='string')return undefined;
  try{const n=JSON.parse(m.content);return typeof n?.event==='string'?n as {event:string}&Record<string,unknown>:undefined;}catch{return undefined;}
};
// Notices are known by their event, not by the teaching they name, so notices
// in transcripts from before #992, which carried help, still count.
const noticeOf=(m:Message)=>{
  const n=eventOf(m);
  return n&&noticeEvents.includes(n.event)&&typeof n.inputAllowance==='number'?n as {event:string;inputAllowance:number}:undefined;
};
/** The reminder's own data; the runner adds the required reads it names (#992). */
export const unfinishedReminder=(task:string)=>({event:'unfinished_task_reminder',task,state:'running',remainingReminders:0});
/** The next context notice, if one is due after this tool round: in 5%
 * bands, warning at 50% and mandatory closing at 60%, each given once. Prior
 * notices are read back from the transcript. */
export function contextNotice(messages:readonly Message[],admission:ContextAdmission,ceiling:number){
  const prior=messages.map(noticeOf).filter(n=>n!==undefined);
  const warned=prior.some(n=>n.event!=='context_usage'),closing=prior.some(n=>n.event==='mandatory_closing');
  const noticeBand=Math.max(0,...prior.map(n=>Math.floor(n.inputAllowance/ceiling*20)));
  const pressure=admission.inspect(messages as Message[]).inputAllowance,band=Math.floor(pressure/ceiling*20);
  const event=pressure>=ceiling*.6&&!closing?'mandatory_closing':pressure>=ceiling*.5&&!warned?'context_warning':band>noticeBand?'context_usage':undefined;
  return event&&contextNoticeData(event,lastTokens(messages),pressure,ceiling);
}
/** Error message Memoir returns instead of calling the provider. Pi Durable
 * records it as a failed attempt and settles the input. The message carries only
 * the code: free text could match pi-ai's retryable-error patterns. */
function refusal(model:Model<Api>,code:string,prefix='memoir_refusal'):AssistantMessage {
  return {role:'assistant',content:[],api:model.api,provider:model.provider,model:model.id,stopReason:'error',
    errorMessage:`${prefix}:${code}`,timestamp:Date.now(),
    usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
}
const aborted=Symbol('aborted');
/** `work`, or `aborted` once `signal` aborts first. */
function orAbort<T>(signal:AbortSignal|undefined,work:T|Promise<T>):Promise<T|typeof aborted>{
  if(!signal)return Promise.resolve(work);
  let listener!:()=>void;
  const abort=new Promise<typeof aborted>(resolve=>{listener=()=>resolve(aborted);if(signal.aborted)listener();else signal.addEventListener('abort',listener,{once:true});});
  return Promise.race([Promise.resolve(work),abort]).finally(()=>signal.removeEventListener('abort',listener));
}
const refusalCode=(detail:unknown)=>typeof detail==='string'?/^memoir_refusal:([a-z_]+)$/.exec(detail)?.[1]:undefined;
const toolCallsAround=(messages:readonly Message[],call:string)=>
  (messages.findLast(m=>m.role==='assistant'&&m.content.some(c=>c.type==='toolCall'&&c.id===call)) as AssistantMessage|undefined)?.content.filter(c=>c.type==='toolCall').length??1;

export type DurableRunState='finished'|'pending'|'failed'|'stopped'|'fault'|'paused'|'waiting_revision'|'interrupted';
export type DurableRunnerOptions=RunnerOptions&{
  /** Test seams around one Memoir tool operation, for crash drills. */
  beforeOperation?:(name:string,call:string)=>void;
  afterOperation?:(name:string,call:string)=>void;
};

export async function runDurableWorker(e:Engine,task:string,options:DurableRunnerOptions):Promise<{run:string;task:string;state:DurableRunState;calls:number;reason?:string}> {
  e.store.requireActiveUnit();
  if(options.maxCalls===null?!options.testMode:!Number.isSafeInteger(options.maxCalls)||options.maxCalls<1)fail('run_limits');
  if(!['off','minimal','low','medium','high','xhigh','max'].includes(options.thinkingLevel))fail('thinking_level_required');
  const responseReserve=options.responseReserve??Math.min(4096,Math.floor(options.contextCeiling/10));
  new ContextAdmission(options.contextCeiling,responseReserve);
  const t=e.store.get<Task>(task);if(!t||!['report','editor','reviewer'].includes(t.data.role))fail('runner_role');
  if(options.testMode&&!t.data.required.includes('sys_testing'))fail('test_preparation_required');
  if(options.model.contextWindow<options.contextCeiling)fail('model_context_capacity');
  // Missing host authority must refuse before allocating or dispatching work.
  void e.resources;
  const price=options.dollarAccounting?pendingCharge(options.dollarAccounting,options.model):undefined;
  const callBound=price?dollarReservation(price,options.contextCeiling,options.model.maxTokens):options.callAllocationBound;
  if(callBound!==undefined)e.funding.configureCallAllocation(task,callBound);
  const role=t.data.role,audience=role==='editor'?'private':'memoir';
  const fenced=()=>{try{e.store.requireActiveUnit();return false;}catch(error){if(error instanceof MemoirError&&error.code==='unit_fenced')return true;throw error;}};
  const record=(type:string,data:unknown)=>e.store.event(t.memoir,t.actor,audience,task,type,data,e.now());
  const close=(r:any,file?:string)=>{r.state=endedState(e.store.get<Task>(task));r.data.owner=null;e.store.put(r);if(file)removeFile(file);};

  // A paused, waiting or crashed session of this task resumes; otherwise a new
  // session starts.
  const prior=options.resumeRun?e.store.get(options.resumeRun):e.store.list('runner',{parent:task}).find(r=>r.data.durable&&live.includes(r.state));
  if(prior&&(prior.kind!=='runner'||prior.data.task!==task||!prior.data.durable))fail('runner_unavailable');
  if(t.data.processingPause?.scope==='report')fail('resource_pause','This report is held for administrator review.');
  if(e.batches.editorSaveHeld(t,prior?.data.waitingForSave))fail('resource_pause','The editor is waiting for a report held for administrator review.');
  const run=prior?.id??id('run');
  // Old absolute paths describe where the session was created. They never
  // authorize this host to open or remove a predecessor's runtime files.
  const file=durableFile(options.durable.storageDir,run);
  if(prior){
    if(prior.data.durable.format!==DURABLE_FORMAT)fail('runner_format');
    const current=e.store.get<Task>(task)!;
    if(prior.data.session!==current.data.activeSession||terminalTask.includes(current.state)||current.state==='pending'){
      // The session closed (task_finish or session_handoff committed, or the
      // task ended) before its process recorded the result: nothing to resume.
      if(!durableOwnerGone(prior))fail('runner_busy');
      close(prior,file);
      return {run,task,state:current.state as DurableRunState,calls:usageRows(e,task,run).length};
    }
  }
  // Ownership: claim the row in one write transaction, so two processes never
  // open the same durable file. Pi Durable has no cross-process lock.
  const claim=()=>e.store.transaction(()=>{
    const r=e.store.get(run);
    if(r?.data.owner&&!durableOwnerGone(r))fail(r.data.owner.host===hostname()?'runner_busy':'runner_host');
    // Each resume gets its own input ID: an input refused before reaching the
    // provider leaves no other trace, and Pi Durable answers a repeated ID
    // with the earlier, settled submission.
    if(r){r.data.owner={pid:process.pid,host:hostname()};r.data.resumes=(r.data.resumes??0)+1;e.store.put(r);}
  });
  if(prior){
    claim();
    if(!existsSync(file)){
      e.tasks.alarm(task,'The durable conversation of this session is missing; its context cannot be restored.');
      close(e.store.get(run)!);return {run,task,state:'fault',calls:usageRows(e,task,run).length};
    }
    settleLostRequests(e,run,options.durable.lostRequestCharge);
  }
  // A refusal before the run starts (the host stopping, the task no longer
  // startable) leaves the session for a later resume.
  const unclaim=()=>{const r=e.store.get(run);if(r?.data.owner?.pid===process.pid){r.data.owner=null;e.store.put(r);}};
  let admitted!:ReturnType<Engine['tasks']['start']>;
  if(!prior){
    // The file exists before its row, so the host's start-up visit of the
    // directory finds every session a crash can leave behind.
    mkdirSync(options.durable.storageDir,{recursive:true,mode:0o700});closeSync(openSync(file,'a',0o600));
  }
  try{
    const releaseStartup=options.acquireStartup?await options.acquireStartup():undefined;
    // The session and its runner row start together.
    try{e.store.transaction(()=>{
      admitted=e.tasks.start(task,run,run);
      if(!prior)e.store.put(row('runner',run,t.memoir,{task,session:admitted.session,durable:{format:DURABLE_FORMAT,file},model:options.model.id,provider:options.model.provider,
        thinkingLevel:options.thinkingLevel,connection:options.connection??null,calls:0,owner:{pid:process.pid,host:hostname()}},t.actor,task,'running'));
    });}finally{releaseStartup?.();}
  }catch(error){if(prior)unclaim();else removeFile(file);throw error;}
  if(prior){
    const r=e.store.get(run)!;r.state='running';r.data.model=options.model.id;r.data.provider=options.model.provider;r.data.thinkingLevel=options.thinkingLevel;r.data.connection=options.connection??null;e.store.put(r);
  }
  const calls=()=>usageRows(e,task,run).length;
  if(options.testMode)enrollDogfood(e,admitted.session);
  const reflected=()=>dogfoodStatus(e,admitted.session).reflected;
  const inputWriter=new ModelInputWriter(e.store,{memoir:t.memoir,actor:t.actor,task,run,session:admitted.session});
  let root:Conversation|undefined;let waitingRevision=false;
  let deliveryState:{admission:ContextAdmission;messages:Message[]}|undefined;
  let refreshedInput:string|undefined;
  // Host turn capacity covers one request and its tools, released before a
  // task or sent-batch wait.
  let turn:(()=>void)|undefined;
  const releaseTurn=()=>{const done=turn;turn=undefined;done?.();};
  // The last request that reached the provider, for failure handling.
  let attempt:{call:string;notDispatched:InferenceNotDispatched|null;facts:AttemptFact[];failed:AssistantMessage|null;admittedRetry:string;admittedAt:string;admittedOn?:number}|undefined;
  let reserved='';
  // The last refused admission's counts, for the safe halt reason.
  let refusedAdmission:unknown;
  // The incident whose hold refused this run, named in its collateral fault.
  let heldBy:SeriousAlarmHold|undefined;
  const noteHold=(error:unknown)=>{if(error instanceof SeriousAlarmError)heldBy=error.heldBy;};
  // A pause found at the end of a turn, while it still holds its host turn:
  // the run ends without taking another turn.
  let pausedAfterTurn:string|undefined;
  const pauseAfterTurn=()=>{
    if(pausedAfterTurn==='editor_save_held')return true;
    try{e.funding.beforeCall(task);return false;}catch(error){noteHold(error);
      if(error instanceof MemoirError&&pauseCodes.includes(error.code)){pausedAfterTurn=error.code;return true;}throw error;
    }
  };

  // Seam 1: the model facade. Pi Durable resolves a conversation's model by
  // reference through `getModel` and streams through `streamSimple`; both come
  // from Memoir's current configuration, so a model or connection change needs
  // no transition procedure: it applies from the next request.
  const resolve=(provider:string,modelId:string)=>provider===options.model.provider&&modelId===options.model.id?options.model:undefined;
  type Out=ReturnType<typeof createAssistantMessageEventStream>;
  const refuse=(out:Out,model:Model<Api>,code:string,detail:unknown)=>{
    releaseTurn();if(!fenced())record('durable_refusal',{code,detail});out.push({type:'error',reason:'error',error:refusal(model,code)});
  };
  const gate=async(model:Model<Api>,request:{messages:Message[]},streamOptions:any,out:Out)=>{
    attempt=undefined;
    try{turn??=await options.acquireCall?.();e.funding.beforeCall(task);}catch(error){noteHold(error);
      if(error instanceof MemoirError&&pauseCodes.includes(error.code))return refuse(out,model,error.code,error.message);throw error;
    }
    const n=calls()+1;if(options.maxCalls!==null&&n>options.maxCalls)return refuse(out,model,'run_limit','The session reached its call limit.');
    const messages=request.messages;
    if(lastTokens(messages)>=options.contextCeiling)return refuse(out,model,'context_boundary','The last measured context reached the ceiling.');
    // Never compact, summarize, filter, or prune this transcript.
    const admission=admissionFor(messages,options.contextCeiling,responseReserve).inspect(messages);
    record('context_admission',admission);
    if(!admission.admitted){refusedAdmission=admission;return refuse(out,model,'context_admission',admission);}
    const call=`${run}:${n}`;
    if(callBound!==undefined){
      try{e.funding.beginBoundedCall(task,call,callBound,price);}catch(error){
        if(error instanceof MemoirError&&pauseCodes.includes(error.code))return refuse(out,model,error.code,error.message);throw error;
      }
    }else e.funding.recordUsage(task,call,null);
    reserved=call;pausedAfterTurn=undefined;
    const admittedRetry=JSON.stringify(e.resource(t.data.resource)?.data.providerRetry);
    inputWriter.event({call,model:model.id,provider:model.provider,thinkingLevel:options.thinkingLevel,messages},audience,e.now());
    const r=e.store.get(run)!;r.data.calls=n;
    delete r.data.waitingForSave;
    // Only an admitted request releases an inference-attention pause.
    if(r.data.inferenceAttention){delete r.data.inferenceAttention;delete r.data.providerRetry;r.data.pauseReason=null;e.store.put(r);e.tasks.clearProcessingPause(task,run);}
    else e.store.put(r);
    const current={call,notDispatched:null as InferenceNotDispatched|null,facts:[] as AttemptFact[],failed:null as AssistantMessage|null,admittedRetry,admittedAt:e.now(),admittedOn:options.suspension?.clock()};attempt=current;
    const onPayload=async(payload:unknown,selected:Model<Api>)=>oneToolCallPayload(await streamOptions?.onPayload?.(payload,selected)??payload,selected.api);
    // A failed request with unknown usage on a subscription route costs zero
    // (D-447); otherwise it is priced from reported usage, or charged the
    // unknown-usage estimate.
    const settleCall=(message:AssistantMessage,cutOff?:'processor_stop')=>{
      const failed=['error','aborted'].includes(message.stopReason);
      const allocation=failed&&current.facts.some(f=>f.type==='subscription_route')&&!current.facts.some(f=>f.type==='terminal'&&f.usagePresent)
        ?{basis:'failed-subscription-zero-v1' as const,providerUsage:'unknown' as const}:undefined;
      const priced=price?dollarCharge(price,message,current.facts):undefined;
      e.funding.recordUsage(task,call,allocation?0:priced?priced.amount:options.charge(message),allocation,allocation&&priced?{...priced.accounting,basis:'api-equivalent-subscription-unknown-zero-v1'}:priced?.accounting,cutOff);reserved='';
    };
    // A closing harness aborts this signal. A provider that ignores the signal
    // cannot hold the stop. A processor stop settles the request at once as a
    // failed request: its resend at the next start is the call that does the
    // work, so a subscription route is not charged twice (#114). Any other
    // abort leaves its usage unknown, to be settled at resume as a lost
    // request (D-519).
    const signal:AbortSignal|undefined=streamOptions?.signal;
    const cutOff=()=>{
      const message={...refusal(model,'processor_stopping'),stopReason:'aborted' as const};
      if(options.interrupt?.aborted&&reserved===call)settleCall(message,'processor_stop');
      record('request_cut_off',{call});out.push({type:'error',reason:'aborted',error:message});
    };
    let inner:Awaited<ReturnType<typeof options.stream>>;
    try{
      const opened=await orAbort(signal,options.stream(model,request as any,{...streamOptions,onPayload,maxTokens:Math.min(options.model.maxTokens,admission.responseReserve)},fact=>{if(current.facts.length<8)current.facts.push(fact);}));
      if(opened===aborted)return cutOff();
      inner=opened;
    }catch(error){
      if(!(error instanceof InferenceNotDispatched))throw error;
      current.notDispatched=error;e.funding.recordUsage(task,call,0,undefined,price?{...price,basis:'not-dispatched-v1'}:undefined);reserved='';
      const failed=refusal(model,error.code,'memoir_not_dispatched');current.failed=failed;record('model_message',failed);
      releaseTurn();out.push({type:'error',reason:'error',error:failed});return;
    }
    const events=inner[Symbol.asyncIterator]();
    while(true){
      const next=await orAbort(signal,events.next());
      if(next===aborted||signal?.aborted)return cutOff();
      if(next.done)break;
      const event=next.value;
      if(event.type==='done'||event.type==='error'){
        const message=event.type==='done'?event.message:event.error;
        // Charged before Pi Durable commits the response: a crash in between
        // leaves a known charge, and the resent request is a second real call.
        settleCall(message);record('model_message',message);
        if(['error','aborted'].includes(message.stopReason))current.failed=message;
        else{
          const cleared=e.resourceEffect(`${task}:${run}:${current.call}:success`,{resource:t.data.resource,admittedAt:current.admittedAt,admittedRetry:current.admittedRetry},()=>{
          const resource=e.resource(t.data.resource);
          // A successful response can clear the shared delay it observed,
          // without resetting another request's recovery window.
          const counting=!!resource?.data.providerRetry;
          // A failure before this request was admitted no longer counts toward a cluster.
          const failures=resource?.data.recentFailures,kept=failures?.filter((at:string)=>Date.parse(at)>Date.parse(current.admittedAt));
          if(resource&&(counting||kept?.length!==failures?.length)){
            if(kept?.length)resource.data.recentFailures=kept;else delete resource.data.recentFailures;
            const cleared=!!resource.data.providerRetry&&JSON.stringify(resource.data.providerRetry)===current.admittedRetry;
            if(cleared)delete resource.data.providerRetry;
            e.resources.put(resource);return cleared;
          }
            return false;
          });if(cleared)e.notifyResourceChange();
          const r=e.store.get(run)!;if(r.data.providerBackoff){delete r.data.providerBackoff;e.store.put(r);}
        }
      }
      out.push(event);
    }
  };
  const models={
    getModel:resolve,
    streamSimple:(model:Model<Api>,request:{messages:Message[]},streamOptions:any)=>{
      const out=createAssistantMessageEventStream();
      gate(model,request,streamOptions,out).catch(error=>refuse(out,model,error instanceof MemoirError?error.code:'runner_failure',error instanceof Error?error.message:String(error)));
      return out;
    },
    fetchDeferred:()=>{throw new Error('Memoir does not request deferred responses');},
    cancelDeferred:async()=>{},
    completeSimple:()=>{throw new Error('Memoir never compacts a worker transcript');}
  };

  // Seam 2: Memoir's own tools, unchanged, behind a delivery check computed from
  // the durable transcript. Results are never truncated by Pi Durable: Memoir's
  // delivery admission already bounds them.
  const delivery=(name:string,call:string,result:{content:{type:'text';text:string}[];details:{}},finalReflection=false)=>{
    const state=deliveryState;if(!state)return;
    const message:Message={role:'toolResult',toolCallId:call,toolName:name,...result,isError:false,timestamp:Number.MAX_SAFE_INTEGER};
    const endsSession=['task_finish','session_handoff','session_alarm'].includes(name)&&e.tasks.status(task).state!=='running';
    checkDelivery(state.admission,role,name,state.messages,message,[],endsSession,finalReflection);
  };
  const contextMessages=async(ctx:any)=>memoirView((await root!.context(ctx)).messages);
  // A tool's operation and its receipt commit in one transaction; a refusal
  // rolls both back.
  const committed=(call:string)=>!!e.store.db.prepare('SELECT 1 FROM receipts WHERE actor IN (?,?) AND key=?').get(admitted.session,'instruction-delivery:'+digest(admitted.token),call);
  const durableTool=(tool:AgentTool):ToolRegistration=>defineTool({
    name:tool.name,description:tool.description,parameters:tool.parameters,replay:'safe',executionMode:'sequential',
    outputLimits:{maxBytes:Number.MAX_SAFE_INTEGER,maxLines:Number.MAX_SAFE_INTEGER},
    prepareArguments:tool.prepareArguments,
    execute:async(args,api,ctx)=>{
      const messages=await contextMessages(ctx);
      // The result goes back to Pi Durable. A round that continues gets its
      // context notice now, queued before the result commits and placed right
      // after it; a round that ends must not queue one, or it would start
      // another run. The request ID keeps a rerun after a crash from adding it
      // twice.
      const settle=async(output:any,isError:boolean,end:boolean)=>{
        const terminate=end||pauseAfterTurn();
        const calls=(messages.findLast(m=>m.role==='assistant'&&m.content.some(c=>c.type==='toolCall'&&c.id===api.callId)) as AssistantMessage|undefined)?.content.filter(c=>c.type==='toolCall');
        if(!terminate&&calls?.at(-1)?.id===api.callId){
          const after=[...messages,{role:'toolResult',toolCallId:api.callId,toolName:tool.name,content:output,isError,timestamp:Date.now()} as Message];
          const notice=contextNotice(after,admissionFor(after,options.contextCeiling,responseReserve),options.contextCeiling);
          if(notice){
            const key=`notice:${notice.event}:${Math.floor(notice.inputAllowance/options.contextCeiling*20)}`;
            let composed;
            try{composed=e.store.delivery(()=>e.store.effect(run,key,[notice.event],()=>{
              // Routine band notices are telemetry. The warning, or mandatory
              // closing when pressure skipped it, names unread lifecycle and
              // continuation guidance before the closing decision (runtime.md).
              const requiredReads=instructionReads(e,admitted.token,eventReading(instructions,notice.event));
              return presentResult(e.store,{...notice,...(requiredReads.length?{requiredReads}:{})},readerNames(e,admitted.token),true);
            }),value=>{
              const message:Message={role:'user',content:JSON.stringify(value),timestamp:Number.MAX_SAFE_INTEGER};
              const admission=admissionFor(after,options.contextCeiling,responseReserve);
              // The carrier already reserves its small control notice, including
              // the final-feedback exception. Reading choices add metadata only;
              // the notice must not reserve closing twice.
              const reason=admission.inspect([...after,message]).admitted?null:'context_delivery_full';
              if(reason)fail(reason,'The continuation notice cannot fit safely; no reading credit was committed.');
            });}catch(error){
              // The carrier operation has already committed. Preserve its
              // actual result even when the later mandatory notice cannot fit.
              e.tasks.alarm(task,error instanceof Error?error.message:'Mandatory instruction delivery failed.');
              return {output,isError,control:{terminate:true as const}};
            }
            record(notice.event,composed);
            await root!.submit({type:'input',content:JSON.stringify(composed),whenBusy:'steer',requestId:`${run}:${key}`},context);
          }
        }
        else if(terminate){
          // An earlier attempt of this call, cut off by a crash before its
          // result committed, may have queued one while the round continued.
          for(const queued of (await harness!.inspect(context)).submissions)
            if(queued.status==='queued'&&queued.conversationId===root!.id&&queued.requestId?.startsWith(`${run}:notice:`))await (await harness!.submission(queued.id,context))?.abort(context);
        }
        return {output,isError,...(terminate?{control:{terminate:true as const}}:{})};
      };
      const answer=(value:string,isError=true,terminate=false)=>{
        record('tool_result',{call:api.callId,name:tool.name,result:{content:text(value)},isError});
        return settle(text(value),isError,terminate);
      };
      const together=toolCallsAround(messages,api.callId);
      if(together>1)return answer(multipleToolReason(together));
      const state=e.tasks.status(task).state;
      if(state!=='running')return answer(JSON.stringify({error:'task_not_running',state}),true,true);
      // A release can arrive while a crashed generation has a tool proposal
      // queued. Let committed calls replay their real results, but do not act
      // on an unexecuted proposal until the model has seen the new teaching.
      if(refreshedInput&&!messages.some(m=>m.role==='user'&&m.content===refreshedInput)&&!committed(api.callId))
        return answer(JSON.stringify({error:'instructions_updated',message:'This proposed operation has not run. The next notice names updated instructions. Choose each read before dependent work.'}));
      if(tool.name==='task_wait'||tool.name==='wait')releaseTurn();
      deliveryState={admission:admissionFor(messages,options.contextCeiling,responseReserve),messages};
      options.beforeOperation?.(tool.name,api.callId);
      try{
        const result=await tool.execute(api.callId,args as any,ctx.abortSignal);
        const batch=tool.name==='wait'?(args as {batch:string}).batch:undefined;
        if(batch&&e.batches.editorSaveHeld(e.store.get<Task>(task)!,batch)){
          // Record the dependency before closing this turn. A crash can
          // leave the runner running instead of paused at that boundary.
          const r=e.store.get(run)!;r.data.waitingForSave=batch;e.store.put(r);
          pausedAfterTurn='editor_save_held';
        }
        options.afterOperation?.(tool.name,api.callId);
        record('tool_result',{call:api.callId,name:tool.name,result,isError:false});
        if(tool.name==='review_verdict')waitingRevision=e.tasks.status(task).state==='waiting_revision';
        // A closed session or a suspended review ends the Pi Durable run here,
        // without asking the model again.
        return settle(result.content,false,e.tasks.status(task).state!=='running'||waitingRevision);
      }catch(error){
        // Closing Pi's invocation leaves this call unfinished for replay.
        // Cancellation is not a Memoir refusal or a tool result.
        if(ctx.abortSignal?.aborted)throw error;
        // Memoir's refusal text reaches the model as the result, as with Pi's
        // agent loop; Pi Durable would otherwise move it to a diagnostic.
        noteHold(error);return answer(error instanceof Error?error.message:String(error));
      }finally{deliveryState=undefined;}
    }
  });
  const instructions=options.instructionDelivery??workerInstructionPlan(e,role);
  const tools=workerTools(e,admitted.token,role,delivery,instructions,!!options.testMode);
  // Memoirs and pages by the names reading shows and read and find
  // take, as outside readers name them, rather than by ID.
  const memoirName=e.memoirLabel(t.memoir,t.memoir);
  const systemPrompt=JSON.stringify({role,...(role==='editor'?{managedMemoir:memoirName}:role==='reviewer'?{reviewMemoir:memoirName}:{writableMemoir:memoirName}),requiredSystemEntry:admitted.entry,
    toolUse:'Call at most one Memoir tool per response, including preparation reads. Wait for its result before choosing the next call.'});
  const shown=(value:unknown)=>presentResult(e.store,value,readerNames(e,admitted.token),true);
  // A second round reuses the same task and conversation. An earlier finish
  // can be its latest tool receipt even while a different stage needs review.
  const currentReview=()=>{
    if(role!=='reviewer')return {};
    const stage=e.store.get(e.store.get<Task>(task)!.data.stage??'');
    if(!stage?.data.previousReview)return {};
    const verdict=e.store.get(`verdict:${task}:${stage.id}`);
    return {stage:stage.id,previousReview:stage.data.previousReview,reviewRound:stage.data.reviewRound,
      operation:verdict?'task_finish':'review_stage',
      message:verdict?'The verdict for this stage is recorded. Finish this round.':
        'This same reviewer task now has a new stage. Earlier verdicts and finishes apply to the previous stage. Open review_stage and judge the current stage.'};
  };
  /** The reminder names the task lifecycle page when this context lacks it. */
  const reminder=()=>{
    const requiredReads=instructionReads(e,admitted.token,eventReading(instructions,'unfinished_task_reminder'));
    return JSON.stringify(shown({...unfinishedReminder(task),...currentReview(),...(requiredReads.length?{requiredReads}:{})}));
  };
  const Memoir=defineExtension({name:'memoir-worker',
    tools:tools.map(durableTool),
    sections:[section('memoir',()=>systemPrompt,{tag:false})],
    hooks:[hook(GenerationTask,{
      beforeRequest:({messages})=>({messages:memoirView(messages)}),
      afterResponse:async(message,_api,ctx)=>{
        const toolCalls=message.content.filter(c=>c.type==='toolCall');
        if(!toolCalls.length)releaseTurn();
        if(['error','aborted'].includes(message.stopReason)||e.tasks.status(task).state!=='running')return;
        const total=message.usage?.totalTokens;
        if(!Number.isSafeInteger(total)||total<=0){e.tasks.alarm(task,'Unknown context usage');return;}
        if(total>=options.contextCeiling){e.tasks.alarm(task,JSON.stringify({error:'context_boundary',usedTokens:total,ceiling:options.contextCeiling}));return;}
        // Every call in the response receives a result; admit those envelopes
        // together before any tool runs, so a malformed response cannot
        // manufacture unbounded errors.
        const messages=[...await contextMessages(ctx),message],admission=admissionFor(messages,options.contextCeiling,responseReserve);
        const names=new Set(tools.map(tool=>tool.name));
        const envelopes:Message[]=toolCalls.map(call=>({role:'toolResult',toolCallId:call.id,toolName:call.name,
          content:text(toolCalls.length>1?multipleToolReason(toolCalls.length):names.has(call.name)?'':refusalText('tool_unavailable',{tool:call.name})),details:{},isError:true,timestamp:Number.MAX_SAFE_INTEGER}));
        if(envelopes.some(m=>messageAllowance(m)>admission.deliveryLimit)||!admission.inspect([...messages,...envelopes]).admitted)
          e.tasks.alarm(task,'The provider returned tool-call envelopes that cannot fit safely; no tools from that response were executed.');
      },
      afterTools:async()=>{releaseTurn();},
      onYield:async(_answer,_api,ctx)=>{
        // One reminder when the model stops without a tool call; a second stop
        // ends the run and the host raises the alarm.
        if(e.tasks.status(task).state!=='running'||pauseAfterTurn())return undefined;
        const stage=shown(currentReview()).stage;
        const reminded=(await root!.context(ctx)).messages.some(m=>{
          const notice=eventOf(m);return notice?.event==='unfinished_task_reminder'&&notice.stage===stage;
        });
        return reminded?undefined:{continue:reminder()};
      }
    })]});
  const registry=createRegistry();registry.install(Memoir);
  const harnessOptions:HarnessOptions={
    // The facade implements the part of pi-ai's Models that generation uses.
    models:models as unknown as HarnessOptions['models'],registry,
    settings:{extensions:[Memoir],toolExecution:'sequential',steeringMode:'all',compaction:{enabled:false},
      // Memoir's shared provider retry pauses the session instead (below).
      retry:{enabled:false},stream:{maxRetries:0},
      progress:{partialIntervalMs:options.durable.partialIntervalMs??PARTIAL_INTERVAL_MS}},
    onReport:error=>record('durable_report',{message:error instanceof Error?error.message:String(error)})
  };
  const inferenceFailure=(a:NonNullable<typeof attempt>,message:AssistantMessage)=>{
    // A trusted local observation, recorded with the adapter's facts: this
    // process was frozen while the attempt was in flight or just before it.
    if(a.admittedOn!==undefined&&options.suspension?.overlapped(a.admittedOn)&&!a.facts.some(f=>f.type==='host_suspended'))a.facts.push({type:'host_suspended'});
    const failure:Record<string,unknown>={call:a.call,notDispatched:!!a.notDispatched,code:a.notDispatched?.code??null,facts:a.facts,toolDispatches:0};
    e.store.transaction(()=>{
      const r=e.store.get(run)!;
      const usage=e.store.get(`usage:${task}:${a.call}`);
      // A token refresh the identity origin never answered, or a peer's refresh
      // of the shared credentials that outlasted the wait, dispatched nothing.
      const temporary=a.notDispatched?['connection_auth_unavailable','connection_auth_locked'].includes(a.notDispatched.code):temporaryProviderFailure(message,a.facts);
      // Time the host was suspended since the last failure of this recovery
      // does not count against its window.
      const asleep=r.data.providerBackoff&&options.suspension?options.suspension.suspendedSince(Date.parse(r.data.providerBackoff.at),Date.parse(e.now())):0;
      const exhausted=retryExhausted(r.data.providerBackoff,e.now(),asleep);
      const recoverable=usage?.state==='known'&&temporary&&!exhausted;
      if(exhausted)failure.recoveryExhausted=true;
      // Only clustered failures delay the whole resource: an explicit overload
      // or rate-limit signal, or several temporary failures within the window.
      // An isolated failure delays its own task with its own backoff.
      const {retry,shared}=e.resourceEffect(`${task}:${run}:${a.call}:failure`,{resource:t.data.resource,recoverable,facts:a.facts,notDispatched:a.notDispatched},()=>{
        const resource=e.resource(t.data.resource);
      const failures=recoverable?clusterFailures(resource?.data.recentFailures,e.now()):undefined;
      const shared=!!failures&&(failures.length>=PROVIDER_CLUSTER_FAILURES||(a.notDispatched?a.notDispatched.retryAfterMs>0:overloadSignal(message,a.facts)));
      const retry=recoverable?{...nextProviderRetry(e.now(),r.data.providerBackoff,asleep),...(!shared?{scope:'task' as const}:{})}:undefined;
      // The identity origin's Retry-After can only lengthen the delay.
      if(retry&&a.notDispatched?.retryAfterMs)retry.nextRetryAt=new Date(Math.min(recoveryEnds(retry),Math.max(Date.parse(retry.nextRetryAt),Date.parse(retry.at)+a.notDispatched.retryAfterMs))).toISOString();
      if(failures){
        const data:Record<string,unknown>={...resource?.data,available:resource?.data.available??true,recentFailures:failures};
        if(retry&&shared){
          // An earlier failure can still impose a longer wait, including a
          // catalog wait with its own budget. Keep that clock intact. The
          // last failed inference still yields to other work when it expires.
          const prior=resource?.data.providerRetry;
          data.providerRetry=prior&&Date.parse(prior.nextRetryAt)>Date.parse(retry.nextRetryAt)
            ?{...prior,lastInference:retry}:retry;
        }
        e.resources.put(row('resource',t.data.resource,'',data));
      }
        return {retry:retry??null,shared};
      });
      if(retry)failure.retryScope=shared?'resource':'task';
      e.store.event(t.memoir,t.actor,'private',task,'inference_failure',failure,e.now());
      r.data.inferenceAttention=failure;r.data.inferenceFailure=failure;
      if(retry){r.data.providerRetry=retry;r.data.providerBackoff=retry;}
      else delete r.data.providerRetry;
      e.store.put(r);
      const known=knownProviderFailure(message,a.facts,a.notDispatched?.code);
      if(!retry&&!known){
        // Pi reached model_error with an intact submission; it never dispatches a tool
        // from this response. A local/aborted call or uncertain allocation is different.
        const response=a.facts.find(f=>f.type==='http_response');
        if(t.data.role!=='report'||!t.data.batch||t.parent||usage?.state!=='known'||!response||exhausted||
           message.stopReason!=='error'||!existsSync(file)||a.notDispatched||options.interrupt?.aborted||
           e.store.db.prepare("SELECT 1 FROM records WHERE kind='usage' AND parent=? AND state='unknown' LIMIT 1").get(task)){
          e.tasks.alarm(task,'Unrecognized provider failure; administrator investigation required.');return;
        }
        const terminal=a.facts.find(f=>f.type==='terminal');
        const fingerprint=digest(JSON.stringify([r.data.connection,r.data.provider,r.data.model,response.status,
          terminal?.errorCode?['code',terminal.errorCode]:['message',message.errorMessage]]));
        r.data.providerFailureFingerprint=fingerprint;e.store.put(r);
        const since=new Date(Date.parse(e.now())-PROVIDER_CLUSTER_WINDOW_MS).toISOString();
        const peers=e.store.db.prepare(`SELECT id FROM records INDEXED BY records_unfinished_tasks
          WHERE kind='task' AND state NOT IN ('finished','failed','stopped') AND id<>?
          AND json_extract(data,'$.resource')=? AND json_extract(data,'$.processingPause.next')='administrator_review'
          AND json_extract(data,'$.processingPause.at')>=?`).all(task,t.data.resource,since);
        const matching=peers.filter(peer=>{
          const pause=e.store.get<Task>(String(peer.id))?.data.processingPause;
          return pause?.scope==='report'&&e.store.get(pause.run)?.data.providerFailureFingerprint===fingerprint;
        });
        e.tasks.pauseForInference(task,run,a.call,undefined,matching.length+1>=PROVIDER_CLUSTER_FAILURES?undefined:'report');
        return;
      }
      e.tasks.pauseForInference(task,run,a.call,retry??undefined);
    });
  };
  let state:DurableRunState='fault',reason:string|undefined;
  let harness:Harness|undefined;
  // A stopping processor closes the harness: Pi Durable aborts the running
  // request or tool and writes no outcome, so the unfinished turn reruns at
  // the next start, as after a crash.
  let interrupted=false;
  const interrupt=()=>{interrupted=true;void harness?.close(context).catch(()=>{});};
  options.interrupt?.addEventListener('abort',interrupt,{once:true});
  try{
    harness=await Harness.open(await openNodeSqliteStorage(file),harnessOptions,context);
    if(options.interrupt?.aborted)interrupt();
    root=await harness.root(context,{agent:{model:{provider:options.model.provider,modelId:options.model.id},thinkingLevel:options.thinkingLevel}});
    const agent=await root.agent(context);
    if(agent.model?.modelId!==options.model.id||agent.model?.provider!==options.model.provider||agent.thinkingLevel!==options.thinkingLevel){
      record('durable_model_change',{from:agent.model??null,to:{provider:options.model.provider,modelId:options.model.id}});
      await root.configure({model:{provider:options.model.provider,modelId:options.model.id},thinkingLevel:options.thinkingLevel},context);
    }
    const unfinishedWriting=admitted.unfinishedWriting;
    const startupData=()=>({task,role,assignment:admitted.assignment,memoir:memoirName,index:e.store.get(t.memoir)!.data.index,required:admitted.required,...(t.data.batch?{batch:t.data.batch}:{}),scratchpad:admitted.scratchpad,handoff:admitted.handoff,unfinishedChildren:admitted.unfinishedChildren,
      ...(unfinishedWriting?{unfinishedWriting:unfinishedWriting.required?unfinishedWriting:'No retained drafts.'}:{}),
      ...(admitted.editor?{editor:admitted.editor}:{}),...(admitted.stage?{stage:admitted.stage}:{}),
      ...(t.data.assignmentSource?{assignmentRecord:t.data.assignmentSource}:{}),...(options.testMode?{testMode:{enabled:true,feedback:{operation:'feedback'},finalReflectionRequired:true,help:'sys_testing'}}:{})});
    // Whether the transcript's last tool call took effect, from its receipt and
    // delivered result: a resumed session need not inspect state to learn it.
    // A call with neither has no record of running and is reported unknown.
    const lastOperation=(messages:readonly Message[])=>{
      const call=(messages.findLast(m=>m.role==='assistant'&&m.content.some(c=>c.type==='toolCall')) as AssistantMessage|undefined)?.content.findLast(c=>c.type==='toolCall');
      if(call?.type!=='toolCall')return {};
      const result=messages.find(m=>m.role==='toolResult'&&m.toolCallId===call.id) as {isError:boolean}|undefined;
      return {lastOperation:{tool:call.name,call:call.id,applied:committed(call.id)||(result?!result.isError:'unknown')}};
    };
    // Every input names its task and records as the session's tools do.
    const processingResumed=(messages:readonly Message[])=>shown({event:'processing_resumed',task,session:admitted.session,...lastOperation(messages),...currentReview()});
    // What a resumed session hears first, by why it stopped.
    const resumed=()=>{
      const r=e.store.get(run)!,failure=r.data.inferenceFailure;
      // An interrupted wait replays itself. Only a completed wait needs a
      // new call to receive the answer after the administrator's decision.
      if(r.data.waitingForSave&&!unfinished.length)return {...processingResumed(transcript),
        next:{operation:'wait',arguments:{batch:r.data.waitingForSave},reason:'Receive the reply to your private save before closing.'}};
      return prior?.state==='waiting_revision'?shown({event:e.store.get(e.store.get<Task>(task)!.data.stage??'')?.data.dependencyDelta?'dependency_delta':'review_revision_available',task,operation:'review_stage',...currentReview()})
        :failure?shown({event:'inference_continuation',task,session:admitted.session,failedCall:failure.call,outcome:failure.notDispatched?'not_dispatched':'generation_failed',toolsDispatched:false,...currentReview(),
          continuation:'Continue this same task from the prior complete input. The failed assistant proposal executed no tools. Earlier delivered results and effects remain; raw failure evidence is retained in task history.'})
        :processingResumed(transcript);
    };
    // Unfinished submissions (a run cut off by a crash) continue as they are;
    // otherwise the session starts, or resumes after a pause, with one input.
    // Request IDs make each input exactly-once across crashes.
    const unfinished=(await harness.inspect(context)).submissions.filter(s=>s.conversationId===root!.id);
    const transcript=memoirView((await root.context(context)).messages);
    const started=transcript.some(m=>m.role==='user');
    const releaseFingerprint=String(e.store.get('system')!.data.fingerprint);
    const review=currentReview();
    const stageKey=started&&review.stage?`:${review.stage}:${review.operation}`:'';
    const inputKey=`${started?'refresh':'start'}:${releaseFingerprint}:${prior?.state??'new'}${stageKey}`;
    // A composed input is replayed until it reaches the transcript, so a crash
    // cannot lose credited teaching; a later resume of the same kind composes
    // its own, keyed by the transcript it follows (#357).
    const recorded=e.store.receipt(run,`instruction-input:${inputKey}`),stored=recorded&&JSON.stringify(recorded.output);
    const turn=started&&transcript.some(m=>m.role==='user'&&m.content===stored)?`:${transcript.length}`:'';
    const input=e.store.delivery(()=>e.store.effect(run,`instruction-input:${inputKey}${turn}`,[inputKey],()=>{
      const pages=started?[...e.systemRefreshPages(admitted.token),...admitted.required]:
        [admitted.entry,...admitted.required,...(admitted.handoff?instructions.continuation??[]:[])];
      if(prior?.state==='paused')
        if(e.store.get('sys_resource-state')?.state==='active')pages.push('sys_resource-state');
      if(started){const requiredReads=instructionReads(e,admitted.token,pages);return shown({...resumed(),...(requiredReads.length?{requiredReads}:{})});}
      const deliveredInstructions=deliverInstructions(e,admitted.token,pages);
      return shown({...startupData(),startupReading:'Memoir supplies required instructions first, then required memoir pages, with dependencies before dependents.',deliveredInstructions});
    }),value=>{
      const alreadyPresent=transcript.some(m=>m.role==='user'&&m.content===JSON.stringify(value));
      if(unfinished.length&&(alreadyPresent||!('deliveredInstructions' in value)&&!('requiredReads' in value)))return;
      const message:Message={role:'user',content:JSON.stringify(alreadyPresent?resumed():value),timestamp:Number.MAX_SAFE_INTEGER};
      const admission=admissionFor(transcript,options.contextCeiling,responseReserve).inspect([...transcript,message]);
      if(!admission.admitted){refusedAdmission=admission;
        fail('context_admission','Mandatory instruction input does not fit this intact context; no instruction credit was committed.');}
    });
    // An interrupted submission can resume a generation before ordinary resume
    // input. Queue refreshed instructions as steering first; the stable request
    // id and retained payload cover a crash between our DB and Durable's DB.
    const inputAlreadyPresent=transcript.some(message=>message.role==='user'&&message.content===JSON.stringify(input));
    const resumeInput=inputAlreadyPresent?resumed():input;
    if(started&&!inputAlreadyPresent&&'requiredReads' in input)refreshedInput=JSON.stringify(input);
    if(started&&unfinished.length&&!inputAlreadyPresent&&'requiredReads' in input)
      await root.submit({type:'input',content:JSON.stringify(input),whenBusy:'steer',requestId:`${run}:instructions:${releaseFingerprint}${turn}`},context);
    let next=unfinished.length?(await harness.submission(unfinished[0]!.id,context))!:await root.submit(started
      ?{type:'input',content:JSON.stringify(resumeInput),requestId:`${run}:resume:${e.store.get(run)!.data.resumes??0}`}
      :{type:'input',content:JSON.stringify(input),requestId:`${run}:start`},context);
    { const r=e.store.get(run)!;if(r.data.inferenceFailure){delete r.data.inferenceFailure;e.store.put(r);} }
    harness.resume();
    let boundaries=0;
    for(let continuation=0;;continuation++){
      const settled=await next.wait(context);
      const status=e.tasks.status(task).state;
      // An approving reviewer waits for a dependency recheck only while its
      // context has room below the warning threshold for one (#528).
      if(status==='approved'){
        const messages=(await root.context(context)).messages;
        if(admissionFor(messages,options.contextCeiling,responseReserve).inspect(messages as Message[]).inputAllowance<options.contextCeiling*.5){state='waiting_revision';break;}
        e.tasks.releaseApproved(task);state='finished';break;
      }
      if(status!=='running'){state=status as DurableRunState;break;}
      if(interrupted){state='interrupted';break;}
      if(waitingRevision){state='waiting_revision';break;}
      if(pausedAfterTurn){state='paused';reason=pausedAfterTurn;break;}
      const unanswered=settled.status==='unanswered'?{reason:settled.reason,detail:settled.detail}:undefined;
      const code=refusalCode(unanswered?.detail);
      if(code&&pauseCodes.includes(code)){state='paused';reason=code;break;}
      // A request cut off by a crash is resent with the model it was pinned to;
      // if that model is no longer configured, Pi Durable fails it with
      // no_model and the session continues on the configured model.
      if(unanswered?.reason==='no_model'&&continuation<1){
        next=await root.submit({type:'input',content:JSON.stringify(processingResumed((await root.context(context)).messages)),requestId:`${run}:model:${e.store.get(run)!.data.resumes??0}`},context);
        continue;
      }
      // A round that ended at a terminate whose reason a crash erased (a pause
      // that has cleared, or a revision that has arrived): the session goes on.
      const transcript=(await root.context(context)).messages;
      if(!unanswered&&transcript.at(-1)?.role==='toolResult'&&boundaries<2){
        if(pauseAfterTurn()){state='paused';reason=pausedAfterTurn;break;}
        const verdict=(transcript.at(-1) as {toolName?:string}).toolName==='review_verdict';
        next=await root.submit({type:'input',content:JSON.stringify(verdict?shown({event:'review_revision_available',task,operation:'review_stage',...currentReview()}):processingResumed(transcript)),
          requestId:`${run}:boundary:${e.store.get(run)!.data.resumes??0}:${boundaries++}`},context);
        continue;
      }
      // A provider failure: no tool ran from it. A temporary one pauses the
      // shared resource and retries later; anything else waits for an
      // administrator (provider-recovery.md).
      const failed=attempt?.failed;
      if(unanswered?.reason==='model_error'&&!code&&attempt&&failed){
        inferenceFailure(attempt,failed);state=e.tasks.status(task).state==='fault'?'fault':'paused';reason='inference_attention';break;
      }
      reason=code??(unanswered?JSON.stringify(unanswered):'The model stopped twice without an explicit safe close.');
      e.tasks.alarm(task,reason,undefined,code==='context_admission'?refusedAdmission:undefined,heldBy);state='fault';break;
    }
  }catch(error){
    // An interrupted session's unfinished turn is not a failure.
    if(interrupted&&!terminalTask.includes(e.tasks.status(task).state)&&e.tasks.status(task).state!=='fault')state='interrupted';
    else if(error instanceof MemoirError&&pauseCodes.includes(error.code)){state='paused';reason=error.code;}
    else{noteHold(error);if(!terminalTask.includes(e.tasks.status(task).state)&&e.tasks.status(task).state!=='fault')e.tasks.alarm(task,error instanceof Error?error.message:'Unknown runner failure',undefined,error instanceof MemoirError&&error.code==='context_admission'?refusedAdmission:undefined,heldBy);
    state=e.tasks.status(task).state as DurableRunState;}
  }finally{
    options.interrupt?.removeEventListener('abort',interrupt);
    releaseTurn();if(reserved&&!fenced())e.funding.abandonCallReservation(task,reserved);
    try{await harness?.close(context);}catch(error){if(!fenced())record('durable_report',{message:error instanceof Error?error.message:String(error)});}
    // Closing waits for an in-flight request, which may have taken a turn.
    releaseTurn();if(reserved&&!fenced())e.funding.abandonCallReservation(task,reserved);
  }
  // A source hold preserves its last committed task/usage state and runtime
  // evidence. It is not successful completion or provider-charge settlement.
  if(fenced())return {run,task,state:'paused',calls:calls(),reason:'unit_fenced'};
  const finalState=e.tasks.status(task).state;
  if(options.testMode&&!['paused','waiting_revision','interrupted'].includes(state))closeDogfood(e,admitted.session,['finished','pending'].includes(finalState)&&reflected());
  const r=e.store.get(run)!;
  // An interrupted session stays `running`, as a crash leaves it: the next
  // start resumes it and resends its cut-off request, already settled.
  r.state=state==='interrupted'?'running':state==='paused'?'paused':state==='waiting_revision'&&['running','waiting_revision','approved'].includes(finalState)?'waiting_revision':finalState;
  r.data.calls=calls();r.data.owner=null;r.data.pauseReason=state==='paused'?reason:null;
  // Preserve the shared availability cause beside this runner's local pause.
  const server=!!memoirAvailability(e.store,t.memoir);
  if(r.state==='paused')record('runner_paused',{reason,...(server?{server:true}:{})});
  if(state==='interrupted')record('runner_interrupted',{});
  e.store.put(r);
  // The durable file holds only in-flight work; Memoir's database keeps the
  // effects and evidence once the session has ended.
  if(!live.includes(r.state))removeFile(file);
  // Availability may return while this session pauses. Publish a wake hint
  // after the paused record and released claim are durable.
  if(live.includes(r.state))e.notifyResourceChange();
  return {run,task,state:state==='interrupted'?state:r.state as DurableRunState,calls:r.data.calls,...(reason?{reason}:{})};
}
