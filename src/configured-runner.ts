import {recordAvailabilityIncident} from './availability.ts';
import type { Engine,Task } from './engine/core.ts';
import type { RunnerOptions } from './runner.ts';
import { runDurableWorker } from './durable-runner.ts';
import { resolveInference,type InferenceConnection,type ResolvedInference } from './inference.ts';
import { workloadForRole,type RuntimeConfig } from './runtime-config.ts';
import { fail,row } from './store.ts';
import {CatalogUnavailable,ConnectionError} from './connection-error.ts';
import {nextProviderRetry,retryExhausted,PROVIDER_RECOVERY_MS} from './provider-retry.ts';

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
  let inference:Awaited<ReturnType<typeof resolveInference>>;
  try{inference=await resolveInference(config,workloadForRole(record.data.role),connections);}
  catch(error){
    if(!(error instanceof ConnectionError))throw error;
    const previous=engine.resource(resourceId)?.data.providerRetry;
    if(!(error instanceof CatalogUnavailable)||retryExhausted(previous,engine.now())){
      recordAvailabilityIncident(engine.store,{memoir:record.memoir,state:error.code==='connection_catalog_failed'&&!(error instanceof CatalogUnavailable)?'unavailable':'processing_paused',code:error instanceof CatalogUnavailable?'provider_recovery_exhausted':error.code,origin:'connection',task,at:engine.now()});
      engine.notifyResourceChange();fail(error.code==='connection_catalog_failed'&&!(error instanceof CatalogUnavailable)?'memoir_unavailable':'processing_paused');
    }
    const retry=engine.resourceEffect(`${task}:catalog:${previous?.nextRetryAt??'initial'}`,{resource:resourceId,status:error.status},()=>{
      const resource=engine.resource(resourceId);
      // Coalesced or already-in-flight failures cannot extend a newer delay.
      if(Date.parse(resource?.data.providerRetry?.nextRetryAt)>Date.parse(engine.now()))return null;
      const retry=nextProviderRetry(engine.now(),resource?.data.providerRetry);
      retry.nextRetryAt=new Date(Math.min(Date.parse(retry.startedAt!)+PROVIDER_RECOVERY_MS,Math.max(Date.parse(retry.nextRetryAt),Date.parse(engine.now())+error.retryAfterMs))).toISOString();
      engine.resources.put(row('resource',resourceId,'',{...resource?.data,available:resource?.data.available??true,providerRetry:retry}));
      return retry;
    });
    if(retry)engine.store.event(record.memoir,'runner',record.memoir,task,'catalog_retry_scheduled',{resource:resourceId,status:error.status,...retry},engine.now());
    engine.notifyResourceChange();
    fail('resource_pause','Temporary catalog problem; shared resource retry scheduled before inference.');
  }
  // Catalog success cannot clear a newer resource delay. Worker admission checks
  // that delay, and only successful inference clears its observed generation.
  return runDurableWorker(engine,task,{...(typeof limits==='function'?limits(inference):limits),...inference});
}
