import {commandEndpoint} from './command-url.ts';
import {ConnectionTimeout} from './client-deadline.ts';
import {lifecycleEndpoint, proveUnitPlacement, requireActiveLifecycleRoute, type UnitLifecycleState} from './unit-lifecycle-contract.ts';

interface AccountRoute { endpoint:string; token:string; placement?:UnitLifecycleState }

/** Every authenticated POST, including contract discovery, proves a configured
 * placement afresh. Both the proof and the bearer request refuse redirects. */
export async function accountResponse(account:AccountRoute, body:unknown, fetchImpl=fetch, signal?:AbortSignal, proof?:string) {
  commandEndpoint(account.endpoint);
  if(Object.hasOwn(account,'placement') && account.placement!==undefined) {
    const route=requireActiveLifecycleRoute(account.placement);
    if(lifecycleEndpoint(route)!==account.endpoint)throw Error('lifecycle_route');
    await proveUnitPlacement(route,signal);
  }
  if(signal?.aborted)throw new ConnectionTimeout();
  return fetchImpl(account.endpoint,{
    method:'POST', redirect:'error', signal,
    headers:{'content-type':'application/json',authorization:`Bearer ${account.token}`,...(proof?{dpop:proof}:{})},
    body:JSON.stringify(body),
  });
}
