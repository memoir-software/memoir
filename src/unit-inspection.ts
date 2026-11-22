/** Private bounded native metadata observation, never admission or recovery. */
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {privateDirectory,privateFile} from './private-files.ts';
import {validateUnit,unitOwnership,parseUnitPlacement} from './unit-descriptor.ts';
import {inspectUnitHostPlacement,unitHostDirectory} from './unit-placement.ts';
import {digest,fail,schemaVersion} from './store.ts';
import {loadSystem} from './system.ts';
import {resolveJson} from './content.ts';
import {operationalHolds} from './operational-holds.ts';

function family(path:string){
  privateFile(path);
  for(const suffix of ['-wal','-shm','-journal'])if(lstatSync(path+suffix,{throwIfNoEntry:false}))privateFile(path+suffix);
}
const invalid=():never=>fail('unit_inspection','Native unit metadata could not be inspected. Preserve the selected unit and host evidence for private administrator investigation.');

/** The two read snapshots are separate and may race with normal operation.
 * Readonly SQLite may update SHM; this is not a retained-backup inspector. */
export function inspectUnit(path:string){
  try{
    const directory=privateDirectory(path),descriptor=join(directory,'unit.json'),database=join(directory,'unit.sqlite');
    privateFile(descriptor);if(lstatSync(descriptor).size>256*1024)invalid();
    const unit=validateUnit(JSON.parse(readFileSync(descriptor,'utf8')));
    family(database);
    const host=privateDirectory(unitHostDirectory(directory));family(join(host,'catalog.sqlite'));
    privateFile(join(directory,'host-placement.json'));privateFile(join(directory,'creation'));
    // Existing catalog inspection uses its own readonly BEGIN transaction.
    // Project it below: activation/operation records are never returned.
    const placement=inspectUnitHostPlacement(directory,unit);
    const db=new DatabaseSync(database,{readOnly:true});
    try{
      db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000; BEGIN');
      const value=(key:string)=>db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;
      if(value('schema')!==schemaVersion||!isDeepStrictEqual(JSON.parse(String(value('unit-descriptor'))),unitOwnership(unit)))invalid();
      const embedded=parseUnitPlacement(value('unit-placement'),unit.memoir);
      if(embedded.generation!==unit.generation||!isDeepStrictEqual(embedded,{memoir:unit.memoir,generation:unit.generation,lifecycle:embedded.lifecycle,
        ...(embedded.lifecycle==='fenced'?{operation:embedded.operation}:{})}))invalid();
      // This fixed metadata row may reference system-view text/packs. Use the
      // normal logical codec without opening any page or ordinary/private row.
      const system=db.prepare("SELECT kind,memoir,state,data,refs FROM records WHERE id='system'").get();
      if(system?.kind!=='memoir'||system.memoir!=='system'||system.state!=='active')invalid();
      const teaching=resolveJson(db,system!);
      if(typeof teaching?.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(teaching.fingerprint))invalid();
      const holds=operationalHolds(db);
      const result={inspection:'unit-local-metadata' as const,observation:'separate-local-snapshots' as const,
        memoir:unit.memoir,generation:unit.generation,embeddedLifecycle:embedded.lifecycle,storageVersion:schemaVersion,
        teachingMatchesCheckout:teaching.fingerprint===digest(JSON.stringify(loadSystem())),
        holds:{restore:holds.includes('restore-hold'),integrity:holds.includes('integrity-halt'),development:holds.includes('development-pause')},
        localPlacement:{headMatchesSelected:placement.head?.generation===unit.generation&&placement.head?.placement===placement.placement.placement,
          hold:placement.hold?.kind??null,retired:placement.retired!==undefined,deleted:placement.deleted!==undefined},
        availability:'not-checked' as const,integrity:'not-checked' as const,executableSchema:'not-checked' as const,
        globalFreshness:'not-checked' as const,restoration:'not-checked' as const,activation:'not-authorized' as const};
      db.exec('COMMIT');return result;
    }finally{db.close();}
  }catch{return invalid();}
}
