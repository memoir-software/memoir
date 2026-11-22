/** Initial required pages arrive at startup; later guidance names explicit reads. */
import type {Engine,Role} from './engine/core.ts';
export interface InstructionDelivery {
  afterTool?:Record<string,string[]>;
  continuation?:string[];
  /** Named by the unfinished-task reminder. */
  reminder?:string[];
  additional?:(name:string,result:unknown)=>string[];
}
export function deliverInstructions(e:Engine,token:string,pages:readonly string[],names?:Record<string,string>) {
  const delivered:(ReturnType<Engine['read']>&{startupRead?:{operation:string;arguments:{page:string}}})[]=[];
  for(const page of new Set(pages))for(const p of e.preparationStatus(token,page))if(!p.delivered){
    const result=e.read(token,p.id,names);
    if(result.status!=='delivered')throw Error('Startup preparation changed while loading.');
    delivered.push({...result,startupRead:{operation:'read',arguments:{page:e.pageSpelling(e.session(token).memoir,p.id)}}});
  }
  return delivered;
}
/** Metadata only: subsequent decisions belong to the reader, one page at a time. */
export function instructionReads(e:Engine,token:string,pages:readonly string[]) {
  if(!pages.length)return [];
  const missing=new Map<string,{operation:string;arguments:{page:string}}>();
  const s=e.session(token);
  for(const page of new Set(pages))for(const p of e.preparationStatus(token,page))if(!p.delivered)
    missing.set(p.id,{operation:'read',arguments:{page:e.pageSpelling(s.memoir,p.id)}});
  return [...missing.values()];
}
export function workerInstructionPlan(e:Engine,role:Role):InstructionDelivery {
  // Small engine fixtures may omit optional phase pages. The authored release
  // test validates the complete production library and every role's plan.
  const present=(...pages:string[])=>pages.filter(page=>e.store.get(page)?.state==='active');
  // The task lifecycle page says what the closing decision and the reminder
  // mean. Scribes do not require it at startup, so they read it at the first
  // of these; roles that already have it are not asked again (#992).
  const lifecycle=present('sys_task-work');
  return {
    afterTool:['report','editor'].includes(role)?{
      publication_review:present('sys_publish')
    }:{},
    continuation:[...lifecycle,...present(...(role==='report'?['sys_continuation','sys_resource-state']:['sys_resource-state']))],
    reminder:lifecycle
  };
}
/** Pages a worker runtime event names, always as required reads: an event
 * carries no other pointer to teaching, so it names only what its recipient
 * received at startup or is given now (#992). Routine context notices and size
 * refusals name none (runtime.md). */
export function eventReading(plan:InstructionDelivery,event:string):string[] {
  return ['context_warning','mandatory_closing'].includes(event)?plan.continuation??[]:event==='unfinished_task_reminder'?plan.reminder??[]:[];
}
