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
async function contractIdentity(account:AccountRoute,fetchImpl:typeof fetch,signal?:AbortSignal):Promise<(()=>Response)|undefined> {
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
  if(identity!==account.identity)throw pinFailure();
  return undefined;
}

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
    let pin=pins.get(account);
    if(!pin){
      pin=contractIdentity(account,fetchImpl,signal);pins.set(account,pin);
      // Only a verified pin or a mismatch is remembered. A refusal or a failed call is asked again.
      pin.then(refusal=>{if(refusal)pins.delete(account);},error=>{if(error?.code!=='connection_identity')pins.delete(account);});
    }
    const refusal=await pin;
    if(refusal)return refusal();
  }
  if(signal?.aborted)throw new ConnectionTimeout();
  return fetchImpl(account.endpoint,{
    method:'POST', redirect:'error', signal,
    headers:{'content-type':'application/json',authorization:`Bearer ${account.token}`,...(proof?{dpop:proof}:{})},
    body:JSON.stringify(body),
  });
}
