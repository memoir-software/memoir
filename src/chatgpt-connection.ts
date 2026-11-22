import { type Models } from '@earendil-works/pi-ai';
import { memoirOpenAIModels } from './openai-models.ts';
import { accessToken,listModels } from './chatgpt-auth.ts';
import type { InferenceConnection } from './inference.ts';
import { AuthUnavailable,ConnectionError } from './connection-error.ts';
import {InferenceNotDispatched,observedTransport} from './inference-attempt.ts';
// Public Responses contract for ChatGPT plan usage, not the metered API-key route.
// https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
export function subscriptionPayload(payload:unknown):Record<string,unknown> {
 const p={...payload as Record<string,unknown>};
 for(const field of ['background','conversation','max_output_tokens','max_tool_calls','metadata','moderation','multi_agent','prompt','prompt_cache_retention','safety_identifier','temperature','top_logprobs','top_p','truncation','user','previous_response_id'])delete p[field];
 if(!Array.isArray(p.input))throw new Error('Subscription requests require the complete input history.');
 p.input=p.input.map(item=>item?.role==='system'?{...item,role:'developer'}:item);
 if(p.tools!==undefined) {
  if(!Array.isArray(p.tools)||p.tools.some(tool=>tool.type!=='function'))throw new Error('Only Memoir function tools are supported by this trial.');
  p.tools=p.tools.length?[{type:'namespace',name:'memoir',description:'Memoir operations',tools:p.tools}]:[];
 }
 p.store=false;p.stream=true;
 return p;
}
// Subscription connection only: no roles, task policy, API-key fallback or model defaults.
export function chatgptSubscriptionConnection(credentialDirectory:string,dependencies?:{
 models:Pick<Models,'getModel'|'streamSimple'>;accessToken:typeof accessToken;listModels:typeof listModels;
}):InferenceConnection {
 const models=dependencies?.models??memoirOpenAIModels();
 const tokenFor=dependencies?.accessToken??accessToken,catalogFor=dependencies?.listModels??listModels;
 return {async resolve(modelId) {
  const catalog=await catalogFor(credentialDirectory);
  const available=catalog.find(m=>m.slug===modelId);
  if(!available)throw new ConnectionError('connection_model_unavailable');
  const registered=models.getModel('openai',modelId);
  if(!registered)throw new ConnectionError('connection_model_unsupported');
  if(registered.baseUrl!=='https://api.openai.com/v1')throw new ConnectionError('connection_endpoint_unsupported');
  // This authenticated route's ordinary capacity supersedes a stale static
  // registry. Experimental maxima never authorize larger request contexts.
  const model=available.contextWindow===undefined?registered:{...registered,contextWindow:available.contextWindow};
  return {model,stream:async(selected,context,options,observe)=>{
   observe?.({type:'subscription_route'});
   if(selected.id!==model.id||selected.provider!==model.provider||selected.baseUrl!==model.baseUrl)throw new InferenceNotDispatched('connection_model_binding');
   let token:string;
   try{token=await tokenFor(credentialDirectory);}catch(error){
    const code=error instanceof ConnectionError&&['connection_auth_locked','connection_auth_unavailable','connection_permission_missing'].includes(error.code)?error.code as 'connection_auth_locked'|'connection_auth_unavailable'|'connection_permission_missing':'connection_auth_failed';
    throw new InferenceNotDispatched(code,error instanceof AuthUnavailable?error.retryAfterMs:0);
   }
   return models.streamSimple(model,context,{...options,apiKey:token,maxRetries:0,onPayload:async(payload,selected)=>subscriptionPayload(await options?.onPayload?.(payload,selected)??payload),
    ...observedTransport(options,observe)});
  }};
 }};
}
