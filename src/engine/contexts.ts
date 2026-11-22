import {requireAvailable} from '../availability.ts';
/** Reading contexts: opening and finding the session behind a context ID,
 * shared reading across one context's memoirs and host-only name resolution. */
import {createHmac} from 'node:crypto';
import {newContextId} from '../context-id.ts';
import {Store,row,id,digest,fail,MemoirError,type RecordRow} from '../store.ts';
import type {Page} from '../pages.ts';
import {pagesNamed,PageGraph} from './page-graph.ts';
import {retiredName} from '../wiki-links.ts';
import {type Engine,type Role,type Context,internal,nonempty,requireExecutableRole} from './core.ts';
export class Contexts {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  /** One reading session per account and native context (D-524). Its token
   * derives from the account credential and the host-signed context label, so
   * a restarted server finds the same session again, with its reading credit,
   * task and drafts, in one read. Only the credential holder can sign a label. */
  open(token:string,context:string):{session:string;token:string;entry:string} {
    nonempty(context);
    const account=this.core.accountCredential(token),sessionToken=createHmac('sha256',token).update(`memoir-external-session\0${context}`).digest('hex');
    requireAvailable(this.store,account.memoir);
    return this.store.transaction(()=>{
      const s=this.externalSession(account.id,sessionToken,context);
      if(s)return {session:s.id,token:sessionToken,entry:s.data.entry};
      return this.newSession(account.id,account.memoir,'external',null,context,'sys_external',digest(token),sessionToken);
    });
  }
  private externalSession(account:string,sessionToken:string,context:string) {
    const credential=this.store.get(digest(sessionToken)),s=credential?.kind==='session_credential'&&credential.state==='active'?this.store.get<Context>(credential.data.session):undefined;
    return s?.kind==='session'&&s.state==='active'&&s.memoir===credential!.memoir&&s.data.tokenHash===credential!.id&&s.actor===account&&s.data.role==='external'&&!s.data.task&&s.data.context===context?s:undefined;
  }
  /** Host-only: whether this account already has the outside session for a
   * context, so the stateless endpoint can refuse a context ID startup never
   * issued. Opens no session. */
  knows(token:string,context:string):boolean {
    try{return !!this.existingExternalSession(token,context);}catch(error){if(error instanceof MemoirError)return false;throw error;}
  }
  /** Host-only: the outside sessions these credentials hold for one context
   * ID, one per memoir connection. Opens none; skips unavailable credentials. */
  sessionsOf(credentials:readonly string[],context:string):string[] {
    return credentials.flatMap(token=>{try{const s=this.existingExternalSession(token,context);return s?[s.id]:[];}catch(error){if(error instanceof MemoirError)return [];throw error;}});
  }
  /** Claim a direct-MCP label before any asynchronous startup work. One retained
   * record prevents reuse across caches, restarts and lazily opened accounts;
   * it grants no access or reading credit and opens no account session. */
  newId(credentials:string[],candidate:()=>string=newContextId):string {
    return this.store.transaction(()=>{
      for(let attempt=0;attempt<128;attempt++){
        const context=candidate(),reservation=`context-id:${context}`;
        if(this.store.get(reservation))continue;
        // Existing session credentials remain occupied even after retirement
        // or revocation; do not use hostKnowsContext's active-session test.
        if(credentials.some(token=>this.store.get(digest(createHmac('sha256',token).update(`memoir-external-session\0${context}`).digest('hex')))))continue;
        this.store.put(row('context-id',reservation,this.store.localScope,{}));
        return context;
      }
      throw Error('Could not allocate a fresh context ID');
    });
  }
  private existingExternalSession(token:string,context:string) {
    const account=this.core.accountCredential(token),sessionToken=createHmac('sha256',token).update(`memoir-external-session\0${context}`).digest('hex');
    return this.externalSession(account.id,sessionToken,context);
  }
  /** Authorized identity lookup for automatic preparation by the trusted host. */
  hostExternalReadTarget(token:string,reference:string) {
    const s=this.core.session(token);if(!this.activeExternalReader(s))fail('unavailable');
    const p=this.core.accessiblePage(s,this.core.readTarget(s,reference));
    return {page:p.id,memoir:p.memoir,index:this.core.memoir(p.memoir).data.index,title:p.title};
  }
  /** Host-only namespace discovery. A grant stores its readable binding when it
   * is configured; later memoir-title changes never retarget that binding. */
  hostExternalMemoirBindings(token:string) {
    const s=this.core.session(token);if(!this.activeExternalReader(s))fail('unavailable');
    // Same-schema records predating readable bindings are repaired using their
    // stored identities only. Persist once; title changes never change routes.
    const grants=this.store.list('grant',{memoir:s.memoir,state:'active'});
    if(grants.some(g=>typeof g.data.name!=='string'))this.store.transaction(()=>{
      for(const grant of grants.sort((a,b)=>a.id.localeCompare(b.id)))if(typeof grant.data.name!=='string'){
        grant.data.name=this.core.grantName(s.memoir,grant.data.target,'linked');this.store.put(grant);
      }
    });
    return [...this.core.linkScopes(s.memoir)].filter(([,target])=>target!=='system'&&this.core.allowed(s,target))
      .map(([name,memoir])=>({name,memoir}));
  }
  /** Host-only: this reader's permitted private editor name. */
  hostEditorMemoryNames(token:string,label:string) {
    const s=this.core.session(token);if(!this.activeExternalReader(s))fail('unavailable');
    return this.core.editorMemoryNames(s.memoir,label).filter(([,memoir])=>this.core.allowed(s,memoir)).map(([name,memoir])=>({name,memoir}));
  }
  /** Presentation only: the caller must already be authorized for the page. */
  hostPageReference(token:string,page:string,names:Record<string,string>) {
    const s=this.core.session(token),p=this.core.record<Page>(page,'page');
    if(!this.activeExternalReader(s)||!this.core.allowed(s,p.memoir))fail('unavailable');
    return this.pageReference(p.data,names);
  }
  pageReference(p:Page,names:Record<string,string>) {
    return {memoir:names[p.memoir],page:p.name};
  }
  /** Resolve a local name within the selected memoir. Colons and slashes never
   * select another memoir; a page ID is no name (presentation.ts). */
  hostScopedPage(token:string,memoir:string,name:string,includeRetired=false,snapshot?:string) {
    const s=this.core.session(token);if(!this.activeExternalReader(s)||!this.core.allowed(s,memoir))fail('unavailable');
    return this.scopedName(s,memoir,name,includeRetired,snapshot);
  }

  /** A page by its name in `memoir`, as both outside and internal readers
   * name pages (#742): its active page, else a retired identity when
   * `includeRetired`, or its version at a retained snapshot. `graph` is a
   * reorganization writer's task branch. */
  scopedName(s:RecordRow<Context>,memoir:string,name:string,includeRetired=false,snapshot?:string,graph?:Map<string,Page>):string {
    if(typeof name!=='string'||!name||name!==name.trim()||/^\[\[/.test(name))fail('unavailable');
    // A live writer branch owns only its assigned memoir. Other authorized
    // scopes, including shared editor memory, keep their published name lookup.
    // Frozen review maps must never fall back to live content.
    if(graph instanceof PageGraph&&memoir!==graph.branch.memoir&&memoir!=='system')graph=undefined;
    if(snapshot){
      const anchor=this.store.get(snapshot),order=this.store.db.prepare('SELECT seq FROM history_order WHERE revision=?').get(snapshot);
      if(!includeRetired||anchor?.kind!=='revision'||!order||!this.core.allowed(s,anchor.memoir))fail('unavailable');
      // A page's own revision already identifies it, even when another retained
      // identity has reused its name. This shortcut cannot change memoir scope.
      const anchoredPage=this.store.get<Page>(anchor.parent);
      if(anchor.memoir===memoir&&anchoredPage?.kind==='page'&&anchoredPage.memoir===memoir&&
        [anchor.data.page.name,anchoredPage.data.name].includes(name))return anchoredPage.id;
      const reason=anchor.data.reason,cutoff=reason.startsWith('pub_')||reason==='system-release'||reason.startsWith('system-update:')
        ?Number(this.store.db.prepare('SELECT MAX(seq) AS last FROM history_order WHERE memoir=? AND reason=?').get(anchor.memoir,reason)!.last):Number(order.seq);
      const versions=this.store.db.prepare(`SELECT r.* FROM history_order h JOIN records r ON r.id=h.revision
        WHERE h.memoir=? AND h.seq<=? AND h.seq=(SELECT MAX(v.seq) FROM history_order v WHERE v.page=h.page AND v.seq<=?)`).all(memoir,cutoff,cutoff);
      const matches=versions.filter(r=>{const p=this.store.record(r).data.page;return p.name===name||this.store.get<Page>(r.parent as string)?.data.name===name;});
      if(matches.length!==1)fail('unavailable');return matches[0].parent as string;
    }
    // `name (retired)` is how a link to a retired page reads (#954): only a
    // retired page, or one this branch retires, answers it.
    const retired=retiredName(name);if(retired!==undefined)name=retired;
    if(graph&&retired===undefined){const matches=pagesNamed(graph,memoir,name);if(matches.length!==1)fail('unavailable');return matches[0].id;}
    const pages=this.store.db.prepare("SELECT id,state FROM records WHERE kind='page' AND memoir=? AND state IN ('active','retired') AND json_extract(data,'$.name')=?")
      .all(memoir,name) as {id:string;state:string}[];
    const active=pages.filter(p=>p.state==='active');
    const matches=retired!==undefined?pages.filter(p=>p.state==='retired'||p.state==='active'&&!!graph&&!graph.has(p.id))
      :active.length?active:includeRetired?pages.filter(p=>p.state==='retired'):[];
    if(matches.length!==1)fail('unavailable');
    return matches[0].id;
  }
  /** With no `memoir` selected, a known prefix selects it, otherwise the reader's own memoir. */
  hostScopedSpelling(token:string,memoir:string|undefined,names:Map<string,string>,spelling:string,includeRetired=false,snapshot?:string):string {
    return this.scopedSpelling(memoir,memoir??this.core.session(token).memoir,names,spelling,(memoir,name)=>this.hostScopedPage(token,memoir,name,includeRetired,snapshot));
  }
  /** A page spelling as outside commands take it, for both layers (#742): a
   * name, a delivered [[link]], or a name prefixed by the reader's name for
   * the selected memoir. A prefix naming another of the reader's memoirs says
   * which memoir to name instead (#532); it discloses nothing about the page.
   * The selected memoir's prefix before an already-scoped spelling counts as
   * that spelling alone (#809). With no `memoir` selected, a worker's, a known
   * prefix selects it and otherwise its own memoir `own`. `names` maps the
   * reader's memoir names to IDs; `lookup` finds one candidate name in a memoir. */
  scopedSpelling(memoir:string|undefined,own:string,names:Map<string,string>,spelling:string,lookup:(memoir:string,name:string)=>string):string {
    const selected=memoir,unwrapped=typeof spelling==='string'?/^\[\[(.+)\]\]$/.exec(spelling)?.[1]??spelling:spelling;
    const scoped=typeof unwrapped==='string'?/^([^:]+):(.+)$/.exec(unwrapped):null,named=scoped&&names.get(scoped[1]);
    memoir??=named||own;
    const candidates=[...new Set([spelling,unwrapped,...(named===memoir?[scoped![2]]:[])])];
    for(const [i,name] of candidates.entries()){
      try{return lookup(memoir,name);}
      catch(error){
        if(!(error instanceof MemoirError)||error.code!=='unavailable')throw error;
        if(i<candidates.length-1)continue;
        if(named&&named!==memoir)fail('page_other_memoir',{memoir:scoped![1],page:scoped![2]});
        // Names drop `:`, so `workshop:shared-methods:tools` can only mean the
        // remainder; resolving it alone keeps every check that spelling gets.
        const inner=named&&/^([^:]+):/.exec(scoped![2])?.[1];
        if(inner&&names.has(inner))return this.scopedSpelling(selected,own,names,scoped![2],lookup);
        throw error;
      }
    }
    return fail('unavailable');
  }
  hostExternalMemoir(token:string,memoir?:string) {
    const s=this.core.session(token);if(!this.activeExternalReader(s))fail('unavailable');
    memoir??=s.memoir;if(!this.core.allowed(s,memoir))fail('unavailable');
    return {memoir,index:this.core.memoir(memoir).data.index as string};
  }
  private activeExternalReader(s:RecordRow<Context>) {
    if(s.kind!=='session'||s.state!=='active'||s.data.role!=='external'||s.data.task||!s.data.accountCredentialHash)return false;
    const credential=this.store.get(s.data.accountCredentialHash),account=this.store.get(s.actor),sessionCredential=this.store.get(s.data.tokenHash);
    return credential?.kind==='credential'&&credential.state==='active'&&credential.data.account===s.actor&&
      account?.kind==='account'&&account.state==='active'&&account.memoir===s.memoir&&
      sessionCredential?.kind==='session_credential'&&sessionCredential.state==='active'&&sessionCredential.data.session===s.id;
  }
  /** Reading groups were written by co-hosted bridges of earlier releases;
   * current code only reads them. Membership shares actual deliveries, not
   * account rights or request ownership. */
  readingSessions(s:RecordRow<Context>):string[] {
    if(!s.data.readingGroup)return [s.id];
    if(!this.activeExternalReader(s))fail('unavailable');
    return this.authorTrailSessions(s);
  }
  /** Retained deliveries explain an author's contribution after its login
   * ends. This is batch provenance, never current reading preparation. */
  authorTrailSessions(s:RecordRow<Context>):string[] {
    if(!s.data.readingGroup)return [s.id];
    if(s.kind!=='session'||s.data.role!=='external'||s.data.task)fail('unavailable');
    const group=this.core.record(s.data.readingGroup,'external-reading-group');
    const members=group.data.sessions;
    if(group.memoir!==this.store.localScope||group.actor!=='host'||group.parent!==''||group.state!=='active'||group.data.context!==s.data.context||
      !Array.isArray(members)||!members.length||members.length>32||members.some((id:unknown)=>typeof id!=='string')||new Set(members).size!==members.length||!members.includes(s.id))fail('unavailable');
    // Revocation prevents further operations, but cannot remove deliveries
    // already received in this intact context or change an observed link's
    // identity. Each operation still checks the current reader's permissions.
    for(const key of members){
      const peer=this.store.get<Context>(key);
      if(peer?.kind!=='session'||peer.data.role!=='external'||peer.data.task||
        peer.data.readingGroup!==group.id||peer.data.context!==group.data.context)fail('unavailable');
    }
    return [...members];
  }
  newSession(account:string,memoir:string,role:Role,task:string|null,context:string,entry=`sys_${role}`,accountCredentialHash?:string,token=id('session')) {
    requireExecutableRole(role);
    // A deterministic external token is an identity reservation even after its
    // authority ends. Never replace it with a new session using the same token.
    if(this.store.get(digest(token)))fail('unavailable');
    const key=id('ctx');
    this.core.page(entry);
    this.store.put(row<Context>('session',key,memoir,{account,memoir,role,task,context,tokenHash:digest(token),entry,closedWriting:!!task&&this.core.batches.publishedReport(task),
      ...(accountCredentialHash?{accountCredentialHash}:{})},account,task??''));
    this.store.put(row('session_credential',digest(token),memoir,{session:key}));
    this.core.event(memoir,account,internal(role)&&role!=='editor'?'memoir':'private',task??key,'session_started',{session:key,role,context,entry});
    return {session:key,token,entry};
  }
}
