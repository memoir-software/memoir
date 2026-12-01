/** Closed current-schema selection for private offline removal. No writes. */
import {Store,fail,type RecordRow} from './store.ts';
import {validateRemovalRow,removalTeachingProjection} from './removal-shapes.ts';
import {reportReference} from './report-names.ts';
import {resolveJson} from './content.ts';
import {survivorSnapshots} from './memoir-removal.ts';
import {refuseRetiredExperimentStore} from './retired-experiments.ts';
import {memoirAvailability} from './availability.ts';
import {validateCreationReceipt} from './legacy-creation-records.ts';
import {validateAccessReceipt} from './access-operation.ts';

// A new durable constructor requires an explicit classification here.
export const removalKinds=new Set(`effect-tombstone memoir-removal memoir page revision retirement budget account credential session session_credential
 task runner model-input usage stop task-stop failure failure-settlement failure-reply-settlement host-repair incident availability-recovery freeze
 batch held unsent_items message source source-passage source-credit inspection-credit child-result automatic-result
 draft draft-base draft-credit draft-edits retire-draft reparented review publication reorganization stage-delivery verdict
 review-snapshot review-snapshot-page manager-state manager-cycle manager-recovery scribe-launch report-dispatch maintenance
 dated-tag dated-review alignment-state alignment-batch alignment-changes alignment-candidates alignment-delivered
 read-day page-day read-version history-read read-links grant reading-binding reading-reservation foreign-reference foreign-door-alias
 foreign-door-observed foreign-observed foreign-read foreign-validation worker-remote-preparation worker-remote worker-read-authority
 worker-reading-route worker-reading-origin worker-reading-pin remote-read-credential remote-reader delegated-read-grant delegated-binding
 delegated-proof client-call client-pending client-page-reference handle context-id external-reading-group dogfood-session dogfood-context
 developer-feedback feedback-delivery resource accounting-cutover transfer-origin transfer-receipt teaching-update ownership-recovery`.split(/\s+/));
// Explicit classification, not permission to run the v0.3 removal algorithm
// on unit-owned records. v0.4 lifecycle/conversion owns these families.
export const unitOnlyKinds=new Set([
  'companion','companion-revision','companion-draft','companion-draft-credit','edit-preparation','rules-delivery',
  'curation-issue','report-source','editor-cycle','editor-state','editor-recovery','review-release','unit-dogfood',
]);
for(const kind of unitOnlyKinds)removalKinds.add(kind);
const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const strings=(v:any)=>Array.isArray(v)&&v.every(x=>typeof x==='string');
const availability=(v:any)=>shape(v,['state','since','message'])&&['processing_paused','unavailable'].includes(v.state)&&
  (v.since===null||typeof v.since==='string'&&Number.isFinite(Date.parse(v.since)))&&typeof v.message==='string';
const unsupported=(family:string):never=>fail('removal_unsupported',`Unsupported removal shape: ${family}. No erasure was performed.`);
const nameReceipt=(input:any,output:any)=>{
  if(input!=='names'||!shape(output,['names'],['context'])||output.context!==undefined&&typeof output.context!=='string'||
    !Array.isArray(output.names)||!output.names.every((x:any)=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string'&&
      shape(x[1],['connection','localName','memoir'])&&Object.values(x[1]).every(v=>typeof v==='string')))unsupported('names-receipt');
  return output as {names:[string,{connection:string;localName:string;memoir:string}][];context?:string};
};
const startupFailure=(v:any,connection=false)=>shape(v,[...(connection?['connection']:[]),'status','error','message'],['transient','missing','nextRead'])&&
  v.status==='failed'&&typeof v.error==='string'&&typeof v.message==='string'&&(!connection||typeof v.connection==='string')&&
  (v.transient===undefined||typeof v.transient==='boolean')&&
  (v.missing===undefined||Array.isArray(v.missing)&&v.missing.every((p:any)=>shape(p,['id'],['title','changed','drafted'])&&typeof p.id==='string'&&
    (p.title===undefined||typeof p.title==='string')&&(p.changed===undefined||p.changed===true)&&(p.drafted===undefined||p.drafted===true)))&&
  (v.nextRead===undefined||shape(v.nextRead,['operation','arguments'])&&v.nextRead.operation==='read'&&
    shape(v.nextRead.arguments,['page'])&&typeof v.nextRead.arguments.page==='string');
/** Historical startup caches contain alias/status metadata and page identities,
 * not durable admitted work. Accept only the shapes the bridge produced. */
const startupReceipt=(input:any,output:any)=>{
  if(!Array.isArray(input)||![2,3].includes(input.length)||input[0]!=='startup'||!strings(input[1])||
    input.length===3&&input[2]!=='indexes deferred'||!shape(output,['startup','pages'])||!Array.isArray(output.pages)||
    !output.pages.every((p:any)=>shape(p,['connection','page'])&&typeof p.connection==='string'&&typeof p.page==='string'))unsupported('startup-receipt');
  const s=output.startup;
  if(!shape(s,['status','selected','selections'],['testMode','deferred','developmentPause','system'])||
    !['prepared','partial'].includes(s.status)||!strings(s.selected)||JSON.stringify(s.selected)!==JSON.stringify(input[1])||
    s.testMode!==undefined&&typeof s.testMode!=='boolean'||s.deferred!==undefined&&s.deferred!==true||
    s.deferred===true&&input.length!==3||input.length===3&&s.deferred!==true&&s.system===undefined||s.developmentPause!==undefined&&typeof s.developmentPause!=='string'||
    !Array.isArray(s.selections)||!s.selections.every((x:any)=>x.status==='prepared'
      ?shape(x,['memoir','name','status'],['owner','inbox','onboarding','availability'])&&typeof x.memoir==='string'&&x.name===x.memoir&&
        (x.owner===undefined||typeof x.owner==='boolean')&&(x.inbox===undefined||typeof x.inbox==='string')&&(x.onboarding===undefined||typeof x.onboarding==='string')&&
        (x.availability===undefined||availability(x.availability))
      :startupFailure(x,true))||s.system!==undefined&&!startupFailure(s.system))unsupported('startup-receipt');
};
export const removedEffect={removedByMemoirAdministration:true};
export interface ReceiptChange {actor:string;key:string;input:any;output:any;}
export interface RemovalSelection {records:string[];events:number[];eventUpdates:{seq:number;data:any}[];credits:[string,string][];history:number[];config:string[];updates:RecordRow[];receipts:ReceiptChange[];receiptDeletes:[string,string][];retainedSnapshots:string[];outsideReadInvalidation:boolean;retiredContexts:string[];}
export function selectMemoirRemoval(store:Store,unit:string[]):RemovalSelection {
  refuseRetiredExperimentStore(store);
  if(memoirAvailability(store,unit[0]))fail('removal_held');
  // Compare to this release's actual Store constructor, including indexes and
  // trigger/view absence. Unknown SQL cannot execute during private erasure.
  const schema=(s:Store)=>s.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
  const expected=new Store(':memory:');
  try{if(JSON.stringify(schema(store))!==JSON.stringify(schema(expected)))unsupported('storage-schema');}finally{expected.close();}
  // Keep bodies in SQLite. Decoding the whole store here expands deduplicated
  // history many times over, even when removing one tiny memoir.
  const lookup=store.db.prepare('SELECT * FROM records WHERE id=?'),exists=store.db.prepare('SELECT 1 FROM records WHERE id=?');
  const byId={get:(id:any):RecordRow|undefined=>{if(typeof id!=='string')return;const r=lookup.get(id);return r&&store.record(r);},
    has:(id:any)=>typeof id==='string'&&!!exists.get(id),
    hasContext:(actor:string,context:string)=>{
      for(const r of records("WHERE kind='session' AND actor=?",actor))if(r.data.context===context)return true;
      return false;
    }};
  function* records(where='',...args:string[]):Generator<RecordRow>{
    for(const r of store.db.prepare(`SELECT * FROM records ${where} ORDER BY rowid`).iterate(...args))yield store.record(r);
  }
  const pendingKeys=new Set<string>();for(const r of records("WHERE kind='client-pending'"))pendingKeys.add(r.data.key);
  const scope=new Set(unit),kept=new Set(survivorSnapshots(store,scope,true));
  const gone=new Set<string>();
  for(const r of store.db.prepare('SELECT id,memoir,kind FROM records ORDER BY rowid').iterate())
    if((scope.has(String(r.memoir))||['review-snapshot','review-snapshot-page'].includes(String(r.kind))&&!byId.has(r.memoir))&&!kept.has(String(r.id)))gone.add(String(r.id));
  const result:RemovalSelection={records:[],events:[],eventUpdates:[],credits:[],history:[],config:[],updates:[],receipts:[],receiptDeletes:[],retainedSnapshots:[...kept],outsideReadInvalidation:true,retiredContexts:[]};
  const retireContexts=new Set<string>();
  const sessions={get:(id:any)=>{const r=byId.get(id);return r?.kind==='session'?r:undefined;}};
  const localWorker=(s:RecordRow|undefined)=>{
    if(!s?.data.task)return false;
    const t=byId.get(s.data.task);
    if(t?.kind!=='task'||t.memoir!==s.memoir||t.actor!==s.actor||s.parent!==t.id||s.data.account!==s.actor||s.data.memoir!==s.memoir)unsupported('session-task');
    return true;
  };
  const owned=(key:any,kind?:string)=>{const r=byId.get(key);if(!r||kind&&r.kind!==kind)unsupported('receipt-target');return scope.has(r!.memoir);};
  const targetGone=(v:any):boolean=>typeof v==='string'&&(scope.has(v)||gone.has(v));
  const prune=(r:RecordRow,data:any)=>result.updates.push({...r,data});
  const affected=new Set<string>();
  const retireSession=(id:any)=>{const s=sessions.get(id);if(s&&!localWorker(s)&&typeof s.data.context==='string')retireContexts.add(s.data.context);};
  // A selected startup opens its own session even when indexes were deferred.
  // These retained identities recover context membership without inverting old
  // bridge hashes or resetting unrelated outside contexts.
  for(const s of records("WHERE kind='session'"))if(scope.has(s.memoir))retireSession(s.id);
  for(const c of store.db.prepare('SELECT session,page FROM credits').iterate())if(gone.has(String(c.page)))affected.add(String(c.session));
  for(const r of records("WHERE kind='read-links'"))if(r.kind==='read-links'&&!localWorker(sessions.get(r.actor))){
    if(!shape(r.data,['links','observed'],['origin','revision'])||r.data.origin!==undefined&&typeof r.data.origin!=='string'||![r.data.links,r.data.observed].every(a=>Array.isArray(a)&&a.every((x:any)=>Array.isArray(x)&&x.length===2&&x.every((y:any)=>typeof y==='string'))))unsupported('read-links');
    // Released 0.2 rows predate origin. Match ordinary readers' fallback to
    // the containing page, never the memoir of the reader who observed it.
    const parent=r.data.origin===undefined?byId.get(r.parent):undefined,origin=r.data.origin??(parent?.kind==='page'?parent.memoir:undefined);
    if(targetGone(origin)||targetGone(r.parent)||[...r.data.links,...r.data.observed].some((x:any)=>targetGone(x[1])))affected.add(r.actor);
  }
  // Source/history-only readers need not have a page credit. Inspect their
  // proven delivery references before any event or reading-state projection.
  for(const r of records("WHERE kind IN ('source-passage','source-credit','inspection-credit')"))
    if(targetGone(r.parent)||targetGone(r.data.source))retireSession(r.actor);
  for(const id of affected)retireSession(id);
  for(const r of records()){
    if(!removalKinds.has(r.kind))unsupported(`record-kind:${r.kind}`);
    if(unitOnlyKinds.has(r.kind))unsupported(`unit-record-needs-v04-lifecycle:${r.kind}`);
    if(!object(r.data))unsupported(`record-data:${r.kind}`);
    if(r.kind==='dogfood-session'&&gone.has(r.parent)){gone.add(r.id);continue;}
    if(['context-id','delegated-proof','read-day','effect-tombstone'].includes(r.kind)&&Object.keys(r.data).length)unsupported(r.kind);
    if(r.kind==='resource'&&!shape(r.data,['available'],['providerRetry','recentFailures','answers','answersUntil']))unsupported(r.kind);
    if(r.kind==='session')localWorker(r);
    if(r.kind==='client-pending'&&(scope.has(r.memoir)||byId.get(r.data.key)?.data.contentMemoirs?.some((m:string)=>scope.has(m))))fail('removal_pending_request');
    validateRemovalRow(r,byId);
    if(gone.has(r.id))continue;
    const global=new Set(['effect-tombstone','context-id','delegated-proof','handle','external-reading-group','dogfood-session','dogfood-context','developer-feedback','feedback-delivery','resource','availability-recovery']);
    if(r.kind==='incident'&&r.data.scope==='instance'&&r.data.availability!==undefined)global.add('incident');
    if(!r.memoir&&!global.has(r.kind)||r.memoir&&byId.get(r.memoir)?.kind!=='memoir'&&!['review-snapshot','review-snapshot-page'].includes(r.kind))unsupported('record-owner');
    const s=sessions.get(r.actor),worker=localWorker(s),d=r.data;
    // Submitted feedback has its own deliberately selected audience.
    if(['developer-feedback','feedback-delivery','dogfood-context'].includes(r.kind))continue;
    // Global recovery records are private administrator evidence, not a memoir's
    // content. Preserve their original IDs and evidence even after a selected
    // incident is removed; never project another memoir's repair testimony.
    if(r.kind==='availability-recovery')continue;
    if(r.kind==='client-call'){
      if(!shape(d,['signature'],['packet','command','context','contentMemoirs','acknowledged','resultRemoved'])||typeof d.signature!=='string')unsupported('client-call');
      if(d.resultRemoved===true)continue;
      if(!strings(d.contentMemoirs)||typeof d.command!=='string'||!d.packet)unsupported('legacy-client-call');
      if(d.contentMemoirs.some((m:string)=>scope.has(m))){
        if(d.acknowledged!==true||pendingKeys.has(r.id))fail('removal_pending_request');
        if(typeof d.context==='string')retireContexts.add(d.context);
        prune(r,{signature:d.signature,resultRemoved:true});
      }
    } else if(r.kind==='client-pending'){
      if(!shape(d,['requestId','key'])||!byId.has(d.key))unsupported('client-pending');
    } else if(r.kind==='client-page-reference'){
      // Retired runtime metadata: preserve removal closure, never read-name semantics.
      if(!shape(d,['memoir','page']))unsupported(r.kind);
      if(targetGone(d.memoir)||targetGone(d.page))gone.add(r.id);
    } else if(r.kind==='remote-reader'&&targetGone(d.preparationTarget)){const {preparationTarget,...rest}=d;prune(r,rest);
    } else if(r.kind==='external-reading-group'){
      if(!shape(d,['context','sessions'])||!strings(d.sessions))unsupported(r.kind);
      const members=d.sessions.filter((id:string)=>!gone.has(id));
      if(members.length!==d.sessions.length){if(members.length)prune(r,{...d,sessions:members});else gone.add(r.id);}
    } else if(r.kind==='handle'){
      if(Object.keys(d).length)unsupported(r.kind);if(targetGone(r.parent))gone.add(r.id);
    } else if(r.kind==='read-links'&&!worker&&affected.has(r.actor)){
      // Historical renderings can name the removed memoir through a surviving page.
      // Invalidate incidental parsing/reading state, never the authored page.
      gone.add(r.id);
    } else if(['source-passage','source-credit','inspection-credit'].includes(r.kind)&&!worker&&(targetGone(r.parent)||targetGone(d.source)))gone.add(r.id);
    else if(r.kind==='grant'&&targetGone(d.target))gone.add(r.id);
    else if(['reading-binding','reading-reservation'].includes(r.kind)&&targetGone(d.memoir??d.target)){
      // Authored aliases are independent surviving navigation; allocator-only labels are not.
      let deliberate=false;for(const p of records("WHERE memoir=? AND kind='foreign-door-alias'",r.memoir))if(p.data.memoir===d.memoir||p.data.memoir===d.target){deliberate=true;break;}
      if(!deliberate)gone.add(r.id);
    } else if(r.kind==='teaching-update'){prune(r,removalTeachingProjection(r,byId));
    } else if(r.kind==='ownership-recovery'){
      if(r.state!=='finished')fail('removal_ownership_recovery');
      if(d.removedByMemoirAdministration===true){if(!shape(d,['removedByMemoirAdministration','review','at']))unsupported(r.kind);}
      else{if(!shape(d,['input','review','reason','assertions','evidence','updates','at'])||typeof d.review!=='string'||! /^[a-f0-9]{64}$/.test(d.review)||typeof d.at!=='string'||!Number.isFinite(Date.parse(d.at)))unsupported(r.kind);prune(r,{removedByMemoirAdministration:true,review:d.review,at:d.at});}
    }
    else if(['draft','draft-base','draft-edits','retire-draft','reparented','reorganization','freeze','review'].includes(r.kind)&&!['published','finished','retired','released','abandoned'].includes(r.state)){
      // A live writer may have prepared or frozen a selected page. Require normal closure.
      const refers=(v:any):boolean=>typeof v==='string'?targetGone(v):Array.isArray(v)?v.some(refers):object(v)?Object.values(v).some(refers):false;
      if(refers(d))fail('removal_surviving_writing');
    }
  }
  const reads=new Set(['page_delivered','history_delivered','source_read','source_part_read','source_passage_read']);
  const workerOnly=new Set(['published_base_delivered','draft_delivered','review_page_delivered','stage_delivered','stage_part_delivered','publication_part_read','batch_read']);
  for(const raw of store.db.prepare('SELECT * FROM events ORDER BY seq').iterate()){
    const d=resolveJson(store.db,raw),s=sessions.get(String(raw.subject))??sessions.get(d.session),t=byId.get(String(raw.subject));
    // Reuse this streamed, resolved event: source is not globally SQL-inline.
    if(reads.has(String(raw.type))&&(targetGone(d.page)||targetGone(d.source)))retireSession(s?.id);
    if(scope.has(String(raw.memoir))){result.events.push(Number(raw.seq));continue;}
    const notice=byId.get(d.task);
    if(localWorker(s)||t?.kind==='task'&&t.memoir===raw.memoir||notice?.kind==='task'&&notice.memoir===raw.memoir)continue;
    if(raw.type==='system_updated'){
      const record=byId.get(String(raw.subject));if(record?.kind!=='teaching-update')unsupported('teaching-event');
      const event={...record!,data:d},projected=removalTeachingProjection(event,byId);
      // The shipped report-name migration left system records unchanged but
      // renamed these two references in events. Keep each original ID list.
      const renamed={...record!.data,changedPages:record!.data.changedPages.map(reportReference)};
      if(JSON.stringify(record!.data)!==JSON.stringify(d)&&JSON.stringify(renamed)!==JSON.stringify(d))unsupported('teaching-event');
      result.eventUpdates.push({seq:Number(raw.seq),data:projected});continue;
    }
    if(raw.type==='availability_stopped'){
      const incident=byId.get(String(raw.subject));
      if(!shape(d,['state','scope','code','origin'])||incident?.kind!=='incident'||incident.memoir!==raw.memoir||
        raw.actor!=='host'||raw.audience!=='private'||d.state!==incident.data.availability||d.scope!==incident.data.scope||
        d.code!==incident.data.code||d.origin!==incident.data.origin)unsupported('availability-event');
      continue;
    }
    if(raw.type==='availability_recovered'){
      const recovery=byId.get(String(raw.subject));
      if(!shape(d,['incidents','review'])||recovery?.kind!=='availability-recovery'||raw.memoir!==recovery.memoir||
        raw.actor!=='host'||raw.audience!=='private'||d.review!==recovery.data.review||
        JSON.stringify(d.incidents)!==JSON.stringify(recovery.data.incidents))unsupported('availability-recovery-event');
      continue;
    }
    if(workerOnly.has(String(raw.type)))unsupported(`taskless-event:${raw.type}`);
    if(reads.has(String(raw.type))){
      const keys:Record<string,[string[],string[]]>= {
        page_delivered:[['session','page','revision','markdown'],[]],
        history_delivered:[['session','status','snapshot','revision','page','title','contentRevision','pageStatus','publication','origin','historical','markdown','references','currentReadingCredit'],[]],
        source_read:[['source','data'],[]],
        source_part_read:[['source','version','offset','totalCharacters','text','nextOffset','complete','firstUnreadOffset','offsetUnits','format'],[]],
        source_passage_read:[['source','version','offset','end','receipt','citableHere','text','totalCharacters','nextOffset','partial','passagesCoverSource','fullSourceCredit'],['sourceDetails','description','captured','origin','contentSha256','contentUtf8Bytes','offsetUnits','format']],
      };
      const spec=keys[String(raw.type)];if(!s||!shape(d,spec[0],spec[1])||d.page!==undefined&&byId.get(d.page)?.kind!=='page'||d.source!==undefined&&byId.get(d.source)?.kind!=='source')unsupported('read-event');
      if(s&&affected.has(s.id)||targetGone(d.page)||targetGone(d.source))result.events.push(Number(raw.seq));continue;}
    if(raw.type==='idle_time'){
      const account=byId.get(String(raw.actor)),personal=d.scope==='account';
      if(!shape(d,['scope','minutes'])||!['account','memoir'].includes(d.scope)||
        !(personal&&d.minutes==='default')&&(!Number.isSafeInteger(d.minutes)||d.minutes<1||d.minutes>10080)||
        account?.kind!=='account'||account.memoir!==raw.memoir||
        (personal?raw.subject!==raw.actor||raw.audience!=='private':raw.subject!==raw.memoir||raw.audience!=='memoir'||account.data.owner!==true))unsupported('idle-time-event');
      continue;
    }
    // Retained events from before idle sending became automatic.
    if(raw.type==='saving_mode'){
      const account=byId.get(String(raw.actor)),reset=d.scope==='account'&&d.mode==='default';
      if(!shape(d,reset?['scope','mode']:['mode','idleMinutes'],reset?[]:['scope'])||
        !reset&&(!['auto','confirm'].includes(d.mode)||!Number.isSafeInteger(d.idleMinutes)||d.idleMinutes<1||d.idleMinutes>10080)||
        d.scope!==undefined&&d.scope!=='account'||account?.kind!=='account'||account.memoir!==raw.memoir||
        (d.scope==='account'?raw.subject!==raw.actor:raw.subject!==raw.memoir||account.data.owner!==true))unsupported('saving-mode-event');
      continue;
    }
    if(raw.type==='scribe_queued'){
      const launch=byId.get(d.launch);
      if(!shape(d,['launch','role','assignment','required','sources'],['memory'])||d.launch!==raw.subject||
        launch?.kind!=='scribe-launch'||launch.memoir!==raw.memoir||launch.actor!==raw.actor||raw.audience!=='memoir'||
        !['report','reorganization'].includes(d.role)||typeof d.assignment!=='string'||!d.assignment.trim()||
        !strings(d.required)||!strings(d.sources)||d.memory!==undefined&&d.memory!==null)unsupported('scribe-queued-event');
      // This is the owner's deliberate destination assignment, not an
      // incidental read of another memoir. Its surviving audience keeps it.
      continue;
    }
    const eventKeys:Record<string,string[]>= {founded:['manager','guidance','writing'],funded:['amount'],credential_replaced:[],credential_adopted:['revoked'],credential_revoked:['revoked'],session_started:['session','role','context','entry'],source_admitted:['description','content'],batch_sent:['batch','kind','items','sources','held'],batch_held:['held','items','refusal'],held_sent:['held','batches'],held_discarded:['held'],message_delivered:['message','kind','recipient'],message_done:['message'],onboarding_offers:['offers'],system_delivery_acknowledged:['session','page','revision','presentation'],test_feedback:['id','session','role','text'],ownership_recovery_reviewed:['record','review'],ownership_cleared:['record']};
    const allowed=eventKeys[String(raw.type)];if(!allowed||!shape(d,[],allowed))unsupported('event-shape');
    if(raw.type==='source_admitted'&&(byId.get(String(raw.subject))?.kind!=='source'||!byId.has(String(raw.actor))))unsupported('source-admission');
  }
  const sessionHashes=new Map<string,string>();for(const r of store.db.prepare("SELECT id,json_extract(data,'$.tokenHash') AS hash FROM records WHERE kind='session'").iterate())sessionHashes.set(String(r.hash),String(r.id));
  for(const raw of store.db.prepare('SELECT * FROM receipts ORDER BY rowid').iterate()){
    const actor=String(raw.actor),key=String(raw.key),input=resolveJson(store.db,raw,'input'),output=resolveJson(store.db,raw,'output');
    if(JSON.stringify(input)===JSON.stringify(removedEffect)){if(JSON.stringify(output)!==JSON.stringify(removedEffect))unsupported('effect-tombstone');continue;}
    const s=sessions.get(actor)??(actor.startsWith('instruction-delivery:')?sessions.get(sessionHashes.get(actor.slice(21))):undefined),r=byId.get(actor);
    if(s){
      if(scope.has(s.memoir)){result.receiptDeletes.push([actor,key]);continue;}
      if(localWorker(s))continue;
      if(Array.isArray(input)&&input[0]==='startup'&&affected.has(s.id))result.receipts.push({actor,key,input:removedEffect,output:removedEffect});
      continue;
    }
    if(r?.kind==='runner'){if(scope.has(r.memoir))result.receiptDeletes.push([actor,key]);continue;}
    if(actor.startsWith('names:')){
      const names=nameReceipt(input,output);
      if(names.context!==undefined&&names.names.some(([,r])=>scope.has(r.memoir)))retireContexts.add(names.context);
      // Names reserve identity, not access. Keep legacy and current mappings
      // exact so a rebuilt bridge cannot reuse a removed destination's name.
      continue;
    }
    if(actor.startsWith('startup:')){
      startupReceipt(input,output);
      let known=false,selected=false;
      for(const r of store.db.prepare('SELECT input,output,refs FROM receipts WHERE actor=?').iterate('names:'+actor.slice(8))){
        const names=nameReceipt(resolveJson(store.db,r,'input'),resolveJson(store.db,r,'output'));
        known||=names.context!==undefined;
        selected||=names.names.some(([,route])=>scope.has(route.memoir));
      }
      // Before names/context provenance was recorded, even a system-only
      // startup could contain the removed memoir's inbox or saving notices.
      // The approved legacy policy retires this derived cache, never admitted
      // effects or knowledge, when attribution cannot be recovered.
      if(!known||selected)result.receipts.push({actor,key,input:removedEffect,output:removedEffect});continue;
    }
    if(!Array.isArray(input))unsupported('receipt-actor');
    let selected=false;
    // Founding before writing guidance (#790) returned these same identities
    // without writing. The migration deliberately retains that effect output.
    if(actor==='admin'&&input[0]==='found'&&input.length===2&&shape(output,['memoir','manager','guidance','index'],['writing']))selected=owned(output.memoir,'memoir');
    else if(actor==='admin'&&key.startsWith('local-create:')&&input[0]==='create'&&input.length===2&&typeof input[1]==='string'&&/^[a-f0-9]{64}$/.test(input[1])&&validateCreationReceipt(output))selected=owned(output.memoir,'memoir');
    else if(actor==='admin'&&key.startsWith('local-access:')&&input[0]==='access'&&input.length===2&&typeof input[1]==='string'&&/^[a-f0-9]{64}$/.test(input[1])&&validateAccessReceipt(output)){
      selected=owned(output.memoir,'memoir');if(byId.get(output.account)?.kind!=='account'||byId.get(output.account)?.memoir!==output.memoir)unsupported('receipt-result');
    }
    else if(actor==='admin'&&input[0]==='fund'&&input.length===3&&Number.isSafeInteger(input[2])&&input[2]>=0&&shape(output,['balance'])&&Number.isSafeInteger(output.balance))selected=owned(input[1],'memoir');
    else if(actor==='dispatcher'&&input[0]==='batch'&&input.length===3&&Number.isSafeInteger(input[2])&&input[2]>=0&&shape(output,['task','status']))selected=owned(input[1],'batch');
    else if(['dated-dispatcher','size-dispatcher','manager-dispatcher','launch-dispatcher'].includes(actor)&&['dated-review','automatic','manager','launch'].includes(input[0]))selected=owned(input[1],'memoir');
    else if(actor==='runner'&&input[0]==='start'&&input.length===3)selected=owned(input[1],'task');
    else if(actor==='host-recovery'&&['settleStreamFault','settleFailure','settleFailureReplies','stopTaskAfterReview','repairTask'].includes(input[0]))selected=owned(input[0]==='repairTask'?input[1]?.task:input[1],'task');
    else unsupported('receipt-actor');
    if(output?.task!==undefined&&output.task!==null){const t=byId.get(output.task);if(t?.kind!=='task')unsupported('receipt-result');}
    if(selected)result.receipts.push({actor,key,input:removedEffect,output:removedEffect});
  }
  for(const r of store.db.prepare('SELECT * FROM config').iterate()){
    const key=String(r.key);
    if(key==='schema'){if(r.value!=='3')unsupported('schema');continue;}
    if(key==='report-names'){if(r.value!=='1')unsupported('report-names');continue;}
    if(['page-names','writing-guidance','content-packs'].includes(key)){
      let v:any;try{v=JSON.parse(String(r.value));}catch{unsupported('config-shape');}
      const date=(x:any)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
      const numbers=(x:any,keys:string[])=>shape(x,keys)&&Object.values(x).every(n=>Number.isSafeInteger(n)&&Number(n)>=0);
      if(key==='writing-guidance'&&shape(v,['at','founded'])&&date(v.at)&&strings(v.founded)&&v.founded.every((id:string)=>/^[a-z_0-9:-]+$/.test(id)))continue;
      if(key==='page-names'&&shape(v,['at','memoirs'])&&date(v.at)&&object(v.memoirs)&&Object.entries(v.memoirs).every(([id,c])=>/^[a-z_0-9:-]+$/.test(id)&&numbers(c,['renamed','retitled','linksRewritten','pagesRelinked','drafts'])))continue;
      if(key==='content-packs'&&shape(v,['cutoff','at','days','sweep'],['deferredSince'])&&date(v.at)&&date(v.cutoff)&&Number.isSafeInteger(v.days)&&['done','deferred'].includes(v.sweep)&&(v.deferredSince===undefined||date(v.deferredSince)))continue;
      unsupported('config-shape');
    }
    if(key.startsWith('usage-since:')){if(!Number.isFinite(Date.parse(String(r.value))))unsupported('usage-since');if(scope.has(key.slice(12)))result.config.push(key);continue;}
    if(key.startsWith('restore-')){
      let v:any;try{v=JSON.parse(String(r.value));}catch{unsupported('restore-config');}
      const date=(x:any)=>typeof x==='string'&&Number.isFinite(Date.parse(x)),hash=(x:any)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
      const loss=(x:any)=>shape(x,['run','task','session'])&&Object.values(x).every(id=>typeof id==='string'&&/^[a-z_-]+[a-f0-9]{24,64}$/.test(id));
      if(key.startsWith('restore-prior-hold:')&&shape(v,['checksum','restored'])&&hash(v.checksum)&&date(v.restored))continue;
      if(key.startsWith('restore-authorization:')&&shape(v,['checksum','restored','at','sourceStopped','recoveryReviewed','expectedLoss'])&&hash(v.checksum)&&date(v.restored)&&date(v.at)&&v.sourceStopped===true&&v.recoveryReviewed===true&&Array.isArray(v.expectedLoss)&&v.expectedLoss.every(loss))continue;
      if(key.startsWith('restore-durable-loss:')&&shape(v,['run','task','session','restoreAuthorization'])&&loss({run:v.run,task:v.task,session:v.session})&&typeof v.restoreAuthorization==='string'&&/^restore-authorization:restore_[a-f0-9]+$/.test(v.restoreAuthorization)){if(owned(v.run,'runner'))result.config.push(key);continue;}
      unsupported('restore-config');
    }
    // Restore diagnostic strings and unknown future config require explicit support.
    unsupported(`config:${key.split(':')[0]}`);
  }
  for(const r of store.db.prepare('SELECT * FROM credits').iterate())if(gone.has(String(r.session))||gone.has(String(r.page))){
    result.credits.push([String(r.session),String(r.page)]);const s=sessions.get(String(r.session));if(s&&!localWorker(s)&&!scope.has(s.memoir)&&typeof s.data.context==='string')retireContexts.add(s.data.context);
  }
  const retiredSurvivors=new Set<string>();
  for(const s of records("WHERE kind='session'"))if(!scope.has(s.memoir)&&!localWorker(s)&&retireContexts.has(s.data.context)){
    for(const r of records("WHERE kind='unsent_items' AND parent=?",s.id))if(r.data.items?.length||r.data.sources?.length)fail('removal_surviving_unsent');
    const {remoteHandleScope,...retiredData}=s.data;prune(s,retiredData);result.updates[result.updates.length-1].state='retired';
    const credential=byId.get(s.data.tokenHash);if(credential){prune(credential,credential.data);result.updates[result.updates.length-1].state='revoked';}
    retiredSurvivors.add(s.data.context);
  }
  result.retiredContexts=[...retiredSurvivors];
  for(const r of store.db.prepare('SELECT * FROM history_order').iterate())if(gone.has(String(r.revision))||scope.has(String(r.memoir)))result.history.push(Number(r.seq));
  result.records=[...gone].sort();return result;
}
