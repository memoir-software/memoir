/** One error policy for readers, workers and administration. Active incidents
 * are the authority; task/runner records describe preserved work, not scope.
 * Temporary recovery and normal funding limits are not incidents. */
import {existsSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fail,id,row,MemoirError,unitWriteError,type Store,type RecordRow} from './store.ts';
import {knownProviderFailure} from './provider-retry.ts';

export type Unavailability='processing_paused'|'unavailable';
export const processingPausedMessage='AI processing is paused for this memoir until an administrator repairs a problem. Reading and sending still work. Sent requests remain queued; do not resend them.';
export const unavailableMessage='Memoir currently has an issue and an administrator needs to fix it. Reading and contributions are stopped. Earlier effects and queued requests are preserved; do not repeat an uncertain contribution.';
/** Last resort when SQLite cannot retain the incident. No private error text. */
export const EMERGENCY_HALT_FILE='memoir-unavailable.json';
const emergencyFile=(store:Store)=>{const file=store.db.location();return file?join(dirname(file),EMERGENCY_HALT_FILE):null;};
const emergency=new WeakSet<Store>();
export function emergencyHalted(store:Store){const file=emergencyFile(store);return emergency.has(store)||!!file&&existsSync(file);}
export function availabilityMemoir(store:Store,memoir:string){
  const r=store.db.prepare("SELECT json_extract(data,'$.budget') AS budget FROM records WHERE id=? AND kind='memoir'").get(memoir);
  return typeof r?.budget==='string'?r.budget:memoir;
}
/** Visits active causes, never incident history or page bodies. */
export function availabilityIncidents(store:Store,memoir?:string):RecordRow[]{
  const incidents=store.list('incident',{state:'active'});
  if(memoir===undefined||!incidents.length)return incidents;
  const root=availabilityMemoir(store,memoir);
  return incidents.filter(r=>r.data.scope==='instance'||availabilityMemoir(store,r.memoir)===root);
}
/** The availability an active incident imposes. The common recorder states it.
 * A task's alarm and its stranded protection keep their original shape without
 * it, as do rows already stored: their cause belongs to one task, so they hold
 * the memoir's processing while reading and sending continue. Any other
 * incident without a stated availability fails closed. */
export function incidentAvailability(r:RecordRow):Unavailability {
  if(r.data.availability!==undefined)return r.data.availability==='processing_paused'?'processing_paused':'unavailable';
  return typeof r.data.task==='string'&&r.data.task!==''?'processing_paused':'unavailable';
}
function readAvailability(store:Store,memoir?:string):{state:Unavailability;since:string|null;message:string}|null {
  if(emergencyHalted(store))return {state:'unavailable',since:null,message:unavailableMessage};
  // A reviewed restore and a published-integrity halt predate the common
  // incident policy. They remain fail-closed until their explicit recovery.
  if(store.db.prepare("SELECT 1 FROM config WHERE key IN ('restore-hold','integrity-halt') LIMIT 1").get())
    return {state:'unavailable',since:null,message:unavailableMessage};
  const incidents=availabilityIncidents(store,memoir);
  if(!incidents.length)return null;
  const state=incidents.some(r=>incidentAvailability(r)==='unavailable')?'unavailable':'processing_paused';
  return {state,since:incidents.map(r=>r.data.at).filter((at):at is string=>typeof at==='string').sort()[0]??null,
    message:state==='unavailable'?unavailableMessage:processingPausedMessage};
}
const snapshots=new WeakMap<Store,{generation:number;values:Map<string,ReturnType<typeof readAvailability>>}>();
/** A SQLite snapshot sees one committed generation. Cache only inside that
 * snapshot; separate model calls and processes always recheck current state. */
export function memoirAvailability(store:Store,memoir?:string):ReturnType<typeof readAvailability>{
  if(!store.inTransaction)return readAvailability(store,memoir);
  let cached=snapshots.get(store);
  if(cached?.generation!==store.generation){cached={generation:store.generation,values:new Map()};snapshots.set(store,cached);}
  const key=memoir??'*';
  if(!cached.values.has(key))cached.values.set(key,readAvailability(store,memoir));
  return cached.values.get(key)!;
}
export function requireAvailable(store:Store,memoir?:string){
  store.requireActiveUnit();
  const status=memoirAvailability(store,memoir);if(status?.state==='unavailable')fail('memoir_unavailable',status.message);
}
export function requireProcessing(store:Store,memoir:string){
  store.requireActiveUnit();
  const status=memoirAvailability(store,memoir);if(status)fail(status.state==='unavailable'?'memoir_unavailable':'processing_paused',status.message);
}
/** Safe codes and pointers only. The original error/effects stay in their
 * existing evidence records. Repeated detection of one cause is idempotent. */
export function recordAvailabilityIncident(store:Store,input:{memoir?:string;state:Unavailability;code:string;origin:string;task?:string;run?:string;catalog?:{resource:string;deadline:string};at:string}){
  // An implicit failure belongs to the selected unit. Only a non-unit host or
  // historical shared Store has an instance-wide incident scope.
  const selected=input.memoir??store.unit?.memoir;
  const memoir=selected===undefined?'':availabilityMemoir(store,selected),scope=selected===undefined?'instance':'memoir';
  return store.transaction(()=>{
    const existing=availabilityIncidents(store,selected).find(r=>r.data.code===input.code&&r.data.origin===input.origin&&r.data.task===input.task&&r.data.run===input.run&&
      r.data.resource===input.catalog?.resource&&r.data.deadline===input.catalog?.deadline&&r.data.availability===input.state);
    if(existing)return existing.id;
    const incident=id('incident');
    store.put(row('incident',incident,memoir,{availability:input.state,scope,code:input.code,origin:input.origin,at:input.at,...input.catalog,...(input.task?{task:input.task}:{}),...(input.run?{run:input.run}:{})},'host',input.task??''));
    store.event(memoir,'host','private',incident,'availability_stopped',{state:input.state,scope,code:input.code,origin:input.origin},input.at);
    return incident;
  });
}
/** Called outside a failed transaction. If even recording fails, every process
 * sees the emergency marker before serving or dispatching more work. */
export function recordUnexpectedFailure(store:Store,origin:string,at=new Date().toISOString()){
  try{return recordAvailabilityIncident(store,{state:'unavailable',code:'unexpected_error',origin,at});}
  catch{
    emergency.add(store);const file=emergencyFile(store);
    try{if(file)writeFileSync(file,JSON.stringify({state:'unavailable',at,origin})+'\n',{mode:0o600,flag:'wx'});}
    catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')console.error(JSON.stringify({memoir:'halt_persistence_failed',origin}));}
    return null;
  }
}
/** Public diagnostics never contain exception messages, database paths or
 * credentials. Ordinary domain refusals remain ordinary domain refusals. */
export const integrityFailure=(error:unknown)=>error instanceof MemoirError&&['content_integrity','model_input_integrity','review_snapshot_integrity','context_integrity'].includes(error.code);
export function serviceFailure(store:Store,error:unknown,origin:string){
  error=unitWriteError(error);
  if(error instanceof MemoirError&&!integrityFailure(error))return {status:['memoir_unavailable','memoir_busy','unit_fenced'].includes(error.code)?503:error.code==='unavailable'?403:400,error:error.code,message:error.message};
  recordUnexpectedFailure(store,origin);
  return {status:503,error:'memoir_unavailable',message:unavailableMessage};
}
/** Convert unfinished legacy holds once per hold, with no new control flag. Never release work merely
 * because the release changed how its stop is represented. */
export function migrateAvailability(store:Store,at:string){
  store.transaction(()=>{
    for(const r of store.db.prepare(`SELECT t.id FROM records t INDEXED BY records_unfinished_tasks
      WHERE t.kind='task' AND t.state NOT IN ('finished','failed','stopped')
      AND json_extract(t.data,'$.processingPause.next')='administrator_review'`).all()){
      const task=store.get(String(r.id))!,pause=task.data.processingPause;
      if(pause.scope==='report')continue; // Explicit current hold, never a legacy memoir incident.
      // A converted cause is already authoritative. Reopening must neither
      // reclassify it from later evidence nor recreate a reviewed incident.
      if(store.list('incident',{parent:task.id}).some(i=>i.data.origin==='inference'&&i.data.run===pause.run))continue;
      const runner=store.get(pause.run),failure=runner?.kind==='runner'&&runner.parent===task.id?runner.data.inferenceAttention:undefined;
      const raw=store.db.prepare("SELECT data,refs FROM events WHERE subject=? AND type='model_message' ORDER BY seq DESC LIMIT 1").get(task.id);
      const message=raw?store.record(raw).data:undefined;
      const known=!!failure&&knownProviderFailure(message,Array.isArray(failure.facts)?failure.facts:[],failure.notDispatched===true?failure.code:undefined);
      recordAvailabilityIncident(store,{memoir:task.memoir,state:known?'processing_paused':'unavailable',code:'inference_attention',origin:'inference',task:task.id,run:pause.run,at:pause.at??at});
    }
  });
}
