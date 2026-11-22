/** Private local-instance packaging. No Engine opening, provider or worker launch. */
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {closeSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {archivedRecords,authorizeRestoredInstance,backupInstance,restoreInstance,validatedInstanceBackup} from './backup.ts';
import {databasePath,validateLocalManifest} from './local-admin.ts';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {digest,fail,MemoirError,schemaVersion} from './store.ts';
import {resolveJson} from './content.ts';
import {validateMemoirAuthority} from './delegated-config.ts';
import {parsePrivateConfiguration} from './private-configuration.ts';

const required=['admin.json','connection.json'] as const;
const optional=['initialization.json','processing-owner.json','authority.json'] as const;
const allowed=['database.json',...required,...optional];
type LocalFiles=Map<string,Buffer>;
interface Bundle {
  format:'memoir-local-backup-1';boundary:'private-entire-local-instance';state:'complete';
  created:string;databaseChecksum:string;files:Record<string,string>;
}
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:any,names:string[])=>object(v)&&Object.keys(v).sort().join()===names.sort().join();
function json(bytes:Buffer){try{return JSON.parse(bytes.toString('utf8'));}catch{fail('local_backup_json');}}
function bytes(path:string){privateFile(path);return readFileSync(path);}
function localFiles(directory:string){
  const result:LocalFiles=new Map();
  for(const name of required)result.set(name,bytes(join(directory,name)));
  for(const name of optional){
    try{lstatSync(join(directory,name));}
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
    result.set(name,bytes(join(directory,name)));
  }
  return result;
}
function sameFiles(a:LocalFiles,b:LocalFiles){return a.size===b.size&&[...a].every(([name,value])=>b.get(name)?.equals(value));}
function writeBytes(path:string,value:Buffer|string){
  const fd=openSync(path,'wx',0o600);
  try{writeFileSync(fd,value);fsyncSync(fd);}finally{closeSync(fd);}
}
function writeJSON(path:string,value:unknown){writeBytes(path,JSON.stringify(value,null,2)+'\n');}
function syncDirectory(directory:string){const fd=openSync(directory,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function freshDirectory(path:string){const directory=checkedPath(path,true);mkdirSync(directory,{mode:0o700});return directory;}
interface StoredRecord {kind:string;memoir:string;data:any}
type Lookup=(id:string)=>StoredRecord|undefined;
function metadata(files:LocalFiles,lookup:Lookup){
  const m=validateLocalManifest(json(files.get('admin.json')!)),c=json(files.get('connection.json')!);
  // Instances initialized before writing guidance (#790) have no writing key.
  const names=['format','state','database','connection','memoir','manager','guidance','index','account','teaching','created','timezone'];
  if(m.selection!==undefined)names.push('selection');if(m.writing!==undefined)names.push('writing');if(m.authority!==undefined)names.push('authority');
  if(!keys(m,names))fail('invalid_private_manifest');
  const authority=files.get('authority.json');
  if((m.authority==='authority.json')!==!!authority)fail('local_backup_authority');
  if(authority)validateMemoirAuthority(parsePrivateConfiguration(authority.toString('utf8')),m.memoir);
  if(m.selection===null){
    if(authority||!keys(c,['database','credential'])||c.database!=='instance.sqlite'||c.credential!==null)fail('local_backup_connection');
    const system=lookup('system');if(system?.kind!=='memoir'||typeof system.data.fingerprint!=='string')fail('instance_manifest_mismatch');
    return {memoir:null,index:null,account:null,installedTeaching:system.data.fingerprint as string};
  }
  if(!object(c)||!keys(c,c.testMode===undefined?['database','credential']:['database','credential','testMode'])||
    c.database!=='instance.sqlite'||typeof c.credential!=='string'||!c.credential||c.credential.length>1000||
    (c.testMode!==undefined&&typeof c.testMode!=='boolean'))fail('local_backup_connection');
  const get=(id:string,kind:string)=>{const r=lookup(id);if(!r||r.kind!==kind||!object(r.data))fail('instance_manifest_mismatch');return r;};
  const memoir=get(m.memoir,'memoir'),account=get(m.account,'account'),credential=get(digest(c.credential),'credential');
  const index=get(m.index,'page'),manager=get(m.manager,'memoir'),guidance=get(m.guidance,'memoir');
  const writing=m.writing===undefined?undefined:get(m.writing,'memoir');
  const budget=get(`budget:${m.memoir}`,'budget'),system=get('system','memoir');
  if(memoir.memoir!==m.memoir||memoir.data.kind!=='ordinary'||memoir.data.index!==m.index||
    memoir.data.manager!==m.manager||memoir.data.guidance!==m.guidance||account.memoir!==m.memoir||
    credential.memoir!==m.memoir||credential.data.account!==m.account||index.memoir!==m.memoir||
    manager.data.kind!=='manager'||manager.data.budget!==m.memoir||guidance.data.kind!=='guidance'||guidance.data.budget!==m.memoir||
    (writing&&(memoir.data.writing!==m.writing||writing.data.kind!=='writing'||writing.data.budget!==m.memoir))||
    budget.memoir!==m.memoir||typeof system.data.fingerprint!=='string')fail('instance_manifest_mismatch');
  // admin.teaching is immutable founding provenance, including after teaching updates.
  return {memoir:m.memoir,index:m.index,account:m.account,installedTeaching:system.data.fingerprint as string};
}
function archiveMetadata(files:LocalFiles,packet:ReturnType<typeof validatedInstanceBackup>){
  return metadata(files,archivedRecords(packet));
}
function databaseMetadata(directory:string,files:LocalFiles){
  const database=databasePath(directory),db=new DatabaseSync(database,{readOnly:true});
  try{
    db.exec('BEGIN');
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('admin_schema');
    const get=db.prepare('SELECT kind,memoir,data,refs FROM records WHERE id=?');
    const result=metadata(files,id=>{const r=get.get(id);return r?{kind:String(r.kind),memoir:String(r.memoir),data:resolveJson(db,r)}:undefined;});
    db.exec('COMMIT');return result;
  }finally{db.close();}
}
function summary(directory:string,bundle:Bundle,checksum:string,packet:ReturnType<typeof validatedInstanceBackup>,info:ReturnType<typeof metadata>){
  return {directory,format:bundle.format,boundary:bundle.boundary,state:bundle.state,created:bundle.created,
    bundleChecksum:checksum,databaseChecksum:bundle.databaseChecksum,validation:'container',...info,
    counts:Object.fromEntries(Object.entries(packet.archive.tables).map(([name,rows])=>[name,rows.length])),
    ownershipRetained:Object.hasOwn(bundle.files,'processing-owner.json'),signingAuthorityRetained:Object.hasOwn(bundle.files,'authority.json'),
    includes:['complete database including private memory, credentials, messages, history and retained work','ordinary local account token and initialization manifest','initialization and local processing ownership evidence when present','the imported authority.json only when declared by admin.json'],
    excludes:['provider credentials and login state','runtime and processing configuration, checkout, dependencies and outside files','running processes and unrecorded effects']};
}
function readBundle(path:string){
  const checked=checkedPath(path);
  if(lstatSync(checked).isFile())fail('local_backup_directory_required','Database-only archives lack local connection credentials. See docs/backup.md.');
  const directory=privateDirectory(checked),packet=json(bytes(join(directory,'bundle.json'))),b=packet?.bundle as Bundle;
  if(!keys(packet,['checksum','bundle'])||!keys(b,['format','boundary','state','created','databaseChecksum','files'])||
    b.format!=='memoir-local-backup-1'||b.boundary!=='private-entire-local-instance'||b.state!=='complete'||
    typeof b.created!=='string'||!Number.isFinite(Date.parse(b.created))||!object(b.files)||
    typeof b.databaseChecksum!=='string'||!/^[a-f0-9]{64}$/.test(b.databaseChecksum))fail('local_backup_format');
  if(packet.checksum!==digest(JSON.stringify(b)))fail('local_backup_checksum');
  const names=Object.keys(b.files);
  if(!['database.json',...required].every(name=>names.includes(name))||names.some(name=>!allowed.includes(name))||
    names.some(name=>typeof b.files[name]!=='string'||!/^[a-f0-9]{64}$/.test(b.files[name]))||
    readdirSync(directory).sort().join()!==[...names,'bundle.json'].sort().join())fail('local_backup_files');
  const files:LocalFiles=new Map();
  for(const name of names){const value=bytes(join(directory,name));if(hash(value)!==b.files[name])fail('local_backup_file_checksum');files.set(name,value);}
  const archive=validatedInstanceBackup(join(directory,'database.json'));
  if(archive.checksum!==b.databaseChecksum)fail('local_backup_database_checksum');
  const info=archiveMetadata(files,archive);
  return {directory,bundle:b,checksum:packet.checksum as string,files,archive,info};
}
/** One explicit snapshot/full scan, with stable private metadata bound to it. */
export function exportLocalBackup(path:string,destination:string){
  const source=privateDirectory(path),database=databasePath(source),files=localFiles(source);
  const oldMask=process.umask(0o077);
  try{
    // Validate local configuration before reserving any output; archive matching below
    // still uses the captured database, not this preliminary live-state check.
    databaseMetadata(source,files);
    const directory=freshDirectory(destination);
    const databaseFile=join(directory,'database.json');backupInstance(database,databaseFile);
    const packet=validatedInstanceBackup(databaseFile),info=archiveMetadata(files,packet);
    for(const [name,value] of files)writeBytes(join(directory,name),value);
    if(!sameFiles(files,localFiles(source)))fail('local_backup_source_changed');
    const fileHashes=Object.fromEntries([['database.json',hash(bytes(databaseFile))],...[...files].map(([name,value])=>[name,hash(value)])]);
    const bundle:Bundle={format:'memoir-local-backup-1',boundary:'private-entire-local-instance',state:'complete',
      created:packet.archive.created,databaseChecksum:packet.checksum,files:fileHashes};
    const checksum=digest(JSON.stringify(bundle));writeJSON(join(directory,'bundle.json'),{checksum,bundle});syncDirectory(directory);
    return summary(directory,bundle,checksum,packet,info);
  }finally{process.umask(oldMask);}
}
export function inspectLocalBackup(path:string){const b=readBundle(path);return summary(b.directory,b.bundle,b.checksum,b.archive,b.info);}
/** Retain every partial file on failure; admin.json is written only at completion. */
export function restoreLocalBackup(path:string,destination:string){
  const b=readBundle(path),directory=freshDirectory(destination),oldMask=process.umask(0o077);
  try{
    writeJSON(join(directory,'restoration.json'),{format:'memoir-local-restoration-1',bundleChecksum:b.checksum,databaseChecksum:b.bundle.databaseChecksum,created:new Date().toISOString()});
    const result=restoreInstance(join(b.directory,'database.json'),join(directory,'instance.sqlite'));
    if(result.checksum!==b.bundle.databaseChecksum)fail('local_backup_source_changed');
    databaseMetadata(directory,b.files);
    // Recheck the batch after the database helper rereads it, before completing
    // the local layout. A concurrent batch change leaves a held partial target.
    const current=readBundle(path);if(current.checksum!==b.checksum)fail('local_backup_source_changed');
    for(const [name,value] of b.files)if(name!=='database.json'&&name!=='admin.json')writeBytes(join(directory,name),value);
    writeBytes(join(directory,'admin.json'),b.files.get('admin.json')!);syncDirectory(directory);
    return {...summary(directory,b.bundle,b.checksum,b.archive,b.info),state:'held_for_host_review',validation:'restored-database',
      database:join(directory,'instance.sqlite'),connection:join(directory,'connection.json'),workersStarted:false};
  }finally{process.umask(oldMask);}
}
/** Local operator attestations; never a safety verdict or distributed fence. */
export function activateLocalBackup(path:string,checksum:string,confirmation:{sourceStopped:boolean;recoveryReviewed:boolean}){
  if(confirmation.sourceStopped!==true||confirmation.recoveryReviewed!==true)fail('restore_confirmation');
  const directory=privateDirectory(path),files=localFiles(directory),oldMask=process.umask(0o077);
  try{
    databaseMetadata(directory,files);
    return {...authorizeRestoredInstance(databasePath(directory),checksum,confirmation),directory,connection:join(directory,'connection.json')};
  }finally{process.umask(oldMask);}
}
const usage='node src/local-backup.ts export PRIVATE_DIR NEW_BUNDLE_DIR | inspect BUNDLE_DIR | restore BUNDLE_DIR NEW_PRIVATE_DIR | activate PRIVATE_DIR DATABASE_CHECKSUM --source-stopped --recovery-reviewed';
export function localBackup(args:string[]){
  const [action,first,second,...flags]=args;
  if(action==='export'&&first&&second&&!flags.length)return exportLocalBackup(first,second);
  if(action==='inspect'&&first&&!second)return inspectLocalBackup(first);
  if(action==='restore'&&first&&second&&!flags.length)return restoreLocalBackup(first,second);
  if(action==='activate'&&first&&second&&flags.length===2&&flags.includes('--source-stopped')&&flags.includes('--recovery-reviewed'))return activateLocalBackup(first,second,{sourceStopped:true,recoveryReviewed:true});
  fail('local_backup_usage');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{console.log(JSON.stringify(localBackup(process.argv.slice(2)),null,2));}
  catch(error){
    const code=error instanceof MemoirError?error.code:(error as NodeJS.ErrnoException).code??'local_backup_failed';
    console.error(JSON.stringify({error:code,message:code==='local_backup_usage'?usage:code==='local_backup_directory_required'?
      'A complete local backup directory is required. Database-only archives lack local connection credentials; see docs/backup.md.':
      'Local backup operation did not complete. Preserve existing files and inspect before retrying with a new destination. No worker was started.'}));
    process.exitCode=1;
  }
}
