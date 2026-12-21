/** Pending work for the dispatcher (dispatcher.ts): what could start now and
 * the earliest future deadline. Every query
 * visits pending or unfinished records of the processed memoirs through an
 * index, never history. Reading it writes nothing. */
import {Store} from '../store.ts';
import {activeMaintenanceWait,maintenanceBlocker} from '../maintenance-wait.ts';
import {nextDatedReview} from '../dated-reviews.ts';
import type {Work} from '../scheduler.ts';
import {type Engine,type Task} from './core.ts';
import {resolveJson} from '../content.ts';

export interface PendingWork {pending:Work[];wake:string|null;}
const unfinished="kind='task' AND memoir=? AND state NOT IN ('finished','failed','stopped')";
export class WorkQueue {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  /** `memoirs` are processed; editors run for `ordinary` ones. `orphans` are
   * runners a crashed process left running, resumed until they move on. */
  pending(memoirs:readonly string[],ordinary:readonly string[],orphans:ReadonlySet<string>=new Set()):PendingWork {
    const now=Date.parse(this.core.now()),pending:Work[]=[],deadlines:number[]=[];
    const later=(at:unknown)=>{const t=Date.parse(String(at));if(t>now){deadlines.push(t);return true;}return false;};
    for(const memoir of memoirs){
      const tasks=this.store.db.prepare(`SELECT rowid AS ord,id,parent,state,data,refs FROM records INDEXED BY records_unfinished_tasks WHERE ${unfinished} ORDER BY rowid`).all(memoir)
        .map(r=>({order:Number(r.ord),id:String(r.id),parent:String(r.parent),state:String(r.state),data:resolveJson(this.store.db,r) as Task}));
      for(const t of tasks){
        if(t.data.role==='external')continue;
        if(t.state==='pending'&&!activeMaintenanceWait(this.store,{...t,kind:'task',memoir,actor:'',data:t.data})){
          const parent=t.parent||this.sender(t.data.batch);
          pending.push({kind:'task',id:t.id,memoir,order:t.order,role:t.data.role,task:t.id,...(parent?{parent}:{})});
        }
      }
      // Sent batches, first dispatch only: a released task or an execution
      // failure never makes a batch eligible again.
      for(const p of this.store.db.prepare(`SELECT rowid AS ord,id,json_extract(data,'$.kind') AS kind FROM records
        WHERE kind='batch' AND memoir=? AND state='pending' AND json_extract(data,'$.task') IS NULL ORDER BY rowid`).all(memoir)){
        const parent=this.sender(String(p.id));
        pending.push({kind:'batch',id:String(p.id),memoir,order:Number(p.ord),role:'report',...(parent?{parent}:{})});
      }
      if(memoir==='system')continue;
      // Dated reviews run one at a time per memoir.
      if(!tasks.some(t=>t.data.datedReview)){
        const review=nextDatedReview(this.store,memoir);
        if(review&&!later(`${review.data.date}T00:00:00.000Z`)){
          const ord=this.store.db.prepare('SELECT rowid AS ord FROM records WHERE id=?').get(review.id)!.ord;
          pending.push({kind:'dated-review',id:review.id,memoir,order:Number(ord),role:'report'});
        }
      }
      if(ordinary.includes(memoir)){
        const editor=this.core.editor.eligibility(memoir);
        // Qualified editorial work queues behind ordinary reports, without a timer.
        if(editor.eligible)for(const work of this.core.editor.candidates(memoir))pending.push({kind:'editor',id:work.id,memoir,order:Number.MAX_SAFE_INTEGER,role:'editor'});
      }
    }
    // Intact paused sessions, and runners a crashed process left running.
    const runners=[...memoirs.flatMap(memoir=>['paused','waiting_revision'].flatMap(state=>this.store.db.prepare(
      "SELECT rowid AS ord,id,memoir,state,data,refs FROM records WHERE kind='runner' AND memoir=? AND state=? ORDER BY rowid").all(memoir,state))),
      ...[...orphans].flatMap(id=>this.store.db.prepare("SELECT rowid AS ord,id,memoir,state,data,refs FROM records WHERE kind='runner' AND id=? AND state='running'").all(id))];
    for(const r of runners){
      const data=resolveJson(this.store.db,r),memoir=String(r.memoir);
      if(!memoirs.includes(memoir)||(data.inferenceAttention&&!data.providerRetry)||later(data.providerRetry?.nextRetryAt))continue;
      const task=this.store.get<Task>(data.task);
      if(!task||(r.state==='waiting_revision'&&task.state!=='running'))continue;
      if(this.core.batches.editorSaveHeld(task,data.waitingForSave))continue;
      const parent=task.parent||this.sender(task.data.batch);
      // Once its delay passes, a task with its own retry, or the one whose
      // request failed last under the shared delay, waits behind other work on
      // its resource (behind editors too), so their answers can show whether
      // the failure is its own (#377).
      let last=data.providerRetry?.scope==='task';
      if(data.providerRetry&&!last){
        const shared=this.core.resource(task.data.resource)?.data.providerRetry;
        last=JSON.stringify(data.providerRetry)===JSON.stringify(shared?.lastInference??shared);
      }
      pending.push({kind:'resume',id:String(r.id),memoir,order:last?Number.MAX_SAFE_INTEGER:Number(r.ord),role:task.data.role,task:task.id,...(parent?{parent}:{})});
    }
    for(const resource of this.core.configuredResources())later(resource.data.providerRetry?.nextRetryAt);
    later(this.core.unsent.idleDeadline(memoirs));
    return {pending,wake:deadlines.length?new Date(Math.min(...deadlines)).toISOString():null};
  }
  /** The editor task whose session sent this batch, if any: its scribe
   * starts at once like a child while that task executes, since the editor
   * may be waiting for it (Editor: saving barrier). */
  private sender(batch?:string):string|undefined {
    const p=batch?this.store.get(batch):undefined,s=p?.kind==='batch'?this.store.get(p.parent):undefined;
    return s?.kind==='session'&&s.data.role==='editor'&&s.parent?s.parent:undefined;
  }
}
