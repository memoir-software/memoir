/** Private, read-only removal assessment foundation. No command, confirmation
 * token or deletion path exists. A clean assessment is not permission to remove. */
import {Store,digest,fail,type RecordRow} from './store.ts';
import {privateFile} from './private-files.ts';
import {terminal} from './engine/core.ts';
import {foreignDoorAliasId,validForeignDoorAlias} from './foreign-references.ts';
import {validateReviewSnapshots,type SnapshotRef} from './review-snapshots.ts';
import type {Page} from './pages.ts';

export function removalUnit(store:Store,memoir:string) {
  const home=store.get(memoir);
  if(home?.kind!=='memoir'||home.state!=='active'||home.data.kind!=='ordinary')fail('removal_unit');
  const unit=[memoir,home.data.manager,home.data.guidance,home.data.writing];
  if(unit.some(m=>typeof m!=='string'||!m||m==='system')||new Set(unit).size!==4)fail('removal_unit');
  for(const [i,key] of unit.entries()){
    const r=store.get(key);
    if(r?.kind!=='memoir'||r.memoir!==key||r.state!=='active'||r.data.kind!==['ordinary','manager','guidance','writing'][i]||
      r.data.budget!==memoir||r.data.manager!==unit[1]||r.data.guidance!==unit[2]||r.data.writing!==unit[3])fail('removal_unit');
  }
  return {home:home!,unit:unit as string[]};
}
export function ownerCredential(store:Store,memoir:string,secret:string) {
  const c=store.get(digest(secret)),a=c?.kind==='credential'&&c.state==='active'?store.get(c.data.account):undefined;
  // A session token (including a manager's) is never an owner credential.
  if(!a||a.kind!=='account'||a.state!=='active'||a.memoir!==memoir||c!.memoir!==memoir||a.data.owner!==true)fail('unavailable');
  const owners=store.list('account',{memoir,state:'active'}).filter(r=>r.data.owner);
  if(owners.length!==1||owners[0].id!==a.id)fail('unavailable');
  return a;
}
/** Capability, not presence: this is the current hostExternalMemoir predicate.
 * Credential replacement invalidates old contexts without erasing their history. */
function usableExternalContext(store:Store,s:RecordRow) {
  if(s.kind!=='session'||s.state!=='active'||s.data.role!=='external'||s.data.task||!s.data.accountCredentialHash)return false;
  const c=store.get(s.data.accountCredentialHash),a=store.get(s.actor),sc=store.get(s.data.tokenHash);
  return c?.kind==='credential'&&c.state==='active'&&c.data.account===s.actor&&
    a?.kind==='account'&&a.state==='active'&&a.memoir===s.memoir&&
    sc?.kind==='session_credential'&&sc.state==='active'&&sc.data.session===s.id;
}
/** A handoff closes this runner's session while its task is still pending.
 * Its retained state stays pending after a successor finishes the task. */
function completedHandoffRunner(store:Store,r:RecordRow) {
  if(r.state!=='pending'||r.data.owner!==null||typeof r.data.task!=='string'||typeof r.data.session!=='string')return false;
  const t=store.get(r.data.task),s=store.get(r.data.session);
  return t?.kind==='task'&&s?.kind==='session'&&r.parent===t.id&&
    t.memoir===r.memoir&&s.memoir===r.memoir&&t.actor===r.actor&&s.actor===r.actor&&
    s.parent===t.id&&s.data.task===t.id&&s.data.account===r.actor&&s.data.memoir===r.memoir&&s.data.role===t.data.role&&
    s.state==='handed_off'&&terminal(t.state)&&t.data.activeSession===null&&(t.data.reserved===undefined||t.data.reserved===0);
}
/** Every surviving list is a retained record, even if no review reaches it.
 * Origin/first-writer memoir does not imply exclusive ownership of a snapshot. */
export function survivorSnapshots(store:Store,scope:Set<string>,all=false) {
  validateReviewSnapshots(store.db);
  const kept=new Set<string>();
  const addList=(ref:SnapshotRef)=>{
    // validateReviewSnapshots above already checked every page and list.
    kept.add(ref.snapshot);
    for(const hash of store.get(ref.snapshot)!.data.pages)kept.add(`review-snapshot-page:${hash}`);
  };
  for(const raw of store.db.prepare("SELECT * FROM records WHERE kind='review-snapshot'").iterate()){const r=store.record(raw);if(!scope.has(r.memoir)&&store.get(r.memoir)?.kind==='memoir')addList({format:'review-snapshot-1',snapshot:r.id,count:r.data.pages.length});}
  for(const raw of store.db.prepare("SELECT id,memoir,json_extract(data,'$.snapshots.old') AS old,json_extract(data,'$.snapshots.proposed') AS proposed FROM records WHERE kind IN ('review','publication')").iterate())if(!scope.has(String(raw.memoir)))
    for(const value of [raw.old,raw.proposed]){const ref=value===null?null:JSON.parse(String(value));if(ref&&!Array.isArray(ref))addList(ref);}
  return [...kept].filter(key=>all||scope.has(store.get(key)!.memoir)).sort();
}
function incomingReferences(store:Store,scope:Set<string>) {
  const incoming:{memoir:string;page:string;target:string;relation:'parent'|'requirement'|'door'|'child'}[]=[];
  for(const raw of store.db.prepare("SELECT * FROM records WHERE kind='page' AND state='active'").iterate()){
    const r=store.record<Page>(raw);
    if(scope.has(r.memoir))continue;
    const p=r.data;
    const add=(target:string,relation:typeof incoming[number]['relation'])=>{
      const destination=store.get(target);if(destination?.kind!=='page'||!scope.has(destination.memoir))return;
      // After removal an existing valid alias can support an optional edge.
      // Do not create one or change the surviving page on the owner's behalf.
      const alias=store.get(foreignDoorAliasId(p.memoir,target));
      if(relation==='door'&&validForeignDoorAlias(alias,p.memoir)&&alias.data.memoir===destination.memoir)return;
      incoming.push({memoir:p.memoir,page:p.id,target,relation});
    };
    if(p.parent)add(p.parent,'parent');
    for(const target of p.requires)add(target,'requirement');
    for(const l of p.links)add(l.target,l.door?'door':'child');
  }
  return incoming;
}

/** Owns one read snapshot and no writer reservation. Intended for a later private
 * offline preview, never generic dispatch. It cannot establish a safe deletion
 * selector, stopped services, current export, backups or restart readiness. */
export function assessMemoirRemoval(database:string,memoir:string,secret:string) {
  privateFile(database);
  const store=new Store(database,{readOnly:true});
  try{
    store.db.exec('BEGIN');ownerCredential(store,memoir,secret);
    const {home,unit}=removalUnit(store,memoir),scope=new Set(unit);
    const counts=new Map<string,number>();let usableExternalContexts=0;
    const count=(kind:string)=>counts.get(kind)??0;
    const work={unfinishedTasks:0,unsettledTasks:0,unsettledUsage:0,retainedRunners:0,activeProtection:0,activeIncidents:0,
      unsentBoxes:0,pendingBatches:0,heldBatches:0,queuedLaunches:0,unfinishedMaintenance:0,pendingDatedReviews:0};
    for(const raw of store.db.prepare(`SELECT * FROM records WHERE memoir IN (${unit.map(()=>'?').join(',')}) ORDER BY rowid`).iterate(...unit)){
      const r=store.record(raw),d=r.data;counts.set(r.kind,count(r.kind)+1);
      if(usableExternalContext(store,r))usableExternalContexts++;
      if(r.kind==='task'){if(!terminal(r.state))work.unfinishedTasks++;if(d.activeSession||d.reserved)work.unsettledTasks++;}
      if(r.kind==='usage'&&(r.state==='unknown'||d.amount===null))work.unsettledUsage++;
      if(r.kind==='runner'&&(d.owner||!terminal(r.state)&&!completedHandoffRunner(store,r)))work.retainedRunners++;
      if(r.kind==='freeze'&&r.state==='active')work.activeProtection++;
      if(r.kind==='incident'&&r.state==='active')work.activeIncidents++;
      if(r.kind==='unsent_items'&&(d.items?.length||d.sources?.length))work.unsentBoxes++;
      if(r.kind==='batch'&&r.state==='pending')work.pendingBatches++;
      if(r.kind==='held'&&r.state==='pending')work.heldBatches++;
      if(r.kind==='scribe-launch'&&r.state==='pending')work.queuedLaunches++;
      if(r.kind==='maintenance'&&['pending','running'].includes(r.state))work.unfinishedMaintenance++;
      if(r.kind==='dated-review'&&['pending','assigned'].includes(r.state))work.pendingDatedReviews++;
    }
    const retainedOwnedSnapshotRecords=survivorSnapshots(store,scope),incoming=incomingReferences(store,scope);
    const result={status:'assessment_only' as const,removalSupported:false as const,memoir,name:home.data.name as string,unit,
      counts:{pages:count('page'),revisions:count('revision'),sources:count('source'),tasks:count('task'),accounts:count('account')},
      observed:{work,usableExternalContexts,
        holds:store.db.prepare("SELECT key FROM config WHERE key IN ('integrity-halt','restore-hold','development-pause') ORDER BY key").all().map(r=>String(r.key)),
        incomingReferences:incoming,retainedOwnedSnapshotRecords},
      export:{status:'unknown' as const,message:'No current transfer package was verified.'},
      warnings:[
        'Removal is irreversible and must include the ordinary, manager, report-guidance and writing memories.',
        'Text held by surviving records must remain. Existing backups, exports and other copies are outside the removal transaction.',
        'Usable contexts measure authenticated capability, not people or devices online. Inherited readers require a separate offline boundary.',
      ],
      unassessed:['exclusive_reader_and_processor_maintenance','complete_record_selection','state_bound_confirmation',
        'transfer_currentness','backup_inventory_and_retention','transactional_erasure_and_checkpoint','manifest_and_restart_configuration'],
    };
    store.db.exec('COMMIT');return result;
  }finally{store.close();}
}
