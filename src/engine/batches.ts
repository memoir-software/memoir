import {mayInspectBatch,observationData,publicReportItems} from '../report-evidence.ts';
/** Sent session reports: one context’s contributions, with their sources
 * and reading trail (Requests: Messages, Unsent Items and Sending). A batch
 * never spans contexts, so its scribe receives one author's account. One
 * scribe task reads it, confirms each item and gives it one reply (Scribes:
 * Memory integration). */
import {resolveJson} from '../content.ts';
import {shortId} from '../handles.ts';
export {shortId} from '../handles.ts';
import {Store,row,fail,digest,type RecordRow} from '../store.ts';
import type {Page} from '../pages.ts';
import {batchProgress,batchUpdates} from '../batch-progress.ts';
import {ownAccount,type Message,type BatchKind,type RelevantPage} from './messages.ts';
import {type Engine,type Context,type Task,nonempty} from './core.ts';

/** A page delivered to the sending context: identity, revision and time, no content. */
export interface TrailEntry {page:string;revision:string;at:string;}
/** The contribution’s actual handling, independent of its knowledge or reader-
 * experience content. Useful editorial observations become separate issues. */
export type ItemResult='saved'|'already_saved'|'not_saved'|'unchanged';
const itemResults:ItemResult[]=['saved','already_saved','not_saved','unchanged'];
/** A scribe's confirmation of one item: where it was saved, or why not and
 * the pages investigated. */
export interface OmittedClaim {claim:string;reason:string;}
export interface Confirmation {result:ItemResult;pages:string[];alsoHeldBy?:string[];reason?:string;omitted:OmittedClaim[];at:string;}
export interface Batch {
  restrictedIntake?:true;
  /** Keep pre-upgrade batch parts byte-compatible with their retained version. */
  pageContentRevisions?:true;
  /** An item's `sources` are those of the batch its sender named as its support;
   * `own` marks one its sender declared to rest on its own account alone. */
  kind:BatchKind;context:string;items:{item:number;text:string;pages:RelevantPage[];kind?:'report';sources?:string[];own?:true}[];sources:string[];trail:TrailEntry[];sent:string;
  /** The scribe task assigned once: a released task never makes the batch eligible again. */
  task?:string;
  confirmations:Record<string,Confirmation>;
  reply?:{text:string;at:string;task:string;outcome:string;failed?:true;stopped?:true;author?:'engine'};
  executionFailure?:{task:string;state:string;at:string};
  /** When the sending editor's task_wait first returned the reply. */
  received?:string;
  /** The sending editor's recorded decision to close without the claims this
   * batch's scribe deliberately left out (Editor: saving barrier). The reply
   * and confirmations stay as written: accepted is never saved. */
  omissionsAccepted?:{at:string;context:string;reason:string;claims:number};
  processingPause?:Task['processingPause'];
  /** The held batch whose send dispatched it (#713). */
  held?:string;
}
/** What an editor may do with a received reply that left claims out. */
export const omissionChoice='This batch was saved except for the claims in omitted, which its scribe left out on purpose. For each claim that later editors still need, add it again as a memory item with the support its reason asks for, and send. If none is needed, record that with omissions_accept({batch,reason}). One or the other is required before you hand off or finish.';
export class Batches {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  create(s:RecordRow<Context>,memoir:string,kind:BatchKind,messages:(Pick<Message,'item'|'text'|'pages'|'own'>&{kind?:'report'|Message['kind'];named?:string[]})[],sources:string[],held?:string,submittedBatch?:string):string {
    const batch=submittedBatch??shortId(this.store,'b'),items=messages.map(({item,text,pages,kind,named,own})=>({item,text,pages,...(kind==='report'?{kind}:{}),...(named?.length?{sources:named}:own?{own}:{})})),trail=this.trail(s,memoir);
    this.store.put(row<Batch>('batch',batch,memoir,{kind,...(items.some(item=>item.pages.length)?{pageContentRevisions:true as const}:{}),...(submittedBatch?{restrictedIntake:true as const}:{}),context:s.id,items,sources,trail,sent:this.core.now(),confirmations:{},...(held?{held}:{})},s.actor,s.id,'pending'));
    this.core.event(memoir,s.actor,'private',s.id,'batch_sent',{batch:batch,kind,items:items.map(i=>i.item),sources,...(held?{held}:{})});
    return batch;
  }
  /** The context's deliveries this memoir's scribes may see, without content. */
  private trail(s:RecordRow<Context>,memoir:string):TrailEntry[] {
    const sessions=this.core.contexts.authorTrailSessions(s);
    const credits=this.store.db.prepare(`SELECT page,revision,delivered AS at FROM credits WHERE session IN (${sessions.map(()=>'?').join(',')}) ORDER BY delivered`).all(...sessions) as unknown as TrailEntry[];
    const visible=(page:string)=>{
      const p=this.store.get<Page>(page);if(p?.kind!=='page'||p.memoir==='system')return false;
      if(p.memoir===memoir)return true;
      return this.core.memoirCanRead(memoir,p.memoir);
    };
    return credits.filter(c=>visible(c.page)).map(({page,revision,at})=>({page,revision,at}));
  }
  /** A batch opens to its sender's account, in any of its contexts. */
  private sent(s:RecordRow<Context>,batch:string):RecordRow<Batch> {
    const p=this.store.get<Batch>(batch);
    if(p?.kind!=='batch'||p.actor!==s.actor||!this.core.allowed(s,p.memoir))fail('unavailable');
    return p;
  }
  /** Check once; an outside connection waits on top of this. */
  wait(token:string,batch:string,title:(page:string)=>string|undefined=()=>undefined) {
    const s=this.core.session(token),p=this.sent(s,batch),detail=batchProgress(this.core,p,this.core.now(),s.data.role==='external'),reply=p.data.reply?.text;
    const updates=reply===undefined?batchUpdates(this.core,p,title):[];
    return {batch:p.id,...(p.data.held?{held:p.data.held}:{}),...detail,...(reply!==undefined?{reply}:{}),...(updates.length?{updates}:{})};
  }
  /** A runner waiting on its own mandatory save yields while only the
   * assigned report is held. Recheck the live assignment on every resume:
   * a hold notice never counts as receipt, and an answer ends the wait. */
  editorSaveHeld(editor:RecordRow<Task>,batch?:string){
    if(!batch||editor.data.role!=='editor'||editor.state!=='running')return false;
    const p=this.store.get<Batch>(batch);
    if(p?.kind!=='batch'||p.state!=='pending'||p.parent!==editor.data.activeSession||
       p.memoir!==this.core.memoir(editor.memoir).data.editor||!p.data.task)return false;
    const scribe=this.store.get<Task>(p.data.task),pause=scribe?.data.processingPause;
    return scribe?.kind==='task'&&scribe.state==='running'&&scribe.data.batch===batch&&
      pause?.scope==='report'&&pause.next==='administrator_review';
  }
  /** One observation of the editor's task_wait on a batch it sent: null
   * while its scribe can still answer. A returned reply counts as received,
   * which the editor's handoff and finish require (Editor: saving barrier). */
  held(token:string,batch:string,deliver:<T>(read:()=>T)=>T) {
    const s=this.core.session(token),p=this.sent(s,batch);
    if(s.data.role!=='editor')fail('unavailable');
    if(p.data.reply)return deliver(()=>this.store.transaction(()=>{
      const r=this.store.get<Batch>(batch)!;if(!r.data.received){r.data.received=this.core.now();this.store.put(r);}
      const omitted=r.data.omissionsAccepted?[]:this.omissions(r);
      return {...this.wait(token,batch),...(omitted.length?{omitted,choice:omissionChoice}:{})};
    }));
    const result=this.wait(token,batch);
    if(!['queued','processing','waiting'].includes(result.progress))return result;
    // Like a wait on a child: a pause in funding or processing releases it.
    const own=this.core.tasks.owned(s);
    try{if(this.core.processingPaused)fail('resource_pause');this.core.funding.checkTaskResources(own.id);}
    catch(error){const code=(error as any).code;if(code!=='usage_unknown')return {...result,processing:'attention_or_resource_pause',...this.core.tasks.waitRelease(own,code)};}
    return null;
  }
  /** The claims a scribe deliberately left out of a batch it otherwise
   * handled: its own successful reply, every item confirmed and none
   * not_saved. Only these can be accepted. A failed, stopped, partial or
   * unable reply, an unconfirmed item and a whole item not saved are not a
   * scribe's reasoned omission and keep the resend path. */
  omissions(p:RecordRow<Batch>):({item:number}&OmittedClaim)[] {
    const r=p.data.reply;
    if(p.state==='pending'||r?.outcome!=='success'||r.failed||r.stopped||r.author==='engine')return [];
    if(p.data.items.some(({item})=>!p.data.confirmations[item]||p.data.confirmations[item].result==='not_saved'))return [];
    return p.data.items.flatMap(({item})=>p.data.confirmations[item].omitted.map(({claim,reason})=>({item,claim,reason})));
  }
  /** The sending editor closes without the claims its scribe deliberately
   * left out of one batch of its task: after receiving the reply, per batch,
   * with its own reason (Editor: saving barrier). Recorded on the batch and
   * as a private event, so a successor and the owner can see what was
   * accepted and why. */
  acceptOmissions(token:string,batch:string,reason:string,key:string) {
    const s=this.core.session(token);
    return this.store.effect(s.id,key,['omissions_accept',batch,reason],()=>{
      const p=this.sent(s,batch);
      if(s.data.role!=='editor'||this.store.get(p.parent)?.parent!==s.data.task)fail('unavailable');
      if(p.state==='pending')fail('editor_saving_unfinished',{batches:[p.id],operation:'wait'});
      if(!p.data.received)fail('editor_saving_result_unread',{batches:[p.id],operation:'wait'});
      const omitted=this.omissions(p);
      if(!omitted.length)fail('omissions_unacceptable',{batch:p.id,operation:'contribute'});
      if(typeof reason!=='string'||!reason.trim()||reason.length>1000)fail('omissions_reason');
      if(!p.data.omissionsAccepted){
        p.data.omissionsAccepted={at:this.core.now(),context:s.id,reason,claims:omitted.length};this.store.put(p);
        this.core.event(p.memoir,s.actor,'private',s.data.task!,'omissions_accepted',{batch:p.id,reason,omitted:omitted.map(({item,claim})=>({item,claim}))});
      }
      return {batch:p.id,accepted:omitted.map(({item,claim})=>({item,claim})),closing:this.core.tasks.closingSteps(s)};
    });
  }
  /** This account's batches, newest first. */
  list(token:string,after?:string) {
    const s=this.core.session(token);
    let before=Number.MAX_SAFE_INTEGER;
    if(after!==undefined){
      const cursor=this.store.db.prepare("SELECT rowid AS cursor FROM records WHERE kind='batch' AND actor=? AND id=?").get(s.actor,after);
      if(!cursor)fail('unavailable');before=Number(cursor.cursor);
    }
    // The account index orders each state by rowid: no sort grows with sent history.
    const page=this.store.db.prepare("SELECT rowid AS cursor,id FROM records INDEXED BY records_actor WHERE kind='batch' AND actor=? AND state=? AND rowid<? ORDER BY rowid DESC LIMIT 21");
    const rows=(['pending','replied'].flatMap(state=>page.all(s.actor,state,before)) as {cursor:number;id:string}[]).sort((x,y)=>Number(y.cursor)-Number(x.cursor)).slice(0,21);
    const batches=rows.slice(0,20).map(({id})=>{const p=this.store.get<Batch>(id)!;
      return {batch:p.id,kind:p.data.kind,items:p.data.items.map(i=>i.item),sent:p.data.sent,...(p.data.held?{held:p.data.held}:{}),progress:batchProgress(this.core,p,this.core.now(),s.data.role==='external').progress};});
    return {batches,next:rows.length>20?batches[19].batch:null};
  }
  /** The batch this scribe session's task answers. */
  private assigned(s:RecordRow<Context>):RecordRow<Batch> {
    const t=this.core.tasks.owned(s);
    if(!t.data.batch)fail('no_batch',{message:'This task answers no batch; return its result with task_finish.'});
    return this.core.record<Batch>(t.data.batch,'batch');
  }
  /** The scribe's view: numbered items with their relevant pages, source
   * titles and lengths, and the sender's reading trail, in bounded parts. */
  read(token:string,offset=0,limit=8000,version?:string) {
    const s=this.core.session(token);this.core.ready(s);const p=this.assigned(s);
    const page=(id:string)=>{const r=this.store.get<Page>(id);return r?.kind==='page'?{title:r.data.title,...(r.state!=='active'?{state:r.state}:{})}:{};};
    const suggestedPage=(binding:RelevantPage)=>{
      const result={page:binding.page,...page(binding.page),revisionAtSend:binding.revision};
      if(!p.data.pageContentRevisions)return result;
      const snapshot=this.store.get<{page:Page}>(binding.revision);
      if(snapshot?.kind!=='revision'||snapshot.parent!==binding.page||!this.core.allowed(s,snapshot.memoir))return result;
      return {...result,contentRevisionAtSend:snapshot.data.page.revision};
    };
    const text=this.core.partText(s,{batch:p.id,kind:p.data.kind,sent:p.data.sent,...(p.data.restrictedIntake?{intake:'restricted'}:{}),
      items:p.data.items.map(i=>({item:i.item,...(i.kind?{kind:i.kind}:{}),text:i.text,...(i.sources?.length?{sources:i.sources}:i.own?{sources:ownAccount}:{}),...(i.pages.length?{pages:i.pages.map(suggestedPage)}:{})})),
      sources:p.data.sources.map(source=>{
        const record=this.store.get(source);
        if(!record||record.memoir!==p.memoir||(record.kind!=='source'&&!(record.kind==='report-source'&&record.parent===p.id)))fail('unavailable');
        const {description,content}=record.data;
        return {source,title:description,characters:content.length};
      }),
      trail:p.data.trail.map(x=>({page:x.page,...page(x.page),revision:x.revision,at:x.at}))},true);
    const part=this.core.inspectPart(s,'batch',p.id,text,offset,limit,version);
    this.core.event(s.memoir,s.actor,'memoir',s.data.task!,'batch_read',{batch:p.id,offset:part.offset,nextOffset:part.nextOffset});
    return {batch:p.id,...part};
  }
  /** Confirm one contribution’s actual result. Saved names at least
   * one page published by this task; other named pages must be read at their
   * current revision. Not_saved/unchanged needs a reason. A later confirmation
   * replaces it until the one final reply; issues are recorded independently. */
  confirm(token:string,input:{item:number;result:ItemResult;pages?:string[];reason?:string;omitted?:OmittedClaim[]},key:string) {
    const s=this.core.session(token);
    return this.store.effect(s.id,key,['item_confirm',input],()=>{
      this.core.ready(s);const p=this.assigned(s);if(p.state!=='pending')fail('batch_answered');
      if(!p.data.items.some(i=>i.item===input.item))fail('batch_item',{item:input.item,items:p.data.items.map(i=>i.item)});
      if(!itemResults.includes(input.result))fail('item_result',{results:itemResults});
      const needsReason=input.result==='not_saved'||input.result==='unchanged';
      const omitted=(input.omitted??[]).map(({claim,reason})=>({claim:nonempty(claim),reason:nonempty(reason)})),pages=[...new Set((input.pages??[]).map(page=>this.pageIdentity(s,page)))];
      if(needsReason){if(!input.reason?.trim())fail('item_reason');}
      else if(!pages.length)fail('item_pages',{reason:'Name the current pages where this contribution is saved.'});
      const published=input.result==='saved'?this.published(s.data.task!):undefined;
      const held=published?pages.filter(page=>!published.has(page)):[];
      if(published&&held.length===pages.length)fail('item_pages',{pages,reason:'This task has published none of these pages. Publish first, confirm already_saved for pages that already hold the information, or confirm unchanged with your reason.'});
      for(const page of published?held:pages)if(!this.core.credited(s,this.core.page(page)))fail('item_pages',{page:this.core.page(page).name,reason:'This task neither published that page nor read its current revision. Read it to check it holds the rest, or publish there.'});
      p.data.confirmations[input.item]={result:input.result,pages:pages.filter(page=>!held.includes(page)),...(held.length?{alsoHeldBy:held}:{}),...(input.reason?.trim()?{reason:input.reason}:{}),omitted,at:this.core.now()};this.store.put(p);
      this.core.event(s.memoir,s.actor,'memoir',s.data.task!,'item_confirmed',{batch:p.id,item:input.item,...p.data.confirmations[input.item]});
      return {item:input.item,result:input.result,unconfirmed:this.unconfirmed(p)};
    });
  }
  /** A page by ID or by name in the assigned memoir, as an active page this context may read. */
  private pageIdentity(s:RecordRow<Context>,spelling:string):string {
    const raw=nonempty(spelling).trim().replace(/^\[\[(.+)\]\]$/,'$1').trim();
    const page=this.store.get(raw)?.kind==='page'?raw:this.store.db.prepare("SELECT id FROM records WHERE kind='page' AND memoir=? AND state='active' AND json_extract(data,'$.name')=?").get(s.memoir,raw)?.id as string|undefined;
    const p=page?this.store.get<Page>(page):undefined;
    if(!p||p.state!=='active'||!this.core.allowed(s,p.memoir))fail('item_pages',{page:spelling,reason:'No current page by that ID or name.'});
    return p.id;
  }
  private published(task:string):Set<string> {
    return new Set((this.store.db.prepare(`SELECT DISTINCT json_extract(c.value,'$.id') AS page FROM records r,json_each(r.data,'$.candidate') c
      WHERE r.kind='publication' AND r.parent=?`).all(task) as {page:string}[]).map(r=>r.page));
  }
  /** Every ordinary task answering a batch handles one complete report. */
  sessionReport(task:string):boolean {return !!this.store.get<Task>(task)?.data.batch;}
  publishedReport(task:string):boolean {
    return this.sessionReport(task)&&!!this.store.db.prepare("SELECT 1 FROM records WHERE kind='publication' AND parent=? LIMIT 1").get(task);
  }
  /** A one-time observation, independent of item confirmations and page publication. */
  issue(token:string,input:{page:string;observation:string;outcome:string;items?:number[];ruleRevision?:string},key:string) {
    const s=this.core.session(token);
    return this.store.effect(s.id,key,['curation_issue',input],()=>{
      this.core.ready(s);const task=this.core.tasks.owned(s);
      if(task.data.role!=='report')fail('unavailable');
      const batch=task.data.batch?this.assigned(s):undefined;
      if(!batch&&(!task.data.datedReview||!input.ruleRevision))fail('no_batch');
      if(batch&&batch.state!=='pending')fail('batch_answered');
      const page=this.pageIdentity(s,input.page);
      if(this.core.record(page,'page').memoir!==s.memoir)fail('unavailable');
      const items=[...new Set(input.items??[])];
      const batchItems=batch?.data.items.map(i=>i.item)??[];
      if(items.some(item=>!batchItems.includes(item)))fail('batch_item',{items:batchItems});
      const rule=input.ruleRevision===undefined?undefined:this.core.companions.preparedRule(s,page,input.ruleRevision);
      const representative=rule&&this.store.get(rule.page)?.state==='active'?rule.page:page;
      const issue=shortId(this.store,'i');
      const provenance=batch?{batch:batch.id}:{};
      this.store.put(row('curation-issue',issue,s.memoir,{...provenance,task:task.id,context:s.id,items,
        observation:nonempty(input.observation),outcome:nonempty(input.outcome),originalPage:page,created:this.core.now(),...(rule?{rule}:{})},s.actor,representative,'pending'));
      this.core.event(s.memoir,s.actor,'memoir',task.id,'curation_issue',{issue,page,...provenance});
      return {issue};
    });
  }
  /** Read the retained observation and original report through the same memoir audience. */
  issueRead(token:string,issue:string,offset=0,limit=8000,version?:string) {
    const s=this.core.session(token);this.core.ready(s);
    const r=this.store.get(issue);
    if(r?.kind!=='curation-issue'||!this.core.allowed(s,r.memoir))fail('unavailable');
    return this.core.inspectPart(s,'curation-issue',r.id,this.issueText(s,r),offset,limit,version);
  }
  private issueText(s:RecordRow<Context>,r:RecordRow) {
    const report=r.data.batch?this.core.record<Batch>(r.data.batch,'batch'):undefined;
    const authorized=!report||s.data.role!=='external'||report.memoir===r.memoir&&mayInspectBatch(this.core.reportAudience(s,r.memoir),report);
    const data=observationData(r,authorized);
    return this.core.partText(s,{issue:r.id,page:r.parent,state:r.state,...data,
      ...(authorized&&report?.data.restrictedIntake?{publishedResult:{items:publicReportItems(report.data),publications:this.store.db.prepare("SELECT id FROM records WHERE kind='publication' AND parent=?").all(r.data.task).map(p=>p.id)}}:{}),
      ...(authorized&&report&&!report.data.restrictedIntake&&s.data.role!=='external'?{report:{items:report.data.items,sources:report.data.sources,reply:report.data.reply}}:{})},true);
  }
  /** Resume only the version already delivered. A fresh rendering can use
   * new handles which roll back with a refused consideration. */
  issueReadNeeded(s:RecordRow<Context>,r:RecordRow) {
    const issue=r.id,credit=this.store.get(`${s.id}:inspection:curation-issue:${issue}`)?.data;
    if(!credit)return {reason:'unread',arguments:{issue}};
    if(credit.version!==digest(this.issueText(s,r)))return {reason:'changed',arguments:{issue}};
    if(!credit.complete)return {reason:'incomplete',arguments:{issue,offset:this.core.firstUnreadOffset(credit.intervals),version:credit.version}};
  }
  issueList(token:string,page:string,after='',limit=25) {
    const s=this.core.session(token);this.core.ready(s);const target=this.pageIdentity(s,page);
    if(!Number.isInteger(limit)||limit<1||limit>100)fail('unavailable');
    const rows=this.store.db.prepare("SELECT id,memoir,state,data,refs FROM records WHERE kind='curation-issue' AND parent=? AND id>? ORDER BY id LIMIT ?").all(target,after,limit+1);
    const selected=rows.slice(0,limit).map(r=>{const data=resolveJson(this.store.db,r);
      const batch=data.batch&&s.data.role==='external'?this.store.get(data.batch):undefined;
      const show=s.data.role!=='external'||batch&&batch.memoir===r.memoir&&mayInspectBatch(this.core.reportAudience(s,batch.memoir),batch);
      return {issue:String(r.id),state:r.state,created:data.created,...(show?{batch:data.batch}:{})};});
    return {issues:selected,next:rows.length>limit?selected.at(-1)!.issue:null};
  }
  unconfirmed(p:RecordRow<Batch>):number[] {return p.data.items.map(i=>i.item).filter(item=>!p.data.confirmations[item]);}
  /** The batch's one reply preserves each actual result, explanations,
   * omitted assertions and the editorial observations actually retained. */
  answer(t:RecordRow<Task>,completion:string,outcome:string) {
    const p=this.core.record<Batch>(t.data.batch!,'batch');
    if(p.state!=='pending'||p.data.task!==t.id)fail('batch_answered');
    const title=(page:string)=>{const r=this.store.get<Page>(page)!.data;return `“${r.title}” (${r.name})`;};
    const lines=p.data.items.map(({item})=>{const c=p.data.confirmations[item];
      const pages=c.pages.map(title).join(', ');
      const result=c.result==='saved'?`saved in ${pages}${c.alsoHeldBy?.length?`; already held in ${c.alsoHeldBy.map(title).join(', ')}`:''}`
        :c.result==='already_saved'?`already saved in ${pages}`
        :`${c.result==='unchanged'?'no page change':'not saved'}${pages?` (investigated ${pages})`:''}`;
      return `Item ${item}: ${result}${c.reason?`: ${c.reason}`:'.'}`;
    });
    const omitted=p.data.items.flatMap(({item})=>p.data.confirmations[item].omitted.map(({claim,reason})=>`- Item ${item}: “${claim}” — ${reason}`));
    const issues=this.store.db.prepare("SELECT json_extract(data,'$.issue') AS issue FROM events WHERE subject=? AND type='curation_issue' ORDER BY seq").all(t.id).map(r=>String(r.issue));
    const text=[completion,lines.join('\n'),...(omitted.length?[`Claims not saved:\n${omitted.join('\n')}`]:[]),
      ...(issues.length?[`Editorial observations retained: ${issues.join(', ')}.`]:[])].join('\n\n');
    p.data.reply={text,at:this.core.now(),task:t.id,outcome};p.state='replied';this.store.put(p);
    this.core.event(t.memoir,t.actor,'memoir',t.id,'reply',{batch:p.id,text,outcome});
  }
}
