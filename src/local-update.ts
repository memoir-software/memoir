/** Private offline same-schema update, including bounded system-graph releases. */
import {backup as sqliteBackup,DatabaseSync} from 'node:sqlite';
import {closeSync,existsSync,createReadStream,createWriteStream,fsyncSync,mkdirSync,openSync,readdirSync,readFileSync,readSync,renameSync,rmSync,statSync,unlinkSync,writeFileSync,writeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {hostname} from 'node:os';
import {pipeline} from 'node:stream/promises';
import {constants as zlib,createZstdCompress,createZstdDecompress} from 'node:zlib';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Engine} from './engine/core.ts';
import {operationalHolds} from './operational-holds.ts';
import {checkManifest,databasePath,inspectLocalInstance} from './local-admin.ts';
import {ownLocalInstance,ownerMayRun,removeStaleOwner} from './local-ownership.ts';
import {loadSystem,systemCorpus} from './system.ts';
import {contentRevision,renderPage,type Page} from './pages.ts';
import {digest,fail,id,MemoirError,schemaVersion} from './store.ts';
import {release,version} from './release.ts';
import {DURABLE_FORMAT,reconcileDurableRunners} from './durable-runner.ts';
import {reportReference} from './report-names.ts';
import {encodeJson,refsCell,resolveJson} from './content.ts';
import {convertToContentStore,restoreVersion2} from './content-migration.ts';
import {packColdContent} from './content-packs.ts';
import {openUnitEngine} from './unit-engine.ts';
import {privateFile,privateDirectory} from './private-files.ts';

type Teaching=Parameters<Engine['installSystem']>[0];
type UpdateOptions={keep?:number;teaching?:Teaching;release?:string|null;version?:string|null};
/** A record or event's stored data and refs cells (content.ts). */
function cells(db:DatabaseSync,value:unknown):[string,string|null] {const {json,refs}=encodeJson(db,value);return [json,refsCell(refs)];}
const candidate=systemCorpus;

function instance(path:string){
  const directory=privateDirectory(path),status=inspectLocalInstance(directory);
  if(status.initialization!=='complete')fail('initialization_incomplete');
  // admin.json is immutable initialization provenance, not the current release.
  return {directory,database:databasePath(directory),manifest:digest(readFileSync(join(directory,'admin.json'),'utf8'))};
}
const terminal=(state:string)=>['finished','failed','stopped'].includes(state);
type SystemRow={id:string;state:string;data:any};
type RetirementReconciliation={page:string;snapshot:string};
/** Old releases could retire teaching by changing only its page state. Record
 * the state observed now, never an invented date or reason for the old event. */
function retirementReconciliations(db:DatabaseSync,installed:SystemRow[],nextIds:Set<string>){
  const reconciliations:RetirementReconciliation[]=[];
  const refuse=()=>fail('teaching_structure_change','Unrecognized retired system history (system_retirement_history). Preserve it for investigation.');
  for(const r of installed.filter(r=>r.state==='retired')){
    const history=db.prepare('SELECT h.memoir AS historyMemoir,h.reason AS historyReason,r.* FROM history_order h LEFT JOIN records r ON r.id=h.revision WHERE h.page=? ORDER BY h.seq').all(r.id);
    const latest=history.at(-1),value=latest&&resolveJson(db,latest);
    // Already recorded retirements and normal revival keep their existing path.
    if(value?.retired===true)continue;
    const p=r.data as Page;
    const current=db.prepare('SELECT actor,parent FROM records WHERE id=?').get(r.id)!;
    if(nextIds.has(r.id)||current.actor!==''||current.parent!==''||p.id!==r.id||p.memoir!=='system'||p.id!==`sys_${p.name}`||
      !latest||JSON.stringify(value.page)!==JSON.stringify(p)||contentRevision(p)!==p.revision)refuse();
    if(Number(db.prepare("SELECT count(*) AS n FROM records WHERE kind='revision' AND parent=?").get(r.id)!.n)!==history.length)refuse();
    for(const h of history){
      const v=resolveJson(db,h),page=v.page as Page;
      if(h.kind!=='revision'||h.memoir!=='system'||h.historyMemoir!=='system'||h.actor!==''||h.parent!==r.id||h.state!=='active'||
        v.retired!==undefined||h.historyReason!==v.reason||page?.id!==r.id||page.memoir!=='system'||page.name!==p.name||
        contentRevision(page)!==page.revision)refuse();
    }
    if(typeof value.reason!=='string'||!/^system-update:update_[a-f0-9]+$/.test(value.reason))refuse();
    const retirements=db.prepare("SELECT * FROM records WHERE id=? OR (kind='retirement' AND parent=?)").all(`retirement:${r.id}`,r.id);
    if(retirements.length)refuse();
    reconciliations.push({page:r.id,snapshot:String(latest!.id)});
  }
  return reconciliations;
}
function reconcileRetirements(db:DatabaseSync,plans:RetirementReconciliation[],at:string,update:string){
  for(const plan of plans){
    const page=resolveJson(db,db.prepare('SELECT data,refs FROM records WHERE id=?').get(plan.page)!);
    const reason=`system-retirement-reconciliation:${update}`;
    const reconciliation={kind:'observed-retired-system-state',observedAt:at,update,previousRevision:plan.snapshot,
      retirementRecord:null,originalRetirementTime:null,originalRetirementReason:null};
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(`retirement:${plan.page}`,'retirement','system','admin',plan.page,'active',
      ...cells(db,{snapshot:plan.snapshot,publication:update,at,reconciliation}));
    const revision=id('rev');
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(revision,'revision','system','',plan.page,'active',...cells(db,{page,reason,retired:true,reconciliation}));
    db.prepare('INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)').run(revision,'system',plan.page,reason);
  }
}
/** A validated release may replace system-only prerequisite/navigation edges.
 * Stable identities and the explicit index survive. Historical revisions are
 * never rewritten, and ordinary pages/drafts cannot acquire dangling routes. */
function teachingPlan(db:DatabaseSync,installed:SystemRow[],system:SystemRow,next:ReturnType<typeof candidate>){
  const blockers:string[]=[];
  const active=installed.filter(r=>r.state==='active');
  const nextIds=new Set(next.pages.map(p=>p.id));
  const reconciliations=retirementReconciliations(db,installed,nextIds);
  if(system.data.index!==next.system.index||system.data.name!==next.system.name||
    installed.some(r=>!['active','retired'].includes(r.state)))blockers.push('system_structure');
  // Check even pages being retired: an unrecorded prior edit must never be
  // hidden by a new release, and the current revision must exist in history.
  for(const r of active){
    const p=r.data as Page;
    if(p.id!==r.id||p.memoir!=='system'||p.id!==`sys_${p.name}`)blockers.push('system_structure');
    const recorded=db.prepare("SELECT r.data,r.refs FROM history_order h JOIN records r ON r.id=h.revision WHERE h.memoir='system' AND h.page=? ORDER BY h.seq DESC LIMIT 1").get(r.id);
    const snapshot=recorded?resolveJson(db,recorded).page as Page:undefined;
    if(contentRevision(p)!==p.revision||!snapshot||snapshot.revision!==p.revision||contentRevision(snapshot)!==p.revision)blockers.push('system_revision');
  }
  const retiring=new Set(active.filter(r=>!nextIds.has(r.id)).map(r=>r.id));
  if(retiring.size){
    // Historical references remain readable history. Current pages and held
    // drafts are commitments outside this transformation's system-only scope.
    for(const row of db.prepare("SELECT kind,data,refs FROM records WHERE memoir<>'system' AND state='active' AND kind IN ('page','draft')").all()){
      const p=resolveJson(db,row) as Page;
      if([p.parent,...p.requires,...p.links.map(l=>l.target)].some(target=>target&&retiring.has(target)))blockers.push('system_referenced');
    }
    // Resumable work must keep its actual role entry and explicit preparation.
    for(const row of db.prepare("SELECT kind,data,refs FROM records WHERE kind IN ('session','task') AND state NOT IN ('finished','failed','stopped','ended','handed_off','retired')").all()){
      // Names from before #686 were converted by the storage conversion, before this check.
      const data=resolveJson(db,row),references=(row.kind==='session'?[data.entry]:[`sys_${data.role}`,...(data.required??[])]).map(reportReference);
      if(references.some((target:string)=>retiring.has(target)))blockers.push('system_referenced');
    }
  }
  const changedPages:{page:string;beforeRevision:string|null;afterRevision:string|null;before:string|null;after:string|null;revived?:true}[]=[];
  for(const r of active)if(retiring.has(r.id))
    changedPages.push({page:r.id,beforeRevision:r.data.revision,afterRevision:null,before:renderPage(r.data),after:null});
  for(const p of next.pages){
    const old=active.find(r=>r.id===p.id)?.data as Page|undefined;
    if(!old){
      // A rename can return to an earlier name (#686): a retired system page
      // of the same identity and name is revived with a new revision. History
      // stays append-only, its retirement stays recorded, and read freshness
      // delivers the new revision. Any other record with the id blocks.
      const held=db.prepare('SELECT kind,memoir,state,data,refs FROM records WHERE id=?').get(p.id) as {kind:string;memoir:string;state:string;data:string;refs:string|null}|undefined;
      const revived=held?.kind==='page'&&held.memoir==='system'&&held.state==='retired'&&resolveJson(db,held).name===p.name;
      if(held&&!revived){blockers.push('system_structure');continue;}
      changedPages.push({page:p.id,beforeRevision:null,afterRevision:p.revision,before:null,after:renderPage(p),...(revived?{revived:true as const}:{})});
      continue;
    }
    if(old.name!==p.name){blockers.push('system_structure');continue;}
    if(old.revision!==p.revision)changedPages.push({page:p.id,beforeRevision:old.revision,afterRevision:p.revision,before:renderPage(old),after:renderPage(p)});
  }
  return {changedPages,reconciliations,blockers:[...new Set(blockers)]};
}
function writeTeaching(db:DatabaseSync,changes:{page:string;beforeRevision:string|null;afterRevision:string|null;revived?:true}[],next:ReturnType<typeof candidate>,at:string,update:string){
  const reason=`system-update:${update}`;
  for(const change of changes){
    if(change.afterRevision===null){
      const snapshot=db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(change.page)!.revision;
      const page=resolveJson(db,db.prepare('SELECT data,refs FROM records WHERE id=?').get(change.page)!);
      db.prepare("UPDATE records SET state='retired' WHERE id=? AND kind='page' AND memoir='system'").run(change.page);
      // A revived page retired again replaces its earlier retirement record;
      // the earlier retirement stays in history as its revision.
      db.prepare(`INSERT INTO records VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,refs=excluded.refs`).run(`retirement:${change.page}`,'retirement','system','admin',change.page,'active',...cells(db,{snapshot,publication:update,at}));
      const revision=id('rev');
      db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(revision,'revision','system','',change.page,'active',...cells(db,{page,reason,retired:true}));
      db.prepare('INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)').run(revision,'system',change.page,reason);
      continue;
    }
    const replacement={...next.pages.find(p=>p.id===change.page)!,updated:at};
    if(change.revived)
      db.prepare("UPDATE records SET state='active',data=?,refs=? WHERE id=? AND kind='page' AND memoir='system' AND state='retired'").run(...cells(db,replacement),replacement.id);
    else if(change.beforeRevision===null)
      db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(replacement.id,'page','system','','','active',...cells(db,replacement));
    else db.prepare("UPDATE records SET data=?,refs=? WHERE id=? AND kind='page'").run(...cells(db,replacement),replacement.id);
    const revision=id('rev');
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(revision,'revision','system','',replacement.id,'active',...cells(db,{page:replacement,reason}));
    db.prepare('INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)').run(revision,'system',replacement.id,reason);
  }
}
function installRelease(db:DatabaseSync,system:any,next:ReturnType<typeof candidate>){
  db.prepare("UPDATE records SET data=?,refs=? WHERE id='system'").run(...cells(db,{...system,readers:next.system.readers,views:next.system.views,fingerprint:next.fingerprint,epoch:system.epoch+1}));
}
/** The storage format this release reads. Changing it needs a reviewed migration;
 * the routine update below runs the one from the previous version. */
export const storageMarkers={schema:schemaVersion};
const convertibleSchema='2';
/** Where a conversion keeps the version 2 file until the update that made it commits. */
const keptVersion2=(database:string)=>`${database}.version-2`;
/** Converts a version 2 database to the content store (content-migration.ts)
 * after the update's backup. The converted file replaces the old one only
 * once every row is verified and the manifest and the release's teaching
 * checks pass on it; the old file stays beside it until the update commits. */
function convertStorage(path:string,database:string,check:(db:DatabaseSync)=>void){
  const stats=convertToContentStore(database,{keep:keptVersion2(database),check:db=>{checkManifest(path,db);check(db);}});
  return {from:convertibleSchema,to:schemaVersion,...stats};
}
/** An update stopped between its conversion and its commit (a crash) left the
 * version 2 file beside the converted one: put it back, unless that update
 * committed, which its receipt records. Run before anything opens the database. */
function settleInterruptedConversion(database:string){
  const keep=keptVersion2(database);
  if(!statSync(keep,{throwIfNoEntry:false}))return null;
  const db=new DatabaseSync(database,{readOnly:true});let committed=false;
  try{
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value===schemaVersion)
      committed=db.prepare("SELECT data,refs FROM records WHERE kind='teaching-update' ORDER BY rowid DESC").all().some(r=>resolveJson(db,r).storage?.to===schemaVersion);
    else committed=true; // Stopped before the swap: both names are the version 2 file.
  }finally{db.close();}
  if(committed){rmSync(keep);return 'kept-converted';}
  restoreVersion2(database,keep);return 'restored-version-2';
}
/** A stopped processor or update can leave its ownership file behind. Remove it
 * only when its process is gone from this host. */
function clearStaleOwner(directory:string){
  const path=join(directory,'processing-owner.json');let owner:any=null;
  try{owner=JSON.parse(readFileSync(path,'utf8'));}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;}
  if(owner&&owner.host!==hostname())fail('processing_owner_elsewhere','processing-owner.json names another host. Stop that process, then remove the file.');
  if(owner&&ownerMayRun(owner))fail('processing_running','A processor or another update is running. Stop it first.');
  unlinkSync(path);return owner??{malformed:true};
}
const keptFile=/^(\d{4}-\d\d-\d\dT[\d-]+Z\.sqlite)(\.zst)?$/;
/** When a kept backup (TIME.sqlite) began. */
const backupTime=(name:string)=>Date.parse(name.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z\.sqlite$/,'T$1:$2:$3.$4Z'));
/** Kept backups by name (TIME.sqlite), oldest first, whether raw or compressed. */
const keptBackups=(directory:string)=>[...new Set(readdirSync(directory).map(f=>keptFile.exec(f)?.[1]).filter(f=>f!==undefined))].sort();
/** A new backup's names in DIR/backups. The name is the time the backup began. */
function newBackup(directory:string){
  mkdirSync(directory,{recursive:true,mode:0o700});privateDirectory(directory);
  const name=new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite',file=join(directory,name);
  return {directory,name,file,partial:file+'.partial'};
}
/** Publishes a complete copy with its checksum and keeps the newest `keep`. */
function keepBackup({directory,name,file,partial}:ReturnType<typeof newBackup>,checksum:string,keep:number){
  renameSync(partial,file);
  writeFileSync(file+'.sha256',`${checksum}  ${name}\n`,{mode:0o600});
  const old=keptBackups(directory).slice(0,-keep);
  // A partial copy is left only by an interrupted backup or compression; deploys,
  // their compression and the scheduled backup never overlap (the server deploy lock).
  for(const f of readdirSync(directory))if(/\.sqlite(\.zst)?\.partial(-journal)?$/.test(f))rmSync(join(directory,f),{force:true});
  for(const f of old)for(const suffix of ['','.zst','.sha256'])rmSync(join(directory,f+suffix),{force:true});
  return {file,sha256:checksum,bytes:statSync(file).size,removed:old};
}
/** Compresses every kept backup but the newest, which stays raw for a fast
 * rollback. zstd at level 3 shrinks a backup about eightfold; NAME.sha256 keeps
 * the checksum of the raw copy, as the off-server copies do. A compressed copy
 * replaces the raw one only once it decompresses to that checksum. Runs outside
 * the deploy's downtime, under the deploy lock. It compresses on one thread:
 * with worker threads (ZSTD_c_nbWorkers) zstd returns before taking all its
 * input whenever its workers fall behind, which Node's zlib stream takes for the
 * end of the stream, dropping the rest and failing with ERR_STREAM_PUSH_AFTER_EOF
 * once a backup is larger than a few jobs per worker. */
export async function compressOlderBackups(directory:string){
  const kept=keptBackups(directory),compressed:string[]=[];
  for(const name of kept.slice(0,-1)){
    const file=join(directory,name),partial=file+'.zst.partial';
    if(statSync(file,{throwIfNoEntry:false})===undefined)continue;
    if(statSync(file+'.zst',{throwIfNoEntry:false})===undefined){
      const expected=readFileSync(file+'.sha256','utf8').split(' ')[0],hash=createHash('sha256'),to=openSync(partial,'w',0o600);
      try{
        try{
          await pipeline(createReadStream(file,{highWaterMark:8<<20}),
            createZstdCompress({params:{[zlib.ZSTD_c_compressionLevel]:3}}),createWriteStream(partial,{fd:to,autoClose:false}));
          fsyncSync(to);
        }finally{closeSync(to);}
        await pipeline(createReadStream(partial),createZstdDecompress(),async(chunks:AsyncIterable<Buffer>)=>{for await(const chunk of chunks)hash.update(chunk);});
        if(hash.digest('hex')!==expected)fail('backup_compression',`${name}.zst does not decompress to ${name}.sha256; the raw copy is kept.`);
      }catch(error){rmSync(partial,{force:true});throw error;}
      renameSync(partial,file+'.zst');
    }
    rmSync(file);compressed.push(name);
  }
  return compressed;
}
/** Consistent SQLite copy into DIR/backups, keeping the newest `keep`. Once the
 * write-ahead log is checkpointed into the database file and stays empty under
 * this connection's write lock, that file alone is the committed state, so a
 * byte copy is a consistent snapshot. Copying and hashing in one pass takes a
 * fraction of VACUUM INTO's time, which rebuilt every table and index (#154). */
export function backupDatabase(database:string,directory:string,keep:number){
  const backup=newBackup(directory),{partial}=backup;
  const db=new DatabaseSync(database),hash=createHash('sha256');
  try{
    db.exec('PRAGMA busy_timeout=5000');
    for(let attempt=1;;attempt++){
      const {busy}=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as {busy:number};
      db.exec('BEGIN IMMEDIATE');
      if(!busy&&(statSync(database+'-wal',{throwIfNoEntry:false})?.size??0)===0)break;
      db.exec('ROLLBACK');
      if(attempt===3)fail('backup_busy','Another process keeps the database busy. Stop it first.');
    }
    const buffer=Buffer.alloc(8<<20),from=openSync(database,'r'),to=openSync(partial,'wx',0o600);
    try{
      for(let n;(n=readSync(from,buffer,0,buffer.length,null))>0;){hash.update(buffer.subarray(0,n));writeSync(to,buffer,0,n);}
      fsyncSync(to);
    }finally{closeSync(from);closeSync(to);}
    return keepBackup(backup,hash.digest('hex'),keep);
  }catch(error){rmSync(partial,{force:true});throw error;}
  finally{if(db.isTransaction)db.exec('ROLLBACK');db.close();}
}
/** Backup of a running instance, for the scheduled backup (#276). The byte copy
 * above holds the write lock for the whole copy, about 10 s for the server's
 * database, past a writer's 5 s busy timeout. SQLite's online backup instead
 * copies the snapshot of one read transaction (the largest `rate` copies every
 * page in one step; Node 24.21 refuses -1), which in WAL mode never blocks the
 * services' reads or writes. It is skipped, reading nothing, when neither the
 * database file nor its write-ahead log was written since the newest backup began. */
export async function backupRunningDatabase(database:string,directory:string,keep:number){
  const backup=newBackup(directory),{partial}=backup;
  const newest=keptBackups(directory).at(-1);
  // A write after the newest backup began but before its snapshot costs at most a redundant backup.
  const since=newest?backupTime(newest):-Infinity;
  if(!Number.isNaN(since)&&[database,database+'-wal'].every(f=>(statSync(f,{throwIfNoEntry:false})?.mtimeMs??-Infinity)<since))
    return {state:'unchanged' as const,newest:join(directory,newest!)};
  const db=new DatabaseSync(database,{readOnly:true,timeout:5000}),hash=createHash('sha256');
  let kept:ReturnType<typeof keepBackup>;
  try{
    closeSync(openSync(partial,'wx',0o600));
    await sqliteBackup(db,partial,{rate:2**31-1});
    const buffer=Buffer.alloc(8<<20),from=openSync(partial,'r');
    try{for(let n;(n=readSync(from,buffer,0,buffer.length,null))>0;)hash.update(buffer.subarray(0,n));}finally{closeSync(from);}
    kept=keepBackup(backup,hash.digest('hex'),keep);
  }catch(error){rmSync(partial,{force:true});rmSync(partial+'-journal',{force:true});throw error;}
  finally{db.close();}
  return {state:'backed_up' as const,...kept,compressed:await compressOlderBackups(directory)};
}
function teachingFor(db:DatabaseSync,next:ReturnType<typeof candidate>){
  const row=(sql:string)=>db.prepare(sql).all().map(r=>({id:String(r.id),state:String(r.state),data:resolveJson(db,r)}));
  const system=row("SELECT id,state,data,refs FROM records WHERE id='system' AND kind='memoir'")[0];
  if(!system||typeof system.data.fingerprint!=='string')fail('update_system');
  const teaching=teachingPlan(db,row("SELECT id,state,data,refs FROM records WHERE kind='page' AND memoir='system'"),system,next);
  if(teaching.blockers.length)fail('teaching_structure_change',`System release refused: ${teaching.blockers.join(', ')}. Preserve identities and recorded revisions; repair references before retiring a system page.`);
  return {system,teaching};
}
/** One planner and transaction serve legacy and descriptor-bound updates. */
function applyUpdate(engine:Engine,local:{directory:string},next:ReturnType<typeof candidate>,options:UpdateOptions,
  backup:ReturnType<typeof backupDatabase>,staleOwner:boolean,timings:Record<string,number>,ms:()=>number,extra:Record<string,unknown>={}){
  const db=engine.store.db;db.exec('PRAGMA synchronous=FULL');
  return engine.store.updateCorpus(()=>{
    // Validate under the write lock before changing any task or teaching.
    if(engine.store.unit)checkUnitUpdate(engine);
    const {system,teaching}=teachingFor(db,next);
    const failedTasks:string[]=[],stoppedTasks:string[]=[],faultedTasks:string[]=[];
    const ended=`r.state NOT IN ('finished','failed','stopped') AND coalesce(json_extract(r.data,'$.durable.format'),'')<>?`;
    for(const t of db.prepare(`SELECT DISTINCT t.id,t.state FROM records t JOIN records r ON r.kind='runner' AND r.parent=t.id
      WHERE t.kind='task' AND t.state NOT IN ('finished','failed','stopped') AND ((${ended}) OR t.state='stop_requested') ORDER BY t.rowid`).all(DURABLE_FORMAT) as {id:string;state:string}[]){
      if(t.state==='stop_requested'){engine.tasks.confirmCessation(t.id);stoppedTasks.push(t.id);}
      else if(!terminal(engine.store.get(t.id)!.state)){engine.tasks.failTask(t.id,'Ended by a routine update (dogfood mode): its host was stopped.');failedTasks.push(t.id);}
    }
    // A planned incompatible-format discard is dogfood update policy; an
    // unexpectedly missing compatible file is still a serious context fault.
    const reconciled=reconcileDurableRunners(engine,join(local.directory,'durable'),undefined,false);
    failedTasks.push(...reconciled.failed);faultedTasks.push(...reconciled.faulted);
    timings.tasks=ms();
    const at=new Date().toISOString(),update=id('update'),event=db.prepare('INSERT INTO events(memoir,actor,audience,subject,type,at,data,refs) VALUES(?,?,?,?,?,?,?,?)');
    const changed=system.data.fingerprint!==next.fingerprint;
    reconcileRetirements(db,teaching.reconciliations,at,update);
    if(changed){writeTeaching(db,teaching.changedPages,next,at,update);installRelease(db,system.data,next);}
    const receipt={update,mode:'routine',at,release:options.release??null,version:options.version??null,oldRelease:system.data.fingerprint,newRelease:next.fingerprint,
      backup:{file:backup.file,sha256:backup.sha256},changedPages:changed?teaching.changedPages.map(p=>p.page):[],
      reconciledRetirements:teaching.reconciliations.map(p=>p.page),
      failedTasks,stoppedTasks,faultedTasks,staleOwnerCleared:!!staleOwner,...extra};
    // Fixed-corpus provenance travels with this unit. Host paths, owner
    // testimony and private task identities stay in the operator result.
    const retained=engine.store.unit?{update,mode:receipt.mode,at,release:receipt.release,version:receipt.version,
      oldRelease:receipt.oldRelease,newRelease:receipt.newRelease,backup:{sha256:backup.sha256},
      changedPages:receipt.changedPages,reconciledRetirements:receipt.reconciledRetirements}:receipt;
    db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(update,engine.store.unit?'unit-teaching-update':'teaching-update','system','admin','','finished',...cells(db,retained));
    event.run('system','admin','private',update,'system_updated',at,...cells(db,retained));
    timings.update=ms();
    return {state:'updated',...receipt,backup,timings,heldForReview:[...(db.prepare("SELECT 1 FROM config WHERE key='integrity-halt'").get()?['integrity-halt']:[]),...(db.prepare("SELECT 1 FROM records WHERE kind='incident' AND state='active' LIMIT 1").get()?['serious_alarm']:[])]};
  });
}
/** Admit old valid teaching independently of the target release fingerprint. */
function checkUnitUpdate(engine:Engine){
  engine.store.requireActiveUnit();
  const holds=operationalHolds(engine.store.db);
  if(holds.includes('restore-hold'))fail('restore_held');
  if(holds.includes('integrity-halt'))fail('integrity_halt');
  if(holds.includes('development-pause'))fail('development_paused');
  engine.integrityGate(engine.store.unit!.memoir);
  if(engine.store.db.prepare("SELECT 1 FROM records WHERE kind='incident' AND state='active' LIMIT 1").get())fail('serious_alarm');
}
function unitUpdateDirectory(path:string){
  const directory=privateDirectory(path);
  for(const name of ['unit.json','unit.sqlite'])privateFile(join(directory,name));
  for(const suffix of ['-wal','-shm','-journal'])if(existsSync(join(directory,'unit.sqlite'+suffix)))privateFile(join(directory,'unit.sqlite'+suffix));
  return directory;
}
/** Same-schema offline update only. The database backup is not a portable
 * installation or permission to restore/activate old placement authority. */
export function updateUnit(path:string,options:UpdateOptions={}){
  const next=candidate(options.teaching??loadSystem()),keep=options.keep??3;
  if(!Number.isInteger(keep)||keep<1||keep>99)fail('update_usage');
  const directory=unitUpdateDirectory(path),database=join(directory,'unit.sqlite');
  const preflight=openUnitEngine(directory,{readOnly:true});
  try{checkUnitUpdate(preflight);teachingFor(preflight.store.db,next);}finally{preflight.close();}
  const owner=join(directory,'processing-owner.json');
  let staleOwner:unknown=null;
  if(existsSync(owner)){
    privateFile(owner);let retained:any;try{retained=JSON.parse(readFileSync(owner,'utf8'));}catch{fail('processing_owned');}
    if(!retained||typeof retained.token!=='string'||!retained.token||!Number.isSafeInteger(retained.pid)||retained.pid<=0||
      typeof retained.started!=='string'||!Number.isFinite(Date.parse(retained.started))||
      ![undefined,'processing','teaching-update','recovery'].includes(retained.operation))fail('processing_owned');
    staleOwner=removeStaleOwner(directory);
  }
  const releaseOwner=ownLocalInstance(directory,'teaching-update');
  let engine:Engine|undefined;
  try{
    const started=performance.now(),ms=()=>Math.round(performance.now()-started),timings:Record<string,number>={};
    // Backup precedes writable construction, including known trigger refresh.
    const backup=backupDatabase(database,join(directory,'backups'),keep);timings.backup=ms();
    unitUpdateDirectory(directory);engine=openUnitEngine(directory);
    return applyUpdate(engine,{directory},next,options,backup,!!staleOwner,timings,ms);
  }finally{engine?.close();releaseOwner();}
}
/** Routine update with every process stopped (dogfood mode, D-512). Backs up
 * the database, ends work that cannot survive a restart and installs compatible
 * teaching. Saved pages, sources, requests and history are kept, and so are
 * outside reading sessions: a live Claude or Codex context continues after the
 * restart (D-524), and per-revision credit makes it reread changed teaching.
 * Refuses storage changes, identity collisions, corrupt prior revisions and
 * retirements still referenced by ordinary memory or resumable work. */

/** The daily pass after the scheduled backup (content-packs.ts), beside the
 * running services. The database changed since the last pass when a backup,
 * which is taken only of a changed database, began after it. */
export function packInstance(directory:string,database:string,options:Parameters<typeof packColdContent>[1]={}){
  const db=new DatabaseSync(database);
  try{
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
    if(db.prepare("SELECT value FROM config WHERE key='schema'").get()?.value!==schemaVersion)fail('storage_change','Pack only a database at the storage version this release reads.');
    const backups=join(directory,'backups'),last=db.prepare("SELECT value FROM config WHERE key='content-packs'").get(),newest=statSync(backups,{throwIfNoEntry:false})?keptBackups(backups).at(-1):undefined;
    const changed=!last||!newest||backupTime(newest)>Date.parse(JSON.parse(String(last.value)).at);
    return packColdContent(db,{changed,...options});
  }finally{db.close();}
}
const usage='node src/local-update.ts backup|compress|pack PRIVATE_DIR [--keep N] | update --unit PRIVATE_UNIT_DIR [--keep N]';
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [action,selector,...rest]=process.argv.slice(2),unit=selector==='--unit',path=unit?rest[0]:selector,args=unit?rest.slice(1):rest;
  try{
    let result;
    if(!path||path.startsWith('--')||unit&&action!=='update'||(args.length&&(args.length!==2||args[0]!=='--keep'||!/^[1-9]\d?$/.test(args[1]))))fail('update_usage');
    const keep=args.length?Number(args[1]):undefined;
    if(action==='update'){if(!unit)fail('update_usage');result=updateUnit(path,{keep,release,version});}
    // The scheduled backup: the services keep running (docs/deploy.md#scheduled-backups).
    else if(action==='backup'){const local=instance(path);result=await backupRunningDatabase(local.database,join(local.directory,'backups'),keep??3);}
    // After a deploy has restarted the services: its backup's predecessors (docs/deploy.md#backups-and-rollback).
    else if(action==='compress')result={compressed:await compressOlderBackups(join(instance(path).directory,'backups'))};
    // After the scheduled backup: compress history that became rarely read (docs/deploy.md#scheduled-backups).
    else if(action==='pack'){const local=instance(path);result=packInstance(local.directory,local.database);}
    else fail('update_usage');
    console.log(JSON.stringify(result,null,2));
  }catch(error){const code=error instanceof MemoirError?error.code:(error as NodeJS.ErrnoException).code??'update_failed';
    console.error(JSON.stringify({error:code,help:usage,message:error instanceof MemoirError&&error.message!==code?error.message:'Nothing was changed after the failing step. Inspect the error before retrying.'}));process.exitCode=1;}
}
