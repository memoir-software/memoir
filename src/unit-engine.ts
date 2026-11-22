/** Descriptor-bound unit storage opening without listener or public-asset
 * dependencies. Private administration and services share this boundary. */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Engine} from './engine/core.ts';
import {validateUnit} from './unit-descriptor.ts';
import {operationalHolds} from './operational-holds.ts';
import {digest,fail} from './store.ts';
import {loadSystem} from './system.ts';

export const readUnitDescriptor=(directory:string)=>validateUnit(JSON.parse(readFileSync(join(directory,'unit.json'),'utf8')));
export function openUnitEngine(directory:string,options:{now?:()=>string;readOnly?:boolean}={}) {
  return new Engine(join(directory,'unit.sqlite'),options.now,{unit:readUnitDescriptor(directory),readOnly:options.readOnly});
}
/** Access and ordinary private operations require current teaching and no
 * stored hold. Update and inspection intentionally use their own policies. */
export function openUnitAdministration(directory:string,readOnly=false) {
  const engine=openUnitEngine(directory,{readOnly});
  try{
    const holds=operationalHolds(engine.store.db);
    if(holds.includes('restore-hold'))fail('restore_held');
    if(holds.includes('integrity-halt'))fail('integrity_halt');
    if(holds.includes('development-pause'))fail('development_paused');
    if(engine.store.get('system')?.data.fingerprint!==digest(JSON.stringify(loadSystem())))fail('system_version');
    return engine;
  }catch(error){engine.close();throw error;}
}
