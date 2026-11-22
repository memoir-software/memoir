import type {Store,RecordRow} from './store.ts';

/** Explicitly selected protections, not a general task dependency graph. */
export interface MaintenanceWait {page:string;task:string;revision:string;}
export function maintenanceBlocker(store:Store,page:string,ownTask?:string){
  const freeze=store.get(`freeze:${page}`);
  if(freeze?.kind!=='freeze'||freeze.state!=='active'||freeze.actor===ownTask)return undefined;
  return {page,task:freeze.actor,revision:freeze.data.revision as string,taskState:store.get(freeze.actor)?.state??'unavailable'};
}
/** A task's selected protections; one retained before #765 is a list of one. */
export const maintenanceWaits=(task:RecordRow)=>[task.data.maintenanceWait??[]].flat() as MaintenanceWait[];
/** Read-only point lookups; unchanged protection stays blocking even if its
 * owner failed. The wait holds while any selected protection is unchanged and
 * returns those protections (#765). */
export function activeMaintenanceWait(store:Store,task:RecordRow){
  if(task.state!=='pending')return undefined;
  const held=maintenanceWaits(task).flatMap(wait=>{const current=maintenanceBlocker(store,wait.page,task.id);
    return current?.task===wait.task&&current.revision===wait.revision?[current]:[];});
  return held.length?held:undefined;
}
