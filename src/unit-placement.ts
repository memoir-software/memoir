/** Content-free host placement authority. One small SQLite catalog atomically
 * records activation and the current head; unit content stays in its own DB.
 * Portable files never enroll themselves or reconstruct missing host authority. */
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {privateDirectory,privateFile,stateContainerDirectory,syncDirectory,writeNew} from './private-files.ts';
import {fail} from './store.ts';
import {validateUnit,type UnitDescriptor} from './unit-descriptor.ts';
import type {SignedUnitAddress} from './unit-lifecycle-contract.ts';
import {fileDigest} from './snapshot-files.ts';
import {inventoryRestoreFiles,checkRestoreFamily,restoreFamily} from './unit-restore-files.ts';
export interface HostPlacement {format:'memoir-host-placement-2';host:string;memoir:string;generation:number;directory:string;placement:string;}
export interface UnitHostHold {format:'memoir-host-hold-1';memoir:string;generation:number;kind:'fenced'|'restore'|'deleted';operation:string;}
export interface UnitHostDeletion {format:'memoir-host-deletion-1';placement:HostPlacement;operation:string;notice:unknown;}
interface Head {memoir:string;generation:number;placement:string;}
interface Activation {placement:HostPlacement;creation:string;receipt?:unknown;}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const fields=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
const memoirId=(s:unknown)=>typeof s==='string'&&/^m_[a-f0-9]{32}$/.test(s);
const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0;
const hex=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const operation=(s:unknown)=>typeof s==='string'&&s.length>0&&s.length<=256&&s.trim()===s;
const creating=new Map<string,HostPlacement>();
export function canonicalUnitDirectory(directory:string){const path=resolve(directory);if(existsSync(path)&&lstatSync(path).isSymbolicLink())fail('symlink_refused');return join(realpathSync(dirname(path)),basename(path));}
export function unitHostDirectory(directory:string){return join(dirname(canonicalUnitDirectory(directory)),'.memoir-placements');}
function json(path:string){privateFile(path);if(lstatSync(path).size>256*1024)fail('unit_host_invalid');return JSON.parse(readFileSync(path,'utf8'));}
function encoded(value:unknown){const s=JSON.stringify(value);if(Buffer.byteLength(s)>256*1024)fail('unit_host_invalid');return s;}
function placement(v:any):HostPlacement {if(!fields(v,['format','host','memoir','generation','directory','placement'])||v.format!=='memoir-host-placement-2'||
  !/^[a-f0-9]{32}$/.test(v.host)||!memoirId(v.memoir)||!positive(v.generation)||typeof v.directory!=='string'||resolve(v.directory)!==v.directory||!hex(v.placement))fail('unit_host_invalid');return v;}
function identity(u:Pick<UnitDescriptor,'memoir'|'generation'>){if(!memoirId(u.memoir)||!positive(u.generation))fail('unit_host_invalid');}
function ensureHost(directory:string){
  const host=unitHostDirectory(directory);stateContainerDirectory(dirname(canonicalUnitDirectory(directory)));
  if(!existsSync(host)){
    const temp=host+'.pending-'+randomUUID(),id=randomUUID().replaceAll('-','');mkdirSync(temp,{mode:0o700});
    writeFileSync(join(temp,'catalog.sqlite'),'',{mode:0o600,flag:'wx'});
    const db=new DatabaseSync(join(temp,'catalog.sqlite'));
    try{db.exec(`PRAGMA synchronous=FULL; CREATE TABLE anchor(id TEXT PRIMARY KEY); CREATE TABLE placements(memoir TEXT,generation INTEGER,value TEXT NOT NULL,PRIMARY KEY(memoir,generation));
      CREATE TABLE operations(memoir TEXT,generation INTEGER,kind TEXT,value TEXT NOT NULL,PRIMARY KEY(memoir,generation,kind));
      CREATE TABLE heads(memoir TEXT PRIMARY KEY,generation INTEGER NOT NULL,placement TEXT NOT NULL);`);db.prepare('INSERT INTO anchor VALUES(?)').run(id);}finally{db.close();}
    syncDirectory(temp);try{renameSync(temp,host);syncDirectory(dirname(host));}catch(error){if(!existsSync(host))throw error;}
  }
  // Existing authority is never initialized or repaired by enrollment.
  return host;
}
function catalog<T>(directory:string,write:boolean,fn:(db:DatabaseSync,id:string)=>T):T {
  const host=unitHostDirectory(directory);privateDirectory(host);privateFile(join(host,'catalog.sqlite'));
  const db=new DatabaseSync(join(host,'catalog.sqlite'),{readOnly:!write});
  try{db.exec('PRAGMA busy_timeout=5000');const anchors=db.prepare('SELECT id FROM anchor').all();
    if(anchors.length!==1||typeof anchors[0].id!=='string'||!(/^[a-f0-9]{32}$/.test(anchors[0].id)))fail('unit_host_invalid');const id=anchors[0].id;
    if(write)db.exec('PRAGMA synchronous=FULL');db.exec(write?'BEGIN IMMEDIATE':'BEGIN');const result=fn(db,id);db.exec('COMMIT');return result;
  }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();}
}
function getOperation(db:DatabaseSync,u:Pick<UnitDescriptor,'memoir'|'generation'>,kind:string){const row=db.prepare('SELECT value FROM operations WHERE memoir=? AND generation=? AND kind=?').get(u.memoir,u.generation,kind);return row?JSON.parse(String(row.value)):undefined;}
function identityDeleted(db:DatabaseSync,memoir:string){return !!db.prepare("SELECT 1 FROM operations WHERE memoir=? AND (kind='deleted' OR (kind='hold' AND json_extract(value,'$.kind')='deleted')) LIMIT 1").get(memoir);}
function putOperation(db:DatabaseSync,u:Pick<UnitDescriptor,'memoir'|'generation'>,kind:string,value:unknown){
  const prior=getOperation(db,u,kind);if(prior!==undefined){if(!same(prior,value))fail('operation_key_reused');return;}
  if(identityDeleted(db,u.memoir))fail('unit_deleted');
  db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(u.memoir,u.generation,kind,encoded(value));
}
function state(db:DatabaseSync,id:string,directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){
  identity(u);directory=canonicalUnitDirectory(directory);privateDirectory(directory);stateContainerDirectory(dirname(directory));
  const row=db.prepare('SELECT value FROM placements WHERE memoir=? AND generation=?').get(u.memoir,u.generation);if(!row)fail('unit_host_missing');
  const p=placement(JSON.parse(String(row.value))),binding=placement(json(join(directory,'host-placement.json')));
  if(p.host!==id||p.memoir!==u.memoir||p.generation!==u.generation||p.directory!==directory||!same(p,binding))fail('unit_host_mismatch');
  const head=db.prepare('SELECT memoir,generation,placement FROM heads WHERE memoir=?').get(u.memoir) as Head|undefined;
  if(head&&(!positive(head.generation)||!hex(head.placement)))fail('unit_host_invalid');
  const hold=getOperation(db,u,'hold') as UnitHostHold|undefined,prepared=getOperation(db,u,'prepared'),retired=getOperation(db,u,'retired');
  const capture=getOperation(db,u,'restore-capture'),restored=getOperation(db,u,'restore-completed');
  if(capture&&!restored&&!same(hold,capture.hold))fail('unit_host_invalid');
  if(restored&&(!capture||restored.commitment!==capture.commitment||!same(restored.hold,capture.hold)))fail('unit_host_invalid');
  // Missing authority is not the inverse of a hold. A retained relinquishment
  // proves this generation stopped serving; losing its required fence evidence
  // makes the catalog inconsistent, never active again.
  if(prepared!==undefined){
    const d=prepared?.signed?.document;
    if(!hold||hold.kind!=='fenced'||d?.memoir!==u.memoir||d?.predecessor?.generation!==u.generation||d?.operation!==hold.operation)fail('unit_host_invalid');
  }
  if(retired!==undefined&&(prepared===undefined||!hold))fail('unit_host_invalid');
  const deleted=deletionState(db,id,u);
  return {placement:p,head,activation:getOperation(db,u,'activated') as Activation|undefined,hold,retired,deleted};
}
export function unitHostCreationInProgress(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){const p=creating.get(canonicalUnitDirectory(directory));return p?.memoir===u.memoir&&p?.generation===u.generation;}
function activate(db:DatabaseSync,id:string,directory:string,u:UnitDescriptor,creation:string,receipt?:unknown){
  if(identityDeleted(db,u.memoir))fail('unit_deleted');
  const s=state(db,id,directory,u);if(s.deleted||s.hold||s.retired)fail('unit_fenced');const h=s.head;
  if(h){
    if(h.generation===u.generation&&!s.activation)fail('unit_host_invalid');
    if(h.generation>u.generation||h.generation===u.generation&&h.placement!==s.placement.placement)fail('unit_host_superseded');
    if(h.generation<u.generation&&!getOperation(db,{memoir:u.memoir,generation:h.generation},'hold'))fail('unit_host_predecessor_active');
  }
  // A completed receipt with a missing/replaced head is lost authority, never
  // permission to reconstruct it from a portable or historical receipt.
  if(s.activation&&(!h||h.generation!==u.generation||h.placement!==s.placement.placement))fail('unit_host_superseded');
  const value:Activation={placement:s.placement,creation,...(receipt===undefined?{}:{receipt})};putOperation(db,u,'activated',value);
  db.prepare('INSERT INTO heads VALUES(?,?,?) ON CONFLICT(memoir) DO UPDATE SET generation=excluded.generation,placement=excluded.placement').run(u.memoir,u.generation,s.placement.placement);
}
/** Establish the host anchor before publishing any private creation manifest.
 * Existing placements spend their destination, even after all unit files vanish. */
export function prepareUnitCreationHost(directory:string){
  directory=canonicalUnitDirectory(directory);if(existsSync(directory))fail('unit_creation_interrupted');
  ensureHost(directory);
  catalog(directory,false,db=>{if(db.prepare("SELECT 1 FROM placements WHERE json_extract(value,'$.directory')=? LIMIT 1").get(directory))fail('unit_creation_superseded');});
}
/** One content-free reservation binds the private manifest. The manifest is
 * published only after the host anchor exists, so retries never create a host. */
export function reserveUnitCreation(directory:string,u:UnitDescriptor,creation:string,manifest:string,fresh=false){
  directory=canonicalUnitDirectory(directory);validateUnit(u);
  if(u.generation!==1||!hex(creation)||!hex(manifest))fail('unit_creation_invalid');
  const p=catalog(directory,true,(db,id)=>{
    if(identityDeleted(db,u.memoir))fail('unit_deleted');
    const existing=db.prepare('SELECT value FROM placements WHERE memoir=? AND generation=1').get(u.memoir);
    const request={format:'memoir-unit-creation-1',creation,manifest};
    let p:HostPlacement;
    if(existing){
      p=placement(JSON.parse(String(existing.value)));
      if(p.host!==id||p.directory!==directory||!same(getOperation(db,u,'creation'),request))fail('operation_key_reused');
    }else{
      if(!fresh||existsSync(directory)||
        db.prepare("SELECT 1 FROM placements WHERE memoir=? OR json_extract(value,'$.directory')=? LIMIT 1").get(u.memoir,directory)||
        db.prepare('SELECT 1 FROM operations WHERE memoir=? LIMIT 1').get(u.memoir)||db.prepare('SELECT 1 FROM heads WHERE memoir=?').get(u.memoir))fail('unit_host_enrollment_refused');
      p={format:'memoir-host-placement-2',host:id,memoir:u.memoir,generation:1,directory,placement:createHash('sha256').update(JSON.stringify([id,u.memoir,1,directory])).digest('hex')};
      db.prepare('INSERT INTO placements VALUES(?,?,?)').run(u.memoir,1,encoded(p));putOperation(db,u,'creation',request);
    }
    if(!fresh){
      if(!same(json(join(directory,'host-placement.json')),p))fail('unit_host_mismatch');
    }else if(['creation-files','creation-commit','activated','hold','prepared','retired'].some(k=>getOperation(db,u,k)!==undefined))fail('unit_creation_superseded');
    return p;
  });
  return p;
}
/** A request can locate its spent placement without any surviving unit files. */
export function inspectUnitCreationDestination(directory:string){
  directory=canonicalUnitDirectory(directory);
  return catalog(directory,false,(db,id)=>{
    const rows=db.prepare("SELECT value FROM placements WHERE json_extract(value,'$.directory')=?").all(directory);
    if(rows.length>1)fail('unit_creation_superseded');if(!rows.length)return;
    const p=placement(JSON.parse(String(rows[0].value)));if(p.host!==id)fail('unit_host_mismatch');
    return {placement:p,creation:getOperation(db,p,'creation')};
  });
}
/** Only this exact unfinished reservation receives private initialization
 * admission. Callers hold cooperative installation ownership; no engine escapes
 * this callback until the ordinary catalog activation has committed. */
export function initializeUnitHostPlacement<T>(directory:string,u:UnitDescriptor,creation:string,initialize:()=>T):T {
  directory=canonicalUnitDirectory(directory);const s=inspectUnitHostReservation(directory,u);
  if(s.activation||s.head||s.hold||s.retired||s.deleted||readUnitHostOperation(directory,u,'creation')?.creation!==creation)fail('unit_creation_superseded');
  privateFile(join(directory,'creation'));privateFile(join(directory,'unit.sqlite'));
  if(readFileSync(join(directory,'creation'),'utf8')!==creation)fail('unit_host_mismatch');
  creating.set(directory,s.placement);
  try{return initialize();}finally{creating.delete(directory);}
}
/** Reserve full inputs and placement in one transaction, then deliver the
 * matching local binding. An interrupted first delivery may resume only while
 * this exact reservation has never installed or activated. */
export function reserveUnitHostPlacement(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,fresh:boolean,request:(p:HostPlacement)=>unknown){
  identity(u);directory=canonicalUnitDirectory(directory);if(existsSync(directory))privateDirectory(directory);if(u.generation<2)fail('unit_host_enrollment_refused');
  if(fresh)ensureHost(directory);
  const p=catalog(directory,true,(db,id)=>{
    if(identityDeleted(db,u.memoir))fail('unit_deleted');
    const row=db.prepare('SELECT value FROM placements WHERE memoir=? AND generation=?').get(u.memoir,u.generation);
    const p:HostPlacement=row?placement(JSON.parse(String(row.value))):{format:'memoir-host-placement-2',host:id,memoir:u.memoir,generation:u.generation,directory,
      placement:createHash('sha256').update(JSON.stringify([id,u.memoir,u.generation,directory])).digest('hex')};
    if(p.host!==id||p.directory!==directory)fail('unit_host_mismatch');
    if(!row&&!fresh)fail('unit_host_enrollment_refused');
    const binding=join(directory,'host-placement.json');
    if(existsSync(binding)){if(!same(json(binding),p))fail('unit_host_mismatch');}
    else if(row&&(getOperation(db,u,'activated')||getOperation(db,u,'installation')||getOperation(db,u,'incoming')||getOperation(db,u,'hold')||getOperation(db,u,'retired')))fail('unit_host_enrollment_refused');
    if(!row)db.prepare('INSERT INTO placements VALUES(?,?,?)').run(u.memoir,u.generation,encoded(p));
    putOperation(db,u,'reservation',request(p));return p;
  });
  if(!existsSync(directory)){mkdirSync(directory,{mode:0o700});syncDirectory(dirname(directory));}
  const binding=join(directory,'host-placement.json');if(!existsSync(binding)){writeNew(binding,p);syncDirectory(directory);}return p;
}
export function inspectUnitHostReservation(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){return catalog(directory,false,(db,id)=>state(db,id,directory,u));}
export function readUnitHostOperation(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,kind:string){return catalog(directory,false,(db,id)=>{state(db,id,directory,u);return getOperation(db,u,kind);});}
export function retainUnitHostOperation(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,kind:string,value:unknown){return catalog(directory,true,(db,id)=>{state(db,id,directory,u);putOperation(db,u,kind,value);return getOperation(db,u,kind);});}
/** The newest signed address of one placement. Sequence order is the only
 * replacement rule; an exact retry returns the retained statement unchanged. */
export function readUnitHostAddress(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){return readUnitHostOperation(directory,u,'address') as SignedUnitAddress|undefined;}
export function advanceUnitHostAddress<T extends {document:{sequence:number}}>(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,value:T):T {
  return catalog(directory,true,(db,id)=>{
    const s=state(db,id,directory,u);
    if(s.deleted||s.hold||s.retired||!s.head||s.head.generation!==u.generation||s.head.placement!==s.placement.placement)fail('unit_fenced');
    const prior=getOperation(db,u,'address') as T|undefined;
    if(prior&&prior.document.sequence===value.document.sequence){if(!same(prior.document,value.document))fail('operation_key_reused');return prior;}
    if(prior&&prior.document.sequence>value.document.sequence)fail('unit_address_order');
    db.prepare("INSERT INTO operations VALUES(?,?,'address',?) ON CONFLICT(memoir,generation,kind) DO UPDATE SET value=excluded.value").run(u.memoir,u.generation,encoded(value));
    return value;
  });
}
export function inspectUnitHostPlacement(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){
  const s=inspectUnitHostReservation(directory,u),p=s.placement,initial=same(creating.get(p.directory),p);directory=p.directory;privateFile(join(directory,'creation'));privateFile(join(directory,'unit.sqlite'));
  if(!initial){if(!s.activation||!same(placement(s.activation.placement),p)||!hex(s.activation.creation)||readFileSync(join(directory,'creation'),'utf8')!==s.activation.creation||lstatSync(join(directory,'unit.sqlite')).size===0)fail('unit_host_mismatch');
    const d=validateUnit(json(join(directory,'unit.json')));if(d.memoir!==p.memoir||d.generation!==p.generation)fail('unit_host_mismatch');}
  if(s.hold&&(!fields(s.hold,['format','memoir','generation','kind','operation'])||s.hold.format!=='memoir-host-hold-1'||s.hold.memoir!==p.memoir||s.hold.generation!==p.generation||!['fenced','restore','deleted'].includes(s.hold.kind)||!operation(s.hold.operation)))fail('unit_host_invalid');
  return {...s,initial};
}
export function requireUnitHostPlacement(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,fencedOperation?:string){
  try{const s=inspectUnitHostPlacement(directory,u),historical=fencedOperation!==undefined&&s.hold?.kind==='fenced'&&s.hold.operation===fencedOperation;
    if(s.deleted||s.retired&&!historical||s.hold&&!historical||!s.initial&&!historical&&(!s.head||s.head.generation!==u.generation||s.head.placement!==s.placement.placement))throw Error('held');return s;
  }catch{fail('unit_fenced','Host placement authority is held, missing or inconsistent. Preserve the unit and host evidence for administrator reconciliation.');}
}
/** A restoration hold restricts a committed placement independently of its
 * damaged contents. Retained host operations bind the complete descriptor;
 * this is neither new package admission nor permission to release the hold. */
function validateRestorePlacement(db:DatabaseSync,s:ReturnType<typeof state>){
  const p=s.placement,a=s.activation;
  if(!a||!same(placement(a.placement),p)||!hex(a.creation)||s.retired||s.deleted||
    !s.head||s.head.generation!==p.generation||s.head.placement!==p.placement)fail('unit_host_mismatch');
  const directory=p.directory,d=validateUnit(json(join(directory,'unit.json')));
  if(d.memoir!==p.memoir||d.generation!==p.generation)fail('unit_host_mismatch');
  privateFile(join(directory,'creation'));const creation=readFileSync(join(directory,'creation'),'utf8');
  if(creation!==a.creation)fail('unit_host_mismatch');
  const hash=(bytes:string)=>createHash('sha256').update(bytes).digest('hex');
  if(p.generation===1){
    const manifest=json(join(directory,'installation.json')),bound=getOperation(db,p,'creation'),committed=getOperation(db,p,'creation-commit');
    if(!fields(manifest,['format','request','unit','creation'])||manifest.format!=='memoir-unit-installation-1'||
      !same(manifest.unit,d)||manifest.creation!==creation||hash(JSON.stringify(manifest.request))!==creation||
      !same(bound,{format:'memoir-unit-creation-1',creation,manifest:hash(JSON.stringify(manifest,null,2)+'\n')})||
      !hex(committed?.receipt)||!same(committed,{creation,receipt:committed.receipt})||
      !same(a.receipt,{format:'memoir-unit-installation-1',commit:committed.receipt}))fail('unit_host_mismatch');
  }else{
    const install=getOperation(db,p,'installation'),incoming=getOperation(db,p,'incoming'),document=incoming?.document;
    if(!install||!document||document.format!=='memoir-handover-1'||document.memoir!==p.memoir||
      document.successor?.generation!==p.generation||document.successor?.placement!==p.placement||
      !same(install.unit,d)||!same({...document.unit,generation:p.generation,lifecycle:'active'},d)||
      !same(install.signed,incoming)||!same(install.receipt,a.receipt)||
      !same(install.receipt?.document,{format:'memoir-handover-activation-1',memoir:p.memoir,operation:document.operation,
        generation:p.generation,placement:p.placement,handover:hash(JSON.stringify(document)),commitment:document.commitment})||
      !Array.isArray(install.files))fail('unit_host_mismatch');
    for(const [path,bytes] of [['unit.json',JSON.stringify(d,null,2)+'\n'],['creation',creation]]){
      const files=install.files.filter((f:any)=>f?.path===path);
      if(files.length!==1||files[0].sha256!==hash(bytes))fail('unit_host_mismatch');
    }
  }
}
export function holdUnitHostPlacement(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,kind:'fenced'|'restore',key:string){
  if(!operation(key))fail('unit_fence_inputs');if(kind!=='restore')inspectUnitHostPlacement(directory,u);
  return catalog(directory,true,(db,id)=>{const s=state(db,id,directory,u),hold:UnitHostHold={format:'memoir-host-hold-1',memoir:u.memoir,generation:u.generation,kind,operation:key};
    if(getOperation(db,u,'restore-completed')?.hold?.operation===key)fail('operation_key_reused');
    if(kind==='restore')validateRestorePlacement(db,s);
    if(s.hold&&!same(s.hold,hold))fail('unit_already_fenced');if(!s.hold&&(!s.head||s.head.generation!==u.generation||s.head.placement!==s.placement.placement))fail('unit_host_superseded');putOperation(db,u,'hold',hold);return hold;});
}
/** Restore release has no override mode. The exact post-hold capture and its
 * working-file installation must remain bound to this independently surviving
 * current placement. Retain the released hold with the completion in one commit. */
export function completeUnitHostRestore(directory:string,u:UnitDescriptor,commitment:string){
  return catalog(directory,true,(db,id)=>{
    const s=state(db,id,directory,u),capture=getOperation(db,u,'restore-capture'),install=getOperation(db,u,'restore-installation');
    if(!capture||capture.commitment!==commitment||!install||install.commitment!==commitment)fail('unit_restore_binding');
    const completed=getOperation(db,u,'restore-completed');if(completed)return completed;
    validateRestorePlacement(db,s);
    if(!same(s.hold,capture.hold)||s.hold?.kind!=='restore'||!same(s.placement,capture.placement))fail('unit_restore_binding');
    checkRestoreFamily(directory,true);
    if(fileDigest(join(directory,'unit.sqlite'))!==capture.snapshot||restoreFamily.slice(1).some(path=>lstatSync(join(directory,path),{throwIfNoEntry:false}))||
      !same(inventoryRestoreFiles(directory),capture.artifacts))fail('unit_restore_artifact_changed');
    const value={format:'memoir-unit-restore-completed-1',commitment,hold:s.hold,placement:s.placement};
    putOperation(db,u,'restore-completed',value);
    db.prepare("DELETE FROM operations WHERE memoir=? AND generation=? AND kind='hold' AND value=?").run(u.memoir,u.generation,encoded(s.hold));
    return value;
  });
}
export function activateUnitHostPlacement(directory:string,u:UnitDescriptor,creation:string,receipt:unknown){return catalog(directory,true,(db,id)=>activate(db,id,directory,u,creation,receipt));}
export function unitHostDisposition(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){const s=inspectUnitHostReservation(directory,u);if(s.deleted)return 'deleted' as const;if(!s.head||s.head.generation!==u.generation||s.head.placement!==s.placement.placement)return 'superseded' as const;return s.hold||s.retired?'held' as const:'active' as const;}
export function routedUnitDirectory(root:string,memoir:string){if(!memoirId(memoir))fail('unavailable');
  try{return catalog(join(realpathSync(root),'.route'),false,(db,id)=>{const h=db.prepare('SELECT generation,placement FROM heads WHERE memoir=?').get(memoir);if(!h)fail('unavailable');const row=db.prepare('SELECT value FROM placements WHERE memoir=? AND generation=?').get(memoir,h.generation);if(!row)fail('unavailable');const p=placement(JSON.parse(String(row.value)));if(p.host!==id||p.placement!==h.placement||dirname(p.directory)!==realpathSync(root))fail('unavailable');return p.directory;});}catch{fail('unavailable');}}

/** Validate retained terminal authority without opening the removed unit. The
 * catalog, its anchor, exact placement/head and permanent hold are inseparable. */
function deletionState(db:DatabaseSync,id:string,u:Pick<UnitDescriptor,'memoir'|'generation'>):UnitHostDeletion|undefined {
  identity(u);const value=getOperation(db,u,'deleted');if(value===undefined){if(getOperation(db,u,'hold')?.kind==='deleted')fail('unit_host_invalid');return;}
  if(!fields(value,['format','placement','operation','notice'])||value.format!=='memoir-host-deletion-1'||!operation(value.operation))fail('unit_host_invalid');
  const p=placement(value.placement),row=db.prepare('SELECT value FROM placements WHERE memoir=? AND generation=?').get(u.memoir,u.generation);
  const head=db.prepare('SELECT generation,placement FROM heads WHERE memoir=?').get(u.memoir),hold=getOperation(db,u,'hold'),active=getOperation(db,u,'activated');
  const d=value.notice?.deletion?.document;
  if(!row||!same(JSON.parse(String(row.value)),p)||p.host!==id||p.memoir!==u.memoir||p.generation!==u.generation||
    !head||head.generation!==u.generation||head.placement!==p.placement||!active||!same(active.placement,p)||
    !same(hold,{format:'memoir-host-hold-1',memoir:u.memoir,generation:u.generation,kind:'deleted',operation:value.operation})||
    d?.memoir!==u.memoir||d?.operation!==value.operation||d?.predecessor?.generation!==u.generation||d?.predecessor?.placement!==p.placement||
    ['handover-request','prepared','retired'].some(kind=>getOperation(db,u,kind)!==undefined))fail('unit_host_invalid');
  return value;
}
/** Host-root lookup remains usable after all unit files and keys are removed. */
export function readUnitHostDeletion(root:string,u:Pick<UnitDescriptor,'memoir'|'generation'>){
  stateContainerDirectory(root);const directory=join(realpathSync(root),'.terminal');
  return catalog(directory,false,(db,id)=>{const value=deletionState(db,id,u);if(value&&dirname(value.placement.directory)!==realpathSync(root))fail('unit_host_mismatch');return value;});
}
/** The caller holds the stopped unit's write lock and signs only after validating
 * its settled records. One commit publishes the decision and fences all handles. */
export function deleteUnitHostPlacement(directory:string,u:Pick<UnitDescriptor,'memoir'|'generation'>,key:string,notice:unknown){
  if(!operation(key))fail('unit_fence_inputs');
  return catalog(directory,true,(db,id)=>{
    const s=state(db,id,directory,u);
    if(s.deleted){if(s.deleted.operation!==key||!same(s.deleted.notice,notice))fail('operation_key_reused');return s.deleted;}
    if(s.hold||s.retired||!s.activation||!same(s.activation.placement,s.placement)||!s.head||s.head.generation!==u.generation||s.head.placement!==s.placement.placement||
      ['handover-request','prepared'].some(kind=>getOperation(db,u,kind)!==undefined))fail('unit_fenced');
    const value:UnitHostDeletion={format:'memoir-host-deletion-1',placement:s.placement,operation:key,notice};
    putOperation(db,u,'hold',{format:'memoir-host-hold-1',memoir:u.memoir,generation:u.generation,kind:'deleted',operation:key});
    // This pair is the sole terminal publication path. General operation writes
    // already refuse the permanent hold inserted above.
    db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(u.memoir,u.generation,'deleted',encoded(value));return deletionState(db,id,u)!;
  });
}
