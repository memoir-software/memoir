/** Private operator orchestration: verification and copy keep one source read view. */
import {createUnitInstallation,type UnitCreationOptions} from './unit-creation.ts';
import {fail} from './store.ts';
import {loadSystem} from './system.ts';
import {prepareLegacyUnitConversion,closeLegacyUnitConversion,legacyConversionDescription,type LegacyUnitMapping} from './legacy-unit-input.ts';
export type {LegacyUnitMapping,LegacyUnitConversionSummary} from './legacy-unit-input.ts';
export function convertLegacyUnit(snapshot:string,snapshotSha256:string,directory:string,operation:string,mapping:unknown,options:Omit<UnitCreationOptions,'archiveSeed'|'conversion'>={}){
  if(Object.hasOwn(options,'hostCustody'))fail('legacy_unit_profile','Runtime custody is separate from protected-memory conversion.');
  const token=prepareLegacyUnitConversion(snapshot,snapshotSha256,mapping,options.systemPages??loadSystem());
  try{const result=createUnitInstallation(directory,token.name,operation,legacyConversionDescription(token).owner,{...options,conversion:token});return {...result,conversion:legacyConversionDescription(token).summary};}
  finally{closeLegacyUnitConversion(token);}
}
