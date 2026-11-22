/** Private access administration selects one admitted unit before any effect.
 * Delivery belongs to this placement; portable receipts preserve spent keys. */
import type {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {openUnitAdministration} from './unit-engine.ts';
import {canonicalUnitDirectory,requireUnitHostPlacement,inspectUnitHostReservation} from './unit-placement.ts';
import {validateUnit,type UnitDescriptor} from './unit-descriptor.ts';
import {privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {ownLocalInstance,removeStaleOwner} from './local-ownership.ts';
import {fail} from './store.ts';
import {deliveryKey} from './local-delivery.ts';
import {executeAccess,previewAccess,validateAccessRequest,inspectAccessArtifacts,type AccessRequest,type AccessHooks} from './access-operation.ts';

function selected(path:string){
  const directory=privateDirectory(canonicalUnitDirectory(path));
  privateFile(join(directory,'unit.json'));const unit=validateUnit(readPrivateConfiguration(join(directory,'unit.json')));
  requireUnitHostPlacement(directory,unit);return {directory,unit};
}
export function previewUnitAccess(path:string,input:AccessRequest){
  const request=validateAccessRequest(input),{directory}=selected(path),e=openUnitAdministration(directory,true);
  try{return e.store.snapshot(()=>previewAccess(e.store,request));}finally{e.close();}
}
export function changeUnitAccess(path:string,key:string,input:AccessRequest,hooks:AccessHooks={}){
  if(!deliveryKey(key))fail('invalid_access_key');
  const request=validateAccessRequest(input),{directory,unit}=selected(path);
  // Validate holds/teaching without a writable constructor. Recheck after
  // cooperative ownership; the Store also guards every mutation by placement.
  const inspected=openUnitAdministration(directory,true);inspected.close();
  const owner=join(directory,'processing-owner.json');
  if(existsSync(owner)){privateFile(owner);if(readPrivateConfiguration(owner).operation==='recovery')removeStaleOwner(directory);}
  const release=ownLocalInstance(directory,'recovery');
  try{
    const placement=requireUnitHostPlacement(directory,unit).placement.placement,e=openUnitAdministration(directory,false);
    try{return executeAccess(e,directory,key,request,hooks,{placement});}finally{e.close();}
  }finally{release();}
}
/** Called under stopped/cooperative ownership by handover and deletion. This
 * deliberately accepts a fenced source for inventory, never ordinary mutation. */
export function inspectUnitAccessArtifacts(directory:string,db:DatabaseSync,unit:UnitDescriptor){
  const placement=inspectUnitHostReservation(directory,unit).placement.placement;
  inspectAccessArtifacts(directory,db,placement,unit.memoir);
}
