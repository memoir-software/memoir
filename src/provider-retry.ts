import type {AssistantMessage} from '@earendil-works/pi-ai';
import type {HostSuspension} from './host-suspension.ts';
import type {AttemptFact} from './inference-attempt.ts';

/** HTTP statuses meaning the provider, or a gateway in front of it, never
 * reached a verdict. The one list for model calls, catalog reads and token
 * refresh. 520–524: a CDN in front of the provider found its origin failing. */
export const TEMPORARY_HTTP_STATUSES:readonly number[]=[408,429,500,502,503,504,520,521,522,523,524,529];
/** Some providers use 429 for exhausted billing quota and even 5xx for
 * configuration failures. An explicit exhausted-quota, billing, identity,
 * permission or model diagnosis in a failure's text overrides a temporary
 * status on every route. Only explicit phrases: a hold on a model call can
 * pause the server, so a rate limit that mentions quota in passing retries. */
export function explicitProviderDiagnosis(text:string):boolean {
  return /insufficient[_ ]quota|exceeded your current quota|quota (?:exceeded|exhausted)|billing|payment|credit balance|invalid.{0,20}(?:api.?key|authentication)|unauthorized|forbidden|permission|connection_auth|not (?:authorized|permitted)|model.{0,40}(?:not found|not available|unsupported)/i.test(text);
}
/** The Responses gateway can wrap an overloaded identity service in a 401.
 * Match both layers of the provider error; other 401s keep their usual hold. */
export function subscriptionAuthOverload(message:AssistantMessage,facts:AttemptFact[]):boolean {
  if(message?.api!=='openai-responses'||message.stopReason!=='error'||
     !facts.some(f=>f.type==='subscription_route')||!facts.some(f=>f.type==='http_response'&&f.status===401)||
     facts.some(f=>f.type==='http_response'&&f.status!==401||f.type==='stream_open'||f.type==='terminal'))return false;
  const prefix='OpenAI API error (401): ';
  if(!message.errorMessage?.startsWith(prefix))return false;
  try{
    const error=JSON.parse(message.errorMessage.slice(prefix.length));
    if(error.type!=='authentication_error'||error.code!==null||error.param!==null||typeof error.message!=='string')return false;
    const inner='authentication failed (status=503): ';
    if(!error.message.startsWith(inner))return false;
    const cause=JSON.parse(error.message.slice(inner.length));
    return Object.keys(cause).length===1&&cause.error==='Too many concurrent requests'&&
      Object.keys(error).every(k=>['type','code','param','message'].includes(k));
  }catch{return false;}
}
/** Classification never establishes dispatch, tool safety, or accounting. Those
 * independent proofs must already have passed in the runner. Generated text
 * and tool proposals do not change a positively identified transient failure. */
export function temporaryProviderFailure(message:AssistantMessage,facts:AttemptFact[]):boolean {
  if(message.stopReason!=='error')return false;
  if(subscriptionAuthOverload(message,facts))return true;
  if(facts.some(f=>f.type==='http_response'&&[401,403].includes(f.status)))return false;
  if(explicitProviderDiagnosis(message.errorMessage??''))return false;
  if(facts.some(f=>f.type==='transport_unavailable'))return true;
  // The processor saw this process frozen while the request was in flight, or
  // just before it started. Whatever shape the failure took, its cause is local
  // and known; an identity verdict or explicit diagnosis above still wins. So
  // does anything the provider did say: a response with another status, or a
  // stream's terminal event, is an answer, classified below like any other.
  if(facts.some(f=>f.type==='host_suspended')&&!facts.some(f=>f.type==='http_response'&&f.status!==200||f.type==='terminal'))return true;
  // `fetch` rejected before any response and the session did not abort: the
  // provider said nothing, so this cannot be a verdict of the provider's,
  // whatever the network error was (for example EPIPE on a stale socket). It
  // is retried within the ordinary window and shown while it lasts
  // (visibleRecovery below); the memoir pauses only when the window ends.
  // Anything the provider did say is classified below, as before.
  if(facts.some(f=>f.type==='transport_rejected')&&!facts.some(f=>f.type==='http_response'||f.type==='terminal'))return true;
  if(facts.some(f=>f.type==='http_response'&&TEMPORARY_HTTP_STATUSES.includes(f.status)))return true;
  // OpenAI Responses failure after HTTP 200 and an opened stream.
  const responses=message.api==='openai-responses'&&
    facts.some(f=>f.type==='http_response'&&f.status===200)&&facts.some(f=>f.type==='stream_open');
  if(responses && facts.some(f=>f.type==='stream_interrupted') && !facts.some(f=>f.type==='terminal'))return true;
  // Pinned Pi emits this exact diagnostic when an opened Responses stream
  // ends without its terminal event, even after partial text or tool proposals.
  // Durable dispatches only toolUse responses; the runner independently proves
  // intact context, no tools and known charge before using this classification.
  if(responses&&!facts.some(f=>f.type==='terminal')&&message.errorMessage==='OpenAI Responses stream ended before a terminal response event')return true;
  // A failed Responses stream whose structured error code is the provider's
  // generic server error (observed when Pi receives the failure event).
  if(responses&&facts.some(f=>f.type==='terminal'&&['response.failed','error'].includes(f.event)&&f.errorCode==='server_error'))return true;
  // The pinned OpenAI SDK intercepts a named `error` stream event before Pi
  // sees it, so no terminal fact or code survives; Pi keeps only the provider's
  // message. Accept only its generic retry advice, with no terminal event.
  if(responses&&!facts.some(f=>f.type==='terminal')&&
    /^An error occurred while processing your request\. You can retry your request\b/.test(message.errorMessage??''))return true;
  // The subscription route's transient access check arrives the same way (#656).
  // Only this exact text: any other access wording stays held for review.
  if(responses&&!facts.some(f=>f.type==='terminal')&&
    message.errorMessage?.trim()==='Unable to verify model access right now. Please retry.')return true;
  // Anthropic Messages failure after HTTP 200 and an opened stream: a broken
  // connection, or the provider's own overload or server error event, which
  // Pi raises with the event's data as the message before any terminal fact.
  const messages=message.api==='anthropic-messages'&&
    facts.some(f=>f.type==='http_response'&&f.status===200)&&facts.some(f=>f.type==='stream_open')&&!facts.some(f=>f.type==='terminal');
  if(messages&&(facts.some(f=>f.type==='stream_interrupted')||anthropicStreamError(message.errorMessage)))return true;
  // Pi can flatten a provider failure into an assistant error. Generated
  // content is irrelevant: the runner proves no tools ran and charge is known.
  // Accept only these explicit availability messages from an opened stream.
  return facts.some(f=>f.type==='stream_open')&&
    /^(?:Our servers are currently overloaded\. Please try again later\.|(?:The )?(?:server|service) is temporarily unavailable\.?|Service unavailable\.?)$/i.test(message.errorMessage?.trim()??'');
}
/** Exactly an Anthropic stream `error` event of a temporary type, such as
 * {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}. */
function anthropicStreamError(text:string|undefined):boolean {
  try{
    const event=JSON.parse(text??'');
    return event?.type==='error'&&Object.keys(event).every(k=>['type','error','request_id'].includes(k))&&
      ['overloaded_error','api_error'].includes(event.error?.type)&&typeof event.error.message==='string'&&
      Object.keys(event.error).every(k=>['type','message'].includes(k));
  }catch{return false;}
}
/** A known provider refusal/recovery exhaustion can leave the engine readable.
 * This is shared by current failure handling and migration of retained holds.
 * HTTP facts and not-dispatched codes come from trusted adapters, not prose. */
export function knownProviderFailure(message:AssistantMessage|undefined,facts:AttemptFact[],notDispatchedCode?:string):boolean {
  if(notDispatchedCode&&['connection_auth_locked','connection_auth_failed','connection_auth_unavailable','connection_permission_missing','connection_model_binding'].includes(notDispatchedCode))return true;
  if(facts.some(f=>f.type==='http_response'&&[401,403].includes(f.status)))return true;
  if(message)return temporaryProviderFailure(message,facts)||message.stopReason==='error'&&explicitProviderDiagnosis(message.errorMessage??'');
  // Without the response, these trusted facts still prove provider availability
  // or a known rejection; a 200/unknown stream is insufficient.
  return facts.some(f=>f.type==='transport_unavailable'||f.type==='http_response'&&TEMPORARY_HTTP_STATUSES.includes(f.status))||
    facts.some(f=>f.type==='transport_rejected')&&!facts.some(f=>f.type==='http_response'||f.type==='terminal');
}
/** A temporary failure delays only its own task unless failures cluster:
 * an explicit overload or rate-limit signal, or this many temporary failures on
 * the same resource within the window, delays every start on the resource.
 * A success admitted after a failure removes it from the window. */
export const PROVIDER_CLUSTER_FAILURES=3,PROVIDER_CLUSTER_WINDOW_MS=60000;
/** Recorded failure times still in the window, with `now` appended. */
export function clusterFailures(previous:unknown,now:string):string[] {
  const since=Date.parse(now)-PROVIDER_CLUSTER_WINDOW_MS;
  return [...(Array.isArray(previous)?previous:[]).filter(at=>Date.parse(at)>since),now];
}
/** Whether an already-classified temporary failure explicitly says the
 * provider is overloaded or rate-limiting: HTTP 429, 503 or 529, a Retry-After
 * header, or the adapter's explicit overload or unavailability message. */
export function overloadSignal(message:AssistantMessage,facts:AttemptFact[]):boolean {
  if(subscriptionAuthOverload(message,facts))return true;
  if(facts.some(f=>f.type==='http_response'&&([429,503,529].includes(f.status)||f.retryAfter)))return true;
  return /overloaded|temporarily unavailable|^service unavailable/i.test(message.errorMessage?.trim()??'');
}
export const PROVIDER_RECOVERY_MS=30*60*1000;
/** `suspendedMs`: time within this recovery during which the processor saw
 * its host suspended (host-suspension.ts). It does not count against the
 * window: nothing could have been retried then. Absent on a host that never
 * sleeps, whose records and deadlines are unchanged. */
export interface ProviderRetry {attempt:number;at:string;startedAt?:string;nextRetryAt:string;scope?:'task';catalogWaitMs?:number;suspendedMs?:number;}
const retryDelay=(attempt:number)=>Math.min(300000,30000*2**Math.min(attempt-1,4));
/** When this recovery's window ends: thirty minutes after its first failure,
 * plus the suspended time observed since. */
export function recoveryEnds(retry:ProviderRetry):number {
  return Date.parse(retry.startedAt??retry.at)+PROVIDER_RECOVERY_MS+(retry.suspendedMs??0);
}
/** `suspendedMs`: suspended time newly observed since `previous.at`. */
export function nextProviderRetry(now:string,previous?:ProviderRetry,suspendedMs=0):ProviderRetry {
  const attempt=Math.min((previous?.attempt??0)+1,1000000);
  const startedAt=previous?.startedAt??previous?.at??now;
  const asleep=previous?(previous.suspendedMs??0)+Math.max(0,suspendedMs):0;
  const retry:ProviderRetry={attempt,at:now,startedAt,nextRetryAt:'',...(asleep?{suspendedMs:asleep}:{})};
  retry.nextRetryAt=new Date(Math.min(recoveryEnds(retry),Date.parse(now)+retryDelay(attempt))).toISOString();
  return retry;
}
/**
 * Pre-inference catalog lookups spend their budget on scheduled waits. A late
 * wake cannot consume time after the processor was due to probe again.
 * An unmarked prior backoff contributes its elapsed time at the transition.
 */
export function nextCatalogRetry(now:string,previous:ProviderRetry|undefined,retryAfterMs:number,
  observation?:{suspension?:HostSuspension;unanswered:boolean;offline?:boolean}):ProviderRetry|null {
  const time=Date.parse(now);
  let spent=0;
  if(previous){
    const last=Date.parse(previous.at);
    const start=previous.catalogWaitMs===undefined?Date.parse(previous.startedAt??previous.at):last;
    const end=previous.catalogWaitMs===undefined?time:Math.min(time,Date.parse(previous.nextRetryAt));
    const monitor=observation?.suspension;
    const asleep=monitor?.suspendedSince(start,time,end)??0;
    // With no HTTP verdict, a sleep between probes breaks the observation of
    // an ongoing provider outage. Keep earlier verified waits and back off again.
    const interrupted=observation?.unanswered&&(monitor?.suspendedSince(last,time)??0)>0;
    spent=(previous.catalogWaitMs??0)+(interrupted?0:Math.max(0,end-start-asleep));
  }
  // After ordinary recovery, keep one shared deadline while offline. The
  // budget stays spent, even across restart. A response or an ambiguous
  // failure uses the normal exhausted path. Never extend model-call retries.
  if(spent>=PROVIDER_RECOVERY_MS){
    if(!observation?.offline||previous?.catalogWaitMs===undefined)return null;
    return {...nextProviderRetry(now,previous),catalogWaitMs:PROVIDER_RECOVERY_MS,
      nextRetryAt:new Date(time+15*60000).toISOString()};
  }
  const retry=nextProviderRetry(now,previous);
  const delay=Math.min(PROVIDER_RECOVERY_MS-spent,Math.max(retryDelay(retry.attempt),retryAfterMs));
  return {...retry,catalogWaitMs:spent,nextRetryAt:new Date(time+delay).toISOString()};
}
/** A recovery becomes visible to people once its first retry has also
 * failed: the first failure and its retry about thirty seconds later stay
 * quiet, because most recoveries end there. */
export const VISIBLE_RECOVERY_ATTEMPT=2;
/** How long after its retry time a record still counts as a recovery under
 * way: the longest one request can stay in flight (the provider SDK's
 * ten-minute request deadline). */
export const VISIBLE_RECOVERY_GRACE_MS=10*60*1000;
export interface VisibleRecovery {since:string;attempt:number;nextRetryAt?:string}
/** The one safe summary of recoveries still under way (runs'
 * `providerBackoff` and resources' `providerRetry`): when the oldest began,
 * the highest attempt count and the earliest retry time still ahead. A retry
 * time that has passed is left out: that retry is being made or waits for a
 * slot. A record stays live until its retry time plus the grace above,
 * whatever its window: the last retry of a window is scheduled at the
 * window's end, and a catalog recovery can outlast thirty elapsed minutes
 * (its budget counts scheduled waits only). After the grace nothing has tried
 * or succeeded on the record since: it is stale and shows nothing, so an idle
 * memoir can show an old recovery for at most ten minutes after its last
 * retry time. */
export function visibleRecovery(tasks:Iterable<readonly ProviderRetry[]>,now:string):VisibleRecovery|null {
  const time=Date.parse(now);
  let since:string|undefined,attempt=0,next=Infinity;
  for(const waits of tasks){
    // All waits on one task must expire. A first failure can prevent an
    // earlier retry but stays quiet, even when another wait is visible.
    let latest=time,visible=time;
    for(const retry of waits){
      const end=Date.parse(retry.nextRetryAt);
      if(end>latest)latest=end;
      if(!(retry.attempt>=VISIBLE_RECOVERY_ATTEMPT&&time<end+VISIBLE_RECOVERY_GRACE_MS))continue;
      const start=retry.startedAt??retry.at;
      if(!since||start<since)since=start;
      attempt=Math.max(attempt,retry.attempt);
      if(end>visible)visible=end;
    }
    if(visible===latest&&latest>time)next=Math.min(next,latest);
  }
  return since?{since,attempt,...(Number.isFinite(next)?{nextRetryAt:new Date(next).toISOString()}:{})}:null;
}

/** Whether a recorded retry time is still ahead. Once it passes, the work only
 * waits for a free slot, possibly behind other work on its resource (#377), so
 * every status reader shows it queued rather than paused. A retry with no
 * recorded time stays pending. */
export function retryPending(retry:{nextRetryAt?:unknown}|undefined,now:string):boolean {
  return !!retry&&!(Date.parse(String(retry.nextRetryAt))<=Date.parse(now));
}
/** Whether a task's recorded processing pause still holds it: one awaiting
 * administrator review always does, an automatic retry only until its time. */
export function pauseHolds(pause:{next?:unknown;nextRetryAt?:unknown}|undefined,now:string):boolean {
  return !!pause&&(pause.next!=='automatic_retry'||retryPending(pause,now));
}
/** A restart or another task's success cannot reset this recovery window.
 * `suspendedMs`: suspended time newly observed since `retry.at`. */
export function retryExhausted(retry:ProviderRetry|undefined,now:string,suspendedMs=0){
  return !!retry&&Date.parse(now)-Math.max(0,suspendedMs)>=recoveryEnds(retry);
}

/** Only the trusted fetch boundary calls this; arbitrary assistant error text
 * cannot manufacture a network failure. An AbortError has no code here: the
 * boundary tells an operator stop from the client's own request deadline by
 * whose signal aborted (inference-attempt.ts). */
export function temporaryTransportCode(error:unknown):string|null {
  const e=error as {name?:string;code?:unknown;cause?:{code?:unknown}}|null;
  if(e?.name==='AbortError')return null;
  if(e?.name==='TimeoutError')return 'TimeoutError';
  const code=e?.cause?.code??e?.code;
  return typeof code==='string'&&['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','EHOSTUNREACH','ENETUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_SOCKET'].includes(code)?code:null;
}
