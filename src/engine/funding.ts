/** Memoir-wide execution funding: shared call reservations, admission and
 * durable usage settlement. Task lifecycle owns assignments and terminal state;
 * this module owns whether inference can spend and how its actual use is kept.
 * Accounts: Funding; Runtime: internal runner and funding pauses. */
import {requireProcessing} from '../availability.ts';
import {USD_BASIS,type ChargeEvidence} from '../dollar-accounting.ts';
import {Store,row,fail,type RecordRow} from '../store.ts';
import {type Engine,type Task,money,requireExecutableRole} from './core.ts';

export class ExecutionFunding {
  readonly core:Engine;
  readonly store:Store;
  // Only this live Engine can vouch for bounded in-flight allocation. Durable
  // unknown rows remain blocking after a crash or an unsettled response.
  private readonly callAllocationBounds=new Map<string,number>();
  private readonly callReservations=new Map<string,{pool:string;amount:number}>();
  constructor(core:Engine){this.core=core;this.store=core.store;}
  /** Terminal tasks need no future per-call bound; unresolved usage stays held. */
  releaseTask(task:string){this.callAllocationBounds.delete(task);}
  budgetAvailable(memoir:string) {
    const pool=this.core.budgetMemoir(memoir);const balance=this.core.record(`budget:${pool}`,'budget').data.balance;
    const inFlight=[...this.callReservations.values()].filter(r=>r.pool===pool).reduce((n,r)=>n+r.amount,0);
    return {balance,inFlight,available:balance-inFlight};
  }
  /** Task creation claims no money, but cannot admit work without available funds. */
  requireAvailable(memoir:string){
    const {available}=this.budgetAvailable(memoir);
    if(available<=0){
      const unit=this.store.get(`budget:${this.core.budgetMemoir(memoir)}`)?.data.accountingBasis===USD_BASIS?'microdollars':'legacy-configured-units';
      fail('resource_pause',{reason:'memoir_budget_exhausted',available,unit});
    }
  }
  /** Cheap pool check before claiming work; request admission reserves actual call funds. */
  admission(memoir:string){
    this.core.integrityGate();
    requireProcessing(this.store,memoir);
    return {funded:this.budgetAvailable(memoir).available>0};
  }
  private resourceCheck(t:RecordRow<Task>) {
    this.checkProviderResource(t.id);
    if(this.core.record(`budget:${this.core.budgetMemoir(t.memoir)}`,'budget').data.balance<=0)fail('resource_pause',{reason:'memoir_budget_exhausted'});

    if(this.store.list('usage',{memoir:this.core.budgetMemoir(t.memoir),state:'unknown'}).some(u=>!this.callReservations.has(u.id)))fail('usage_unknown');
  }
  /** Read-only catalog admission does not reserve funds or start inference. */
  checkProviderResource(task:string){
    const t=this.core.record<Task>(task,'task');
    requireExecutableRole(t.data.role);
    this.core.integrityGate();
    if(this.core.processingPaused)fail('resource_pause');
    requireProcessing(this.store,t.memoir);
    const resource=this.core.resource(t.data.resource);
    if(resource&&(!resource.data.available||Date.parse(resource.data.providerRetry?.nextRetryAt)>Date.parse(this.core.now())))fail('resource_pause');
  }
  checkTaskResources(task:string){this.resourceCheck(this.core.record<Task>(task,'task'));}
  /** Trusted host admission with a conservative per-call allocation. The bound is allocation money,
   * not a claim about provider billing. Unknown persisted usage is never waived. */
  configureCallAllocation(task:string,bound:number){
    money(bound);if(bound<=0)fail('allocation_bound');this.callAllocationBounds.set(task,bound);
  }
  beginBoundedCall(task:string,call:string,bound:number,accounting?:ChargeEvidence){
    this.configureCallAllocation(task,bound);
    const key=`usage:${task}:${call}`;
    const pool=this.store.transaction(()=>{
      const t=this.core.record<Task>(task,'task');if(t.state!=='running')fail('task_not_running');
      this.resourceCheck(t);if(this.store.get(key))fail('usage_conflict');
      const pool=this.core.budgetMemoir(t.memoir),{available}=this.budgetAvailable(t.memoir);
      if(available<bound)fail('resource_pause',{reason:'memoir_budget_insufficient',available,required:bound});
      this.recordUsage(task,call,null,undefined,accounting);
      return pool;
    });
    this.callReservations.set(key,{pool,amount:bound});
  }
  abandonCallReservation(task:string,call:string){this.callReservations.delete(`usage:${task}:${call}`);}
  /** `cutOff` labels a request a processor stop cut off, settled as failed (#114). */
  recordUsage(task:string,call:string,amount:number|null,allocation?:{basis:'failed-subscription-zero-v1';providerUsage:'unknown'},accounting?:ChargeEvidence,cutOff?:'processor_stop') {
    // Private reviewed allocation adoption composes this exact charge operation
    // with its receipt in one transaction. Ordinary calls own their transaction.
    const nested=this.store.inTransaction,write=()=>{
      if(amount!==null)money(amount);if(cutOff&&amount===null)fail('allocation_policy');if(allocation&&(amount!==0||allocation.basis!=='failed-subscription-zero-v1'||allocation.providerUsage!=='unknown'))fail('allocation_policy');const t=this.core.record<Task>(task,'task');const key=`usage:${task}:${call}`;const previous=this.store.get(key);
      const reservation=this.callReservations.get(key);
      this.callReservations.delete(key);
      if(reservation&&amount!==null&&amount>reservation.amount&&accounting?.basis!=='api-equivalent-usage-v1')fail('allocation_bound_exceeded');
      if(previous&&previous.state==='known') {if(previous.data.amount!==amount||JSON.stringify(previous.data.allocation)!==JSON.stringify(allocation)||JSON.stringify(previous.data.accounting)!==JSON.stringify(accounting))fail('usage_conflict');return;}
      const pool=this.core.budgetMemoir(t.memoir);
      this.store.put(row('usage',key,pool,{task,call,amount,...(allocation?{allocation}:{}),...(accounting?{accounting}:{}),...(cutOff?{cutOff}:{})},t.actor,task,amount===null?'unknown':'known'));
      if(reservation&&amount!==null&&amount>reservation.amount)this.core.event(t.memoir,t.actor,'private',task,'allocation_overrun',{call,reserved:reservation.amount,actual:amount,overrun:amount-reservation.amount,unit:accounting?.unit});
      if(amount!==null){const b=this.core.record(`budget:${pool}`,'budget');b.data.balance-=amount;t.data.spent+=amount;this.store.put(b);this.store.put(t);}
      this.core.event(t.memoir,t.actor,'private',task,'usage',{call,amount,...(allocation?{allocation}:{}),...(accounting?{accounting}:{}),...(cutOff?{cutOff}:{})});
    };
    const result=nested?write():this.store.transaction(write);
    if(amount!==null&&!nested)this.core.notifyResourceChange();
    return result;
  }
  beforeCall(task:string) {
    const t=this.core.record<Task>(task,'task');if(t.state!=='running')fail('task_not_running');this.resourceCheck(t);
    const bound=this.callAllocationBounds.get(task);
    if(bound!==undefined){
      const {available}=this.budgetAvailable(t.memoir);
      if(available<bound)fail('resource_pause',{reason:'memoir_budget_insufficient',available,required:bound});
    }
    return {session:t.data.activeSession};
  }
}
