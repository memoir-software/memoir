/** The memoir editor: eligibility, launch, its message intake,
 * exploration and direct editorial work. */
import {topology} from '../browsing.ts';
import {maintenanceBlocker} from '../maintenance-wait.ts';
import {readership} from '../readership.ts';
import {pageUsage,usageWindow} from '../usage.ts';
import {editorActivity,type ActivityOptions} from '../editor-inspection.ts';
import {Store,row,fail,type RecordRow} from '../store.ts';
import {proseLength,type Page} from '../pages.ts';
import {type Engine,type Context,type Task,type EditorCycle,type EditorWork,nonempty} from './core.ts';
/** The most entries one `editor_inbox` page lists, by count and by size
 * (Editor: Incoming Information). */
export const inboxPage={count:50,bytes:32000};
/** Prose above this starts size work on a page (Reading: size trigger). */
const sizeTrigger=8000;
/** One assigned message preview; opening it separately records delivery. */
export type InboxEntry={id:string;pages:string[];kind:string;line:string;replyRequired:boolean;status:string;opened:boolean};
/** A message's identifying line: its first sentence, cut short. */
const firstLine=(text:string)=>{const first=[...new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)][0]?.segment.trim()??'';return first.length>160?`${first.slice(0,159)}…`:first;};
export class Editor {
  readonly core:Engine;
  readonly store:Store;
  constructor(core:Engine){this.core=core;this.store=core.store;}
  /** The editor's tools serve the background editor in its task, and the
   * owner's interactive context on its own ordinary memoir, which has no task
   * (Editor: The owner acting as editor). Anyone else is refused. */
  authority(s:RecordRow<Context>):{memoir:string;task:RecordRow<Task>|null} {
    if(s.data.role==='editor')return {memoir:this.core.budgetMemoir(s.memoir),task:this.core.tasks.owned(s)};
    if(s.data.role!=='external')fail('unavailable');
    if(this.core.memoir(s.memoir).data.kind!=='ordinary'||this.core.designatedOwner(s.memoir).id!==s.actor)fail('owner_required');
    return {memoir:s.memoir,task:null};
  }
  /** Assigned intake and message delivery belong to an editor task. */
  private bound(s:RecordRow<Context>) {
    const {task}=this.authority(s);if(!task)fail('editor_task_required');return task;
  }
  private session(token:string) {const s=this.core.session(token);this.core.ready(s);return s;}
  /** The memoir an editor's unsent items address: its ordinary memoir, or
   * its private editor memory as far as the credential reaches. */
  destination(token:string,memoir:string) {return this.target(this.core.session(token),memoir);}
  /** The memoir an editor tool targets: the ordinary memoir, or its
   * private editor memory, as far as the credential reaches. Any other memoir
   * is refused as an unknown one is. */
  private target(s:RecordRow<Context>,target?:string) {
    const {memoir}=this.authority(s);if(target===undefined||target===memoir)return memoir;
    if(target!==this.core.memoir(memoir).data.editor||!this.core.allowed(s,target))fail('unavailable');
    return target;
  }
  /** Whether this context's editor authority reaches that memoir. */
  reaches(s:RecordRow<Context>,memoir:string) {
    try{const {memoir:own}=this.authority(s),home=this.core.memoir(own);
      return memoir===own||memoir===home.data.editor&&this.core.allowed(s,memoir);}
    catch{return false;}
  }
  started(t:RecordRow<Task>):boolean {
    let parent=t.parent;
    while(parent){const p=this.core.record<Task>(parent,'task');if(p.data.role==='editor')return true;parent=p.parent;}
    return false;
  }
  /** Preview assigned messages without granting delivery credit. */
  inbox(token:string,{after,limit=inboxPage.count}:{after?:string;limit?:number}={}) {
    const s=this.session(token),task=this.bound(s),cycle=this.core.record<EditorCycle>(`cycle:${task.id}`,'editor-cycle');
    const ordered=cycle.data.incoming.map(id=>this.core.record(id,'message'));
    const start=after===undefined?0:ordered.findIndex(m=>m.id===after)+1;if(after!==undefined&&!start)fail('unavailable');
    const pages=(m:RecordRow)=>(m.data.pages??[]).map((p:{name?:string;page:string})=>p.name??p.page);
    const listed:{message:RecordRow;entry:InboxEntry}[]=[];let bytes=0;
    for(const m of ordered.slice(start,start+limit)){
      const entry:InboxEntry={id:m.id,kind:m.data.kind,line:firstLine(m.data.information),pages:pages(m),replyRequired:m.data.replyRequired===true,status:m.state,opened:cycle.data.delivered.includes(m.id)};
      bytes+=Buffer.byteLength(JSON.stringify(entry));
      if(listed.length&&bytes>inboxPage.bytes)break;
      listed.push({message:m,entry});
    }
    return {messages:listed.map(l=>l.entry),next:start+listed.length<ordered.length?listed.at(-1)!.message.id:null};
  }
  /** The background editor's pending messages, read-only: viewing delivers
   * nothing to a cycle. Visits pending messages, never event history. */
  pending(token:string) {
    const s=this.session(token),{memoir}=this.authority(s);
    return this.store.list('message',{memoir,state:'pending'}).filter(m=>m.data.recipient===`editor:${memoir}`)
      .map(m=>({id:m.id,kind:m.data.kind,sender:m.data.sender,information:m.data.information,task:m.data.task,replyRequired:m.data.replyRequired}));
  }
  /** Qualified, unclaimed conditions only. Reading an idle queue has no effects. */
  candidates(memoir:string):EditorWork[] {
    const home=this.core.memoir(memoir);if(home.data.kind!=='ordinary')return [];
    const scopes=[memoir,home.data.editor as string];
    const active=scopes.flatMap(scope=>this.store.db.prepare("SELECT id FROM records INDEXED BY records_unfinished_tasks WHERE kind='task' AND memoir=? AND state NOT IN ('finished','failed','stopped')").all(scope));
    const claimed=new Set(active.flatMap(t=>{const w=this.store.get<EditorCycle>(`cycle:${t.id}`)?.data.editorWork;return w?[w.id]:[];}));
    const result:EditorWork[]=[];
    for(const m of this.store.list('message',{memoir,state:'pending'}))if(m.data.recipient===`editor:${memoir}`&&!m.data.claim&&m.data.kind==='message')result.push({id:m.id,kind:'message'});
    for(const scope of scopes){
      const groups=new Map<string,string[]>();
      for(const issue of this.store.list('curation-issue',{memoir:scope,state:'pending'}))if(!issue.data.claim){const ids=groups.get(issue.parent)??[];ids.push(issue.id);groups.set(issue.parent,ids);}
      for(const [page,issues] of groups)if(issues.length>=3)result.push({id:`issues:${page}`,memoir:scope,kind:'issues',page,issues});
      for(const m of this.store.list('maintenance',{memoir:scope,state:'pending'}))if(['size','rules'].includes(m.data.reason)&&!m.data.editorTask&&this.store.get(m.data.page)?.state==='active')result.push({id:m.id,memoir:scope,kind:m.data.reason,page:m.data.page,...(m.data.reason==='size'?{maximum:4000}:{fingerprint:m.data.fingerprint})});
    }
    // A different condition may own the page protection without claiming its
    // size trigger. Keep that trigger pending until the protection is released.
    return result.filter(w=>!claimed.has(w.id)&&(w.kind!=='size'||!maintenanceBlocker(this.store,w.page!)));
  }
  eligibility(memoir:string):{eligible:boolean;reason:string} {
    if(this.core.memoir(memoir).data.kind!=='ordinary')fail('ordinary_memoir_required');
    if(this.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get())return {eligible:false,reason:'integrity_halt'};
    if(this.store.list('incident',{memoir,state:'active'}).length)return {eligible:false,reason:'serious_alarm'};
    return this.candidates(memoir).length?{eligible:true,reason:'activity'}:{eligible:false,reason:'no_qualifying_activity'};
  }
  launch(memoir:string,input:{required?:string[];trigger?:string},key:string) {
    const prior=this.store.receipt('editor-dispatcher',key),args=['editor',memoir,input];
    if(prior){if(prior.input!==JSON.stringify(args))fail('operation_key_reused');return prior.output as {task:string;status:string};}
    const eligible=this.eligibility(memoir);if(!eligible.eligible)return {task:null,status:eligible.reason};
    return this.store.effect('editor-dispatcher',key,args,()=>{
      if(!this.eligibility(memoir).eligible)fail('editor_ineligible');
      const work=this.candidates(memoir).find(w=>!input.trigger||w.id===input.trigger);if(!work)fail('editor_ineligible');
      const home=this.core.memoir(memoir),target=work.memoir??memoir,account=`editor:${memoir}`;
      if(!this.store.get(account))this.store.put(row('account',account,memoir,{name:'editor',owner:false}));
      const launched=this.core.tasks.create(account,target,{assignment:'Investigate your assigned editorial condition, using shared editor memory and retained evidence. Decide what helps readers, edit directly, preserve supported meaning and record useful conclusions for future tasks. No delegated structural writer.',role:'editor',required:[home.data.index,this.core.memoir(home.data.editor).data.index,...(input.required??[])]},'simulation');
      const task=this.core.record<Task>(launched.task,'task');this.store.put(task);
      this.store.put(row('reorganization',`reorganization:${task.id}`,target,{checks:null},account,task.id));
      // Auxiliary notices accompany useful work; they never wake an idle memoir.
      const messages=target===memoir?this.store.list('message',{memoir,state:'pending'}).filter(m=>m.data.recipient===account&&!m.data.claim&&(m.id===work.id||['developer-notice','lifecycle'].includes(m.data.kind))):[];
      for(const m of messages){m.data.claim=task.id;this.store.put(m);}
      for(const issue of work.issues??[]){const r=this.core.record(issue,'curation-issue');r.data.claim=task.id;this.store.put(r);}
      if(work.kind==='size'||work.kind==='rules'){const r=this.core.record(work.id,'maintenance');r.data.editorTask=task.id;r.actor=task.id;this.store.put(r);}
      const cutoffSeq=Number(this.store.db.prepare('SELECT coalesce(max(seq),0) AS seq FROM events').get()!.seq);
      this.store.put(row<EditorCycle>('editor-cycle',`cycle:${task.id}`,target,{incoming:messages.map(m=>m.id),delivered:[],from:home.data.created??task.data.created,cutoff:task.data.created,fromSeq:0,cutoffSeq,maintenance:work.kind==='size'||work.kind==='rules'?[work.id]:[],editorWork:work},account,task.id));
      this.store.put(row('editor-state',`editor-state:${memoir}`,memoir,{task:task.id}));
      return launched;
    });
  }
  attention(token:string) {
    const s=this.session(token),task=this.bound(s),cycle=this.core.record<EditorCycle>(`cycle:${task.id}`,'editor-cycle');
    return {work:cycle.data.editorWork??null,sizeTarget:this.sizeTarget(cycle.data.editorWork)};
  }
  consider(token:string,text:string,key:string) {
    const s=this.session(token),task=this.bound(s);
    return this.store.effect(s.id,key,['editor_consider',text],()=>{
      nonempty(text);const cycle=this.core.record<EditorCycle>(`cycle:${task.id}`,'editor-cycle'),work=cycle.data.editorWork;
      if(!work)fail('unavailable');
      if(work.kind==='message'&&!cycle.data.delivered.includes(work.id))fail('editor_message_unread');
      if(work.page)this.core.requirePublishedRead(s,work.page!,this.core.preparation(s,work.page!));
      const issues=work.issues??[],reads=[];
      let end=issues.length;
      for(let i=0;i<end;i++){
        const r=this.core.record(issues[i],'curation-issue');
        if(r.data.claim!==task.id)fail('editor_claim');
        const read=this.core.batches.issueReadNeeded(s,r);
        if(read){
          // A report change can invalidate several issues together. Bound
          // both the extra renderings under the write lock and the reply.
          if(!reads.length)end=Math.min(end,i+8);
          reads.push(read);
        }
        if(reads.length)continue;
        r.state='considered';r.data.considered={task:task.id,at:this.core.now()};this.store.put(r);
      }
      if(reads.length)fail('editor_issue_unread',{
        issue:reads[0].arguments.issue,operation:'curation_issue_read',reads,unchecked:issues.length-end,alreadyConsidered:!!work.considered,
        message:'No new judgment was saved. '+(work.considered?'Your task already recorded one. No further judgment is required. ':'')+
          (reads.some(r=>r.reason==='changed')?'An issue or its evidence changed. Restart changed reads without a version. ':'')+
          'Before recording a judgment, pass the arguments in each entry of reads to curation_issue_read. Read each record until complete is true, then reassess.'+
          (end<issues.length?' Memoir has yet to check the remaining issues.':'')
      });
      work.considered=true;this.store.put(cycle);
      this.core.event(s.memoir,s.actor,'private',task.id,'editor_considered',{work:work.id,text});
      return {considered:true,...(work.kind==='size'?{requiredMaximum:work.maximum,conditionSatisfied:this.sizeSatisfied(work)}:{})};
    });
  }
  /** Show the finish check against published prose, never an uncommitted draft.
   * Only the task's own reduction survives growth by another writer. */
  private sizeTarget(work?:EditorWork,page?:string) {
    if(work?.kind!=='size'||!work.page||(page!==undefined&&work.page!==page))return;
    const target=this.store.get<Page>(work.page),publishedProse=target?.state==='active'?proseLength(target.data.body):undefined;
    return {maximum:work.maximum,conditionSatisfied:this.sizeSatisfied(work),
      ...(target?.state==='retired'?{retired:true}:{publishedProse}),
      ...(work.reduced?{reducedIn:work.reduced.publication}:{}),
      ...(work.reduced&&publishedProse!==undefined&&publishedProse>work.maximum!?
        {note:'Your reduction still counts. Later additions alone require no further edit in this task.'}:{})};
  }
  publishedSize(task:string,page?:string) {return this.sizeTarget(this.store.get<EditorCycle>(`cycle:${task}`)?.data.editorWork,page);}
  private withinMaximum(work:EditorWork,maximum=work.maximum!) {const p=this.store.get<Page>(work.page!);return p?.state==='retired'||!!p&&proseLength(p.data.body)<=maximum;}
  /** A size task meets its requirement once its own publication leaves the
   * target within the maximum (Reorganization: meaningful size reduction).
   * What any writer adds afterwards, including the memory save its closing
   * requires, uses the room that reduction made and reopens nothing. A later
   * publication of its own that leaves the target above the maximum
   * withdraws it. */
  recordReduction(task:string,publication:string,pages:string[]) {
    const cycle=this.store.get<EditorCycle>(`cycle:${task}`),work=cycle?.data.editorWork;
    if(!cycle||work?.kind!=='size'||!work.page||!pages.includes(work.page))return;
    if(this.withinMaximum(work))work.reduced={publication,at:this.core.now()};else delete work.reduced;
    this.store.put(cycle);
  }
  sizeSatisfied(work:EditorWork) {return !!work.reduced||this.withinMaximum(work);}
  finishCheck(task:RecordRow<Task>,outcome:string) {
    const work=this.store.get<EditorCycle>(`cycle:${task.id}`)?.data.editorWork;
    if(work?.kind==='size'&&outcome==='success'&&!this.sizeSatisfied(work))fail('reorganization_target_size',{page:work.page,maximum:work.maximum});
  }
  release(task:RecordRow<Task>) {
    const work=this.store.get<EditorCycle>(`cycle:${task.id}`)?.data.editorWork;if(!work)return;
    for(const issue of work.issues??[]){const r=this.core.record(issue,'curation-issue');if(r.data.claim===task.id){delete r.data.claim;this.store.put(r);}}
    if(work.kind==='size'||work.kind==='rules'){
      const r=this.core.record(work.id,'maintenance');delete r.data.editorTask;r.actor='';
      if(this.store.get(work.page!)?.state==='retired'){r.state='retired';this.store.put(r);return;}
      // Growth past the trigger after a met reduction is new size work on the same record.
      r.state=(work.kind==='size'?this.withinMaximum(work)||!!work.reduced&&this.withinMaximum(work,sizeTrigger):work.considered&&work.fingerprint===r.data.fingerprint)?'finished':'pending';this.store.put(r);
    }
  }
  opening(task:string) {
    const t=this.core.record<Task>(task,'task'),m=this.core.memoir(this.core.budgetMemoir(t.memoir)),cycle=this.core.record<EditorCycle>(`cycle:${task}`,'editor-cycle');
    return {scope:'current_editor_task' as const,task,incomingCount:cycle.data.incoming.length,remainingMessages:cycle.data.incoming.filter(id=>!cycle.data.delivered.includes(id)).length,
      activity:{from:cycle.data.from,cutoff:cycle.data.cutoff},
      ...this.memories(t.memoir,m.data),
      pendingChildResults:this.store.list('child-result',{parent:task,state:'pending'}).map(r=>r.data.child)};
  }
  /** Where private editor memory's index lives, as the editor task names
   * memoirs and pages (#742). */
  private memories(memoir:string,data:Record<string,unknown>) {
    const at=(id:unknown)=>{const index=this.core.memoir(id as string).data.index;return {memoir:this.core.memoirLabel(memoir,id as string),index:this.core.pageSpelling(memoir,index)};};
    return {editorMemory:at(data.editor)};
  }
  /** The owner's view: where editor memory lives, the background editor's
   * state and the memoir's funds. */
  overview(token:string) {
    const s=this.session(token),{memoir}=this.authority(s),home=this.core.memoir(memoir),state=this.store.get(`editor-state:${memoir}`);
    return {editorMemory:{memoir:home.data.editor,index:this.core.memoir(home.data.editor).data.index},
      backgroundEditor:state?{task:state.data.task,status:this.core.record(state.data.task,'task').state}:null,eligibility:this.eligibility(memoir),funding:this.core.funding.budgetAvailable(memoir)};
  }
  /** Inspection is not refused because a required page changed after this
   * context read it, as when the task's own memory save revises an index:
   * it names those pages as the first closing step. A required page never
   * read here still refuses; hand off and finish keep the gate. */
  status(token:string) {
    const s=this.core.session(token);let reread:Record<string,unknown>|undefined;
    try{this.core.ready(s);}catch(error:any){
      let detail:any;try{detail=JSON.parse(error.message);}catch{}
      if(error.code!=='task_preparation'||!Array.isArray(detail?.missing)||!detail.missing.every((p:{changed?:boolean})=>p.changed))throw error;
      reread={step:'Required pages changed after you read them. Read each again, starting with nextRead, before other task work; hand off and finish need them current.',operation:'read',count:detail.missing.length,pages:detail.missing,nextRead:detail.nextRead};
    }
    const t=this.bound(s),closing=this.core.tasks.closingSteps(s);
    return this.statusResult(s,t,reread?[reread,...(closing??[])]:closing);
  }
  private statusResult(s:RecordRow<Context>,t:RecordRow<Task>,closing:unknown) {
    return {...this.opening(t.id),sizeTarget:this.publishedSize(t.id),funding:{...this.core.funding.budgetAvailable(s.memoir),accountingBasis:t.data.accountingBasis??'legacy-configured-units',...(t.data.accountingBasis==='api-equivalent-usd-v1'?{unit:'microdollars',microdollarsPerUSD:1_000_000,priceReference:'Standard API-equivalent'}:{}),spent:t.data.spent},children:this.store.list<Task>('task',{parent:t.id}).map(c=>({task:c.id,role:c.data.role,memoir:this.core.memoirLabel(s.memoir,c.memoir),state:c.state,outcome:c.data.outcome})),closing:closing as ReturnType<Engine['tasks']['closingSteps']>};
  }
  /** One message of this task's fixed intake in full, with any original
   * report; opening records its delivery to an actual editor context. */
  read(token:string,message:string) {
    const s=this.session(token),t=this.bound(s),cycle=this.core.record<EditorCycle>(`cycle:${t.id}`,'editor-cycle');
    const m=this.store.get(message);
    if(m?.kind!=='message'||m.data.recipient!==s.actor)fail('unavailable');
    // A later arrival waits for another task.
    if(!cycle.data.incoming.includes(message))fail('outside_editor_cutoff');
    const full={id:m.id,status:m.state,...m.data};
    this.store.transaction(()=>this.present(s,t,cycle,m,full));
    return full;
  }
  /** Records what an actual editor context was shown of an assigned message. */
  private present(s:RecordRow<Context>,t:RecordRow<Task>,cycle:RecordRow<EditorCycle>,m:RecordRow,shown:object) {
    if(!cycle.data.delivered.includes(m.id)){cycle.data.delivered.push(m.id);this.store.put(cycle);}
    this.core.event(s.memoir,s.actor,'private',t.id,'editor_message_delivered',{session:s.id,request:m.id,message:shown});
  }
  /** Concludes an assigned auxiliary notice with the
   * handling the editor chose. It is a retained conclusion, not a message:
   * answering a person is a message of the editor's own. */
  conclude(token:string,message:string,text:string,key:string) {
    const s=this.session(token),t=this.bound(s);
    return this.store.effect(s.id,key,['conclude',message,text],()=>{
      nonempty(text);const m=this.core.record(message,'message'),cycle=this.core.record<EditorCycle>(`cycle:${t.id}`,'editor-cycle');
      if(m.data.claim!==t.id||m.data.recipient!==s.actor||m.state!=='pending'||m.data.replyRequired!==true)fail('unavailable');
      if(!cycle.data.delivered.includes(message))fail('editor_message_unread');
      m.data.reply={text,at:this.core.now(),task:t.id};m.state='replied';this.store.put(m);
      this.core.event(s.memoir,s.actor,'private',t.id,'reply',{original:message,text});
      return {message,status:'concluded'};
    });
  }
  explore(token:string,input:{page?:string;reference?:string;after?:string;limit?:number;days?:number}={}){
    const s=this.session(token),{memoir}=this.authority(s);
    const home=this.core.memoir(memoir),target=input.page??this.core.memoir(s.memoir).data.index,limit=input.limit??20;
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('inspection_limit');
    const p=this.core.record<Page>(target,'page');
    if(p.state!=='active'||!this.core.allowed(s,p.memoir)||![memoir,home.data.editor].includes(p.memoir))fail('unavailable');
    const reference=input.reference??p.id,ref=this.core.record<Page>(reference,'page');
    if(ref.memoir!==p.memoir||ref.state!=='active')fail('unavailable');
    const window=usageWindow(this.core.now(),input.days);
    return this.store.snapshot(()=>{
      const tree=topology(this.store,p.memoir);
      const counts=(id:string)=>({childCount:tree.children.get(id)?.length??0,descendantCount:tree.counts.get(id)??0});
      const children=this.store.db.prepare("SELECT id,json_extract(data,'$.title') AS title FROM records WHERE kind='page' AND state='active' AND memoir=? AND json_extract(data,'$.parent')=? AND id>? ORDER BY id LIMIT ?").all(p.memoir,p.id,input.after??'',limit+1);
      const readers=readership(this.store,p.memoir,[p.id,...children.slice(0,limit).map(r=>String(r.id))],reference,this.core.now());
      const pages=children.slice(0,limit).map(r=>({page:r.id as string,title:r.title,editorialRules:this.core.companions.placement(String(r.id)),...counts(String(r.id)),readership:readers.pages.get(String(r.id)),usage:pageUsage(this.store,r.id as string,window).totals}));
      return {readActivity:readers.activity,readership:readers.pages.get(p.id),target:{page:p.id,title:p.data.title,parent:p.data.parent,memoir:p.memoir,editorialRules:this.core.companions.placement(p.id),...counts(p.id)},window,coverageSince:this.store.db.prepare('SELECT value FROM config WHERE key=?').get(`usage-since:${p.memoir}`)?.value??null,pages,next:children.length>limit?pages.at(-1)!.page:null,scope:'direct_children_own_page_usage',ordering:'page_id',readingCredit:false};
    });
  }
  pageUsage(token:string,page:string,days=30,reference?:string){
    const s=this.session(token),{memoir}=this.authority(s);
    const home=this.core.memoir(memoir),p=this.core.record<Page>(page,'page');
    if(p.state!=='active'||!this.core.allowed(s,p.memoir)||![memoir,home.data.editor].includes(p.memoir))fail('unavailable');
    reference??=this.core.memoir(p.memoir).data.index;
    const ref=this.core.record<Page>(reference!,'page');if(ref.memoir!==p.memoir||ref.state!=='active')fail('unavailable');
    const window=usageWindow(this.core.now(),days);
    return this.store.snapshot(()=>{const readers=readership(this.store,p.memoir,[page],reference!,this.core.now());return {page,window,readActivity:readers.activity,readership:readers.pages.get(page),coverageSince:this.store.db.prepare('SELECT value FROM config WHERE key=?').get(`usage-since:${p.memoir}`)?.value??null,...pageUsage(this.store,page,window),readIntentRecorded:false,scope:'local_current_page'};});
  }
  /** An editor task inspects its fixed opening interval; the owner chooses
   * a window of recent days. */
  activity(token:string,options:ActivityOptions&{days?:number}={}) {
    const s=this.session(token),{memoir,task:t}=this.authority(s);
    const scope=t?{task:t.id,cycle:this.core.record<EditorCycle>(`cycle:${t.id}`,'editor-cycle').data}:{window:usageWindow(this.core.now(),options.days)};
    return this.store.snapshot(()=>editorActivity(this.store,t?.memoir??memoir,scope,options));
  }
}
