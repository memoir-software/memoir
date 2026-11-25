/** Private, deliberately narrow unit snapshot inventory. No sibling discovery. */
import {inspectClosedWorkerReads,isWorkerHolderRecord,checkWorkerHolderCustody} from './unit-worker-history.ts';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,readdirSync,lstatSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {DURABLE_FORMAT} from './durable-runner.ts';
import {healthy} from './backup.ts';
import {storedRow} from './content.ts';
import {loadMemoirAuthority} from './delegated-config.ts';
import {privateDirectory,privateFile,syncDirectory,checkedPath} from './private-files.ts';
import {fail} from './store.ts';
import {unitOwnership,parseUnitPlacement,type UnitDescriptor} from './unit-descriptor.ts';
import {readUnitHostOperation} from './unit-placement.ts';
import {inspectUnitCreationArtifacts} from './unit-creation.ts';
import {inspectUnitAccessArtifacts} from './unit-access.ts';
import {fileDigest,copyPrivate,snapshotDatabase} from './snapshot-files.ts';
export {fileDigest,syncFile,copyPrivate,snapshotDatabase} from './snapshot-files.ts';
import {validateDurableFile} from './runtime-artifacts.ts';
import {operationalHolds} from './operational-holds.ts';
export interface HandoverFile {path:string;sha256:string;}
const terminal=(state:string)=>['finished','failed','stopped'].includes(state);
/** Exact restore can keep ordinary work between contexts. Movement still
 * requires terminal tasks. Recognize only the native runner's normal close;
 * never infer one from an absent conversation or manufacture settlement. */
function closedHandoffSessions(db:DatabaseSync,task:any,unit:UnitDescriptor) {
  const d=task.data,account=`${d.role}:${unit.memoir}`;
  if(task.memoir!==unit.memoir||!['report'].includes(d.role)||task.state!=='pending'||
    d.activeSession!==null||(d.reserved!==undefined&&d.reserved!==0)||task.actor!==account||d.owner!==account||typeof d.handoff!=='string'||!d.handoff.trim())fail('handover_unsettled');
  const actorRaw=db.prepare("SELECT * FROM records WHERE kind='account' AND id=?").get(account);
  const actor:any=actorRaw&&storedRow(db,actorRaw);
  if(!actor||actor.memoir!==unit.memoir||actor.state!=='active')fail('handover_unsettled');
  const sessions=[...db.prepare("SELECT * FROM records WHERE kind='session' AND parent=? ORDER BY rowid").iterate(task.id)].map(raw=>storedRow(db,raw));
  if(!sessions.length||sessions.some(s=>s.state!=='handed_off'||s.memoir!==task.memoir||s.actor!==account||
    s.data.account!==account||s.data.memoir!==task.memoir||s.data.task!==task.id||s.data.role!==d.role)||
    !sessions.some(s=>s.id===d.draftOwner))fail('handover_unsettled');
  const handoffRaw=db.prepare("SELECT * FROM events WHERE subject=? AND type='handoff' ORDER BY seq DESC LIMIT 1").get(task.id);
  const handoff:any=handoffRaw&&storedRow(db,handoffRaw);
  if(!handoff||handoff.memoir!==task.memoir||handoff.actor!==account||handoff.audience!=='memoir'||
    handoff.data.session!==sessions.at(-1)!.id||handoff.data.text!==d.handoff)fail('handover_unsettled');
  const runs=[...db.prepare("SELECT * FROM records WHERE kind='runner' AND parent=?").iterate(task.id)].map(raw=>storedRow(db,raw));
  const usage=[...db.prepare("SELECT * FROM records WHERE kind='usage' AND parent=?").iterate(task.id)].map(raw=>storedRow(db,raw));
  if(usage.some(u=>u.state!=='known'||u.memoir!==unit.memoir||u.actor!==account||u.data.task!==task.id||
    typeof u.data.amount!=='number'||!Number.isFinite(u.data.amount)))fail('handover_unsettled');
  for(const session of sessions) {
    const matching=runs.filter(r=>r.data.session===session.id);
    if(matching.length!==1)fail('handover_unsettled');
    const r=matching[0];
    if(r.state!=='pending'||r.data.owner!==null||r.memoir!==task.memoir||r.actor!==account||r.data.task!==task.id||
      r.data.durable?.format!==DURABLE_FORMAT||typeof r.data.durable.file!=='string'||
      !usage.some(u=>typeof u.data.call==='string'&&u.data.call.startsWith(r.id+':')))fail('handover_unsettled');
  }
  return new Set(sessions.map(s=>s.id));
}
/** Check every retained work row without materializing the unit in JS memory. */
export function inspectHandoverDatabase(db:DatabaseSync,unit:UnitDescriptor,operation?:string,policy:'terminal-only'|'restore-closed-handoff'|'private-move'='terminal-only') {
  healthy(db);
  if(operationalHolds(db).length)fail('handover_held');
  const owner=db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get();
  if(!owner||JSON.stringify(unitOwnership(JSON.parse(String(owner.value))))!==JSON.stringify(unitOwnership(unit)))fail('unit_descriptor_mismatch');
  const raw=db.prepare("SELECT value FROM config WHERE key='unit-placement'").get();if(!raw)fail('unit_placement_missing');
  const placement=parseUnitPlacement(raw.value,unit.memoir);
  if(placement.generation!==unit.generation)fail('unit_generation_mismatch');
  if(operation!==undefined&&(placement.lifecycle!=='fenced'||placement.operation!==operation))fail('handover_fence_mismatch');
  const runs:{id:string;file:string|null}[]=[];
  const handoffs=new Map<string,Set<string>>();
  const settled=(task:any)=>{
    if(terminal(task.state))return !task.data.activeSession&&!task.data.reserved;
    if(policy!=='restore-closed-handoff')return false;
    if(!handoffs.has(task.id))handoffs.set(task.id,closedHandoffSessions(db,task,unit));
    return true;
  };
  for(const raw of db.prepare('SELECT * FROM records').iterate()) {
    const r:any=storedRow(db,raw),d=r.data;
    if(r.kind==='task'&&!settled(r))fail('handover_unsettled');
    if(r.kind==='usage'&&(r.state==='unknown'||typeof d.amount!=='number'||!Number.isFinite(d.amount)))fail('handover_unsettled');
    if(['incident','freeze'].includes(r.kind)&&r.state==='active')fail('handover_held');
    if(isWorkerHolderRecord(r.kind)&&policy!=='private-move')fail('handover_runtime_unsupported');
    if(r.kind==='runner') {
      if(d.owner)fail('handover_unsettled');
      const taskRaw=db.prepare("SELECT * FROM records WHERE id=? AND kind='task'").get(r.parent);
      const task:any=taskRaw&&storedRow(db,taskRaw);
      if(!task||!settled(task)||task.memoir!==r.memoir||d.task!==task.id)fail('handover_unsettled');
      const sessionRaw=db.prepare("SELECT * FROM records WHERE id=? AND kind='session'").get(d.session);
      const session:any=sessionRaw&&storedRow(db,sessionRaw);
      if(!session||session.memoir!==r.memoir||session.parent!==task.id||session.actor!==r.actor||
        !(terminal(r.state)||r.state==='pending'&&session.state==='handed_off')||
        handoffs.has(task.id)&&!handoffs.get(task.id)!.has(session.id))fail('handover_unsettled');
      if(d.durable!==undefined&&(!d.durable||typeof d.durable.file!=='string'||d.durable.format!==DURABLE_FORMAT))fail('handover_runtime_unsupported');
      runs.push({id:r.id,file:d.durable?.file??null});
    }
  }
  return runs;
}
/** Caller holds cooperative processor ownership; source DB is fenced before copying.
 * Runtime artifacts require the administrator's stopped-process precondition.
 * Unknown files and external runtime paths refuse, rather than disappear. */
export function inventoryHandoverFiles(directory:string,db:DatabaseSync,unit:UnitDescriptor,operation?:string,privateMove=false) {
  privateDirectory(directory);privateFile(join(directory,'unit.sqlite'));
  const runs=inspectHandoverDatabase(db,unit,operation,privateMove?'private-move':'terminal-only'),files=['creation'],databases=['unit.sqlite'];
  inspectUnitCreationArtifacts(directory,db,unit);inspectUnitAccessArtifacts(directory,db,unit);
  // Routine update backups stay at this source. Recognize only complete private
  // pairs; an unfinished or unknown artifact still needs operator investigation.
  const backups=join(directory,'backups');
  if(existsSync(backups)){
    privateDirectory(backups);const names=readdirSync(backups);
    for(const name of names){
      if(!/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.sqlite(\.sha256)?$/.test(name))fail('handover_artifact_unsupported');
      privateFile(join(backups,name));
      const base=name.replace(/\.sha256$/,'');
      if(!names.includes(base)||!names.includes(base+'.sha256')||
        !new RegExp('^[a-f0-9]{64}  '+base.replaceAll('.','\\.')+'\\n$').test(readFileSync(join(backups,base+'.sha256'),'utf8')))fail('handover_artifact_unsupported');
    }
  }
  // Native processing leaves a recomputable load snapshot after orderly close.
  // It stays untouched at the source; it is neither portable work nor authority.
  // Do not read its payload or admit unfinished/unknown neighboring artifacts.
  const top=new Set(['backups','access','installation.json','installation-complete.json','connection.prepared.json','connection.json','unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.json','creation','host-placement.json','durable','authority.json','placement-authority.json','handover','handover-in','processing-owner.json']);
  if(privateMove)top.add('worker-read-holders');
  for(const name of readdirSync(directory))if(name==='processing-load.json')privateFile(join(directory,name));else if(!top.has(name)) {
    // Interrupted initial authority publication contains only the source's
    // placement secret; like the committed authority it stays at the source.
    if(/^(unit|installation(?:-complete)?|connection(?:\.prepared)?)\.json\.pending-[a-f0-9-]{36}$/.test(name))privateFile(join(directory,name));
    else if(/^placement-authority\.json\.pending-[a-f0-9-]{36}$/.test(name))privateFile(join(directory,name));
    else fail('handover_artifact_unsupported');
  }
  for(const name of ['unit.sqlite-wal','unit.sqlite-shm'])if(existsSync(join(directory,name))) {
    // SQLite sidecars inherit the original DB mode; the private containing
    // directory is the access boundary. They are consumed by SQLite, not copied.
    // checkedPath below still rejects symlinks for every component.
    const {isSymbolicLink,isFile}=fileKind(join(directory,name));if(isSymbolicLink||!isFile)fail('handover_artifact_unsupported');
  }
  privateFile(join(directory,'unit.json'));privateFile(join(directory,'creation'));
  if(existsSync(join(directory,'authority.json'))){loadMemoirAuthority(join(directory,'authority.json'),unit.memoir);files.push('authority.json');}
  // A moved unit's old absolute runner paths are retained provenance. The
  // verified incoming snapshot supplies the historical-to-local mapping; never
  // follow a predecessor path or rewrite the original row.
  const historical=new Map<string,string|null>();
  let priorHolders:ReturnType<typeof inspectClosedWorkerReads>=new Map();
  const incoming=readUnitHostOperation(directory,unit,'incoming');
  if(incoming){
    const snapshot=join(directory,'handover-in','received');
    inspectHandoverSnapshot(snapshot,incoming.document.files,incoming.document.unit,incoming.document.operation,incoming.document.mode==='private-pull');
    const prior=new DatabaseSync(join(snapshot,'unit.sqlite'),{readOnly:true});
    try{
      if(incoming.document.mode==='private-pull')priorHolders=inspectClosedWorkerReads(prior,incoming.document.unit);
      for(const run of inspectHandoverDatabase(prior,incoming.document.unit,incoming.document.operation,incoming.document.mode==='private-pull'?'private-move':'terminal-only'))historical.set(run.id,run.file);
    }finally{prior.close();}
  }
  if(privateMove)checkWorkerHolderCustody(directory,inspectClosedWorkerReads(db,unit),priorHolders);
  const expected=new Set<string>();
  for(const run of runs)if(run.file) {
    const path=`durable/${run.id}.sqlite`;
    if(resolve(run.file)!==resolve(directory,path)&&historical.get(run.id)!==run.file)fail('handover_runtime_external');
    expected.add(path);
    if(existsSync(join(directory,path))){validateDurableFile(join(directory,path),run.id);databases.push(path);}
    // Terminal durable runners normally remove their conversation file. Exact
    // permanent evidence remains in the unit; a retained file is never dropped.
  }
  const durable=join(directory,'durable');
  if(existsSync(durable)) {
    privateDirectory(durable);
    for(const name of readdirSync(durable)) {
      const base=name.replace(/-(wal|shm)$/,'');
      if(!expected.has(`durable/${base}`)||!existsSync(join(durable,base)))fail('handover_runtime_unsupported');
      privateFile(join(durable,name));
    }
  }
  if(files.length+databases.length>1024)fail('handover_artifact_limit');
  return {files:files.sort(),databases:databases.sort()};
}
function fileKind(path:string){checkedPath(path);const stat=lstatSync(path);return {isSymbolicLink:stat.isSymbolicLink(),isFile:stat.isFile()};}
export function buildHandoverFiles(directory:string,target:string,inventory:ReturnType<typeof inventoryHandoverFiles>):HandoverFile[] {
  mkdirSync(target,{mode:0o700});syncDirectory(dirname(target));
  const all=[...inventory.files,...inventory.databases].sort();
  if(all.some(x=>x.startsWith('durable/')))mkdirSync(join(target,'durable'),{mode:0o700});
  for(const path of all) {
    if(inventory.databases.includes(path))snapshotDatabase(join(directory,path),join(target,path));
    else copyPrivate(join(directory,path),join(target,path));
  }
  return all.map(path=>({path,sha256:fileDigest(join(target,path))}));
}
export function verifyHandoverFiles(directory:string,files:HandoverFile[]) {
  privateDirectory(directory);
  const expected=new Set(files.map(f=>f.path));
  const actual:string[]=[];
  for(const name of readdirSync(directory)) {
    if(name==='durable'){privateDirectory(join(directory,name));for(const child of readdirSync(join(directory,name)))actual.push(`${name}/${child}`);}
    else actual.push(name);
  }
  if(actual.length!==expected.size||actual.some(x=>!expected.has(x)))fail('handover_artifact_mismatch');
  for(const f of files)if(fileDigest(join(directory,f.path))!==f.sha256)fail('handover_artifact_mismatch');
}

/** Validate the frozen copy, not just its source before SQLite copied it. */
export function inspectHandoverSnapshot(directory:string,files:HandoverFile[],unit:UnitDescriptor,operation:string,privateMove=false) {
  verifyHandoverFiles(directory,files);
  const db=new DatabaseSync(join(directory,'unit.sqlite'),{readOnly:true});
  let runs:ReturnType<typeof inspectHandoverDatabase>;
  try{
    runs=inspectHandoverDatabase(db,unit,operation,privateMove?'private-move':'terminal-only');
    if(privateMove)inspectClosedWorkerReads(db,unit);
  }finally{db.close();}
  const known=new Map(runs.filter(r=>r.file).map(r=>[`durable/${r.id}.sqlite`,r.id]));
  for(const file of files)if(file.path.startsWith('durable/')) {
    const run=known.get(file.path);if(!run)fail('handover_runtime_mismatch');
    validateDurableFile(join(directory,file.path),run);
  }
}
