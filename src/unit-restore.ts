/** A deliberately narrow same-placement recovery. Only a healthy snapshot made
 * by this operation AFTER its durable host hold can be installed. Arbitrary old
 * backups and lost/rolled-back host authority require a different review. */
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkedPath,privateDirectory,privateFile,syncDirectory,writeNew} from './private-files.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {digest,fail} from './store.ts';
import {validateUnit,type UnitDescriptor} from './unit-descriptor.ts';
import {inspectHandoverDatabase} from './unit-handover-files.ts';
import {checkUnitDatabase} from './unit-backup.ts';
import {copyPrivate,fileDigest,snapshotDatabase} from './snapshot-files.ts';
import {checkRestoreFamily as checkFamily,inventoryRestoreFiles as inventory,restoreFamily as family,type RestoreArtifact as Artifact} from './unit-restore-files.ts';
import {canonicalUnitDirectory,inspectUnitHostReservation,readUnitHostOperation,retainUnitHostOperation,completeUnitHostRestore,unitHostDisposition,holdUnitHostPlacement,type HostPlacement,type UnitHostHold} from './unit-placement.ts';

export interface UnitRestoreRequest {memoir:string;generation:number;operation:string;processesStopped:true;destination:string;}
interface Capture {format:'memoir-unit-restore-capture-1';request:UnitRestoreRequest;unit:UnitDescriptor;placement:HostPlacement;hold:UnitHostHold;artifacts:Artifact[];snapshot:string;commitment:string;}
interface Installation {format:'memoir-unit-restore-installation-1';commitment:string;family:{path:string;sha256:string}[];}
type Stage='held'|'capture-requested'|'capture-committed'|'installation-planned'|'family-preserved'|'files-installed'|'released';
type Options={at?:(stage:Stage)=>void};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const inside=(path:string,root:string)=>path===root||path.startsWith(root+sep);
function request(directory:string,input:UnitRestoreRequest){
  if(!input||Object.keys(input).sort().join()!=='destination,generation,memoir,operation,processesStopped'||input.processesStopped!==true||
    !/^m_[a-f0-9]{32}$/.test(input.memoir)||!Number.isSafeInteger(input.generation)||input.generation<1||
    typeof input.operation!=='string'||!input.operation.trim()||input.operation.trim()!==input.operation||input.operation.length>256||typeof input.destination!=='string'||!input.destination)fail('unit_restore_inputs');
  const destination=checkedPath(input.destination,!existsSync(input.destination));privateDirectory(dirname(destination));
  if(inside(destination,directory)||inside(directory,destination))fail('unit_restore_overlap');
  return {...input,destination};
}
function descriptor(directory:string){privateFile(join(directory,'unit.json'));return validateUnit(JSON.parse(readFileSync(join(directory,'unit.json'),'utf8')));}
function mkdir(path:string){mkdirSync(path,{mode:0o700});syncDirectory(dirname(path));}
function selection(directory:string,input:UnitRestoreRequest){
  const unit=descriptor(directory);if(unit.memoir!==input.memoir||unit.generation!==input.generation)fail('unit_restore_binding');return unit;
}
function captured(directory:string,input:UnitRestoreRequest){
  const value=readUnitHostOperation(directory,input,'restore-capture') as Capture|undefined;
  if(!value)return;
  const {commitment,...body}=value;
  if(value.format!=='memoir-unit-restore-capture-1'||!same(value.request,input)||commitment!==digest(JSON.stringify(body)))fail('unit_restore_binding');
  return value;
}
function frozen(capture:Capture){
  privateDirectory(capture.request.destination);
  if(fileDigest(join(capture.request.destination,'snapshot.sqlite'))!==capture.snapshot)fail('unit_restore_artifact_changed');
}
function current(directory:string,capture:Capture){
  const s=inspectUnitHostReservation(directory,capture.unit);
  if(!same(s.placement,capture.placement)||!same(s.hold,capture.hold)||s.hold?.kind!=='restore'||s.deleted||s.retired||
    !s.head||s.head.generation!==capture.unit.generation||s.head.placement!==capture.placement.placement||
    !same(descriptor(directory),capture.unit)||!same(inventory(directory),capture.artifacts))fail('unit_restore_binding');
  return s;
}
/** Validate only disposable working copies; retained snapshot.sqlite is never
 * SQLite-opened. Active contexts and unknown effects still refuse; a normally
 * closed ordinary handoff continues only in a freshly prepared same-task context. */
function validate(database:string,unit:UnitDescriptor){
  const checked=checkUnitDatabase(database,{executableSchema:true});
  if(checked.embedded.memoir!==unit.memoir||checked.embedded.generation!==unit.generation||checked.embedded.lifecycle!=='active'||checked.holds.length||checked.activeIncidents)fail('unit_restore_held');
  const db=new DatabaseSync(database,{readOnly:true});try{inspectHandoverDatabase(db,unit,undefined,'restore-closed-handoff');}finally{db.close();}
}
function observed(directory:string,capture:Capture){
  const receipt=readUnitHostOperation(directory,capture.unit,'restore-completed');
  if(!receipt)return;
  if(receipt.commitment!==capture.commitment||!same(receipt.hold,capture.hold)||!same(receipt.placement,capture.placement))fail('unit_restore_binding');
  return {state:unitHostDisposition(directory,capture.unit),commitment:capture.commitment,receipt};
}
export function prepareUnitRestore(directory:string,input:UnitRestoreRequest,options:Options={}){
  directory=canonicalUnitDirectory(directory);input=request(directory,input);const unit=selection(directory,input);
  const previous=captured(directory,input);
  if(previous){const done=observed(directory,previous);if(done)return done;current(directory,previous);frozen(previous);return {state:'held' as const,commitment:previous.commitment};}
  const release=ownLocalInstance(directory,'recovery');
  try{
    const hold=holdUnitHostPlacement(directory,unit,'restore',input.operation),host=inspectUnitHostReservation(directory,unit);options.at?.('held');
    // A prior incomplete attempt may have left unknown capture effects. Do not
    // recapture potentially changed bytes; retain its hold for private review.
    if(readUnitHostOperation(directory,unit,'restore-request')!==undefined||existsSync(input.destination))fail('unit_restore_interrupted');
    retainUnitHostOperation(directory,unit,'restore-request',{format:'memoir-unit-restore-request-1',request:input,hold,placement:host.placement});options.at?.('capture-requested');
    mkdir(input.destination);
    checkFamily(directory,true);const artifacts=inventory(directory),snapshot=join(input.destination,'snapshot.sqlite');
    snapshotDatabase(join(directory,'unit.sqlite'),snapshot);
    const working=join(input.destination,'capture-check.sqlite');copyPrivate(snapshot,working);validate(working,unit);
    if(!same(inventory(directory),artifacts))fail('unit_restore_artifact_changed');
    const body={format:'memoir-unit-restore-capture-1' as const,request:input,unit,placement:host.placement,hold,artifacts,snapshot:fileDigest(snapshot)};
    const capture:Capture={...body,commitment:digest(JSON.stringify(body))};
    retainUnitHostOperation(directory,unit,'restore-capture',capture);options.at?.('capture-committed');
    writeNew(join(input.destination,'capture.json'),capture);syncDirectory(input.destination);
    return {state:'held' as const,commitment:capture.commitment};
  }finally{release();}
}
export function restoreUnit(directory:string,input:UnitRestoreRequest&{commitment:string},options:Options={}){
  directory=canonicalUnitDirectory(directory);const {commitment,...raw}=input,selected=request(directory,raw);
  if(typeof commitment!=='string'||!/^[a-f0-9]{64}$/.test(commitment))fail('unit_restore_inputs');
  const capture=captured(directory,selected);if(!capture||capture.commitment!==commitment)fail('unit_restore_binding');
  // Receipt first: after success this call must never inspect, overwrite or
  // reinstall mutable unit content, nor release a later hold/move/deletion.
  const done=observed(directory,capture);if(done)return done;
  const release=ownLocalInstance(directory,'recovery');
  try{
    const raced=observed(directory,capture);if(raced)return raced;current(directory,capture);frozen(capture);checkFamily(directory);
    const destination=selected.destination,originals=join(destination,'preserved'),displaced=join(destination,'displaced'),working=join(destination,'working.sqlite');
    let install=readUnitHostOperation(directory,capture.unit,'restore-installation') as Installation|undefined;
    if(!install){
      if(existsSync(originals)||existsSync(displaced)||existsSync(working))fail('unit_restore_interrupted');
      mkdir(originals);mkdir(displaced);copyPrivate(join(destination,'snapshot.sqlite'),working);validate(working,capture.unit);
      install={format:'memoir-unit-restore-installation-1',commitment,family:family.filter(path=>existsSync(join(directory,path))).map(path=>({path,sha256:fileDigest(join(directory,path))}))};
      for(const file of install.family)copyPrivate(join(directory,file.path),join(originals,file.path));
      for(const file of install.family)if(fileDigest(join(directory,file.path))!==file.sha256||fileDigest(join(originals,file.path))!==file.sha256)fail('unit_restore_artifact_changed');
      retainUnitHostOperation(directory,capture.unit,'restore-installation',install);options.at?.('installation-planned');
    }
    if(install.format!=='memoir-unit-restore-installation-1'||install.commitment!==commitment||
      !Array.isArray(install.family)||new Set(install.family.map(f=>f.path)).size!==install.family.length||install.family.some(f=>!family.includes(f.path)))fail('unit_restore_binding');
    // Every present raw family member was copied before any working file moves.
    // Renamed originals remain as a second retained witness of partial delivery.
    for(const file of install.family)if(fileDigest(join(originals,file.path))!==file.sha256)fail('unit_restore_artifact_changed');
    for(const path of family){
      const source=join(directory,path),old=join(displaced,path),expected=install.family.find(f=>f.path===path);
      if(existsSync(old)){
        if(!expected||fileDigest(old)!==expected.sha256)fail('unit_restore_artifact_changed');
        if(existsSync(source)&&(path!=='unit.sqlite'||fileDigest(source)!==capture.snapshot))fail('unit_restore_artifact_changed');
      }else if(expected){
        if(!existsSync(source)||fileDigest(source)!==expected.sha256)fail('unit_restore_artifact_changed');
        renameSync(source,old);syncDirectory(directory);syncDirectory(displaced);
      }else if(existsSync(source)&&(path!=='unit.sqlite'||fileDigest(source)!==capture.snapshot))fail('unit_restore_artifact_changed');
    }
    options.at?.('family-preserved');
    const database=join(directory,'unit.sqlite');
    if(!existsSync(database)){
      if(fileDigest(working)!==capture.snapshot)fail('unit_restore_artifact_changed');
      renameSync(working,database);syncDirectory(destination);syncDirectory(directory);
    }
    if(fileDigest(database)!==capture.snapshot||family.slice(1).some(path=>existsSync(join(directory,path))))fail('unit_restore_artifact_changed');
    current(directory,capture);options.at?.('files-installed');
    const receipt=completeUnitHostRestore(directory,capture.unit,commitment);options.at?.('released');
    return {state:'active' as const,commitment,receipt};
  }finally{release();}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const [command,directory,path,...extra]=process.argv.slice(2);if(!directory||!path||extra.length||!['prepare','restore'].includes(command))fail('unit_restore_usage');
    privateFile(path);if(lstatSync(path).size>64*1024)fail('unit_restore_inputs');const input=JSON.parse(readFileSync(path,'utf8'));
    console.log(JSON.stringify(command==='prepare'?prepareUnitRestore(directory,input):restoreUnit(directory,input)));
  }catch(error){console.error(JSON.stringify({error:(error as {code?:string}).code??'unit_restore_failed',completion:'inspect-retained-state'}));process.exitCode=1;}
}
