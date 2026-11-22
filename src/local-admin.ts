/** Private local administration. Never registered among ordinary or worker tools. */
import {parsePrivateConfiguration} from './private-configuration.ts';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {privateFile,privateDirectory} from './private-files.ts';
import {pathToFileURL} from 'node:url';
import {digest,fail,MemoirError,schemaVersion,Store} from './store.ts';
import {updatingNotice} from './development-pause.ts';
import {memoirAvailability} from './availability.ts';
import {loadSystem} from './system.ts';
import {USD_BASIS} from './dollar-accounting.ts';
import {processorLiveness} from './local-ownership.ts';
import {resolveJson} from './content.ts';
import {auxiliaryKinds} from './auxiliary-memories.ts';
import {createLocalUnit} from './unit-creation.ts';
import {changeUnitAccess,previewUnitAccess} from './unit-access.ts';
import {changeClientConfiguration,previewClientConfiguration} from './local-client-config.ts';
import {openOperatorUnit} from './unit-operator.ts';
import {inspectUnit} from './unit-inspection.ts';
import {deleteUnitIdentity} from './unit-deletion.ts';
import {bindUnitPlacementAuthority} from './unit-handover.ts';
import {setHostResource} from './host-state-file.ts';
import {unitLifecycleAdmin,unitLifecycleCommands,unitLifecycleUsage} from './unit-lifecycle-admin.ts';

const format='memoir-local-instance-1';
const files={database:'instance.sqlite',connection:'connection.json',manifest:'admin.json'};
interface Manifest {
  format:typeof format; state:'complete'; database:typeof files.database; connection:typeof files.connection;
  memoir:string; manager:string; guidance:string; index:string; account:string;
  teaching:string; created:string; timezone:string;
  /** Writing guidance (#790); absent from instances initialized before it. */
  writing?:string;
  /** Named private issuer artifact from per-memoir import, never an arbitrary path. */
  authority?:'authority.json'|null;
  /** Null leaves founding IDs as provenance without an operational default. */
  selection?:null;
}

function readJSON(path:string){
  privateFile(path);
  try{return parsePrivateConfiguration(readFileSync(path,'utf8'));}catch{fail('invalid_private_manifest');}
}
export function validateLocalManifest(m:any):Manifest{
  const allowed=['format','state','database','connection','memoir','manager','guidance','index','account','teaching','created','timezone','writing','authority','selection'];
  if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!allowed.includes(k)))fail('invalid_private_manifest');
  if((m?.selection!==undefined&&m.selection!==null)||m?.format!==format||m.state!=='complete'||m.database!==files.database||m.connection!==files.connection||
    !['memoir','manager','guidance','index','account','teaching','created','timezone'].every(k=>typeof m[k]==='string'&&m[k].length>0&&m[k].length<=200)||
    (m.authority!==undefined&&m.authority!==null&&m.authority!=='authority.json')||
    (m.writing!==undefined&&(typeof m.writing!=='string'||!m.writing||m.writing.length>200)))fail('invalid_private_manifest');
  return m;
}
function manifest(dir:string){return validateLocalManifest(readJSON(join(dir,files.manifest)));}
export function databasePath(dir:string){
  const path=join(dir,files.database);privateFile(path);
  for(const suffix of ['-wal','-shm','-journal']){
    try{privateFile(path+suffix);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  return path;
}
function smallText(value:unknown){return typeof value==='string'?value.slice(0,200):null;}

/** The records the manifest names, checked against it, on an open database. */
function manifestRecords(db:DatabaseSync,m:ReturnType<typeof manifest>){
  const record=(key:string,kind:string)=>db.prepare('SELECT memoir,state,data,refs FROM records WHERE id=? AND kind=?').get(key,kind);
  if(m.selection===null){
    const system=record('system','memoir');if(!system||m.authority)fail('instance_manifest_mismatch');
    return {info:{name:null},account:{name:null},balance:null,teaching:resolveJson(db,system).fingerprint};
  }
  const memoir=record(m.memoir,'memoir'),account=record(m.account,'account'),budget=record(`budget:${m.memoir}`,'budget'),system=record('system','memoir');
  if(!memoir||!account||account.memoir!==m.memoir||!budget||!system)fail('instance_manifest_mismatch');
  const info=resolveJson(db,memoir);
  if(info.kind!=='ordinary'||info.index!==m.index||info.manager!==m.manager||info.guidance!==m.guidance||
    (m.writing!==undefined&&info.writing!==m.writing))fail('instance_manifest_mismatch');
  return {info,account:resolveJson(db,account),balance:resolveJson(db,budget).balance,teaching:resolveJson(db,system).fingerprint};
}
/** Checks an instance's manifest against a database open elsewhere, such as
 * the converted copy before it replaces the instance's database. */
export function checkManifest(path:string,db:DatabaseSync){manifestRecords(db,manifest(privateDirectory(path)));}
/** Fixed indexed lookups, no Engine/Store construction or retained-history scan.
 * SQLite read-only WAL access may create/update coordination sidecars; never use
 * immutable mode, which would miss committed work in a live WAL. */
export function inspectLocalInstance(path:string){
  const directory=privateDirectory(path);
  try{lstatSync(join(directory,files.manifest));}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return {initialization:'incomplete',directory,help:'Preserve this incomplete local instance. Initialization or restoration cannot resume here; choose a new empty name.'};throw error;}
  const m=manifest(directory),database=databasePath(directory),db=new DatabaseSync(database,{readOnly:true});
  try{
    db.exec('BEGIN');
    const config=(key:string)=>db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;
    if(config('schema')!==schemaVersion)fail('admin_schema');
    const {info,account,balance,teaching}=manifestRecords(db,m);
    const result={initialization:'complete',directory,database,connection:join(directory,m.connection),
      selection:m.selection===null?null:m.memoir,memoir:m.memoir,name:smallText(info.name),index:m.index,manager:m.manager,guidance:m.guidance,
      account:m.account,accountName:smallText(account.name),balance,unit:'microdollars',
      restoreHeld:config('restore-hold')!==undefined,integrityHeld:config('integrity-halt')!==undefined,
      teachingMatchesCheckout:teaching===digest(JSON.stringify(loadSystem())),created:m.created,timezone:m.timezone};
    db.exec('COMMIT');return result;
  }finally{db.close();}
}

/** The instance's own health as the server administrator sees it: holds, the
 * development or update pause, unfinished work and the newest complete backup.
 * Read-only; service and release state belong to the host's service manager. */
export function localStatus(path:string){
  const status=inspectLocalInstance(path);
  if(status.initialization!=='complete'||!('database' in status))fail('initialization_incomplete');
  const store=new Store(status.database,{readOnly:true});
  try{
    const pause=memoirAvailability(store),
      unfinished=Number(store.db.prepare("SELECT count(*) n FROM records WHERE kind='task' AND state NOT IN ('finished','failed','stopped')").get()!.n);
    let backups:string[]=[];
    try{backups=readdirSync(join(status.directory,'backups')).filter(f=>/^\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite(\.zst)?$/.test(f)&&existsSync(join(status.directory,'backups',f.replace(/\.zst$/,'')+'.sha256'))).sort();}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    return {directory:status.directory,restoreHeld:status.restoreHeld,integrityHeld:status.integrityHeld,teachingMatchesCheckout:status.teachingMatchesCheckout,
      availability:pause,updating:updatingNotice(store)!==null,
      unfinishedTasks:unfinished,latestBackup:backups.at(-1)??null};
  }finally{store.close();}
}

/** Every ordinary memoir's activity as counts and dates, for the server
 * administrator. Same fixed read-only access as inspect; never page text,
 * record contents or credentials. Legacy balances are synthetic units, not dollars. */
export function listLocalMemoirs(path:string){
  const status=inspectLocalInstance(path);
  if(status.initialization!=='complete'||!('database' in status))fail('initialization_incomplete');
  const db=new DatabaseSync(status.database,{readOnly:true});
  try{
    db.exec('BEGIN');
    const count=(kind:string,memoir:string)=>Number(db.prepare("SELECT count(*) n FROM records WHERE kind=? AND memoir=? AND state='active'").get(kind,memoir)!.n);
    const events=(memoir:string,type:string)=>db.prepare('SELECT count(*) n,min(at) first,max(at) last FROM events WHERE memoir=? AND type=?').get(memoir,type)!;
    const memoirs=db.prepare("SELECT id,json_extract(data,'$.name') name FROM records WHERE kind='memoir' AND state='active' AND json_extract(data,'$.kind')='ordinary' ORDER BY rowid").all().map(m=>{
      const id=String(m.id),sessions=events(id,'session_started'),founded=events(id,'founded'),
        sends=db.prepare("SELECT count(*) n,max(json_extract(data,'$.sent')) last FROM records WHERE kind='batch' AND memoir=?").get(id)!,
        budget=db.prepare("SELECT data,refs FROM records WHERE id=? AND kind='budget'").get(`budget:${id}`),
        funds=budget?resolveJson(db,budget):undefined,
        last=[sessions.last,sends.last].filter(Boolean).sort().at(-1)??null;
      return {memoir:id,name:smallText(m.name),created:founded.first??null,accounts:count('account',id),pages:count('page',id),
        sessions:Number(sessions.n),sends:Number(sends.n),lastActivity:last,
        balance:funds?.balance??null,unit:funds?.accountingBasis===USD_BASIS?'microdollars':'legacy-configured-units'};
    });
    db.exec('COMMIT');
    return {directory:status.directory,memoirs};
  }finally{db.close();}
}

/** Processing load for the server administrator: the processor's slot
 * snapshot (`processing-load.json`, by memoir ID) with AI sessions started in
 * the last 24 hours. Counts and memoir names only. A memoir's auxiliary
 * memories count toward it. */
export function localLoad(path:string,now=new Date()){
  const status=inspectLocalInstance(path);
  if(status.initialization!=='complete'||!('database' in status))fail('initialization_incomplete');
  const liveness=processorLiveness(status.directory),processor=liveness.processor==='running'?'running':'stopped';
  let snapshot:any=null;
  try{privateFile(join(status.directory,'processing-load.json'));snapshot=JSON.parse(readFileSync(join(status.directory,'processing-load.json'),'utf8'));}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT'&&!(error instanceof SyntaxError)&&!(error instanceof MemoirError))throw error;}
  const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0?Number(v):null;
  if(!snapshot||typeof snapshot!=='object'||Number.isNaN(Date.parse(snapshot.at)))snapshot=null;
  const loadAt=snapshot?new Date(snapshot.at).toISOString():null;
  const stale=processor!=='running'||!loadAt||Date.parse(loadAt)<now.getTime()-120_000||
    !!liveness.processorStarted&&Date.parse(loadAt)<Date.parse(liveness.processorStarted);
  const db=new DatabaseSync(status.database,{readOnly:true});
  try{
    db.exec('BEGIN');
    const since=new Date(now.getTime()-86_400_000).toISOString(),sessions=new Map<string,number>();
    let total=0;
    for(const m of db.prepare("SELECT id,json_extract(data,'$.kind') kind,json_extract(data,'$.budget') budget FROM records WHERE kind='memoir' AND state='active'").all()){
      const n=Number(db.prepare("SELECT count(*) n FROM events WHERE memoir=? AND type='session_started' AND at>=?").get(m.id,since)!.n);
      total+=n;
      if(['ordinary',...auxiliaryKinds].includes(String(m.kind))&&typeof m.budget==='string')sessions.set(m.budget,(sessions.get(m.budget)??0)+n);
    }
    const live:Record<string,any>=snapshot?.byMemoir&&typeof snapshot.byMemoir==='object'?snapshot.byMemoir:{};
    const byMemoir=db.prepare("SELECT id,json_extract(data,'$.name') name FROM records WHERE kind='memoir' AND state='active' AND json_extract(data,'$.kind')='ordinary'").all().map(m=>{
      const id=String(m.id);
      return {memoir:smallText(m.name),inUse:count(live[id]?.inUse)??0,waiting:count(live[id]?.waiting)??0,sessions24h:sessions.get(id)??0};
    }).sort((a,b)=>b.inUse-a.inUse||b.sessions24h-a.sessions24h||String(a.memoir).localeCompare(String(b.memoir)));
    db.exec('COMMIT');
    return {at:now.toISOString(),processor,loadAt,stale,capacity:count(snapshot?.capacity),perMemoirLimit:count(snapshot?.perMemoirLimit),
      inUse:count(snapshot?.inUse),waiting:count(snapshot?.waiting),sessions24h:total,byMemoir};
  }finally{db.close();}
}

/** Funding is safe while a foreground processor owns the selected unit. The
 * existing effect receipt and transaction preserve concurrent work and retries. */
export function fundLocalUnit(path:string,amount:number,key:string){
  if(!Number.isSafeInteger(amount)||amount<0)fail('invalid_amount');
  if(!key?.trim()||key.length>200)fail('invalid_receipt_key');
  const inspected=openOperatorUnit(path,true);inspected.close();
  const engine=openOperatorUnit(path);
  try{
    const memoir=engine.store.unit!.memoir,basis=engine.store.get(`budget:${memoir}`)?.data.accountingBasis;
    return {memoir,...engine.fund(memoir,amount,`local-fund:${key}`),unit:basis===USD_BASIS?'microdollars':'legacy-configured-units',receipt:key};
  }finally{engine.close();}
}

const usage='Usage: node src/local-admin.ts unit-inspect PRIVATE_UNIT_DIR\n       node src/local-admin.ts unit-bind PRIVATE_UNIT_DIR PRIVATE_REQUEST\n       node src/local-admin.ts unit-delete PRIVATE_UNIT_DIR PRIVATE_REQUEST\n       node src/local-admin.ts unit-fund PRIVATE_UNIT_DIR AMOUNT_EXISTING_BUDGET_UNITS RECEIPT_KEY\n       node src/local-admin.ts host-resource PRIVATE_HOST_STATE.sqlite RESOURCE available|paused\n       node src/local-admin.ts unit-access PRIVATE_UNIT_DIR OPERATION_KEY PRIVATE_REQUEST [--dry-run]\n       node src/local-admin.ts unit-create PRIVATE_UNIT_DIR OPERATION_KEY PRIVATE_REQUEST\n       node src/local-admin.ts inspect PRIVATE_DIR\n       node src/local-admin.ts status PRIVATE_DIR\n       node src/local-admin.ts memoirs PRIVATE_DIR\n       node src/local-admin.ts load PRIVATE_DIR\n       node src/local-admin.ts client-config PRIVATE_CONFIG OPERATION_KEY PRIVATE_REQUEST [--dry-run]';
export function localAdmin(args:string[]){
  const [command,path,...rest]=args;
  if(!path)fail('usage',usage);
  if(command==='unit-inspect'&&rest.length===0)return inspectUnit(path);
  if(command==='unit-bind'&&rest.length===1){
    const request=readJSON(rest[0]);
    if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).sort().join()!=='generation,memoir,privateKey')fail('binding_inputs');
    return bindUnitPlacementAuthority(path,request);
  }
  if(command==='unit-delete'&&rest.length===1)return deleteUnitIdentity(path,readJSON(rest[0]));
  if(command==='unit-create'&&rest.length===2)return createLocalUnit(path,rest[0],readJSON(rest[1]));
  if(command==='unit-fund'&&rest.length===2&&/^\d+$/.test(rest[0]))return fundLocalUnit(path,Number(rest[0]),rest[1]);
  if(command==='host-resource'&&rest.length===2&&['available','paused'].includes(rest[1]))return setHostResource(path,rest[0],rest[1]==='available');
  if(command==='inspect'&&rest.length===0)return inspectLocalInstance(path);
  if(command==='status'&&rest.length===0)return localStatus(path);
  if(command==='memoirs'&&rest.length===0)return listLocalMemoirs(path);
  if(command==='load'&&rest.length===0)return localLoad(path);
  if(command==='unit-access'&&(rest.length===2||rest.length===3&&rest[2]==='--dry-run')){
    const request=readJSON(rest[1]);
    return rest[2]==='--dry-run'?previewUnitAccess(path,request):changeUnitAccess(path,rest[0],request);
  }
  if(command==='client-config'&&(rest.length===2||rest.length===3&&rest[2]==='--dry-run')){
    const request=readJSON(rest[1]),options={requestPath:rest[1]};return rest[2]==='--dry-run'?previewClientConfiguration(path,request,options):changeClientConfiguration(path,rest[0],request,options);
  }
  fail('usage',usage);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{const args=process.argv.slice(2);console.log(JSON.stringify(await (unitLifecycleCommands.includes(args[0])?unitLifecycleAdmin(args):localAdmin(args)),null,2));}
  catch(error){
    // Do not echo arbitrary JSON, filesystem errors, names or credential data.
    const code=error instanceof MemoirError?error.code:(error as NodeJS.ErrnoException).code??'admin_failed';
    console.error(JSON.stringify({error:code,message:code==='usage'?usage+'\n'+unitLifecycleUsage:unitLifecycleCommands.includes(process.argv[2])?'Lifecycle administration did not return a confirmed result; effects may already be committed. Preserve the exact request, selected unit, private artifacts and host or route evidence. Investigate, then retry the same inputs. Do not choose a new operation or directory.':process.argv[2]==='unit-bind'?'Placement binding did not return a confirmed result; its key may already be published. Preserve the exact unit directory, private request/key and host evidence. Investigate, then retry the same inputs. Do not choose a new key or directory.':process.argv[2]==='unit-delete'?'Logical deletion did not return a confirmed result; its terminal decision may already be committed. Preserve the exact unit directory, private request and host evidence. Investigate, then retry the same request. Do not choose a new operation or directory.':process.argv[2]==='unit-inspect'?'Native unit metadata could not be inspected. Preserve the selected unit and host evidence for private administrator investigation.':['unit-create','unit-access','client-config'].includes(process.argv[2])?'Administration did not finish. Preserve the private operation directory, inspect the reported failure, and retry the same key and arguments. Do not choose a new key to retry.':'Administration failed. Preserve the selected directory and private artifacts for investigation.'}));
    process.exitCode=1;
  }
}
