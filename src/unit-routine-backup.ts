/** Private routine database copies. No Engine, placement admission or restore. */
import {backup as sqliteBackup,DatabaseSync} from 'node:sqlite';
import type {Stats} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {closeSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmdirSync,statSync,unlinkSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkedPath,privateDirectory,privateFile,syncDirectory,writeNew} from './private-files.ts';
import {fileDigest,syncFile} from './snapshot-files.ts';
import {checkUnitDatabase} from './unit-backup.ts';
import {unitOwnership,validateUnit} from './unit-descriptor.ts';
import {parsePrivateConfiguration,readPrivateConfiguration} from './private-configuration.ts';
import {digest,fail} from './store.ts';
import {release,version} from './release.ts';

const format='memoir-unit-routine-backup-1';
const exclusions=['unit.json','host-placement-authority','runtime-conversations','client-state','provider-state','configuration'];
const inside=(path:string,root:string)=>path===root||path.startsWith(root+sep);
const names=(value:object)=>Object.keys(value).sort().join();
const keys=(value:unknown,expected:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&names(value)===expected.sort().join();
const refuse=(suffix:string):never=>fail('unit_routine_'+suffix,'Routine backup did not return successfully. Preserve and inspect its exact directory before another invocation.');
const json=(path:string)=>{privateFile(path);return readPrivateConfiguration(path);};
interface Binding {format:typeof format;database:string;descriptorSha256:string;keep:number;}
interface Manifest {
 format:typeof format;state:'complete';binding:string;sequence:number;started:string;
 sourceFile:{dev:number;ino:number};database:{path:'database.sqlite';bytes:number;sha256:string;identity:{dev:number;ino:number;mtimeMs:number;ctimeMs:number}};
 dataCheck:ReturnType<typeof checkUnitDatabase>;release:string|null;version:string|null;
 exclusions:string[];hostAuthority:'not-checked';globalFreshness:'not-checked';restoration:'not-checked';activation:'not-authorized';
}
const identity=(s:Stats)=>({dev:s.dev,ino:s.ino,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs});
function source(path:string){
 const directory=privateDirectory(path),database=join(directory,'unit.sqlite'),descriptor=join(directory,'unit.json');privateFile(database);privateFile(descriptor);
 for(const suffix of ['-wal','-shm','-journal'])if(lstatSync(database+suffix,{throwIfNoEntry:false}))privateFile(database+suffix);
 const bytes=readFileSync(descriptor),unit=validateUnit(parsePrivateConfiguration(bytes.toString('utf8')));
 return {directory,database,descriptor,unit,descriptorSha256:createHash('sha256').update(bytes).digest('hex'),stat:statSync(database)};
}
function inventory(directory:string,binding:Binding,verifyBytes=false){
 const entries:Manifest[]=[];
 for(const name of readdirSync(directory).sort()){
  if(name==='routine.json'||name==='.lock')continue;
  if(!/^backup-\d{12}$/.test(name))refuse('inventory');
  const path=join(directory,name);privateDirectory(path);
  if(readdirSync(path).sort().join()!=='database.sqlite,manifest.json')refuse('incomplete');
  const packet=json(join(path,'manifest.json')) as any,m=packet?.manifest as Manifest;
  if(!keys(packet,['sha256','manifest'])||!keys(m,['format','state','binding','sequence','started','sourceFile','database','dataCheck','release','version','exclusions','hostAuthority','globalFreshness','restoration','activation'])||
   packet.sha256!==digest(JSON.stringify(m))||m.format!==format||m.state!=='complete'||m.binding!==digest(JSON.stringify(binding))||
   !Number.isSafeInteger(m.sequence)||m.sequence<1||name!==`backup-${String(m.sequence).padStart(12,'0')}`||
   typeof m.started!=='string'||new Date(m.started).toISOString()!==m.started||
   !keys(m.sourceFile,['dev','ino'])||![m.sourceFile.dev,m.sourceFile.ino].every(v=>Number.isSafeInteger(v)&&v>=0)||
   !keys(m.database,['path','bytes','sha256','identity'])||m.database.path!=='database.sqlite'||!Number.isSafeInteger(m.database.bytes)||m.database.bytes<1||!/^[a-f0-9]{64}$/.test(m.database.sha256)||
   !keys(m.database.identity,['dev','ino','mtimeMs','ctimeMs'])||Object.values(m.database.identity).some(v=>typeof v!=='number'||!Number.isFinite(v))||
   !isDeepStrictEqual(m.exclusions,exclusions)||m.hostAuthority!=='not-checked'||m.globalFreshness!=='not-checked'||m.restoration!=='not-checked'||m.activation!=='not-authorized')refuse('manifest');
  // Completed copies are retained evidence: inspect only bytes, never SQLite.
  const file=join(path,'database.sqlite');privateFile(file);
  const observed=statSync(file);
  if(observed.size!==m.database.bytes||!isDeepStrictEqual(identity(observed),m.database.identity))refuse('artifact_changed');
  if(verifyBytes&&fileDigest(file)!==m.database.sha256)refuse('checksum');
  entries.push(m);
 }
 return entries;
}
export interface RoutineBackupOptions {
 keep?:number;
 /** Tests observe exact boundaries without weakening production checks. */
 beforeSnapshot?:()=>void;afterSnapshot?:()=>void;afterPublication?:()=>void;
}
export async function backupUnitRoutine(path:string,destination:string,options:RoutineBackupOptions={}){
 const keep=options.keep??3;if(!Number.isInteger(keep)||keep<1||keep>99)refuse('usage');
 const selected=source(path),directory=checkedPath(destination,true);privateDirectory(dirname(directory));
 if(inside(directory,selected.directory)||inside(selected.directory,directory))refuse('overlap');
 const binding:Binding={format,database:selected.database,descriptorSha256:selected.descriptorSha256,keep};
 const present=lstatSync(directory,{throwIfNoEntry:false});
 if(!present){mkdirSync(directory,{mode:0o700});syncDirectory(dirname(directory));}
 else privateDirectory(directory);
 const lock=join(directory,'.lock');
 try{mkdirSync(lock,{mode:0o700});}catch(error){if((error as {code?:string}).code==='EEXIST')refuse('locked');throw error;}
 const token=crypto.randomUUID(),lockOwner={token,pid:process.pid,started:new Date().toISOString()};let owned=false;
 try{
  writeNew(join(lock,'owner.json'),lockOwner);owned=true;syncDirectory(directory);
  if(!present){writeNew(join(directory,'routine.json'),binding);syncDirectory(directory);}
  else if(!isDeepStrictEqual(json(join(directory,'routine.json')),binding))refuse('binding');
  const entries=inventory(directory,binding),latest=entries.at(-1),started=new Date().toISOString(),since=latest?Date.parse(latest.started):-Infinity;
  if(Date.parse(started)<since)refuse('clock');
  const unchanged=latest&&selected.stat.dev===latest.sourceFile.dev&&selected.stat.ino===latest.sourceFile.ino&&
   [selected.database,selected.database+'-wal'].every(file=>{const s=lstatSync(file,{throwIfNoEntry:false});return !s||Math.max(s.mtimeMs,s.ctimeMs)<since;});
  if(unchanged)return {state:'unchanged' as const,started:latest.started,sequence:latest.sequence,database:latest.database,hostAuthority:'not-checked',restoration:'not-checked',activation:'not-authorized',retainedChecksum:'not-rechecked'};
  const sequence=(latest?.sequence??0)+1;if(sequence>999999999999)refuse('sequence');
  const output=join(directory,`backup-${String(sequence).padStart(12,'0')}`);mkdirSync(output,{mode:0o700});syncDirectory(directory);
  const database=join(output,'database.sqlite');closeSync(openSync(database,'wx',0o600));
  const db=new DatabaseSync(selected.database,{readOnly:true,timeout:5000});
  try{options.beforeSnapshot?.();await sqliteBackup(db,database,{rate:2**31-1});}finally{db.close();}
  options.afterSnapshot?.();
  // Online backup retains the source's WAL journal mode. Normalize only this
  // invocation's exclusive incomplete output, so later readonly checks leave no
  // sidecar dependency. SQLite performs its own checkpoint; no files are unlinked.
  const staged=new DatabaseSync(database);
  try{if(staged.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode!=='delete')refuse('artifacts');}finally{staged.close();}
  syncFile(database);
  const dataCheck=checkUnitDatabase(database,{executableSchema:true});
  const copy=new DatabaseSync(database,{readOnly:true});
  try{const owner=JSON.parse(String(copy.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get()?.value));
   if(!isDeepStrictEqual(owner,unitOwnership(selected.unit))||dataCheck.embedded.generation!==selected.unit.generation)refuse('source_binding');
  }finally{copy.close();}
  const current=source(path);
  if(current.descriptorSha256!==selected.descriptorSha256||current.stat.dev!==selected.stat.dev||current.stat.ino!==selected.stat.ino)refuse('source_changed');
  if(readdirSync(output).join()!=='database.sqlite')refuse('artifacts');
  const manifest:Manifest={format,state:'complete',binding:digest(JSON.stringify(binding)),sequence,started,
   sourceFile:{dev:selected.stat.dev,ino:selected.stat.ino},database:{path:'database.sqlite',bytes:statSync(database).size,sha256:fileDigest(database),identity:identity(statSync(database))},dataCheck,release,version,
   exclusions,hostAuthority:'not-checked',globalFreshness:'not-checked',restoration:'not-checked',activation:'not-authorized'};
  writeNew(join(output,'manifest.pending.json'),{sha256:digest(JSON.stringify(manifest)),manifest});
  renameSync(join(output,'manifest.pending.json'),join(output,'manifest.json'));syncDirectory(output);
  options.afterPublication?.();
  if(!isDeepStrictEqual(inventory(directory,binding,true),[...entries,manifest]))refuse('inventory');
  // Only exact complete entries validated above belong to the routine rotation.
  const removed:number[]=[];
  for(const old of [...entries,manifest].slice(0,-keep)){
   const folder=join(directory,`backup-${String(old.sequence).padStart(12,'0')}`);
   if(readdirSync(folder).sort().join()!=='database.sqlite,manifest.json')refuse('inventory');
   unlinkSync(join(folder,'database.sqlite'));unlinkSync(join(folder,'manifest.json'));rmdirSync(folder);removed.push(old.sequence);
  }
  syncDirectory(directory);
  return {...manifest,state:'backed_up' as const,removed};
 }catch(error){const code=(error as {code?:string}).code;if(code?.startsWith('unit_routine_'))throw error;return refuse('failed');}
 finally{
  // A crashed process leaves this lock. A later invocation never guesses it stale.
  if(owned&&isDeepStrictEqual(json(join(lock,'owner.json')),lockOwner)){
   unlinkSync(join(lock,'owner.json'));rmdirSync(lock);syncDirectory(directory);
  }
 }
}
const usage='node src/unit-routine-backup.ts run PRIVATE_UNIT_DIR PRIVATE_ROUTINE_DIRECTORY [--keep N]';
export async function unitRoutineBackupCommand(args:string[]){
 const [command,path,destination,...flags]=args;
 if(command!=='run'||!path||!destination||flags.length&&(flags.length!==2||flags[0]!=='--keep'||!/^[1-9]\d?$/.test(flags[1])))refuse('usage');
 return backupUnitRoutine(path,destination,{keep:flags.length?Number(flags[1]):undefined});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(await unitRoutineBackupCommand(process.argv.slice(2))));}
 catch(error){const code=(error as {code?:string}).code;
  console.error(JSON.stringify({error:code?.startsWith('unit_routine_')?code:'unit_routine_failed',help:usage,destinationMayRemain:true,completion:'inspect-destination'}));process.exitCode=1;}
}
