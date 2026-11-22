import type {Engine} from '../src/engine/core.ts';
import type {Dispatcher} from '../src/dispatcher.ts';

/** A supervised trial waits through scheduled provider recovery, unlike a
 * service's idle() snapshot. Dispatch and retry admission remain native. A
 * permanent hold returns for inspection; the caller owns the stop deadline. */
export async function awaitTrialWork(engine:Engine,dispatcher:Dispatcher,memoirs:readonly string[],signal:AbortSignal,onRetry?:(at:string)=>void) {
  for(;;){
    await dispatcher.idle();
    if(signal.aborted)return;
    const now=Date.parse(engine.now());
    const retries=[
      ...engine.store.list('runner',{state:'paused'}).filter(r=>memoirs.includes(r.memoir)).map(r=>r.data.providerRetry?.nextRetryAt),
      ...engine.configuredResources().map(r=>r.data.providerRetry?.nextRetryAt)
    ].map(at=>Date.parse(at)).filter(at=>Number.isFinite(at)&&at>now);
    if(!retries.length)return;
    const next=Math.min(...retries);onRetry?.(new Date(next).toISOString());
    await new Promise<void>(resolve=>{
      let timer:ReturnType<typeof setTimeout>|undefined,offWork=()=>{},offResource=()=>{},ended=false;
      const end=()=>{if(ended)return;ended=true;clearTimeout(timer);offWork();offResource();signal.removeEventListener('abort',end);resolve();};
      offWork=engine.onWorkChange(end);offResource=engine.onResourceChange(end);
      signal.addEventListener('abort',end,{once:true});
      timer=setTimeout(end,Math.max(1,next-Date.parse(engine.now())));
      if(signal.aborted)end();
    });
    if(!signal.aborted)await dispatcher.reconcile();
  }
}
