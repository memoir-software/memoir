import {recordAvailabilityIncident} from './availability.ts';
import type { Engine,Task } from './engine/core.ts';
import type { RunnerOptions } from './runner.ts';
import { runDurableWorker } from './durable-runner.ts';
import { resolveInference,type InferenceConnection,type ResolvedInference } from './inference.ts';
import { workloadForRole,type RuntimeConfig } from './runtime-config.ts';
import { fail,row } from './store.ts';
import {CatalogUnavailable,CatalogOffline,ConnectionError} from './connection-error.ts';
import {nextCatalogRetry,retryPending} from './provider-retry.ts';

type Limits=Omit<RunnerOptions,'model'|'stream'|'thinkingLevel'>;
/** Resolves the task's inference once, under the catalog retry guard. Limits
 * that depend on the model, such as a ceiling within its context window,
 * are derived from that resolution rather than a second catalog read. */
export async function runConfiguredWorker(engine:Engine,task:string,config:RuntimeConfig,connections:ReadonlyMap<string,InferenceConnection>,limits:Limits|((inference:ResolvedInference)=>Limits)) {
  const record=engine.store.get<Task>(task);
  if(!record||!['report','editor','reviewer'].includes(record.data.role))fail('runner_role');
  void engine.resources;
  engine.funding.checkProviderResource(task);
  const resourceId=record.data.resource;
  const admittedDeadline=engine.resource(resourceId)?.data.providerRetry?.nextRetryAt;
  let inference:Awaited<ReturnType<typeof resolveInference>>;
  try{inference=await resolveInference(config,workloadForRole(record.data.role),connections);}
  catch(error){
    if(!(error instanceof ConnectionError))throw error;
    const now=engine.now();
    const temporary=error instanceof CatalogUnavailable;
    // Every failed read is a new real attempt: no receipt may answer it from an
    // earlier one. A task that met a second outage after a success had cleared
    // the first delay was once given the first outage's outcome, and so no delay.
    // The comparison with the admitted deadline, in one host transaction, is
    // what keeps coalesced failures from counting twice.
    const retry=temporary?engine.resources.transaction(()=>{
      const resource=engine.resource(resourceId);
      // Coalesced or already-in-flight failures cannot extend or exhaust a newer delay.
      if(resource?.data.providerRetry?.nextRetryAt!==admittedDeadline||retryPending(resource?.data.providerRetry,now))return null;
      const next=nextCatalogRetry(now,resource?.data.providerRetry,error.retryAfterMs,
        {suspension:typeof limits==='function'?undefined:limits.suspension,unanswered:error.status===null,offline:error instanceof CatalogOffline});
      if(!next)return 'exhausted' as const;
      engine.resources.put(row('resource',resourceId,'',{...resource?.data,available:resource?.data.available??true,providerRetry:next}));
      return next;
    }):null;
    if(!temporary||retry==='exhausted'){
      const unavailable=!temporary&&error.code==='connection_catalog_failed';
      // The exhausted wait belongs to the shared resource, before admission.
      // Each caller retains evidence, but none of their tasks has faulted.
      if(temporary)engine.store.transaction(()=>{
        const catalog={resource:resourceId,deadline:admittedDeadline!};
        const incident=recordAvailabilityIncident(engine.store,{memoir:record.memoir,state:'processing_paused',code:'provider_recovery_exhausted',origin:'connection',catalog,at:now});
        engine.store.event(record.memoir,'runner',record.memoir,task,'catalog_recovery_exhausted',{...catalog,incident,status:error.status},now);
      });
      else recordAvailabilityIncident(engine.store,{memoir:record.memoir,state:unavailable?'unavailable':'processing_paused',code:error.code,origin:'connection',task,at:now});
      engine.notifyResourceChange();fail(unavailable?'memoir_unavailable':'processing_paused');
    }
    if(retry)engine.store.event(record.memoir,'runner',record.memoir,task,'catalog_retry_scheduled',{resource:resourceId,status:error.status,...(error instanceof CatalogOffline?{offline:error.stage}:{}),...retry},engine.now());
    engine.notifyResourceChange();
    fail('resource_pause','Temporary catalog problem; shared resource retry scheduled before inference.');
  }
  // Catalog success cannot clear a newer resource delay. Worker admission checks
  // that delay, and only successful inference clears its observed generation.
  return runDurableWorker(engine,task,{...(typeof limits==='function'?limits(inference):limits),...inference});
}
