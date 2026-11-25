/** Private lifecycle producer and recipient reconciliation. No polling or content access. */
import {join} from 'node:path';
import {privateDirectory} from './private-files.ts';
import {readPrivateConfiguration,validateSigningKey} from './private-configuration.ts';
import {publicSigningKey} from './private-configuration.ts';
import {validateUnit,type UnitDescriptor} from './unit-descriptor.ts';
import {requireUnitHostPlacement,inspectUnitHostReservation,readUnitHostOperation,readUnitHostAddress,advanceUnitHostAddress} from './unit-placement.ts';
import {privateActivatedReservation} from './unit-handover.ts';
import {fail} from './store.ts';
import {validateMovementNotice,validateLifecycleIdentity,validateAddressNotice,verifyAddressNotice,lifecycleIdentity,lifecycleAddressEndpoint,sameLifecycle,lifecycleFields,placementProofBody,signLifecycle,type UnitLifecycleIdentity,type UnitMovementNotice,type UnitAddressNotice,type UnitAddress,type UnitRouteAddress,type UnitPlacementChallenge} from './unit-lifecycle-contract.ts';
import type {JWK} from 'jose';
export * from './unit-lifecycle-contract.ts';
export * from './client-route-store.ts';
function descriptor(directory:string){privateDirectory(directory);return validateUnit(readPrivateConfiguration(join(directory,'unit.json')));}
export function unitMovementNotice(directory:string):UnitMovementNotice {
  const unit=descriptor(directory),s=inspectUnitHostReservation(directory,unit);
  if(privateActivatedReservation(directory,unit))fail('handover_private_only');
  const movement=readUnitHostOperation(directory,unit,'movement');
  const notice={movement,activation:s.activation?.receipt} as UnitMovementNotice;const route=validateMovementNotice(notice);
  if(!s.activation||route.memoir!==unit.memoir||route.generation!==unit.generation||route.placement!==s.placement.placement||!sameLifecycle(s.activation.placement,s.placement))fail('lifecycle_notice');return notice;
}
function placementKey(directory:string,unit:UnitDescriptor):JWK {
  const authority=readPrivateConfiguration(join(directory,'placement-authority.json'));validateSigningKey(authority.privateKey,true);
  if(authority.format!=='memoir-placement-authority-1'||authority.memoir!==unit.memoir||authority.generation!==unit.generation)fail('lifecycle_authority');
  return authority.privateKey;
}
/** The address this placement publishes: its newest signed statement, otherwise
 * a successor's initial address from the movement its predecessor signed. */
export function unitCurrentAddress(directory:string):UnitRouteAddress|undefined {
  const unit=descriptor(directory),stored=readUnitHostAddress(directory,unit);
  const local=privateActivatedReservation(directory,unit);
  if(local)return {endpoint:local.successor.endpoint,sequence:0};
  if(stored)return {endpoint:stored.document.endpoint,sequence:stored.document.sequence};
  return unit.generation>1?validateMovementNotice(unitMovementNotice(directory)).address:undefined;
}
/** Private administration: publish a newer address within this generation. The
 * placement key signs it, so recipients accept it without repinning. */
export function changeUnitAddress(directory:string,input:{memoir:string;generation:number;sequence:number;endpoint:string}):UnitAddressNotice {
  if(!lifecycleFields(input,['memoir','generation','sequence','endpoint'])||!Number.isSafeInteger(input.sequence)||input.sequence<1||!lifecycleAddressEndpoint(input.endpoint))fail('lifecycle_admin_inputs');
  const unit=descriptor(directory);if(unit.memoir!==input.memoir||unit.generation!==input.generation)fail('unit_generation_mismatch');
  const s=requireUnitHostPlacement(directory,unit),key=placementKey(directory,unit);
  const identity:UnitLifecycleIdentity={memoir:unit.memoir,generation:unit.generation,publicKey:publicSigningKey(key),placement:s.placement.placement};
  if(unit.generation>1&&!sameLifecycle(lifecycleIdentity(validateMovementNotice(unitMovementNotice(directory))),identity))fail('lifecycle_authority');
  const document:UnitAddress={format:'memoir-address-1',memoir:unit.memoir,generation:unit.generation,placement:s.placement.placement,sequence:input.sequence,endpoint:input.endpoint};
  const notice:UnitAddressNotice={address:{document,signature:signLifecycle(document,key)}};verifyAddressNotice(notice,identity);
  return {address:advanceUnitHostAddress(directory,unit,notice.address)};
}
export function unitAddressNotice(directory:string):UnitAddressNotice {
  const unit=descriptor(directory),stored=readUnitHostAddress(directory,unit);if(!stored)fail('lifecycle_unknown');
  const notice={address:stored};validateAddressNotice(notice);return notice;
}
/** The host compares the address the caller says it called with its own
 * configured address. A relayed challenge therefore names the wrong address. */
export function answerUnitPlacementChallenge(directory:string,endpoint:string,c:UnitPlacementChallenge){
  if(!lifecycleFields(c,['operation','nonce','identity','endpoint'])||c.operation!=='unit_placement_proof'||typeof c.nonce!=='string'||!/^[a-f0-9]{64}$/.test(c.nonce)||c.endpoint!==endpoint)fail('lifecycle_challenge');
  const identity=validateLifecycleIdentity(c.identity),unit=descriptor(directory),s=requireUnitHostPlacement(directory,unit),key=placementKey(directory,unit);
  const actual={memoir:unit.memoir,generation:unit.generation,publicKey:publicSigningKey(key),placement:s.placement.placement};
  if(!sameLifecycle(identity,actual))fail('lifecycle_challenge');
  const local=privateActivatedReservation(directory,unit);
  if(local&&(!sameLifecycle(local.successor.publicKey,actual.publicKey)||local.successor.endpoint!==endpoint))fail('lifecycle_challenge');
  // A successor's identity was bound by its predecessor; initial identities are
  // independently configured administrator pins.
  if(unit.generation>1&&!local&&!sameLifecycle(lifecycleIdentity(validateMovementNotice(unitMovementNotice(directory))),identity))fail('lifecycle_challenge');
  const published=local?undefined:unitCurrentAddress(directory);if(published&&published.endpoint!==endpoint)fail('lifecycle_address_mismatch');
  const body=placementProofBody(c);return {...body,signature:signLifecycle(body,key)};
}
