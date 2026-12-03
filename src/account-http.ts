import {commandEndpoint} from './command-url.ts';
import {ConnectionTimeout} from './client-deadline.ts';
import {lifecycleEndpoint, proveUnitPlacement, requireActiveLifecycleRoute, type UnitLifecycleState} from './unit-lifecycle-contract.ts';

interface AccountRoute { endpoint:string; token:string; placement?:UnitLifecycleState; identity?:string }

/** An account that names its memoir without a signed placement carries a pin:
 * the memoir that answers must be the one named. It is compared on the contract
 * before any other request of that account, once per account object. A pin
 * proves nothing to a stranger's endpoint, since the token travels with the
 * contract request; it catches an address that now serves another memoir. Only
 * a placement proves the endpoint before the token leaves. */
const pins=new WeakMap<object,Promise<(()=>Response)|undefined>>();
const pinFailure=()=>Object.assign(Error('connection_identity'),{code:'connection_identity'});
/** The failures that are another memoir's own name, as opposed to an answer that names none. */
const mismatches=new WeakSet<object>();
/** Accounts whose address answered with another memoir's name. That stays remembered. */
const elsewhere=new WeakSet<object>();
/** The contract answers for every caller of the account, so it runs under its own bound, not under one
 * caller's signal: the longest allowance a client gives a contract. A test may shorten it. */
export const pinBound={ms:20_000};
async function contractIdentity(account:AccountRoute,fetchImpl:typeof fetch,signal:AbortSignal):Promise<(()=>Response)|undefined> {
  const response=await fetchImpl(account.endpoint,{
    method:'POST', redirect:'error', signal,
    headers:{'content-type':'application/json',authorization:`Bearer ${account.token}`},
    body:JSON.stringify({operation:'contract'}),
  });
  const chunks:Uint8Array[]=[];let size=0;
  if(response.body){const reader=response.body.getReader();
    for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4*1024*1024){await reader.cancel();throw pinFailure();}chunks.push(part.value);}}
  const text=Buffer.concat(chunks).toString('utf8');
  // An endpoint that refuses the contract gives its refusal to each caller, whose request is not sent.
  if(!response.ok){const {status,statusText}=response,type=response.headers.get('content-type');
    return ()=>new Response(text,{status,statusText,headers:type?{'content-type':type}:{}});}
  let identity:unknown;
  try{identity=JSON.parse(text)?.result?.identity;}catch{}
  if(identity===account.identity)return undefined;
  // An answer that names no memoir (a proxy's maintenance page, a cut-off body) stops this request and is asked again.
  const failure=pinFailure();
  if(typeof identity==='string')mismatches.add(failure);
  throw failure;
}
/** A caller stops waiting when its own signal aborts. The contract call goes on for the others. */
function waiting<T>(pending:Promise<T>,signal?:AbortSignal):Promise<T> {
  if(!signal)return pending;
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    pending.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
/** Forget a verified pin, so that the account's next request compares it again. For a caller that
 * has just learned the server behind the address changed. Another memoir's name stays remembered. */
export function forgetPin(account:object):void {if(!elsewhere.has(account))pins.delete(account);}

/** Every authenticated POST, including contract discovery, proves a configured
 * placement afresh. Both the proof and the bearer request refuse redirects.
 * An unplaced account that names its memoir is held to that name first. */
export async function accountResponse(account:AccountRoute, body:unknown, fetchImpl=fetch, signal?:AbortSignal, proof?:string) {
  commandEndpoint(account.endpoint);
  if(Object.hasOwn(account,'placement') && account.placement!==undefined) {
    const route=requireActiveLifecycleRoute(account.placement);
    if(lifecycleEndpoint(route)!==account.endpoint)throw Error('lifecycle_route');
    await proveUnitPlacement(route,signal);
  } else if(Object.hasOwn(account,'identity') && account.identity!==undefined) {
    for(;;){
      if(signal?.aborted)throw new ConnectionTimeout();
      let pin=pins.get(account);
      if(!pin){
        // The bound also ends the wait when a transport ignores its signal.
        const bound=AbortSignal.timeout(pinBound.ms),started=pin=waiting(contractIdentity(account,fetchImpl,bound),bound);pins.set(account,pin);
        // Only a verified pin or another memoir's name is remembered. A refusal, an answer that names no memoir or a failed call is asked again.
        const forget=()=>{if(pins.get(account)===started)pins.delete(account);};
        pin.then(refusal=>{if(refusal)forget();},error=>{if(!mismatches.has(error))forget();else if(pins.get(account)===started)elsewhere.add(account);});
      }
      const refusal=await waiting(pin,signal);
      if(refusal)return refusal();
      // A pin forgotten while this caller waited is compared again before its request goes.
      if(pins.get(account)===pin)break;
    }
  }
  if(signal?.aborted)throw new ConnectionTimeout();
  return fetchImpl(account.endpoint,{
    method:'POST', redirect:'error', signal,
    headers:{'content-type':'application/json',authorization:`Bearer ${account.token}`,...(proof?{dpop:proof}:{})},
    body:JSON.stringify(body),
  });
}
