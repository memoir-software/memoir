import {memoirAvailability} from './availability.ts';
/** The dispatcher (Runtime: Task Execution and Context Limits; Lean
 * Operation). On each database change it reads the engine's pending work,
 * lets the scheduler choose within capacity, each memoir's limit and funding, launches and starts
 * what it returns, sends or freezes idle unsent items, and keeps one timer for the
 * earliest future deadline: a provider retry or a
 * dated-review date or the idle unsent items. Nothing polls; a
 * restart re-arms the timer from retained records. Cross-process writers must
 * call reconcile(). The host's run callback owns model turns and providers. */
import type {Engine} from './engine/core.ts';
import {MemoirError} from './store.ts';
import {FifoScheduler,type Scheduler,type Work} from './scheduler.ts';
import type {HostSuspension} from './host-suspension.ts';
/** Default work of one ordinary memoir executing at once. */
export const perMemoirLimit=8;

export interface DispatcherOptions {
  /** Processed memoirs; editors run for the ordinary ones. */
  memoirs:readonly string[];ordinary:readonly string[];
  /** Work executing at once, beyond the children of executing tasks. */
  capacity:number;
  /** Work of one ordinary memoir, with its private editor memory,
   * executing at once, beyond the children of executing tasks;
   * default `perMemoirLimit`. */
  perMemoir?:number;
  /** Runners a crashed process left running, resumed until they move on. */
  orphans?:Set<string>;
  scheduler?:Scheduler;
  run:(task:string,resumeRun?:string)=>Promise<unknown>;
  onError:(id:string,error:unknown)=>void;
  /** After each pass: the load may have changed. */
  onLoad?:()=>void;
  /** The host's suspension monitor. While the process has not yet run for the
   * settle period since a suspension, no work starts: a wake of a few seconds
   * must not put a request in flight for the next sleep to cut. */
  suspension?:HostSuspension;
}
/** Executing and waiting work, overall and by ordinary memoir. */
export interface Load {capacity:number;perMemoirLimit:number;inUse:number;waiting:number;byMemoir:Record<string,{inUse:number;waiting:number}>;}
/** Refusals that mean "not now": funding, a pause, an alarm, or a race lost
 * to other work. The work waits for the next change instead of failing. */
const waiting=['processing_paused','memoir_unavailable','funds','resource_pause','usage_unknown','serious_alarm','integrity_halt','runner_busy','task_not_running','task_not_pending',
  'editor_ineligible','reorganization_busy','maintenance_recovery_required','maintenance_waiting'];
const waits=(error:unknown)=>error instanceof MemoirError&&waiting.includes(error.code);
const maxDelay=2_147_483_647;
export class Dispatcher {
  private readonly engine:Engine;
  private readonly options:DispatcherOptions;
  private readonly scheduler:Scheduler;
  private readonly orphans:Set<string>;
  /** Executing work by task. */
  private readonly executing=new Map<string,{work:Work;done:Promise<void>}>();
  /** Work that could not start: `resource` until the next resource change,
   * `error` until the work leaves the pending list. */
  private readonly blocked=new Map<string,'resource'|'error'>();
  /** The ordinary memoir each processed auxiliary memory serves. */
  private readonly owners=new Map<string,string>();
  /** Ready work the last pass did not start. */
  private waiting:Work[]=[];
  private resourceVersion=0;
  private dirty=false;private disposed=false;
  private pending:Promise<void>|null=null;
  private timer?:ReturnType<typeof setTimeout>;
  private readonly off:(()=>void)[];
  constructor(engine:Engine,options:DispatcherOptions){
    this.engine=engine;this.options=options;this.scheduler=options.scheduler??new FifoScheduler();this.orphans=options.orphans??new Set();
    // Activation selection cannot split the admitted unit's concurrency owner.
    const unit=engine.store.unit;
    for(const scope of [unit.memoir,unit.editor.scope])this.owners.set(scope,unit.memoir);
    const watched=new Set([...options.memoirs,...this.owners.keys()]);
    this.off=[engine.onWorkChange(memoir=>{if(watched.has(memoir))void this.reconcile();}),
      engine.onResourceChange(()=>{this.resourceVersion++;for(const [id,reason] of this.blocked)if(reason==='resource')this.blocked.delete(id);void this.reconcile();})];
  }
  reconcile():Promise<void>{
    if(this.disposed)return Promise.resolve();
    this.engine.recheckTaskResults();this.dirty=true;
    if(!this.pending)this.pending=Promise.resolve().then(()=>{
      while(this.dirty&&!this.disposed){this.dirty=false;this.pass();}
    }).finally(()=>{this.pending=null;if(this.dirty&&!this.disposed)void this.reconcile();});
    return this.pending;
  }
  private pass(){
    const usable=(memoir:string)=>memoirAvailability(this.engine.store,memoir)?.state!=='unavailable';
    const memoirs=this.options.memoirs.filter(usable),ordinary=this.options.ordinary.filter(usable),deadlines:string[]=[];
    try{this.engine.unsent.idleDue(memoirs);}catch(error){this.options.onError('',error);}
    // Idle unsent items are settled above, in the database alone. Nothing that
    // reaches a provider starts yet. The one timer: this pass, with its own
    // deadlines, runs again when it fires.
    const settle=this.options.suspension?.settleRemainingMs()??0;
    if(settle>0){this.wake(settle);return;}
    let queue;
    try{queue=this.engine.work.pending(memoirs,ordinary,this.orphans);}catch(error){this.options.onError('',error);return;}
    for(const id of this.orphans)if(this.engine.store.get(id)?.state!=='running')this.orphans.delete(id);
    const ids=new Set(queue.pending.map(w=>w.id));
    for(const id of this.blocked.keys())if(!ids.has(id))this.blocked.delete(id);
    const ready=queue.pending.filter(w=>!this.blocked.has(w.id)&&!(w.task&&this.executing.has(w.task)));
    // A child of an executing task starts at once: its parent already holds
    // capacity and may be waiting for it. So does a child whose result an
    // executing successor inherited from a failed parent.
    const started=new Set<Work>();
    const inherited=()=>new Set([...this.executing.keys()].flatMap(task=>this.engine.store.list('child-result',{parent:task,state:'pending'}).map(r=>String(r.data.child))));
    const required=(work:Work,inherits:Set<string>)=>!!(work.parent&&this.executing.has(work.parent)||work.task&&inherits.has(work.task));
    // Repeated until nothing new starts: a started child can make its own
    // child required in turn.
    const startRequired=()=>{
      for(let more=true;more;){
        more=false;const inherits=inherited();
        for(const work of ready)if(!started.has(work)&&required(work,inherits)){started.add(work);this.start(work);more=true;}
      }
    };
    // Not executing, whether or not this pass tried it: work refused at start
    // waits, unless held for an error.
    const unstarted=(work:Work)=>!(work.task&&this.executing.has(work.task))&&![...this.executing.values()].some(e=>e.work===work)&&this.blocked.get(work.id)!=='error';
    startRequired();
    const capacity=Math.max(0,this.options.capacity-this.executing.size);
    const executing=new Map<string,number>(),launched=new Map<string,number>(),inherits=inherited();
    for(const {work} of this.executing.values())executing.set(this.owner(work),(executing.get(this.owner(work))??0)+1);
    // Launched work that could not start, such as a task refused for a
    // resource pause, holds its memoir's room: otherwise each pass would
    // launch more tasks that cannot start either.
    for(const work of queue.pending)if((work.kind==='task'||work.kind==='resume')&&unstarted(work)&&!required(work,inherits))launched.set(this.owner(work),(launched.get(this.owner(work))??0)+1);
    for(const work of this.scheduler.next(ready.filter(w=>!started.has(w)),capacity,w=>this.funded(w),{limit:this.perMemoir,owner:this.owner,executing,launched})){started.add(work);this.start(work);}
    startRequired();
    this.waiting=queue.pending.filter(unstarted);
    this.arm([...deadlines,...(queue.wake?[queue.wake]:[])]);
    this.options.onLoad?.();
  }
  private get perMemoir(){return this.options.perMemoir??perMemoirLimit;}
  private readonly owner=(work:Work)=>this.owners.get(work.memoir)??work.memoir;
  load():Load{
    const byMemoir:Load['byMemoir']={},add=(work:Work,key:'inUse'|'waiting')=>{(byMemoir[this.owner(work)]??={inUse:0,waiting:0})[key]++;};
    for(const {work} of this.executing.values())add(work,'inUse');
    for(const work of this.waiting)add(work,'waiting');
    return {capacity:this.options.capacity,perMemoirLimit:this.perMemoir,inUse:this.executing.size,waiting:this.waiting.length,byMemoir};
  }
  /** New work shares the available memoir pool. */
  private funded(work:Work){
    if(work.kind==='task'||work.kind==='resume')return true;
    try{return this.engine.funding.admission(work.memoir).funded;}catch{return false;}
  }
  private launch(work:Work):string|null{
    const key=crypto.randomUUID();
    switch(work.kind){
      case 'batch':return this.engine.tasks.launchBatch(work.id,key).task;
      case 'dated-review':return this.engine.tasks.launchDatedReview(work.memoir,key).task;
      case 'editor':return this.engine.editor.launch(work.memoir,{trigger:work.id},key).task;
      default:return work.task!;
    }
  }
  private block(id:string,error:unknown,version=this.resourceVersion){
    if(!waits(error))this.options.onError(id,error);
    // A resource change during the attempt already happened: try again then.
    if(waits(error)&&version!==this.resourceVersion)return;
    this.blocked.set(id,waits(error)?'resource':'error');
  }
  private start(work:Work){
    let task:string|null;
    try{task=this.launch(work);}catch(error){this.block(work.id,error);return;}
    if(!task)return;
    const resume=work.kind==='resume'?work.id:undefined;
    try{if(resume)this.engine.funding.beforeCall(task);else this.engine.funding.checkTaskResources(task);}
    catch(error){this.block(resume??task,error);return;}
    const version=this.resourceVersion,sessions=()=>this.engine.store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='session' AND parent=?").get(task)!.n;
    const before=sessions();let failure:unknown,failed=false;
    const done=Promise.resolve().then(()=>this.options.run(task,resume)).then(()=>{},error=>{failed=true;failure=error;}).finally(()=>{
      this.executing.delete(task);
      // Work that made no progress is held rather than retried on every
      // change: a resume that failed, or a pending task that gained no session.
      const stalled=resume?failed:this.engine.tasks.status(task).state==='pending'&&sessions()===before;
      if(stalled)this.block(resume??task,failed?failure:new MemoirError('runner_no_progress','The host callback returned without executing the pending task. It was not retried.'),version);
      else if(failed)this.options.onError(task,failure);
      void this.reconcile();
    });
    this.executing.set(task,{work,done});
  }
  private arm(deadlines:string[]){
    if(this.timer){clearTimeout(this.timer);this.timer=undefined;}
    if(!deadlines.length||this.disposed)return;
    this.wake(Math.min(...deadlines.map(Date.parse))-Date.parse(this.engine.now()));
  }
  private wake(delay:number){
    if(this.timer)clearTimeout(this.timer);
    // A passed deadline can end a shared provider retry delay without a
    // resource change, so work refused for that delay tries again then.
    this.timer=setTimeout(()=>{this.timer=undefined;for(const [id,reason] of this.blocked)if(reason==='resource')this.blocked.delete(id);void this.reconcile();},Math.min(Math.max(delay,1),maxDelay));
    this.timer.unref?.();
  }
  async idle(){while(this.pending||this.executing.size){await this.pending;await Promise.all([...this.executing.values()].map(e=>e.done));}}
  dispose(){this.disposed=true;if(this.timer)clearTimeout(this.timer);for(const off of this.off)off();}
}
