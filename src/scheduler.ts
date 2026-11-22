/** The scheduler (Runtime: Task Execution and Context Limits) decides what
 * starts next. Given all pending work, free capacity, each memoir's room and
 * funding, it chooses
 * the next work to start. The dispatcher
 * (dispatcher.ts) does everything else, so a better policy can replace
 * first in, first out without changing workers or dispatch. */

/** A session report, due dated review, qualified editorial condition,
 * pending task or paused session. */
export type WorkKind='batch'|'dated-review'|'editor'|'task'|'resume';
export interface Work {
  kind:WorkKind;
  /** The record that makes this work pending: a batch, editorial condition, dated review, task or runner ID. */
  id:string;
  memoir:string;
  /** Store insertion order of that record: first in, first out. */
  order:number;
  /** The actor this work needs. */
  role:string;
  /** A launched task (task, resume), and its parent task if it has one. */
  task?:string;
  parent?:string;
}
/** At most `limit` works of one ordinary memoir (its private editor
 * memory included) execute at once. */
export interface MemoirLimit {
  limit:number;
  /** The ordinary memoir a work counts toward. */
  owner:(work:Work)=>string;
  /** Works executing now, by owner. */
  executing:ReadonlyMap<string,number>;
  /** Launched works not executing (pending tasks, paused sessions), by
   * owner. They hold room against new work, which would launch another
   * task, but not against each other. */
  launched?:ReadonlyMap<string,number>;
}
export interface Scheduler {
  /** At most `capacity` of `pending`, in start order. */
  next(pending:readonly Work[],capacity:number,funded:(work:Work)=>boolean,perMemoir?:MemoirLimit):Work[];
}

/** First in, first out by store order, whatever the kind of work or memoir,
 * skipping unfunded work and work of a memoir at its limit; later work may
 * start ahead of skipped work. A memoir whose launched work cannot start
 * launches no more. */
export class FifoScheduler implements Scheduler {
  next(pending:readonly Work[],capacity:number,funded:(work:Work)=>boolean,perMemoir?:MemoirLimit):Work[]{
    const chosen:Work[]=[],counts=new Map(perMemoir?.executing),held=new Map(perMemoir?.launched);
    for(const work of [...pending].sort((a,b)=>a.order-b.order)){
      if(chosen.length>=capacity)break;
      const owner=perMemoir?.owner(work)??'',launched=work.kind==='task'||work.kind==='resume';
      if(perMemoir&&(counts.get(owner)??0)+(launched?0:held.get(owner)??0)>=perMemoir.limit)continue;
      if(funded(work)){chosen.push(work);counts.set(owner,(counts.get(owner)??0)+1);if(launched)held.set(owner,(held.get(owner)??0)-1);}
    }
    return chosen;
  }
}
