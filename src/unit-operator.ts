/** Shared private admission for foreground processing and local funding. */
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {openUnitAdministration} from './unit-engine.ts';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';

export function openOperatorUnit(path:string,readOnly=false){
  const directory=privateDirectory(checkedPath(path));
  privateFile(join(directory,'unit.json'));privateFile(join(directory,'unit.sqlite'));
  for(const suffix of ['-wal','-shm','-journal'])if(existsSync(join(directory,'unit.sqlite'+suffix)))privateFile(join(directory,'unit.sqlite'+suffix));
  const engine=openUnitAdministration(directory,readOnly);
  try{
    engine.integrityGate(engine.store.unit!.memoir);
    return engine;
  }catch(error){engine.close();throw error;}
}
