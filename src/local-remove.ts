/** Private, explicitly stopped-service memoir removal. Never a model tool. */
import {randomBytes,createHmac,createHash} from 'node:crypto';
import {existsSync,readFileSync,renameSync,unlinkSync,statSync,readdirSync,openSync,readSync,closeSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {databasePath,inspectLocalInstance} from './local-admin.ts';
import {privateDirectory,privateFile,writeNew,syncDirectory} from './private-files.ts';
import {ownLocalInstance,removeStaleOwner} from './local-ownership.ts';
import {Store,digest,fail,row,receiptCells,effectTombstoneId,MemoirError} from './store.ts';
import {assessMemoirRemoval,ownerCredential,removalUnit} from './memoir-removal.ts';
import {selectMemoirRemoval,removedEffect,type RemovalSelection} from './removal-selection.ts';
import {eraseUnreferencedContent,validateContent,encodeJson,refsCell} from './content.ts';
import {validateReviewSnapshots} from './review-snapshots.ts';
import {validateModelInputs} from './model-input.ts';
import {inventoryRemovalFiles,applyRemovalFiles,type RemovalFilesOptions,type FileAction} from './removal-files.ts';
import {parsePrivateConfiguration} from './private-configuration.ts';
import {fields} from './removal-shapes.ts';
import {removalMarker} from './removal-maintenance.ts';
import {parseLegacyRetirement,readLegacyRetirement} from './removal-legacy.ts';

const previewFile='memoir-removal-preview.json',format='memoir-removal-1';
function clearStoppedRemovalOwner(directory:string){
  const path=join(directory,'processing-owner.json');if(!existsSync(path))return;const owner=json(path);
  if(!fields(owner,['token','pid','host','operation','started'])||typeof owner.token!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner.token)||
    !Number.isSafeInteger(owner.pid)||owner.pid<=0||typeof owner.host!=='string'||!owner.host||typeof owner.started!=='string'||!Number.isFinite(Date.parse(owner.started)))fail('removal_owner_unknown');
  if(owner.operation==='recovery')removeStaleOwner(directory);
}
// Private source candidate: ordinary tools never register this operation.
export const removalEnabled=true;
/** One hash over every row, streamed: a real instance is gigabytes, more than
 * one JavaScript string can hold. Blobs are hashed as bytes behind their length. */
function state(db:DatabaseSync){
  const hash=createHash('sha256');
  for(const table of ['records','events','receipts','credits','history_order','content','content_pack','config']){
    hash.update(`table ${table}\n`);
    for(const row of db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).iterate()){
      for(const [column,value] of Object.entries(row)){
        if(value instanceof Uint8Array){hash.update(`${column} blob ${value.length}\n`);hash.update(value);}
        else hash.update(`${column} ${JSON.stringify(typeof value==='bigint'?String(value):value)}\n`);
      }
      hash.update('\n');
    }
  }
  return hash.digest('hex');
}
const routineBackup=/^\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite$/;
/** A raw routine backup's state, after checking it against its `.sha256`. The
 * copy is opened immutable: it is a closed file, and reading it must not leave
 * SQLite sidecars beside it in the rotated backups directory. */
function backupState(directory:string,name:string){
  const required=()=>fail('removal_backup_required','Name an uncompressed routine backup in the instance backups directory.');
  if(!routineBackup.test(name)||!existsSync(join(directory,'backups',name))||!existsSync(join(directory,'backups',name+'.sha256')))required();
  const file=join(privateDirectory(join(directory,'backups')),name);privateFile(file);privateFile(file+'.sha256');
  const hash=createHash('sha256'),buffer=Buffer.alloc(8<<20),fd=openSync(file,'r');
  try{for(let n;(n=readSync(fd,buffer,0,buffer.length,null))>0;)hash.update(buffer.subarray(0,n));}finally{closeSync(fd);}
  if(readFileSync(file+'.sha256','utf8').trim().split(/\s+/)[0]!==hash.digest('hex'))fail('removal_backup_checksum','The named backup does not match its checksum.');
  const url=pathToFileURL(file);url.searchParams.set('immutable','1');
  const db=new DatabaseSync(url,{readOnly:true});
  try{return state(db);}finally{db.close();}
}
/** Newest raw routine backup holding exactly `current`, or null. Advisory only:
 * confirmation checks the named backup itself, so an unreadable one is skipped. */
function matchingBackup(directory:string,current:string){
  const path=join(directory,'backups');
  try{
    for(const name of readdirSync(privateDirectory(path)).filter(n=>routineBackup.test(n)).sort().reverse()){
      try{if(backupState(directory,name)===current)return name;}catch{}
    }
  }catch{}
  return null;
}
const json=(path:string)=>{privateFile(path);return parsePrivateConfiguration(readFileSync(path,'utf8'));};
const replace=(path:string,value:unknown)=>{const temp=path+'.new';if(existsSync(temp))fail('removal_journal_temporary');writeNew(temp,value);renameSync(temp,path);syncDirectory(resolve(path,'..'));};
function ready(a:ReturnType<typeof assessMemoirRemoval>){
  if(a.observed.holds.length)fail('removal_held');
  if(Object.values(a.observed.work).some(Boolean))fail('removal_unfinished_work');
  if(a.observed.usableExternalContexts)fail('removal_usable_contexts');
  if(a.observed.incomingReferences.length)fail('removal_incoming_references');
}
const counts=(p:RemovalSelection)=>({records:p.records.length,events:p.events.length,receipts:p.receipts.length+p.receiptDeletes.length,credits:p.credits.length,history:p.history.length,retainedSnapshots:p.retainedSnapshots.length,retiredSurvivingContexts:p.retiredContexts.length});
interface Preview {format:typeof format;nonce:string;tokenHash:string;owner:string;credentialHash:string;unit:string[];nameHash:string;state:string;expires:number;options:RemovalFilesOptions;files:FileAction[];}
const confirmation=(p:Omit<Preview,'tokenHash'>|Preview,secret:string)=>{const {tokenHash,...body}=p as Preview;return createHmac('sha256',secret).update(JSON.stringify(body)).digest('base64url');};
function validatePreview(p:any):asserts p is Preview {
  if(!fields(p,['format','nonce','tokenHash','owner','credentialHash','unit','nameHash','state','expires','options','files'])||p.format!==format||!Number.isSafeInteger(p.expires)||p.expires<=0||
    !['nonce','tokenHash','credentialHash','nameHash','state'].every(k=>typeof p[k]==='string'&&/^[a-f0-9]{64}$/.test(p[k]))||typeof p.owner!=='string'||
    !Array.isArray(p.unit)||p.unit.length!==4||new Set(p.unit).size!==4||!p.unit.every((x:any)=>typeof x==='string'&&x&&x!=='system')||
    !fields(p.options,['processing','reading','authority'],['retireLegacy'])||!['processing','reading','authority'].every(k=>p.options[k]===null||typeof p.options[k]==='string')||
    !Array.isArray(p.files)||!p.files.every((a:any)=>fields(a,['path','before','after','kind'])&&typeof a.path==='string'&&a.path.startsWith('/')&&/^[a-f0-9]{64}$/.test(a.before)&&(a.after===null||/^[a-f0-9]{64}$/.test(a.after))&&['delete','manifest','connection','processing','reading','search','directory'].includes(a.kind)))fail('removal_confirmation');
  if(Object.hasOwn(p.options,'retireLegacy'))parseLegacyRetirement(p.options.retireLegacy);
}
function backupInventory(directory:string){
  const path=join(directory,'backups');let names:string[]=[];
  if(existsSync(path)){privateDirectory(path);names=readdirSync(path).filter(n=>/^\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite(\.zst)?$/.test(n)&&existsSync(join(path,n.replace(/\.zst$/,'')+'.sha256'))).sort();}
  return {location:path,completeCopiesObserved:names,retention:'not_verified',externalLocations:'unobserved',removed:false};
}
export function previewLocalRemoval(path:string,memoir:string,secret:string,options:RemovalFilesOptions={}){
  const directory=privateDirectory(path),database=databasePath(directory);
  if(Object.hasOwn(options,'retireLegacy'))options={...options,retireLegacy:parseLegacyRetirement(options.retireLegacy)};
  if(existsSync(join(directory,removalMarker)))fail('removal_maintenance');
  const installed=inspectLocalInstance(directory);if(!('teachingMatchesCheckout' in installed)||!installed.teachingMatchesCheckout)fail('system_version');
  const a=assessMemoirRemoval(database,memoir,secret);ready(a);
  const store=new Store(database,{readOnly:true});
  try{
    store.db.exec('BEGIN');const owner=ownerCredential(store,memoir,secret);if(removalUnit(store,memoir).home.data.name!==a.name)fail('removal_state_changed');const p=selectMemoirRemoval(store,a.unit),files=inventoryRemovalFiles(directory,store,a.unit,options),current=state(store.db);
    const expires=Date.now()+15*60_000;
    const body:Omit<Preview,'tokenHash'>={format,nonce:randomBytes(32).toString('hex'),owner:owner.id,credentialHash:digest(secret),unit:a.unit,nameHash:digest(a.name),state:current,expires,options,files};
    const token=confirmation(body,secret),preview:Preview={...body,tokenHash:digest(token)};validatePreview(preview);
    store.db.exec('COMMIT');
    const target=join(directory,previewFile);if(existsSync(target))replace(target,preview);else writeNew(target,preview);
    return {status:'preview',removalSupported:removalEnabled,memoir,name:a.name,unit:a.unit,token,expires:new Date(expires).toISOString(),counts:counts(p),files:files.map(f=>({path:f.path,action:f.kind})),
      export:{status:'not_verified',message:'No current transfer package was verified. Export and inspect before removal.'},
      backups:{...backupInventory(directory),matchingCurrentState:matchingBackup(directory,current)},
      warnings:['Removal is irreversible. Stop the reader, processor, scheduled writers and their launchers before confirmation.',
        'Confirmation requires --backup naming an uncompressed routine backup that holds exactly this state. With services stopped, take one (local-update.ts backup), preview again and hold that backup off the server before confirming.',
        'Affected surviving outside contexts must start fresh; unresolved unsent items prevent their retirement. Accounts and admitted effects remain.',
        'Known disposable search cache is reset without provider work. Subsequent authorized use may rebuild it.',
        'Every reader/processor configuration and external signing file must be explicitly supplied. This command cannot discover unmentioned copies.']};
  }finally{store.close();}
}
function erase(store:Store,p:RemovalSelection,receipt:string,unit:string[],planDigest:string,beforeContentErase?:()=>void){
  const db=store.db;db.exec('PRAGMA secure_delete=ON');
  // Native SQLite statements can dwarf their small JS wrappers. Reuse them
  // rather than leaving one compiled DELETE per erased row awaiting GC.
  const history=db.prepare('DELETE FROM history_order WHERE seq=?'),credits=db.prepare('DELETE FROM credits WHERE session=? AND page=?'),
    eventUpdate=db.prepare('UPDATE events SET data=?,refs=? WHERE seq=?'),events=db.prepare('DELETE FROM events WHERE seq=?'),
    receipts=db.prepare('DELETE FROM receipts WHERE actor=? AND key=?'),receiptUpdate=db.prepare('UPDATE receipts SET input=?,output=?,refs=? WHERE actor=? AND key=?'),
    config=db.prepare('DELETE FROM config WHERE key=?'),records=db.prepare('DELETE FROM records WHERE id=?');
  for(const seq of p.history)history.run(seq);
  for(const [session,page] of p.credits)credits.run(session,page);
  for(const r of p.eventUpdates){const encoded=encodeJson(db,r.data);eventUpdate.run(encoded.json,refsCell(encoded.refs),r.seq);}
  for(const seq of p.events)events.run(seq);
  for(const [actor,key] of p.receiptDeletes)receipts.run(actor,key);
  for(const r of p.receipts){
    if(JSON.stringify(r.input)===JSON.stringify(removedEffect)){
      // Keep only the hashed startup actor for honest post-restart status.
      // It conveys no access and contains neither aliases nor credentials.
      store.put(row('effect-tombstone',effectTombstoneId(r.actor,r.key),'system',{},r.actor.startsWith('startup:')?r.actor:'admin','','retired'));
      receipts.run(r.actor,r.key);
    }else receiptUpdate.run(...receiptCells(db,r.input,r.output),r.actor,r.key);
  }
  const removedRecords=new Set(p.records);
  for(const r of p.updates)if(!removedRecords.has(r.id))store.put(r);
  for(const key of p.config)config.run(key);
  for(const id of p.records)records.run(id);
  store.put(row('memoir-removal',receipt,'system',{unit,counts:counts(p),planDigest},'admin','','complete'));
  beforeContentErase?.();const erased=eraseUnreferencedContent(db);validateContent(db);validateReviewSnapshots(db);validateModelInputs(db);
  if(db.prepare('PRAGMA foreign_key_check').all().length)fail('removal_integrity');
  return erased;
}
export interface RemovalHooks {beforeContentErase?:()=>void;beforeFile?:(action:FileAction)=>void;beforeCheckpoint?:()=>void;}
export function confirmLocalRemoval(path:string,secret:string,token:string,name:string,backup:string,processesStopped:boolean,hooks:RemovalHooks={}){
  if(!removalEnabled)fail('removal_disabled','The removal implementation is awaiting independent review; erasure is disabled.');
  if(processesStopped!==true)fail('removal_processes_not_stopped');
  const directory=privateDirectory(path),database=databasePath(directory),markerPath=join(directory,removalMarker),prior=existsSync(markerPath);
  const preview:Preview=json(prior?markerPath:join(directory,previewFile));validatePreview(preview);
  if(preview.format!==format||preview.tokenHash!==digest(token)||preview.credentialHash!==digest(secret)||preview.nameHash!==digest(name)||confirmation(preview,secret)!==token)fail('removal_confirmation');
  if(!prior&&Date.now()>preview.expires)fail('removal_confirmation_expired');
  // Only an authenticated retained removal journal permits this existing
  // same-host, confirmed-dead cleanup. The reader still requires operator cessation.
  if(prior)clearStoppedRemovalOwner(directory);
  const release=ownLocalInstance(directory,'recovery');let store:Store|undefined,released=false;
  try{
    store=new Store(database);const receipt=`memoir-removal:${preview.tokenHash}`;
    const committed=store.get(receipt),planDigest=digest(JSON.stringify(preview));
    if(committed&&committed.data.planDigest!==planDigest)fail('removal_journal_changed');
    if(!committed){
      if(Date.now()>preview.expires)fail('removal_confirmation_expired');
      const assessment=assessMemoirRemoval(database,preview.unit[0],secret);ready(assessment);
      // Nothing is erased unless a checked backup holds exactly the previewed state;
      // the transaction below then checks the live database still matches it.
      if(backupState(directory,backup)!==preview.state)fail('removal_backup_stale','The named backup does not hold the previewed state. Take a new backup with services stopped, then preview again.');
      store.db.exec('PRAGMA secure_delete=ON');
      store.transaction(()=>{
        if(ownerCredential(store!,preview.unit[0],secret).id!==preview.owner||JSON.stringify(removalUnit(store!,preview.unit[0]).unit)!==JSON.stringify(preview.unit)||digest(removalUnit(store!,preview.unit[0]).home.data.name)!==preview.nameHash||state(store!.db)!==preview.state)fail('removal_state_changed');
        const files=inventoryRemovalFiles(directory,store!,preview.unit,preview.options);
        if(JSON.stringify(files)!==JSON.stringify(preview.files))fail('removal_state_changed');
        const p=selectMemoirRemoval(store!,preview.unit);
        if(!prior){writeNew(markerPath,preview);syncDirectory(directory);}
        erase(store!,p,receipt,preview.unit,planDigest,hooks.beforeContentErase);
      });
    }
    applyRemovalFiles(preview.files,preview.unit,hooks.beforeFile);
    hooks.beforeCheckpoint?.();
    const checkpoint=store.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()!;
    if(Number(checkpoint.busy)!==0||Number(checkpoint.log)!==0||Number(checkpoint.checkpointed)!==0)fail('removal_checkpoint_incomplete');
    store.close();store=undefined;
    if(existsSync(database+'-wal')&&statSync(database+'-wal').size!==0)fail('removal_checkpoint_incomplete');
    const status=inspectLocalInstance(directory);if(status.initialization!=='complete')fail('removal_administration_incomplete');
    // Release the process reservation while the restart guard still exists.
    // Every crash before the final unlink retains the authenticated resume plan.
    release();released=true;syncDirectory(directory);
    if(existsSync(join(directory,previewFile)))unlinkSync(join(directory,previewFile));unlinkSync(markerPath);syncDirectory(directory);
    return {status:'complete',unit:preview.unit,servicesStarted:false,externalCopiesRemoved:false};
  }finally{store?.close();if(!released)release();}
}
export function cancelLocalRemoval(path:string,secret:string,token:string,name:string){
  const directory=privateDirectory(path),marker=join(directory,removalMarker),previewPath=join(directory,previewFile),p:Preview=json(existsSync(marker)?marker:previewPath);validatePreview(p);
  if(p.tokenHash!==digest(token)||p.credentialHash!==digest(secret)||p.nameHash!==digest(name)||confirmation(p,secret)!==token)fail('removal_confirmation');
  if(existsSync(marker))clearStoppedRemovalOwner(directory);
  const release=ownLocalInstance(directory,'recovery'),store=new Store(databasePath(directory),{readOnly:true});
  try{if(store.get(`memoir-removal:${p.tokenHash}`))fail('removal_already_committed');ownerCredential(store,p.unit[0],secret);
    if(existsSync(marker))unlinkSync(marker);if(existsSync(previewPath))unlinkSync(previewPath);syncDirectory(directory);return {status:'cancelled_before_erasure'};
  }finally{store.close();release();}
}
const usage='node src/local-remove.ts preview INSTANCE MEMOIR --owner-file PRIVATE_SECRET (--processing PATH|--no-processing) (--reading PATH|--no-reading) (--authority PATH|--no-authority) [--retire-legacy-clients PRIVATE_DECLARATION]\nnode src/local-remove.ts confirm INSTANCE --owner-file PRIVATE_SECRET --token TOKEN --name EXACT_NAME --backup BACKUP_NAME --processes-stopped\nnode src/local-remove.ts cancel INSTANCE --owner-file PRIVATE_SECRET --token TOKEN --name EXACT_NAME';
export function localRemove(args:string[]){
  const [action,path,...tail]=args,flags=new Map<string,string>();let stopped=false;
  const memoir=action==='preview'?tail.shift():undefined;
  const none=new Set<string>();
  for(let i=0;i<tail.length;i++){if(['--no-processing','--no-reading','--no-authority'].includes(tail[i])){if(none.has(tail[i]))fail('usage');none.add(tail[i]);continue;}if(tail[i]==='--processes-stopped'){if(stopped)fail('usage');stopped=true;continue;}if(flags.has(tail[i])||!tail[i+1])fail('usage');flags.set(tail[i],tail[++i]);}
  if([...none].some(k=>flags.has(k.replace('--no-','--'))))fail('usage',usage);
  if(!path||!flags.has('--owner-file')||[...flags.keys()].some(k=>!['--owner-file','--processing','--reading','--authority','--token','--name','--backup','--retire-legacy-clients'].includes(k)))fail('usage',usage);
  const file=resolve(flags.get('--owner-file')!);privateFile(file);const secret=readFileSync(file,'utf8').trim();
  if(action==='preview'&&memoir&&!stopped&&!flags.has('--token')&&!flags.has('--name')&&!flags.has('--backup'))return previewLocalRemoval(path,memoir,secret,{processing:none.has('--no-processing')?null:flags.get('--processing'),reading:none.has('--no-reading')?null:flags.get('--reading'),authority:none.has('--no-authority')?null:flags.get('--authority'),...(flags.has('--retire-legacy-clients')?{retireLegacy:readLegacyRetirement(flags.get('--retire-legacy-clients')!,path)}:{})});
  if(action==='cancel'&&!none.size&&!stopped&&flags.has('--token')&&flags.has('--name')&&flags.size===3)return cancelLocalRemoval(path,secret,flags.get('--token')!,flags.get('--name')!);
  if(action==='confirm'&&!none.size&&flags.has('--token')&&flags.has('--name')&&flags.has('--backup')&&flags.size===4)return confirmLocalRemoval(path,secret,flags.get('--token')!,flags.get('--name')!,flags.get('--backup')!,stopped);
  fail('usage',usage);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{console.log(JSON.stringify(localRemove(process.argv.slice(2)),null,2));}catch(e){const code=e instanceof MemoirError?e.code:'removal_failed';console.error(JSON.stringify({error:code,message:code==='usage'?usage:'Removal did not complete. Preserve the instance and any maintenance marker; keep services stopped and inspect before retrying the exact confirmation.'}));process.exitCode=1;}}
