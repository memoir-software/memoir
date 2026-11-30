/** The unsent items: one context's unsent messages and sources for one destination
 * memoir (Requests: Messages, Unsent Items and Sending). Items are checked as they
 * arrive; deletion is the only edit. Sending batches the scribe kinds and
 * delivers the others. An internal context's unsent items are sent at its handoff and
 * finish. Idle outside items are sent automatically; refused items stay private. */
import {Store,row,fail,MemoirError,type RecordRow} from '../store.ts';
import {sourceLimit} from '../refusals.ts';
import {release} from '../release.ts';
import type {Page} from '../pages.ts';
import {kinds,messageKinds,managing,addressee,ownAccount,type Message,type MessageKind,type MessageInput,type Support,type UnsentList,type RelevantPage} from './messages.ts';
import {stageReportSource} from '../report-evidence.ts';
import {shortId} from './batches.ts';
import {checkOutwardReferences} from './outward.ts';
import {dogfoodStatus} from '../test-feedback.ts';
import {type Engine,type Context,internal,nonempty} from './core.ts';

/** One scribe reads a batch's sources and relevant pages: UTF-16 characters. */
export const batchLimit=400_000;
/** A refusal's explanation without its structured wrapper. */
function plain(error:MemoirError):string {
  try{const detail=JSON.parse(error.message);return typeof detail?.message==='string'?detail.message:error.message;}catch{return error.message;}
}
/** Calls closer together than this do not rewrite the open unsent items's last call. */
const activityResolutionMs=60_000;
/** Frozen unsent items: the account's held batch, never edited, never expiring.
 * `resolved` is when the person sent or discarded it (#713). */
export interface Held extends UnsentList {frozen:string;refusal?:{code:string;message:string};result?:unknown;resolved?:string;}
type Contents=Pick<UnsentList,'items'|'sources'|'sentSources'>;
/** What an unsent item says it rests on, as its sender stated it. */
const support=(m:Message):{sources?:Support}=>m.sources?.length?{sources:m.sources}:m.own?{sources:ownAccount}:{};
export class UnsentItems {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  /** A context sends to its own memoir; the editor's authority also reaches
   * its private editor memory. Effects check preparation inside their receipt,
   * so a committed call's lost answer still replays. */
  private context(token:string,memoir:string) {
    const s=this.core.session(token);
    if(memoir!==s.memoir&&!managing(this.core,s,memoir))fail('unavailable');
    return s;
  }
  private box(s:RecordRow<Context>,memoir:string):RecordRow<UnsentList> {
    return this.store.get<UnsentList>(`unsent:${s.id}:${memoir}`)??row<UnsentList>('unsent_items',`unsent:${s.id}:${memoir}`,memoir,{context:s.id,items:[],sources:[],next:{item:1,source:1},lastCall:this.core.now()},s.actor,s.id,'empty');
  }
  /** The unsent items are `open` while it holds an item: only then can it go idle. */
  private persist(box:RecordRow<UnsentList>) {box.state=box.data.items.length?'open':'empty';this.store.put(box);}
  /** The author's own change is a call: it restarts the idle time. */
  private touched(box:RecordRow<UnsentList>) {box.data.lastCall=this.core.now();this.persist(box);}
  add(token:string,memoir:string,input:MessageInput,key:string) {
    const s=this.context(token,memoir);
    return this.store.effect(s.id,key,['unsent_add',memoir,input],()=>{
      // Feedback reports the work's own trouble, which can be stale preparation.
      this.core.ready(s,input.kind!=='feedback');return this.append(s,memoir,input);});
  }
  /** A contribution as an AI makes it. Wherever this context may add sources,
   * it must say what the item rests on: the numbers of its sources, or its own
   * account alone. Deciding which is the sender's check on itself, at the moment
   * it writes, that what it read is not passed off as what it witnessed
   * (Requests: Every contribution says what it rests on). */
  contribute(token:string,memoir:string,input:{text:string;pages?:string[];sources?:unknown},key:string) {
    const s=this.context(token,memoir);
    return this.store.effect(s.id,key,['unsent_add',memoir,{kind:'report',...input}],()=>{
      this.core.ready(s);return this.append(s,memoir,{...input,kind:'report',sources:this.stated(s,memoir,input.sources)},true);});
  }
  /** What a contribution says it rests on, read forgivingly; where the
   * statement is owed, a missing or unreadable one is refused with both forms. */
  private stated(s:RecordRow<Context>,memoir:string,given:unknown):Support|undefined {
    const own=typeof given==='string'&&/^own[ _-]?account$/i.test(given.trim());
    if(own)return ownAccount;
    if(Array.isArray(given)&&given.length)return given as number[];
    if(!this.numbersSources(s,memoir)){
      // Elsewhere nothing can be named, so nothing is owed: an empty or absent statement is none.
      if(given===undefined||Array.isArray(given))return undefined;
      fail('item_source',{reason:'Only a contribution names sources, and only where this context may add them with source: an outside context, or the editor for its private editor memory.'});
    }
    const waiting=this.box(s,memoir).data.sources.map(x=>x.source);
    return fail('item_support',{given:given===undefined?'nothing':Array.isArray(given)?'an empty list':'an unrecognized value',...(waiting.length?{unsentSources:waiting}:{})});
  }
  private append(s:RecordRow<Context>,memoir:string,input:MessageInput,stated=false) {
    const kind=kinds[input.kind];if(!messageKinds.includes(input.kind)||!kind.allowed(this.core,s,memoir))fail('message_kind',{kind:input.kind});
    nonempty(input.text);if(input.kind==='report')checkOutwardReferences(this.core,s,memoir,[input.text]);const to=addressee(this.core,s,memoir,input.kind,input.to);
    const box=this.box(s,memoir);
    const pages=[...new Map((input.pages??[]).map(page=>this.relevantPage(s,memoir,page)).map(p=>[p.page,p])).values()];
    const own=input.sources===ownAccount&&input.kind==='report',sources=this.namedSources(s,memoir,box.data,input);
    // Declared its own account while sources wait that no unsent item names: say so once, here.
    const unnamed=own&&stated?box.data.sources.map(x=>x.source).filter(n=>!box.data.items.some(m=>m.sources?.includes(n))):[];
    const item=box.data.next.item++;
    box.data.items.push({item,kind:input.kind,text:input.text,pages,added:this.core.now(),...(input.kind==='feedback'&&release?{intakeRelease:release}:{}),...(to?{to}:{}),...(sources.length?{sources}:{}),...(own?{own:true as const}:{})});
    this.bound(box.data);this.touched(box);
    // A stated support is echoed, so the sender sees what was recorded with the item.
    return {item,...(stated&&(own||sources.length)?{sources:own?ownAccount:sources}:{}),...(unnamed.length?{note:`Item ${item} is recorded as your own account. Source${unnamed.length>1?'s':''} ${unnamed.join(', ')} ${unnamed.length>1?'wait':'waits'} unsent and no item names ${unnamed.length>1?'them':'it'}: if item ${item} relies on ${unnamed.length>1?'one':'it'}, remove the item and add it again with the number in sources.`}:{})};
  }
  /** Numbered sources belong to outside contexts and, for its private editor
   * memory only, to the editor: internal reports name the memoir's own retained
   * sources in their text. */
  private numbersSources(s:RecordRow<Context>,memoir:string) {
    return !internal(s.data.role)||s.data.role==='editor'&&this.core.memoir(memoir).data.kind==='editor'&&managing(this.core,s,memoir);
  }
  /** The sources a report item names as its support: this context's own
   * numbered sources for this memoir, unsent or already taken by one of its
   * batches. A number that never existed, was removed, or is kept only in a
   * held batch is refused with nothing added: the person decides a held batch. */
  private namedSources(s:RecordRow<Context>,memoir:string,o:UnsentList,input:MessageInput):number[] {
    const named=[...new Set(Array.isArray(input.sources)?input.sources:[])];
    if(!named.length)return [];
    const refuse=(source:number|undefined,reason:string):never=>fail('item_source',{...(source===undefined?{}:{source}),reason});
    if(input.kind!=='report'||!this.numbersSources(s,memoir))refuse(undefined,'Only a contribution names sources, and only where this context may add them with source: an outside context, or the editor for its private editor memory.');
    for(const n of named){
      if(!Number.isSafeInteger(n)||n<1)refuse(n,'A source is named by the number its source call returned.');
      if(o.sources.some(x=>x.source===n)||this.sentSource(s,o,n))continue;
      refuse(n,n>=o.next.source?'This context has added no source with that number for this memoir. Add the excerpt with source first; it returns the number.'
        :'That source can no longer be named: it was removed, or it is kept in a held batch that the person has not sent. Add the excerpt again with source and name its new number.');
    }
    return named.sort((a,b)=>a-b);
  }
  /** The staged record of a source number one of this context's batches took. */
  private sentSource(s:RecordRow<Context>,o:Contents,source:number) {
    const record=this.store.get(o.sentSources?.[source]??'');
    return record&&['report-source','source'].includes(record.kind)&&record.actor===s.actor?record:undefined;
  }
  source(token:string,memoir:string,input:{title:string;content:string},key:string) {
    const s=this.context(token,memoir);
    if(!this.numbersSources(s,memoir))fail('unavailable');
    return this.store.effect(s.id,key,['source',memoir,input],()=>{
      this.core.ready(s);nonempty(input.title);nonempty(input.content);
      checkOutwardReferences(this.core,s,memoir,[input.title,input.content]);
      // Refused as it arrives, so a send never carries part of what was meant (#501).
      if(input.content.length>sourceLimit)fail('source_too_large',{characters:input.content.length,limit:sourceLimit});
      const box=this.box(s,memoir),source=box.data.next.source++;
      box.data.sources.push({source,title:input.title,content:input.content,added:this.core.now()});
      this.bound(box.data);this.touched(box);
      return {source};
    });
  }
  list(token:string,memoir:string) {
    const s=this.context(token,memoir);this.core.ready(s);const box=this.box(s,memoir).data;
    return {items:box.items.map(m=>({item:m.item,kind:m.kind,text:m.text,...(m.to?{to:m.to}:{}),...(m.pages.length?{pages:m.pages.map(p=>p.name)}:{}),...support(m)})),
      sources:box.sources.map(x=>({source:x.source,title:x.title,characters:x.content.length})),characters:this.size(box),limit:batchLimit};
  }
  remove(token:string,memoir:string,input:{item?:number;source?:number},key:string) {
    const s=this.context(token,memoir);
    return this.store.effect(s.id,key,['unsent_remove',memoir,input],()=>{
      this.core.ready(s);if((input.item===undefined)===(input.source===undefined))fail('unsent_entry');
      const box=this.box(s,memoir);
      const list:{item?:number;source?:number}[]=input.item!==undefined?box.data.items:box.data.sources;
      const at=list.findIndex(x=>input.item!==undefined?x.item===input.item:x.source===input.source);
      if(at<0)fail('unsent_entry');
      // An unsent item keeps the support it names: its item goes first.
      const naming=input.source===undefined?[]:box.data.items.filter(m=>m.sources?.includes(input.source!)).map(m=>m.item);
      if(naming.length)fail('unsent_entry',{message:`Nothing was removed: item${naming.length>1?'s':''} ${naming.join(', ')} name${naming.length>1?'':'s'} source ${input.source} as support. Remove ${naming.length>1?'those items':'that item'} first, then the source.`});
      list.splice(at,1);this.touched(box);
      return {removed:input.item!==undefined?{item:input.item}:{source:input.source}};
    });
  }
  /** An outside context's explicit send. A host repeats a call whose answer
   * was lost as a new call, so an empty refusal points at
   * `sent` before suggesting the items be added again (#114). */
  send(token:string,memoir:string,key:string) {
    const s=this.context(token,memoir);
    if(internal(s.data.role))fail('unavailable');
    return this.store.effect(s.id,key,['send',memoir],()=>{
      this.core.ready(s);const box=this.box(s,memoir);
      if(!box.data.items.length)fail('nothing_unsent',{message:'Nothing was sent: this context has no unsent items for that memoir. If an earlier send got no answer, it may have been sent already: check `sent` before adding anything again. Otherwise add them with contribute first.'});
      const result={...this.dispatch(s,memoir,box.data),...this.reflectionReminder(s)};this.touched(box);return result;
    });
  }
  /** The editor's own send, before its handoff or finish: every unsent
   * item, as those would send them (Editor: saving barrier). */
  sendNow(token:string,key:string,memoir?:string) {
    const s=this.core.session(token);
    if(s.data.role!=='editor')fail('unavailable');
    return this.store.effect(s.id,key,['send',memoir],()=>{this.core.ready(s);if(memoir!==undefined)this.context(token,memoir);return this.sendInternal(s,memoir)??fail('nothing_unsent');});
  }
  /** An internal context's unsent items at its handoff or finish, inside that
   * effect: its memoir's and, for the editor, its private editor memory's.
   * Nothing when empty. */
  sendInternal(s:RecordRow<Context>,memoir?:string) {
    const sent=this.store.list<UnsentList>('unsent_items',{parent:s.id}).filter(box=>box.data.items.length&&(memoir===undefined||box.memoir===memoir)).map(box=>{const r=this.dispatch(s,box.memoir,box.data);this.persist(box);return r;});
    const dropped=sent.flatMap(r=>r.unpublishedPagesDropped??[]);
    return sent.length?{batches:sent.flatMap(r=>r.batches),delivered:sent.flatMap(r=>r.delivered),...(dropped.length?{unpublishedPagesDropped:dropped}:{}),...this.reflectionReminder(s)}:undefined;
  }
  /** Test mode's one reminder per send, after its deliveries: the context
   * owes one reflection however many memoirs the send reaches (#874). */
  private reflectionReminder(s:RecordRow<Context>):{reminder?:string} {
    const status=dogfoodStatus(this.core,s.id);
    return status.enabled&&!status.reflected?{reminder:'Development test mode: add your reflection on Memoir itself as a feedback item and send it before this context ends; anything about a memoir goes in a report (system:testing).'}:{};
  }
  /** Unsent items of this context, for every memoir. */
  items(s:RecordRow<Context>) {return this.store.list<UnsentList>('unsent_items',{parent:s.id}).flatMap(box=>box.data.items);}
  /** One complete session-report batch, admitting the contents' sources with them,
   * and each contribution as a source too: its sender's testimony of what it
   * witnessed (Evidence: Capturing outside evidence). Every other item is
   * delivered. Refusals come before any effect. Sent items leave the
   * contents; sources travel with batches, else wait for a later send. A
   * source an item names that an earlier batch of this context took is
   * admitted again, as a copy for this batch's scribe, so a send the sender
   * did not choose cannot part an item from its support. */
  private dispatch(s:RecordRow<Context>,memoir:string,o:Contents,held?:string) {
    for(const kind of messageKinds)kinds[kind].sendCheck?.(this.core,s,memoir,o as UnsentList,o.items.filter(m=>m.kind===kind));
    const dropped=this.resolveDrafts(o);
    const items=o.items.filter(m=>m.kind==='report');
    const batch=items.length?shortId(this.store,'b'):undefined;
    const admit=(title:string,content:string)=>stageReportSource(this.store,batch!,memoir,s.actor,title,content,this.core.now());
    const staged=new Map<number,string>();
    if(batch){
      for(const n of new Set(items.flatMap(m=>m.sources??[]))){
        const earlier=o.sources.some(x=>x.source===n)?undefined:this.sentSource(s,o,n);
        if(earlier)staged.set(n,stageReportSource(this.store,batch,memoir,s.actor,earlier.data.description,earlier.data.content,earlier.data.captured));
      }
      for(const x of o.sources)staged.set(x.source,admit(x.title,x.content));
    }
    const sources=[...staged].sort(([a],[b])=>a-b).map(([,id])=>id);
    const testimony=items.map(m=>admit(this.testimonyTitle(s,m),m.text));
    const named=(m:Message)=>(m.sources??[]).flatMap(n=>staged.get(n)??[]);
    const batches=items.length?[{batch:this.core.batches.create(s,memoir,'report',items.map(m=>({...m,named:named(m)})),[...sources,...testimony],held,batch),kind:'report' as const,items:items.map(m=>m.item)}]:[];
    const delivered=o.items.filter(m=>kinds[m.kind].route==='deliver');
    for(const m of delivered)kinds[m.kind].deliver!(this.core,s,memoir,m);
    o.items=[];
    // A source number stays nameable after its first batch: later copies leave that record as it is.
    if(items.length){if(staged.size)o.sentSources={...Object.fromEntries(staged),...o.sentSources};o.sources=[];}
    return {batches,delivered:delivered.map(m=>m.item),...(dropped.length?{unpublishedPagesDropped:dropped}:{})};
  }
  /** A memory item's source title: its sender and when it was written. */
  private testimonyTitle(s:RecordRow<Context>,m:Message) {
    const name=this.store.get(s.actor)?.data.name??s.actor;
    return `AI testimony: ${m.kind} item ${m.item} from the AI of account ${name}, context ${s.data.context}, written ${m.added.replace(/\.\d+Z$/,'Z')}`;
  }
  /** An internal context's own draft pages, as published by now, or left out
   * of their items when never published (#707). */
  private resolveDrafts(o:Contents) {
    const dropped:{item:number;page:string}[]=[];
    for(const m of o.items)m.pages=m.pages.flatMap(p=>{
      if(!p.draft)return [p];
      const page=this.store.get<Page>(p.page);
      if(page?.kind==='page'&&page.state==='active')return [{page:p.page,revision:this.core.latestRevision(p.page),name:page.data.name}];
      dropped.push({item:m.item,page:p.name});return [];
    });
    return dropped;
  }
  /** Preserve the previous disclosure choice before the first new write or idle send.
   * Old settings are consumed atomically. Already held batches and history stay intact.
   * A source-only box is marked empty by persist(), but its next report could carry it. */
  migrateSavingModes() {
    const legacy=this.store.db.prepare("SELECT id FROM records WHERE kind IN ('memoir','account') AND json_type(data,'$.saving')='object'");
    if(!legacy.get())return;
    this.store.transaction(()=>{
      const settings=legacy.all().map(({id})=>this.store.get(String(id))!);
      const modes=new Map(settings.map(r=>[r.id,r.data.saving.mode]));
      const boxes=this.store.db.prepare(`SELECT b.id,b.memoir,s.actor FROM records b JOIN records s ON s.id=b.parent
        WHERE b.kind='unsent_items' AND json_extract(s.data,'$.role')='external'
        AND (b.state='open' OR json_array_length(b.data,'$.sources')>0)`).all();
      for(const entry of boxes){
        if((modes.get(String(entry.actor))??modes.get(String(entry.memoir)))!=='confirm')continue;
        const box=this.store.get<UnsentList>(String(entry.id))!,session=this.core.record<Context>(box.parent,'session');
        const held=this.freeze(session,box);
        box.data.notice=[box.data.notice,`Earlier unsent material was kept in your account's inbox as held batch ${held} when Memoir switched to automatic sending.`].filter(Boolean).join(' ');
        this.persist(box);
      }
      for(const record of settings){
        record.data.idleMinutes=record.data.saving.idleMinutes;
        delete record.data.saving;
        this.store.put(record);
      }
    });
  }
  private accountIdleTime(account:RecordRow) {
    const fallback:number=this.core.memoir(account.memoir).data.idleMinutes??30;
    return account.data.idleMinutes===undefined?{minutes:fallback,from:'memoir'}:
      {minutes:Number(account.data.idleMinutes),from:'account',default:fallback};
  }
  setIdleTime(credential:string,input:{minutes:number|'default';scope?:'memoir'|'account'}) {
    const account=this.core.accountCredential(credential),scope=input.scope??'memoir',minutes=input.minutes;
    if(scope==='memoir'&&!account.data.owner)fail('owner_required','Only the owner sets the default idle time. Use scope:"account" for your own idle time.');
    if(scope!=='memoir'&&scope!=='account'||(minutes==='default'?scope!=='account':!Number.isSafeInteger(minutes)||minutes<1||minutes>10080))fail('idle_time');
    return this.store.transaction(()=>{
      const record=this.core.record(scope==='account'?account.id:account.memoir,scope);
      if(minutes==='default')delete record.data.idleMinutes;
      else record.data.idleMinutes=minutes;
      this.store.put(record);
      this.core.event(account.memoir,account.id,scope==='account'?'private':'memoir',record.id,'idle_time',{scope,minutes});
      return this.accountIdleTime(this.core.record(account.id,'account'));
    });
  }
  /** Open outside unsent items of these memoirs, with their idle deadlines. An
   * indexed read of open unsent items only; their contents stay unread. */
  private idle(memoirs:readonly string[]) {
    if(!memoirs.length)return [];
    const rows=this.store.db.prepare(`SELECT o.id,s.actor,json_extract(o.data,'$.lastCall') AS lastCall FROM records o JOIN records s ON s.id=o.parent
      WHERE o.kind='unsent_items' AND o.state='open' AND o.memoir IN (${memoirs.map(()=>'?').join(',')}) AND json_extract(s.data,'$.role')='external'`).all(...memoirs);
    const settings=new Map<string,number>();
    return rows.map(r=>{
      const account=String(r.actor),minutes=settings.get(account)??this.accountIdleTime(this.core.record(account,'account')).minutes;settings.set(account,minutes);
      return {id:String(r.id),minutes,deadline:Date.parse(String(r.lastCall))+minutes*60_000};
    });
  }
  /** The earliest idle deadline among these memoirs' open unsent items, if any. */
  idleDeadline(memoirs:readonly string[]):string|null {
    const deadlines=this.idle(memoirs).map(o=>o.deadline);
    return deadlines.length?new Date(Math.min(...deadlines)).toISOString():null;
  }
  /** Send eligible kinds at idle, hold refused kinds, and notify the context once. */
  idleDue(memoirs:readonly string[]) {
    const now=Date.parse(this.core.now()),handled:string[]=[];
    for(const due of this.idle(memoirs).filter(o=>o.deadline<=now))this.store.transaction(()=>{
      const box=this.store.get<UnsentList>(due.id);
      if(box?.state!=='open'||Date.parse(box.data.lastCall)+due.minutes*60_000>now)return;
      const s=this.core.record<Context>(box.parent,'session'),name=this.core.memoir(box.memoir).data.name,idle=`${due.minutes} minutes without a call to this memoir`,at=this.core.now().slice(0,16)+'Z';
      // A kind whose send would be refused, such as memory beyond the
      // unanswered-batch bound, is kept as a held batch; the other kinds still go out.
      const refused=new Map<MessageKind,{code:string;message:string}>();
      for(const kind of messageKinds){
        const items=box.data.items.filter(m=>m.kind===kind);if(!items.length)continue;
        try{kinds[kind].sendCheck?.(this.core,s,box.memoir,box.data,items);}
        catch(error){if(!(error instanceof MemoirError))throw error;refused.set(kind,{code:error.code,message:plain(error)});}
      }
      // The held items keep the sources too, which a batch sent beside them also takes.
      const held=box.data.items.filter(m=>refused.has(m.kind)),sources=box.data.sources;box.data.items=box.data.items.filter(m=>!refused.has(m.kind));
      const notices:string[]=[];
      if(box.data.items.length){
        const sent=this.dispatch(s,box.memoir,box.data);
        const parts=[...sent.batches.map(p=>`batch ${p.batch} (${p.kind} item${p.items.length>1?'s':''} ${p.items.join(', ')})`),...(sent.delivered.length?[`delivered item${sent.delivered.length>1?'s':''} ${sent.delivered.join(', ')}`]:[])];
        // The batch took every waiting source: say which, and how a later item keeps one.
        const took=sent.batches.length&&sources.length?` Source${sources.length>1?'s':''} ${sources.map(x=>x.source).join(', ')} went with that batch. An item added later that relies on ${sources.length>1?'one of them':'it'} names the number in contribute's sources: its batch then carries that source again.`:'';
        notices.push(`At ${at}, after ${idle}, Memoir sent this context's unsent items for ${name}: ${parts.join('; ')}.${sent.batches.length?' Follow a batch with wait.':''}${took}`);
      }
      if(held.length){
        box.data.items=held;box.data.sources=sources;const [refusal]=refused.values(),batch=this.freeze(s,box,refusal);
        notices.push(`At ${at}, after ${idle}, Memoir could not send item${held.length>1?'s':''} ${held.map(m=>m.item).join(', ')} of this context's unsent items for ${name}: ${refusal.message} ${held.length>1?'They are':'It is'} kept as held batch ${batch} in the account's inbox for the person to discard; add what is still needed as unsent items again.`);
      }
      box.data.notice=`${notices.join(' ')} See system:unsent.`;
      this.persist(box);handled.push(box.id);
    });
    return handled;
  }
  private freeze(s:RecordRow<Context>,box:RecordRow<UnsentList>,refusal?:{code:string;message:string}) {
    const held=shortId(this.store,'h');
    this.store.put(row<Held>('held',held,box.memoir,{...structuredClone(box.data),frozen:this.core.now(),...(refusal?{refusal}:{})},s.actor,s.id,'pending'));
    this.core.event(box.memoir,s.actor,'private',s.id,'batch_held',{held,items:box.data.items.map(m=>m.item),...(refusal?{refusal:refusal.code}:{})});
    box.data.items=[];box.data.sources=[];
    return held;
  }
  /** Every call with a context ID: the context is active. Writes only where
   * one of its unsent items are open and its last call is over a minute old, or
   * where idle sending left a notice, which this returns once. */
  activity(sessions:readonly string[]):string[] {
    const now=this.core.now(),notices:string[]=[],changed:RecordRow<UnsentList>[]=[];
    for(const session of sessions)for(const box of this.store.list<UnsentList>('unsent_items',{parent:session})){
      const stale=box.state==='open'&&Date.parse(now)-Date.parse(box.data.lastCall)>activityResolutionMs;
      if(!stale&&!box.data.notice)continue;
      if(box.data.notice){notices.push(box.data.notice);delete box.data.notice;}
      if(stale)box.data.lastCall=now;
      changed.push(box);
    }
    if(changed.length)this.store.transaction(()=>{for(const box of changed)this.store.put(box);});
    return notices;
  }
  /** The account's own held batch. */
  private heldBatch(credential:string,held:string):RecordRow<Held> {
    const account=this.core.accountCredential(credential),u=this.store.get<Held>(held);
    if(u?.kind!=='held'||u.actor!==account.id)fail('unavailable');
    return u;
  }
  /** The person's decision: send it now, as its context would have; its
   * batches name the held batch they came from. Repeating a completed send
   * returns the same result. The approver does not owe the original
   * context's reflection, so no test-mode reminder (#874). */
  heldSend(credential:string,held:string) {
    return this.store.transaction(()=>{
      const u=this.heldBatch(credential,held);
      if(u.state==='sent')return u.data.result;
      if(u.state!=='pending')fail('unavailable');
      if(!u.data.items.length&&u.data.sources.length)fail('nothing_unsent','This held batch contains only sources. No report was sent. To use a source, add it with a new contribution.');
      const s=this.core.record<Context>(u.parent,'session');
      const sent={held:u.id,...this.dispatch(s,u.memoir,structuredClone(u.data),u.id)};
      u.state='sent';u.data.result=sent;u.data.resolved=this.core.now();this.store.put(u);
      this.core.event(u.memoir,u.actor,'private',u.parent,'held_sent',{held:u.id,batches:sent.batches.map(b=>b.batch)});
      return sent;
    });
  }
  heldDiscard(credential:string,held:string) {
    return this.store.transaction(()=>{
      const u=this.heldBatch(credential,held);
      if(u.state==='discarded')return {held:u.id,status:'discarded'};
      if(u.state!=='pending')fail('unavailable');
      u.state='discarded';u.data.resolved=this.core.now();this.store.put(u);
      this.core.event(u.memoir,u.actor,'private',u.parent,'held_discarded',{held:u.id});
      return {held:u.id,status:'discarded'};
    });
  }
  /** A page of the destination, or of a memoir it may link to, that the
   * recipient can find, in the spellings read and item_confirm accept:
   * its ID, a current local name, or
   * [[memoir-name:page-name]]. It is stored and shown by the name the
   * destination's links use. */
  relevantPage(s:RecordRow<Context>,memoir:string,spelling:string):RelevantPage {
    const refuse=(reason:string):never=>fail('relevant_page',{page:spelling,reason});
    const unavailable=()=>refuse('That connection is currently unavailable, so this memoir\'s scribes could not read the page.');
    const raw=spelling.trim().replace(/^\[\[(.+)\]\]$/,'$1').trim();
    const named=(target:string,name:string)=>this.store.db.prepare(`SELECT id FROM records WHERE kind='page' AND memoir=? AND state='active'
      AND json_extract(data,'$.name')=?`).get(target,name)?.id as string|undefined;
    const scopes=this.core.linkScopes(memoir),scoped=/^([^:]+):(.+)$/.exec(raw);
    const found=(id:string):RelevantPage=>{
      const p=this.store.get<Page>(id)!,scope=[...scopes].find(([,target])=>target===p.memoir)?.[0];
      if(p.memoir!==memoir&&scope&&scope!=='system'&&!this.core.memoirCanRead(memoir,p.memoir))unavailable();
      if(p.state!=='active'||!this.core.allowed(s,p.memoir))refuse('No current page by that name or ID that you can read.');
      if(p.memoir===memoir)return {page:id,revision:this.core.latestRevision(id),name:p.data.name};
      if(scope===undefined)refuse('This memoir cannot link to that page\'s memoir, so its scribes could not find the page.');
      return {page:id,revision:this.core.latestRevision(id),name:`${scope}:${p.data.name}`};
    };
    const local=named(memoir,raw);
    if(local)return found(local);
    if(this.store.get(raw)?.kind==='page')return found(raw);
    const target=scoped&&scopes.get(scoped[1]);
    if(target){
      if(target!=='system'&&!this.core.memoirCanRead(memoir,target))unavailable();
      const page=named(target,scoped![2]);
      if(!page||!this.core.allowed(s,target))refuse('That memoir has no current page by that name that you can read.');
      return found(page!);
    }
    // Reader-local names use current lookup; found still checks destination scope.
    let delivered:string|undefined;
    try{delivered=this.core.readTarget(s,raw);}catch(error){
      if(!(error instanceof MemoirError))throw error;
    }
    if(delivered)return found(delivered);
    const draft=this.store.list<Page>('draft',{actor:this.core.draftOwner(s),state:'active'}).find(d=>d.parent===raw||d.memoir===memoir&&d.data.name===raw);
    // An internal context's unsent items go at its handoff or finish, after
    // its own publication: its draft is resolved then (#707).
    if(draft&&internal(s.data.role)&&draft.memoir===memoir)return {page:draft.parent,revision:'',name:draft.data.name,draft:true};
    if(draft)refuse('That page is not yet published: name it after publication, or leave it out.');
    const connected=[...scopes.keys()].filter(name=>name!=='system');
    return refuse(`This memoir has no current page by that name or ID${scoped?`, and it cannot link to a memoir named ${scoped[1]}, so its scribes could not find the page. ${connected.length?`It is connected to: ${connected.join(', ')}.`:'It has no connected memoir.'}`:'.'}`);
  }
  private size(o:UnsentList) {
    const pages=new Set(o.items.flatMap(m=>m.pages.map(p=>p.page)));
    // A named source an earlier batch took is read again by this batch's scribe.
    const again=[...new Set(o.items.flatMap(m=>m.sources??[]))].filter(n=>!o.sources.some(x=>x.source===n));
    return o.sources.reduce((n,x)=>n+x.content.length,0)+again.reduce((n,source)=>n+(this.store.get(o.sentSources?.[source]??'')?.data.content.length??0),0)
      +[...pages].reduce((n,page)=>n+(this.store.get<Page>(page)?.data.body.length??0),0);
  }
  private bound(o:UnsentList) {
    const characters=this.size(o);
    if(characters>batchLimit)fail('batch_size',{characters,limit:batchLimit});
  }
}
