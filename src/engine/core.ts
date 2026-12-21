import {editorialView,type EditorialQuery} from '../account-editorial.ts';
import {mayReadReportSource,selectReportExcerpt,publishReportSources} from '../report-evidence.ts';
import {ReviewDelivery,reviewParagraphCounts} from './review-delivery.ts';
import {checkOutwardReferences} from './outward.ts';
import {rebasePassages} from '../passage-rebase.ts';
import {ArchiveReader,archiveName} from '../archive-reader.ts';
import {Companions} from '../companions.ts';
import type {DocumentKind} from '../editorial-rule-document.ts';
import {requireAvailable,requireProcessing,recordUnexpectedFailure,migrateAvailability,integrityFailure,memoirAvailability} from '../availability.ts';
import type {CommandContract} from '../command-contract.ts';
import {optionalDoor,foreignReferenceId,validForeignReference,type DeliveredDoor} from '../foreign-references.ts';
import {checkDelegatedPrincipal,type DelegatedPrincipal} from '../delegated-read-auth.ts';
import {readingReach,readingBindings,readingBindingView,readingGrantEvidence,reservedReadingNames} from '../reading-access.ts';
import {inbox} from '../inbox.ts';
import {systemDelivery,validSystemDelivery,validSharedTeaching,type SharedTeaching,type TeachingView,type SystemDelivery} from '../system-delivery.ts';
import {maintenanceBlocker,type MaintenanceWait} from '../maintenance-wait.ts';
import {systemCorpus,readerContexts,readerContext,readersNote,ownerApplicability,systemBody,type SystemPage} from '../system.ts';
import {wikiLinks,replaceWikiLinks,retiredLink,retiredName} from '../wiki-links.ts';
import {exportSnapshot} from '../export-snapshot.ts';
import {currentPagesSnapshot} from '../current-pages.ts';
import {readingHistory,type ReadingHistoryQuery} from '../reading-history.ts';
import {readingSample} from '../reading-sample.ts';
import type {ReadingAudience,ReadingScope} from '../readership.ts';
import {structure,pageView,structureReadActivity,type StructureQuery} from '../browsing.ts';
import {SemanticSearch,wordSearch,type SearchResult} from '../semantic-search.ts';
import {createEmbeddings,loadSearchConfig,type EmbeddingProvider} from '../embeddings.ts';
import {SearchIndexer} from '../search-indexing.ts';
import {datedTags,reviewChanges,publishReviews} from '../dated-reviews.ts';
import {nameMemoirs} from '../memoir-names.ts';
import type {AdmissionRefusal} from '../context.ts';
import {recordRead,recordEdit} from '../usage.ts';
import {editorHealth,type HealthOptions} from '../editor-inspection.ts';
import {History} from '../history.ts';
import {addedCitations,citationRemovals,deliveredWarnings} from '../citation-preservation.ts';
import {WriterInspection,type WriterPagePlan} from './writer-inspection.ts';
import {writerChanges,type WriterChange} from '../writer-changes.ts';
import {paragraphChanges,paragraphCounts,changedParagraphsLimit,requestedParagraphsLimit,type ParagraphChanges,type ParagraphCounts} from '../paragraph-diff.ts';
import {Store,row,id,digest,fail,MemoirError,PublishedIntegrityError,type RecordRow} from '../store.ts';
import {resolveHandle,handleFor} from '../handles.ts';
import {storeSnapshot} from '../review-snapshots.ts';
import {NEW_PAGE_LIMIT,NEW_PAGE_RULE,CITED_MORE_SAVED,CITED_MORE_SAVED_RETIRING,CITED_MORE_RULE,CITED_MORE_DUPLICATE,CITED_MORE_SHOWN,STAGE_PAGE_UNAVAILABLE} from '../refusals.ts';
import {parsePage,validateNarrative,narrativeOpening,NARRATIVE_MINIMUM,pageName,renderPage,applyPassageEdits,stripDefinitions,citations,storedCitations,deliveredCitations,proseLength,contentRevision,sameText,refreshLinkNames,linkPassages,type Page} from '../pages.ts';
import {Contexts} from './contexts.ts';
import {Branch,PageGraph} from './page-graph.ts';
import {Tasks} from './tasks.ts';
import {ExecutionFunding} from './funding.ts';
import {Editor} from './editor.ts';
import {UnsentItems} from './unsent.ts';
import {Batches} from './batches.ts';
import {WorkQueue} from './work.ts';
import type {RemoteWorkerReads} from '../remote-worker-client.ts';
import {assertNoRemovalMaintenance} from '../removal-maintenance.ts';
import {refuseRetiredExperimentStore} from '../retired-experiments.ts';
import {resolveJson} from '../content.ts';
import {presentResult,readerNames} from '../presentation.ts';
export {installedReaders,installedViews} from '../system.ts';
/** Native actors only. Legacy evidence is read through the separate archive. */
export type Role = 'external'|'report'|'editor'|'reviewer';
export function requireExecutableRole(role:unknown):asserts role is Role {
  if(typeof role!=='string'||!['external','report','editor','reviewer'].includes(role))fail('retired_actor',{role,message:'This historical actor is not executable. Preserve its records; continue current work through session reports or direct editorial tasks.'});
}
/** Why a page belongs to a review's context: the writer drafted or read it,
 * it is the canonical parent or a required page of `of`, it links to the
 * writer's drafted `of` (incoming), or that draft links to it (outgoing). */
interface WriterPageView {
  id:string; title?:string; revision?:string; proseCharacters:number; proseLimit?:number;
  unchangedSince?:string; paragraphs?:ParagraphCounts; sincePreviousReview?:string|ParagraphChanges;
  markdown?:string; changes?:WriterChange[]; baseline?:string; fromReview?:string; fromDraft?:boolean; inspectionRequired?:boolean; reason?:string; openAs?:string;
}

type DependencyReason = {relation:'drafted'|'read'|'parent'|'required'|'incoming link'|'outgoing link';of?:string};
/** One continuous AI context: an outside host's context ID or an internal
 * task session. Reading credit, drafts and receipts belong to it. */
export interface Context { account:string; memoir:string; role:Role; task:string|null; context:string; tokenHash:string; entry:string; closedWriting:boolean;
  accountCredentialHash?:string; readingGroup?:string; remoteCredentialHash?:string; delegatedAuthorization?:DelegatedPrincipal; remoteHandleScope?:string; sharedTeaching?:SharedTeaching[]; systemPresentations?:SystemDelivery[]; workerTeaching?:{source:CommandContract;pages:SystemDelivery[]}; }
export interface Task {
  restrictedIntake?:true;
  /** Current coherent publication: independent review is limited to two rounds. */
  publicationReview?:{review:string;round:number};
  /** Private consulted reasoning, never copied into public review/publication evidence. */
  editorialReads?:Record<string,string>;
  editorialRuleReads?:Record<string,string>;
  editorialReview?:{review:string;dependencies:{pages:Record<string,string>;rules:Record<string,string>}};
  assignment:string; role:Role; required:string[];
  /** The sent batch this scribe task answers, assigned once. */
  batch?:string;
  accountingBasis?:string; spent:number; activeSession:string|null;
  scratchpad:string; handoff:string; outcome:string|null; completion:string|null;
  owner:string; resource:string; created:string;
  assignmentSource?:string; stage?:string;
  failure?:{kind:'infrastructure';at:string;record:string};
  datedReview?:string;
  /** Draft namespace explicitly retained by an ordinary same-task handoff. */
  draftOwner?:string;
  /** One object when retained before #765. */
  maintenanceWait?:MaintenanceWait|MaintenanceWait[];
  processingPause?:{task:string;run:string;at:string;scope?:'report';reason:'inference_attention';next:'administrator_review'|'automatic_retry';nextRetryAt?:string;attempt?:number};
  /** Safe halt reason shown with the task and its failure notices. */
  stopCause?:AdmissionRefusal;
}
export type EditorWork={id:string;memoir?:string;kind:'issues'|'size'|'rules'|'message';page?:string;issues?:string[];maximum?:number;fingerprint?:string;considered?:boolean;
  /** The task's own publication that left its size target within the maximum. */
  reduced?:{publication:string;at:string}};
export interface EditorCycle { incoming:string[]; delivered:string[]; from:string; cutoff:string; fromSeq:number; cutoffSeq:number; maintenance:string[]; editorWork?:EditorWork; }
export interface Launch {
  /** Engine-created publication review; never exposed on task-launch tools. */
  stage?:string;
  assignment:string; role:Exclude<Role,'external'>; required?:string[]; batch?:string; parent?:string;
}
export const internal = (role:Role) => role !== 'external';
export const terminal = (state:string) => ['finished','failed','stopped'].includes(state);
export const money = (n:number) => { if (!Number.isSafeInteger(n) || n<0) fail('invalid_amount','Amounts are nonnegative integer microdollars.'); return n; };
/** A memoir name's link-safe slug, as a connection binding defaults to it. */
export const memoirSlug = (name:unknown) => String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
export const nonempty = (s:string) => { if (typeof s!=='string' || !s.trim()) fail('text_required'); return s; };
// Unknown and restricted requests share this answer (Evidence: Access before discovery).
export const requestUnavailable = 'A message opens only to the account that sent or received it. Nothing else matches this ID for you, and Memoir gives the same answer whether it is unknown or restricted. Where a page or record attributes something to this message, keep that attribution as written; it does not become source evidence.';
/** A clamped content slice that never splits a UTF-16 surrogate pair at its edges. */
const wholeUnits = (content:string,start:number,end:number) => {
  start=Math.max(0,start);end=Math.min(content.length,end);
  if(start>0&&/[\uDC00-\uDFFF]/.test(content[start]??''))start++;
  if(end<content.length&&/[\uD800-\uDBFF]/.test(content[end-1]??''))end--;
  return start<end?content.slice(start,end):'';
};
export const sourceContentMetadata = (content:string) => ({contentSha256:digest(content),contentUtf8Bytes:Buffer.byteLength(content,'utf8')});
/** Marks source details omitted because this context received them with an earlier passage. */
const deliveredSourceDetails='delivered earlier in this context; source_locate without quote repeats them';
export class Engine {
  private readonly reviewDelivery:ReviewDelivery;
  private readonly writerInspection:WriterInspection;
  /** Pages decoded and verified by frozen-stage delivery, for scoped work checks. */
  get stagePagesDecoded(){return this.reviewDelivery.pagesDecoded;}
  readonly contexts:Contexts;
  readonly tasks:Tasks;
  readonly funding:ExecutionFunding;
  readonly editor:Editor;
  readonly unsent:UnsentItems;
  readonly batches:Batches;
  readonly work:WorkQueue;
  readonly store:Store & {readonly unit:Readonly<import('../unit-descriptor.ts').UnitDescriptor>};
  // Sources are immutable. Keep at most two small originals to avoid loading,
  // serializing and hashing the same long record for every passage. Access is
  // checked afresh before using this disposable cache; larger sources are uncached.
  private readonly passageSources=new Map<string,{record:RecordRow;metadata:ReturnType<typeof sourceContentMetadata>}>();
  private search?:SemanticSearch;
  private searchInitialized=false;
  private searchFailure=false;
  private indexer?:SearchIndexer;
  private readonly database:string;
  readonly now:()=>string;
  readonly companions=new Companions(this);
  private resourceState?:import('../host-state.ts').HostState;
  private feedbackState?:import('../host-state.ts').HostState;
  private hostUnsubscribe?:()=>void;
  attachResourceState(host:import('../host-state.ts').HostState){this.hostUnsubscribe?.();this.resourceState=host;const changed=()=>{for(const listener of this.resourceListeners)listener();};host.resourceListeners.add(changed);this.hostUnsubscribe=()=>host.resourceListeners.delete(changed);}
  attachFeedbackState(host:import('../host-state.ts').HostState){this.feedbackState=host;}
  get resources(){if(!this.resourceState)fail('host_resources_required');return this.resourceState;}
  get feedbackStore(){if(!this.feedbackState)fail('host_feedback_required');return this.feedbackState;}
  resourceEffect<T>(attempt:string,input:unknown,fn:()=>T):T {
    // Host state commits independently. The attempt receipt makes retries after
    // a unit rollback return the same outcome without counting it twice.
    return this.resources.effect('provider-attempt',`${this.store.unit.memoir}:${attempt}`,input,fn);
  }
  configuredResources(){return [...new Set([...this.internalExecution.values()].map(x=>x.resource))].flatMap(id=>{const resource=this.resource(id);return resource?[resource]:[];});}
  resource(id:string){return this.resourceState?.get(id);}
  /** Availability facts only, for the named resources; no provider diagnostics. */
  pausedResources(ids:string[]):string[] {
    return this.resourceState?.db.prepare("SELECT id FROM records WHERE kind='resource' AND json_extract(data,'$.available')=0 AND id IN (SELECT value FROM json_each(?))").all(JSON.stringify(ids)).map(r=>String(r.id))??[];
  }
  private readonly resourceListeners=new Set<()=>void>();
  readonly resultListeners=new Set<()=>void>();
  readonly workListeners=new Set<(memoir:string)=>void>();
  processingPaused=false;
  /** Explicit private host configuration; unrelated outside credentials never enter it. */
  remoteReads?:RemoteWorkerReads;
  /** Optional host gate before a task starts or calls a model; it throws resource_pause (development pause, D-564). */
  readonly internalExecution=new Map<string,{resource:string;testMode:boolean}>();
  constructor(path:string, now = ()=>new Date().toISOString(),storeOptions:{readOnly?:boolean;unit:import('../unit-descriptor.ts').UnitDescriptor}) {
    if(!storeOptions?.unit)fail('unit_descriptor_required');
    assertNoRemovalMaintenance(path);
    this.database=path;this.store=new Store(path,storeOptions) as Engine['store']; this.now=now;
    this.writerInspection=new WriterInspection(this.store,(s,p,r)=>this.writerMarkdown(s,p,r));
    this.reviewDelivery=new ReviewDelivery({store:this.store,now:this.now,
      allowed:(s,memoir)=>this.allowed(s,memoir),preparation:(s,page,graph)=>this.preparation(s,page,graph),reasons:(missing,pages)=>this.preparationReasons(missing,pages),
      readTarget:(s,page,graph)=>this.readTarget(s,page,graph),pageSpelling:(memoir,page,graph)=>this.pageSpelling(memoir,page,graph),
      render:(s,p,graph)=>this.renderPage(s,this.linkSpelling(s,p),false,graph),rememberLinks:(s,p,graph)=>this.rememberReadLinks(s,p,false,graph),
      rules:value=>this.companions.delivery(value),event:(...args)=>this.event(...args)});
    try{refuseRetiredExperimentStore(this.store);}catch(error){this.store.close();throw error;}
    if(!storeOptions.readOnly)migrateAvailability(this.store,this.now());
    this.contexts=new Contexts(this);this.funding=new ExecutionFunding(this);this.tasks=new Tasks(this);this.editor=new Editor(this);this.unsent=new UnsentItems(this);this.batches=new Batches(this);this.work=new WorkQueue(this);
    let recordingFailure=false;
    this.store.onTransactionError=error=>{
      if(recordingFailure)return;recordingFailure=true;
      try{if(error instanceof PublishedIntegrityError)this.tripIntegrity(error.memoir,error.evidence);
        else if(integrityFailure(error))recordUnexpectedFailure(this.store,'transaction',this.now());
      }finally{recordingFailure=false;}
    };
    if(this.store.db.prepare("SELECT value FROM config WHERE key='restore-hold'").get()) {
      this.store.close();fail('restore_held','Restored instance requires private host review before opening. See docs/backup.md.');
    }
    if(!storeOptions.readOnly){
      try{this.unsent.migrateSavingModes();}catch(error){this.store.close();throw error;}
    }
  }
  private foreignValidation?:{session:string;fingerprint:string;references:Set<string>;observations:Record<string,string>;current:()=>void};
  /** Capture only local candidate state; network observations never enter PageGraph. */
  foreignPlan(token:string) {
    return this.foreignPlanFor(this.session(token));
  }
  private foreignPlanFor(s:RecordRow<Context>) {
    const owner=this.draftOwner(s),drafts=this.store.list<Page>('draft',{actor:owner,state:'active'}),references=new Set<string>();
    for(const d of drafts){
      const occurrences=(p:Page|undefined)=>p?[...p.links.map(l=>({...l,relation:'link'})),...p.requires.map(target=>({target,door:true,relation:'recommendation'}))]:[];
      const retained=new Map<string,number>();
      for(const l of occurrences(this.store.get<Page>(d.parent)?.data)){const k=JSON.stringify(l);retained.set(k,(retained.get(k)??0)+1);}
      for(const l of occurrences(d.data)){const ref=optionalDoor(this.store,s.memoir,l.target);if(!ref)continue;
        const k=JSON.stringify(l),count=retained.get(k)??0;if(count)retained.set(k,count-1);
        if(!count||this.store.get(`${s.id}:foreign-read:${ref.canonical}`))references.add(l.target);
      }
    }
    const fingerprint=digest(JSON.stringify([s,drafts,this.store.list('retire-draft',{actor:owner,state:'active'}),
      drafts.flatMap(d=>[...d.data.links.map(l=>l.target),...d.data.requires].map(target=>optionalDoor(this.store,s.memoir,target)?.retainedRecord)),this.store.list('review',{actor:this.structuralWriter(s)?owner:s.id,state:'active'})]));
    return {session:s.id,fingerprint,references:[...references]};
  }
  withForeignValidation<T>(token:string,plan:ReturnType<Engine['foreignPlan']>,observations:Record<string,string>,current:()=>void,fn:()=>T):T {
    if(this.foreignValidation||JSON.stringify(this.foreignPlan(token))!==JSON.stringify(plan))fail('stale_foreign_validation');
    this.foreignValidation={session:plan.session,fingerprint:plan.fingerprint,references:new Set(plan.references),observations,current};
    try{return fn();}finally{this.foreignValidation=undefined;}
  }
  private requireForeignValidation(s:RecordRow<Context>) {
    const plan=this.foreignPlanFor(s);if(!plan.references.length)return;
    this.foreignValidation?.current();
    if(!this.foreignValidation||this.foreignValidation.session!==s.id||this.foreignValidation.fingerprint!==plan.fingerprint||
      plan.references.some(id=>!this.foreignValidation!.references.has(id)))fail('foreign_validation_required','Open the foreign target with its preparation, then review and publish through the worker tools.');
  }
  /** Exact source presentation, checked without adding any reading credit. */
  remotePresentation(token:string,page:string){const s=this.session(token);this.preparation(s,page);return digest(this.readMarkdown(s,this.page(page)));}
  /** Foreign names received by this actual worker context, never global name lookup. */
  foreignTarget(token:string,spelling:string){return this.foreignObservation(this.session(token),spelling);}
  /** An observed name identifies a memoir, never a remembered page lookup. */
  foreignMemoir(token:string,name:string){
    const s=this.session(token),memoirs=new Set<string>();
    for(const r of this.store.list('read-links',{actor:s.id})){
      const origin=r.data.origin??this.store.get(r.parent)?.memoir;
      for(const [spelling,target] of r.data.observed??[])if(spelling.startsWith(name+':')){
        const ref=origin&&optionalDoor(this.store,origin,target);if(ref)memoirs.add(ref.data.memoir);
      }
    }
    for(const r of this.store.list('foreign-door-observed',{actor:s.id}))if(r.data.spelling.startsWith(name+':'))memoirs.add(r.data.memoir);
    for(const r of this.store.list('foreign-observed',{actor:s.id}))if(r.data.spelling.startsWith(name+':')){
      const ref=optionalDoor(this.store,s.memoir,r.data.reference);if(ref)memoirs.add(ref.data.memoir);
    }
    if(memoirs.size>1)fail('foreign_route_changed');return [...memoirs][0];
  }
  /** Only an observed door in the assigned memoir can seed root discovery. */
  localForeignDoor(token:string,memoirName:string,memoir:string){
    const s=this.session(token);
    return this.store.list('read-links',{actor:s.id}).some(r=>{
      const containing=this.store.get<Page>(r.parent),origin=r.data.origin??(containing?.kind==='page'?containing.memoir:undefined);
      return origin===s.memoir&&(r.data.observed??[]).some(([name,target]:[string,string])=>{
        const ref=name.startsWith(memoirName+':')?optionalDoor(this.store,s.memoir,target):undefined;
        return ref?.data.memoir===memoir;
      });
    });
  }
  private foreignObserved(s:RecordRow<Context>,spelling:string){
    const current=this.store.get(`${s.id}:foreign:${digest(spelling)}`);
    if(current){const ref=optionalDoor(this.store,s.memoir,current.data.reference);if(ref)return ref;}
    const observed=this.foreignObservation(s,spelling);if(!observed)return;
    if(!observed.reference)fail('foreign_read_required','Open this foreign target through the assigned memoir’s own route before authoring a door.');
    return observed.reference;
  }
  private foreignObservation(s:RecordRow<Context>,spelling:string){
    const targets:import('../foreign-references.ts').OptionalDoor[]=[];
    for(const r of this.store.list('read-links',{actor:s.id})){const containing=this.store.get<Page>(r.parent),origin=r.data.origin??(containing?.kind==='page'?containing.memoir:undefined);if(!origin)continue;
      for(const [name,target] of r.data.observed??[])if(name===spelling){const ref=optionalDoor(this.store,origin,target);if(ref)targets.push(ref);}}
    for(const r of this.store.list('foreign-observed',{actor:s.id}))if(r.data.spelling===spelling){const ref=optionalDoor(this.store,s.memoir,r.data.reference);if(ref)targets.push(ref);}
    const identities=new Map<string,{data:{memoir:string;page:string};reference?:import('../foreign-references.ts').OptionalDoor}>();
    // Navigation tuples preserve exact delivered spellings, including aliases
    // that are not valid local route names. They are neither pages nor reads.
    for(const r of this.store.list('foreign-door-observed',{actor:s.id}))if(r.memoir===s.memoir&&r.data.spelling===spelling)
      identities.set(JSON.stringify([r.data.memoir,r.data.page]),{data:{memoir:r.data.memoir,page:r.data.page}});
    for(const record of targets){
      const own=optionalDoor(this.store,s.memoir,foreignReferenceId(s.memoir,record.data.memoir,record.data.page));
      const reference=own&&this.store.get(`${s.id}:foreign-read:${own.canonical}`)?own:record;
      identities.set(JSON.stringify([record.data.memoir,record.data.page]),{data:reference.data,reference});
    }
    if(identities.size>1)fail('link_ambiguous','This spelling was delivered for different foreign pages. Read the current named target before authoring a new door.');
    const observed=[...identities.values()][0];
    if(observed&&!observed.reference){const own=optionalDoor(this.store,s.memoir,foreignReferenceId(s.memoir,observed.data.memoir,observed.data.page));
      if(own&&this.store.get(`${s.id}:foreign-read:${own.canonical}`))observed.reference=own;}
    return observed;
  }
  private deliveredDoors(s:RecordRow<Context>,p:Page):DeliveredDoor[]{
    const visible=s.data.role==='external'?stripDefinitions(p.body,true):p.body;
    return [...this.recommendationBindings(p,s).flatMap(([spelling,target])=>{const r=optionalDoor(this.store,p.memoir,target);return r?[{spelling,memoir:r.data.memoir,page:r.data.page}]:[];}),...wikiLinks(p.body,p.links.length).flatMap(m=>{if(visible.slice(m.index,m.index+m[0].length)!==m[0])return [];const l=p.links[m.binding],r=l?.door&&optionalDoor(this.store,p.memoir,l.target);
      if(r)return [{spelling:m[2],memoir:r.data.memoir,page:r.data.page}];
      const native=l?.door?this.store.get<Page>(l.target):undefined;
      return native?.kind==='page'&&native.state==='active'&&native.memoir!==p.memoir&&this.allowed(s,native.memoir)&&this.memoir(native.memoir).data.kind==='ordinary'
        ?[{spelling:m[2],memoir:native.memoir,page:native.id}]:[];})];
  }
  /** Host-only source path for an explicit read-only inspection worker. */
  get databasePath(){return this.database;}
  close() { this.hostUnsubscribe?.();this.indexer?.close();this.search?.close();this.passageSources.clear();this.store.close(); }
  /** Private host configuration. Tests may inject a provider; never registered as a tool. */
  configureSearch(provider:EmbeddingProvider,cache=this.database+'.search.sqlite') {
    this.search?.close();this.search=new SemanticSearch(provider,cache);this.searchInitialized=true;this.searchFailure=false;
  }
  /** The configured search, loaded once per process; undefined means word matches only. */
  private configuredSearch(){
    if(!this.searchInitialized){
      this.searchInitialized=true;
      try{const config=loadSearchConfig(this.database);if(config)this.configureSearch(createEmbeddings(config));}
      catch{this.searchFailure=true;}
    }
    return this.search;
  }
  /** Long-running services only: index pages after this process changes them,
   * and with catchUp, once now for every memoir (the reading service's start).
   * Short-lived tools leave their changes to that start-up pass. */
  enableSearchIndexing({delayMs=10_000,catchUp=false}:{delayMs?:number;catchUp?:boolean}={}){
    this.indexer??=new SearchIndexer(this.store,()=>this.configuredSearch(),delayMs);
    if(catchUp)for(const memoir of this.store.list('memoir',{state:'active'}))this.indexer.changed(memoir.id,'all');
    return this.indexer;
  }
  onResourceChange(listener:()=>void) {this.resourceListeners.add(listener);return ()=>{this.resourceListeners.delete(listener);};}
  notifyResourceChange() {if(this.resourceState)this.resourceState.notifyResources();else for(const listener of this.resourceListeners)listener();}
  recheckTaskResults() {for(const listener of this.resultListeners)listener();}
  onWorkChange(listener:(memoir:string)=>void) {this.workListeners.add(listener);return ()=>{this.workListeners.delete(listener);};}
  /** Private foreground-host controls. Pausing this Engine never overwrites an
   * operator's durable resource setting, clears an incident or settles usage. */
  pauseProcessing(){this.processingPaused=true;this.notifyResourceChange();}
  configureInternalExecution(memoir:string,resource:string,testMode=false){
    this.memoir(memoir);nonempty(resource);
    if(this.resource(resource)?.kind!=='resource')fail('resource_unconfigured');
    this.internalExecution.set(memoir,{resource,testMode});
  }
  record<T = any>(key:string, kind?:string):RecordRow<T> {
    const r = this.store.get<T>(key); if (!r || (kind && r.kind!==kind)) fail('unavailable'); return r;
  }
  event(memoir:string, actor:string, audience:string, subject:string, type:string, data:unknown) {
    this.store.event(memoir,actor,audience,subject,type,data,this.now());
    if(['requests_released','batch_sent','scribe_queued','message_delivered','task_launched','completed','failed','cessation','publication','handoff','alarm','review_corrections','review_revised','stage_abandoned'].includes(type)) {
      // A disposable hint delivered after the enclosing synchronous transaction.
      // Rollback can produce a harmless hint; reconciliation reads durable state.
      queueMicrotask(()=>{for(const listener of this.workListeners)listener(memoir);});
    }
  }
  page(key:string):Page { const p=this.record<Page>(key,'page');if(p.state!=='active')fail('page_retired');return p.data; }
  /** Private administration check, never exposed as an AI operation. */
  validateStoredGraph() { this.validateGraph(new Map(this.store.list<Page>('page',{state:'active'}).map(r=>[r.id,r.data]))); }
  memoir(key:string) { return this.record(key,'memoir'); }
  budgetMemoir(key:string):string { return this.memoir(key).data.budget; }
  // Administrative methods are host-only and are never registered as worker tools.
  /** Host founding for a preselected unit; never creates auxiliary guidance. */
  foundUnit(name:string,operation:string) {
    const unit=this.store.unit;
    return this.store.effect('admin',operation,['found-unit',name],()=>{
      nonempty(name);
      for(const [scope,root,kind,label] of [[unit.memoir,unit.ordinary.root,'ordinary',name],[unit.editor.scope,unit.editor.root,'editor',`${name} editor memory`]]){
        this.store.put(row('memoir',scope,scope,{name:label,index:root,kind,budget:unit.memoir,editor:unit.editor.scope,epoch:0,created:this.now()}));
        this.insertPage({id:root,memoir:scope,title:'Index',name:'index',body:kind==='ordinary'?'This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.':'This is my private memory of decisions, reasons and unresolved concerns as this memoir’s editor.',parent:null,requires:[],links:[]},'founding');
      }
      this.store.put(row('grant',`${unit.editor.scope}:${unit.memoir}`,unit.editor.scope,{target:unit.memoir,available:true}));
      this.store.put(row('budget',`budget:${unit.memoir}`,unit.memoir,{balance:0}));
      this.event(unit.memoir,'admin','memoir',unit.memoir,'founded',{editor:unit.editor.scope});
      return {memoir:unit.memoir,editor:unit.editor.scope,index:unit.ordinary.root};
    });
  }
  installSystem(pages:SystemPage[]) {
    if(this.store.get('system')){if(this.store.get('system')!.data.fingerprint!==digest(JSON.stringify(pages)))fail('system_version');return;}
    return this.store.installCorpus(()=>this.store.transaction(()=>{
      const existing=this.store.get('system');
      const fingerprint=digest(JSON.stringify(pages));
      if(existing) { if(existing.data.fingerprint!==fingerprint) fail('system_version','Do not replace system teaching under retained sessions.'); return; }
      const corpus=systemCorpus(pages);
      if(corpus.pages.some(p=>this.store.get(p.id)))fail('system_identity');
      this.store.put(row('memoir','system','system',corpus.system));
      for(const p of corpus.pages)this.insertPage(p,'system-release');
      this.validateGraph(new Map(this.store.list<Page>('page',{state:'active'}).map(r=>[r.id,r.data])));
    }));
  }
  /** Compatibility name for internal fixtures/setup; the returned account is
   * only the stable attribution ID of the newly created credential. */
  createAccount(memoir:string,name:string,owner=false) {
    const created=this.createCredential(memoir,name,owner?'owner':'ordinary');
    return {account:created.credential,token:created.token};
  }
  /** Private administration: one participant, one memoir, one current secret.
   * The account row is retained as the stable internal history identity. */
  createCredential(memoir:string,name:string,permission:'ordinary'|'owner'='ordinary',memoirs?:string[]) {
    return this.store.transaction(()=>{
      if(!['ordinary','editor'].includes(this.memoir(memoir).data.kind))fail('unavailable');nonempty(name);
      if(!['ordinary','owner'].includes(permission))fail('credential_permission');
      this.validateCredentialScope(memoir,memoirs);
      const owner=permission==='owner';
      if(owner&&this.store.list('account',{memoir}).some(a=>a.data.owner))fail('owner_exists','A memoir has one designated owner. Existing ownership must be reviewed explicitly; creating a credential cannot replace it.');
      const credential=id('a'),token=id('credential');
      this.store.put(row('account',credential,memoir,{name,owner,credentialModel:1}));
      this.store.put(row('credential',digest(token),memoir,{account:credential,...(memoirs?{memoirs:[...memoirs]}:{})}));
      return {credential,token};
    });
  }
  private validateCredentialScope(memoir:string,memoirs?:string[]) {
    if(memoirs===undefined)return;
    if(!Array.isArray(memoirs)||!memoirs.length||memoirs.length>32||memoirs.some(m=>typeof m!=='string')||
      new Set(memoirs).size!==memoirs.length||!memoirs.includes(memoir))fail('connection_scope');
    for(const m of memoirs)this.memoir(m);
  }
  /** Retired additive-key API. Callers must choose a new participant or an
   * explicit replacement; an old account ID must never silently grant ownership. */
  issueCredential(_account:string,_memoirs?:string[]):never {
    return fail('credential_identity_required','Create a distinct credential for a new participant, or explicitly replace the existing credential secret.');
  }
  /** Deliberate replacement also adopts legacy identities. All prior secrets
   * are revoked together; attribution, tasks and messages keep their IDs.
   * Explicit scope is mandatory: never guess among legacy key allowlists. */
  replaceCredentialSecret(credential:string,memoirs:string[]|null) {
    if(memoirs===undefined)fail('connection_scope');
    return this.store.transaction(()=>{
      const a=this.record(credential,'account');if(a.state!=='active')fail('unavailable');
      this.validateCredentialScope(a.memoir,memoirs??undefined);
      this.revokeCredential(credential);
      const token=id('credential');a.data.credentialModel=1;this.store.put(a);
      this.store.put(row('credential',digest(token),a.memoir,{account:a.id,...(memoirs?{memoirs:[...memoirs]}:{})}));
      this.event(a.memoir,'admin','account',a.id,'credential_replaced',{});
      return {credential:a.id,token};
    });
  }
  /** Deliberate legacy adoption: retain this exact existing secret and scope,
   * revoke its siblings, and preserve surviving host/OAuth sessions. */
  adoptCredentialSecret(credential:string,secretHash:string) {
    return this.store.transaction(()=>{
      const a=this.record(credential,'account'),survivor=this.store.get(secretHash);
      if(a.state!=='active'||survivor?.kind!=='credential'||survivor.state!=='active'||survivor.data.account!==a.id||survivor.memoir!==a.memoir)fail('credential_survivor');
      let revoked=0;
      for(const c of this.store.list('credential',{memoir:a.memoir,state:'active'}))if(c.data.account===a.id&&c.id!==secretHash){c.state='revoked';this.store.put(c);revoked++;}
      a.data.credentialModel=1;this.store.put(a);
      this.event(a.memoir,'admin','account',a.id,'credential_adopted',{revoked});
      return {credential:a.id,retainedHash:secretHash,revoked};
    });
  }
  revokeCredential(credential:string) {
    return this.store.transaction(()=>{
      const a=this.record(credential,'account');let revoked=0;
      for(const c of this.store.list('credential',{memoir:a.memoir,state:'active'}))if(c.data.account===a.id){c.state='revoked';this.store.put(c);revoked++;}
      this.event(a.memoir,'admin','account',a.id,'credential_revoked',{revoked});
      return {credential:a.id,revoked};
    });
  }
  /** Authenticated host inspection; no session or reading credit. Null means
   * unrestricted by this credential, not unrestricted account authority. */
  connectionAccess(credential:string) {
    const a=this.accountCredential(credential),c=this.store.get(digest(credential))!;
    return {account:a.id,memoir:a.memoir,permission:a.data.owner?'owner':'ordinary',memoirs:c.data.memoirs??null,system:true};
  }
  designatedOwner(memoir:string) {
    const owners=this.store.list('account',{memoir}).filter(a=>a.data.owner);
    if(owners.length!==1||owners[0].state!=='active')fail('owner_configuration','This memoir needs exactly one active designated owner. Ask its administrator to review the retained ownership explicitly; no account flags were changed.');
    return owners[0];
  }
  /** This context's account inbox: unprocessed messages and held batches. */
  inbox(token:string,after=0,limit=20) {
    const s=this.session(token);return inbox(this.store,s.actor,s.memoir,after,limit);
  }
  /** A binding name no other of the memoir's names holds, so none shadows
   * another in memoirNames. */
  grantName(from:string,to:string,hint:string) {
    const claimed=new Set([...reservedReadingNames(this.store,from)].filter(([,target])=>target!==to).map(([name])=>name));
    for(const name of this.ownNames(from).keys())claimed.add(name);
    const base=hint.slice(0,56);let name=hint.slice(0,64),n=2;
    while(claimed.has(name))name=`${base}-${n++}`;
    return name;
  }
  fund(memoir:string, amount:number, key:string) {
    const result=this.store.effect('admin',key,['fund',memoir,amount],()=>{
      money(amount); const b=this.record(`budget:${this.budgetMemoir(memoir)}`,'budget'); b.data.balance=money(b.data.balance+amount); this.store.put(b);
      this.event(memoir,'admin','private',memoir,'funded',{amount});
      return {balance:b.data.balance};
    });
    this.notifyResourceChange();return result;
  }
  setResource(resource:string, available:boolean) {
    this.resources.transaction(()=>{
      const prior=this.resources.get(resource);if(prior&&prior.kind!=='resource')fail('resource_identifier_in_use');
      this.resources.put(row('resource',resource,'',{...prior?.data,available}));
    });
    this.notifyResourceChange();
  }
  private beginUsage(memoir:string){
    this.store.db.prepare('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)').run(`usage-since:${memoir}`,this.now());
  }
  integrityGate(memoir?:string){
    requireAvailable(this.store,memoir??'');
    if(this.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get())fail('integrity_halt','Memoir is halted after a published-state integrity failure. Preserve evidence and use private host recovery inspection.');
  }
  /** Private host operation. Never an editor repair assignment or worker tool. */
  auditIntegrity(memoir:string,options:HealthOptions={}){
    if(this.memoir(memoir).data.kind==='system')fail('system_integrity_not_supported');
    let report:ReturnType<typeof editorHealth>;
    try{report=this.store.snapshot(()=>editorHealth(this.store,memoir,options));}
    catch(error){
      if(error instanceof MemoirError&&['inspection_limit','inspection_cursor','stale_health_cursor'].includes(error.code))throw error;
      this.tripIntegrity(memoir,{inspectionFailed:true,reason:error instanceof Error?error.message:String(error)});
      fail('integrity_halt','Integrity inspection failed on retained state. Memoir is halted for host investigation.');
    }
    if(report.integrityFailureCount)return {...report,...this.tripIntegrity(memoir,{snapshot:report.snapshot,failures:report.integrityFailureCount,findings:report.findings})};
    const halted=this.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
    return {...report,status:halted?'halted':'no_invariant_failure_found',currentInspection:'no_invariant_failure_found',...(halted?{incident:JSON.parse(halted.value as string).incident}:{})};
  }
  private tripIntegrity(memoir:string,evidence:unknown){
    return this.store.transaction(()=>{
      const old=this.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
      if(old)return {status:'halted',incident:JSON.parse(old.value as string).incident};
      const incident=id('incident'),at=this.now();
      this.store.put(row('incident',incident,memoir,{kind:'published-integrity',scope:'instance',at,evidence},'host'));
      this.store.db.prepare("INSERT INTO config(key,value) VALUES('integrity-halt',?)").run(JSON.stringify({incident,at,memoir}));
      for(const account of this.store.list('account'))if(account.data.owner){
        this.store.put(row('message',`integrity-notice:${incident}:${account.id}`,account.memoir,{kind:'execution-failure',information:'Memoir is halted because a published-state invariant failed. Host investigation is required; no automatic repair or restart was performed.',recipient:account.id,replyRequired:false,incident,scope:'instance',at},'engine',incident,'pending'));
      }
      this.event(memoir,'host','private',incident,'integrity_failure',{incident,scope:'instance'});
      return {status:'halted',incident};
    });
  }
  private insertPage(p:Omit<Page,'revision'|'updated'>, reason:string):Page {
    const previous=this.store.get<Page>(p.id)?.data,revision=contentRevision(p);
    const full={...p,revision,updated:previous?.revision===revision?previous.updated:this.now()};
    this.store.put(row('page',p.id,p.memoir,full));
    this.beginUsage(p.memoir);
    this.store.put(row('revision',id('rev'),p.memoir,{page:full,reason},'',p.id));
    return full;
  }
  accountCredential(credential:string) {
    const c=this.store.get(digest(credential));if(c?.kind!=='credential'||c.state!=='active')fail('unavailable');
    const a=this.record(c.data.account,'account');if(a.state!=='active'||!['ordinary','editor'].includes(this.memoir(a.memoir).data.kind))fail('unavailable');return a;
  }
  session(token:string, requireActive=true):RecordRow<Context> {
    if(requireActive)this.integrityGate();
    const credential=this.store.get(digest(token));
    const s=credential?.kind==='session_credential'&&credential.state==='active'?this.store.get<Context>(credential.data.session):undefined;
    if(!s || s.kind!=='session'||s.memoir!==credential!.memoir||s.data.tokenHash!==credential!.id||s.state==='retired' || (requireActive&&s.state!=='active')) fail('unavailable');
    if(!['ordinary','editor'].includes(this.memoir(s.memoir).data.kind))fail('unavailable');
    if(requireActive){requireAvailable(this.store,s.memoir);if(s.data.role!=='external')requireProcessing(this.store,s.memoir);}
    if(s.data.delegatedAuthorization)checkDelegatedPrincipal(this,s.data.delegatedAuthorization);
    if(s.data.remoteCredentialHash){
      const c=this.store.get(s.data.remoteCredentialHash);
      if(c?.kind!=='remote-read-credential'||c.state!=='active'||c.memoir!==s.memoir)fail('unavailable');
    }
    if(s.data.role==='external'&&s.data.accountCredentialHash){
      const c=this.store.get(s.data.accountCredentialHash),a=this.store.get(s.actor);
      if(c?.kind!=='credential'||c.state!=='active'||c.data.account!==s.actor||a?.kind!=='account'||a.state!=='active')fail('unavailable');
    }
    if(s.data.task && requireActive) {
      const t=this.record<Task>(s.data.task,'task');
      if(terminal(t.state)||['fault','stop_requested','approved'].includes(t.state)) fail('task_not_running');
    }
    return s;
  }
  allowed(s:RecordRow<Context>, memoir:string, available=true):boolean {
    // An archive keeps its original audience, without becoming a live memoir.
    // Home access is necessary but an explicit original allowlist still applies.
    const unit=this.store.unit;
    if(unit.archivalScopes.some(a=>a.scope===memoir)){
      if(!this.allowed(s,unit.memoir,available))return false;
      if(!s.data.delegatedAuthorization&&!s.data.remoteCredentialHash&&s.data.role==='external'&&s.data.accountCredentialHash){
        const credential=this.store.get(s.data.accountCredentialHash);
        return credential?.data.memoirs===undefined||Array.isArray(credential.data.memoirs)&&credential.data.memoirs.includes(memoir);
      }
      return true;
    }
    if(!['ordinary','editor','system'].includes(this.store.get(memoir)?.data.kind))return false;
    if(memoir!=='system'&&memoirAvailability(this.store,memoir)?.state==='unavailable')return false;
    if(s.data.delegatedAuthorization){
      try{checkDelegatedPrincipal(this,s.data.delegatedAuthorization);}catch{return false;}
      return s.data.delegatedAuthorization.source===s.memoir&&readingReach(this.store,s.memoir,available).memoirs.has(memoir);
    }
    // A remote worker can read only the issued source audience. Even an editor
    // role receives no private editor memory or transitive connection rights.
    if(s.data.remoteCredentialHash){
      const c=this.store.get(s.data.remoteCredentialHash);
      return c?.kind==='remote-read-credential'&&c.state==='active'&&c.memoir===s.memoir&&
        ['system',s.memoir].includes(memoir);
    }
    // Consult the retained credential, not caller-editable connection metadata.
    // This also applies to private editor memory and existing historical handles.
    if(s.data.role==='external'&&s.data.accountCredentialHash){
      const c=this.store.get(s.data.accountCredentialHash);
      if(c?.kind!=='credential'||c.state!=='active'||c.data.account!==s.actor)return false;
      if(memoir!=='system'&&c.data.memoirs!==undefined&&(!Array.isArray(c.data.memoirs)||!c.data.memoirs.includes(memoir)))return false;
    }
    if(memoir==='system'||memoir===s.memoir) return true;
    const a=this.record(s.actor,'account'); const m=this.memoir(s.memoir);
    if(!internal(s.data.role)&&a.data.owner&&m.data.editor===memoir) return this.designatedOwner(s.memoir).id===s.actor;
    if(s.data.role==='editor'&&m.data.editor===memoir) return true;
    return readingReach(this.store,s.memoir,available).memoirs.has(memoir);
  }
  /** Public reading closure, plus the actor's own private editor privilege. Those
   * privileges never become traversal seeds or authorize shared doors. */
  private readableMemoirs(s:RecordRow<Context>,available=true):string[] {
    return [...new Set([...readingReach(this.store,s.memoir,available).memoirs,this.memoir(s.memoir).data.editor])]
      .filter(m=>this.allowed(s,m,available));
  }
  /** Originating memoir rights, independently of a caller's private accounts. */
  memoirCanRead(origin:string,target:string,available=true) {return readingReach(this.store,origin,available).memoirs.has(target);}
  accessiblePage(s:RecordRow<Context>,key:string):Page {
    const p=this.store.get<Page>(key); if(!p||p.kind!=='page'||!this.allowed(s,p.memoir)) fail('unavailable');
    if(p.state==='retired')fail('page_retired',JSON.stringify(this.retiredReference(s,key)));
    return p.data;
  }
  private retiredReference(s:RecordRow<Context>,page:string) {
    const p=this.record<Page>(page,'page');if(!this.allowed(s,p.memoir)||p.state!=='retired')fail('unavailable');
    const r=this.record(`retirement:${page}`,'retirement');
    return {status:'retired',page,title:p.data.title,publication:r.data.publication,snapshot:r.data.snapshot,
      nextRead:{operation:'history_read',arguments:{page,snapshot:r.data.snapshot}},currentReadingCredit:false};
  }
  latestRevision(page:string):string {
    const r=this.store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(page);
    if(!r)fail('unavailable');return r.revision as string;
  }
  preparation(s:RecordRow<Context>, target:string, graph?:Map<string,Page>,systemBoundary=false):Page[] {
    const order:Page[]=[], done=new Set<string>(), stack=new Set<string>(),publishedChecked=new Set<string>();
    const publishedFailure=(evidence:PublishedIntegrityError['evidence']):never=>{
      if(!this.store.inTransaction)this.tripIntegrity(s.memoir,evidence);
      throw new PublishedIntegrityError(s.memoir,evidence);
    };
    const walk=(key:string)=>{
      if(done.has(key)) return;
      if(stack.has(key)){
        if(!graph)publishedFailure({page:key,code:'preparation_cycle'});
        fail('preparation_cycle');
      }
      const p=graph?.get(key)??this.accessiblePage(s,key);
      if(!this.allowed(s,p.memoir)) fail('unavailable_preparation');
      // Current editable branches derive parents from proposed links. That
      // projection cannot hide corruption in the published path it consumes.
      // Frozen review maps keep their own historical preparation semantics.
      if(graph instanceof PageGraph&&!publishedChecked.has(key)){
        const published=this.store.get<Page>(key);
        if(published?.kind==='page'&&published.state==='active')
          for(const base of this.preparation(s,key,undefined,systemBoundary))publishedChecked.add(base.id);
      }
      stack.add(key);
      if(!(systemBoundary&&p.memoir==='system')){
        if(p.parent){
          // A published canonical edge is local, unlike a requested task root
          // or optional remote reference. Its absent identity is corrupt state.
          const parent=!graph&&p.memoir!=='system'?this.store.get<Page>(p.parent):undefined;
          if(!graph&&p.memoir!=='system'&&!parent)
            publishedFailure({page:p.id,code:'canonical_parent_unavailable',target:p.parent});
          walk(p.parent);
          // Check the encountered published edge after the walk so cycles keep
          // their own diagnosis. Proposed and frozen paths need no reciprocity
          // with today's published links.
          if(parent?.kind==='page'&&parent.state==='active'&&parent.memoir===p.memoir&&
            !parent.data.links.some(link=>!link.door&&link.target===p.id))
            publishedFailure({page:p.id,code:'canonical_parent_mismatch',target:p.parent});
        }
        for(const dep of (p.memoir==='system'?p.requires:[])) walk(dep);
      }
      stack.delete(key); done.add(key); order.push(p);
    };
    walk(target); return order;
  }
  private teachingViews=new Map<string,TeachingView>();
  private teachingTests=new Set<string>();
  clearTeachingView(session:string){this.teachingViews.delete(session);this.teachingTests.delete(session);}
  teachingTest(token:string){return this.teachingTests.has(this.session(token).id);}
  /** Rendering only; account identity, scope and tools are unchanged. */
  setTeachingView(token:string,view:TeachingView|undefined,testing=false){
    const s=this.session(token);if(s.data.role!=='external'||s.data.task)fail('unavailable');
    if(testing)this.teachingTests.add(s.id);else this.teachingTests.delete(s.id);
    if(view)this.teachingViews.set(s.id,view);else this.teachingViews.delete(s.id);
  }
  sharedSystemBoundary(s:RecordRow<Context>){return (s.data.role==='external'&&s.data.sharedTeaching!==undefined||!!s.data.workerTeaching)&&!this.teachingViews.has(s.id);}
  admitWorkerTeaching(token:string,source:CommandContract,pages:SystemDelivery[]){
    const s=this.session(token);
    if(s.data.role==='external'||s.data.task||!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization)fail('unavailable');
    if(!Array.isArray(pages)||pages.length>512||!pages.every(validSystemDelivery))fail('invalid_teaching_receipt');
    s.data.workerTeaching=structuredClone({source:{api:source.api,teaching:source.teaching,...(source.version!==undefined?{version:source.version}:{})},pages});this.store.put(s);
  }
  /** Exact source provenance, deliberately separate from the local credit table. */
  admitSharedTeaching(token:string,teaching:SharedTeaching[]){
    const s=this.session(token);
    if(s.data.role!=='external'||s.data.task)fail('unavailable');
    if(!Array.isArray(teaching)||teaching.length>2||!teaching.every(validSharedTeaching))fail('invalid_teaching_receipt');
    s.data.sharedTeaching=structuredClone(teaching);this.store.put(s);
  }
  systemPrepared(s:RecordRow<Context>,p:Page,source=false){
    if(p.memoir!=='system')return this.credited(s,p);
    if(!source&&this.sharedSystemBoundary(s))return !!s.data.workerTeaching?.pages.some(r=>r.page===p.id)||!!s.data.sharedTeaching?.some(t=>t.view===this.readerKind(s)&&t.pages.some(r=>r.page===p.id));
    if(this.teachingViews.has(s.id)){
      const expected=systemDelivery(p.id,p.revision,this.readMarkdown(s,p,{system:'system'}));
      return !![...(s.data.systemPresentations??[]),...(s.data.sharedTeaching??[]).flatMap(t=>t.pages)].some(r=>r.page===expected.page&&r.revision===expected.revision&&r.presentation===expected.presentation);
    }
    return this.credited(s,p);
  }
  /** An outside context whose entry was delivered at some revision. */
  private preparedOutside(s:RecordRow<Context>) {
    return s.data.role==='external'&&(this.readOnce(s,s.data.entry)||!!s.data.sharedTeaching?.some(t=>t.view===this.readerKind(s)&&t.pages.some(p=>p.page===s.data.entry)));
  }
  /** Whether this context's task was delivered the page at any revision. */
  readOnce(s:RecordRow<Context>,page:string) {
    return this.contexts.readingSessions(s).some(session=>!!this.store.db.prepare('SELECT 1 FROM credits WHERE session=? AND page=? LIMIT 1').get(session,page));
  }
  /** Whether this context's task read the page's current revision. A
   * reviewer's frozen review_page read of that exact revision counts too, as
   * an ordinary read counts for review_page (#357). */
  credited(s:RecordRow<Context>,p:Page) {
    return this.contexts.readingSessions(s).some(session=>!!this.store.db.prepare('SELECT 1 FROM credits WHERE (session=? OR session GLOB ?) AND page=? AND revision=? LIMIT 1').get(session,`${session}:review_*`,p.id,p.revision));
  }
  /** A write needs current credit for its target's whole preparation. Every
   * listed page already passed preparation's access check. */
  requireRead(s:RecordRow<Context>,target:string,pages:Page[],read=(p:Page)=>this.credited(s,p),extra:Record<string,unknown>={}) {
    const missing=pages.filter(p=>!read(p));if(!missing.length)return;
    fail('read_before_write',{page:target,missing:this.preparationReasons(this.missingList(s,missing),pages),
      nextRead:this.currentReadStep(s,missing[0].id),...extra});
  }
  /** Name why each missing page prepares the target (#463): the canonical
   * parent or a required page of a page in the same preparation. */
  private preparationReasons<T extends {id:string}>(missing:T[],pages:Page[]) {
    return missing.map(m=>{
      const of=pages.find(p=>p.parent===m.id)??pages.find(p=>p.requires.includes(m.id));
      return of?{...m,because:{relation:of.parent===m.id?'parent':'required',of:of.id,ofTitle:of.title}}:m;
    });
  }
  /** Protection and retirement act on published pages, so credit for a page's
   * published version counts: branch credit, a base_read, or a read-version
   * row this context wrote at that revision. read cannot credit a page
   * whose branch version differs from the published one (drafted, or
   * re-parented by a draft): it delivers the branch version. The refusal
   * routes such a page to base_read and marks it drafted rather than
   * changed (#514, #516). */
  requirePublishedRead(s:RecordRow<Context>,target:string,pages:Page[]) {
    const missing=pages.filter(p=>!this.publishedCredited(s,p)&&!this.store.get(`${s.id}:${p.id}:${p.revision}`));if(!missing.length)return;
    const branch=this.graph(s),drafted=(p:Page)=>branch.get(p.id)?.revision!==p.revision;
    fail('read_before_write',{page:target,missing:this.preparationReasons(this.missingList(s,missing,drafted),pages),
      nextRead:{operation:drafted(missing[0])?'base_read':'read',arguments:{page:missing[0].id}},
      ...(missing.some(drafted)?{next:'This operation needs published versions. For a page marked drafted, read delivers your draft: read its published version with base_read, then repeat the call.'}:{})});
  }
  /** Missing preparation as a refusal names it: changed marks a page this
   * context read at an earlier revision. A drafted page holds its draft
   * revision, so its published-base read decides changed instead. */
  private missingList(s:RecordRow<Context>,pages:Page[],drafted=(_:Page)=>false) {
    const changed=(p:Page,suffix='')=>this.contexts.readingSessions(s).some(session=>{
      const r=this.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(session+suffix,p.id);return !!r&&r.revision!==p.revision;});
    return pages.map(p=>drafted(p)?{id:p.id,title:p.title,drafted:true,...(changed(p,':published')?{changed:true}:{})}:{id:p.id,title:p.title,...(changed(p)?{changed:true}:{})});
  }
  /** What a withheld read still has to deliver, its missing preparation and
   * the page itself, in the delivered proseCharacters count, so a reader can
   * plan before a large preparation (#357). */
  private remainingDelivery(pages:Page[]) {
    return {pages:pages.length,proseCharacters:pages.reduce((n,p)=>n+proseLength(p.body),0)};
  }
  /** The pages of a read target's preparation this context has not received
   * at their current revision, in order. `known` remembers each answer for one
   * call that asks about several targets under the same ancestors. */
  private undelivered(s:RecordRow<Context>,target:Page,preparation:Page[],known?:Map<string,boolean>) {
    return preparation.filter(q=>{
      let delivered=known?.get(q.id);
      if(delivered===undefined){delivered=this.systemPrepared(s,q,target.memoir==='system');known?.set(q.id,delivered);}
      return !delivered;
    });
  }
  /** For an outside search: what a read of each ordinary page would still
   * deliver, the `remainingDelivery` a withheld read of it reports, so a
   * reader sees a match's cost before asking for it; `pages:1` is the page
   * alone. A search never fails or stops service because of this estimate:
   * the walk runs inside a read transaction, where a corrupt published path
   * records no integrity halt (a later read of that page still does), and a
   * page whose path cannot be walked, or a system page, whose preparation
   * depends on the teaching view of the read, gets undefined. */
  remainingDeliveries(token:string,pages:string[]):({pages:number;proseCharacters:number}|undefined)[] {
    try{
      const s=this.session(token),known=new Map<string,boolean>(),boundary=this.sharedSystemBoundary(s);
      return this.store.snapshot(()=>pages.map(page=>{
        try{
          const p=this.accessiblePage(s,page);if(p.memoir==='system')return undefined;
          return this.remainingDelivery([...this.undelivered(s,p,this.preparation(s,p.id,undefined,boundary).slice(0,-1),known),p]);
        }catch{return undefined;}
      }));
    }catch{return pages.map(()=>undefined);}
  }
  /** Only a source of the memoir being written can be cited or attached there.
   * The refusal echoes the caller's own ID, which shows a mistyped or run-on
   * citation (#261). A source this session may read through a connection gets
   * its real reason; unknown and unreadable ones keep one identical answer. */
  private requireLocalSource(s:RecordRow<Context>,source:string,where:Record<string,unknown>) {
    const r=this.store.get(source);if(r&&r.memoir===s.memoir&&(r.kind==='source'||mayReadReportSource(this.store,s,r)))return r.kind;
    fail('source_audience',{...where,source,...(r?.kind==='source'&&this.allowed(s,r.memoir)?{reason:'connected_memoir',message:'This source belongs to another memoir you may read, so it can guide your work but cannot be cited or attached here: that would show it to this memoir\'s readers. Cite a source of this memoir instead, or leave it out and tell the sender which source could not be used and why.'}:{})});
  }
  /** The source ID a source's short handle names (#807). */
  private sourceFor(handle:string) {
    const target=resolveHandle(this.store,handle);return typeof target==='string'&&target.startsWith('s_')?target:undefined;
  }
  private credit(s:RecordRow<Context>,p:Page) {
    this.store.db.prepare('INSERT INTO credits VALUES(?,?,?,?) ON CONFLICT(session,page) DO UPDATE SET revision=excluded.revision,delivered=excluded.delivered').run(s.id,p.id,p.revision,this.now());
  }
  /** Refuse until the session's system entry and, when asked, its task's
   * required pages are prepared. One refusal names every missing page in
   * order, including `then` (a read target's own preparation), so a reader
   * never discovers the layers one refusal at a time (#111). */
  ready(s:RecordRow<Context>, taskPreparation=true, then:Page[]=[]) {
    const required=taskPreparation&&s.data.task?this.record<Task>(s.data.task,'task').data.required:[];
    const missing=new Map<string,Page>();let code='';
    const add=(pages:Page[],layer:string)=>{for(const p of pages)if(!missing.has(p.id)&&!this.systemPrepared(s,p)){missing.set(p.id,p);code||=layer;}};
    // An outside context prepared once stays prepared across a release; its
    // next result names the changed pages instead (decided 2026-10-25, #868).
    if(!this.preparedOutside(s))add(this.preparation(s,s.data.entry,undefined,this.sharedSystemBoundary(s)),'system_preparation');
    // Published preparation follows keyed reads. Only a staged page edit or
    // retirement can change the required pages' paths in a writer's branch.
    const stagedPages=required.length&&this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization
      &&this.store.db.prepare("SELECT 1 FROM records WHERE kind IN ('draft','retire-draft') AND actor=? AND state='active' LIMIT 1").get(this.draftOwner(s));
    const graph=stagedPages?this.graph(s):undefined;
    for(const key of required) {
      const staged=graph?this.store.get(`${this.draftOwner(s)}:retire:${key}`):undefined;
      if(this.store.get(key)?.state==='retired'||staged?.kind==='retire-draft'&&staged.state==='active'){
        // A retired requirement is read historically; name it once the current list is read.
        if(missing.size)break;
        const info=this.store.get(key)?.state==='retired'?this.retiredReference(s,key):{
          status:'retirement_drafted',page:key,title:this.accessiblePage(s,key).title,snapshot:staged!.data.snapshot,
          nextRead:{operation:'history_read',arguments:{page:key,snapshot:staged!.data.snapshot}},currentReadingCredit:false
        };
        try{new History(this.store,s.id,m=>this.allowed(s,m),()=>false,()=>{},false,this.contexts.readingSessions(s),'read').requireHistoricalRead(key,info.snapshot);}
        catch(error){if(error instanceof MemoirError&&error.code==='history_preparation')fail('task_preparation',JSON.stringify({error:'task_preparation',...info}));throw error;}
        continue;
      }
      add(this.preparation(s,key,graph),'task_preparation');
    }
    if(!missing.size)return;
    add(then,code);
    const pages=[...missing.values()];
    fail(code,{missing:this.missingList(s,pages),nextRead:{operation:'read',arguments:{page:pages[0].id}}});
  }
  /** Ordinary names always select the current page. Trusted engine callers may
   * address exact identities for publication and historical operations. */
  readTarget(s:RecordRow<Context>,reference:string,graph?:Map<string,Page>):string {
    if(graph?.has(reference)||this.store.get(reference)?.kind==='page')return reference;
    const named=this.namedTarget(s,reference,graph);if(!named)fail('unavailable');return named;
  }
  /** A page's links as this reader spells them, for both layers (#742):
   * `[[page-name]]` in its home memoir and `[[memoir-name:page-name]]`
   * elsewhere. An outside reader's home is the page's memoir, its `names`
   * label memoirs and the page is retitled; without `names` the page is
   * unchanged. A worker's home is its own memoir, with its bindings' names,
   * and its footnote definitions name sources by handle (#867). */
  private linkSpelling(s:RecordRow<Context>,p:Page,names?:Record<string,string>):Page {
    const outside=s.data.role==='external',aliasesOnly=outside&&!names;
    // Workers copy these spellings into drafts, which resolve them in the
    // worker's memoir (#282); outside readers follow them in the page's.
    const home=outside?p.memoir:s.memoir,visible=outside?stripDefinitions(p.body,true):'';
    let bindings:Map<string,string>|undefined;
    const body=replaceWikiLinks(p.body,(text,arrow,raw,offset,index)=>{
      const bound=p.links[index]?.target,explicit=p.memoir==='system'?this.store.get<Page>(raw):undefined;
      const target=bound??(explicit?.kind==='page'&&explicit.memoir==='system'?explicit.id:undefined),record=target?this.store.get<Page>(target):undefined;
      const foreign=bound&&optionalDoor(this.store,p.memoir,bound);
      if(foreign){const known=optionalDoor(this.store,p.memoir,foreign.canonical)??foreign;
        const scope=raw.includes(':')?raw.split(':')[0]:known.data.route;
        return `${arrow??''}[[${scope}:${known.data.name}]]`;}
      if(aliasesOnly)return text;
      // Remote readers cannot resolve fresh labels from a third memoir merely
      // because the source has a local grant. Retained authored prose stays.
      if((s.data.remoteCredentialHash||s.data.delegatedAuthorization)&&record?.kind==='page'&&!this.allowed(s,record.memoir))
        return raw===target?`${arrow??''}[[Unavailable page]]`:text;
      // A link bound to a retired page, or one this branch retires, is shown
      // as `name (retired)`, so a plain name always means a live page (#954).
      const retired=record?.kind==='page'&&record.memoir!=='system'&&this.retiredFor(s,record.id);
      if(outside){
        if(visible.slice(offset,offset+text.length)!==text)return text;
        if(record?.kind!=='page'||!this.allowed(s,record.memoir))return raw===target?`${arrow??''}[[Unavailable page]]`:text;
      // A worker's own links in its own memoir, and system links, keep their spelling.
      }else if(record?.kind!=='page'||record.memoir==='system'||record.memoir===p.memoir&&p.memoir===home&&!retired)return text;
      const reference=outside?this.contexts.pageReference(record.data,names!)
        :{memoir:(bindings??=new Map([...this.linkScopes(s.memoir)].reverse().map(([name,memoir])=>[memoir,name]))).get(record.memoir),page:record.data.name};
      const page=retired?retiredLink(reference.page):reference.page;
      // System links always name their memoir: an outside AI otherwise follows
      // them into the memoir it is working in.
      if(record.memoir===home&&home!=='system')return `${arrow??''}[[${page}]]`;
      const memoir=reference.memoir??(record.memoir==='system'?'system':undefined);
      return memoir?`${arrow??''}[[${memoir}:${page}]]`:outside?`${arrow??''}[[Unavailable memoir]]`:text;
    },p.links.length);
    if(!outside){
      const shown=deliveredCitations(body,source=>`${s.data.remoteHandleScope?s.data.remoteHandleScope+'/':''}${handleFor(this.store,'s',source)}`);
      return shown===p.body?p:{...p,body:shown};
    }
    if(aliasesOnly)return body===p.body?p:{...p,body};
    const reference=this.contexts.pageReference(p,names!);
    return {...p,title:`${reference.memoir??(p.memoir==='system'?'system':'memoir')} / ${reference.page}`,body};
  }
  /** Whether a page is retired, or retired in this session's branch. */
  private retiredFor(s:RecordRow<Context>,page:string) {
    return this.store.get(page)?.state==='retired'||this.store.get(`${this.draftOwner(s)}:retire:${page}`)?.state==='active';
  }
  private rememberReadLinks(s:RecordRow<Context>,p:Page,current=false,graph?:Pick<Map<string,Page>,'get'>) {
    const key=`${s.id}:links:${p.id}`,prior=this.store.get(key),links=this.linkBindings(p,false,s,graph);
    const observed=[...new Map([...(prior?.data.observed??[]),...this.linkBindings(p,s.data.role==='external',s,graph)]
      .map((binding:[string,string])=>[JSON.stringify(binding),binding])).values()];
    // Historical/review reads add observed identities, but never replace the
    // current representation used by an ordinary writer's draft bindings.
    this.store.put(row('read-links',key,s.memoir,{origin:p.memoir,revision:prior?.data.revision,links:prior?.data.links??[],
      ...(current?{revision:p.revision,links}:{}),observed},s.id,p.id));
  }
  private recommendationBindings(p:Page,s?:RecordRow<Context>,graph?:Pick<Map<string,Page>,'get'>):[string,string][] {
    if(p.memoir==='system')return [];
    return p.requires.map(target=>{
      const ref=optionalDoor(this.store,p.memoir,target);
      const permitted=(memoir:string)=>(memoir===p.memoir||memoir==='system'||this.memoirCanRead(p.memoir,memoir))&&(!s||this.allowed(s,memoir));
      let local:Page|undefined,retired=false;
      if(graph){const candidate=graph.get(target);if(candidate&&permitted(candidate.memoir))local=candidate;}
      else{
        // Check scope before reading current labels. An exact review version
        // above never substitutes a current page or another task's draft.
        const metadata=this.store.db.prepare('SELECT kind,memoir,state FROM records WHERE id=?').get(target);
        if(metadata?.kind==='page'&&permitted(metadata.memoir as string)){local=this.store.get<Page>(target)?.data;retired=metadata.state==='retired'||!!s&&this.retiredFor(s,target);}
        if(!metadata&&s){const drafted=this.store.get<Page>(`${this.draftOwner(s)}:${target}`);
          if(drafted?.kind==='draft'&&drafted.state==='active'&&drafted.memoir===p.memoir&&permitted(drafted.memoir))local=drafted.data;}
      }
      const spelling=ref?`${ref.data.route}:${ref.data.name}`:local
        ?`${local.memoir===p.memoir?'':local.memoir==='system'?'system:':this.memoirLabel(p.memoir,local.memoir)+':'}${retired?retiredLink(local.name):local.name}`:'Unavailable page';
      return [spelling,target];
    });
  }
  private renderPage(s:RecordRow<Context>,p:Page,ordinary=false,graph?:Pick<Map<string,Page>,'get'>) {
    if(p.memoir==='system')return renderPage(p,ordinary);
    const recommendations=this.recommendationBindings(p,s,graph).map(([spelling])=>spelling);
    return renderPage({...p,requires:recommendations},ordinary)+(ordinary&&recommendations.length
      ?`\nRecommended context (optional): ${recommendations.map(name=>`→ [[${name}]]`).join(', ')}.\n`:'');
  }
  private readMarkdown(s:RecordRow<Context>,p:Page,names?:Record<string,string>) {
    const view=this.systemView(s,p),shown=this.linkSpelling(s,view),outside=this.outsideView(s,p);
    const groups=p.memoir==='system'?this.store.get('system')?.data.readers?.[p.id]:undefined;
    const applicability=s.data.role==='external'&&groups?.includes('owner')?ownerApplicability(groups):outside?readersNote(outside):undefined;
    return (applicability?`${applicability}\n\n`:'')+this.renderPage(s,s.data.role==='external'&&names?this.linkSpelling(s,view,names):shown,s.data.role==='external');
  }
  /** Authenticated client assertion of system text held by this intact context.
   * No model command exposes this and no ordinary-page credit can be adopted.
   * Validate presentation as well as revision: role views are not in revisions. */
  acknowledgeSystem(token:string,receipts:SystemDelivery[]) {
    const s=this.session(token);
    if((s.data.role!=='external'&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization)||s.data.task)fail('unavailable');
    if(!Array.isArray(receipts)||receipts.length>512||receipts.some(r=>!r||typeof r.page!=='string'||!r.page.startsWith('sys_')||
      !/^[a-f0-9]{64}$/.test(r.revision)||!/^[a-f0-9]{64}$/.test(r.presentation)||Object.keys(r).some(k=>!['page','revision','presentation'].includes(k))))fail('invalid_teaching_receipt');
    return this.store.transaction(()=>{
      const accepted:string[]=[];
      for(const r of receipts){
        const record=this.store.get<Page>(r.page);
        if(record?.kind!=='page'||record.memoir!=='system'||record.state!=='active')continue;
        const p=record.data,expected=systemDelivery(p.id,p.revision,this.readMarkdown(s,p,{system:'system'}));
        if(r.revision!==expected.revision||r.presentation!==expected.presentation)continue;
        if(this.preparation(s,p.id).slice(0,-1).some(q=>!this.credited(s,q)))continue;
        if(!this.credited(s,p)){
          this.credit(s,p);this.rememberReadLinks(s,this.linkSpelling(s,this.systemView(s,p)),true);
          this.event(s.memoir,s.actor,'private',s.id,'system_delivery_acknowledged',{session:s.id,...r});
        }
        accepted.push(p.id);
      }
      return accepted;
    });
  }
  sourceTeachingReceipts(token:string):SystemDelivery[]{
    const s=this.session(token),out:SystemDelivery[]=[];
    for(const r of this.store.list<Page>('page',{memoir:'system',state:'active'}))
      if(this.preparation(s,r.id).every(p=>this.systemPrepared(s,p,true)))out.push(systemDelivery(r.id,r.data.revision,this.readMarkdown(s,r.data,{system:'system'})));
    return out;
  }
  /** Host-only receipts for current, completely delivered teaching. Preserve
   * dependency order so another server can validate the same role's view. */
  systemReceipts(token:string):SystemDelivery[] {
    const s=this.session(token),pages=new Map<string,Page>();
    for(const r of this.store.list<Page>('page',{memoir:'system',state:'active'}))
      if(this.credited(s,r.data))for(const p of this.preparation(s,r.id))if(this.credited(s,p))pages.set(p.id,p);
    return [...pages.values()].map(p=>systemDelivery(p.id,p.revision,this.readMarkdown(s,p)));
  }
  readSince(token:string,page:string,revision:string) {
    let comparison:{baseline:string;changes:WriterChange[]}|undefined;
    const result=this.readPage(token,page,undefined,(s,p,markdown)=>{
      if(s.data.role!=='report'||!s.data.task||p.memoir!==s.memoir)return;
      const prior=this.writerInspection.proof(s,p.id,revision);
      const was=prior&&(revision===p.revision?p:this.historyPage(p.id,revision));
      if(!was)return;
      const before=this.renderPage(s,this.linkSpelling(s,was));
      if(prior!==digest(before))return;
      const changes=writerChanges(before,markdown);
      if(changes)comparison={baseline:revision,changes};
      return comparison;
    });
    return comparison?{...result,markdown:undefined,...comparison}:result;
  }
  read(token:string,page:string,names?:Record<string,string>) {
    return this.readPage(token,page,names);
  }
  private readPage(token:string,page:string,names?:Record<string,string>,comparison?:(s:RecordRow<Context>,p:Page,markdown:string)=>{baseline:string;changes:WriterChange[]}|undefined) {
    const s=this.session(token);
    if(!this.structuralWriter(s)&&!this.store.get(page)&&this.store.get(`${this.draftOwner(s)}:${page}`)?.state==='active')return this.draftRead(token,page);
    return this.store.transaction(()=>{
      const branch=this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined;
      page=this.readTarget(s,page,branch);
      const p=branch?.get(page)??this.accessiblePage(s,page);if(!this.allowed(s,p.memoir))fail('unavailable');
      if(p.memoir!=='system')requireAvailable(this.store,p.memoir);
      const preparation=this.preparation(s,page,branch,p.memoir!=='system'&&this.sharedSystemBoundary(s)).slice(0,-1);
      if(p.memoir!=='system') this.ready(s,false,preparation);
      const missing=this.undelivered(s,p,preparation);
      if(missing.length){
        const listed=this.missingList(s,missing).map((m,i)=>({...m,...(branch?{page:this.pageSpelling(s.memoir,m.id,branch)}:{}),proseCharacters:proseLength(missing[i].body)}));
        // An outside assistant on this server also learns why each page is
        // needed. Workers and remote readers keep the result they had.
        const outside=s.data.role==='external'&&!s.data.delegatedAuthorization&&!s.data.remoteCredentialHash;
        return {status:'withheld' as const,
          missing:outside?this.preparationReasons(listed,[...preparation,p]):listed,
          nextRead:{operation:'read',arguments:{page:branch?this.pageSpelling(s.memoir,missing[0].id,branch):missing[0].id}},
          remainingDelivery:this.remainingDelivery([...missing,p])};
      }
      const shown=s.data.role==='external'&&names?this.linkSpelling(s,this.systemView(s,p),names):this.linkSpelling(s,this.systemView(s,p));
      const markdown=this.readMarkdown(s,p,names);
      const presentation=comparison?.(s,p,markdown)??{markdown};
      this.writerInspection.remember(s,p,markdown);
      const editorialRules=s.data.role==='editor'&&p.memoir!=='system'?this.companions.reading(s,p,branch??this.graph(s)):undefined;
      this.recordEditorialRead(s,p.id);
      if(p.memoir==='system'&&this.teachingViews.has(s.id)){
        const receipt=systemDelivery(p.id,p.revision,markdown);
        s.data.systemPresentations=[...(s.data.systemPresentations??[]).filter(r=>r.page!==p.id||r.revision===p.revision&&r.presentation!==receipt.presentation),receipt];this.store.put(s);
      }else this.credit(s,p);
      if(p.memoir===s.memoir){this.beginUsage(p.memoir);recordRead(this.store,p.memoir,p.id,s.id,s.data.role!=='external',this.now());}
      this.rememberReadLinks(s,shown,true);
      if(this.structuralWriter(s))this.store.put(row('read-version',`${s.id}:${p.id}:${p.revision}`,s.memoir,{page:p.id,revision:p.revision},s.id,p.id));
      this.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',s.data.task??s.id,'page_delivered',{session:s.id,page,revision:p.revision,...presentation,...(editorialRules?{editorialRules}:{})});
      // Say when the branch differs from published memory and where its base is.
      // A page with no draft of its own differs only by derivation from the
      // writer's other drafts, such as a new parent link (#473).
      const published=branch&&this.store.get<Page>(page);
      const opening=this.writerOpening(s,p,'markdown' in presentation&&(!branch||published?.kind==='page'));
      if(branch&&(published?.kind!=='page'||published.data.revision!==p.revision)){
        const own=this.store.get(`${this.draftOwner(s)}:${page}`)?.state==='active';
        return {status:'delivered' as const,id:page,revision:p.revision,updated:p.updated,readAt:this.now(),
          proseCharacters:proseLength(p.body),openingCharacters:opening.openingCharacters,openingMinimumCharacters:opening.openingMinimumCharacters,markdown,editorialRules,doorBindings:this.deliveredDoors(s,shown),...(own?{draft:true}:{derived:true}),publishedBase:published?.kind==='page'?{operation:'base_read',arguments:{page}}:null};
      }
      // An ordinary writer keeps an existing page's title: say so before it
      // composes a draft rather than when draft_write refuses (#443).
      const protection=this.protectionNotice(s,page),fixedTitle=p.memoir===s.memoir&&this.ordinaryWriting(s);
      return {status:'delivered' as const,id:page,revision:p.revision,updated:p.updated,readAt:this.now(),proseCharacters:proseLength(p.body),openingCharacters:opening.openingCharacters,openingMinimumCharacters:opening.openingMinimumCharacters,markdown,editorialRules,doorBindings:this.deliveredDoors(s,shown),protection,editableTitle:fixedTitle?false:undefined,
        sizeTarget:branch&&s.data.role==='editor'&&p.memoir===s.memoir?this.editor.publishedSize(s.data.task!,page):undefined};
    });
  }
  /** A reorganization writer's credit for published versions its branch hides.
   * Reviewer snapshot credit uses the same namespacing. */
  private publishedCredited(s:RecordRow<Context>,p:Page) {
    return this.credited(s,p)||this.contexts.readingSessions(s).some(session=>
      this.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(`${session}:published`,p.id)?.revision===p.revision);
  }
  /** read gives a reorganization writer its task branch. This delivers the
   * current published version beside it, after its published preparation.
   * Its credit opens history and passage inspection; it never satisfies
   * read-before-write, which follows the branch. */
  baseRead(token:string,page:string,document:'editorial-rules'):ReturnType<Engine['readRules']>;
  baseRead(token:string,page:string,document?:'page'):ReturnType<Engine['baseReadPage']>;
  baseRead(token:string,page:string,document:DocumentKind='page'){
    if(document==='editorial-rules')return this.readRules(token,page,undefined,true);
    if(document!=='page')fail('invalid_arguments');return this.baseReadPage(token,page);
  }
  private baseReadPage(token:string,page:string) {
    const s=this.session(token);if(!this.structuralWriter(s))fail('unavailable');
    return this.store.transaction(()=>{
      page=this.readTarget(s,page,this.graph(s));
      if(this.store.get(page)?.kind!=='page')fail('unavailable',{page,publishedBase:false,
        message:'This page has no published version: it exists only in your task branch, which read and draft_read show.'});
      const p=this.accessiblePage(s,page);
      if(p.memoir!=='system')this.ready(s,false);
      const missing=this.preparation(s,page).slice(0,-1).filter(q=>!this.publishedCredited(s,q));
      if(missing.length)return {status:'withheld' as const,missing:missing.map(q=>({id:q.id,title:q.title})),nextRead:{operation:'base_read',arguments:{page:missing[0].id}}};
      this.store.db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(`${s.id}:published`,p.id,p.revision,this.now());
      if(p.memoir===s.memoir){this.beginUsage(p.memoir);recordRead(this.store,p.memoir,p.id,s.id,true,this.now());}
      const shown=this.linkSpelling(s,p),markdown=this.renderPage(s,shown,false);
      this.writerInspection.remember(s,p,markdown);
      this.rememberReadLinks(s,shown);
      this.event(s.memoir,s.actor,'memoir',s.data.task??s.id,'published_base_delivered',{session:s.id,page,revision:p.revision,markdown});
      const opening=this.writerOpening(s,p);
      return {status:'delivered' as const,published:true,id:page,revision:p.revision,updated:p.updated,readAt:this.now(),proseCharacters:proseLength(p.body),openingCharacters:opening.openingCharacters,openingMinimumCharacters:opening.openingMinimumCharacters,markdown,writingCredit:false,
        sizeTarget:s.data.role==='editor'&&p.memoir===s.memoir?this.editor.publishedSize(s.data.task!,page):undefined};
    });
  }
  preparationStatus(token:string,page:string) {
    const s=this.session(token),branch=this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined;
    // changed marks an undelivered page this context read at an earlier revision
    // (#466); sizes give a breadcrumb before a deep read (#357).
    return this.preparation(s,this.readTarget(s,page,branch),branch,this.sharedSystemBoundary(s)).map(p=>this.systemPrepared(s,p)?{id:p.id,title:p.title,proseCharacters:proseLength(p.body),delivered:true}:{...this.missingList(s,[p])[0],proseCharacters:proseLength(p.body),delivered:false});
  }
  /** Required entry and previously consulted system help for the same intact
   * context. A release can change their prerequisites; ordinary pages stay
   * deliberate reads. Retired optional help is not resurrected. */
  systemRefreshPages(token:string,previousOnly=false) {
    const s=this.session(token);
    if(this.sharedSystemBoundary(s))return [];
    const pages=this.contexts.readingSessions(s).flatMap(session=>this.store.db.prepare('SELECT page FROM credits WHERE session=?').all(session).map(c=>String(c.page)));
    const previous=pages.filter(page=>{const p=this.store.get(page);return p?.kind==='page'&&p.memoir==='system'&&p.state==='active';});
    return previousOnly&&!previous.includes(s.data.entry)?[]:[...new Set([s.data.entry,...previous])];
  }
  /** Synchronous lexical inspection retained for offline callers. Production tools use findSemantic. */
  find(token:string,memoir:string,query:string) {
    const s=this.session(token);this.ready(s);if(!this.allowed(s,memoir))fail('unavailable');
    nonempty(query);
    return wordSearch(this.searchable(s,memoir),query);
  }
  /** Active pages find may offer: system pages only within the reader's view. */
  private searchable(s:RecordRow<Context>,memoir:string) {
    const pages=this.store.list<Page>('page',{memoir,state:'active'}).map(r=>r.data);
    return memoir==='system'?pages.filter(p=>!this.outsideView(s,p)):pages;
  }
  /** A system page with the passages this reading context receives (#701). */
  private systemView(s:RecordRow<Context>,p:Page):Page {
    const views=p.memoir==='system'?this.store.get('system')?.data.views?.[p.id]:undefined;
    return views?{...p,body:systemBody(p.body,views,this.teachingViews.get(s.id)??this.readerKind(s))}:p;
  }
  private readerKind(s:RecordRow<Context>) {
    return readerContext(s.data.role,s.data.role==='external'&&!s.data.delegatedAuthorization&&!!this.record(s.actor,'account').data.owner);
  }
  /** The groups a system page is for, when this context is not among them. */
  private outsideView(s:RecordRow<Context>,p:Page):string[]|undefined {
    const groups=p.memoir==='system'?this.store.get('system')?.data.readers?.[p.id]:undefined;
    if(!groups)return undefined;
    return readerContexts(groups).has(this.teachingViews.get(s.id)??this.readerKind(s))?undefined:groups;
  }
  async findSemantic(token:string,memoir:string,query:string,assertCaller:()=>void=()=>{}):Promise<SearchResult> {
    // Filter before body loading, embedding, coverage or ranking; no global vector scan.
    memoir=this.memoirReference(this.session(token),memoir);
    const authorized=()=>{assertCaller();const s=this.session(token);this.ready(s);if(!this.allowed(s,memoir))fail('unavailable');};
    authorized();nonempty(query);if(query.length>32000)fail('search_query_size','Use a query of at most 32000 characters.');
    this.configuredSearch();
    const pages=this.searchable(this.session(token),memoir);
    if(!this.search)return wordSearch(pages,query,this.searchFailure?'Search configuration or provider is unavailable; word matches only.':undefined);
    if(this.search.provider.supportsMemoir&&!this.search.provider.supportsMemoir(memoir))
      return wordSearch(pages,query,'This memoir is not enabled for the configured embedding provider; word matches only. No page or query text was sent.');
    const result=await this.search.find(pages,query,authorized,missing=>this.indexer?.missing(memoir,missing));
    // An asynchronous model call may overlap revocation, retirement or publication.
    authorized();
    const current=this.searchable(this.session(token),memoir);
    if(current.length!==pages.length||current.some((p,i)=>p.id!==pages[i].id||p.revision!==pages[i].revision))
      return wordSearch(current,query,'Pages changed while searching; current word matches only. Repeat find to refresh semantic coverage.');
    return result;
  }
  /** find: findSemantic with each match first named as read takes it. */
  async pageFind(token:string,memoir:string|undefined,query:string):Promise<SearchResult> {
    const s=this.session(token),found=await this.findSemantic(token,memoir??s.memoir,query);
    return {...found,matches:found.matches.map(m=>({page:this.pageSpelling(s.memoir,m.id),...m}))};
  }
  /** Admit an immutable source copy to a memoir: its readers can inspect it in full. */
  admitSource(memoir:string,actor:string,description:string,content:string):string {
    const source=id('s');
    this.store.put(row('source',source,memoir,{description,content,captured:this.now(),origin:actor},actor));
    this.event(memoir,actor,'memoir',source,'source_admitted',{description,content});
    return source;
  }
  private continuedReport(s:RecordRow<Context>){return s.data.role==='report'&&this.draftOwner(s)!==s.id;}
  sourceExcerpt(token:string,source:string,title:string,excerpt:string,key:string){
    const s=this.session(token);this.ready(s);
    return this.store.effect(s.id,key,['source_excerpt',source,title,excerpt],()=>{
      const staged=selectReportExcerpt(this.store,s,source,title,excerpt);
      const reading=this.continuedReport(s)
        ?'This session follows a handoff. Before review, use source_read on this new ID now or supply its own current receipts in evidencePassages.'
        :'Once you have checked the submission, this session needs no extra read of the new ID.';
      return {...staged,readingCredit:false,selection:'For this passage, cite only this ID and list it in publication_review.sources. Omit the original’s receipts. '+reading};
    });
  }
  private readableSource(s:RecordRow<Context>,id:string){
    const source=this.store.get(id);
    if(!source||!this.allowed(s,source.memoir)||(source.kind!=='source'&&!mayReadReportSource(this.store,s,source)))fail('unavailable');
    return source;
  }
  /** Citability says which memoir owns the source. It cannot authorize release. */
  private sourceSelection(s:RecordRow<Context>,kind:string) {
    return kind==='report-source'&&s.data.role==='report'
      ?{selection:'Restricted. citableHere means local. Check permission first. Selecting this ID releases its full title and text at commit. For mixed material use source_excerpt.'}:{};
  }
  private passageSource(s:RecordRow<Context>,source:string,archive?:string) {
    if(archive){const record=this.archival(s,archive).record(source,'source');return {record,metadata:sourceContentMetadata(record.data.content),selection:{}};}
    const access=this.store.db.prepare("SELECT id,memoir,kind,parent FROM records WHERE id=? AND kind IN ('source','report-source')").get(source);
    if(!access||!this.allowed(s,access.memoir as string)||(access.kind!=='source'&&!mayReadReportSource(this.store,s,access as unknown as RecordRow)))fail('unavailable');
    let value=this.passageSources.get(source);
    if(!value){
      const record=this.readableSource(s,source);value={record,metadata:sourceContentMetadata(record.data.content)};
      const retainedBytes=value.metadata.contentUtf8Bytes+Buffer.byteLength(JSON.stringify({...record,data:{...record.data,content:undefined}}));
      if(retainedBytes<=8*1024*1024){
        if(this.passageSources.size>=2)this.passageSources.delete(this.passageSources.keys().next().value!);
        this.passageSources.set(source,value);
      }
    }
    // Admission changes the current kind even while the text stays cached.
    return {...value,selection:this.sourceSelection(s,access.kind as string)};
  }
  /** Discovery only: content offsets never describe the serialized source wrapper. */
  sourceLocate(token:string,source:string,quote?:string,after=0,limit=20,version?:string,archive?:string) {
    const s=this.session(token);this.ready(s);const {record:r,metadata,selection}=this.passageSource(s,source,archive),content=r.data.content as string;
    if(!Number.isSafeInteger(after)||after<0||after>content.length||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('inspection_window');
    if(version!==undefined&&version!==metadata.contentSha256||after>0&&version===undefined)fail('inspection_changed',internal(s.data.role)
      ?{message:'Pass this source content version when continuing discovery.',nextRead:{operation:'source_locate',arguments:{source,...(quote===undefined?{}:{quote}),after,limit,version:metadata.contentSha256,...(archive?{archive}:{})}}}
      :'Pass the source content version when continuing discovery.');
    if(quote!==undefined){nonempty(quote);if(quote.length>4000)fail('inspection_window');}
    const matches:{offset:number;end:number}[]=[];let cursor=after,nextOffset:number|null=null;
    if(quote!==undefined)while(cursor<=content.length){
      const offset=content.indexOf(quote,cursor);if(offset<0)break;
      if(matches.length===limit){nextOffset=offset;break;}
      matches.push({offset,end:offset+quote.length});cursor=offset+1;
    }
    // Discovery context, not a passage: it creates no receipt and grants no reading credit.
    const side=Math.min(80,Math.floor(3200/Math.max(1,matches.length)));
    const located=matches.map(({offset,end})=>({offset,end,preceding:wholeUnits(content,offset-side,offset),following:wholeUnits(content,end,end+side)}));
    // Without a quote locate always repeats the source details; with one, an
    // internal context that already received them with a passage gets the matches.
    const repeated=quote!==undefined&&this.sourceDetailsDelivered(s,source,metadata.contentSha256,archive);
    return {source,citableHere:r.memoir===s.memoir,...repeated?{sourceDetails:deliveredSourceDetails}:{...selection,description:r.data.description,captured:r.data.captured,origin:r.data.origin,...(r.data.importedAttribution?{importedAttribution:r.data.importedAttribution}:{}),...metadata},
      version:metadata.contentSha256,totalCharacters:content.length,...repeated?{}:{offsetUnits:'UTF-16 code units',format:'source content'},
      ...(quote===undefined?{}:{matches:located,nextOffset}),readingCredit:false};
  }
  /** An internal context keeps its whole transcript, so source details it
   * received with a passage of this version need not be repeated. */
  private sourceDetailsDelivered(s:RecordRow<Context>,source:string,version:string,archive?:string) {
    return internal(s.data.role)&&this.store.list('source-passage',{actor:s.id,parent:source}).some(p=>p.data.version===version&&p.data.archive===archive);
  }
  /** An exact original-content passage. Its receipt proves only this delivery,
   * never full-source consultation or semantic support for a proposed claim. */
  sourcePassage(token:string,source:string,version:string,offset=0,limit=8000,archive?:string) {
    const s=this.session(token);this.ready(s);const {record:r,metadata,selection}=this.passageSource(s,source,archive),content=r.data.content as string;
    if(version!==metadata.contentSha256)fail('inspection_changed',internal(s.data.role)
      ?{message:'Use this source content version. source_read_part versions name its JSON text, not its content.',nextRead:{operation:'source_passage',arguments:{source,version:metadata.contentSha256,offset,limit,...(archive?{archive}:{})}}}
      :'Locate the source again and use its content version.');
    if(!Number.isSafeInteger(offset)||offset<0||offset>=content.length||!Number.isSafeInteger(limit)||limit<1||limit>16000)fail('inspection_window');
    const end=Math.min(content.length,offset+limit),receipt=`passage_${digest(JSON.stringify([s.id,source,version,offset,end,...(archive?[archive]:[])]))}`;
    const scope={source,version,offset,end,...(archive?{archive}:{})},repeated=this.sourceDetailsDelivered(s,source,version,archive);
    this.store.put(row('source-passage',receipt,s.memoir,scope,s.id,source));
    // Coverage is reported, never credited: passages stay separate from full-source
    // consultation even when together they span the whole original (#467).
    let covered=0;
    for(const [from,to] of this.store.list('source-passage',{actor:s.id,parent:source}).filter(p=>p.data.version===version&&p.data.archive===archive).map(p=>[p.data.offset,p.data.end]).sort((a,b)=>a[0]-b[0]))
      if(from<=covered)covered=Math.max(covered,to);
    const result={...scope,receipt,citableHere:r.memoir===s.memoir,text:content.slice(offset,end),
      ...repeated?{sourceDetails:deliveredSourceDetails}:{...selection,description:r.data.description,captured:r.data.captured,origin:r.data.origin,...(r.data.importedAttribution?{importedAttribution:r.data.importedAttribution}:{}),...metadata},
      totalCharacters:content.length,nextOffset:end<content.length?end:null,partial:offset!==0||end!==content.length,
      passagesCoverSource:covered>=content.length,fullSourceCredit:!archive&&!!this.store.get(`${s.id}:source:${source}`),...repeated?{}:{offsetUnits:'UTF-16 code units',format:'source content'}};
    this.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',s.data.task??s.id,'source_passage_read',result);
    return result;
  }
  private reviewPassages(s:RecordRow<Context>,sources:string[],selected:string[]) {
    // A content version selects every passage of it this context received
    // from the review's sources; credit stays per receipt (#761).
    const receipts=selected.flatMap(entry=>{
      if(!/^[0-9a-f]{64}$/.test(entry))return [entry];
      const held=sources.flatMap(source=>this.store.list('source-passage',{actor:s.id,parent:source})).filter(p=>p.data.version===entry&&!p.data.archive).map(p=>p.id);
      if(!held.length)fail('source_passage_unread',{version:entry,message:'No source_passage of this content version from this review’s sources was delivered in this context. Read the passages here, or name receipts.'});
      return held;
    });
    return [...new Set(receipts)].map(receipt=>{
      const r=this.store.get(receipt);
      if(r?.kind!=='source-passage'||r.actor!==s.id||r.data.archive)fail('source_passage_unread',`${receipt} is not a passage receipt delivered in this context. Use receipts source_passage returned here.`);
      // The receipt is this context's own, so naming its source discloses nothing (#532).
      if(!sources.includes(r.data.source))fail('source_passage_unread',`Receipt ${receipt} is for source ${r.data.source}, which this review's sources omit. Leave out receipts for unselected sources. An excerpt has its own ID and cannot use the original’s receipt. Select a source only if you intend readers to see its full title and text.`);
      const {metadata}=this.passageSource(s,r.data.source);
      if(r.data.version!==metadata.contentSha256)fail('source_passage_unread','Read the current original passage again before reviewing.');
      return {receipt,...r.data};
    });
  }
  sourceRead(token:string,source:string,archive?:string) {
    const s=this.session(token);this.ready(s);const r=archive?this.archival(s,archive).record(source,'source'):this.readableSource(s,source);
    if(!archive&&s.data.role==='report')this.store.put(row('source-credit',`${s.id}:source:${source}`,s.memoir,{source},s.id,source));
    this.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',s.data.task??s.id,'source_read',{source,...(archive?{archive}:{}),data:r.data});
    return {id:r.id,...r.data,citableHere:r.memoir===s.memoir,...this.sourceSelection(s,r.kind),...sourceContentMetadata(r.data.content)};
  }
  /** A bounded part's JSON text. A worker reads it with the handles the
   * result encoder gives a whole result, which cannot reach inside text (#867). */
  partText(s:RecordRow<Context>,value:unknown,verbatimText=false) {
    return JSON.stringify(internal(s.data.role)?presentResult(this.store,value,readerNames(this,s),true,verbatimText,s.data.remoteHandleScope):value);
  }
  /** Merged delivery intervals are in order. A delivered tail can still leave a gap. */
  firstUnreadOffset(intervals:[number,number][]) {
    return intervals[0][0]>0?0:intervals[0][1];
  }
  /** Complete delivery is scoped to this context and exact serialized value. */
  inspectPart(s:RecordRow<Context>,kind:string,identity:string,text:string,offset=0,limit=8000,version?:string) {
    if(!Number.isSafeInteger(offset)||offset<0||offset>=text.length||!Number.isSafeInteger(limit)||limit<1||limit>16000)fail('inspection_window');
    const checksum=digest(text);
    if(version!==undefined&&version!==checksum||offset>0&&version===undefined)fail('inspection_changed',internal(s.data.role)&&offset===0
      ?`This version does not match this JSON text. At offset 0 omit version, then pass the version each part returns.${kind==='source'?' source_locate content versions do not apply here.':''}`
      :'Start at offset 0, then pass the returned version with every subsequent part.');
    const key=`${s.id}:inspection:${kind}:${identity}`;
    const previous=this.store.get(key)?.data;
    const intervals:[number,number][]=[...(previous?.version===checksum?previous.intervals:[]),[offset,Math.min(text.length,offset+limit)]];
    intervals.sort((a,b)=>a[0]-b[0]);
    const merged:[number,number][]=[];
    for(const range of intervals){const last=merged.at(-1);if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push([...range]);}
    const complete=merged.length===1&&merged[0][0]===0&&merged[0][1]===text.length;
    this.store.put(row('inspection-credit',key,s.memoir,{version:checksum,intervals:merged,complete},s.id,identity));
    const end=Math.min(text.length,offset+limit);
    return {version:checksum,offset,totalCharacters:text.length,text:text.slice(offset,end),nextOffset:end<text.length?end:null,complete,
      firstUnreadOffset:complete?null:this.firstUnreadOffset(merged),offsetUnits:'UTF-16 code units',format:'JSON text'};
  }
  sourceReadPart(token:string,source:string,offset=0,limit=8000,version?:string,archive?:string) {
    const s=this.session(token);this.ready(s);const r=archive?this.archival(s,archive).record(source,'source'):this.readableSource(s,source);
    const text=this.partText(s,{id:r.id,...r.data,citableHere:r.memoir===s.memoir,...sourceContentMetadata(r.data.content)});
    const part=this.inspectPart(s,archive?'archive-source:'+archive:'source',source,text,offset,limit,version);
    if(!archive&&part.complete&&s.data.role==='report')this.store.put(row('source-credit',`${s.id}:source:${source}`,s.memoir,{source},s.id,source));
    this.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',s.data.task??s.id,'source_part_read',{source,...(archive?{archive}:{}),...part});
    return {source,...part,...offset===0?this.sourceSelection(s,r.kind):{}};
  }
  sourceReadReference(token:string,page:string,reference:string,revision?:string,locate=false) {
    const s=this.session(token);this.ready(s);
    return this.store.snapshot(()=>{
      const branch=this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined;
      page=this.readTarget(s,page,branch);
      const p=branch?.get(page)??this.accessiblePage(s,page);if(!this.allowed(s,p.memoir))fail('unavailable');
      if(p.memoir!=='system')requireAvailable(this.store,p.memoir);
      revision??=this.contexts.readingSessions(s).map(session=>this.store.get(`${session}:links:${page}`)?.data.revision).find(value=>value===p.revision);
      if(p.revision!==revision)fail('stale_reference','The page changed. Read it again before following its reference.');
      // preparation() already refused any page outside this context's view, so naming the missing ones discloses nothing (#466).
      const pages=this.preparation(s,page,branch),missing=pages.filter(required=>!this.credited(s,required));
      if(missing.length)fail('reference_preparation',{page,missing:this.preparationReasons(this.missingList(s,missing),pages),
        nextRead:{operation:'read',arguments:{page:missing[0].id}},message:'Read the page and its current required preparation before following its reference.'});
      const source=citations(p.body).get(reference);
      if(!source)fail('reference_unavailable');
      return {page,reference,revision,source:locate?this.sourceLocate(token,source):this.sourceRead(token,source)};
    });
  }
  archival(s:RecordRow<Context>,archive:string){return new ArchiveReader(this,s,archive);}
  archiveCommand(token:string,memoir:string|undefined,archive:string|undefined,command:string,args:any) {
    return this.store.snapshot(()=>{
      const s=this.session(token);this.ready(s,false);const unit=this.store.unit;
      if(memoir!==undefined&&this.memoirReference(s,memoir)!==unit.memoir||!this.allowed(s,unit.memoir))fail('unavailable');
      if(command==='archives')return archive?this.archival(s,archive).output(this.archival(s,archive).list(args.after,args.limit)):
        {archives:unit.archivalScopes.filter(a=>this.allowed(s,a.scope)).map(a=>({archive:archiveName(a),historical:true,next:{operation:'archives',arguments:{archive:archiveName(a)}}}))};
      if(!archive)fail('unavailable');const reader=this.archival(s,archive),history=reader.history();let result:any;
      if(command==='page_history')result=history.pageHistory(reader.page(args.page,args.snapshot??args.before),args.before,args.limit);
      else if(command==='history_read')result=history.read(reader.page(args.page,args.snapshot),args.snapshot);
      else if(command==='passage_history')result=history.passage(reader.page(args.page,args.snapshot),args.quote,args.snapshot,args.limit);
      else if(command==='publication_read')result=history.publication(args.publication,args.summaryOnly);
      else if(command==='source_read')result=this.sourceRead(token,args.source,archive);
      else if(command==='source_read_part')result=this.sourceReadPart(token,args.source,args.offset,args.limit,args.version,archive);
      else if(command==='source_locate')result=this.sourceLocate(token,args.source,args.quote,args.after,args.limit,args.version,archive);
      else if(command==='source_passage')result=this.sourcePassage(token,args.source,args.version,args.offset,args.limit,archive);
      else if(command==='task_inspect')result=reader.taskInspect(args.task);
      else if(command==='task_history')result=reader.taskHistory(args.task,args.after,args.limit,args.type);
      else if(command==='task_history_event')result=reader.taskEvent(args.task,args.event,args.offset,args.limit);
      else fail('unavailable');
      return reader.output(['page_history','history_read','passage_history'].includes(command)?reader.historyResult(result,args.snapshot):result,args.snapshot);
    });
  }
  private history(token:string) {
    const s=this.session(token);this.ready(s,false);
    return new History(this.store,s.id,memoir=>this.allowed(s,memoir),page=>
      this.store.get(page)?.state==='active'&&this.preparation(s,page).every(p=>this.publishedCredited(s,p)),data=>
      this.event(s.memoir,s.actor,internal(s.data.role)&&s.data.role!=='editor'?'memoir':'private',s.data.task??s.id,'history_delivered',{session:s.id,...data as object}),s.data.role==='external',this.contexts.readingSessions(s),
      this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?'base_read':'read',s.data.remoteHandleScope,undefined,s.memoir);
  }
  pageHistory(token:string,page:string,before?:string,limit=20) {
    return this.store.snapshot(()=>{const s=this.session(token);return this.history(token).pageHistory(this.readTarget(s,page),before,limit);});
  }
  historyRead(token:string,page:string,snapshot:string,names?:Record<string,string>) {
    return this.store.snapshot(()=>{
      const session=this.session(token);page=this.readTarget(session,page);
      const result=this.history(token).read(page,snapshot);
      if(result.status==='delivered'){
        const s=this.session(token),p=this.record(result.revision,'revision').data.page;
        const shown=this.linkSpelling(s,p,names);result.markdown=this.renderPage(s,shown,s.data.role==='external');
        this.rememberReadLinks(s,shown);
        // A delivered last-live snapshot acknowledges retirement without
        // pretending that historical text is a current page read.
        if(this.store.get(page)?.state==='retired'&&this.store.get(`retirement:${page}`)?.data.snapshot===snapshot)this.recordEditorialRead(s,page);
        return {...result,doorBindings:this.deliveredDoors(s,shown)};
      }
      return result;
    });
  }
  passageHistory(token:string,page:string,quote:string,snapshot?:string,limit=100) {
    return this.store.snapshot(()=>{const s=this.session(token);return this.history(token).passage(this.readTarget(s,page),quote,snapshot,limit);});
  }
  publicationRead(token:string,publication:string,summaryOnly=false) {
    return this.store.snapshot(()=>this.history(token).publication(publication,summaryOnly));
  }
  structuralWriter(s:RecordRow<Context>) {return s.data.role==='editor'&&!!s.data.task;}
  private writable(s:RecordRow<Context>) {
    this.ready(s);
    if(!(s.data.role==='report'||this.structuralWriter(s))||!s.data.task||s.memoir==='system')fail('write_authority',{role:s.data.role,
      message:'Only ordinary scribes and direct editors write pages, and never system memory. This session cannot; raise a report about the change instead.'});
    if(this.batches.publishedReport(s.data.task))fail('write_authority',{closedWriting:true,message:'This report has already published its one coherent update. Continue only the remaining issue records, confirmations and final reply; a fresh session cannot publish again.'});
    if(s.data.closedWriting)fail('write_authority',{closedWriting:true,message:
      'Page writing closed for this session at its publication: one session publishes once. Nothing was saved. published names what this session published; every draft active then was published and reverted drafts were not kept, so nothing remains drafted. Describe further page changes, including reverted ones, in session_handoff so the next session of this task can draft them; otherwise continue with the closing steps.',
      published:this.store.list('publication',{parent:s.data.task}).filter(p=>p.data.session===s.id)
        .map(p=>({publication:p.id,pages:[...p.data.candidate.map((c:Page)=>c.id),...(p.data.retired??[]).map((c:Page)=>c.id)]})),activeDrafts:[]});
    this.funding.checkTaskResources(s.data.task);
  }
  /** How many page graph branches were read: tests count work with it (#877). */
  graphBuilds=0;
  private branches={generation:-1,held:new Map<string,Branch>()};
  /** The session's page graph (page-graph.ts). Inside one transaction every
   * call shares one read of its branch until a page, draft or retirement is
   * written, and each caller gets its own copies to change. */
  private graph(s:RecordRow<Context>):PageGraph {
    const owner=this.draftOwner(s),key=JSON.stringify([owner,s.memoir,this.structuralWriter(s)]);
    if(!this.store.inTransaction||this.branches.generation!==this.store.generation)this.branches={generation:this.store.generation,held:new Map()};
    let branch=this.branches.held.get(key);
    if(!branch){branch=this.branch(s,owner);if(this.store.inTransaction)this.branches.held.set(key,branch);}
    return new PageGraph(branch);
  }
  private branch(s:RecordRow<Context>,owner:string):Branch {
    this.graphBuilds++;
    const pages=new Map(this.store.list<Page>('page',{memoir:s.memoir,state:'active'}).map(r=>[r.id,r.data])),removed=new Set<string>();
    for(const d of this.store.list<Page>('draft',{actor:owner,state:'active'})){
      if(this.store.get(d.parent)?.state==='retired')fail('page_retired','This draft refers to a retired page. Revert it and investigate its history before editing current memory.');
      pages.set(d.parent,d.data);
    }
    for(const d of this.store.list('retire-draft',{actor:owner,state:'active'})){pages.delete(d.parent);removed.add(d.parent);}
    const branch=new Branch(this.store,s.memoir,pages,removed);
    // A structural branch derives parents from its own memoir's canonical
    // links; a page of another memoir keeps its published parent.
    if(this.structuralWriter(s)){
      const parents=new Map<string,string>();for(const p of pages.values())for(const l of p.links)if(!l.door)parents.set(l.target,p.id);
      for(const p of pages.values())if(p.memoir===s.memoir){const parent=parents.get(p.id)??null;if(parent!==p.parent){p.parent=parent;p.revision=contentRevision({...p,body:branch.body(p)});}}
    }
    return branch;
  }
  private linkBindings(p:Page,ordinary=false,s?:RecordRow<Context>,graph?:Pick<Map<string,Page>,'get'>):[string,string][] {
    const visible=ordinary?stripDefinitions(p.body,true):p.body;
    return [...this.recommendationBindings(p,s,graph),...wikiLinks(p.body,p.links.length).flatMap(match=>{
      const explicit=p.memoir==='system'?this.store.get<Page>(match[2]):undefined;
      const target=p.links[match.binding]?.target??(explicit?.kind==='page'&&explicit.memoir==='system'?explicit.id:undefined);
      if(visible.slice(match.index,match.index+match[0].length)!==match[0])return [];
      return target?[[match[2],target] as [string,string]]:[];
    })];
  }
  /** The readable names this memoir's configured bindings give connected
   * memoirs. A grant keeps its name when the target memoir is retitled. */
  linkScopes(memoir:string) {return readingBindings(this.store,memoir);}
  /** The memoir names internal readers use, as outside readers name memoirs
   * rather than by ID: the memoir and its private editor memory
   * by their names' slugs, and connected memoirs by the bindings its links
   * spell. Naming grants no access. */
  memoirNames(memoir:string) {
    const names=this.ownNames(memoir);
    for(const [name,id] of this.linkScopes(memoir))if(!names.has(name))names.set(name,id);
    return names;
  }
  /** Own names cannot shadow retained identity-bound routes after a retitle. */
  private ownNames(memoir:string) {
    const m=this.memoir(memoir).data,names=new Map<string,string>(),reserved=reservedReadingNames(this.store,memoir);
    const ordinary=this.store.get(m.budget)?.kind==='memoir'?this.memoir(m.budget).data.name:m.name;
    for(const [title,id] of [[memoirSlug(m.name),memoir],...(m.kind==='editor'?[[memoirSlug(ordinary),m.budget]]:[]),...this.editorMemoryNames(memoir,memoirSlug(ordinary))])if(typeof id==='string'&&this.store.get(id)?.kind==='memoir'){
      const base=`${title.slice(0,43)}-${id.slice(-12)}`;let name=title,n=2;
      // A later local retitle cannot shadow an existing identity-bound route.
      if(reserved.has(name)&&reserved.get(name)!==id||names.has(name)&&names.get(name)!==id){name=base;while(reserved.has(name)||names.has(name))name=`${base}-${n++}`;}
      names.set(name,id);
    }
    return names;
  }
  /** Private editor name for a reader calling its ordinary memoir `label`.
   * Naming grants no access. Retired guidance is available only as archives. */
  editorMemoryNames(memoir:string,label:string):[string,string][] {
    const editor=this.memoir(memoir).data.editor;
    return typeof editor==='string'&&this.store.get(editor)?.kind==='memoir'?[[`${label}-editor-memory`,editor]]:[];
  }
  /** A memoir's name for an internal reader of `memoir`; its ID only when unnamed. */
  memoirLabel(memoir:string,target:string) {
    return [...this.memoirNames(memoir)].find(([,id])=>id===target)?.[0]??target;
  }
  /** A page as internal readers name it: `sys_…` for system teaching, its
   * name in `memoir`, otherwise memoir-name:page-name. A selected branch or
   * snapshot supplies its own name, which may differ from the published one. */
  pageSpelling(memoir:string,page:string,graph?:Map<string,Page>) {
    const p=graph?.get(page)??this.store.get<Page>(page)?.data;
    if(!p||p.memoir==='system')return page;
    const scope=p.memoir===memoir?'':this.memoirLabel(memoir,p.memoir);
    return scope===p.memoir?page:`${scope&&`${scope}:`}${p.name}`;
  }
  /** An internal reader names a page as outside commands do (#742): by its
   * name in the assigned memoir, or as memoir-name:page-name. */
  private namedTarget(s:RecordRow<Context>,spelling:string,graph?:Map<string,Page>) {
    try{return this.contexts.scopedSpelling(undefined,s.memoir,this.memoirNames(s.memoir),spelling,(memoir,name)=>this.contexts.scopedName(s,memoir,name,false,undefined,graph));}
    catch(error){if(error instanceof MemoirError&&error.code==='unavailable')return undefined;throw error;}
  }
  /** A worker's page argument with an explicit memoir, resolved exactly as
   * outside commands resolve it (#742), retired identities and snapshots
   * included. The memoir is a name or ID; a page ID in it is still accepted. */
  memoirPage(token:string,memoir:string,page:string,includeRetired=false,snapshot?:string) {
    const s=this.session(token),target=this.memoirReference(s,memoir);if(!this.allowed(s,target))fail('unavailable');
    const graph=this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined,known=graph?.get(page)??this.store.get<Page>(page)?.data;
    if(known&&known.memoir===target)return page;
    return this.contexts.scopedSpelling(target,s.memoir,this.memoirNames(s.memoir),page,(memoir,name)=>this.contexts.scopedName(s,memoir,name,includeRetired,snapshot,graph));
  }
  /** A memoir argument from an internal reader: an ID or a memoirNames name. */
  memoirReference(s:RecordRow<Context>,reference:string) {
    return s.data.role==='external'||this.store.get(reference)?.kind==='memoir'?reference:this.memoirNames(s.memoir).get(reference)??reference;
  }
  /** Each name the writer's drafts link with no page yet, and the ID that
   * page takes when drafted, so a parent can link a child before drafting it
   * (D-251, #809). */
  private pendingLinks(s:RecordRow<Context>,graph:Map<string,Page>) {
    const pending=new Map<string,string>();
    for(const d of this.store.list('draft',{actor:this.draftOwner(s),state:'active'})){
      const p=graph.get(d.parent as string);if(p?.memoir!==s.memoir)continue;
      for(const m of wikiLinks(p.body,p.links.length)){const target=p.links[m.binding]?.target;if(target&&!graph.has(target)&&!optionalDoor(this.store,s.memoir,target))pending.set(m[2],target);}
    }
    return pending;
  }
  private resolveLinks(memoir:string, body:string, graph:PageGraph, bindings:[string,string][]=[], pending=()=>new Map<string,string>(),session?:RecordRow<Context>,representations:[string,string][][]=[bindings],shownRetired=new Set<string>()) {
    const bound=new Map(bindings),used=new Map<string,number>(),capacity=new Map<string,number>();
    for(const [,target] of representations.find(group=>group.length)??[])capacity.set(target,(capacity.get(target)??0)+1);
    let scopes:Map<string,string>|undefined,names:Map<string,string>|undefined;
    // The same grant publication requires; a link never creates access.
    const reach=readingReach(this.store,memoir,false);
    const linkable=(p:Page)=>reach.memoirs.has(p.memoir);
    return wikiLinks(body).map(m=>{
      const raw=m[2];
      if(retiredName(raw)!==undefined)fail('retired_link',`[[${raw}]] links a retired page, which cannot be a link target. Link a live page by its name, or remove the link.`);
      const choices=new Set(bindings.filter(([name])=>name===raw).map(([,target])=>target));
      const foreignChoices=[...choices].map(id=>optionalDoor(this.store,memoir,id));
      const retained=(representations.find(group=>group.some(([name])=>name===raw))??bindings).filter(([name])=>name===raw);
      const boundId=foreignChoices.some(Boolean)?retained.find(([,target])=>(used.get(target)??0)<(capacity.get(target)??0))?.[1]??bound.get(raw):bound.get(raw);
      const retainedForeign=optionalDoor(this.store,memoir,raw)??(boundId?optionalDoor(this.store,memoir,boundId):undefined);
      const observed=!retainedForeign&&session?this.foreignObserved(session,raw):undefined;
      if(observed&&observed.memoir!==memoir)fail('foreign_read_required','Open this foreign target through the assigned memoir’s own route before authoring a door.');
      const foreign=retainedForeign??observed;
      if(foreign){if(!m[1])fail('foreign_optional_only');used.set(foreign.binding,(used.get(foreign.binding)??0)+1);return {target:foreign.binding,door:true};}
      // Preserve a delivered/stored optional identity without reopening it.
      // Publication compares against the published edge inventory, so a new
      // or duplicated door still requires current authority.
      const retired=!graph.has(raw)&&!!boundId&&!graph.has(boundId)&&!!this.store.get(boundId);
      if(m[1]&&boundId&&!retired)return {target:boundId,door:true};
      let p=graph.get(raw)??graph.get(bound.get(raw)??'')??graph.named(memoir,raw)[0];
      // [[memoir-name:page-name]] names a connected memoir through this
      // memoir's own binding (#282). Names have no colon, so this is unambiguous.
      const scoped=p?null:/^([^:]+):(.+)$/.exec(raw),target=scoped&&(scopes??=this.linkScopes(memoir)).get(scoped[1]);
      if(target)p=graph.named(target,scoped![2])[0];
      // A plain name means the live page with that name, never a retired page
      // it was once bound to (#954). A writer not yet shown that the bound page
      // is retired copies its old name: it rereads rather than silently follow
      // the name to an unrelated page (Manual: reorganization.md).
      if(retired&&!shownRetired.has(boundId!))fail('retired_link',`[[${raw}]] was bound to a page since retired. Reread this page: that link now shows as [[${retiredLink(raw)}]], and a plain name links the live page with that name.`);
      if(!p||!linkable(p)) {
        if(retired)fail('retired_link',`[[${raw}]] was bound to a page since retired, and no live page has that name. Link a live page, or remove the link.`);
        // A title, or a name from before colons were dropped, names its page's
        // corrected spelling; nothing is guessed into the stored link.
        const named=(home:string,spelling:string)=>{const name=pageName(spelling);return name?graph.named(home,name).find(linkable):undefined;};
        // A name no page has yet is a page still to draft: the link stays in
        // the private draft, binds when that page is drafted and is refused
        // at review until then (D-251). An ID or scoped spelling never is.
        const unwritten=!scoped&&!raw.includes('|')&&!/^sys_|^[a-z]+_[0-9a-f]{32}$/.test(raw);
        if(unwritten&&pageName(raw)===raw)return {target:(names??=pending()).get(raw)??(boundId&&!this.store.get(boundId)?boundId:id('p')),door:!!m[1]};
        const corrected=target&&named(target,scoped![2])?`${scoped![1]}:${named(target,scoped![2])!.name}`:named(memoir,raw)?.name??(unwritten&&pageName(raw)||undefined);
        if(corrected)fail('link_target',`Unknown page reference ${raw}. Link it as [[${corrected}]]: a page name is its title lowercased, with dashes for spaces and without : | [ ].`);
        // Keep the same refusal without implying an alias target exists or is accessible.
        if(raw.includes('|'))fail('link_target','Wiki aliases are not supported. Use [[page-name]] with a known target, and keep the readable label and reason to visit in prose beside the link. Read sys_publish for the draft format.');
        const connected=[...(scopes??=this.linkScopes(memoir)).keys()].filter(name=>name!=='system');
        fail('link_target',`Unknown page reference ${raw}. Link a page of this memoir as [[page-name]], and a page of a connected memoir as [[memoir-name:page-name]]${connected.length?` (connected: ${connected.join(', ')})`:'; this memoir has no connected memoir'}.`);
      }
      return {target:p.id,door:!!m[1]};
    });
  }
  /** A page a writer names: its name in the assigned memoir (with or
   * without [[ ]]), including a page only this writer has drafted, or the ID
   * an engine caller passes. */
  private writeTarget(s:RecordRow<Context>,page:string) {
    if(typeof page!=='string'||this.store.get(page)?.kind==='page'||this.store.get(`${this.draftOwner(s)}:${page}`))return page;
    const name=/^\[\[(.+)\]\]$/.exec(page)?.[1]??page;
    const drafted=this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'}).filter(d=>d.memoir===s.memoir&&d.data.name===name);
    if(drafted.length===1)return drafted[0].parent as string;
    const named=this.namedTarget(s,name,this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined);
    if(named&&(this.store.get<Page>(named)?.memoir??s.memoir)===s.memoir)return named;
    // A staged retirement leaves the candidate graph, but its writer still
    // needs the emitted name to prepare the now-empty proposed edit path.
    const retiring=this.structuralWriter(s)?this.store.list('retire-draft',{memoir:s.memoir,actor:this.draftOwner(s),state:'active'}).flatMap(r=>{
      const published=this.store.get<Page>(r.parent);
      return published?.kind==='page'&&published.state==='active'&&published.memoir===s.memoir&&published.data.name===name?[published.id]:[];
    }):[];
    return retiring.length===1?retiring[0]:page;
  }
  readDocument(token:string,page:string,document:'editorial-rules',revision?:string,names?:Record<string,string>):ReturnType<Engine['readRules']>;
  readDocument(token:string,page:string,document?:'page',revision?:string,names?:Record<string,string>):ReturnType<Engine['read']>;
  readDocument(token:string,page:string,document:DocumentKind='page',revision?:string,names?:Record<string,string>){
    if(document==='page'){if(revision!==undefined)fail('invalid_arguments','Use history_read for a retained page revision.');return this.read(token,page,names);}
    if(document!=='editorial-rules')fail('invalid_arguments');
    return this.readRules(token,page,revision);
  }
  private readRules(token:string,page:string,revision?:string,publishedOnly=false){
    return this.store.transaction(()=>{
    const s=this.session(token),branch=!revision&&!publishedOnly&&this.structuralWriter(s)&&!s.data.remoteCredentialHash&&!s.data.delegatedAuthorization?this.graph(s):undefined;
    const target=this.readTarget(s,page,branch),p=branch?.get(target)??this.store.get<Page>(target)?.data;
    if(!p||![this.store.unit.memoir,this.store.unit.editor.scope].includes(p.memoir)||!this.allowed(s,p.memoir))fail('unavailable');
    const held=branch&&p.memoir===s.memoir?this.companions.drafts(s).find(d=>d.parent===target):undefined;
    const retained=held?this.companions.readDraft(s,target):undefined;
    const c=revision?this.store.get(revision):this.store.get(`companion:${target}`);
    if(revision&&(c?.kind!=='companion-revision'||c.memoir!==p.memoir||c.parent!==target))fail('unavailable');
    if(!revision&&!held){this.recordEditorialRead(s,target,true);this.companions.receivedDocument(s,target);}
    return {page:target,document:'editorial-rules' as const,revision:retained?.revision??c?.data.revision??null,markdown:retained?.markdown??this.companions.markdown(c?.data??{},s.data.remoteHandleScope),present:!!(held?.data??c?.data)?.text,...(retained?{draft:true,base:retained.base}:{}),...(revision?{history:c!.data}:{history:this.store.list('companion-revision',{memoir:p.memoir,parent:target}).slice(-100).map(r=>({revision:r.id,publication:r.data.publication,at:r.data.at,removed:r.data.text===null}))}),writingCredit:false};
    });
  }
  prepareEdit(token:string,page:string,parent?:string) {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    const graph=this.graph(s),p=graph.get(page),retired=this.store.get(`${this.draftOwner(s)}:retire:${page}`)?.state==='active';if(!p&&!retired)fail('unavailable');
    const path=this.companions.state(s,page,graph,parent);
    if(this.structuralWriter(s)){
      if(retired)this.requirePublishedRead(s,page,this.preparation(s,page));
      else this.requireRead(s,page,this.preparation(s,page,graph).filter(p=>this.store.get(p.id)?.kind==='page'));
    }
    else for(const entry of [...path.old,...path.proposed]){
      if(this.store.get(entry.page)?.kind==='page')this.requireRead(s,entry.page,this.preparation(s,entry.page));
    }
    // Policy inspection grants no draft-body credit. A complete publication
    // review can deliver retained drafts before this context edits them.
    return this.companions.prepare(s,page,graph,parent);
  }
  private ruleWrite(s:RecordRow<Context>,page:string){
    if(!this.structuralWriter(s))fail('companion_policy_authority','Only an editor may change editorial rules.');
    this.reorganizationState(s);if(this.store.get(page)?.kind==='page')this.requireProtection(s,page);
  }
  draft(token:string,page:string|null,markdown:string,key:string,document:'editorial-rules'):ReturnType<Companions['draft']>;
  draft(token:string,page:string|null,markdown:string,key:string,document?:'page'):ReturnType<Engine['saveDraft']>;
  draft(token:string,page:string|null,markdown:string,key:string,document:DocumentKind='page') {
    const s=this.session(token);this.writable(s);if(page)page=this.writeTarget(s,page);
    if(document==='editorial-rules')return this.store.effect(s.id,key,['draft',page,markdown,document],()=>{if(!page)fail('invalid_arguments','Editorial rules belong to a named page.');this.ruleWrite(s,page);return this.companions.draft(s,page,markdown,this.graph(s));});
    if(document!=='page')fail('invalid_arguments');
    return this.store.effect(s.id,key,['draft',page,markdown],()=>this.saveDraft(s,page,markdown));
  }
  /** Replace exact passages of the version a writer read, without resending
   * the page (#351). The base is this writer's held draft, otherwise the
   * published page or a reorganization's branch version.
   * Without a revision the edit applies to the current version, which the
   * reading checks below require this context to have received; an exact
   * passage applies only where it occurs once there.
   * The resulting complete markdown is saved with every draft_write check. */
  draftEdit(token:string,page:string,revision:string|undefined,edits:{old:string;new:string}[],key:string,document:'editorial-rules'):ReturnType<Companions['draft']>;
  draftEdit(token:string,page:string,revision:string|undefined,edits:{old:string;new:string}[],key:string,document?:'page'):ReturnType<Engine['saveDraft']>;
  draftEdit(token:string,page:string,revision:string|undefined,edits:{old:string;new:string}[],key:string,document:DocumentKind='page') {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    if(document==='editorial-rules')return this.store.effect(s.id,key,['draft_edit',page,revision,edits,document],()=>{this.ruleWrite(s,page);return this.companions.edit(s,page,revision,edits,this.graph(s));});
    if(document!=='page')fail('invalid_arguments');
    return this.store.effect(s.id,key,['draft_edit',page,revision,edits],()=>{
      const owner=this.draftOwner(s),reorganizing=this.structuralWriter(s);
      if(this.store.get(`${owner}:retire:${page}`)?.state==='active')fail('retirement_drafted','Revert the retirement before editing this page.');
      const held=!reorganizing&&this.store.get<Page>(`${owner}:${page}`)?.state==='active';
      const published=this.store.get<Page>(page)?.kind==='page'?this.accessiblePage(s,page):undefined;
      const graph=reorganizing||held?this.graph(s):undefined,current=graph?.get(page)??published;
      if(!current)fail('unavailable');
      revision??=current.revision;
      if(current.memoir!==s.memoir)fail('write_authority',{page,assignedMemoir:this.memoirLabel(s.memoir,s.memoir),message:'You write only pages of your assigned memoir. Nothing was saved.'});
      const moved=reorganizing&&this.store.get(`${s.id}:reparented:${page}`)?.data;
      if(moved&&moved.revision===current.revision&&moved.from.includes(revision))revision=current.revision;
      // draft_write's protection and reading checks come before any text is
      // compared, so a refusal reveals nothing the writer has not read.
      if(reorganizing){this.reorganizationState(s);if(published)this.requireProtection(s,page);}
      else this.checkProtection(s,page);
      if(held&&this.store.get(`${s.id}:draft-credit:${page}`)?.data.revision!==current.revision)fail('draft_unread',{page,message:'Read the retained draft with draft_read before revising it.'});
      // Name a stale revision or draft base now too, so every recovery
      // arrives in one refusal (#463).
      // Each recovery carries the revision draft_edit takes next.
      const baseChange=held&&published?this.draftBaseChange(s,page):undefined,staleBase=baseChange?{draftBaseChanged:true,draftRevision:current.revision,...baseChange}:{};
      if(reorganizing||published)this.requireRead(s,page,this.preparation(s,page,reorganizing?graph:undefined),undefined,current.revision===revision?staleBase:{revisionStale:true,...staleBase,
        next:'revision is not this page\'s current version either. After these reads, copy each old passage exactly from the text that '+(held?'draft_read':'read')+' delivers and pass its revision.'});
      // A held draft is the only base until reverted, so a later edit cannot
      // silently drop an earlier one. A draft whose published page changed is
      // rewritten or reverted explicitly (#352), never edited.
      if(baseChange)fail('edit_base',{page,...staleBase,
        next:[{operation:'draft_revert',arguments:{page}},{operation:'draft_edit',arguments:{page,revision:published!.revision}}],
        message:'Nothing was saved. Your draft of this page was written on an earlier published version. Rewrite it on the current page with draft_write, or draft_revert it and apply your change to the current page with draft_edit, as next lists.'});
      // The reads above hold current.revision, so the revision is the whole
      // recovery: no read to repeat (#809).
      if(current.revision!==revision)fail('edit_base',{page,...(held?{draftRevision:current.revision}:{currentRevision:current.revision}),
        message:'Nothing was saved. revision must name '+(held?'your draft as your last draft_read, save or review returned it. To start again from the published page, draft_revert first.':'the page as your latest read delivered it.')+' Copy each old passage exactly from that text.'});
      // The base names cited sources by handle; an old passage copied with
      // a source ID, as earlier reads showed it, still applies (#867).
      const base=this.renderPage(s,this.linkSpelling(s,current),false);
      edits=edits.map(edit=>base.includes(edit.old)?edit:{...edit,old:edit.old.replace(/s_[0-9a-f]{32}/g,id=>handleFor(this.store,'s',id))});
      const saved=this.saveDraft(s,page,applyPassageEdits(base,edits));
      // Keep an ordinary writer's exact passages while they alone made its
      // draft, so publication_review can re-apply them to a changed base (#463).
      const chain=this.store.get(`${owner}:edits:${page}`);
      if(!reorganizing&&published&&(!held||chain?.data.revision===current.revision))
        this.store.put(row('draft-edits',`${owner}:edits:${page}`,s.memoir,{base:held?chain!.data.base:published.revision,revision:saved.revision,batches:[...held?chain!.data.batches:[],edits]},owner,page));
      return saved;
    });
  }
  /** A held draft's recorded draft_edit passages re-applied, in order, to its
   * changed published page: undefined unless the draft is exactly those
   * edits, title and parent are unchanged and each passage still occurs once
   * with its paragraph as the writer edited it, or is whole list or heading
   * lines. Prose is never merged into a changed paragraph (#463). */
  private rebasedDraft(s:RecordRow<Context>,page:string) {
    const owner=this.draftOwner(s),d=this.store.get<Page>(`${owner}:${page}`),chain=this.store.get(`${owner}:edits:${page}`),now=this.store.get<Page>(page);
    const base=this.store.get(`${owner}:base:${page}`)?.data.revision as string|undefined;
    
    if(d?.state!=='active'||chain?.data.revision!==d.data.revision||chain.data.base!==base||now?.kind!=='page'||now.state!=='active'||!base||base===now.data.revision)return undefined;
    const was=this.historyPage(page,base);if(!was||was.title!==now.data.title||was.parent!==now.data.parent)return undefined;
    return rebasePassages(this.renderPage(s,this.linkSpelling(s,was),false),this.renderPage(s,this.linkSpelling(s,now.data),false),chain.data.batches);
  }
  /** Rebase each held draft that rebasedDraft can carry, once its writer has
   * read the current page's preparation and the draft in this context. */
  private rebaseDrafts(s:RecordRow<Context>) {
    const owner=this.draftOwner(s),rebased:{page:string;title:string}[]=[];
    for(const d of this.store.list<Page>('draft',{actor:owner,state:'active'})){
      const markdown=this.rebasedDraft(s,d.parent);
      if(markdown===undefined||this.store.get(`${s.id}:draft-credit:${d.parent}`)?.data.revision!==d.data.revision||!this.preparation(s,d.parent).every(p=>this.credited(s,p)))continue;
      const chain=this.store.get(`${owner}:edits:${d.parent}`)!,saved=this.saveDraft(s,d.parent,markdown);
      this.store.put(row('draft-edits',chain.id,s.memoir,{...chain.data,base:this.store.get<Page>(d.parent)!.data.revision,revision:saved.revision},owner,d.parent));
      rebased.push({page:d.parent,title:d.data.title});
    }
    return rebased;
  }
  private saveDraft(s:RecordRow<Context>,page:string|null,markdown:string) {
    if(page&&this.store.get(`${this.draftOwner(s)}:retire:${page}`)?.state==='active')fail('retirement_drafted','Revert the retirement before editing this page.');
    const parsed=parsePage(markdown), graph=this.graph(s);parsed.body=storedCitations(parsed.body,h=>this.sourceFor(h)); const old=page?(graph.get(page)??this.accessiblePage(s,page)):undefined;
    validateNarrative(parsed.body,undefined,page??undefined);
    if(this.structuralWriter(s)){this.reorganizationState(s);if(old&&this.store.get(page!)?.kind==='page')this.requireProtection(s,old.id);}
    else if(old){
      this.checkProtection(s,old.id);
      const held=this.store.get<Page>(`${this.draftOwner(s)}:${old.id}`);
      if(held?.state==='active'&&this.store.get(`${s.id}:draft-credit:${old.id}`)?.data.revision!==held.data.revision)fail('draft_unread',JSON.stringify({error:'draft_unread',page:old.id,message:'Read the retained draft with draft_read before revising it.'}));
    }
    if(old) {
      // Reauthoring a stale draft reconciles its prose, not a concurrent title
      // decision. Adopt that published title, then rename explicitly if needed.
      const held=this.store.get<Page>(`${this.draftOwner(s)}:${old.id}`),published=this.store.get<Page>(old.id);
      const stale=!this.structuralWriter(s)&&held?.state==='active'&&published?.kind==='page'?this.draftBaseChange(s,old.id):undefined;
      const expectedTitle=stale&&(!stale.changed||stale.changed.title)?published!.data.title:old.title;
      if(old.memoir!==s.memoir||expectedTitle!==parsed.title) fail('write_authority',{page:old.id,assignedMemoir:this.memoirLabel(s.memoir,s.memoir),pageMemoir:this.memoirLabel(s.memoir,old.memoir),expectedTitle,submittedTitle:parsed.title,
        message:old.memoir!==s.memoir?'You write only pages of your assigned memoir. Nothing was saved.':'Editing keeps an existing page\'s title: start the draft with # and expectedTitle exactly. Nothing was saved. Titles change only through page_rename.',
        help:{operation:'read',arguments:{page:'sys_publish'}}});
      // An ordinary writer owns a new draft's text; no published base exists
      // to reread. Its actual connected preparation is checked at review.
      if(this.structuralWriter(s)||this.store.get(old.id)?.kind==='page')
        this.requireRead(s,old.id,this.preparation(s,old.id,this.structuralWriter(s)?graph:undefined));
    }
    if(old)this.companions.require(s,old.id,graph);
    parsed.body=datedTags(parsed.body,true).body;
    // Recommendations use the same page names as outside commands; store their identities.
    parsed.requires=parsed.requires.map(x=>{
      if(graph.has(x)||this.store.get(x)?.kind==='page')return x;
      // Prior recommendation spellings keep their exact target identity; a
      // body door is not a retained recommendation occurrence.
      const retained=old&&this.recommendationBindings(old).filter(([name,target])=>name===x||target===x);
      if(retained?.length===1)return retained[0][1];
      const foreign=this.foreignObserved(s,x);
      if(foreign)return foreign.binding;
      return this.namedTarget(s,x,graph)??fail('requirement_target',{target:x,
        message:`requires names no known page: ${x}. Name a page by its name, or as memoir-name:page-name for a connected memoir. Nothing was saved.`});
    });
    if(new Set(parsed.requires).size!==parsed.requires.length)fail('requirements');
    // A new page takes the ID its drafted links already bind (#809).
    const pid=page??this.pendingLinks(s,graph).get(pageName(parsed.title))??id('p');
    const p:Page={id:pid,memoir:s.memoir,...parsed,name:pageName(parsed.title),parent:old?.parent??null,links:[],revision:'',updated:this.now()};
    if(!p.name)fail('page_title');
    const holder=[...graph.values()].find(x=>x.id!==pid&&x.memoir===s.memoir&&x.name===p.name);if(holder)this.duplicateTitle(s,p,holder);
    const prior=this.store.get<Page>(`${this.draftOwner(s)}:${pid}`);
    const delivered=this.store.get(`${s.id}:links:${pid}`);
    // Alternative renderings describe the same occurrences, not extra copies.
    const representations:[string,string][][]=[prior?.state==='active'?this.linkBindings(prior.data):[],delivered?.data.revision===old?.revision?delivered?.data.links??[]:[],old?this.linkBindings(old):[]];
    const bindings=[...representations].reverse().flat();
    const shownRetired=new Set<string>((delivered?.data.observed??[]).flatMap(([name,target]:[string,string])=>retiredName(name)===undefined?[]:[target]));
    graph.set(pid,p);p.links=this.resolveLinks(s.memoir,p.body,graph,bindings,()=>this.pendingLinks(s,graph),s,representations,shownRetired);
    // Say which submitted link spellings were stored differently, so a later
    // draft_edit copies the stored form rather than the submission (#589).
    const submitted=wikiLinks(p.body,p.links.length);p.body=refreshLinkNames(p,graph,true);p.body=replaceWikiLinks(p.body,(text,arrow,raw,offset,i)=>{const r=optionalDoor(this.store,s.memoir,p.links[i]?.target);return r?`${arrow??''}[[${r.data.route}:${r.data.name}]]`:text;},p.links.length);p.revision=contentRevision(p);
    const stored=wikiLinks(p.body,p.links.length),linksNormalized=[...new Map(submitted.flatMap((m,i)=>stored[i]&&stored[i][0]!==m[0]?[[m[0],{from:m[0],to:stored[i][0]}] as const]:[])).values()];
    // Refuse an uncitable source when it is written, not first at review (#261).
    for(const [reference,source] of citations(p.body,true))this.requireLocalSource(s,source,{page:pid,reference});
    this.holdPageDraft(s,p);
    this.event(s.memoir,s.actor,'memoir',s.data.task!,'draft_saved',{session:s.id,page:p,base:old?.revision??null});
    const reparented=this.structuralWriter(s)?this.carryReparentedCredit(s,graph,pid):[];
    const placementWarnings=this.placementWarnings(s,graph),size=this.proseSize(s,p);
    const unresolved=[...new Set(wikiLinks(p.body,p.links.length).filter(m=>!graph.has(p.links[m.binding]?.target)&&!optionalDoor(this.store,s.memoir,p.links[m.binding]?.target)).map(m=>`[[${m[2]}]]`))];
    const linkWarning=unresolved.length?{linkWarning:{links:unresolved,message:'No page has these names yet: each link binds when you draft its page, and review refuses it until then.'}}:{};
    const linkedFrom=old?[]:[...graph.values()].filter(q=>q.id!==pid&&q.memoir===s.memoir&&q.links.some(l=>l.target===pid)).map(q=>({page:q.id,title:q.title,canonical:q.links.some(l=>l.target===pid&&!l.door)}));
    // Warn at the save, not first at review, that a new page is too large.
    const sizeWarning=!this.store.get(pid)&&size.proseCharacters>NEW_PAGE_LIMIT?{sizeWarning:{error:'new_page_size',message:`${NEW_PAGE_RULE} Review refuses this draft as saved.`}}:{};
    // A new page's first save needs no edit preparation (no old above). Every
    // later save of this draft and its review do, where editorial rules exist
    // (companions.require), and that preparation binds the page's proposed
    // path, its parent link included.
    const linked=linkedFrom.some(l=>l.canonical);
    const next=[...(linked?[]:['Add a canonical link from its parent before publication, with a readable title and reason to visit.']),
      ...(!this.companions.enabled(s)?[]:[`${linked?'Call':'Then call'} edit_prepare for this page: saving this draft again and its review both need it in this context${linked?'':', and one made before the parent link is drafted no longer counts'}.`])].join(' ');
    return {page:pid,revision:p.revision,status:'draft',...size,...sizeWarning,datedTags:datedTags(p.body).tags,...(linksNormalized.length?{linksNormalized}:{}),...(reparented.length?{reparented}:{}),...(placementWarnings.length?{placementWarnings}:{}),...linkWarning,...this.citedMoreOftenNotice(s,graph),
      ...(!old?{title:p.title,name:p.name,...(linkedFrom.length?{linkedFrom}:{}),...(next?{next}:{})}:{})};
  }
  /** Every page operation retains the same task-owned draft, published base
   * and context-local draft receipt. Ordinary writes keep published read credit. */
  private holdPageDraft(s:RecordRow<Context>,p:Page) {
    const owner=this.draftOwner(s);
    this.store.put(row('draft',`${owner}:${p.id}`,s.memoir,p,owner,p.id));
    if(s.data.role==='report')this.store.put(row('draft-base',`${owner}:base:${p.id}`,s.memoir,{revision:this.store.get<Page>(p.id)?.data.revision??null},owner,p.id));
    this.store.put(row('draft-credit',`${s.id}:draft-credit:${p.id}`,s.memoir,{revision:p.revision},s.id,p.id));
    if(this.structuralWriter(s))this.credit(s,p);
  }
  /** A structural save that adds or removes a canonical link re-derives other
   * branch pages' parents and so their revisions (#466). Their delivered text
   * omits the parent and is unchanged, so this context's credit for the
   * previous version carries over, and draft_edit accepts its revision. */
  private carryReparentedCredit(s:RecordRow<Context>,before:Map<string,Page>,saved:string) {
    const reparented:{page:string;parent:string|null;revision:string}[]=[];
    for(const q of this.graph(s).values()){
      const old=before.get(q.id);
      if(q.id===saved||!old||old.revision===q.revision||old.parent===q.parent||!this.credited(s,old))continue;
      // Credit holds one version per page: keep a credited published version as published credit.
      if(this.store.get<Page>(q.id)?.data.revision===old.revision)this.store.db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(`${s.id}:published`,q.id,old.revision,this.now());
      this.credit(s,q);
      const key=`${s.id}:reparented:${q.id}`,prior=this.store.get(key)?.data;
      this.store.put(row('reparented',key,s.memoir,{revision:q.revision,from:[...(prior?.revision===old.revision?prior.from:[]),old.revision].slice(-20)},s.id,q.id));
      reparented.push({page:q.id,parent:q.parent,revision:q.revision});
    }
    return reparented;
  }
  /** Only full, existing local page bodies delivered to a writer carry this pre-edit measure. */
  private writerOpening(s:RecordRow<Context>,p:Page,existingBody=true):{openingCharacters?:number;openingMinimumCharacters?:number} {
    if(!existingBody||p.memoir!==s.memoir||p.memoir==='system'||s.data.remoteCredentialHash||s.data.delegatedAuthorization)return {};
    if(!this.structuralWriter(s)&&(!this.ordinaryWriting(s)||this.batches.publishedReport(s.data.task!)))return {};
    return {openingCharacters:narrativeOpening(p.body).length,openingMinimumCharacters:NARRATIVE_MINIMUM};
  }
  /** A drafted page's engine size count (#442), with the NEW_PAGE_LIMIT every
   * writer must meet for a new page and a structural writer for its automatic size target. */
  private proseSize(s:RecordRow<Context>,p:Page):{proseCharacters:number;proseLimit?:number} {
    const proseCharacters=proseLength(p.body);
    if(!this.store.get(p.id))return {proseCharacters,proseLimit:NEW_PAGE_LIMIT};
    if(!this.structuralWriter(s))return {proseCharacters};
    const work=this.store.get<EditorCycle>(`cycle:${s.data.task}`)?.data.editorWork;
    return work?.kind==='size'&&work.page===p.id?{proseCharacters,proseLimit:work.maximum}:{proseCharacters};
  }
  /** draft_read; diff:true adds the advisory comparison with the published
   * page (#130), bounded like a stage page's. */
  draftReadCompared(token:string,page:string,diff=false,document:DocumentKind='page') {
    if(document==='editorial-rules'){
      const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
      const result=this.companions.readDraft(s,page),base=this.store.get(`companion:${page}`);
      return {...result,...(diff?{changedParagraphs:paragraphChanges(this.companions.markdown(base?.data??{}),result.markdown,requestedParagraphsLimit,requestedParagraphsLimit)}:{})};
    }
    if(document!=='page')fail('invalid_arguments');
    const result=this.draftRead(token,page);
    if(!diff||result.status!=='delivered')return result;
    const s=this.session(token),base=this.store.get<Page>(result.id);
    return base?.kind==='page'&&base.state==='active'&&this.allowed(s,base.memoir)?{...result,changedParagraphs:paragraphChanges(this.renderPage(s,this.linkSpelling(s,base.data)),result.markdown,requestedParagraphsLimit,requestedParagraphsLimit)}:result;
  }
  /** Preview a page of this writer's candidate: its active draft, or a page
   * its other drafts changed, such as a structural writer's reparented page
   * (#809). Draft credit never replaces an ordinary writer's published-base
   * credit or makes a draft public. */
  draftRead(token:string,page:string) {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    return this.store.transaction(()=>{
      const draft=this.store.get<Page>(`${this.draftOwner(s)}:${page}`),graph=this.graph(s),p=graph.get(page);
      const own=draft?.kind==='draft'&&draft.state==='active';
      const published=this.store.get<Page>(page);
      if(!p||p.memoir!==s.memoir||!own&&published?.data.revision===p.revision)fail('unavailable');
      // Infer the proposed path without requiring unrelated incomplete drafts
      // to be publishable. A conflicting path is diagnosed before delivery.
      const parents=new Map<string,Page[]>();
      for(const parent of graph.values())for(const link of parent.links)if(!link.door){
        const list=parents.get(link.target)??[];list.push(parent);parents.set(link.target,list);
      }
      const seen=new Set<string>();
      const place=(target:Page)=>{
        if(seen.has(target.id))return;seen.add(target.id);
        if(target.memoir!=='system'){
          // A page of another memoir keeps its published parent beside any
          // canonical link this branch adds (#877).
          const kept=target.memoir!==s.memoir&&target.parent?graph.get(target.parent):undefined;
          const incoming=[...kept?[kept]:[],...parents.get(target.id)??[]];
          if(incoming.length>1||incoming.some(parent=>parent.memoir!==target.memoir))this.canonicalParentError(target,incoming,s.memoir);
          target.parent=incoming[0]?.id??null;
        }
        for(const key of [target.parent,...(target.memoir==='system'?target.requires:[])].filter(Boolean) as string[]){
          const prep=graph.get(key);if(prep&&this.allowed(s,prep.memoir))place(prep);
        }
      };
      place(p);
      const prepared=(p:Page)=>this.credited(s,p)||this.store.get(`${s.id}:draft-credit:${p.id}`)?.data.revision===p.revision;
      const preparation=this.preparation(s,page,graph).slice(0,-1);
      const missing=preparation.filter(p=>!prepared(p));
      if(missing.length)return {status:'withheld' as const,missing:missing.map(p=>({id:p.id,title:p.title,
        nextRead:{operation:this.store.get(`${this.draftOwner(s)}:${p.id}`)?.state==='active'?'draft_read':'read',arguments:{page:p.id}}}))};
      const shown=this.linkSpelling(s,p),markdown=this.renderPage(s,shown,false);
      this.writerInspection.remember(s,p,markdown,true);
      this.store.put(row('draft-credit',`${s.id}:draft-credit:${page}`,s.memoir,{revision:p.revision},s.id,page));
      // Structural writers read their task branch; ordinary writers must keep
      // their published-base credit separate from this proposed version.
      if(this.structuralWriter(s))this.credit(s,p);
      this.rememberReadLinks(s,shown);
      this.event(s.memoir,s.actor,'memoir',s.data.task!,'draft_delivered',{session:s.id,page,revision:p.revision,markdown});
      const protection=this.protectionNotice(s,page);
      const opening=this.writerOpening(s,p,published?.kind==='page');
      return {status:'delivered' as const,draft:true,id:page,revision:p.revision,updated:p.updated,readAt:this.now(),proseCharacters:proseLength(p.body),
        openingCharacters:opening.openingCharacters,openingMinimumCharacters:opening.openingMinimumCharacters,markdown,
        placement:p.parent?'connected':'unplaced',preparation:preparation.map(p=>({id:p.id,title:p.title})),publishedReadingCredit:false,protection};
    });
  }
  private duplicateTitle(s:RecordRow<Context>,page:{title:string;name:string},holder:Page):never {
    const draft=this.store.get(`${this.draftOwner(s)}:${holder.id}`)?.state==='active';
    fail('duplicate_title',{title:page.title,name:page.name,existing:{id:holder.id,title:holder.title,status:draft?'your_draft':'published'}});
  }
  private canonicalParentDetail(page:Page,parents:Page[],memoir?:string) {
    return {error:'canonical_parent',page:{id:page.id,...(!memoir||page.memoir===memoir?{title:page.title,name:page.name}:{})},
      parents:parents.filter(p=>!memoir||p.memoir===memoir).map(p=>({id:p.id,title:p.title,name:p.name,canonicalLink:`[[${page.id}]]`})),
      expectedCanonicalParents:1,actualCanonicalParents:parents.length,
      message:'Each page needs one canonical parent in its own memoir. Keep its intended parent link; change other navigational links to optional doors (→ [[page-name]]) or remove them. Saved drafts remain active. Rewrite the same draft IDs, then review again.',
      help:{operation:'read',arguments:{page:'sys_publish'}}};
  }
  private canonicalParentError(page:Page,parents:Page[],memoir?:string):never {
    fail('canonical_parent',JSON.stringify(this.canonicalParentDetail(page,parents,memoir)));
  }
  /** The pages staged for retirement, as published. */
  private stagedRetirements(s:RecordRow<Context>) {return this.store.list('retire-draft',{actor:this.draftOwner(s),state:'active'}).map(d=>this.page(d.parent));}
  /** The pages a publication review compares: the writer's active drafts as
   * its branch holds them, and the published pages they replace with the
   * pages staged for retirement. Gathered here only, for the review and for
   * what a save reports of it. */
  private candidatePages(s:RecordRow<Context>,graph:Map<string,Page>=this.graph(s),retired=this.stagedRetirements(s)) {
    const drafts=this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'});
    return {drafts,candidate:drafts.map(d=>graph.get(d.parent)!),
      oldPages:[...drafts.flatMap(d=>{const p=this.store.get<Page>(d.parent);return p?[p.data]:[];}),...retired]};
  }
  /** The sources the writer's current drafts cite more often than the
   * published pages they replace, each with the passages that add a citation
   * (addedCitations counts every marker, so one more on one page is a gain).
   * The one computation behind commit_evidence at review and citedMoreOften
   * at a save. A malformed page refuses here as citations() does. */
  private citedMoreOften(s:RecordRow<Context>,pages:Pick<ReturnType<Engine['candidatePages']>,'candidate'|'oldPages'>=this.candidatePages(s)) {
    return addedCitations(pages.oldPages,pages.candidate);
  }
  /** A continuation depends only on the ordered IDs it completes. Never
   * combine part of a stale list with part of the current one. */
  private citationWindow(sources:string[],offset:number,limit:number,version?:string) {
    const end=offset+limit,more=sources.length-end;
    const continuing=offset>0||version!==undefined;
    const current=more>0||continuing?digest(JSON.stringify(sources)):undefined;
    if(continuing&&version!==current)
      fail('inspection_changed',{message:'Discard the earlier citation list. Start again with the current drafts.',next:{operation:'draft_list',arguments:{citedMoreOften:0}}});
    if(offset>0&&offset>=sources.length)fail('inspection_window');
    return {sources:sources.slice(offset,end),...(more>0?{more,next:{operation:'draft_list',arguments:{citedMoreOften:end,version:current}}}:{})};
  }
  /** Explicit discovery may explain a failed count. A save must still succeed. */
  draftCitations(token:string,offset:number,version?:string,limit=100) {
    const s=this.session(token);this.ready(s);this.tasks.owned(s);
    if(!['report','editor'].includes(s.data.role))fail('unavailable');
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('inspection_window');
    const sources=this.citedMoreOften(s).map(a=>a.source);
    const citedMoreOften=this.citationWindow(sources,offset,limit,version);
    for(const source of citedMoreOften.sources)this.requireLocalSource(s,source,{});
    return {citedMoreOften,readingCredit:false};
  }
  /** What a save or a draft revert says of that list: a fact about all
   * the writer's current drafts as of that operation,
   * and absent when no source gained. It never refuses: where the review
   * would refuse the gathering or the count for another reason (a retired
   * page, a malformed published footnote), that refusal stays the review's.
   * Only a writer that can stage a retirement (retirePage asks the same of
   * it) is told that staging one ends the listing of a moved citation. */
  private citedMoreOftenNotice(s:RecordRow<Context>,graph?:Map<string,Page>):{citedMoreOften?:ReturnType<Engine['citationWindow']>&{message:string}} {
    let sources:string[];
    try{sources=this.citedMoreOften(s,this.candidatePages(s,graph)).map(a=>a.source);}catch(error){if(error instanceof MemoirError)return {};throw error;}
    if(!sources.length)return {};
    return {citedMoreOften:{...this.citationWindow(sources,0,CITED_MORE_SHOWN),
      message:this.structuralWriter(s)?CITED_MORE_SAVED_RETIRING:CITED_MORE_SAVED}};
  }
  /** Review's placement refusals, reported when a draft is saved (#128): a
   * page with several canonical parents, a published page of this memoir
   * the drafts leave unplaced, and preparation loops through this memoir's
   * pages. A new page not yet linked is the ordinary either-order state and
   * waits for review. Review remains the authority; any other graph refusal
   * is left to it. */
  private placementWarnings(s:RecordRow<Context>,graph:Map<string,Page>) {
    const placement={canonical:new Map<string,Page[]>(),unplaced:[] as Page[],cycles:[] as Page[][]};
    try{this.validateGraph(graph,s.memoir,new Set(),placement);}catch(error){if(error instanceof MemoirError)return [];throw error;}
    return [...[...placement.canonical].map(([page,parents])=>({...this.canonicalParentDetail(graph.get(page)!,parents,s.memoir),...this.staleLinkDrafts(s,page,false)})),
      ...placement.unplaced.filter(p=>this.store.get(p.id)?.kind==='page').map(p=>({...this.unplacedDetail(p),...this.staleLinkDrafts(s,p.id,true)})),
      ...placement.cycles.map(c=>this.cycleDetail(c,s.memoir))];
  }
  /** The writer's drafts behind a placement warning on target (#463): each
   * kept the canonical link to target its earlier base had, which the
   * current published page has since gained (unplaced) or dropped. */
  private staleLinkDrafts(s:RecordRow<Context>,target:string,unplaced:boolean) {
    if(this.structuralWriter(s))return {};
    const owner=this.draftOwner(s),links=(p:Page|undefined)=>!!p?.links.some(l=>l.target===target&&!l.door);
    const pages=this.store.list<Page>('draft',{actor:owner,state:'active'}).flatMap(d=>{
      const now=this.store.get<Page>(d.parent),base=this.store.get(`${owner}:base:${d.parent}`)?.data.revision as string|undefined;
      if(now?.kind!=='page'||!base||base===now.data.revision||links(d.data)===unplaced||links(now.data)!==unplaced||links(this.historyPage(d.parent,base))!==links(d.data))return [];
      return [{page:d.parent,title:now.data.title,draftRevision:d.data.revision,...(this.rebasedDraft(s,d.parent)!==undefined?{rebasable:true}:{})}];});
    if(!pages.length)return {};
    const {text,next}=this.draftRecovery(s,pages);
    return {staleDrafts:{pages:pages.map(({draftRevision:_,...p})=>p),...(next?{next}:{}),message:`Your drafts of these pages were made from an earlier version; each current published page ${unplaced?'links':'no longer links'} this page. ${text}`}};
  }
  /** A preparation loop in order: each page needs the next, and the last the
   * first, as its canonical parent or a requirement. */
  private cycleDetail(cycle:Page[],memoir?:string) {
    return {error:'preparation_cycle',cycle:cycle.map((p,i)=>{const next=cycle[(i+1)%cycle.length]!;
      return {id:p.id,...(!memoir||p.memoir===memoir?{title:p.title}:{}),needs:next.id,as:p.parent===next.id?'parent':'requirement'};}),
      help:{operation:'read',arguments:{page:'sys_publish'}}};
  }
  private unplacedDetail(p:Page) {
    return {error:'unplaced_page',page:{id:p.id,title:p.title,name:p.name},memoir:this.memoirLabel(p.memoir,p.memoir),index:this.pageSpelling(p.memoir,this.memoir(p.memoir).data.index),canonicalLink:`[[${p.name}]]`,expectedCanonicalParents:1,actualCanonicalParents:0,help:{operation:'read',arguments:{page:'sys_publish'}}};
  }
  revertDraft(token:string,page:string,key:string,document:'editorial-rules'):ReturnType<Companions['revert']>;
  revertDraft(token:string,page:string,key:string,document?:'page'):{page:string;status:string}&ReturnType<Engine['citedMoreOftenNotice']>;
  revertDraft(token:string,page:string,key:string,document:DocumentKind='page') {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    if(document==='editorial-rules')return this.store.effect(s.id,key,['revertDraft',page,document],()=>this.companions.revert(s,page));
    if(document!=='page')fail('invalid_arguments');
    return this.store.effect(s.id,key,['revertDraft',page],()=>{
      const retirement=this.store.get(`${this.draftOwner(s)}:retire:${page}`);
      const own=this.store.get(`${this.draftOwner(s)}:${page}`),draft=retirement?.state==='active'?retirement:own;
      if(draft?.state!=='active'||draft!==retirement&&draft.kind!=='draft')fail('unavailable',{page,reverted:false,...(own?.kind==='draft'?{draftState:own.state}:{}),
        message:own?.kind==='draft'?`Nothing was reverted: this task's draft of that page is already ${own.state}.`:
          'Nothing was reverted: this task holds no draft for that page. Name the page as draft_write or a review candidate returned it.'});
      draft.state='reverted';this.store.put(draft);this.event(s.memoir,s.actor,'memoir',s.data.task!,'draft_reverted',{page,revision:draft.data.revision});
      // Reverting a draft that had dropped citations can bring a gain back.
      return {page,status:'reverted',...this.citedMoreOftenNotice(s)};
    });
  }
  renamePage(token:string,page:string,title:string,key:string) {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    return this.store.effect(s.id,key,['renamePage',page,title],()=>{
      const structural=this.structuralWriter(s);if(structural)this.reorganizationState(s);
      const graph=this.graph(s),old=graph.get(page);if(!old||old.memoir!==s.memoir)fail('unavailable');
      const before=graph.copy();
      nonempty(title);if(title!==title.trim()||/[\r\n\[\]|]/.test(title)||!pageName(title))fail('page_title');
      const name=pageName(title);
      const holder=[...graph.values()].find(p=>p.memoir===s.memoir&&p.id!==page&&p.name===name);if(holder)this.duplicateTitle(s,{title,name},holder);
      if(title===old.title)return {page,title,name,status:'unchanged',updatedLinks:[] as string[]};
      const renamed={...old,title,name};graph.set(page,renamed);
      const changed=[...graph.values()].filter(p=>p.memoir===s.memoir&&(p.id===page||refreshLinkNames(p,graph)!==p.body));
      const unprotected=changed.filter(p=>this.store.get(p.id)?.kind==='page'&&this.store.get(`freeze:${p.id}`)?.actor!==s.data.task);
      if(structural&&unprotected.length)fail('protection_required',JSON.stringify({error:'protection_required',pages:unprotected.map(p=>({id:p.id,title:p.title}))}));
      for(const p of changed){
        const published=this.store.get<Page>(p.id),held=this.store.get<Page>(`${this.draftOwner(s)}:${p.id}`);
        if(structural){if(published?.kind==='page')this.requireProtection(s,p.id);}
        else {
          this.checkProtection(s,p.id);
          if(held?.state==='active'){
            if(this.store.get(`${s.id}:draft-credit:${p.id}`)?.data.revision!==held.data.revision)fail('draft_unread',{page:p.id,message:'Read the retained draft with draft_read before renaming.'});
            if(published?.kind==='page'&&this.draftBaseChange(s,p.id))this.draftBaseChanged(s,p.id,this.draftsToReconcile(s));
          }
        }
        if(structural||published?.kind==='page')this.requireRead(s,p.id,this.preparation(s,p.id,structural?before:undefined));
        this.companions.require(s,p.id,before);
        validateNarrative(p.body,undefined,p.id);
      }
      for(const p of changed){
        p.body=refreshLinkNames(p,graph);p.revision=contentRevision(p);
        if(p.id===page)p.updated=this.now();
        this.holdPageDraft(s,p);
      }
      this.event(s.memoir,s.actor,'memoir',s.data.task!,'page_rename_drafted',{page,from:old.title,to:title,pages:changed});
      return {page,title,name,status:'draft',updatedLinks:changed.filter(p=>p.id!==page).map(p=>p.id)};
    });
  }
  retirePage(token:string,page:string,key:string) {
    const s=this.session(token);this.writable(s);page=this.writeTarget(s,page);
    return this.store.effect(s.id,key,['retirePage',page],()=>{
      this.reorganizationState(s);
      const p=this.accessiblePage(s,page);if(p.memoir!==s.memoir)fail('unavailable');
      if(page===this.memoir(s.memoir).data.index)fail('index_retirement');
      this.requireProtection(s,page);
      this.requirePublishedRead(s,page,this.preparation(s,page));
      this.companions.require(s,page,this.graph(s));
      if(this.store.get(`${this.draftOwner(s)}:${page}`)?.state==='active')fail('page_draft_exists','Revert the page draft before retiring its published identity. Preserve useful changes elsewhere.');
      const incoming=[...this.graph(s).values()].filter(x=>x.memoir===s.memoir&&x.id!==page&&(x.requires.includes(page)||x.links.some(l=>l.target===page))).map(x=>({id:x.id,title:x.title}));
      this.store.put(row('retire-draft',`${this.draftOwner(s)}:retire:${page}`,s.memoir,{page,snapshot:this.latestRevision(page)},this.draftOwner(s),page));
      this.event(s.memoir,s.actor,'memoir',s.data.task!,'page_retirement_drafted',{page,snapshot:this.latestRevision(page)});
      return {page,status:'retirement_drafted',incoming,children:p.links.filter(l=>!l.door).map(l=>l.target),warning:'Accurate memory is never deleted: preserve useful meaning in reachable current memory or accurate history before publication. Retained revisions alone do not satisfy this duty.'};
    });
  }
  /** With placement, canonical-parent and unplaced-page findings in
   * changedMemoir, and up to five preparation loops through it, are collected
   * instead of refused, and validation stops there. */
  private validateGraph(graph:Map<string,Page>, changedMemoir?:string, retiring=new Set<string>(), placement?:{canonical:Map<string,Page[]>;unplaced:Page[];cycles:Page[][]}) {
    const absentRetired=(key:string)=>retiring.has(key)||this.store.get(key)?.state==='retired';
    const parents=new Map<string,string>();
    const names=new Map<string,Page>();
    for(const p of graph.values()) {
      const name=JSON.stringify([p.memoir,p.name]),holder=names.get(name);
      if(holder)fail('duplicate_title',!changedMemoir||p.memoir===changedMemoir?{name:p.name,pages:[holder,p].map(x=>({id:x.id,title:x.title}))}:undefined);
      names.set(name,p);
      if(p.memoir==='system') {
        // System navigation is optional, never a canonical parent edge.
        for(const link of p.links){
          const target=graph.get(link.target);
          if(!target)fail('link_target',{page:p.id,target:link.target});
          if(target.memoir!=='system')fail('system_dependency');
        }
        continue;
      }
      for(const l of p.links) {
        const foreign=optionalDoor(this.store,p.memoir,l.target);if(foreign){if(!l.door)fail('foreign_optional_only');continue;}
        const target=graph.get(l.target);if(!target){
          if(placement||l.door&&absentRetired(l.target)&&this.store.get(l.target)?.memoir!==p.memoir)continue;
          // A drafted link to a page not yet drafted names that page (#809).
          const name=!this.store.get(l.target)&&wikiLinks(p.body,p.links.length).find(m=>p.links[m.binding]===l)?.[2];
          fail('link_target',JSON.stringify(name?{error:'link_target',page:p.id,title:p.title,link:`[[${name}]]`,next:`Draft the page named ${name}, or change this link in ${p.title}.`}
            :{error:'link_target',page:p.id,target:l.target}));
        }
        if(!l.door) {
          if(target.memoir!==p.memoir||parents.has(target.id)) {
            const found=[...placement?.canonical.get(target.id)??(parents.has(target.id)?[graph.get(parents.get(target.id)!)!]:[]),p];
            if(!placement)this.canonicalParentError(target,found,changedMemoir);
            placement.canonical.set(target.id,found);continue;
          }
          parents.set(target.id,p.id);
        }
      }
    }
    for(const p of graph.values()) {
      if(p.memoir!=='system'&&(!placement||p.memoir===changedMemoir)) {
        const m=this.memoir(p.memoir);
        if(p.id===m.data.index) {if(parents.has(p.id)) fail('index_parent');p.parent=null;}
        else {
          p.parent=parents.get(p.id)??null;
          if(!p.parent){if(!placement)fail('unplaced_page',JSON.stringify(this.unplacedDetail(p)));placement.unplaced.push(p);}
        }
      }
    }
    if(placement)for(const key of placement.canonical.keys())if(graph.get(key)!.memoir!==changedMemoir&&!placement.canonical.get(key)!.some(p=>p.memoir===changedMemoir))placement.canonical.delete(key);
    // The pages being visited, in order, each needing the next.
    const done=new Set<string>(),active=new Map<string,number>(),path:string[]=[];
    const visit=(key:string)=>{
      if(active.has(key)){
        const cycle=path.slice(active.get(key)).map(k=>graph.get(k)!);
        if(!placement)fail('preparation_cycle',this.cycleDetail(cycle,changedMemoir));
        if(placement.cycles.length<5&&cycle.some(p=>p.memoir===changedMemoir))placement.cycles.push(cycle);return;
      }
      if(done.has(key))return;
      const p=graph.get(key);if(!p){if(placement)return;fail('requirement_target');}active.set(key,path.push(key)-1);
      for(const dep of [p.parent,...(p.memoir==='system'?p.requires:[])].filter(Boolean) as string[]) {
        const d=graph.get(dep);if(!d){
          if(placement)continue;
          if(p.memoir!=='system'&&p.requires.includes(dep)&&absentRetired(dep)&&this.store.get(dep)?.memoir!==p.memoir)continue;
          fail('requirement_target',JSON.stringify({error:'requirement_target',page:p.id,target:dep}));
        }
        if(p.memoir==='system'&&d.memoir!=='system'){if(placement)continue;fail('system_dependency');}
        visit(dep);
      }
      active.delete(key);path.pop();done.add(key);
    };
    for(const p of graph.values())visit(p.id);
    if(placement)return;
    // Check current authority for authored edges and the candidate's required
    // preparation. Published edge identities can remain honestly unavailable
    // during independent local prose edits; they supply no reading access.
    for(const p of graph.values()) {
      if(changedMemoir&&p.memoir!==changedMemoir)continue;
      const unchanged=JSON.stringify(p)===JSON.stringify(this.store.get<Page>(p.id)?.data);
      if(changedMemoir&&unchanged)continue;
      const check=(key:string,allowUnavailableRetirement:boolean,seen=new Set<string>())=>{
        if(seen.has(key))return;seen.add(key);const d=graph.get(key);if(!d){
          if(allowUnavailableRetirement&&absentRetired(key)&&this.store.get(key)?.memoir!==p.memoir)return;
          fail('unavailable_preparation');
        }
        if(d.memoir!==p.memoir&&d.memoir!=='system') {
          if(!this.memoirCanRead(p.memoir,d.memoir))fail('connection_required');
        }
        for(const dep of [d.parent,...(d.memoir==='system'?d.requires:[])].filter(Boolean) as string[])check(dep,allowUnavailableRetirement,seen);
      };
      for(const dep of (p.memoir==='system'?p.requires:p.requires.filter(dep=>!this.store.get<Page>(p.id)?.data.requires.includes(dep))))if(!optionalDoor(this.store,p.memoir,dep))check(dep,unchanged);
      const retained=new Map<string,number>();
      if(changedMemoir)for(const link of this.store.get<Page>(p.id)?.data.links??[]){const key=JSON.stringify(link);retained.set(key,(retained.get(key)??0)+1);}
      for(const link of p.links){
        const key=JSON.stringify(link),count=retained.get(key)??0;
        if(count){retained.set(key,count-1);continue;}
        if(!optionalDoor(this.store,p.memoir,link.target))check(link.target,unchanged||link.door);
      }
    }
  }
  /** How pages this context read or drafted introduce each candidate page
   * (#138), so a description the change falsifies, or a bare link, is visible
   * at review. That always includes the canonical parent, which is
   * preparation. Unread referrers stay out: a scribe does not hunt incoming
   * doors (Writing II.7), and their text has not been delivered with its
   * preparation. */
  private incomingLinks(s:RecordRow<Context>,graph:Map<string,Page>,candidate:Page[],drafted:Set<string>) {
    const referrers=[...graph.values()].filter(r=>r.memoir===s.memoir&&(drafted.has(r.id)||this.credited(s,r)));
    return candidate.flatMap(c=>referrers.filter(r=>r.id!==c.id).flatMap(r=>
      linkPassages(r,c.id).map(({door,passage})=>({page:c.id,pageTitle:c.title,from:r.id,fromTitle:r.title,door,passage}))));
  }
  review(token:string,summary:string,explanation:string,sources:string[],key:string,evidencePassages:string[]=[],comparePrevious=false,delivery:'pages'|'whole'='whole') {
    const result=this.prepareReview(token,summary,explanation,sources,key,false,evidencePassages,comparePrevious,delivery);
    if(!('candidate' in result))fail('review_format');return result;
  }
  publicationPrepare(token:string,summary:string,explanation:string,sources:string[],key:string,evidencePassages:string[]=[],comparePrevious=false,delivery:'pages'|'whole'='whole') {
    const result=this.prepareReview(token,summary,explanation,sources,key,true,evidencePassages,comparePrevious,delivery);
    if(!('inspectionRequired' in result))fail('review_format');return result;
  }
  private reviewDependencies(s:RecordRow<Context>,consulted:string[]) {
    // Review the local candidate and its actual context. Advisory references
    // in other memoirs do not couple their publication to this one.
    const proposed=this.graph(s),old=new Map(this.store.list<Page>('page',{memoir:s.memoir,state:'active'}).map(p=>[p.id,p.data]));
    const published=(key:string)=>{if(old.has(key)||typeof key!=='string')return old.get(key);const r=this.store.get<Page>(key);return r?.kind==='page'&&r.state==='active'&&r.memoir!==s.memoir?r.data:undefined;};
    const local=new Set([...this.store.list('draft',{actor:this.draftOwner(s),state:'active'}),...this.store.list('retire-draft',{actor:this.draftOwner(s),state:'active'})].map(d=>d.parent));
    const dependencies=new Set([...local,...consulted]);
    // Why each page is a dependency, so a stale refusal can say (#463).
    const reasons=new Map<string,Map<string,DependencyReason>>();
    const because=(key:string,reason:DependencyReason)=>{
      const own=reasons.get(key)??new Map();reasons.set(key,own);
      // One reason per relation, preferring the writer's own drafted page.
      const held=own.get(reason.relation);if(!held||(reason.of&&local.has(reason.of)&&!local.has(held.of!)))own.set(reason.relation,reason);
    };
    // Include outgoing target preparation and incoming referrers in both
    // versions, including edges lost by retirement.
    for(const [get,pages] of [[published,[...old.values()]],[(key:string)=>proposed.get(key),[...proposed.values()]]] as const) {
      const walk=(key:string,reason:DependencyReason)=>{
        const p=get(key);if(!p)return;
        dependencies.add(key);because(key,reason);
        if(seen.has(key))return;seen.add(key);
        if(p.parent)walk(p.parent,{relation:'parent',of:key});
        for(const dep of (p.memoir==='system'?p.requires:[]))walk(dep,{relation:'required',of:key});
      },seen=new Set<string>();
      for(const id of consulted)walk(id,{relation:'read'});
      for(const p of pages) {
        if(local.has(p.id)) {
          walk(p.id,{relation:'drafted'});for(const link of p.links)walk(link.target,{relation:'outgoing link',of:p.id});
        }else{
          // A canonical child link makes this page the draft's parent instead.
          const child=p.links.find(l=>local.has(l.target)&&get(l.target)?.parent===p.id)?.target;
          const target=p.links.find(l=>local.has(l.target)&&l.target!==child)?.target;
          if(target)walk(p.id,{relation:'incoming link',of:target});else if(child)walk(p.id,{relation:'parent',of:child});
        }
      }
    }
    // Grant state, availability and readable bindings remain part of the exact
    // context, including every intermediate and alternate path. These records
    // describe current authority, never freeze it at review time.
    const memoirs=new Set([s.memoir,...[...dependencies].flatMap(id=>published(id)?.memoir??proposed.get(id)?.memoir??[])]);
    const revisions=this.store.rows<Page>([...dependencies]).filter(p=>p.kind==='page'&&p.state==='active').map(p=>[p.id,digest(JSON.stringify(p.data))]);
    const grants=readingGrantEvidence(this.store,memoirs).map(g=>[g.id,g.state,g.data]);
    return {revisions,grants,reasons};
  }
  private reviewClosed(r:RecordRow):never {
    fail('stale_review',{review:r.id,reviewState:r.state,publicationCreated:false,message:r.state==='published'
      ?'This review was already published; this call published nothing more. Its candidate is current memory. Continue with the remaining work, such as item confirmations or task completion.'
      :'This review was abandoned with its stage and can no longer be used. Nothing was published. Review any remaining work again with publication_review.'});
  }
  /** How an ordinary writer's retained draft's published base differs from
   * the current page, or undefined while it is current (#463): the two
   * revisions, whether title, parent or other content changed and, for a
   * text change, advisory changedParagraphs from base to current page. The
   * comparisons of one result share budget's characters; past it, changes
   * are counted in omitted. A navigation aid only; it gives no reading credit. */
  draftBaseChange(s:RecordRow<Context>,page:string,budget={left:changedParagraphsLimit}) {
    const current=this.store.get<Page>(page);if(current?.kind!=='page')return undefined;
    const base=(this.store.get(`${this.draftOwner(s)}:base:${page}`)?.data.revision??null) as string|null;
    if(base===current.data.revision)return undefined;
    const was=base===null?undefined:this.historyPage(page,base),now=current.data;
    const changed=was&&{title:was.title!==now.title,parent:was.parent!==now.parent,text:contentRevision({...was,title:now.title,name:now.name,parent:now.parent})!==now.revision};
    let paragraphs:ParagraphChanges|undefined;
    if(changed?.text&&current.state==='active'&&this.allowed(s,current.memoir)){
      paragraphs=paragraphChanges(this.renderPage(s,this.linkSpelling(s,was!)),this.renderPage(s,this.linkSpelling(s,now)),budget.left);
      budget.left-=paragraphs.changes.reduce((n,c)=>n+Object.values(c).reduce((m,t)=>m+t.length,0),0);
    }
    return {baseRevision:base,currentRevision:now.revision,...(current.state==='retired'?{retired:true}:{}),
      ...(changed?{changed}:{}),...(paragraphs?{changedParagraphs:paragraphs}:{})};
  }
  /** Every retained draft whose own published page changed, together, their
   * paragraph comparisons within one shared bound. */
  private draftsToReconcile(s:RecordRow<Context>) {
    const budget={left:changedParagraphsLimit};
    return this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'}).flatMap(d=>{
      const change=this.draftBaseChange(s,d.parent,budget);
      return change?[{page:d.parent,title:this.store.get<Page>(d.parent)!.data.title,draftRevision:d.data.revision,...change,...(this.rebasedDraft(s,d.parent)!==undefined?{rebasable:true}:{})}]:[];});
  }
  private currentReadStep(s:RecordRow<Context>,page:string) {
    if(s.data.role!=='report')return {operation:'read',arguments:{page}};
    const revision=this.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(s.id,page)?.revision;
    const known=typeof revision==='string'&&this.writerInspection.proof(s,page,revision);
    const current=this.store.get<Page>(page);
    const changesSince=known&&current?.memoir===s.memoir&&current.data.revision!==revision?revision:undefined;
    return {operation:'read',arguments:{page,...(changesSince?{changesSince}:{})}};
  }
  /** The only author of recovery for drafts made on an earlier published
   * version (#809). reads lists, after those given, what this context still
   * lacks for them: the current page's preparation and the draft revision,
   * the precondition rebaseDrafts checks, which a rewrite needs too; review
   * itself refuses preparation outside access. text states the rest: review
   * re-applies a rebasable draft; the others are rewritten or reverted. */
  private draftRecovery(s:RecordRow<Context>,drafts:{page:string;draftRevision:string;rebasable?:boolean}[],given:{operation:string;arguments:{page:string}}[]=[]) {
    const reads=[...given],need=(operation:string,page:string)=>{if(!reads.some(r=>r.operation===operation&&r.arguments.page===page))reads.push(operation==='read'?this.currentReadStep(s,page):{operation,arguments:{page}});};
    for(const d of drafts){
      let preparation:Page[]=[];
      try{if(this.store.get(d.page)?.state==='active')preparation=this.preparation(s,d.page);}catch(error){if(!(error instanceof MemoirError))throw error;}
      for(const p of preparation)if(!this.credited(s,p))need('read',p.id);
      if(this.store.get(`${s.id}:draft-credit:${d.page}`)?.data.revision!==d.draftRevision)need('draft_read',d.page);
    }
    const some=drafts.some(d=>d.rebasable),all=drafts.every(d=>d.rebasable),after=reads.length?'After the reads in next, ':'';
    const text=(some?`${after}publication_review re-applies your draft_edit passages to ${all?'them':'those marked rebasable'}.`:'')
      +(all?'':`${some?' Rewrite the others':after?`${after}rewrite each`:'Rewrite each'} on its current page with draft_write, or draft_revert it and redo your change with draft_edit.`);
    return {reads,text,next:reads.length?[...reads,{operation:'publication_review'}]:undefined};
  }
  /** draftsToReconcile and its recovery, as every review and commit refusal
   * that meets them gives it. */
  private reconcileRecovery(s:RecordRow<Context>,reconcile:ReturnType<Engine['draftsToReconcile']>,given:{operation:string;arguments:{page:string}}[]=[]) {
    if(!reconcile.length)return {fields:{},reads:given,text:''};
    const {reads,text,next}=this.draftRecovery(s,reconcile,given);
    const conflicts=reconcile.filter(d=>!d.rebasable).map(d=>d.page);
    return {fields:{draftsToReconcile:reconcile,...(conflicts.length?{conflicts}: {})},reads,next,text:`draftsToReconcile names your drafts made on an earlier published version. ${text}`};
  }
  /** Review's refusal of a draft made on an earlier published version, or
   * with no recorded base. */
  private draftBaseChanged(s:RecordRow<Context>,page:string,reconcile:ReturnType<Engine['draftsToReconcile']>):never {
    const {fields,next,text}=this.reconcileRecovery(s,reconcile);
    fail('draft_base_changed',JSON.stringify({error:'draft_base_changed',page,...fields,...(next?{next}:{}),message:text}));
  }
  /** The refusal for a review whose dependencies changed, naming each change
   * and why the review depends on it, so the writer rereads exactly that
   * instead of repeating the whole review blind (#463). Pages and connections
   * outside the writer's access are only counted. */
  private staleDependencies(s:RecordRow<Context>,r:RecordRow,current:{revisions:unknown[][];grants:unknown[][];reasons?:Map<string,Map<string,DependencyReason>>}) {
    const {changed,connections,outsideAccess}=this.dependencyChanges(s,r,current);
    if(!changed.length&&!connections.length&&!outsideAccess)return;
    const reorganizing=this.structuralWriter(s);
    // Name a drafted page whose published base changed now, with its
    // recovery, before the next review refuses it (#352, #809).
    // The concrete recovery calls, in order. A reorganization's branch reads
    // differ by page, so it keeps the prose route.
    const recovery=this.reconcileRecovery(s,reorganizing?[]:this.draftsToReconcile(s),reorganizing?[]:changed.filter(c=>['edited','added','included'].includes(c.change)).map(c=>this.currentReadStep(s,c.page))),reads=recovery.reads;
    return {review:r.id,publicationCreated:false,changed,...(connections.length?{connections}:{}),...(outsideAccess?{outsideAccess}:{}),...recovery.fields,
      ...(reads.length?{nextRead:reads[0]}:{}),...(reorganizing?{}:{next:[...reads,{operation:'publication_review'}]}),
      message:'No publication occurred and your drafts are unchanged. Published memory this review depends on changed after the review was created: changed names each page and how: edited, retired, added (it now links to or prepares a reviewed page), included (unchanged, newly in scope) or unlinked (it no longer does). because says why the review depends on it: drafted or read here, the parent or a required page of of, or an incoming or outgoing link of your drafted page of. Unrelated publications do not invalidate a review. Read each changed page'+(reorganizing?'':' with read')+', check that your drafts still fit it and rewrite or revert them if not, then call publication_review again and commit with its new token'+(reorganizing?'.':'; next lists these calls in order.')
      +(recovery.text&&` ${recovery.text}`)
      +(outsideAccess?' outsideAccess counts changes you cannot see; a fresh review covers them.':'')
      +(reorganizing?' A structural stage then needs its independent reviewer\'s approval of the new review.':'')};
  }
  /** Dependency changes since review r: visible pages and connections by name,
   * others only counted. */
  private dependencyChanges(s:RecordRow<Context>,r:RecordRow,current:{revisions:unknown[][];grants:unknown[][];reasons?:Map<string,Map<string,DependencyReason>>}) {
    const changed:{page:string;title:string;change:string;because?:{relation:string;of?:string;ofTitle?:string}[]}[]=[],connections:{from:string;to:string;change:string}[]=[];let outsideAccess=0;
    let branch:Map<string,Page>|undefined;
    // A reason naming a page outside the writer's access is left out.
    const because=(page:string)=>[...current.reasons?.get(page)?.values()??[]].sort((x,y)=>Number(x.relation==='read')-Number(y.relation==='read')).flatMap(({relation,of})=>{
      if(!of)return [{relation}];
      const p=(branch??=this.graph(s)).get(of)??this.store.get<Page>(of)?.data;
      return p&&this.allowed(s,p.memoir)?[{relation,of,ofTitle:p.title}]:[];
    });
    const before=new Map((r.data.revisions as string[][]).map(([page,hash])=>[page,hash])),after=new Map((current.revisions as string[][]).map(([page,hash])=>[page,hash]));
    for(const page of new Set([...before.keys(),...after.keys()])) {
      if(before.get(page)===after.get(page))continue;
      const p=this.store.get<Page>(page);
      if(p?.kind!=='page'||!this.allowed(s,p.memoir)){outsideAccess++;continue;}
      // added: a new or newly linked page now belongs to the candidate's
      // context; included: one unchanged since r, newly in its scope (#463).
      const change=!before.has(page)?(this.changedSince(page,r.data.historyCutoff)?'added':'included'):p.state!=='active'?'retired':after.has(page)||digest(JSON.stringify(p.data))!==before.get(page)?'edited':'unlinked';
      const reasons=change==='unlinked'?[]:because(page);
      changed.push({page,title:p.data.title,change,...(reasons.length?{because:reasons}:{})});
    }
    const grantsBefore=new Map((r.data.grants as unknown[][]).map(([id,...rest])=>[id as string,JSON.stringify(rest)])),grantsAfter=new Map(current.grants.map(([id,...rest])=>[id as string,JSON.stringify(rest)]));
    for(const grant of new Set([...grantsBefore.keys(),...grantsAfter.keys()])) {
      if(grantsBefore.get(grant)===grantsAfter.get(grant))continue;
      const g=this.store.get(grant);
      if(!g||!this.allowed(s,g.memoir)||!this.allowed(s,g.data.target)){outsideAccess++;continue;}
      connections.push({from:g.memoir,to:g.data.target,change:!grantsBefore.has(grant)?'added':g.state!=='active'?'revoked':'changed'});
    }
    return {changed,connections,outsideAccess};
  }
  /** Whether a page has history after a review's cutoff; without a cutoff, assume so. */
  private changedSince(page:string,cutoff:number|undefined) {
    return cutoff===undefined||!!this.store.db.prepare('SELECT 1 FROM history_order WHERE page=? AND seq>? LIMIT 1').get(page,cutoff);
  }
  private writerMarkdown(s:RecordRow<Context>,p:Page,r?:RecordRow) {
    if(p.memoir!==s.memoir||!this.allowed(s,p.memoir))fail('unavailable');
    return this.renderPage(s,this.linkSpelling(s,p),false,r?.data.snapshots?this.reviewDelivery.snapshot(r,'proposed'):undefined);
  }
  /** The exact review result, shared by whole and bounded delivery. Pages
   * byte-identical to an earlier review delivered whole in this same context
   * are named rather than repeated (#352), as are identical citation warnings
   * (#527); everything else is shown in full. */
  private reviewResult(s:RecordRow<Context>,r:RecordRow) {
    // Structural reviews belong to the task across handoffs; omission receipts belong to their original context.
    const sameContext=r.data.session===s.id;
    const plans=this.writerInspection.pages(s,r,true);
    const unchanged=new Set<string>(sameContext?r.data.unchanged?.pages??[]:[]),repeated=new Set<string>(sameContext?r.data.warningsUnchanged?.sources??[]:[]),changed=reviewParagraphCounts(r,'draft_read',unchanged);
    const comparisonBase=sameContext?r.data.writerComparisonBase:undefined;
    const compare=this.reviewDelivery.compareCandidates(s,r,comparisonBase);
    const reviewers=r.data.reviewers as string[]|undefined;
    const format=r.data.writerOverviewVersion??1,structure=this.reviewDelivery.structure(s,r,!!plans);
    const guidance=format>=2&&plans?{
      requiredFullPages:Object.values(plans).filter(plan=>plan.inspect).length,
      ...(reviewers?.length&&!r.data.approvalCarried?{reviewerWaits:reviewers.map(task=>({operation:'task_wait',arguments:{task}}))}:{})
    }:undefined;
    return {token:r.id as string,...(!sameContext&&plans?{summary:r.data.summary,explanation:r.data.explanation,sources:r.data.sources}:{}),...(r.data.reviewScope?{reviewScope:r.data.reviewScope,reviewRound:r.data.reviewRound,lastReview:r.data.reviewRound===2,...(r.data.finalJudgment?{finalJudgment:{...r.data.finalJudgment,message:'The two review rounds are complete. Apply their findings using your final judgment, then publish this mechanically valid candidate. No third reviewer will run.'}}:{})}:{}),...(r.data.companions?{companions:this.companions.delivery(r.data.companions)}:{}),...(reviewers?{reviewers}:{}),
      ...(r.data.approvalCarried?{approvalCarried:{...r.data.approvalCarried,message:'This candidate, its stated intent and evidence, and everything its reviewer examined are identical to the review that reviewer approved. That approval stands for this token: no reviewer runs and no round was used. Commit with this token and follow the closing steps.'}}:{}),...guidance,
      ...(comparisonBase?{comparedWithReview:comparisonBase as string}:{}),
      candidate:(r.data.candidate as Page[]).map((p):WriterPageView=>{
        const currentName=r.data.writerPages&&this.store.get<Page>(p.id)?.data.name;
        const selector=currentName&&currentName!==p.name?{openAs:p.name}:{};
        const details={id:p.id,...selector,revision:p.revision,...this.proseSize(s,p),...(!r.data.writerPages?changed.pages(p.id):{}),...compare(p)};
        const plan:WriterPagePlan|undefined=plans?.[p.id];
        if(unchanged.has(p.id))return {id:p.id,...selector,title:p.title,...this.proseSize(s,p),unchangedSince:r.data.unchanged.review as string};
        if(plan?.inspect)return {...details,title:p.title,inspectionRequired:true,reason:plan.inspect};
        if(plan?.changes)return {...details,baseline:plan.baseline,...(plan.fromReview?{fromReview:plan.fromReview}:{}),...(plan.fromDraft?{fromDraft:true}:{}),changes:plan.changes};
        return {...details,markdown:this.writerMarkdown(s,p,r)};
      }),...(r.data.writerPages?{inspection:{operation:'publication_review_part',token:r.id,
        message:format>=3&&guidance?.requiredFullPages===0
          ?'Check each change against its baseline in the overview. No additional full-page reads are required. For an optional full page, use this token and its page name (openAs after a rename).'
          :'Check each change against its baseline. Open a full page with this token and its page name (openAs after a rename). Open every page marked inspectionRequired in any order before committing.'}}:{}),...(!r.data.writerPages?changed.note:{}),
      retired:((r.data.retired??[]) as Page[]).map(p=>({id:p.id,title:p.title})),...(format<4?structure:{}),...deliveredWarnings((r.data.warnings as (ReturnType<typeof citationRemovals>[number]&{unchangedSince?:string})[]).map(w=>repeated.has(w.source)?{...w,passages:[],unchangedSince:r.data.warningsUnchanged.review as string}:w)),
      ...(repeated.size?{warningsUnchangedSince:{review:r.data.warningsUnchanged.review,
        message:'Warnings marked unchangedSince have the same counts and passages as in that earlier review, delivered whole in this context, so their passages are not repeated (passages is empty). Their IDs are new: confirm current IDs at publication_commit as usual.'}}:{}),
      ...(r.data.evidencePassages?{evidencePassages:r.data.evidencePassages}:{}),
      ...(r.data.rebased?{rebased:{pages:r.data.rebased,message:'Your draft_edit passages on these pages were re-applied to their current published version, which changed after you edited them. Check the merged text in candidate before committing.'}}:{}),
      datedReviewWarnings:r.data.datedReviewWarnings as ReturnType<typeof reviewChanges>['removed'],incomingLinks:r.data.incomingLinks as ReturnType<Engine['incomingLinks']>,
      ...(unchanged.size?{unchangedSince:{review:r.data.unchanged.review,...r.data.unchanged.since,
        message:'Candidate pages marked unchangedSince are identical to that earlier review, delivered whole in this context, so their text is not repeated. dependencyChanges lists published dependencies changed since then, or included (unchanged, newly in this candidate\'s scope), with because saying why the review depends on each. Check the whole candidate again against those changes before committing.'}}:{}),
      ...(format>=4?structure:{})};
  }
  /** A review delivered whole is this context's reading of each candidate
   * draft at its exact revision, as draft_read would be (#460). Pages named
   * unchangedSince were delivered whole by an earlier review here. A draft
   * rewritten since keeps the credit its own writing gave it. */
  private creditReviewedDrafts(s:RecordRow<Context>,r:RecordRow) {
    if(this.structuralWriter(s)){
      // A successor may have inspected a large branch page in parts. Its
      // completed stage can supply the page reading needed by edit_prepare.
      if(s.id===r.data.session||!r.data.writerPages)return;
      const graph=this.graph(s);
      if(this.staleReview(s,r,graph,true))return;
      for(const p of r.data.candidate as Page[]){
        const text=this.writerMarkdown(s,p);
        if(digest(text)!==r.data.writerPages[p.id].presentation)continue;
        this.writerInspection.remember(s,p,text);
        this.credit(s,p);
      }
      return;
    }
    for(const p of r.data.candidate as Page[]){const d=this.store.get<Page>(`${this.draftOwner(s)}:${p.id}`);
      if(d?.state==='active'&&d.data.revision===p.revision)this.store.put(row('draft-credit',`${s.id}:draft-credit:${p.id}`,s.memoir,{revision:p.revision},s.id,p.id));}
  }
  /** The latest earlier review delivered whole to this context, if any. */
  private deliveredReview(s:RecordRow<Context>,except:string) {
    return this.store.list('review',{actor:this.structuralWriter(s)?this.draftOwner(s):s.id}).filter(r=>r.id!==except&&r.data.session===s.id
      &&this.writerInspection.inspected(s,r)).at(-1);
  }
  /** Ordinary writers cannot move existing pages. Distinguish a
   * move made by the writer's own links from a concurrent published change. */
  private structureChanged(graph:Map<string,Page>,published:Page,proposed:Page,drafted:Set<string>):never {
    if(proposed.parent!==published.parent&&[published.parent,proposed.parent].some(p=>p&&drafted.has(p)))
      fail('reorganization_required',{reviewCreated:false,page:{id:published.id,title:published.title},publishedParent:published.parent,proposedParent:proposed.parent,
        message:'Your drafts give this existing page a different canonical parent, which moves it. Only an editor moves existing pages. Keep its canonical link in the published parent and make any new link an optional door (→ [[name]]); keep your other drafts, including new pages. If the move would help readers, raise it as an editorial issue naming the page, the proposed parent and the reason, and tell the sender the page was not moved.'});
    // A draft keeping a page's old title also rewrites links to it elsewhere;
    // name that draft rather than the page whose links changed.
    const stale=[...drafted].map(id=>graph.get(id)!).find(d=>{const current=this.store.get<Page>(d.id);return current?.kind==='page'&&current.data.title!==d.title;})??proposed;
    const current=this.store.get<Page>(stale.id)?.data??published;
    fail('reorganization_required',{reviewCreated:false,page:{id:stale.id,title:current.title},
      message:'This page was moved or renamed in published memory after your draft was written. Revert the stale draft, read the current page and its preparation, then prepare the edit again.'});
  }
  /** Fingerprints include delivered private rules and their canonical scope. */
  private editorialFingerprint(page:string) {
    const p=this.record<Page>(page,'page'),path:unknown[]=[],seen=new Set<string>();
    let current:Page|undefined=p.data;
    while(current&&!seen.has(current.id)){
      seen.add(current.id);const c=this.store.get(`companion:${current.id}`);
      path.push([current.id,current.parent,c?.data.revision??null]);
      current=current.parent?this.store.get<Page>(current.parent)?.data:undefined;
    }
    return digest(JSON.stringify([p.state,p.data.revision,path]));
  }
  private editorialRuleFingerprint(page:string){return digest(JSON.stringify([this.store.get(page)?.state,this.store.get(`companion:${page}`)?.data.revision??null]));}
  private recordEditorialRead(s:RecordRow<Context>,page:string,rulesOnly=false) {
    if(s.data.role!=='editor'||!s.data.task)return;
    const t=this.record<Task>(s.data.task,'task'),p=this.store.get<Page>(page);
    if(t.data.role!=='editor'||!p||p.memoir===s.memoir||p.memoir!==this.store.unit?.editor.scope)return;
    if(rulesOnly)(t.data.editorialRuleReads??={})[page]=this.editorialRuleFingerprint(page);
    else{
      (t.data.editorialReads??={})[page]=this.editorialFingerprint(page);
      if(t.data.editorialRuleReads?.[page]!==undefined)t.data.editorialRuleReads[page]=this.editorialRuleFingerprint(page);
    }
    this.store.put(t);
  }
  /** Retain dependency identity across handoffs, not reading credit. */
  private editorialDependencies(s:RecordRow<Context>,review?:string) {
    if(s.data.role!=='editor'||!s.data.task)return undefined;
    const t=this.record<Task>(s.data.task,'task');if(t.data.role!=='editor'||s.memoir===this.store.unit?.editor.scope)return undefined;
    const observed=t.data.editorialReads??{},pages=new Set(Object.keys(observed));
    // Also recover the footprint of an intact task begun by an earlier build.
    for(const session of this.store.list('session',{parent:t.id}))
      for(const credit of this.store.db.prepare('SELECT page FROM credits WHERE session=? OR session=?').all(session.id,`${session.id}:published`))
        if(this.store.get(String(credit.page))?.memoir===this.store.unit?.editor.scope)pages.add(String(credit.page));
    const frozen=review&&t.data.editorialReview?.review===review?t.data.editorialReview.dependencies:undefined;
    // A page or rule first consulted after the review has no review-time
    // identity: the reviewed candidate never depended on it, so only its
    // change since this task read it counts. One consulted before the review
    // must still match what the review froze; rereading does not revive it.
    const since=(at:Record<string,string>|undefined,page:string,now:string)=>!!review&&at?.[page]!==undefined&&at[page]!==now;
    const changed=[...pages].filter(page=>{const now=this.editorialFingerprint(page);return observed[page]!==now||since(frozen?.pages,page,now);});
    const rules=t.data.editorialRuleReads??{},changedRules=Object.keys(rules).filter(page=>{const now=this.editorialRuleFingerprint(page);return rules[page]!==now||since(frozen?.rules,page,now);});
    const nextRead=(page:string,document?:'editorial-rules')=>{
      const p=this.record<Page>(page,'page');
      return p.state==='retired'?{operation:'history_read',arguments:{memoir:p.memoir,page:p.data.name,snapshot:this.retiredReference(s,page).snapshot}}:
        {operation:'read',arguments:{page,...(document?{document}:{})}};
    };
    if(changed.length||changedRules.length||review&&!frozen)fail('editor_memory_changed',{
      publicationCreated:false,reviewCreated:false,...(review?{review}:{}),
      changed:[...changed.map(page=>({page,title:this.record<Page>(page,'page').data.title,nextRead:nextRead(page)})),
        ...changedRules.filter(page=>!changed.includes(page)).map(page=>({page,document:'editorial-rules',nextRead:nextRead(page,'editorial-rules')}))],
      message:'Shared editorial context changed or was not yet checked for this review. Read the listed current pages (or retained history for a retirement), reconcile your plan and draft, then call publication_review again. No publication occurred. Private context stays outside the public review. If your draft, summary, explanation and sources stay exactly the same and no public dependency changed, an existing approval carries over to the new review without another round; otherwise any remaining independent review uses the same two-round limit.'});
    return {pages:{...observed},rules:{...rules}};
  }
  private requireConsultedReviewCurrent(s:RecordRow<Context>,r:RecordRow) {
    const old=this.reviewDelivery.snapshot(r,'old');
    const tasks=[s.data.task!,...(r.data.reviewers as string[]),...(r.data.finalJudgment?[r.data.finalJudgment.reviewer]:[])];
    const sessions=tasks.flatMap(task=>this.store.list('session',{parent:task}).map(session=>session.id));
    const consulted=new Set<string>();
    for(const session of sessions) {
      // Investigation can inform correction findings and a later handoff. Keep
      // its dependency footprint, without transferring any delivery credit.
      for(const credit of this.store.db.prepare('SELECT page FROM credits WHERE session=? OR session=? OR session GLOB ?').all(session,`${session}:published`,`${session}:review_*`))consulted.add(credit.page as string);
    }
    // Every changed page in one refusal, never one per attempt (#463).
    const changed:{page:string;title:string;change:string;because:{relation:string}[]}[]=[];let outsideAccess=0;
    for(const page of consulted) {
      const before=old.get(page),current=this.store.get<Page>(page);
      // Private editor memory informs judgment but is not a public stage snapshot.
      if(current?.memoir!==s.memoir&&current&&this.memoir(current.memoir).data.kind==='editor')continue;
      // New proposed pages and discarded unpublished alternatives have no
      // published base. Exact candidate comparison governs surviving drafts.
      if(!before&&!current)continue;
      // A page retired before this stage is historical investigation, not a
      // current dependency. A retirement after the snapshot must still refuse.
      if(!before&&current?.kind==='page'&&current.state==='retired') {
        const latest=this.store.db.prepare('SELECT seq FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(page);
        if(latest&&Number(latest.seq)<=r.data.historyCutoff)continue;
      }
      if(!before||current?.kind!=='page'||current.state!=='active'||digest(JSON.stringify(before))!==digest(JSON.stringify(current.data))) {
        if(current?.kind==='page'&&this.allowed(s,current.memoir))changed.push({page,title:current.data.title,change:current.state!=='active'?'retired':before?'edited':'added',because:[{relation:'read'}]});
        else outsideAccess++;
      }
    }
    if(changed.length||outsideAccess)fail('stale_review',{review:r.id,publicationCreated:false,changed,...(outsideAccess?{outsideAccess}:{}),
      message:'No publication occurred and your drafts are unchanged. Pages you or the independent reviewer investigated for this stage changed after the review was created: changed names each one'+(outsideAccess?' and outsideAccess counts those you cannot see':'')+'. Read them, check that the stage still fits them, then call publication_review again; the current review scope and remaining review round, if any, still apply before publication_commit.'});
  }
  /** Drafted ancestors are inspected in this candidate. Each writer still
   * reads the other proposed ancestors in its own context. */
  private requireCandidatePreparation(s:RecordRow<Context>,page:string,graph:Map<string,Page>,candidate:Set<string>) {
    const ancestors=this.preparation(s,page,graph).slice(0,-1);
    this.requireRead(s,page,ancestors.filter(p=>!candidate.has(p.id)));
  }
  private prepareReview(token:string,summary:string,explanation:string,sources:string[],key:string,bounded:boolean,evidencePassages:string[],comparePrevious:boolean,delivery:'pages'|'whole') {
    const s=this.session(token);this.writable(s);
    return this.store.effect(s.id,key,[...['review',summary,explanation,sources],...(bounded?['bounded']:[]),...(evidencePassages.length?[evidencePassages]:[]),...(comparePrevious?['comparePrevious']:[])],()=>{
      // An ordinary writer with nothing drafted closes writing at task_finish (#808).
      if(!this.structuralWriter(s)&&!this.store.list('draft',{actor:this.draftOwner(s),state:'active'}).length&&!this.companions.drafts(s).length)fail('no_drafts');
      nonempty(summary);nonempty(explanation);
      checkOutwardReferences(this,s,s.memoir,[summary,explanation]);
      const editorialDependencies=this.editorialDependencies(s);
      this.requireForeignValidation(s);
      const rebased=this.structuralWriter(s)?[]:this.rebaseDrafts(s);
      const retired=this.stagedRetirements(s);
      for(const p of retired)this.requireProtection(s,p.id);
      const graph=this.graph(s);
      const draftedPages=new Set(this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'}).map(d=>d.parent));
      // An empty candidate (only a reorganization stage reaches one now, #808)
      // makes no graph claim and must remain possible when existing required
      // connections have been withdrawn.
      if(retired.length||draftedPages.size)try{this.validateGraph(graph,s.memoir,new Set(retired.map(p=>p.id)));}catch(error){
        // A stale draft can leave someone else's new page unplaced: name the
        // draft rather than blame that page (#529).
        const reconcile=error instanceof MemoirError&&!this.structuralWriter(s)?this.draftsToReconcile(s):[];
        if(reconcile.length)this.draftBaseChanged(s,reconcile[0].page,reconcile);
        throw error;
      }
      for(const existing of this.store.list<Page>('page',{memoir:s.memoir,state:'active'})) {
        const proposed=graph.get(existing.id);if(!proposed)continue;
        // A reverted referrer draft must not leave review showing a mechanical
        // rewrite that publication would omit. Explicit drafts already retain
        // their cosmetic link spelling; equal revisions do not make them induced.
        if(proposed.parent!==existing.data.parent||!draftedPages.has(existing.id)&&proposed.body!==existing.data.body&&contentRevision(proposed)===existing.data.revision){
          if(this.structuralWriter(s))this.requireProtection(s,existing.id);
          else {
            if(proposed.parent!==existing.data.parent)this.structureChanged(graph,existing.data,proposed,draftedPages);
            const reconcile=this.draftsToReconcile(s);if(reconcile.length)this.draftBaseChanged(s,reconcile[0].page,reconcile);
            this.checkProtection(s,existing.id);
          }
          if(!draftedPages.has(existing.id)){
            this.requireRead(s,existing.id,this.preparation(s,existing.id,this.structuralWriter(s)?graph:undefined));
            this.companions.require(s,existing.id,graph);
            this.holdPageDraft(s,proposed);
            draftedPages.add(existing.id);
          }
        }
      }
      // Gathered here, after the loop above held the drafts this candidate induces.
      const pages=this.candidatePages(s,graph,retired),{drafts:ds,candidate,oldPages}=pages;
      // Name every draft whose published base changed in the first refusal
      // that meets one, read_before_write included (#463).
      const reconcile=this.structuralWriter(s)?[]:this.draftsToReconcile(s),staleBases=reconcile.length?{draftsToReconcile:reconcile}:{};
      const restrictedCitations=new Set<string>();
      for(const d of ds) {
        const p=graph.get(d.parent)!;const old=this.store.get<Page>(p.id)?.data;
        validateNarrative(p.body,undefined,p.id);
        // Every writer's new page meets the limit; extending an existing page does not.
        if(!old&&proseLength(p.body)>NEW_PAGE_LIMIT)fail('new_page_size');
        if(this.structuralWriter(s)){
          if(old)this.requireProtection(s,p.id);
        }else {
          if(old){
            this.requireRead(s,p.id,this.preparation(s,p.id),undefined,staleBases);
            if(this.store.get(`${this.draftOwner(s)}:base:${p.id}`)?.data.revision!==old.revision)this.draftBaseChanged(s,p.id,reconcile);
          }
          if(old)this.checkProtection(s,p.id);if(old&&old.parent!==p.parent)this.structureChanged(graph,old,p,draftedPages);}
        for(const [reference,source] of citations(p.body))
          if(this.requireLocalSource(s,source,{reviewCreated:false,page:p.id,reference})==='report-source')restrictedCitations.add(source);
        this.requireCandidatePreparation(s,p.id,graph,draftedPages);
      }
      const companions=this.companions.review(s,graph);
      for(const mutation of companions?.mutations??[]){
        if(this.structuralWriter(s)){if(this.store.get(mutation.page)?.kind==='page')this.requireProtection(s,mutation.page);}
        else this.checkProtection(s,mutation.page);
      }
      const passages=this.reviewPassages(s,sources,evidencePassages);
      for(const [index,source] of sources.entries()){this.requireLocalSource(s,source,{reviewCreated:false,field:'sources',index});
        if(this.continuedReport(s)&&!this.store.get(`${s.id}:source:${source}`)&&!passages.some(p=>p.source===source))fail('source_unread',JSON.stringify({error:'source_unread',source,message:'Read the supporting source, or its relevant passages with source_locate/source_passage and include their receipts in evidencePassages, in this context before reviewing continued work.'}));
      }
      // A source cited more often than before needs its source among the
      // evidence; moving or rewording cited text does not (#127, D-527).
      // Every save has already reported the same list (citedMoreOftenNotice).
      const unsupported=this.citedMoreOften(s,pages).filter(a=>!sources.includes(a.source));
      if(unsupported.length){const missing=unsupported.map(a=>a.source),[first]=unsupported[0].passages,one=missing.length===1;
        // Only a scribe's context holds whole-source read credit (sourceRead);
        // an editor has none to consult and keeps the general step. A scribe
        // is sent to read only what this context has not read.
        const unread=s.data.role==='report'?missing.filter(source=>!this.store.get(`${s.id}:source:${source}`)):missing;
        // Never suggest expanding the selection to release restricted intake.
        // requireLocalSource checked every candidate citation above.
        const restricted=missing.filter(source=>restrictedCitations.has(source));
        const step=restricted.length?'At commit, readers get the full title and text of each selected source listed under restricted. Check permission first. For mixed material, use source_excerpt and change the draft to cite its new ID. Omit unsupported claims. Retry with all permitted supporting sources.':
          !unread.length?`This context has read ${one?'it':'them all'}: call publication_review again, changing only sources to the list in next.`:
          unread.length<missing.length?'Read each one this context has not read (next names the first), then call publication_review again with all evidence supporting the cited text.':
          'Read each, then call publication_review again with all evidence supporting the cited text.';
        const next=unread.length?{operation:'source_read',arguments:{source:unread[0]}}:
          restricted.length?undefined:{operation:'publication_review',arguments:{sources:[...sources,...missing]}};
        fail('commit_evidence',JSON.stringify({
        error:'commit_evidence',reviewCreated:false,page:first.page,reference:first.references[0],source:missing[0],missing,
        passages:unsupported.flatMap(a=>a.passages.map(p=>({source:a.source,...p}))),
        message:`No publication review was created. The proposed pages cite ${one?'a retained source':`${missing.length} retained sources`} more often than before, but sources omits ${one?'it':'them'} (missing lists ${one?'it':'them'}). ${CITED_MORE_RULE} ${CITED_MORE_DUPLICATE} ${step} Only a successful review returns a token for publication_commit.`,
        ...(restricted.length?{restricted}:{}),next,help:'sys_publish'
      }));}
      const token=id('review');
      const warnings=citationRemovals(oldPages,candidate,token);
      const datedReviewWarnings=reviewChanges(this.store,s.memoir,oldPages,candidate).removed;
      // Every review binds the published pages it depends on, not the whole
      // instance: an unrelated publication must not stale it (#109).
      const dependencyScope='page-dependencies-1';
      // Published bases a reorganization writer read beside its branch are consulted too.
      const consulted=[...new Set(this.contexts.readingSessions(s).flatMap(session=>this.store.db.prepare('SELECT page FROM credits WHERE session=? OR session=?').all(session,`${session}:published`).map(c=>c.page as string)))].filter(page=>{const p=this.store.get<Page>(page);return p?.memoir===s.memoir||p&&this.memoir(p.memoir).data.kind!=='editor';});
      const {revisions,grants,reasons}=this.reviewDependencies(s,consulted);
      const historyCutoff=this.store.db.prepare('SELECT coalesce(max(seq),0) AS seq FROM history_order').get()!.seq;
      const incomingLinks=this.incomingLinks(s,graph,candidate,new Set(ds.map(d=>d.parent)));
      // Exact reuse needs identical stored text and content revision, and an
      // earlier review this same context received whole; never a fresh one.
      const previous=this.deliveredReview(s,token);
      const unchangedPages=previous?candidate.filter(p=>previous.data.candidate.some((q:Page)=>q.id===p.id&&sameText(p,q))).map(p=>p.id):[];
      const unchanged=unchangedPages.length?{review:previous!.id,pages:unchangedPages,since:(({changed,connections,outsideAccess})=>({dependencyChanges:changed,...(connections.length?{connections}:{}),...(outsideAccess?{outsideAccess}:{})}))(this.dependencyChanges(s,previous!,{revisions,grants,reasons}))}:undefined;
      // A warning identical to one that earlier review delivered here is named,
      // not repeated: its ID still changes, so it is confirmed afresh (#527).
      const warningText=(w:ReturnType<typeof citationRemovals>[number])=>JSON.stringify([w.source,w.before,w.after,w.passages]);
      const seenWarnings=new Set(((previous?.data.warnings??[]) as typeof warnings).map(warningText));
      const repeated=warnings.filter(w=>seenWarnings.has(warningText(w))).map(w=>w.source);
      const warningsUnchanged=repeated.length?{review:previous!.id,sources:repeated}:undefined;
      // Paragraph counts against the published base of each draft that has
      // one (#130); the comparison itself is asked for page by page.
      const paragraphs=Object.fromEntries(candidate.flatMap(p=>{const base=this.store.get<Page>(p.id);
        return base?.kind==='page'&&base.state==='active'&&this.allowed(s,base.memoir)?[[p.id,paragraphCounts(this.renderPage(s,this.linkSpelling(s,base.data)),this.renderPage(s,this.linkSpelling(s,p)),base.data.body===p.body)]]:[];}));
      this.store.put(row('review',token,s.memoir,{candidate,retired,...(companions?{companions}:{}),revisions,grants,foreignObservations:this.foreignValidation?.observations??{},dependencyScope,consulted,historyCutoff,summary,explanation,sources,...(passages.length?{evidencePassages:passages}:{}),warnings,...(warningsUnchanged?{warningsUnchanged}:{}),datedReviewWarnings,incomingLinks,session:s.id,...(comparePrevious&&previous?{writerComparisonBase:previous.id}:{}),...(unchanged?{unchanged}:{}),...(Object.keys(paragraphs).length?{paragraphs}:{}),...(rebased.length?{rebased}:{})},this.structuralWriter(s)?this.draftOwner(s):s.id));
      if(editorialDependencies){const t=this.tasks.owned(s);t.data.editorialReview={review:token,dependencies:editorialDependencies};this.store.put(t);}
      const r=this.record(token,'review');
      const broad=this.structuralWriter(s);
      const rulePages=this.companions.reviewPages(s,graph);
      const cycle=this.tasks.owned(s).data.publicationReview;
      // Removing a local rule or changing scope while correcting does not erase
      // the current publication's review history.
      if(broad||rulePages.length||cycle){
        r.data.reviewScope=broad?'structural':cycle&&this.store.get(cycle.review)?.data.reviewScope==='structural'?'structural':'rules';
        r.data.rulePages=rulePages;this.store.put(r);this.createStageReviewers(s,token,reasons);
      }
      const review=this.record(token,'review');
      if(delivery==='pages')this.writerInspection.plan(s,review,previous);
      const result=this.reviewResult(s,review);
      if(!bounded){if(this.writerInspection.inspected(s,review))this.creditReviewedDrafts(s,review);return result;}
      review.data.boundedInspection=true;this.store.put(review);
      const text=this.partText(s,result),version=digest(text);
      return {token,inspectionRequired:true,...(review.data.writerOverviewVersion>=4?{overviewReadRequired:true as const}:{}),...(result.reviewers?.length?{reviewers:result.reviewers}:{}),
        ...(result.requiredFullPages!==undefined?{requiredFullPages:result.requiredFullPages}:{}),...(result.reviewerWaits?{reviewerWaits:result.reviewerWaits}:{}),
        version,totalCharacters:text.length,next:{operation:'publication_review_part',arguments:{token,offset:0,version}}};
    });
  }
  publicationReviewPart(token:string,review:string,offset=0,limit=8000,version?:string,page?:string,structure=false) {
    const s=this.session(token);this.writable(s);const r=this.store.get(review);
    if(!r||r.kind!=='review'||r.actor!==(this.structuralWriter(s)?this.draftOwner(s):s.id))fail('unavailable');
    if(r.state!=='active')this.reviewClosed(r);
    if(r.data.writerPages){
      const stale=this.staleDependencies(s,r,this.reviewDependencies(s,r.data.consulted));
      if(stale)fail('stale_review',stale);
    }
    if(structure&&(page!==undefined||!r.data.writerPages||!r.data.snapshots))fail('invalid_arguments','Open a frozen structure map using only its structural review token, structure:true and optional part arguments.');
    let target:Page|undefined;
    if(page!==undefined){
      if(!r.data.writerPages)fail('unavailable','This earlier review has review parts only. Omit page to continue its inspection.');
      const candidates=r.data.candidate as Page[];
      // Proposed names are unique in the validated graph, including when
      // another candidate takes the old name of a page being renamed.
      target=candidates.find(p=>p.id===page||p.name===page);
      if(!target)fail('unavailable');
    }
    if(r.data.writerPages&&s.id!==r.data.session&&!structure){
      const graph=this.graph(s),pages=r.data.candidate as Page[],ids=new Set(pages.map(p=>p.id));
      for(const p of target?[target]:pages)this.requireCandidatePreparation(s,p.id,graph,ids);
    }
    const text=target?this.writerMarkdown(s,target,r):this.partText(s,structure?this.reviewDelivery.structure(s,r):this.reviewResult(s,r));
    if(target&&digest(text)!==r.data.writerPages[target.id].presentation)
      fail('stale_review','The displayed page text changed. Request a current publication review.');
    const part=this.inspectPart(s,target?'publication-page':structure?'publication-structure':'publication',target?review+':'+target.id:review,text,offset,limit,version);
    if(part.complete&&this.writerInspection.inspected(s,r))this.creditReviewedDrafts(s,r);
    this.event(s.memoir,s.actor,'memoir',s.data.task!,'publication_part_read',{review,...part,...(structure?{structure:true}:{}),...(target?{page:target.id,format:'Markdown'}:{})});
    return {token:review,...part,...(structure?{structure:true}:{}),...(target?{page:target.name,format:'Markdown'}:{}),next:part.complete?null:{operation:'publication_review_part',
      arguments:{token:review,...(target?{page:target.name}:{}),...(structure?{structure:true}:{}),offset:part.firstUnreadOffset!,version:part.version,limit}}};
  }
  publish(token:string,reviewToken:string,key:string,intentionalCitationRemovals:string[]=[]) {
    const s=this.session(token,false);
    return this.store.effect(s.id,key,intentionalCitationRemovals?.length?['publish',reviewToken,intentionalCitationRemovals]:['publish',reviewToken],()=>{
      try{this.session(token);this.writable(s);}catch(error){throw this.withStaleReview(s,reviewToken,error);}
      this.requireForeignValidation(s);
      const r=this.store.get(reviewToken);
      if(!r||r.kind!=='review'||r.actor!==(this.structuralWriter(s)?this.draftOwner(s):s.id))fail('unavailable',JSON.stringify({
        error:'unavailable',publicationCreated:false,
        message:'No usable publication review was found for this context. This call published nothing. Read sys_publish and call publication_review; after a successful review, pass its returned token to publication_commit. Do not use an error message as a review token.',
        help:'sys_publish',next:{operation:'publication_review'}
      }));
      if(r.state!=='active')this.reviewClosed(r);
      this.editorialDependencies(s,r.id);
      if(JSON.stringify(r.data.foreignObservations??{})!==JSON.stringify(this.foreignValidation?.observations??{}))fail('stale_review','Foreign source observations changed after review. Read and review the candidate again.');
      // No backward compatibility (D-521): a review without a dependency
      // scope was made by an earlier build.
      if(r.data.dependencyScope!=='page-dependencies-1')fail('stale_review',{review:r.id,publicationCreated:false,
        message:'No publication occurred and your drafts are unchanged. This review was created by an earlier Memoir version and can no longer publish. Call publication_review again and commit with its new token.'});
      if(this.structuralWriter(s)&&r.data.reviewScope!=='structural')fail('stale_review',{review:r.id,publicationCreated:false,message:'Every editor publication needs broad verification. Request a current publication review.'});
      if(r.data.reviewScope||this.structuralWriter(s)){this.requireStageApproval(s,r);this.requireConsultedReviewCurrent(s,r);}
      const ds=this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'});
      const retirements=this.store.list('retire-draft',{actor:this.draftOwner(s),state:'active'});
      const retired:Page[]=r.data.retired??[];
      const graph=this.graph(s);
      const stale=this.staleReview(s,r,graph);
      if(stale)fail('stale_review',stale);
      // An empty candidate (a reorganization stage, or an ordinary review
      // retained from before #808) makes no graph claim and must remain
      // possible when existing required connections have been withdrawn.
      if(retired.length||ds.length)this.validateGraph(graph,s.memoir,new Set(retired.map(p=>p.id)));
      this.companions.current(s,r.data.companions,graph);
      for(const mutation of r.data.companions?.mutations??[]){
        if(this.structuralWriter(s)){if(this.store.get(mutation.page)?.kind==='page')this.requireProtection(s,mutation.page);}
        else this.checkProtection(s,mutation.page);
      }
      const edited=this.staleReview(s,r,graph,true);
      if(edited)fail('stale_review',edited);
      // Retained reviews can predate the current writing rules.
      for(const p of r.data.candidate as Page[])validateNarrative(p.body,undefined,p.id);
      // Only a current review's remaining parts are worth reading: staleness
      // above is reported first, so it never waits for a second attempt (#463).
      if((r.data.boundedInspection||s.id!==r.data.session)&&!this.store.get(`${s.id}:inspection:publication:${r.id}`)?.data.complete)fail('publication_unread','Read every publication_review_part of this exact review in this context before publishing.');
      const unread=this.writerInspection.unread(s,r);
      if(unread.length)fail('publication_unread',{review:r.id,pages:unread.map(p=>p.name),
        message:'Open each listed page with publication_review_part using this token, in any order, then confirm publication.'});
      if(r.data.writerPages&&(r.data.candidate as Page[]).some(p=>digest(this.writerMarkdown(s,p,r))!==r.data.writerPages[p.id]?.presentation))
        fail('stale_review',{review:r.id,publicationCreated:false,message:'The displayed page text changed. Request a current publication review.'});
      // Recompute for reviews retained by older builds as well as current ones.
      const removals=citationRemovals([...r.data.candidate.flatMap((p:Page)=>{const old=this.store.get<Page>(p.id);return old?[old.data]:[];}),...retired],r.data.candidate,r.id);
      const required=removals.map(warning=>warning.id);
      const supplied=Array.isArray(intentionalCitationRemovals)?intentionalCitationRemovals:[],suppliedSet=new Set(supplied),requiredSet=new Set(required);
      if(!Array.isArray(intentionalCitationRemovals)||suppliedSet.size!==supplied.length||required.length!==supplied.length||required.some(id=>!suppliedSet.has(id))){
        const unknown=[...suppliedSet].filter(id=>typeof id==='string'&&!requiredSet.has(id));
        const seen=new Set<string>(),duplicates=[...new Set(supplied.filter(id=>{if(typeof id!=='string')return false;const repeated=seen.has(id);seen.add(id);return repeated;}))];
        const bounded=(ids:string[])=>({ids:ids.slice(0,8).map(id=>id.length>96?id.slice(0,96)+'…':id),more:Math.max(0,ids.length-8)});
        fail('citation_removal_confirmation',JSON.stringify({
          error:'citation_removal_confirmation',publicationCreated:false,review:reviewToken,
          unconfirmed:required.filter(id=>!suppliedSet.has(id)),unknown:bounded(unknown),duplicates:bounded(duplicates),
          ...(!Array.isArray(intentionalCitationRemovals)?{expected:'array of warning ID strings'}:{}),
          message:'Publication has not occurred; this review remains usable. Supply intentionalCitationRemovals as an array containing every intentional warning ID from this review exactly once. unconfirmed names missing IDs; unknown and duplicates identify supplied IDs to correct. Check each affected source and the meaning it supported. Restore unintended losses and obtain a fresh review, or confirm the intentional removals together. The warning only checks that nothing was deleted by mistake: removal is often right when passages were rewritten, moved or consolidated and each claim stays cited where it lives. Confirmation does not replace source checking or independent structural review.',
          help:'sys_publish'
        }));
      }
      const publication=id('pub');
      publishReportSources(this.store,this.tasks.owned(s),r.data.sources,this.now());
      const beforeReviews=[...r.data.candidate.flatMap((p:Page)=>{const old=this.store.get<Page>(p.id);return old?[old.data]:[];}),...retired];
      this.checkProtection(s,...(r.data.candidate as Page[]).map(p=>p.id));
      // Counts come from the records this commit writes, not the review's claims (#462).
      const pageCounts={created:0,changed:0,retired:0},pageSizes:{page:string;prose:number}[]=[];
      for(const p of r.data.candidate as Page[]) {
        const {revision:_,updated:__,...base}=p,before=this.store.get<Page>(p.id);const written=this.insertPage(base,publication);
        if(!before)pageCounts.created++;else if(!sameText(before.data,written))pageCounts.changed++;
        pageSizes.push({page:p.id,prose:proseLength(written.body)});
        this.credit(s,written);
        recordEdit(this.store,p.memoir,p.id,this.now());
        if(proseLength(written.body)>8000&&!this.store.list('maintenance',{memoir:p.memoir}).some(m=>m.data.reason==='size'&&m.data.page===p.id&&['pending','running'].includes(m.state)))this.store.put(row('maintenance',id('size'),p.memoir,{page:p.id,reason:'size',triggered:this.now()},'',p.id,'pending'));
      }
      for(const p of retired){
        this.requireProtection(s,p.id);const snapshot=this.latestRevision(p.id),record=this.record(p.id,'page');record.state='retired';this.store.put(record);pageCounts.retired++;
        this.store.put(row('retirement',`retirement:${p.id}`,s.memoir,{snapshot,publication,at:this.now()},s.data.task!,p.id));
        this.store.put(row('revision',id('rev'),s.memoir,{page:p,reason:publication,retired:true},'',p.id));
        for(const work of this.store.list('maintenance',{memoir:s.memoir,parent:p.id,state:'pending'})){work.state='retired';work.data.publication=publication;this.store.put(work);}
      }
      for(const p of retired){
        let parent=p.parent;
        while(parent&&retired.some(q=>q.id===parent))parent=retired.find(q=>q.id===parent)!.parent;
        if(parent)for(const issue of this.store.list('curation-issue',{parent:p.id})){issue.parent=parent;this.store.put(issue);}
      }
      if(s.data.role==='editor'&&s.data.task)this.editor.recordReduction(s.data.task,publication,[...(r.data.candidate as Page[]),...retired].map(p=>p.id));
      this.companions.publish(s,r.data.companions,publication);
      publishReviews(this.store,s.memoir,beforeReviews,r.data.candidate.map((p:Page)=>this.page(p.id)),this.now());
      for(const d of [...ds,...retirements]){d.state='published';this.store.put(d);}
      const parent=this.tasks.owned(s);delete parent.data.publicationReview;this.store.put(parent);
      for(const task of r.data.reviewers??[])this.tasks.releaseApproved(task);
      s.data.closedWriting=!this.structuralWriter(s);this.store.put(s);r.state='published';this.store.put(r);
      let protectionReleased=0;
      if(this.structuralWriter(s)){protectionReleased=this.releaseProtection(s);const state=this.reorganizationState(s,false);state.data.checks=null;this.store.put(state);}
      const {plan:_oldPlan,scratchpad:_privateWorkingState,...publicReview}=r.data;
      this.store.put(row('publication',publication,s.memoir,{...publicReview,plan:r.data.explanation,warnings:removals,intentionalCitationRemovals,session:s.id,task:s.data.task,at:this.now()},s.actor,s.data.task??''));
      this.event(s.memoir,s.actor,'memoir',s.data.task!,'publication',{publication,summary:r.data.summary,pages:[...r.data.candidate,...retired].map((p:Page)=>p.id),retired:retired.map(p=>p.id)});
      const status=r.data.candidate.length||retired.length||r.data.companions?.mutations.length?'published':'no-change';
      if(this.structuralWriter(s))return {publication,status,pageCounts,pageSizes,sizeTarget:this.editor.publishedSize(s.data.task!),protectionReleased,protectionHeld:this.store.list('freeze',{actor:s.data.task!,state:'active'}).length,
        reviewerResult:this.tasks.publishedReviewResult(s,r)??null,closing:this.tasks.closingSteps(s)};
      return {publication,status,pageCounts,pages:r.data.candidate.map((p:Page)=>p.id),retired:retired.map(p=>p.id),writingClosed:true,activeDrafts:[],
        next:this.batches.sessionReport(s.data.task!)?'This report has published. Follow closing for issues, confirmations and one final reply.':'Writing closed. Follow closing in order; use session_handoff for further page work.',
        closing:this.tasks.closingSteps(s)};
    });
  }
  /** The stale_review refusal for review r, or undefined while it is current:
   * the writer's own draft changes since r together with the published
   * changes it depends on, so one refusal names every invalidation (#463).
   * Graph validation derives canonical parents, so unless exact the writer's
   * drafts are compared without them: those edits explain a mismatch before
   * published changes do. The exact comparison follows validation. */
  private staleReview(s:RecordRow<Context>,r:RecordRow,graph=this.graph(s),exact=false) {
    const ds=this.store.list<Page>('draft',{actor:this.draftOwner(s),state:'active'});
    const retirements=this.store.list('retire-draft',{actor:this.draftOwner(s),state:'active'});
    const retired:Page[]=r.data.retired??[],candidate=r.data.candidate as Page[];
    const same=(a:Page,b:Page)=>exact?JSON.stringify(a)===JSON.stringify(b):JSON.stringify({...a,parent:null})===JSON.stringify({...b,parent:null});
    const drafts=[
      ...ds.filter(d=>!candidate.some(p=>p.id===d.parent)).map(d=>({page:d.parent,change:'draft added'})),
      ...candidate.filter(p=>!ds.some(d=>d.parent===p.id)).map(p=>({page:p.id,change:'draft reverted'})),
      ...candidate.filter(p=>ds.some(d=>d.parent===p.id)&&!same(p,graph.get(p.id)!)).map(p=>({page:p.id,change:'draft edited'})),
      ...retirements.filter(d=>!retired.some(p=>p.id===d.parent)).map(d=>({page:d.parent,change:'retirement added'})),
      ...retired.filter(p=>!retirements.some(d=>d.parent===p.id)).map(p=>({page:p.id,change:'retirement withdrawn'}))];
    const stale=exact?undefined:this.staleDependencies(s,r,this.reviewDependencies(s,r.data.consulted));
    if(!drafts.length)return stale;
    // Pages added or unlinked may follow from the writer's edits, so only
    // edited and retired pages join them.
    const published=stale?.changed.filter(c=>c.change==='edited'||c.change==='retired')??[];
    const recovery=this.reconcileRecovery(s,stale?.draftsToReconcile??[],published.filter(c=>c.change==='edited').map(c=>this.currentReadStep(s,c.page))),reads=recovery.reads;
    return {review:r.id,publicationCreated:false,
      changed:[...drafts.map(c=>({...c,title:graph.get(c.page)?.title??this.store.get<Page>(c.page)?.data.title??candidate.find(p=>p.id===c.page)?.title})),...published],
      ...recovery.fields,...(reads.length&&!this.structuralWriter(s)?{nextRead:reads[0],next:[...reads,{operation:'publication_review'}]}:{}),
      message:'No publication occurred. Your drafts changed after this review was created, so it no longer shows what would be published: changed names each one. Call publication_review again to review the current drafts and commit with its new token.'
      +(published.length?' Published pages it depends on also changed (edited or retired, with because saying why): read each and check that your drafts still fit it before reviewing again.':'')
      +(recovery.text&&` ${recovery.text}`)
      +(this.structuralWriter(s)?' A structural stage then needs its independent reviewer\'s approval of the new review.':'')};
  }
  /** A commit refused for unread preparation also says whether its review is
   * stale, including by the writer's own later edits, so one attempt names
   * both recoveries (#463). */
  private withStaleReview(s:RecordRow<Context>,reviewToken:string,error:unknown) {
    if(!(error instanceof MemoirError)||!['system_preparation','task_preparation'].includes(error.code))return error;
    const r=this.store.get(reviewToken);
    if(r?.kind!=='review'||r.state!=='active'||r.actor!==(this.structuralWriter(s)?this.draftOwner(s):s.id)||r.data.dependencyScope!=='page-dependencies-1')return error;
    let stale:Record<string,any>|undefined;
    try{if(this.structuralWriter(s))this.requireConsultedReviewCurrent(s,r);stale=this.staleReview(s,r);}
    catch(inner){if(!(inner instanceof MemoirError)||inner.code!=='stale_review')throw inner;stale=JSON.parse(inner.message);}
    if(!stale)return error;
    const {error:_,message,transient:__,...detail}=JSON.parse(error.message),{review:___,publicationCreated:____,message:staleMessage,next:_____,nextRead:______,...staleDetail}=stale;
    return new MemoirError(error.code,JSON.stringify({error:error.code,...detail,staleReview:staleDetail,
      message:message+' This review is also stale (staleReview says why), so after these reads call publication_review again'+(this.structuralWriter(s)?' and get its independent approval':'')+' instead of retrying this commit.'}));
  }
  reportAudience(s:RecordRow<Context>,home:string) {
    if(s.memoir!==home||s.data.delegatedAuthorization||s.data.remoteCredentialHash)return {};
    const account=this.store.get(s.actor);
    if(account?.kind!=='account'||account.state!=='active'||account.memoir!==home)return {};
    return {account:s.actor,owner:account.data.owner===true&&this.designatedOwner(home).id===s.actor};
  }
  exportMemoir(token:string,memoir:string) {
    const s=this.session(token);
    return this.store.snapshot(()=>exportSnapshot(this.store,memoir,m=>this.allowed(s,m),true,this.reportAudience(s,memoir)));
  }
  /** Fixed ordinary inspection route; no AI context, read credit or effect. */
  exportForAccount(credential:string,memoir?:string) {
    return this.inspectForAccount(credential,memoir,(store,id,allowed,s)=>exportSnapshot(store,id,allowed,true,this.reportAudience(s,id)));
  }
  /** Synchronous callback keeps all incremental reads in one authorized snapshot. */
  inspectExportForAccount<T>(credential:string,memoir:string|undefined,write:(snapshot:ReturnType<typeof exportSnapshot>,store:Store)=>T) {
    return this.inspectForAccount(credential,memoir,(store,id,allowed,s)=>write(exportSnapshot(store,id,allowed,false,this.reportAudience(s,id)),store));
  }
  currentPagesForAccount(credential:string,memoir?:string) {
    return this.inspectForAccount(credential,memoir,currentPagesSnapshot);
  }
  /** Bounded authorized directory shared by human clients and outside AIs. */
  memoirsForAccount(credential:string,input:{after?:string;limit?:number}={}) {
    return this.inspectForAccount(credential,undefined,(store,home,allowed)=>{
      const limit=input.limit??50;
      if(!Number.isInteger(limit)||limit<1||limit>100)fail('inspection_limit');
      const rows=[...new Set([...readingReach(store,home).memoirs,this.memoir(home).data.editor])].filter(id=>id>(input.after??'')&&allowed(id)).sort();
      const items:{id:string;name:string;kind:string;index:string;home:boolean;tree:boolean}[]=[];
      let more=false;
      for(const id of rows){
        if(items.length===limit){more=true;break;}
        const m=this.memoir(id).data;
        items.push({id,name:String(m.name).slice(0,1024),kind:m.kind,index:m.index,home:id===home,tree:m.kind!=='system'});
      }
      return {format:'memoir-catalog-1' as const,reportAudience:'submitter-or-owner' as const,access:this.ownsForInspection(credential,home)?'owner' as const:'member' as const,items,next:more?items.at(-1)!.id:null,readingCredit:false};
    });
  }
  private ownsForInspection(credential:string,home:string) {
    const account=this.accountCredential(credential);
    return account.memoir===home&&this.memoir(home).data.kind==='ordinary'&&account.data.owner===true&&this.designatedOwner(home).id===account.id;
  }
  editorialViewForAccount(credential:string,query:EditorialQuery) {
    return this.inspectForAccount(credential,undefined,(store,home,allowed)=>{
      if(!allowed(home)||!this.ownsForInspection(credential,home))fail('unavailable');
      const scopes=[home,this.memoir(home).data.editor as string].filter(allowed);
      return editorialView(store,home,scopes,query);
    });
  }
  /** The names a connection calling its memoir `label` gives the memoirs this
   * credential reads, as a fresh context's bridge issues them (MemoryBridge). */
  memoirNamesForAccount(credential:string,label:string) {
    return this.inspectForAccount(credential,undefined,(store,home,allowed)=>nameMemoirs(new Map([[label,home],['system','system']]),[
      ...this.editorMemoryNames(home,label).filter(([,memoir])=>allowed(memoir)).map(([name,memoir])=>({name,memoir})),
      ...[...readingBindingView(store,home)].filter(([,memoir])=>memoir!=='system'&&allowed(memoir))
        .map(([name,memoir])=>({name,memoir})).sort((a,b)=>a.memoir.localeCompare(b.memoir))],label));
  }
  /** `memoir` is the memoir to inspect, an ID the caller resolved from a
   * name; it defaults to the credential's own. Access is checked here. */
  structureForAccount(credential:string,query:StructureQuery,memoir?:string) {
    return this.inspectForAccount(credential,memoir,(store,memoir,allowed)=>{
      const audience=this.readingAudience(credential,memoir,query.scope);
      return structureReadActivity(store,memoir,structure(store,memoir,allowed,query),audience,this.now(),query.reference);
    });
  }
  private readingAudience(credential:string,target:string,scope?:ReadingScope):ReadingAudience|null {
    const account=this.accountCredential(credential);
    const owner=account.data.owner===true&&this.designatedOwner(account.memoir).id===account.id
      &&[account.memoir,this.memoir(account.memoir).data.editor].includes(target);
    if(scope==='memoir'&&!owner)fail('unavailable');
    if(owner&&scope!=='mine')return {scope:'memoir'};
    return target===account.memoir?{scope:'mine',account:account.id}:null;
  }
  readingHistoryForAccount(credential:string,query:ReadingHistoryQuery={}) {
    return this.inspectForAccount(credential,undefined,(store,home,allowed)=>{
      if(!allowed(home))fail('unavailable');
      return readingHistory(store,home,this.accountCredential(credential).id,query);
    });
  }
  readingSampleForAccount(credential:string,query:{scope?:ReadingScope;page?:string}) {
    return this.inspectForAccount(credential,undefined,(store,home,allowed)=>{
      if(!allowed(home))fail('unavailable');
      const audience=this.readingAudience(credential,home,query.scope);
      if(!audience)fail('unavailable');
      return readingSample(store,home,this.memoir(home).data.index,audience,query.page);
    });
  }
  pageViewForAccount(credential:string,page:string,memoir?:string) {
    return this.inspectForAccount(credential,memoir,(store,memoir,allowed)=>pageView(store,memoir,allowed,page));
  }
  private inspectForAccount<T>(credential:string,memoir:string|undefined,inspect:(store:Store,memoir:string,allowed:(memoir:string)=>boolean,s:RecordRow<Context>)=>T) {
    return this.store.snapshot(()=>{
      const a=this.accountCredential(credential);
      // Authenticate the home before serving through it; foreign availability is
      // checked only by the ordinary access predicate, without revealing its state.
      requireAvailable(this.store,a.memoir);
      const s=row<Context>('session','export',a.memoir,{account:a.id,memoir:a.memoir,role:'external',task:null,context:'export',tokenHash:'',entry:'sys_external',closedWriting:true,accountCredentialHash:digest(credential)},a.id);
      const allowed=(m:string)=>this.allowed(s,m)&&(this.store.get(m)?.data.kind!=='editor'||
        a.data.owner===true&&this.memoir(a.memoir).data.editor===m&&this.designatedOwner(a.memoir).id===a.id);
      return inspect(this.store,memoir??a.memoir,allowed,s);
    });
  }
  draftOwner(s:RecordRow<Context>) {return this.structuralWriter(s)?s.data.task!:s.data.task&&s.data.role==='report'?this.record<Task>(s.data.task,'task').data.draftOwner??s.id:s.id;}
  /** Tasks that ended while holding protection in this memoir: their freezes
   * await host recovery. */
  strandedProtection(memoir:string) {
    return [...new Set(this.store.list('freeze',{memoir,state:'active'}).map(f=>f.actor))]
      .flatMap(id=>{const t=this.store.get(id);return t?.kind==='task'&&!terminal(t.state)?[]:[{id,state:t?.state??'unavailable'}];});
  }
  /** Reorganizations of one memoir run concurrently within the dispatcher's
   * capacity; per-page protection keeps their stages apart (#719). None
   * launches while a stranded protection awaits recovery. */
  requireReorganizationRecovery(memoir:string) {
    const stranded=this.strandedProtection(memoir);
    if(stranded.length)fail('maintenance_recovery_required',{strandedTasks:stranded});
  }
  /** The earliest pending size work whose target no other task protects. */
  private reorganizationState(s:RecordRow<Context>,checked=true) {
    if(!this.structuralWriter(s))fail('reorganization_required');
    const state=this.record(`reorganization:${this.tasks.owned(s).id}`,'reorganization');
    if(checked&&!state.data.checks?.original)fail('source_investigation_required');
    return state;
  }
  /** Another task's protection that refuses this writer's draft_write. */
  private protection(s:RecordRow<Context>,page:string) {
    if(this.store.get(page)?.memoir!==s.memoir)return undefined;
    const maintenance=maintenanceBlocker(this.store,page,s.data.task??undefined);
    return maintenance&&{maintenance,
      ...(s.data.role==='report'?{next:'Continue independent safe work, or session_handoff with waitForMaintenance and text naming unconfirmed items and remaining work. This waits for protection to change.'}:
        {next:'Continue independent safe work, task_wait for its task, or session_handoff with waitForMaintenance.'}),
      waitForMaintenance:[{page,task:maintenance.task,revision:maintenance.revision}]};
  }
  /** One refusal names every blocking protection among the pages. */
  private checkProtection(s:RecordRow<Context>,...pages:string[]) {
    const blocked=pages.flatMap(page=>{const b=this.protection(s,page);return b?[b]:[];});
    if(!blocked.length)return;
    const [first]=blocked;
    fail('under_maintenance',{page:first.maintenance.page,task:first.maintenance.task,status:'pending',saved:false,...first,waitForMaintenance:blocked.flatMap(b=>b.waitForMaintenance)});
  }
  /** The same check, reported where an ordinary writer reads a page it could
   * draft, before composing a draft (#443). Advisory: draft_write rechecks. */
  private ordinaryWriting(s:RecordRow<Context>) {return s.data.role==='report'&&!!s.data.task&&!s.data.closedWriting;}
  private protectionNotice(s:RecordRow<Context>,page:string) {
    if(!this.ordinaryWriting(s))return undefined;
    const blocked=this.protection(s,page);
    return blocked&&{holder:(this.store.get(blocked.maintenance.task)?.data.role??'unavailable') as string,blocksDraft:true,...blocked};
  }
  private requireProtection(s:RecordRow<Context>,page:string) {
    const f=this.store.get(`freeze:${page}`);
    if(!f||f.state!=='active'||f.actor!==s.data.task)fail('protection_required');
    if(this.page(page).revision!==f.data.revision)fail('protected_version_changed');
  }
  private releaseProtection(s:RecordRow<Context>) {
    const held=this.store.list('freeze',{actor:s.data.task!,state:'active'});
    for(const f of held){f.state='released';this.store.put(f);}
    return held.length;
  }
  reorganizationCheck(token:string,checks:{original:string;preservation:string;connections:string},key:string) {
    const s=this.session(token);this.writable(s);
    return this.store.effect(s.id,key,['structuralChecks',checks],()=>{
      const state=this.reorganizationState(s,false);for(const text of [checks.original,checks.preservation,checks.connections])nonempty(text);
      checkOutwardReferences(this,s,s.memoir,Object.values(checks));
      state.data.checks=checks;this.store.put(state);this.event(s.memoir,s.actor,'memoir',s.data.task!,'reorganization_checks',checks);return {saved:true};
    });
  }
  reorganizationProtect(token:string,pages:string[],subtree:boolean,key:string) {
    const s=this.session(token);this.writable(s);pages=pages.map(page=>this.writeTarget(s,page));
    return this.store.effect(s.id,key,['protect',pages,subtree],()=>{
      this.reorganizationState(s);if(!pages.length)fail('pages_required');
      const selected=new Set(pages),local=this.store.list<Page>('page',{memoir:s.memoir,state:'active'});
      for(const page of pages)if(!local.some(p=>p.id===page))fail('unavailable');
      if(subtree){let changed=true;while(changed){changed=false;for(const p of local)if(p.data.parent&&selected.has(p.data.parent)&&!selected.has(p.id)){selected.add(p.id);changed=true;}}}
      this.checkProtection(s,...selected);
      for(const page of selected){const p=this.page(page);this.requirePublishedRead(s,page,this.preparation(s,page));
        this.store.put(row('freeze',`freeze:${page}`,s.memoir,{page,revision:p.revision},s.data.task!,page));}
      this.event(s.memoir,s.actor,'memoir',s.data.task!,'protected',{pages:[...selected]});return {pages:[...selected],status:'protected'};
    });
  }
  reorganizationAbandon(token:string,reason:string,key:string) {
    const s=this.session(token);this.ready(s,false);if(!this.structuralWriter(s))fail('reorganization_required');
    return this.store.effect(s.id,key,['abandon',reason],()=>{
      this.reorganizationState(s,false);nonempty(reason);
      const children=this.store.list<Task>('task',{parent:s.data.task!}).filter(t=>!terminal(t.state));
      if(children.some(t=>t.data.role!=='reviewer'||!['waiting_revision','approved'].includes(t.state)))fail('children_unfinished');
      for(const child of children){if(child.state==='approved'){this.tasks.releaseApproved(child.id);continue;}
        child.state='stopped';this.tasks.settle(child);this.event(s.memoir,s.actor,'memoir',child.id,'cessation',{reason:'Writer abandoned the unpublished stage.',writer:s.data.task});}
      for(const kind of ['draft','retire-draft','companion-draft'])for(const d of this.store.list(kind,{actor:s.data.task!,state:'active'})){d.state='abandoned';this.store.put(d);}
      for(const r of this.store.list('review',{actor:s.data.task!,state:'active'})){r.state='abandoned';this.store.put(r);}
      const parent=this.tasks.owned(s);delete parent.data.publicationReview;this.store.put(parent);
      this.releaseProtection(s);this.event(s.memoir,s.actor,'memoir',s.data.task!,'stage_abandoned',{reason});
      return {status:'unpublished_stage_abandoned',publishedPagesUnchanged:true};
    });
  }
  private createStageReviewers(s:RecordRow<Context>,review:string,reasons?:Map<string,Map<string,DependencyReason>>) {
    const parent=this.tasks.owned(s),r=this.record(review,'review');
    const broad=r.data.reviewScope==='structural',state=broad?this.reorganizationState(s):undefined;
    let unfinished=this.store.list<Task>('task',{parent:parent.id}).filter(t=>!terminal(t.state));
    if(unfinished.some(t=>t.data.role!=='reviewer'||!['waiting_revision','approved'].includes(t.state))||unfinished.length>1)fail('children_unfinished');
    if(state)r.data.checks=state.data.checks;
    checkOutwardReferences(this,s,s.memoir,[r.data.summary,r.data.explanation,...Object.values(r.data.checks??{}) as string[]]);
    const cycle=parent.data.publicationReview,previousRound=cycle?this.store.get(cycle.review):undefined;
    if(cycle&&(!previousRound||previousRound.kind!=='review'))fail('review_history_missing');
    if(broad&&previousRound&&previousRound.data.reviewScope!=='structural')fail('review_history_incompatible','This retained review history predates mandatory editor verification. It cannot authorize publication or acquire a third review.');
    const count=cycle?.round??0;
    // Bounded reviewer packets keep their original representation across upgrades.
    r.data.reviewerPacketVersion=2;
    r.data.reviewRound=Math.min(2,count+1);
    if(previousRound)r.data.previousReview=previousRound.id;
    r.data.old=[...r.data.candidate.map((p:Page)=>this.store.get<Page>(p.id)?.data??null),...(r.data.retired??[])];
    const graph=this.graph(s);this.validateGraph(graph,s.memoir,new Set((r.data.retired??[]).map((p:Page)=>p.id)));const prep=new Map<string,Page>();
    for(const p of r.data.candidate as Page[]){for(const x of this.preparation(s,p.id,graph))prep.set(`${x.id}:${x.revision}`,x);if(this.store.get(p.id))for(const x of this.preparation(s,p.id))prep.set(`${x.id}:${x.revision}`,x);}
    for(const p of r.data.retired??[])for(const x of this.preparation(s,p.id))prep.set(`${x.id}:${x.revision}`,x);
    r.data.preparation=[...prep.values()];r.data.reviewers=[];
    // Stored by reference: unchanged pages are kept once across reviews and publications (#172).
    // Every page this session may read, listed by memoir (#877).
    const readable=this.readableMemoirs(s).filter(memoir=>memoir===s.memoir||this.memoir(memoir).data.kind!=='editor').flatMap(memoir=>this.store.list<Page>('page',{memoir,state:'active'}).map(p=>p.data));
    const listed=new Set(readable.map(p=>p.id)),proposed=[...readable.flatMap(p=>graph.get(p.id)??[]),...[...graph.values()].filter(p=>!listed.has(p.id))].filter(p=>this.allowed(s,p.memoir));
    r.data.snapshots={old:storeSnapshot(this.store.db,s.memoir,readable),proposed:storeSnapshot(this.store.db,s.memoir,proposed)};
    if(count>=2){
      const reviewer=previousRound!.data.reviewers?.[0],task=reviewer?this.store.get<Task>(reviewer):undefined;
      const verdict=reviewer?this.store.get(`verdict:${reviewer}:${previousRound!.id}`):undefined;
      if(!task||!verdict||!['finished','approved'].includes(task.state))fail('independent_review_required');
      this.tasks.releaseApproved(task.id);
      previousRound!.state='superseded';this.store.put(previousRound!);
      r.data.finalJudgment={review:previousRound!.id,reviewer:task.id};this.store.put(r);
      return [] as string[];
    }
    parent.data.publicationReview={review,round:count+1};this.store.put(parent);
    // An approving reviewer waits for publication. When only dependencies
    // changed under its exact candidate and its context is intact, it
    // rechecks just those changes (#528); otherwise it ends and a fresh
    // reviewer examines the whole stage. When nothing it examined or could
    // be shown changed at all, its approval stands for the new review
    // record: no reviewer runs and no round is used.
    const approved=unfinished.find(t=>t.state==='approved');
    if(approved){
      const previous=this.record(approved.data.stage!,'review'),session=approved.data.activeSession?this.store.get(approved.data.activeSession):undefined;
      const same=previous.state==='active'&&this.sameStage(previous,r)&&previous.data.reviewScope===r.data.reviewScope;
      const delta=same?this.dependencyDelta(s,previous,r,approved,reasons):undefined,verdict=this.store.get(`verdict:${approved.id}:${previous.id}`);
      // included marks a dependency unchanged since the earlier review and only newly in scope.
      const nothing=!!delta&&delta.changed.every(c=>c.change==='included')&&!delta.connections&&!delta.outsideAccess&&!delta.companions?.affected.length;
      if(nothing&&verdict?.data.approved===true&&approved.data.outcome==='success'&&this.sameIntent(previous,r)){
        r.data.previousReview=previous.id;r.data.reviewers=[approved.id];r.data.reviewRound=previous.data.reviewRound;r.data.approvalCarried={review:previous.id,reviewer:approved.id};
        if(session?.state==='active')this.reviewDelivery.carryCredits(session.id,s,previous,r);
        previous.state='superseded';this.store.put(previous);
        this.store.put(row('verdict',`verdict:${approved.id}:${review}`,verdict.memoir,{...verdict.data,review,carriedFrom:previous.id},verdict.actor,approved.id));
        approved.data.stage=review;this.store.put(approved);this.store.put(r);
        parent.data.publicationReview={review,round:Math.max(1,count)};this.store.put(parent);
        this.event(s.memoir,s.actor,'memoir',approved.id,'approval_carried',{review,previousReview:previous.id});
        return r.data.reviewers as string[];
      }
      if(delta&&session?.state==='active'){
        r.data.previousReview=previous.id;r.data.reviewers=[approved.id];
        r.data.dependencyDelta=delta;
        this.reviewDelivery.carryCredits(session.id,s,previous,r);
        previous.state='superseded';this.store.put(previous);
        approved.data.stage=review;approved.data.outcome=null;approved.data.completion=null;approved.state='running';this.store.put(approved);this.store.put(r);
        this.event(s.memoir,s.actor,'memoir',approved.id,'dependency_delta',{review,previousReview:previous.id,changed:r.data.dependencyDelta.changed.map((c:{page:string})=>c.page)});
        return r.data.reviewers as string[];
      }
      this.tasks.releaseApproved(approved.id);unfinished=[];
    }
    const waiting=unfinished.find(t=>t.state==='waiting_revision');
    if(waiting&&this.record(waiting.data.stage!,'review').data.reviewScope!==r.data.reviewScope){
      // A broader assignment needs a fresh context, within the same two rounds.
      waiting.state='stopped';this.tasks.settle(waiting);
      this.event(s.memoir,s.actor,'memoir',waiting.id,'cessation',{reason:'Publication review scope changed.',writer:s.data.task});
      unfinished=[];
    }
    const continuing=unfinished[0];
    if(continuing){
      const previous=this.record(continuing.data.stage!,'review');
      if(previous.state!=='active'||!previous.data.reviewers.includes(continuing.id)||this.store.get(`verdict:${continuing.id}:${previous.id}`)?.data.approved!==false)fail('review_not_waiting');
      r.data.previousReview=previous.id;r.data.reviewers=[continuing.id];
      // Reuse only pages actually delivered in this same intact context whose
      // entire preparation is unchanged. A fresh session inherits no credits.
      if(continuing.data.activeSession)this.reviewDelivery.carryCredits(continuing.data.activeSession,s,previous,r);
      previous.state='superseded';this.store.put(previous);
      continuing.data.stage=review;continuing.state=continuing.data.activeSession?'running':'pending';this.store.put(continuing);this.store.put(r);
      this.event(s.memoir,s.actor,'memoir',continuing.id,'review_revised',{review,previousReview:previous.id});
      return r.data.reviewers as string[];
    }
    Object.assign(parent.data,this.tasks.owned(s).data);

    {
      const account=parent.actor; // Independence belongs to task/session context, not a new account.
      const assignment=broad
        ?'Independently verify this editor publication for preserved meaning, source fidelity, applicable editorial rules and the intended reader experience. Follow changed claims and affected paths; do not demand an unrelated whole-memoir audit for a small edit. Check the stated intent against the job and the result against that intent. Catch accidental rule loss or weakening; distinguish faithful adaptation from deliberate policy change and verify its authority.'
        :'Independently check only compliance with the editorial rules applicable to the edited pages named in rulePages. Do not conduct a general prose, source-preservation or structural audit.';
      const child=this.tasks.create(account,s.memoir,{role:'reviewer',stage:review,assignment:assignment+' Aim to finish in one review; at most two rounds are allowed. The second is final and may raise new in-scope defects. After it, the writer makes final corrections using its judgment. Never request a third review. Approval covers only the examined candidate.',parent:parent.id},parent.data.resource);
      const t=this.record<Task>(child.task,'task');t.data.stage=review;this.store.put(t);r.data.reviewers.push(child.task);
    }
    this.store.put(r);return r.data.reviewers as string[];
  }
  /** Whether two stage reviews state the same public intent and evidence
   * over the same published versions: what a reviewer checks the candidate
   * against. */
  private sameIntent(a:RecordRow,b:RecordRow) {
    const stated=(r:RecordRow)=>JSON.stringify([r.data.summary,r.data.explanation,[...(r.data.sources as string[])].sort(),r.data.evidencePassages??[],r.data.checks??null,(r.data.old as (Page|null)[]).map(p=>p&&[p.id,p.revision])]);
    return stated(a)===stated(b);
  }
  /** Whether two stage reviews propose the identical candidate and retirements. */
  private sameStage(a:RecordRow,b:RecordRow) {
    const pages=(r:RecordRow)=>JSON.stringify((r.data.candidate as Page[]).map(p=>[p.id,p.body,contentRevision(p)])),retired=(r:RecordRow)=>JSON.stringify(((r.data.retired??[]) as Page[]).map(p=>p.id));
    return pages(a)===pages(b)&&retired(a)===retired(b)&&this.companions.candidate(a.data.companions)===this.companions.candidate(b.data.companions);
  }
  /** Every dependency of an approved stage that changed before its
   * publication (#528): the writer's review dependencies, and pages the
   * approving reviewer itself read, old against new as advisory paragraph
   * comparisons. Pages and connections outside access are only counted. */
  private dependencyDelta(s:RecordRow<Context>,previous:RecordRow,next:RecordRow,reviewer:RecordRow<Task>,reasons?:Map<string,Map<string,DependencyReason>>) {
    const {changed,connections,outsideAccess}=this.dependencyChanges(s,previous,{revisions:next.data.revisions,grants:next.data.grants,reasons});
    const old=this.reviewDelivery.snapshot(previous,'old'),seen=new Map<string,Page>(),before=(page:string)=>seen.get(page)??old.get(page),listed=new Set(changed.map(c=>c.page));
    const stage=new Set([...(next.data.candidate as Page[]),...((next.data.retired??[]) as Page[])].map(p=>p.id));
    const delta:{page:string;title:string;change:string;because?:{relation:string;of?:string;ofTitle?:string}[]}[]=[...changed];
    let hidden=outsideAccess;
    for(const session of this.store.list('session',{parent:reviewer.id}))
      for(const c of this.store.db.prepare('SELECT DISTINCT page,revision FROM credits WHERE session=? OR session=? OR session GLOB ?').all(session.id,`${session.id}:published`,`${session.id}:review_*`)){
        const page=c.page as string,p=this.store.get<Page>(page);
        if(listed.has(page)||stage.has(page)||p?.kind!=='page'||p.data.revision===c.revision&&p.state==='active')continue;
        listed.add(page);
        if(!this.allowed(s,p.memoir)){hidden++;continue;}
        if(before(page)?.revision!==c.revision){const at=this.historyPage(page,c.revision as string);if(at)seen.set(page,at);}
        delta.push({page,title:p.data.title,change:p.state!=='active'?'retired':'edited',because:[{relation:'reviewer read'}]});
      }
    const text=(p:Page|undefined)=>p?this.renderPage(s,this.linkSpelling(s,p)):'';
    return {previousReview:previous.id,changed:delta.map(c=>{const now=this.store.get<Page>(c.page);
      return ['edited','added'].includes(c.change)&&now?.kind==='page'?{...c,changedParagraphs:paragraphChanges(text(before(c.page)),text(now.data))}:c;}),
      ...(connections.length?{connections}:{}),...(hidden?{outsideAccess:hidden}:{}),
      ...(next.data.companions?{companions:this.companions.delta(previous.data.companions,next.data.companions)}:{})};
  }
  /** A page's text at one content revision, from its history. */
  private historyPage(page:string,revision:string) {
    const found=this.store.db.prepare("SELECT r.data,r.refs FROM history_order h JOIN records r ON r.id=h.revision WHERE h.page=? AND json_extract(r.data,'$.page.revision')=? ORDER BY h.seq DESC LIMIT 1").get(page,revision);
    return found?resolveJson(this.store.db,found).page as Page:undefined;
  }

  reviewStage(token:string) {
    const s=this.session(token);this.ready(s);if(s.data.role!=='reviewer')fail('unavailable');
    return this.store.transaction(()=>{
      const t=this.tasks.owned(s),r=this.record(t.data.stage!,'review'),packet=this.reviewDelivery.packet(s,t,r);
      this.store.put(row('stage-delivery',`stage-delivery:${t.id}:${s.id}:${r.id}`,s.memoir,{review:r.id},s.id,t.id));
      this.event(s.memoir,s.actor,'memoir',t.id,'stage_delivered',packet);return packet;
    });
  }
  reviewStagePart(token:string,offset=0,limit=8000,version?:string) {
    const s=this.session(token);this.ready(s);if(s.data.role!=='reviewer')fail('unavailable');
    return this.store.transaction(()=>{
      const t=this.tasks.owned(s),r=this.record(t.data.stage!,'review'),packet=this.reviewDelivery.packet(s,t,r);
      const part=this.inspectPart(s,'stage',r.id,this.partText(s,packet),offset,limit,version);
      if(part.complete)this.store.put(row('stage-delivery',`stage-delivery:${t.id}:${s.id}:${r.id}`,s.memoir,{review:r.id},s.id,t.id));
      this.event(s.memoir,s.actor,'memoir',t.id,'stage_part_delivered',{review:r.id,...part});return {review:r.id,...part};
    });
  }
  reviewPage(token:string,version:'old'|'proposed',page:string,diff=false) {
    const s=this.session(token);this.ready(s);if(s.data.role!=='reviewer'||!['old','proposed'].includes(version))fail('unavailable');
    return this.store.transaction(()=>{
      const t=this.tasks.owned(s),r=this.record(t.data.stage!,'review');
      return this.reviewDelivery.page(s,t,r,version,page,diff);
    });
  }
  reviewVerdict(token:string,review:string,approved:boolean,findings:{original:string;preservation:string;connections:string},key:string) {
    const s=this.session(token);this.ready(s);if(s.data.role!=='reviewer')fail('unavailable');
    return this.store.effect(s.id,key,['verdict',review,approved,findings],()=>{
      const t=this.tasks.owned(s),r=this.record(t.data.stage!,'review');
      if(r.id!==review||r.state!=='active')fail('stale_review',{review,assignedReview:r.id,reviewState:r.state,
        message:r.id!==review?'That is not the stage review assigned to you. Give your verdict on assignedReview.':`The stage review assigned to you is ${r.state}; it needs no verdict.`});
      if(t.state!=='running'||this.store.get(`verdict:${t.id}:${r.id}`))fail('review_verdict_recorded');
      if(!this.store.get(`stage-delivery:${t.id}:${s.id}:${r.id}`))fail('stage_not_delivered');
      if(approved){
        const writer=this.store.get<Context>(r.data.session);
        const grants=writer&&this.reviewDependencies(writer,r.data.consulted??[]).grants;
        const fingerprint=(rows:unknown[][])=>JSON.stringify([...rows].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
        if(!grants||fingerprint(grants)!==fingerprint(r.data.grants))fail('stale_review',{review:r.id,
          message:'Current reading grants changed. Ask the writer to prepare a fresh publication review before approving; earlier page delivery does not preserve permission.'});
        // Snapshot comparison can finish after a prose change; publication's
        // existing dependency/delta gate still refuses that stale approval.
      }
      // An approval needs every comparison page delivered whole in this
      // context: the refusal carries the calls still owed, in order. A page
      // this context may not read is said plainly and never named.
      const owed=approved?this.reviewDelivery.settle(s,r):undefined;
      if(owed&&!(owed.complete&&!owed.unread))fail('review_pages_unread',{reads:owed.reads,
        ...(owed.reads.length?{nextRead:{operation:'review_page',arguments:{version:owed.reads[0].version,page:owed.reads[0].page}}}:{}),
        ...(owed.complete?{}:{message:STAGE_PAGE_UNAVAILABLE})});

      for(const text of [findings.original,findings.preservation,findings.connections])nonempty(text);
      this.store.put(row('verdict',`verdict:${t.id}:${r.id}`,s.memoir,{review:r.id,approved,findings,session:s.id},s.actor,t.id));
      // Suspension sends like a handoff: an abandoned stage never resumes
      // this context, and its reports concern the memoir, not the stage.
      const lastReview=r.data.reviewRound===2;
      const sent=approved||lastReview?undefined:this.unsent.sendInternal(s);
      if(!approved&&!lastReview){t.state='waiting_revision';this.store.put(t);}
      this.event(s.memoir,s.actor,'memoir',t.id,approved?'stage_verdict':'review_corrections',{review:r.id,approved,findings});
      return {review:r.id,approved,lastReview,status:approved||lastReview?'awaiting_completion':'waiting_revision',...(lastReview?{next:'Finish this final review with task_finish. The writer will make final corrections; no third review follows.'}:{}),...(sent?{sent}:{})};
    });
  }
  private requireStageApproval(s:RecordRow<Context>,r:RecordRow) {
    if(r.data.reviewScope!=='rules')this.reorganizationState(s);
    if(r.data.finalJudgment){
      const prior=this.record(r.data.finalJudgment.review,'review'),task=this.record<Task>(r.data.finalJudgment.reviewer,'task');
      const verdict=this.store.get(`verdict:${task.id}:${prior.id}`);
      if(prior.data.reviewRound!==2||this.structuralWriter(s)&&prior.data.reviewScope!=='structural'||task.parent!==s.data.task||task.state!=='finished'||!verdict)fail('independent_review_required');
      return;
    }
    if(r.data.reviewers?.length!==1)fail('independent_review_required');
    for(const task of r.data.reviewers){const t=this.record<Task>(task,'task'),v=this.store.get(`verdict:${task}:${r.id}`);
      if(!['finished','approved'].includes(t.state)||t.data.outcome!=='success'||!v?.data.approved||v.data.review!==r.id)fail('independent_review_required');}
  }
  /** A page's title for a contributor's progress points (#411), only while this reader may read it. */
  readablePageTitle(token:string,page:string):string|undefined{
    const s=this.session(token),p=this.store.get<Page>(page);
    return p?.kind==='page'&&p.state==='active'&&this.allowed(s,p.memoir)?p.data.title:undefined;
  }
}
