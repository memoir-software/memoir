import {pageHeadroom} from './command-contract.ts';
import {deferredIndexNotice} from './startup-presentation.ts';
import {withSystemDeliveries,systemDeliveries,doorDeliveries} from './system-delivery.ts';
/** Ordinary memory tools. No task admission, model requests or outside tools. */
import {contributionCommands} from './contribution-commands.ts';
import {Type} from 'typebox';
import {Check} from 'typebox/value';
import {Engine} from './engine/core.ts';
import {MemoirError,PublishedIntegrityError,fail,digest} from './store.ts';
import {refusalFields} from './refusals.ts';
import {progressMeaning,type Progress} from './batch-progress.ts';
import {currentArguments} from './argument-names.ts';
import {memoirAvailability} from './availability.ts';
import {inboxStatus} from './inbox.ts';
import {onboardingNotice,setOnboardingOffers} from './onboarding-notice.ts';
import type {MessageKind} from './engine/messages.ts';
import {nextChange,waitLimits,waitsEnded} from './batch-wait.ts';
import {enrollDogfood,dogfoodStatus,closeDogfood} from './test-feedback.ts';
import {editorTools} from './editor-tools.ts';
import {sharedCommands,findPage} from './shared-commands.ts';
import {resolveArguments} from './handles.ts';
import {presentResult,readerNames,refuseIdArguments,type Names} from './presentation.ts';
import {nameMemoirs} from './memoir-names.ts';
const text=()=>Type.String({minLength:1}), optional=Type.Optional;
const strings=()=>Type.Array(text());
// Public paused status follows the same memoir-wide authority as admission.
const meaning=(progress:Progress,store:Engine['store'],memoir:string)=>progress==='paused'&&memoirAvailability(store,memoir)?.message||progressMeaning[progress];
export {pageHeadroom} from './command-contract.ts';
/** Commands whose handle already names the memoir, by handle field: `memoir`
 * may be omitted, and a supplied one must still match (#304, #711). */
export const handleMemoirCommands:Record<string,string>={wait:'batch',task_inspect:'task',task_history:'task',task_history_event:'task'};
export const memoirHandle=(name:string,args:any):unknown=>Object.hasOwn(handleMemoirCommands,name)?args[handleMemoirCommands[name]]:undefined;
/** Startup's one line for the owner of a memoir; non-owners see nothing of it. */
export const ownerNotice=(memoir:string)=>`Your connection to ${memoir} has owner permission. To inspect editorial work or convey the owner's direction, read → [[system:owner]].`;
/** A result as JSON, led by the update notice when there is one. */
const noticed=(notice:string|undefined,result:any)=>!notice?JSON.stringify(result):
  result&&typeof result==='object'&&!Array.isArray(result)?JSON.stringify({memoirUpdated:notice,...result}):`${notice}\n\n${JSON.stringify(result)}`;
export interface MemoryReader {token:string;session:string;entry:string;memoir:string;index:string;account:string;}
type Reader=MemoryReader;
export class MemoryBridge {
  readonly engine:Engine;
  private readonly credential:string;
  private readonly readers=new Map<string,Reader>();
  readonly testMode:boolean;
  private readonly maxReaders:number;
  private readonly installedName:string;
  private readonly namespaces=new Map<string,Map<string,string>>();
  constructor(engine:Engine,credential:string,testMode=false,maxReaders=Infinity,installedName='memoir') {this.engine=engine;this.credential=credential;this.testMode=testMode;this.maxReaders=maxReaders;this.installedName=installedName;}
  /** Host-only: the reader of one context. Never a tool. */
  hostReader(context:string){this.assertAuthorized();return this.reader(context);}
  hostFeedbackStatus(context:string){const r=this.readers.get(context);return r?dogfoodStatus(this.engine,r.session):{enabled:false,reflected:false};}
  hostFeedbackClose(completed:string[]=[],stopped:string[]=[]){for(const [context,r] of this.readers){const status=dogfoodStatus(this.engine,r.session);if(status.enabled&&status.status!=='completed')closeDogfood(this.engine,r.session,status.reflected?(completed.includes(context)?true:stopped.includes(context)?'stop_observed':false):false);}}
  private assertAuthorized(){
    this.engine.accountCredential(this.credential);
  }
  hostMemoirIdentity(){
    this.assertAuthorized();
    const credential=this.engine.store.get(digest(this.credential))!;
    const account=this.engine.store.get(credential.data.account)!;
    return {memoir:account.memoir,name:this.engine.store.get(account.memoir)!.data.name as string};
  }
  private namespace(reader:Reader) {
    let names=this.namespaces.get(reader.session);
    if(!names){names=new Map([[this.installedName,reader.memoir],['system','system']]);this.namespaces.set(reader.session,names);}
    // Private editor memory is named as internal readers name it (#742).
    return nameMemoirs(names,[...this.engine.contexts.hostEditorMemoryNames(reader.token,this.installedName),
      ...this.engine.contexts.hostExternalMemoirBindings(reader.token).sort((a,b)=>a.memoir.localeCompare(b.memoir))],this.installedName);
  }
  private selected(reader:Reader,name:string) {
    const memoir=this.namespace(reader).get(name);if(!memoir)fail('memoir_unavailable','Use a memoir name supplied by startup or an authorized cross-memoir door.');return memoir;
  }
  private assertScope(reader:Reader,name:string,args:any) {
    if(name==='startup')return reader.memoir;
    const memoir=this.selected(reader,args.memoir??(args.archive?this.installedName:this.handleMemoir(reader,name,args)));
    const accountBound=new Set(['status','failure_notices','contribute','message','feedback','source','unsent','send','sent','onboarding',...editorTools(false).map(t=>t.name)]);
    // The owner's unsent items and launches can address private editor memory.
    const editorMemory=['contribute','source','unsent','send'].includes(name)&&this.hostOwnerConnection()&&
      this.engine.contexts.hostEditorMemoryNames(reader.token,this.installedName).some(a=>a.memoir===memoir);
    if(accountBound.has(name)&&memoir!==reader.memoir&&!editorMemory)fail('unavailable');
    const handles:Record<string,string[]>={source_read:['source'],source_read_part:['source'],source_locate:['source'],source_passage:['source'],wait:['batch'],
      publication_read:['publication'],task_inspect:['task'],task_history:['task'],task_history_event:['task']};
    for(const field of args.archive?[]:handles[name]??[]){const record=this.engine.store.get(args[field]);if(!record||record.memoir!==memoir)fail('unavailable');}
    return memoir;
  }
  /** The memoir name a handle belongs to, when `memoir` is omitted. */
  private handleMemoir(reader:Reader,name:string,args:any) {
    const handle=memoirHandle(name,args);if(typeof handle!=='string')fail('invalid_arguments');
    const record=this.engine.store.get(handle),label=record&&this.labels(reader)[record.memoir];
    if(!label)fail('unavailable');
    return label;
  }
  /** The reader's memoir names, as reading displays them, in the spelling the
   * destination's own links use: its pages by name, a connected memoir's
   * through that memoir's binding. Other names pass unchanged and are refused
   * with their reason. */
  private relevantPages(memoir:string,pages:string[],labels:Record<string,string>) {
    const named=new Map(Object.entries(labels).map(([id,name])=>[name,id])),bindings=new Map([...this.engine.linkScopes(memoir)].map(([name,id])=>[id,name]));
    return pages.map(page=>{
      const scoped=/^(?:\[\[)?([^:\]]+):(.+?)(?:\]\])?$/.exec(page.trim()),target=scoped&&named.get(scoped[1]);
      if(!target)return page;
      return target===memoir?scoped![2]:bindings.has(target)?`${bindings.get(target)}:${scoped![2]}`:page;
    });
  }
  /** A page argument inside the named memoir, also as a delivered [[link]] or
   * with the prefix reading displays for that memoir (#532). */
  private scopedPage(r:Reader,memoir:string|undefined,page:string,labels:Record<string,string>,includeRetired=false,snapshot?:string) {
    const names=new Map([...this.namespace(r),...Object.entries(labels).map(([id,name]):[string,string]=>[name,id])]);
    return this.engine.contexts.hostScopedSpelling(r.token,memoir===undefined?undefined:this.selected(r,memoir),names,page,includeRetired,snapshot);
  }
  private labels(reader:Reader){const labels:Record<string,string>={};for(const [name,id] of this.namespace(reader))labels[id]??=name;return labels;}
  hostMemoirBindings(context:string){const r=this.hostReader(context);return [...this.namespace(r)].map(([name,memoir])=>({name,memoir}));}
  hostInstalledPage(context:string,page:string,labels:Record<string,string>){
    return this.scopedPage(this.hostReader(context),this.installedName,page,labels);
  }
  hostReadPage(context:string,page:string,labels?:Record<string,string>){const r=this.hostReader(context);return this.engine.read(r.token,page,labels??this.labels(r));}
  private reader(context:string) {
    let reader=this.readers.get(context);
    if(!reader){
      if(this.readers.size>=this.maxReaders)fail('reader_capacity','This connection serves too many contexts. Restart the host session; existing effects are retained.');
      // The engine finds this account's existing session for the context, so a
      // new bridge after a server restart continues it (D-524).
      const opened=this.engine.contexts.open(this.credential,context);
      const session=this.engine.store.get(opened.session)!;
      reader={...opened,memoir:session.memoir,index:this.engine.store.get(session.memoir)!.data.index,account:session.actor};
      this.readers.set(context,reader);
      if(this.testMode)enrollDogfood(this.engine,reader.session,context);
    }
    return reader;
  }
  private startup(reader:Reader,labels:Record<string,string>,key:string,deferred:boolean) {
    // Startup skips credited pages, so a resent startup (the same call after a
    // lost answer) would come back empty. Its receipt names the pages it
    // delivered, and a resend delivers them again.
    let delivered:string|undefined;
    const receipt=this.engine.store.effect(reader.session,key,['startup',...(deferred?['indexes deferred']:[])],()=>{
      // Pages already delivered earned reading credit, so a later change in
      // preparation still returns them rather than discarding them in a refusal.
      const pages:any[]=[];let status=`Startup complete. Memoir: ${labels[reader.memoir]??this.installedName}. Role: ordinary assistant.${this.testMode?' Development test mode is on.':''}${deferred?' '+deferredIndexNotice(labels[reader.memoir]??this.installedName):''}`;
      load:for(const target of [reader.entry,...(this.testMode?['sys_testing']:[]),...(deferred?[]:[reader.index])])for(const item of this.engine.preparationStatus(reader.token,target))if(!item.delivered){
        if(item.id.startsWith('sys_')&&this.engine.sharedSystemBoundary(this.engine.session(reader.token)))fail('system_preparation',{missing:[{id:item.id}],nextRead:{operation:'read',arguments:{page:item.id}}});
        const result=this.engine.read(reader.token,item.id,labels);
        if(result.status!=='delivered'){status='Startup incomplete: preparation changed while loading. Read the pages below, then call startup again.';break load;}
        pages.push(result);
      }
      // The owner learns of the editor's tools from one line; everything else is discovered from it.
      if(this.hostOwnerConnection()){
        status+=` ${ownerNotice(labels[reader.memoir]??this.installedName)}`;
        // Until the owner declines, their startup points to progressive onboarding.
        const onboarding=onboardingNotice(this.engine.store,reader.memoir,labels[reader.memoir]??this.installedName);if(onboarding)status+=` ${onboarding}`;
      }
      const waiting=inboxStatus(this.engine.inbox(reader.token),deferred);if(waiting)status+=` ${waiting}`;
      const pause=memoirAvailability(this.engine.store,reader.memoir);if(pause)status+=` ${pause.message}`;
      delivered=[status,...(pages.length?['Memoir supplies required instructions first, then required memoir pages, with dependencies before dependents.',...pages.map(p=>`Startup read: read(${JSON.stringify(this.engine.contexts.hostPageReference(reader.token,p.id,labels))})\n\n${p.markdown}`)]:['Preparation is current.'])].join('\n\n');
      return {status,pages:pages.map(p=>p.id),markdown:delivered,doors:(withSystemDeliveries({},pages) as any)[doorDeliveries],teaching:(withSystemDeliveries({},pages) as any)[systemDeliveries]};
    });
    if(delivered!==undefined)return {markdown:delivered,[systemDeliveries]:receipt.teaching??[],[doorDeliveries]:receipt.doors??[]};
    if(receipt.markdown!==undefined)return {markdown:receipt.markdown,[systemDeliveries]:receipt.teaching??[],[doorDeliveries]:receipt.doors??[]};
    const pages=receipt.pages.map((page:string)=>this.engine.read(reader.token,page,labels).markdown).filter(Boolean);
    return {markdown:[receipt.status,...(pages.length?pages:['Preparation is current.'])].join('\n\n')};
  }
  /** Whether this connection is the owner's on its own ordinary memoir, which
   * offers the editor's tools (Editor: The owner acting as editor). */
  hostOwnerConnection() {
    try{const {memoir}=this.hostMemoirIdentity(),account=this.engine.store.get(this.engine.store.get(digest(this.credential))!.data.account)!;
      return this.engine.store.get(memoir)!.data.kind==='ordinary'&&this.engine.designatedOwner(memoir).id===account.id;}
    catch{return false;}
  }
  /** The unsent items' destination: the named memoir, which for the owner
   * may be its private editor memory. */
  private destination(r:Reader,a:any) {
    const memoir=this.selected(r,a.memoir);
    return memoir===r.memoir?memoir:this.engine.editor.destination(r.token,memoir);
  }
  /** read_with_preparation: the named page after its unread or changed
   * required pages, in order, because the reader asked for them together.
   * Each page is an ordinary read, whole, with its own credit, usage and
   * event, led by the call that reads it alone. The pages must fit one
   * result: otherwise every read is undone and the answer is the plain
   * read's list of what is missing. */
  private readWithPreparation(r:Reader,a:any,labels:Record<string,string>) {
    if(this.selected(r,a.memoir)==='system')fail('invalid_arguments','read_with_preparation reads ordinary memoir pages. Read a system page with read. Nothing was done.');
    const e=this.engine,page=this.scopedPage(r,a.memoir,a.page,labels,true),tooLarge='read_with_preparation_output_budget';
    try{
      return e.store.delivery(()=>{
        const plan=e.preparationStatus(r.token,page);
        const pages=[...plan.slice(0,-1).filter(p=>!p.delivered),plan.at(-1)!].map(p=>{
          const result=e.read(r.token,p.id,labels);
          if(result.status!=='delivered')fail('preparation_changed','Preparation changed while loading. Nothing was delivered; read the pages one at a time.');
          return result;
        });
        return {pages,markdown:pages.map((p,i)=>`${i<pages.length-1?'Preparation':'Requested'} read: read(${JSON.stringify(e.contexts.hostPageReference(r.token,p.id,labels))})\n\n${p.markdown}`).join('\n\n')};
      },result=>{if(result.pages.length>1&&result.markdown.length>pageHeadroom-8192)throw new RangeError(tooLarge);});
    }catch(error){
      // The command API runs this inside the command's own transaction, where
      // a corrupt published path is answered and never reaches the store's
      // error hook. Stop service before answering, as a plain read does.
      if(error instanceof PublishedIntegrityError)e.haltPublishedIntegrity(error);
      if(!(error instanceof RangeError)||error.message!==tooLarge)throw error;
      return {...e.read(r.token,page,labels),message:'These pages together are too large for one result, so none was delivered; read them one at a time.'};
    }
  }
  private tools() {
    const e=this.engine,owner=this.hostOwnerConnection();
    const tool=(name:string,description:string,fields:any,execute:(r:Reader,a:any,key:string,labels:Record<string,string>)=>unknown)=>({name,description,
      inputSchema:Type.Object({...fields,memoir:Object.hasOwn(handleMemoirCommands,name)?optional(text()):text()},{additionalProperties:false}),
      ...(['read','read_with_preparation','history_read'].includes(name)?{_meta:{'anthropic/maxResultSizeChars':pageHeadroom}}:{}),execute});
    // A shared command's page argument is resolved as reading resolves names.
    const common=sharedCommands(false).map(c=>tool(c.name,c.description,c.fields,(r,a,k,labels)=>
      c.execute(e,r.token,{...a,...(c.page&&!a.archive?{page:this.scopedPage(r,a.memoir,a.page,labels,c.page.retired,c.page.snapshot?.(a))}:{}),...(c.memoir?{memoir:this.selected(r,a.memoir)}:{})},labels)));
    // Outside assistants only, so it is defined here and not among the shared
    // commands: workers and the remote read API keep one page per read.
    const bundle=tool('read_with_preparation','Deliver one named page after its unread or changed required pages, in order, in one result: each page whole, led by its own read call, the named page last. Plain read stays the default: one page at a time lets you reconsider after each.',
      {page:text()},(r,a,_k,labels)=>this.readWithPreparation(r,a,labels));
    const shared=common.flatMap(c=>c.name==='read'?[c,bundle]:[c]),inspect=shared.findIndex(c=>c.name==='task_history');
    return [
      // Startup names no memoir: it prepares this context's entry and installed index.
      {name:'startup',description:'Deliver this context\'s system teaching and the installed memoir index with their unread preparation. indexes:false leaves the index for an explicit later read.',
        inputSchema:Type.Object({indexes:optional(Type.Boolean())},{additionalProperties:false}),
        _meta:{'anthropic/maxResultSizeChars':pageHeadroom},execute:(r:Reader,a:any,k:string,labels:Record<string,string>)=>this.startup(r,labels,k,a.indexes===false)},
      tool('status','Identify the bound memoir, index and reader. Use unsent for unsent items, sent for sent batches and failure_notices for account execution failures or processing pauses. No page reading credit.',{},r=>({memoir:r.memoir,index:r.index,session:r.session,entry:r.entry,role:'external',...(this.testMode?{testMode:{enabled:true,feedback:'feedback',help:{memoir:'system',page:'testing'}}}:{})})),
      tool('failure_notices','List this account’s retained execution-failure and processing-attention notices. Available while processing is paused; an unavailable memoir refuses inspection. Follow next as after. Inspection does not restart work or acknowledge notices.',{after:optional(Type.Integer({minimum:0})),limit:optional(Type.Integer({minimum:1,maximum:100}))},(r,a)=>e.tasks.failureNotices(r.token,a.after,a.limit)),
      // task_inspect keeps its place among the shared commands.
      ...shared.slice(0,inspect),
      tool('task_inspect','Inspect task status or a batch’s handling. Inspect your reports or, as the designated owner, reports submitted to your memoir. Report tasks show status and publications.',{task:text(),archive:optional(Type.Union([Type.Literal('report-guidance'),Type.Literal('writing-guidance')]))},(r,a)=>a.archive?e.archiveCommand(r.token,this.selected(r,a.memoir??this.installedName),a.archive,'task_inspect',a):e.store.get(a.task)?.kind==='batch'?e.tasks.batchHandling(r.token,a.task):e.tasks.inspect(r.token,a.task,false)),
      ...shared.slice(inspect),
      // One command per kind of unsent item, over one mechanism.
      ...([['report',''],...(owner?[['message','a message for the editor or, with to, for an account']]:[]),...(this.testMode?[['feedback','']]:[])]).map(([kind,what])=>
        tool(kind==='report'?'contribute':kind,kind==='report'?contributionCommands.contribute.description:kind==='feedback'?contributionCommands.feedback.description:`Add ${what} to this context\'s unsent items for the named memoir. pages: optional relevant page names for the recipient. A connected memoir\'s page uses [[memoir-name:page-name]]. Sent by send or, automatically once this context is idle.`,
          {...contributionCommands.contribute.fields,...(kind==='report'?{sources:contributionCommands.contribute.sources()}:{}),...(kind==='message'?{to:optional(text())}:{})},(r,a,k,labels)=>{
            const memoir=this.destination(r,a),pages=a.pages?{pages:this.relevantPages(memoir,a.pages,labels)}:{};
            return kind==='report'?e.unsent.contribute(r.token,memoir,{text:a.text,...pages,sources:a.sources},k)
              :e.unsent.add(r.token,memoir,{kind:kind as MessageKind,text:a.text,...pages,...(a.to?{to:a.to}:{})},k);
          })),
      tool('source',contributionCommands.source.description,contributionCommands.source.fields,(r,a,k)=>e.unsent.source(r.token,this.destination(r,a),{title:a.title,content:a.excerpt},k)),
      tool('unsent',contributionCommands.unsent.description,contributionCommands.unsent.fields,
        (r,a,k)=>a.remove?e.unsent.remove(r.token,this.destination(r,a),a.remove,k):e.unsent.list(r.token,this.destination(r,a))),
      tool('send',contributionCommands.send.description,contributionCommands.send.fields,(r,a,k)=>e.unsent.send(r.token,this.destination(r,a),k)),
      tool('sent','List this account\'s sent batches, newest first, with their progress. Follow next as after.',{after:optional(text())},(r,a)=>{
        const listed=e.batches.list(r.token,a.after);
        return {...listed,meanings:Object.fromEntries([...new Set(listed.batches.map(p=>p.progress))].map(p=>[p,meaning(p,e.store,r.memoir)]))};
      }),
      tool('wait',contributionCommands.wait.description,contributionCommands.wait.fields,(r,a)=>{
        const result=e.batches.wait(r.token,a.batch,page=>e.readablePageTitle(r.token,page));
        return {...result,meaning:meaning(result.progress,e.store,r.memoir)};
      }),
      // The owner's AI acts as editor with the editor's own tools; page
      // arguments are the owner's names, resolved as reading resolves them:
      // a name in this memoir, or another memory's as memoir-name:page-name.
      // Only the owner is offered onboarding, so only the owner can end or resume the offers.
      ...(owner?[tool('onboarding','Turn this memoir\'s onboarding offers off once its owner says they do not need them, or on again. Off removes the onboarding line from the owner\'s startup; the pages stay readable.',
        {offers:Type.Union([Type.Literal('on'),Type.Literal('off')])},(r,a)=>setOnboardingOffers(e,r.account,r.memoir,a.offers))]:[]),
      ...(owner?editorTools(false).map(t=>tool(t.name,t.description,t.fields,(r,{memoir,...a},k,labels)=>t.execute(e,r.token,{...a,
        ...(t.fields.memoir?{memoir:this.selected(r,memoir)}:{}),...(a.page?{page:this.scopedPage(r,undefined,a.page,labels)}:{}),...(a.reference?{reference:this.scopedPage(r,undefined,a.reference,labels)}:{}),...(a.required?{required:a.required.map((page:string)=>this.scopedPage(r,undefined,page,labels))}:{})},k))):[]),
    ];
  }
  /** Outside results without the internal detail no outside call takes.
   * Pages and memoirs are named afterwards, as for every AI (presentation.ts). */
  private present(reader:Reader,name:string,result:any):any {
    // System teaching is named as its links name it; other pages afterwards.
    const page=(id:string)=>id.startsWith('sys_')?this.engine.store.get(id)?.data.name??id:id;
    // A session ID and a history row's content digest select nothing outside;
    // each historical page is named beside its memoir.
    const omitted=(value:any):any=>{
      if(Array.isArray(value))return value.map(omitted);
      if(!value||typeof value!=='object')return value;
      const id=typeof value.page==='string'?value.page:typeof value.id==='string'?value.id:undefined,record=id?this.engine.store.get(id):undefined;
      return {...Object.fromEntries(Object.entries(value).filter(([key])=>!['contentRevision','session'].includes(key)&&!(key==='id'&&record?.kind==='page'&&'page' in value))
        .map(([key,v])=>[key==='id'&&record?.kind==='page'?'page':key,typeof v==='string'&&['page','parent','index','reference'].includes(key)||key==='id'&&record?.kind==='page'?page(v as string):omitted(v)])),...(record?.kind==='page'?{memoir:record.memoir}:{})};
    };
    const located=(id:string)=>{const p=this.engine.store.get(id);return {memoir:p?.memoir,page:page(id)};};
    if(['history_read','page_history','passage_history','publication_read','diagnostic'].includes(name))return omitted(result);
    if(name==='status')return {...result,memoir:this.labels(reader)[reader.memoir]??this.installedName,entry:page(reader.entry),session:undefined};
    if(name==='preparation')return result.map((p:any)=>({...located(p.id),delivered:p.delivered,proseCharacters:p.proseCharacters}));
    // A source's origin is the internal account that admitted it, which no outside call takes.
    if(name==='source_reference')return {page:result.page,reference:result.reference,source:{...result.source,origin:undefined}};
    if(['source_locate','source_passage','source_read'].includes(name))return {...result,origin:undefined};
    if(['read','read_with_preparation'].includes(name)&&result.status==='withheld'){
      // Each missing page keeps its size and the page it prepares, and the
      // result its total, so the reader can weigh the read before making it.
      const missing=result.missing.map((p:any)=>({...located(p.id),proseCharacters:p.proseCharacters,
        ...(p.because?{because:{relation:p.because.relation,of:page(p.because.of)}}:{}),...(p.changed?{changed:true}:{})}));
      return {status:'withheld',missing,remainingDelivery:result.remainingDelivery,...(missing.length?{nextRead:{operation:'read',arguments:located(result.missing[0].id)}}:{}),
        ...(result.message?{message:result.message}:{})};
    }
    if(name==='find'){
      // What a read of each match would still deliver, as a withheld read of it reports.
      const remaining=this.engine.remainingDeliveries(reader.token,result.matches.map((p:any)=>p.id));
      return {...result,matches:result.matches.map((p:any,i:number)=>({...p,id:undefined,revision:undefined,page:page(p.id),...(remaining[i]?{remainingDelivery:remaining[i]}:{})}))};
    }
    return result;
  }
  /** A reader's names in a call on `memoir`: its pages by name, others as
   * memoir-name:page-name. Editor tools take this memoir's names. */
  private names(reader:Reader,name:string,labels:Record<string,string>,memoir=reader.memoir):Names {
    return readerNames(this.engine,reader.token,labels,editorTools(false).some(t=>t.name===name)?reader.memoir:memoir);
  }
  /** What an outside AI receives: short handles, and names for pages and memoirs. */
  private shown(reader:Reader,name:string,result:any,labels:Record<string,string>,memoir?:string) {
    return presentResult(this.engine.store,this.present(reader,name,result),this.names(reader,name,labels,memoir),false,name.startsWith('source_'));
  }
  list(){return this.tools().map(({execute,...tool})=>tool);}
  /** Host: refuse a page or memoir ID among arguments, as call does. */
  hostRefuseIds(context:string,name:string,args:unknown,labels?:Record<string,string>){const r=this.hostReader(context);refuseIdArguments(args,this.names(r,name,{...this.labels(r),...labels}));}
  /** Host projection also covers failures before an ordinary tool executes. */
  hostFailure(context:string,error:MemoirError,labels?:Record<string,string>) {
    const detail=refusalFields(error.code,error.message);
    // Plain prose names no record, so it opens no reading session.
    if(detail.message===error.message)return detail;
    try{const reader=this.hostReader(context);return this.shown(reader,'diagnostic',{error:error.code,...detail},{...this.labels(reader),...labels});}catch{return detail;}
  }
  /** Production async entry: expensive search and waiting never hold a store
   * transaction. The host supplies the context ID and a fresh key per call. */
  async callAsync(name:string,input:unknown,context:string,key:string,hostLabels?:Record<string,string>) {
    if(name==='wait')return this.wait(input,context,key,hostLabels);
    if(name!=='find')return this.call(name,input,context,key,hostLabels);
    const authorized=()=>{const c=this.engine.store.get(digest(this.credential));const a=c?.kind==='credential'&&c.state==='active'?this.engine.store.get(c.data.account):undefined;if(a?.kind!=='account'||a.state!=='active')fail('unavailable');};
    let notice:string|undefined;
    try {
      authorized();
      const tool=this.tools().find(t=>t.name===name),current=currentArguments(name,input);
      if(!tool||!Check(tool.inputSchema,current))fail('invalid_arguments');
      const args=current as any;
      const reader=this.reader(context),labels={...this.labels(reader),...hostLabels};
      refuseIdArguments(args,this.names(reader,name,labels));
      const memoir=this.assertScope(reader,name,args);
      notice=this.updateNotice(reader,name,key,labels);
      const found=await this.engine.findSemantic(reader.token,memoir,args.query,authorized);
      authorized();
      const result=findPage.slice(found,args);
      return {content:[{type:'text' as const,text:noticed(notice,this.shown(reader,name,result,labels,memoir))}]};
    }catch(error){
      if(!(error instanceof MemoirError))throw error;
      return {isError:true,content:[{type:'text' as const,text:noticed(notice,refusalFields(error.code,error.message))}]};
    }
  }
  /** Blocking wait (D-532 item 6): each observation is the ordinary
   * check-once call on a sent batch, so it observes the same work, starts
   * no worker and holds no lock between observations. It returns when the
   * batch is answered, paused or needs attention, or at the bound with an
   * instruction to call again. A pause that retries by itself is waited
   * through like processing (#710). A database change wakes it; nothing polls. */
  private async wait(input:unknown,context:string,key:string,hostLabels?:Record<string,string>) {
    const deadline=Date.now()+waitLimits.boundMs;
    for(;;){
      const next=nextChange(this.engine.databasePath,deadline-Date.now());
      let result;try{result=this.call('wait',input,context,key,hostLabels);}catch(error){next.cancel();throw error;}
      let status:any;try{status=JSON.parse(result.content[0].text);}catch{}
      const retrying=status?.progress==='paused'&&status.processingPause?.next==='automatic_retry';
      if(result.isError||!(retrying||['queued','processing','waiting'].includes(status?.progress))){next.cancel();return result;}
      if(Date.now()>=deadline||waitsEnded()){
        next.cancel();
        const retryAt=typeof status.processingPause?.nextRetryAt==='string'?` at ${status.processingPause.nextRetryAt}`:'';
        return {content:[{type:'text' as const,text:JSON.stringify({...status,next:retrying
          ?`Still paused after waiting; it retries by itself${retryAt}. Call wait again with the same batch to keep waiting; do not resend it.`
          :`Still ${status.progress} after waiting. Call wait again with the same batch to keep waiting; the work continues either way.`})}]};
      }
      await next.changed;
    }
  }
  /** After a release changes teaching this context read, its next result says
   * so once and names the changed pages; the call runs as asked. Decided
   * 2026-10-25 (#868): the AI continues, tells the user if something seems
   * wrong and rereads when something does not work. "Once" is a durable
   * receipt per changed page revision, so serialized siblings, restarts and
   * later deploys need no time window; a resent call gets its notice again. */
  private updateNotice(reader:Reader,name:string,key:string,labels:Record<string,string>):string|undefined{
    const store=this.engine.store,given=store.receipt(reader.session,`update-notice-call:${key}`);
    if(given)return given.output;
    if(['startup','preparation'].includes(name)||store.receipt(reader.session,key))return undefined;
    const changed=new Map<string,string>();
    for(const page of this.engine.systemRefreshPages(reader.token,true))for(const p of this.engine.preparationStatus(reader.token,page))
      if(!p.delivered)changed.set(p.id,`${p.id}@${store.get(p.id)!.data.revision}`);
    if(![...changed.values()].some(mark=>!store.receipt(reader.session,`update-notice-page:${mark}`)))return undefined;
    const pages=[...changed.keys()].map(id=>{const r=this.engine.contexts.hostPageReference(reader.token,id,labels);return `[[${r.memoir}:${r.page}]]`;}).join(', ');
    const notice=`Memoir was updated since this context read its instructions; some may be out of date. Continue your work, and tell the user if something seems wrong. If something doesn't work, consider rereading the changed pages: ${pages}.`;
    return store.transaction(()=>{
      for(const mark of changed.values())store.effect(reader.session,`update-notice-page:${mark}`,[],()=>key);
      return store.effect(reader.session,`update-notice-call:${key}`,[name],()=>notice);
    });
  }
  call(name:string,input:unknown,context:string,key:string,hostLabels?:Record<string,string>) {
    let notice:string|undefined;
    try {
      this.assertAuthorized();
      const tool=this.tools().find(t=>t.name===name),current=currentArguments(name,input);
      if(!tool||!Check(tool.inputSchema,current))fail('invalid_arguments');
      const args=resolveArguments(this.engine.store,current);
      const reader=this.reader(context);
      const labels={...this.labels(reader),...hostLabels};
      // Pages and memoirs are named by name; an internal ID is refused with the name to use.
      refuseIdArguments(args,this.names(reader,name,labels));
      const memoir=this.assertScope(reader,name,args);
      notice=this.updateNotice(reader,name,key,labels);
      // A contribution chooses its destination after reading that memoir's
      // index, which a deferred startup has not delivered (#465). Any revision
      // read counts: a contribution is sent once, and the scribe reconciles it
      // with later page changes (decided 2026-10-27, #986). Adding chooses the
      // destination; feedback chooses none. A send carries only what passed
      // this check.
      if(['contribute','message','source'].includes(name)&&!this.engine.readOnce(this.engine.session(reader.token),reader.index))
        fail('memoir_preparation',JSON.stringify({message:'Nothing was added. Read this contribution destination’s index and preparation first, then repeat the call.',memoir:labels[reader.memoir]??args.memoir,
          missing:this.engine.preparationStatus(reader.token,reader.index).filter(p=>!p.delivered),nextRead:{operation:'read',arguments:{memoir:labels[reader.memoir]??args.memoir,page:'index'}}}));
      const result:any=tool.execute(reader,args.memoir===undefined?{...args,memoir:this.labels(reader)[memoir]}:args,key,labels);
      // Keep page prose as real lines so native file fallback remains readable.
      const {markdown,...metadata}=result??{};
      const output=['read','read_with_preparation','startup'].includes(name)&&typeof markdown==='string'?(notice?`${notice}\n\n`:'')+markdown:
        name==='history_read'&&typeof markdown==='string'?noticed(notice,this.shown(reader,name,metadata,labels,memoir))+'\n\n'+markdown:
        noticed(notice,this.shown(reader,name,result,labels,memoir));
      const packet=withSystemDeliveries({content:[{type:'text' as const,text:output}]},['read','history_read'].includes(name)?[result]:name==='read_with_preparation'?result.pages??[]:[]);
      return name==='startup'?{...packet,[systemDeliveries]:result[systemDeliveries]??[],[doorDeliveries]:result[doorDeliveries]??[]}:packet;
    }catch(error){
      if(!(error instanceof MemoirError))throw error;
      const diagnostic=this.hostFailure(context,error,hostLabels);
      return {isError:true,content:[{type:'text' as const,text:noticed(notice,diagnostic)}]};
    }
  }
}
