/** Content-free lifecycle evidence. Placement authority never grants reading.
 * Identity (memoir, generation, placement key and opaque placement) is what a
 * recipient pins. An address is a separately signed, replaceable attribute. */
import {createPrivateKey,createPublicKey,randomBytes,sign,verify} from 'node:crypto';
import type {JWK} from 'jose';
import {validateSigningKey} from './private-configuration.ts';
import {commandEndpoint,commandsPath} from './command-url.ts';
import {fail} from './core-primitives.ts';
export interface UnitPlacementTrust {memoir:string;generation:number;publicKey:JWK;}
/** A successor's endpoint is its initial address, signed by its predecessor. */
export interface UnitSuccessor {generation:number;publicKey:JWK;endpoint:string;placement:string;}
export interface UnitActivationStatement {
  format:'memoir-handover-activation-1';memoir:string;operation:string;generation:number;placement:string;handover:string;commitment:string;
}
export interface SignedUnitActivation {document:UnitActivationStatement;signature:string;}
export interface UnitLifecycleIdentity {memoir:string;generation:number;publicKey:JWK;placement:string;}
/** The newest accepted address. Sequence 0 is a movement's initial address. */
export interface UnitRouteAddress {endpoint:string;sequence:number;}
export interface UnitLifecycleRoute extends UnitLifecycleIdentity {address?:UnitRouteAddress;}
export interface UnitAddress {format:'memoir-address-1';memoir:string;generation:number;placement:string;sequence:number;endpoint:string;}
export interface SignedUnitAddress {document:UnitAddress;signature:string;}
export interface UnitAddressNotice {address:SignedUnitAddress;}
export interface UnitMovement {format:'memoir-movement-1';memoir:string;operation:string;predecessor:UnitPlacementTrust;successor:UnitSuccessor;handover:string;commitment:string;}
export interface SignedUnitMovement {document:UnitMovement;signature:string;}
export interface UnitMovementNotice {movement:SignedUnitMovement;activation:SignedUnitActivation;}
export interface UnitDeletion {format:'memoir-deletion-2';memoir:string;operation:string;predecessor:UnitLifecycleIdentity;}
export interface UnitDeletionNotice {deletion:{document:UnitDeletion;signature:string};}
/** A terminal route keeps the last accepted address only as a label. */
export interface UnitDeletedRoute {memoir:string;generation:number;lifecycle:'deleted';notice:UnitDeletionNotice;address?:UnitRouteAddress;}
export type UnitLifecycleNotice=UnitMovementNotice|UnitDeletionNotice|UnitAddressNotice;
export type UnitLifecycleState=UnitLifecycleRoute|UnitDeletedRoute;
export const sameLifecycle=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export const lifecycleFields=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const identifier=(v:unknown)=>typeof v==='string'&&/^m_[a-f0-9]{32}$/.test(v);
const positive=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>0;
const operationKey=(v:unknown)=>typeof v==='string'&&!!v&&v.length<=256&&v.trim()===v;
export function signLifecycle(document:unknown,key:JWK){return sign('sha256',Buffer.from(JSON.stringify(document)),createPrivateKey({key,format:'jwk'})).toString('base64url');}
export function verifyLifecycle(document:unknown,signature:unknown,key:JWK){try{return typeof signature==='string'&&/^[A-Za-z0-9_-]{80,100}$/.test(signature)&&verify('sha256',Buffer.from(JSON.stringify(document)),createPublicKey({key,format:'jwk'}),Buffer.from(signature,'base64url'));}catch{return false;}}
/** Every address a placement answers at is a public command address: `/v1/commands`,
 * possibly under a proxy prefix. Signed movement and address statements use it. */
export function lifecycleAddressEndpoint(v:unknown){if(typeof v!=='string'||v.length>2048)return false;try{commandEndpoint(v);return commandsPath(v);}catch{return false;}}
/** The pinned identity. An endpoint in a pin is refused: addresses change. */
export function validateLifecycleIdentity(v:any):UnitLifecycleIdentity {
  if(!lifecycleFields(v,['memoir','generation','publicKey','placement'])||!identifier(v.memoir)||!positive(v.generation)||!hex(v.placement))fail('lifecycle_route');
  validateSigningKey(v.publicKey);return {memoir:v.memoir,generation:v.generation,publicKey:{kty:v.publicKey.kty,crv:v.publicKey.crv,x:v.publicKey.x,y:v.publicKey.y},placement:v.placement};
}
function validateRouteAddress(v:any,error:string):UnitRouteAddress {
  if(!lifecycleFields(v,['endpoint','sequence'])||!lifecycleAddressEndpoint(v.endpoint)||!Number.isSafeInteger(v.sequence)||v.sequence<0)fail(error);
  return {endpoint:v.endpoint,sequence:v.sequence};
}
export function validateLifecycleRoute(v:any):UnitLifecycleRoute {
  if(!v||typeof v!=='object'||Array.isArray(v))fail('lifecycle_route');
  const {address,...identity}=v,route=validateLifecycleIdentity(identity);
  return Object.hasOwn(v,'address')?{...route,address:validateRouteAddress(address,'lifecycle_route')}:route;
}
export function lifecycleIdentity(v:UnitLifecycleRoute):UnitLifecycleIdentity {return validateLifecycleIdentity({memoir:v.memoir,generation:v.generation,publicKey:v.publicKey,placement:v.placement});}
export function validateUnitMovement(v:SignedUnitMovement):UnitLifecycleRoute {
  const d=v?.document,p=d?.predecessor,s=d?.successor;
  if(!lifecycleFields(v,['document','signature'])||!lifecycleFields(d,['format','memoir','operation','predecessor','successor','handover','commitment'])||d.format!=='memoir-movement-1'||
    !identifier(d.memoir)||!operationKey(d.operation)||!hex(d.handover)||!hex(d.commitment)||
    !lifecycleFields(p,['memoir','generation','publicKey'])||p.memoir!==d.memoir||!positive(p.generation)||!lifecycleFields(s,['generation','publicKey','endpoint','placement'])||!lifecycleAddressEndpoint(s.endpoint))fail('lifecycle_notice');
  validateSigningKey(p.publicKey);const identity=validateLifecycleIdentity({memoir:d.memoir,generation:s.generation,publicKey:s.publicKey,placement:s.placement});
  if(s.generation!==p.generation+1||sameLifecycle(p.publicKey,s.publicKey)||!verifyLifecycle(d,v.signature,p.publicKey))fail('lifecycle_notice');
  return {...identity,address:{endpoint:s.endpoint,sequence:0}};
}
export function validateMovementNotice(v:UnitMovementNotice){
  if(!lifecycleFields(v,['movement','activation']))fail('lifecycle_notice');const route=validateUnitMovement(v.movement),d=v.movement.document,a=v.activation;
  const expected={format:'memoir-handover-activation-1',memoir:d.memoir,operation:d.operation,generation:d.successor.generation,placement:d.successor.placement,handover:d.handover,commitment:d.commitment};
  if(!lifecycleFields(a,['document','signature'])||!sameLifecycle(a.document,expected)||!verifyLifecycle(a.document,a.signature,d.successor.publicKey))fail('lifecycle_notice');return route;
}
/** Structure only; the signature verifies against the recipient's pinned key. */
export function validateAddressNotice(v:UnitAddressNotice):UnitAddress {
  const s=v?.address,d=s?.document;
  if(!lifecycleFields(v,['address'])||!lifecycleFields(s,['document','signature'])||!lifecycleFields(d,['format','memoir','generation','placement','sequence','endpoint'])||
    d.format!=='memoir-address-1'||!identifier(d.memoir)||!positive(d.generation)||!hex(d.placement)||!positive(d.sequence)||!lifecycleAddressEndpoint(d.endpoint)||typeof s.signature!=='string')fail('lifecycle_notice');
  return d;
}
export function verifyAddressNotice(v:UnitAddressNotice,identity:UnitLifecycleIdentity):UnitRouteAddress {
  const d=validateAddressNotice(v);
  if(d.memoir!==identity.memoir||d.generation!==identity.generation||d.placement!==identity.placement||!verifyLifecycle(d,v.address.signature,identity.publicKey))fail('lifecycle_notice');
  return {endpoint:d.endpoint,sequence:d.sequence};
}
/** Terminal evidence carries only a previously trusted identity and its decision.
 * Neither unavailable endpoints nor retired copies can manufacture this edge. */
export function validateDeletionNotice(v:UnitDeletionNotice):UnitDeletedRoute {
  const s=v?.deletion,d=s?.document;
  if(!lifecycleFields(v,['deletion'])||!lifecycleFields(s,['document','signature'])||
    !lifecycleFields(d,['format','memoir','operation','predecessor'])||d.format!=='memoir-deletion-2'||!identifier(d.memoir)||!operationKey(d.operation))fail('lifecycle_notice');
  const p=validateLifecycleIdentity(d.predecessor);
  if(p.memoir!==d.memoir||!positive(p.generation+1)||!verifyLifecycle(d,s.signature,p.publicKey))fail('lifecycle_notice');
  return {memoir:d.memoir,generation:p.generation+1,lifecycle:'deleted',notice:structuredClone(v)};
}
export function isUnitDeletionNotice(v:UnitLifecycleNotice):v is UnitDeletionNotice {return Object.hasOwn(v,'deletion');}
export function isUnitAddressNotice(v:UnitLifecycleNotice):v is UnitAddressNotice {return Object.hasOwn(v,'address');}
/** Structural validation of any notice; addresses verify against a current pin. */
export function validateLifecycleNotice(v:UnitLifecycleNotice):{memoir:string;generation:number} {
  if(!v||typeof v!=='object'||Array.isArray(v))fail('lifecycle_notice');
  return isUnitAddressNotice(v)?validateAddressNotice(v):isUnitDeletionNotice(v)?validateDeletionNotice(v):validateMovementNotice(v);
}
export function isUnitDeletedRoute(v:UnitLifecycleState):v is UnitDeletedRoute {return Object.hasOwn(v,'lifecycle');}
export function validateLifecycleState(v:UnitLifecycleState):UnitLifecycleState {
  if(v&&isUnitDeletedRoute(v)){
    const {address,...terminal}=v;
    if(!lifecycleFields(terminal,['memoir','generation','lifecycle','notice'])||v.lifecycle!=='deleted'||!sameLifecycle(terminal,validateDeletionNotice(v.notice)))fail('lifecycle_state');
    const state=validateDeletionNotice(v.notice);return Object.hasOwn(v,'address')?{...state,address:validateRouteAddress(address,'lifecycle_state')}:state;
  }
  return validateLifecycleRoute(v);
}
export function requireActiveLifecycleRoute(v:UnitLifecycleState):UnitLifecycleRoute {
  const state=validateLifecycleState(v);
  if(isUnitDeletedRoute(state))fail('lifecycle_deleted','This memoir was permanently deleted according to authenticated lifecycle evidence. Other memoirs remain usable.');return state;
}
/** The accepted address, if any. It is where to call, never who answers. */
export function lifecycleEndpoint(v:UnitLifecycleState){return v.address?.endpoint;}
export interface UnitPlacementChallenge {operation:'unit_placement_proof';nonce:string;identity:UnitLifecycleIdentity;endpoint:string;}
export interface UnitPlacementProof {format:'memoir-placement-proof-2';nonce:string;identity:UnitLifecycleIdentity;endpoint:string;signature:string;}
export function placementProofBody(c:UnitPlacementChallenge){return {format:'memoir-placement-proof-2' as const,nonce:c.nonce,identity:c.identity,endpoint:c.endpoint};}
/** A new proof on every use, no bearer, DPoP, cookie or retained proof cache.
 * The proof binds the pinned identity and, ephemerally, the address called. */
export async function proveUnitPlacement(route:UnitLifecycleRoute,signal?:AbortSignal){
  route=validateLifecycleRoute(route);const endpoint=route.address?.endpoint;if(!endpoint)fail('lifecycle_address_missing');
  const challenge:UnitPlacementChallenge={operation:'unit_placement_proof',nonce:randomBytes(32).toString('hex'),identity:lifecycleIdentity(route),endpoint};
  const deadline=signal?AbortSignal.any([signal,AbortSignal.timeout(10_000)]):AbortSignal.timeout(10_000);
  try{
    const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:deadline,headers:{'content-type':'application/json'},body:JSON.stringify(challenge)});
    if(!response.ok||!response.body)fail('lifecycle_endpoint_unavailable');const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16*1024){await reader.cancel();fail('lifecycle_endpoint_proof');}chunks.push(part.value);}
    const p=JSON.parse(Buffer.concat(chunks).toString('utf8')) as UnitPlacementProof,body=placementProofBody(challenge);
    if(!lifecycleFields(p,['format','nonce','identity','endpoint','signature'])||!sameLifecycle({...p,signature:undefined},{...body,signature:undefined})||!verifyLifecycle(body,p.signature,route.publicKey))fail('lifecycle_endpoint_proof');
    if(deadline.aborted)fail('lifecycle_endpoint_unavailable');
  }catch{fail('lifecycle_endpoint_unavailable');}
}
