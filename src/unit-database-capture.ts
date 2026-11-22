/** Private database-only preservation, without admitting or restoring a unit. */
import {closeSync,lstatSync,mkdirSync,openSync,readdirSync,renameSync,statSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkedPath,privateDirectory,privateFile,syncDirectory,writeNew} from './private-files.ts';
import {fileDigest,snapshotDatabase} from './snapshot-files.ts';
import {checkUnitDatabase} from './unit-backup.ts';
import {fail} from './store.ts';

const inside=(path:string,root:string)=>path===root||path.startsWith(root+sep);
const safeCodes=new Set(['ENOENT','EEXIST','EACCES','ENOSPC','symlink_refused','private_file_required','private_directory_required',
  'unit_capture_overlap','unit_capture_artifacts','unit_capture_usage']);
function captureError(error:unknown):never{
  const code=(error as {code?:string})?.code;
  return fail(code==='unit_backup_data'?'unit_capture_data':code&&safeCodes.has(code)?code:'unit_capture_failed',
    'Capture did not return successfully. Preserve and inspect the selected destination before any further capture.');
}

/** The selected source is SQLite-opened read-only; that can still change SHM.
 * Never select a retained original/backup whose raw family must stay untouched.
 * Only this operation's incomplete snapshot is data-checked. After publication,
 * the retained database is read solely as bytes, never SQLite-opened here. */
export function captureUnitDatabase(path:string,destination:string){
  try{
    const source=checkedPath(path),sourceDirectory=privateDirectory(dirname(source));privateFile(source);
    for(const suffix of ['-wal','-shm','-journal'])if(lstatSync(source+suffix,{throwIfNoEntry:false}))privateFile(source+suffix);
    const target=checkedPath(destination,true);privateDirectory(dirname(target));
    if(inside(target,sourceDirectory)||inside(sourceDirectory,target))fail('unit_capture_overlap');
    // Exclusive new directory; an earlier complete or partial result is never reused.
    mkdirSync(target,{mode:0o700});syncDirectory(dirname(target));
    const database=join(target,'database.sqlite');
    closeSync(openSync(database,'wx',0o600));
    snapshotDatabase(source,database);
    const dataCheck=checkUnitDatabase(database);
    // The closed staged result must be self-contained. Preserve unexpected
    // sidecars or files as incomplete evidence instead of deleting them.
    if(readdirSync(target).join()!=='database.sqlite')fail('unit_capture_artifacts');
    privateFile(database);
    const manifest={format:'memoir-unit-database-capture-1' as const,state:'complete' as const,at:new Date().toISOString(),
      capture:{method:'sqlite-vacuum-into',scope:'one-selected-database'},
      database:{path:'database.sqlite',bytes:statSync(database).size,sha256:fileDigest(database)},dataCheck,
      exclusions:['unit.json','host-placement-authority','runtime-conversations','client-state','provider-state','configuration'],
      sourceProvenance:'not-certified',globalFreshness:'not-checked',externalEffects:'not-checked',restoration:'not-checked',activation:'not-authorized'};
    writeNew(join(target,'manifest.pending.json'),manifest);
    // Publication is last. A later fsync/response failure can leave a complete
    // manifest: failure never establishes rollback or absence of this artifact.
    renameSync(join(target,'manifest.pending.json'),join(target,'manifest.json'));syncDirectory(target);
    return manifest;
  }catch(error){return captureError(error);}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const [command,path,destination,...extra]=process.argv.slice(2);
    if(command!=='capture'||!path||!destination||extra.length)fail('unit_capture_usage');
    console.log(JSON.stringify(captureUnitDatabase(path,destination)));
  }catch(error){
    const code=(error as {code?:string}).code;
    console.error(JSON.stringify({error:code&&[...safeCodes,'unit_capture_data','unit_capture_failed'].includes(code)?code:'unit_capture_failed',
      destinationMayRemain:true,completion:'inspect-destination'}));process.exitCode=1;
  }
}
