import {validDollarAccounting,USD_BASIS,type DollarAccounting} from './dollar-accounting.ts';
import {HostSuspension} from './host-suspension.ts';
/** Foreground-only local composition. Durable records own work; filesystem
 * notifications are disposable hints checked against committed SQLite state. */
import {existsSync,renameSync,watch,writeFileSync,type FSWatcher} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {ownLocalInstance,removeStaleOwner} from './local-ownership.ts';
import {Engine,type Task} from './engine/core.ts';
import {fail,MemoirError,unitWriteError} from './store.ts';
import {openOperatorUnit} from './unit-operator.ts';
import {openHostStateFile} from './host-state-file.ts';
import type {HostState} from './host-state.ts';
import {privateFile} from './private-files.ts';
import {ConnectionError} from './connection-error.ts';
import {Dispatcher,perMemoirLimit} from './dispatcher.ts';
import type {RunnerOptions} from './runner.ts';
import {lostRequestCharge,reconcileDurableRunners,type DurableHost} from './durable-runner.ts';
import {memoirAvailability,recordUnexpectedFailure} from './availability.ts';
import {resolveJson} from './content.ts';

export interface ProcessingConfig {
  /** Omit to process the descriptor-selected ordinary memoir and its editor memory. */
  ordinaryMemoirs?:string[];
  /** Host-wide parallel model/tool turns, at most and by default sixteen. */
  parallelTurns?:number;
  /** Work of one ordinary memoir executing at once, at most `maxParallelTurns`, by default eight. */
  perMemoirLimit?:number;
  version:1;runtime:string;privateStateRoot:string;resource:string;
  accounting:{kind:'configured-per-call';microdollars:number}|DollarAccounting;
  /** Run/time bounds may be null; native processing always requires finite call ceilings. */
  limits:{maxRuns:number|null;maxCalls:number|null;maxCallsPerRun:number|null;contextCeiling:number;responseReserve:number;durationMs:number|null;recoveryIntervalMs:number};
}
export const maxParallelTurns=16;
/** The processor's load snapshot in the instance directory, for `local-admin.ts load`. */
export const LOAD_FILE='processing-load.json';
const loadInterval=2_000,loadHeartbeat=30_000;
/** After a stop, in-flight requests have this long to answer before they are
 * cut off and their sessions left to resume at the next start, as after a
 * crash, so a stop ends well within a deploy's grace (#114). Tests shorten it. */
export const stopLimits={interruptAfterMs:10_000};
const object=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function parseProcessingConfig(value:unknown):ProcessingConfig{
  const c=value as ProcessingConfig;
  if(!object(c,['version','runtime','privateStateRoot','resource','accounting','limits',...(Object.hasOwn(c??{},'ordinaryMemoirs')?['ordinaryMemoirs']:[]),...['parallelTurns','perMemoirLimit'].filter(k=>Object.hasOwn(c??{},k))])||c.version!==1||
    ![c.runtime,c.privateStateRoot,c.resource].every(v=>typeof v==='string'&&!!v.trim())||
    !(c.accounting?.kind==='configured-per-call'?object(c.accounting,['kind','microdollars']):validDollarAccounting(c.accounting))||
    !object(c.limits,['maxRuns','maxCalls','maxCallsPerRun','contextCeiling','responseReserve','durationMs','recoveryIntervalMs']))fail('processing_config');
  if(c.ordinaryMemoirs!==undefined&&(!Array.isArray(c.ordinaryMemoirs)||
    !c.ordinaryMemoirs.every(v=>typeof v==='string'&&!!v.trim())||new Set(c.ordinaryMemoirs).size!==c.ordinaryMemoirs.length))fail('processing_memoir_selection');
  const positive=(v:unknown,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&Number(v)>0&&Number(v)<=max;
  const ceiling=(v:unknown,max:number)=>v===null||positive(v,max);
  if(c.parallelTurns!==undefined&&!positive(c.parallelTurns,maxParallelTurns))fail('processing_parallel_turns');
  if(c.perMemoirLimit!==undefined&&!positive(c.perMemoirLimit,maxParallelTurns))fail('processing_per_memoir_limit');
  if(!(c.accounting.kind==='configured-per-call'?positive(c.accounting.microdollars):validDollarAccounting(c.accounting))||
    !ceiling(c.limits.maxRuns,1000)||!ceiling(c.limits.maxCalls,100000)||
    !ceiling(c.limits.maxCallsPerRun,10000)||!positive(c.limits.contextCeiling,10000000)||
    !positive(c.limits.responseReserve)||c.limits.responseReserve>=c.limits.contextCeiling||
    !ceiling(c.limits.durationMs,86400000)||!positive(c.limits.recoveryIntervalMs,3600000)||c.limits.recoveryIntervalMs<100)fail('processing_limits');
  return structuredClone(c);
}
/** Ordinary processing retains runaway-call controls, independent of run/time cutoffs. */
export function requireCallCeilings(limits:ProcessingConfig['limits']){
  if([limits.maxCalls,limits.maxCallsPerRun].some(v=>v===null))fail('supervised_test_mode_required');
}

export type ExecuteWorker=(engine:Engine,task:string,limits:Omit<RunnerOptions,'model'|'stream'|'thinkingLevel'|'connection'>)=>Promise<unknown>;
/** One task held for the administrator while this process keeps serving the
 * rest: `fault` after an alarm, `failed` after a worker-recorded failure, or
 * `inference_attention` for a Pi Durable session held after a provider failure. */
export interface HeldTask {task:string;memoir:string;reason:'fault'|'failed'|'inference_attention';at:string;}

export class LocalProcessing {
  readonly engine:Engine;
  readonly config:ProcessingConfig;
  readonly memoirs:ReadonlySet<string>;
  readonly ordinaryMemoirs:readonly string[];
  /** Parallel model/tool turns, shared by startup and calls; also the dispatcher's capacity. */
  get parallelTurns(){return this.config.parallelTurns??maxParallelTurns;}
  get perMemoirLimit(){return this.config.perMemoirLimit??perMemoirLimit;}
  readonly metrics={changeChecks:0,reconciliations:0,runs:0,calls:0,peakCalls:0,hints:0};
  private dispatcher?:Dispatcher;
  private readonly releaseOwner:()=>void;
  /** The ownership file a crashed or rebooted predecessor left, removed at start. */
  readonly staleOwner:{operation?:string;started?:string}|null;
  private readonly execute:ExecuteWorker;
  private readonly errors:{task:string;code:string}[]=[];
  private readonly held:HeldTask[]=[];
  private readonly onHold?:(held:HeldTask)=>void;
  private watcher?:FSWatcher;private hostWatcher?:FSWatcher;private recovery?:ReturnType<typeof setInterval>;private deadline?:ReturnType<typeof setTimeout>;
  private hint?:ReturnType<typeof setTimeout>;private version:unknown;private hostVersion:unknown;
  private host!:HostState;
  private loadPath!:string;private loadTimer?:ReturnType<typeof setTimeout>;private loadBeat?:ReturnType<typeof setInterval>;private loadWritten=0;private lastLoad='';
  private activeTurns=0;private readonly turnQueue:{call:boolean;resolve:(release:()=>void)=>void;reject:(e:unknown)=>void}[]=[];
  private readonly running=new Map<string,Promise<unknown>>();
  private runLimitReached=false;
  private stopReason:string|null=null;private stoppedResolve!:()=>void;private readonly stopped:Promise<void>;
  private readonly interruption=new AbortController();private interruptTimer?:ReturnType<typeof setTimeout>;
  private readonly started=performance.now();private readonly cpu=process.cpuUsage();private readonly usage=process.resourceUsage();
  private closed=false;
  private initiallyReconciled=false;
  private readonly durable:DurableHost;
  /** Sleep, a paused machine or SIGSTOP: observed here, used by the dispatcher
   * and by each session's failure handling. */
  readonly suspension!:HostSuspension;private readonly ownsSuspension:boolean;
  constructor(directory:string,config:ProcessingConfig,execute:ExecuteWorker,options:{unitHostState:string;onHold?:(held:HeldTask)=>void;testMode?:boolean;feedback?:unknown;feedbackTransport?:unknown;suspension?:HostSuspension}){
    this.config=parseProcessingConfig(config);this.execute=execute;this.onHold=options?.onHold;
    this.ownsSuspension=!options?.suspension;
    if(options?.feedback||options?.feedbackTransport)fail('unit_processing_feedback_unsupported');
    requireCallCeilings(this.config.limits);
    if(!options?.unitHostState)fail('host_state_missing');
    const inspected=openOperatorUnit(directory,true);
    let status:{directory:string;database:string;memoir:string};
    try{
      const descriptor=inspected.store.unit!;
      if(this.config.ordinaryMemoirs!==undefined&&(this.config.ordinaryMemoirs.length!==1||this.config.ordinaryMemoirs[0]!==descriptor.memoir))fail('processing_memoir_selection');
      status={directory:dirname(inspected.databasePath),database:inspected.databasePath,memoir:descriptor.memoir};
    }finally{inspected.close();}
    if(existsSync(join(status.directory,'processing-owner.json')))privateFile(join(status.directory,'processing-owner.json'));
    this.staleOwner=removeStaleOwner(status.directory);
    this.releaseOwner=ownLocalInstance(status.directory);
    let engine:Engine|undefined;
    try{
      // Update and processing share ownership: recheck after acquiring it.
      engine=openOperatorUnit(status.directory);
      if(engine.store.unit!.memoir!==status.memoir)fail('processing_memoir_selection');
      this.host=openHostStateFile(options.unitHostState);engine.attachResourceState(this.host);engine.attachFeedbackState(this.host);
      if(engine.resource(config.resource)?.kind!=='resource')fail('resource_unconfigured');
      this.memoirs=new Set([engine.store.unit!.memoir,engine.store.unit!.editor.scope]);this.ordinaryMemoirs=[engine.store.unit!.memoir];
      this.engine=engine;
      // Scribes' page changes are indexed here, in the process that made them.
      engine.enableSearchIndexing();
      // The reading service waits at most 5 s for this process's write lock
      // (#809): name the transactions that come near it.
      engine.store.slowTransaction={ms:2000,log:(ms,callers)=>console.log(JSON.stringify({processing:'slow_transaction',ms,callers}))};
      for(const memoir of this.ordinaryMemoirs){
        const basis=engine.store.get(`budget:${memoir}`)?.data.accountingBasis;
        if((basis===USD_BASIS)!==(this.config.accounting.kind==='api-equivalent'))fail('accounting_cutover_required','An explicit drained-pool USD cutover is required; historical synthetic amounts cannot be converted implicitly.');
      }
      // Durable sessions live beside the database. Those whose process is gone
      // resume (their lost requests settled first); files of sessions that can
      // no longer resume are removed.
      this.durable={storageDir:join(status.directory,'durable'),lostRequestCharge:lostRequestCharge(this.config.accounting.kind==='configured-per-call'?this.config.accounting.microdollars:this.config.accounting.unknownUsageMicrodollars)};
      const orphans=new Set(reconcileDurableRunners(engine,this.durable.storageDir,this.durable.lostRequestCharge).orphans);
      for(const memoir of this.memoirs){
        engine.configureInternalExecution(memoir,config.resource,!!options.testMode);
        for(const task of engine.store.db.prepare(`SELECT data,refs FROM records INDEXED BY records_unfinished_tasks
          WHERE kind='task' AND memoir=? AND state NOT IN ('finished','failed','stopped')`).all(memoir)){
          const data=resolveJson(engine.store.db,task) as Task;
          if(data.role!=='external'&&(data.resource!==config.resource))fail('processing_task_config_mismatch');
        }
      }
      this.stopped=new Promise(resolve=>{this.stoppedResolve=resolve;});
      // Observation begins here, after this constructor's own synchronous
      // work, which is not a suspension however long it took.
      this.suspension=options.suspension??new HostSuspension({onSuspension:i=>console.log(JSON.stringify({processing:'host_suspended',from:new Date(i.from).toISOString(),to:new Date(i.to).toISOString(),ms:i.to-i.from}))});
      this.dispatcher=new Dispatcher(engine,{memoirs:[...this.memoirs],ordinary:this.ordinaryMemoirs,
        capacity:this.parallelTurns,perMemoir:this.perMemoirLimit,orphans,run:(task,resumeRun)=>this.run(task,resumeRun),onError:(task,error)=>this.error(task,error),
        onLoad:()=>this.loadChanged(),suspension:this.suspension});
      this.loadPath=join(status.directory,LOAD_FILE);
      this.loadBeat=setInterval(()=>this.writeLoad(),loadHeartbeat);this.loadBeat.unref?.();
      // Subscribe before the initial snapshot/reconciliation. A coalesced/lost
      // notification is recovered by the cheap committed-version backstop.
      const observe=(database:string)=>watch(dirname(database),(_event,name)=>{
        if(name!==null&&!String(name).startsWith(basename(database)))return;
        this.metrics.hints++;if(!this.hint&&!this.stopReason)this.hint=setTimeout(()=>{this.hint=undefined;void this.checkChanges().catch(e=>this.error('',e));},20);
      });
      this.watcher=observe(status.database);
      this.watcher.on('error',e=>this.error('',e));
      this.hostWatcher=observe(this.host.db.location()!);this.hostWatcher.on('error',e=>this.error('',e));this.hostVersion=this.host.db.prepare('PRAGMA data_version').get()!.data_version;
      this.version=engine.store.db.prepare('PRAGMA data_version').get()!.data_version;
      this.recovery=setInterval(()=>{void this.checkChanges().catch(e=>this.error('',e));},config.limits.recoveryIntervalMs);
      if(config.limits.durationMs!==null)this.deadline=setTimeout(()=>this.stop('duration_limit'),config.limits.durationMs);
    }catch(error){if(this.ownsSuspension)this.suspension?.stop();this.dispatcher?.dispose();if(this.loadBeat)clearInterval(this.loadBeat);this.watcher?.close();this.hostWatcher?.close();engine?.close();this.host?.close();this.releaseOwner();throw error;}
  }
  /** Rewrites the load snapshot when it changed, at most every two seconds. */
  private loadChanged(){
    if(this.loadTimer||this.stopReason||JSON.stringify(this.dispatcher!.load())===this.lastLoad)return;
    const wait=this.loadWritten+loadInterval-Date.now();
    if(wait<=0){this.writeLoad();return;}
    this.loadTimer=setTimeout(()=>{this.loadTimer=undefined;this.writeLoad();},wait);this.loadTimer.unref?.();
  }
  /** Counts by memoir ID only: local-admin adds names and session counts. */
  private writeLoad(){
    try{
      const load=this.dispatcher!.load(),temporary=`${this.loadPath}.${process.pid}.tmp`;
      writeFileSync(temporary,JSON.stringify({at:new Date().toISOString(),...load})+'\n',{mode:0o600});renameSync(temporary,this.loadPath);
      this.lastLoad=JSON.stringify(load);this.loadWritten=Date.now();
    }catch{/* A snapshot that cannot be written ages and shows as stale; processing goes on. */}
  }
  /** A task this process saw held for the administrator. It is not relaunched;
   * the durable record (its `fault` state and active incident, or its runner's
   * `inferenceAttention`) is what the recovery commands act on. */
  private hold(task:string,reason:'fault'|'failed'|'inference_attention'){
    const held={task,memoir:this.engine.store.get(task)?.memoir??'',reason,at:this.engine.now()};
    if(this.held.length<100)this.held.push(held);
    this.onHold?.(held);
  }
  private error(task:string,error:unknown){
    error=unitWriteError(error);
    if(error instanceof MemoirError&&error.code==='unit_fenced'){this.stop('unit_fenced');return;}
    if(this.errors.length<100)this.errors.push({task,code:error instanceof MemoirError||error instanceof ConnectionError?error.code:'processing_error'});
    // Dispatcher callbacks can discover failure after the last admitted promise
    // settles. Do not label that failure a clean invocation-limit pause.
    if(this.stopReason==='run_limit')this.stopReason='error';
    recordUnexpectedFailure(this.engine.store,'processor',this.engine.now());
    this.stop('error');
  }
  private run(task:string,resumeRun?:string):Promise<unknown>{
    const old=this.running.get(task);
    if(old){
      // Handoff notifies the dispatcher before the old invocation settles.
      // A pending-task dispatch must then start its successor, not mistake the
      // resumed predecessor's promise for execution of that fresh session.
      if(!resumeRun&&this.engine.tasks.status(task).state==='pending')return old.then(result=>
        this.engine.tasks.status(task).state==='pending'?this.run(task):result);
      return old;
    }
    if(this.stopReason)return Promise.reject(new MemoirError('resource_pause','Foreground processing paused.'));
    const record=this.engine.store.get<Task>(task);
    if(this.config.limits.maxRuns!==null&&this.metrics.runs>=this.config.limits.maxRuns){
      this.runLimitReached=true;
      // An unrelated admission refusal must not pause work already admitted,
      // including a deferred execute that has not started its first session yet.
      // Required children (including inherited results) use the existing global
      // settled pause, so their live parent cannot wait for an unstarted worker.
      const required=!!record?.parent&&this.running.has(record.parent)||[...this.running.keys()].some(parent=>
        this.engine.store.list('child-result',{parent}).some(r=>r.state!=='superseded'&&r.data.child===task));
      if(required||!this.running.size)this.stop('run_limit');
      // Keep the dispatch callback occupied until settlement. Resource remains
      // available to admitted work; the dispatcher must not retry this
      // refused admission in a microtask loop while that work is in flight.
      return this.stopped.then(()=>{throw new MemoirError('resource_pause','Foreground worker invocation limit reached.');});
    }
    if(!record||!this.memoirs.has(record.memoir)||record.data.role==='external'||record.data.resource!==this.config.resource)fail('processing_task_config_mismatch');
    this.metrics.runs++;
    let admitted=resumeRun?Number(this.engine.store.get(resumeRun)!.data.calls):0;
    const execution=Promise.resolve().then(()=>this.execute(this.engine,task,{
      maxCalls:this.config.limits.maxCallsPerRun,contextCeiling:this.config.limits.contextCeiling,responseReserve:this.config.limits.responseReserve,
      resumeRun,
      // Enrollment belongs to the task's original preparation. Old tasks can
      // finish unchanged; enrolled continuations keep their reflection duty
      // even if the operator stops enrolling newly created work.
      testMode:record.data.required.includes('sys_testing'),
      ...(this.config.accounting.kind==='api-equivalent'?{dollarAccounting:this.config.accounting}:this.parallelTurns>1?{callAllocationBound:this.config.accounting.microdollars}:{}),
      durable:this.durable,interrupt:this.interruption.signal,suspension:this.suspension,
      acquireStartup:()=>this.acquireTurn(false),acquireCall:async()=>{
        if(this.config.limits.maxCallsPerRun!==null&&admitted>=this.config.limits.maxCallsPerRun){this.stop('per_run_call_limit');throw new MemoirError('resource_pause','Configured per-run bound reached.');}
        const release=await this.acquireTurn(true);admitted++;return release;
      },
      // Every request that reached the provider is charged the per-call amount,
      // failed or not (D-523, as D-519 for a lost one), so a failure's charge is
      // known and a temporary one retries by itself. The runner still records
      // zero for a failed subscription request (D-447) and for a request never
      // dispatched.
      charge:()=>this.config.accounting.kind==='configured-per-call'?this.config.accounting.microdollars:null
    })).then(result=>{
      if(result&&typeof result==='object'&&'reason' in result&&result.reason==='unit_fenced'){this.stop('unit_fenced');return result;}
      // A task fault (a session_alarm or a worker-recorded execution failure)
      // or a session held after a provider failure that is not temporary holds
      // that task alone (D-562). Its incident or hold waits for the
      // administrator; the processor goes on serving every other task and
      // memoir. The engine's own serious-alarm check keeps the faulted task's
      // memoir from dispatching new work until host repair.
      const state=this.engine.tasks.status(task).state;
      if(['fault','failed'].includes(state))this.hold(task,state as 'fault'|'failed');
      else if(this.engine.store.list('runner',{parent:task}).some(r=>r.data.inferenceAttention&&!r.data.providerRetry))this.hold(task,'inference_attention');
      return result;
    }).finally(()=>{
      this.running.delete(task);
      if(this.runLimitReached&&!this.running.size)this.stop('run_limit');
    });
    this.running.set(task,execution);return execution;
  }
  private acquireTurn(call:boolean):Promise<()=>void>{
    return new Promise((resolve,reject)=>{this.turnQueue.push({call,resolve,reject});this.pump();});
  }
  private pump(){
    if(this.stopReason){for(const q of this.turnQueue.splice(0))q.reject(new MemoirError('resource_pause','Foreground processing paused.'));return;}
    if(this.activeTurns>=this.parallelTurns||!this.turnQueue.length)return;
    if(this.config.limits.maxCalls!==null&&this.metrics.calls>=this.config.limits.maxCalls){this.stop('call_limit');return;}
    // Startup and model/tool turns share the configured FIFO capacity. Parallel
    // turns reserve their conservative allocation atomically before inference dispatch.
    const next=this.turnQueue.shift()!;this.activeTurns++;
    if(next.call){this.metrics.calls++;this.metrics.peakCalls=Math.max(this.metrics.peakCalls,this.activeTurns);}
    let released=false;
    next.resolve(()=>{if(released)return;released=true;this.activeTurns--;this.pump();});
    this.pump();
  }
  async reconcile(){
    if(this.stopReason)return;
    try{this.engine.store.requireActiveUnit();}catch(error){if(error instanceof MemoirError&&error.code==='unit_fenced'){this.stop('unit_fenced');return;}throw error;}
    if(!this.initiallyReconciled){
      this.initiallyReconciled=true;
      // Only an unsettled allocation charge, which pauses its whole memoir's
      // accounting, holds the processor at start. Active incidents and held
      // sessions are task-scoped: the ready line and summary report them under
      // `attention`, their tasks stay held, and other work proceeds (D-562).
      if(this.attention().unknownUsage.count){this.stop('needs_attention');return;}
    }
    this.metrics.reconciliations++;
    this.engine.notifyResourceChange();this.engine.recheckTaskResults();
    await this.dispatcher!.reconcile();
  }
  async checkChanges(){
    if(this.stopReason)return;this.metrics.changeChecks++;
    const version=this.engine.store.db.prepare('PRAGMA data_version').get()!.data_version;
    const hostVersion=this.host.db.prepare('PRAGMA data_version').get()!.data_version;
    if(version!==this.version||hostVersion!==this.hostVersion){
      this.version=version;this.hostVersion=hostVersion;await this.reconcile();
    }
  }
  /** Waits for currently runnable work, not tomorrow's deadline or new intake. */
  async drain(){
    await this.reconcile();
    let previous=-1;
    while(true){
      await this.settle();
      await new Promise(resolve=>setImmediate(resolve));
      await this.checkChanges();
      if(!this.running.size&&previous===this.engine.store.writes){
        // Work the dispatcher holds for the settle period after a suspension
        // is still currently runnable work.
        const settle=this.stopReason?0:this.suspension.settleRemainingMs();
        if(!settle)break;
        await new Promise(resolve=>setTimeout(resolve,settle));await this.dispatcher!.reconcile();
      }
      previous=this.engine.store.writes;
    }
    return this.summary();
  }
  async watch(){await this.reconcile();await this.stopped;await this.settle();return this.summary();}
  stop(reason='operator_stop'){
    if(this.stopReason)return;this.stopReason=reason;
    this.dispatcher?.dispose();if(this.loadTimer)clearTimeout(this.loadTimer);if(this.loadBeat)clearInterval(this.loadBeat);
    // The monitor keeps observing until close: a request cut off while the
    // processor stops is still settled by its session.
    this.watcher?.close();this.hostWatcher?.close();if(this.recovery)clearInterval(this.recovery);if(this.deadline)clearTimeout(this.deadline);if(this.hint)clearTimeout(this.hint);
    this.engine.pauseProcessing();this.pump();this.stoppedResolve();
    this.interruptTimer=setTimeout(()=>this.interruption.abort(),stopLimits.interruptAfterMs);this.interruptTimer.unref?.();
  }
  private async settle(){await this.dispatcher?.idle();await Promise.allSettled(this.running.values());}
  /** Bounded actionable pointers. Called at startup and requested summaries,
   * never on an unchanged idle-version check. */
  attention(){
    const selected=[...this.memoirs],placeholders=selected.map(()=>'?').join(',');
    const group=(kind:string,state:string)=>{
      const count=Number(this.engine.store.db.prepare(`SELECT COUNT(*) AS n FROM records WHERE kind=? AND state=? AND memoir IN (${placeholders})`).get(kind,state,...selected)!.n);
      const first=this.engine.store.db.prepare(`SELECT id,parent,json_extract(data,'$.task') AS task FROM records
        WHERE kind=? AND state=? AND memoir IN (${placeholders}) ORDER BY rowid LIMIT 20`).all(kind,state,...selected);
      return {count,first};
    };
    const inferenceRows=this.engine.store.db.prepare(`SELECT id,parent AS task FROM records WHERE kind='runner' AND memoir IN (${placeholders}) AND json_extract(data,'$.inferenceAttention') IS NOT NULL AND json_extract(data,'$.providerRetry') IS NULL ORDER BY rowid LIMIT 21`).all(...selected);
    const inferenceCount=Number(this.engine.store.db.prepare(`SELECT COUNT(*) AS n FROM records WHERE kind='runner' AND memoir IN (${placeholders}) AND json_extract(data,'$.inferenceAttention') IS NOT NULL AND json_extract(data,'$.providerRetry') IS NULL`).get(...selected)!.n);
    return {incidents:group('incident','active'),unknownUsage:group('usage','unknown'),inferenceAttention:{count:inferenceCount,first:inferenceRows.slice(0,20)},
      availability:this.ordinaryMemoirs.map(memoir=>({memoir,...memoirAvailability(this.engine.store,memoir)}))};
  }
  summary(){
    const placeholders=[...this.memoirs].map(()=>'?').join(',');
    const tasks=this.engine.store.db.prepare(`SELECT state,COUNT(*) AS count FROM records WHERE kind='task' AND memoir IN (${placeholders}) GROUP BY state`).all(...this.memoirs);
    const batches=this.engine.store.db.prepare(`SELECT state,COUNT(*) AS count FROM records WHERE kind='batch' AND memoir IN (${placeholders}) GROUP BY state`).all(...this.memoirs);
    const usage=process.resourceUsage();
    return {reason:this.stopReason??'drained',ordinaryMemoirs:this.ordinaryMemoirs,parallelTurns:this.parallelTurns,perMemoirLimit:this.perMemoirLimit,tasks,batches,attention:this.attention(),held:this.held,errors:this.errors,...this.metrics,
      accounting:this.config.accounting,elapsedMs:performance.now()-this.started,cpuMicros:process.cpuUsage(this.cpu),rssBytes:process.memoryUsage().rss,
      io:{reads:usage.fsRead-this.usage.fsRead,writes:usage.fsWrite-this.usage.fsWrite},store:{reads:this.engine.store.reads,writes:this.engine.store.writes}};
  }
  async close(){if(this.closed)return;this.stop('closed');await this.settle();clearTimeout(this.interruptTimer);if(this.ownsSuspension)this.suspension.stop();this.engine.close();this.host?.close();this.releaseOwner();this.closed=true;}
}
