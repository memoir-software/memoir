import type { Models } from '@earendil-works/pi-ai';
import type { InferenceConnection } from './inference.ts';
import { fail } from './store.ts';
import { observedTransport } from './inference-attempt.ts';

/** A Pi provider registry and an explicitly bound credential resolver are
 * supplied by the host. No OAuth, subscription mutation or key fallback here.
 */
export function apiKeyConnection(models:Pick<Models,'getModel'|'streamSimple'>,provider:string,credential:()=>Promise<string>):InferenceConnection {
  return {async resolve(modelId) {
    const model=models.getModel(provider,modelId);if(!model)fail('model_unavailable');
    return {model,stream:async(selected,context,options,observe)=>{
      observe?.({type:'api_key_route'});
      if(selected.provider!==model.provider||selected.id!==model.id||selected.baseUrl!==model.baseUrl)fail('connection_model_mismatch');
      const key=await credential();if(!key?.trim())fail('credential_unavailable');
      return models.streamSimple(model,context,{...options,apiKey:key,maxRetries:0,...observedTransport(options,observe)});
    }};
  }};
}
