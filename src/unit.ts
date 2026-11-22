/** The v0.4 production entry point. Legacy Engine(path) is retained only for
 * conversion and remaining historical fixtures; normal launch requires a unit. */
import {join} from 'node:path';
import {privateFile} from './private-files.ts';
import {fail} from './store.ts';
import {createUnitInstallation} from './unit-creation.ts';
import {readUnitDescriptor as descriptor,openUnitEngine} from './unit-engine.ts';
export {openUnitEngine} from './unit-engine.ts';
import {createMemoryService} from './memory-service.ts';
import {canonicalUnitDirectory,requireUnitHostPlacement,holdUnitHostPlacement,routedUnitDirectory} from './unit-placement.ts';
export {unitHostDirectory} from './unit-placement.ts';
export type {UnitDescriptor} from './unit-descriptor.ts';
type Options=import('./unit-creation.ts').UnitCreationOptions;
export function createUnitEngine(directory:string,name:string,operation:string,options:Options={}) {
  const {engine,unit}=createUnitInstallation(directory,name,operation,null,options);return {engine,unit};
}
/** Routing is content-free and chooses one unit before authentication. A
 * selected service performs its normal account checks; no credential scan. */
export function createUnitService(directory:string,options:Parameters<typeof createMemoryService>[1]={}) {
  const engine=openUnitEngine(directory);
  try{return {engine,service:createMemoryService(engine,options),close:()=>engine.close()};}catch(error){engine.close();throw error;}
}
export class UnitCatalog {
  private root:string;
  constructor(root:string){this.root=root;}
  /** Registration validates an existing placement; it never adopts a copy. */
  register(memoir:string,directory:string){const unit=descriptor(directory);if(unit.memoir!==memoir)fail('unit_route_conflict');const state=requireUnitHostPlacement(directory,unit);if(routedUnitDirectory(this.root,memoir)!==state.placement.directory)fail('unit_route_conflict');}
  open(memoir:string){const directory=routedUnitDirectory(this.root,memoir),engine=openUnitEngine(directory);if(engine.store.unit!.memoir!==memoir){engine.close();fail('unavailable');}return engine;}
}

export {fenceUnitSource} from './unit-fencing.ts';

/** Stopped-process restore preparation only. This records a durable external
 * hold before an administrator copies/restores files; it never restores or
 * reactivates them. Missing host authority already refuses ordinary admission. */
export function holdUnitForRestore(directory:string,input:{memoir:string;generation:number;operation:string;processesStopped:true}){
  if(input.processesStopped!==true)fail('handover_processes_not_stopped');
  directory=canonicalUnitDirectory(directory);privateFile(join(directory,'unit.json'));
  const selected=descriptor(directory);
  if(selected.memoir!==input.memoir)fail('unit_identity_mismatch');
  if(selected.generation!==input.generation)fail('unit_generation_mismatch');
  return holdUnitHostPlacement(directory,selected,'restore',input.operation);
}
