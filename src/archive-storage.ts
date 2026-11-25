import {atomicHistoryReason} from './history-boundary.ts';
/** Frozen legacy guidance, physically in the unit but outside every live table.
 * The installation receipt binds the complete input. No runtime import API. */
import {modelInputId,logicalNode} from './model-input.ts';
import type {DatabaseSync} from 'node:sqlite';
import {digest,fail,type RecordRow} from './store.ts';
import {encodeJson,refsCell,storedRow} from './content.ts';
import type {ArchivalScope,UnitDescriptor} from './unit-descriptor.ts';
export interface ArchiveHistoryRow {seq:number;revision:string;memoir:string;page:string;reason:string;}
export interface ArchiveEvent {seq:number;memoir:string;actor:string;audience:string;subject:string;type:string;at:string;data:any;}
export interface UnitArchiveInput {scope:string;root:string;kind:'guidance'|'writing';records:RecordRow[];history:ArchiveHistoryRow[];events:ArchiveEvent[];}
export interface UnitArchiveSeed {memoir:string;ordinaryRoot:string;editorScope:string;editorRoot:string;archives:UnitArchiveInput[];}
export const archiveTables=['archive_records','archive_history_order','archive_events','archive_seals'] as const;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const keys=(x:any,fields:string[])=>x&&typeof x==='object'&&!Array.isArray(x)&&same(Object.keys(x).sort(),[...fields].sort());
const bad=():never=>fail('archive_integrity','The retained archive is incomplete or inconsistent. Preserve it for administrator reconciliation.');
const kinds=new Set(`memoir page revision retirement source task runner model-input usage stop task-stop failure failure-settlement failure-reply-settlement host-repair freeze batch held unsent_items message child-result automatic-result draft draft-base draft-credit draft-edits retire-draft reparented review publication reorganization stage-delivery verdict maintenance dated-tag dated-review alignment-state alignment-batch alignment-changes alignment-candidates alignment-delivered read-day page-day read-version history-read read-links source-passage source-credit inspection-credit session account credential session_credential grant budget manager-state manager-cycle manager-recovery scribe-launch report-dispatch review-snapshot review-snapshot-page foreign-reference foreign-door-alias foreign-observed foreign-door-observed foreign-read foreign-validation worker-remote-preparation worker-remote worker-read-authority worker-reading-route worker-reading-origin worker-reading-pin remote-read-credential remote-reader delegated-read-grant reading-binding reading-reservation`.split(' '));
export function archiveDigest(input:UnitArchiveInput){return digest(JSON.stringify({scope:input.scope,root:input.root,kind:input.kind,records:input.records.map(r=>({id:r.id,kind:r.kind,memoir:r.memoir,actor:r.actor,parent:r.parent,state:r.state,data:r.data})),history:input.history.map(h=>({seq:h.seq,revision:h.revision,memoir:h.memoir,page:h.page,reason:h.reason})),events:input.events.map(e=>({seq:e.seq,memoir:e.memoir,actor:e.actor,audience:e.audience,subject:e.subject,type:e.type,at:e.at,data:e.data}))}));}
/** Preserve ordering/bytes in logical JSON; validation never rewrites testimony. */
export function validateArchiveInput(input:UnitArchiveInput,owner:string,editorScope:string):ArchivalScope {
  if(!keys(input,['scope','root','kind','records','history','events'])||!/^m_[a-f0-9]{32}$/.test(input.scope)||!/^p_[a-f0-9]{32}$/.test(input.root)||
    !['guidance','writing'].includes(input.kind)||![input.records,input.history,input.events].every(Array.isArray))bad();
  const records=new Map<string,RecordRow>();
  for(const r of input.records){
    if(!keys(r,['id','kind','memoir','actor','parent','state','data'])||[r.id,r.kind,r.memoir,r.actor,r.parent,r.state].some(v=>typeof v!=='string')||!r.id||records.has(r.id)||!kinds.has(r.kind)||
      (r.memoir!==input.scope&&!['review-snapshot','review-snapshot-page'].includes(r.kind)))bad();
    // Frozen task records are evidence, not scheduler or login inputs.
    if(r.kind==='task'&&!['memory','report','reorganization','reviewer'].includes(r.data.role))bad();
    if(r.kind==='page'&&(r.data.id!==r.id||r.data.memoir!==input.scope))bad();
    if(r.kind==='revision'&&(r.data.page?.memoir!==input.scope||r.data.page.id!==r.parent))bad();
    records.set(r.id,r);
  }
  const home=records.get(input.scope),root=records.get(input.root);
  if(home?.kind!=='memoir'||home.memoir!==input.scope||home.data.kind!==input.kind||home.data.index!==input.root||home.data.budget!==owner||root?.kind!=='page'||root.data.parent!==null)bad();
  const seqs=new Set<number>(),revisions=new Set<string>();
  for(const h of input.history){const r=records.get(h.revision);if(!keys(h,['seq','revision','memoir','page','reason'])||!Number.isSafeInteger(h.seq)||h.seq<1||seqs.has(h.seq)||revisions.has(h.revision)||
    h.memoir!==input.scope||r?.kind!=='revision'||r.memoir!==h.memoir||r.parent!==h.page||r.data.reason!==h.reason)bad();seqs.add(h.seq);revisions.add(h.revision);}
  for(const r of records.values()){
    if(r.kind==='revision'&&!revisions.has(r.id))bad();
    if(r.kind==='page'&&!input.history.some(h=>h.page===r.id))bad();
    if(r.kind==='revision'){
      const p=r.data.page;if(p.parent&&records.get(p.parent)?.kind!=='page')bad();
      if(r.data.reason.startsWith('pub_')&&records.get(r.data.reason)?.kind!=='publication')bad();
    }
  }
  // Canonical history is local and reconstructable at each retained revision.
  const ordered=[...input.history].sort((a,b)=>a.seq-b.seq),at=(page:string,seq:number)=>{const h=ordered.findLast(h=>h.page===page&&h.seq<=seq);return h&&records.get(h.revision);};
  for(const h of ordered){const cutoff=atomicHistoryReason(h.reason)?Math.max(...ordered.filter(other=>other.reason===h.reason).map(other=>other.seq)):h.seq;const seen=new Set<string>();let r=records.get(h.revision)!;
    while(r){const p=r.data.page;if(seen.has(p.id)||p.memoir!==input.scope||(p.id===input.root)!==(p.parent===null))bad();seen.add(p.id);if(!p.parent)break;const ancestor=at(p.parent,cutoff);if(!ancestor||ancestor.data.retired)bad();r=ancestor!;}
  }
  for(const r of records.values())if(r.kind==='page'){const last=at(r.id,Number.MAX_SAFE_INTEGER);if(!last||!same(last.data.page,r.data)||(r.state==='retired')!==!!last.data.retired)bad();}
  archiveSnapshotClosure(input.records,input.scope,editorScope);
  for(const e of input.events)if(e.type==='model_request'&&e.data?.messagesRef){
    const ref=e.data.messagesRef,t=records.get(e.subject),run=records.get(ref.run),session=records.get(ref.session);
    if(Object.hasOwn(e.data,'messages')||ref.format!=='model-input-chain-1'||!Number.isSafeInteger(ref.count)||ref.count<0||(ref.count===0)!==(ref.head===null)||
      t?.kind!=='task'||run?.kind!=='runner'||session?.kind!=='session'||[run,session].some(r=>r.memoir!==input.scope||r.actor!==e.actor||r.parent!==e.subject)||run.data.session!==session.id||typeof e.data.call!=='string'||!e.data.call.startsWith(ref.run+':'))bad();
    let head=ref.head;
    for(let count=ref.count;count>0;count--){const n=records.get(head);if(n?.kind!=='model-input'||n.state!=='retained'||n.memoir!==input.scope||n.actor!==e.actor||n.parent!==e.subject||n.data.run!==ref.run||n.data.session!==ref.session||n.data.count!==count||modelInputId(n.memoir,n.actor,n.parent,logicalNode(n.data))!==n.id)bad();head=n!.data.previous;}
    if(head!==null)bad();
  }
  const events=new Set<number>();
  for(const e of input.events){if(!keys(e,['seq','memoir','actor','audience','subject','type','at','data'])||!Number.isSafeInteger(e.seq)||e.seq<1||events.has(e.seq)||e.memoir!==input.scope||
    ['actor','audience','subject','type','at'].some(k=>typeof (e as any)[k]!=='string'))bad();events.add(e.seq);}
  return {scope:input.scope,root:input.root,kind:input.kind,audience:'ordinary',digest:archiveDigest(input)};
}
/** Only complete public scribe lineages can root a readable frozen closure. */
export function archiveSnapshotClosure(rows:RecordRow[],scope:string,editorScope:string,include?:(task:RecordRow)=>boolean):Set<string>{
  const records=new Map(rows.map(r=>[r.id,r]));
  for(const r of rows)if(['review','publication'].includes(r.kind)){
    const session=records.get(r.data.session),task=session&&records.get(session.data.task);
    if(session?.kind!=='session'||session.memoir!==scope||session.data.memoir!==scope||task?.kind!=='task'||task.memoir!==scope||
      !['memory','report','reorganization','reviewer'].includes(task.data.role)||session.data.role!==task.data.role||session.parent!==task.id||session.actor!==task.actor||
      (r.kind==='publication'?(r.data.task!==task.id||r.parent!==task.id||r.actor!==task.actor):r.actor!==(task.data.role==='reorganization'?task.id:session.id)))bad();
  }
  // Row ownership records the first creator of shared content, not its audience.
  // Preserve foreign public evidence, but never admit the known private scope.
  const closure=new Set<string>();
  const rejectPrivatePage=(page:any)=>{if(page?.memoir===editorScope)bad();};
  const snapshot=(value:any)=>{
    if(Array.isArray(value)){value.forEach(rejectPrivatePage);return;}
    if(!value||value.format!=='review-snapshot-1'||typeof value.snapshot!=='string'||!Number.isSafeInteger(value.count))bad();
    const list=records.get(value.snapshot);if(list?.kind!=='review-snapshot'||list.state!=='retained'||!Array.isArray(list.data.pages)||list.data.pages.length!==value.count||'review-snapshot:'+digest(JSON.stringify(list.data.pages))!==list.id)bad();
    closure.add(list!.id);
    for(const hash of list!.data.pages){const page=records.get('review-snapshot-page:'+hash);if(page?.kind!=='review-snapshot-page'||page.state!=='retained'||digest(JSON.stringify(page.data))!==hash)bad();rejectPrivatePage(page!.data);closure.add(page!.id);}
  };
  for(const r of records.values())if(['review','publication'].includes(r.kind)&&r.data.snapshots){
    const session=records.get(r.data.session)!;
    if(include&&!include(records.get(session.data.task)!))continue;
    snapshot(r.data.snapshots.old);snapshot(r.data.snapshots.proposed);
  }
  for(const r of records.values())if(!include&&['review-snapshot','review-snapshot-page'].includes(r.kind)&&!closure.has(r.id))bad();
  return closure;
}
export function validateArchiveSeed(seed:UnitArchiveSeed){
  if(!keys(seed,['memoir','ordinaryRoot','editorScope','editorRoot','archives'])||!Array.isArray(seed.archives)||
    ![seed.memoir,seed.editorScope].every(x=>/^m_[a-f0-9]{32}$/.test(x))||![seed.ordinaryRoot,seed.editorRoot].every(x=>/^p_[a-f0-9]{32}$/.test(x)))bad();
  const archives=seed.archives.map(a=>validateArchiveInput(a,seed.memoir,seed.editorScope));
  if(!archives.length||new Set([seed.memoir,seed.editorScope,...archives.map(a=>a.scope)]).size!==2+archives.length||new Set([seed.ordinaryRoot,seed.editorRoot,...archives.map(a=>a.root)]).size!==2+archives.length||new Set(archives.map(a=>a.kind)).size!==archives.length)bad();
  return archives;
}
export function archiveSchema(db:DatabaseSync,unit:UnitDescriptor,installing:()=>boolean){
  if(!unit.archivalScopes.length)return;
  db.function('archive_installing',()=>installing()?1:0);
  db.exec(`CREATE TABLE IF NOT EXISTS archive_records (archive TEXT NOT NULL,id TEXT NOT NULL,kind TEXT NOT NULL,memoir TEXT NOT NULL,actor TEXT NOT NULL,parent TEXT NOT NULL,state TEXT NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),refs TEXT CHECK(refs IS NULL OR json_valid(refs)),ordinal INTEGER NOT NULL,PRIMARY KEY(archive,id)) STRICT;
    CREATE TABLE IF NOT EXISTS archive_history_order (archive TEXT NOT NULL,seq INTEGER NOT NULL,revision TEXT NOT NULL,memoir TEXT NOT NULL,page TEXT NOT NULL,reason TEXT NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(archive,seq),UNIQUE(archive,revision)) STRICT;
    CREATE INDEX IF NOT EXISTS archive_history_page ON archive_history_order(archive,page,seq);
    CREATE TABLE IF NOT EXISTS archive_events (archive TEXT NOT NULL,seq INTEGER NOT NULL,memoir TEXT NOT NULL,actor TEXT NOT NULL,audience TEXT NOT NULL,subject TEXT NOT NULL,type TEXT NOT NULL,at TEXT NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),refs TEXT CHECK(refs IS NULL OR json_valid(refs)),ordinal INTEGER NOT NULL,PRIMARY KEY(archive,seq)) STRICT;
    CREATE INDEX IF NOT EXISTS archive_events_subject ON archive_events(archive,subject,seq);
    CREATE TABLE IF NOT EXISTS archive_seals (archive TEXT PRIMARY KEY,digest TEXT NOT NULL) STRICT;`);
  const scopes=unit.archivalScopes.map(a=>`'${a.scope}'`).join(',');
  for(const table of archiveTables){
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_insert BEFORE INSERT ON ${table}
      WHEN archive_installing()<>1 OR NEW.archive NOT IN (${scopes}) OR EXISTS(SELECT 1 FROM archive_seals WHERE archive=NEW.archive)
      BEGIN SELECT RAISE(ABORT,'archive_sealed'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'archive_sealed'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'archive_sealed'); END;`);
  }
}
/** Called only from the existing private pre-activation creation transaction. */
export function installArchives(db:DatabaseSync,unit:UnitDescriptor,inputs:UnitArchiveInput[]){
  if(inputs.length!==unit.archivalScopes.length)bad();
  for(const input of inputs){
    const descriptor=validateArchiveInput(input,unit.memoir,unit.editor.scope);if(!unit.archivalScopes.some(a=>same(a,descriptor)))bad();
    input.records.forEach((r,i)=>{const encoded=encodeJson(db,r.data);db.prepare('INSERT INTO archive_records VALUES(?,?,?,?,?,?,?,?,?,?)').run(input.scope,r.id,r.kind,r.memoir,r.actor,r.parent,r.state,encoded.json,refsCell(encoded.refs),i);});
    input.history.forEach((h,i)=>db.prepare('INSERT INTO archive_history_order VALUES(?,?,?,?,?,?,?)').run(input.scope,h.seq,h.revision,h.memoir,h.page,h.reason,i));
    input.events.forEach((e,i)=>{const encoded=encodeJson(db,e.data);db.prepare('INSERT INTO archive_events VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(input.scope,e.seq,e.memoir,e.actor,e.audience,e.subject,e.type,e.at,encoded.json,refsCell(encoded.refs),i);});
    db.prepare('INSERT INTO archive_seals VALUES(?,?)').run(input.scope,descriptor.digest);
  }
  validateUnitArchives(db,unit);
}
export function archiveRecord(db:DatabaseSync,scope:string,id:string):RecordRow|undefined {
  const r=db.prepare('SELECT id,kind,memoir,actor,parent,state,data,refs FROM archive_records WHERE archive=? AND id=?').get(scope,id);return r?storedRow(db,r):undefined;
}
export function archiveInput(db:DatabaseSync,a:ArchivalScope):UnitArchiveInput {
  return {scope:a.scope,root:a.root,kind:a.kind,
    records:db.prepare('SELECT id,kind,memoir,actor,parent,state,data,refs FROM archive_records WHERE archive=? ORDER BY ordinal').all(a.scope).map(r=>storedRow(db,r)),
    history:db.prepare('SELECT seq,revision,memoir,page,reason FROM archive_history_order WHERE archive=? ORDER BY ordinal').all(a.scope) as unknown as ArchiveHistoryRow[],
    events:db.prepare('SELECT seq,memoir,actor,audience,subject,type,at,data,refs FROM archive_events WHERE archive=? ORDER BY ordinal').all(a.scope).map(r=>storedRow(db,r)) as ArchiveEvent[]};
}
/** Full preservation verification for install and explicit lifecycle validation. */
export function validateUnitArchives(db:DatabaseSync,unit?:UnitDescriptor){
  if(!unit){const raw=db.prepare("SELECT value FROM config WHERE key='unit-descriptor'").get();if(!raw)return;unit=JSON.parse(String(raw.value));}
  if(!unit!.archivalScopes.length)return;
  const seals=db.prepare('SELECT archive,digest FROM archive_seals ORDER BY archive').all();
  if(seals.length!==unit!.archivalScopes.length)bad();
  for(const a of unit!.archivalScopes){const saved=seals.find(s=>s.archive===a.scope);if(saved?.digest!==a.digest||!same(validateArchiveInput(archiveInput(db,a),unit!.memoir,unit!.editor.scope),a))bad();}
}
/** Recheck old sealed snapshots once at open. A matching seal binds bytes, not
 * their audience. Avoid decoding unrelated source/event/history bodies here. */
export function validateArchiveSnapshots(db:DatabaseSync,unit:UnitDescriptor){
  for(const a of unit.archivalScopes){
    const rows=db.prepare("SELECT id,kind,memoir,actor,parent,state,data,refs FROM archive_records WHERE archive=? AND kind IN ('review','publication','session','task','review-snapshot','review-snapshot-page')").all(a.scope).map(r=>storedRow(db,r));
    archiveSnapshotClosure(rows,a.scope,unit.editor.scope);
  }
}
export function requireArchiveSeals(db:DatabaseSync,unit:UnitDescriptor){
  if(!unit.archivalScopes.length)return;
  const seals=db.prepare('SELECT archive,digest FROM archive_seals ORDER BY archive').all();
  if(seals.length!==unit.archivalScopes.length||unit.archivalScopes.some(a=>!seals.some(s=>s.archive===a.scope&&s.digest===a.digest)))bad();
}
