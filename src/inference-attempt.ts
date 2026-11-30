import type { StreamFn } from '@earendil-works/pi-agent-core';
import {temporaryTransportCode} from './provider-retry.ts';

/** Adapter facts, never parsed from model text, provider error strings or usage defaults. */
export type AttemptFact =
  | {type:'subscription_route'}
  | {type:'api_key_route'}
  | {type:'transport_invoked'}
  | {type:'transport_unavailable';code:string}
  /** Evidence only: `fetch` rejected before any response, the caller did not
   * abort, and the failure is on no list. Never classifies by itself. */
  | {type:'transport_rejected';name?:string;code?:string}
  /** Added by the runner, not the adapter: the processor observed its host
   * suspended while this attempt was in flight (host-suspension.ts). */
  | {type:'host_suspended'}
  | {type:'stream_interrupted';code:string}
  | {type:'http_response';status:number;retryAfter?:true}
  | {type:'stream_open'}
  | {type:'terminal';event:'response.completed'|'response.incomplete'|'response.failed'|'error';usagePresent:boolean;usage?:{input:number;output:number;cacheRead:number;cacheWrite:number};model?:string;serviceTier?:string;errorCode?:string|null};
export type InferenceStream = (...args:[...Parameters<StreamFn>,observe?:((fact:AttemptFact)=>void)])=>ReturnType<StreamFn>;

/** Thrown only by a trusted adapter around checks preceding inference invocation.
 * The runner catches the instance before Pi flattens it into assistant text. */
export class InferenceNotDispatched extends Error {
  readonly code: 'connection_auth_locked'|'connection_auth_failed'|'connection_auth_unavailable'|'connection_permission_missing'|'connection_model_binding';
  /** The identity origin's bounded Retry-After, for connection_auth_unavailable. */
  readonly retryAfterMs:number;
  constructor(code:'connection_auth_locked'|'connection_auth_failed'|'connection_auth_unavailable'|'connection_permission_missing'|'connection_model_binding',retryAfterMs=0) {
    super(code);this.code=code;this.name='InferenceNotDispatched';this.retryAfterMs=retryAfterMs;
  }
}

type StreamOptions=NonNullable<Parameters<StreamFn>[2]>;
/** Stream options that report the transport facts of one request: the HTTP
 * status, a trusted connection failure, the opened stream and its terminal
 * event. Provider retry classifies a failure from these alone. */
export function observedTransport(options:StreamOptions|undefined,observe?:(fact:AttemptFact)=>void):Pick<StreamOptions,'fetch'|'onResponse'|'onProviderStreamEvent'> {
  let finishBody:(()=>void)|undefined;
  return {
    fetch:async(...args:Parameters<typeof globalThis.fetch>)=>{
      observe?.({type:'transport_invoked'});
      try{
        const response=await (options?.fetch??globalThis.fetch)(...args);
        observe?.({type:'http_response',status:response.status,...(response.headers?.get('retry-after')?{retryAfter:true as const}:{})});
        if(response.status!==200 || !response.body)return response;
        const signal=args[1]?.signal ?? (args[0] instanceof Request ? args[0].signal : undefined);
        // A body read can fail long after fetch has returned its headers.
        // Record the cause before the SDK flattens it. Pull only on demand
        // and propagate cancellation to the same connection.
        const reader=response.body.getReader();
        let completed=false;
        finishBody=()=>{
          completed=true;
          // The parser has received the terminal response. Release the socket
          // and any outstanding read; no later bytes belong to this generation.
          void reader.cancel().catch(()=>{});
        };
        const body=new ReadableStream<Uint8Array>({
          async pull(controller){
            try{
              const part=await reader.read();
              if(part.done||completed)controller.close();else controller.enqueue(part.value);
            }catch(error){
              if(completed&&!signal?.aborted){controller.close();return;}
              // Node fetch can terminate the body with no usable socket code.
              // Only a rejection from this reader establishes the transport origin.
              const terminated=error instanceof TypeError && error.message==='terminated';
              const code=temporaryTransportCode(error) ?? (terminated?'body_terminated':null);
              if(code && !signal?.aborted)observe?.({type:'stream_interrupted',code});
              controller.error(error);
            }
          },
          cancel(reason){return reader.cancel(reason);}
        },{highWaterMark:0});
        return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
      }catch(error){
        const code=temporaryTransportCode(error);
        if(code)observe?.({type:'transport_unavailable',code});
        // The caller's signal is the session's: a stopping processor aborts it,
        // and that stays an operator stop with no fact.
        else if(!options?.signal?.aborted){
          const e=error as {name?:unknown;code?:unknown;cause?:{code?:unknown}}|null;
          const request=args[1]?.signal ?? (args[0] instanceof Request ? args[0].signal : undefined);
          // The provider SDK enforces its request deadline by aborting the
          // request's own controller. Nothing else aborts it before a response,
          // so this is a connection timeout, however long the process was
          // frozen before the timer could fire.
          if(e?.name==='AbortError'&&request?.aborted)observe?.({type:'transport_unavailable',code:'client_deadline'});
          else{
            const identifier=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_]{1,64}$/.test(v)?v:undefined;
            const name=identifier(e?.name),rejected=identifier(e?.cause?.code??e?.code);
            observe?.({type:'transport_rejected',...(name?{name}:{}),...(rejected?{code:rejected}:{})});
          }
        }
        throw error;
      }
    },
    onResponse:async(response,model)=>{observe?.({type:'stream_open'});await options?.onResponse?.(response,model);},
    onProviderStreamEvent:async(event,model)=>{
      const data=event as any;
      if(['response.completed','response.incomplete','response.failed','error'].includes(data?.type)){
        const usagePresent=data.response?.usage!==undefined&&data.response.usage!==null;
        const raw=data.response?.usage;
        const nonnegative=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
        const details=raw?.input_tokens_details;
        const read=details&&Object.hasOwn(details,'cached_tokens')?details.cached_tokens:0,write=details&&Object.hasOwn(details,'cache_write_tokens')?details.cache_write_tokens:0;
        const normalized=raw&&nonnegative(raw.input_tokens)&&nonnegative(raw.output_tokens)&&
          (details===undefined||details!==null&&typeof details==='object'&&!Array.isArray(details))&&
          nonnegative(read)&&nonnegative(write)&&read+write<=raw.input_tokens
          ?{input:raw.input_tokens-read-write,output:raw.output_tokens,cacheRead:read,cacheWrite:write}:undefined;
        const metadata={...(normalized?{usage:normalized}:{}),...(typeof data.response?.model==='string'&&data.response.model.length<=128?{model:data.response.model}:{}),...(typeof data.response?.service_tier==='string'&&data.response.service_tier.length<=32?{serviceTier:data.response.service_tier}:{})};
        // A failure keeps only the provider's structured error code, when it is
        // a short identifier; never its message or other arbitrary text.
        const code=data.type==='response.failed'?data.response?.error?.code:data.type==='error'?data.code??data.error?.code:undefined;
        observe?.(['response.failed','error'].includes(data.type)
          ?{type:'terminal',event:data.type,usagePresent,...metadata,errorCode:typeof code==='string'&&/^[a-z0-9_]{1,64}$/.test(code)?code:null}
          :{type:'terminal',event:data.type,usagePresent,...metadata});
      }
      await options?.onProviderStreamEvent?.(event,model);
      if(data?.type==='response.completed'&&data.response?.status==='completed'&&data.response.id)finishBody?.();
    }
  };
}
