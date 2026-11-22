import {commandEndpoint} from './command-url.ts';
export {commandEndpoint} from './command-url.ts';
import {proveUnitPlacement,validateLifecycleState,requireActiveLifecycleRoute,lifecycleEndpoint,type UnitLifecycleState} from './unit-lifecycle-contract.ts';
import {ConnectionTimeout} from './client-deadline.ts';
/** Shared bounded HTTP transport. Secrets remain headers; errors are safe codes. */
import type {ReadingDiscoveryRequest,ReadingDiscovery} from './delegated-discovery.ts';
import type {JWK} from 'jose';
import {signDelegatedProof,type AuthorizationRequest,type DelegatedAuthorization} from './delegated-read-auth.ts';
import type {CommandDiscovery,CommandRequest,CommandPacket} from './command-api.ts';
const errors=new Set(['invalid_arguments','invalid_request','unknown_command','unknown_tool','command_result_removed','effect_result_removed','command_incomplete','contract_mismatch','request_conflict','remote_delivery_too_large','remote_read_only','remote_context_role','remote_context_scope','remote_read_busy','unavailable','system_preparation','unavailable_preparation','delegated_expired','delegated_denied','delegated_proof','delegated_proof_replay','delegated_context','delegated_discovery_limit','delegated_discovery_response']);
export async function commandHttp(endpoint:string,token:string,body:unknown,signal?:AbortSignal,proof?:string,placement?:UnitLifecycleState){
  commandEndpoint(endpoint);
  if(placement){const route=requireActiveLifecycleRoute(validateLifecycleState(placement));if(lifecycleEndpoint(route)!==endpoint)throw Error('lifecycle_route');await proveUnitPlacement(route,signal);}
  if(signal?.aborted)throw new ConnectionTimeout();
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(70_000)]):AbortSignal.timeout(70_000),
    headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...(proof?{dpop:proof}:{})},body:JSON.stringify(body)});
  if(!response.body)throw Error('invalid_backend_response');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16*1024*1024){await reader.cancel();throw Error('response_too_large');}chunks.push(part.value);}
  let packet:any;try{packet=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('invalid_backend_response');}
  if(!response.ok)throw Error(response.status===503&&packet?.error==='memoir_unavailable'?'memoir_unavailable':errors.has(packet?.error)?packet.error:'backend_unavailable');
  if(!packet||packet.error||!packet.result)throw Error('invalid_backend_response');
  return packet.result;
}
export class HttpCommandBackend {
  private endpoint:string;private token:string;private placement?:UnitLifecycleState;
  constructor(endpoint:string,token:string,placement?:UnitLifecycleState){this.placement=placement&&validateLifecycleState(placement);this.endpoint=commandEndpoint(endpoint);if(!token)throw Error('invalid_backend_configuration');this.token=token;}
  /** Local immutable disposition only; this does not probe network health. */
  assertAvailable(){if(this.placement)requireActiveLifecycleRoute(this.placement);}
  request(body:unknown,signal?:AbortSignal){return commandHttp(this.endpoint,this.token,body,signal,undefined,this.placement);}
  contract(signal?:AbortSignal):Promise<CommandDiscovery>{return this.request({operation:'contract'},signal);}
  command(request:CommandRequest,signal?:AbortSignal):Promise<CommandPacket>{return this.request({operation:'command',...request},signal);}
  async discover(request:ReadingDiscoveryRequest,key:JWK,at:number,signal?:AbortSignal):Promise<ReadingDiscovery>{
    const body={operation:'delegated_discover',...request};
    const proof=await signDelegatedProof(key,this.token,this.endpoint,body,at);
    if(signal?.aborted)throw new ConnectionTimeout();
    return commandHttp(this.endpoint,this.token,body,signal,proof,this.placement);
  }
  async authorize(request:AuthorizationRequest,key:JWK,at:number,signal?:AbortSignal):Promise<DelegatedAuthorization>{
    const body={operation:'delegated_authorize',...request};
    const proof=await signDelegatedProof(key,this.token,this.endpoint,body,at);
    if(signal?.aborted)throw new ConnectionTimeout();
    return commandHttp(this.endpoint,this.token,body,signal,proof,this.placement);
  }
}
