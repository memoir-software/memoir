/** Non-AI work owned by LocalProcessing. Only indexed admitted queue rows are
 * visited; retained developer history is never harvested or backfilled. */
import {Store,digest,type RecordRow} from './store.ts';
import type {FeedbackDelivery} from './feedback-delivery.ts';
import {feedbackConfiguration,githubFeedbackTransport,type FeedbackConfiguration,type FeedbackTransport} from './feedback-transport.ts';
export const feedbackDispatchLimits={batch:10,retryMs:60_000,maxPreflightFailures:3};
type Delivery=RecordRow<FeedbackDelivery>;
export function matchingFeedbackIssue(value:any,repository:string,r:Delivery):{number:number;url:string}|undefined {
 const p=r.data.payload;
 if(!p||!value||value.pull_request||!Number.isSafeInteger(value.number)||value.number<1||
  value.title!==p.title||typeof value.body!=='string'||!value.body.endsWith(`<!-- memoir-feedback:${r.parent} -->\n`)||
  digest(value.body)!==p.sha256||typeof value.html_url!=='string'||value.html_url.toLowerCase()!==`https://github.com/${repository}/issues/${value.number}`)return;
 return {number:value.number,url:value.html_url};
}
export class FeedbackDispatch {
 private readonly store:Store;private readonly now:()=>number;
 private readonly configuration:FeedbackConfiguration;
 private readonly transport:FeedbackTransport;
 private active?:Promise<void>;private requested=false;private stopped=false;
 private timer?:ReturnType<typeof setTimeout>;private readonly abort=new AbortController();
 private recoveryCursor=0;private recoveryComplete=false;
 readonly metrics={passes:0,creates:0,lookups:0};
 constructor(store:Store,configuration:FeedbackConfiguration,transport?:FeedbackTransport,now=Date.now){
  this.store=store;this.now=now;
  this.configuration=feedbackConfiguration(configuration);this.transport=transport??githubFeedbackTransport();
 }
 /** Coalesce triggers, including own-connection admissions. No callback holds
  * a SQLite reservation over an await. Unknown effects never enter pending. */
 wake():Promise<void>{
  if(this.stopped)return Promise.resolve();this.requested=true;
  if(!this.active)this.active=this.run().finally(()=>{
   this.active=undefined;
   // A wake can land after run resolves but before this cleanup microtask.
   // Chain that committed work rather than dropping its requested flag.
   if(this.requested&&!this.stopped)return this.wake();
  });
  return this.active;
 }
 private async run(){
  while(this.requested&&!this.stopped){
   this.requested=false;this.metrics.passes++;
   if(this.timer){clearTimeout(this.timer);this.timer=undefined;}
   // One pass over unresolved rows at activation; later activity does not poll
   // them. A restart or explicit operator restart can check them again.
   if(!this.recoveryComplete){
    const rows=this.store.db.prepare(`SELECT rowid AS cursor,* FROM records INDEXED BY records_feedback_unresolved
     WHERE kind='feedback-delivery' AND state IN ('attempting','uncertain') AND rowid>? ORDER BY rowid LIMIT ?`).all(this.recoveryCursor,feedbackDispatchLimits.batch);
    for(const raw of rows){if(this.stopped)break;this.recoveryCursor=Number(raw.cursor);await this.reconcile(this.store.record<FeedbackDelivery>(raw));}
    this.recoveryComplete=rows.length<feedbackDispatchLimits.batch;
    if(!this.recoveryComplete)this.requested=true;
   }
   const due=this.store.db.prepare(`SELECT * FROM records INDEXED BY records_feedback_pending
    WHERE kind='feedback-delivery' AND state='pending' AND coalesce(json_extract(data,'$.nextAttemptAt'),0)<=?
    ORDER BY coalesce(json_extract(data,'$.nextAttemptAt'),0),id LIMIT ?`).all(this.now(),feedbackDispatchLimits.batch);
   for(const raw of due){if(this.stopped)break;await this.deliver(this.store.record<FeedbackDelivery>(raw));}
   if(due.length===feedbackDispatchLimits.batch)this.requested=true;
   if(this.requested&&!this.stopped)await new Promise<void>(resolve=>setImmediate(resolve));
  }
  if(!this.stopped){
   const due=this.store.db.prepare(`SELECT coalesce(json_extract(data,'$.nextAttemptAt'),0) AS due FROM records INDEXED BY records_feedback_pending
    WHERE kind='feedback-delivery' AND state='pending' ORDER BY coalesce(json_extract(data,'$.nextAttemptAt'),0),id LIMIT 1`).get();
   if(due)this.timer=setTimeout(()=>{this.timer=undefined;void this.wake().catch(()=>{});},Math.max(1,Number(due.due)-this.now()));
  }
 }
 private valid(r:Delivery){const p=r.data.payload;return !!p&&p.title===`[Feedback intake] ${r.parent}`&&p.body.endsWith(`<!-- memoir-feedback:${r.parent} -->\n`)&&digest(p.body)===p.sha256;}
 private async deliver(old:Delivery){
  const r=this.store.transaction(()=>{
   const current=this.store.get<FeedbackDelivery>(old.id);if(current?.state!=='pending')return;
   if(!this.valid(current)){current.state='blocked';current.data.reason='payload_invalid';this.store.put(current);return;}
   current.state='attempting';current.data.repository??=this.configuration.repository;
   current.data.attemptedAt=new Date(this.now()).toISOString();delete current.data.nextAttemptAt;
   this.store.put(current);return current;
  });
  if(!r)return;
  // Even the read-only preflight follows a durable claim. A crash here is
  // conservatively uncertain; a known preflight failure proves no POST ran.
  let allowed=false;
  try{allowed=await this.transport.privateRepository(r.data.repository!,this.abort.signal);}catch{}
  if(!allowed||this.stopped){
   r.data.preflightFailures=(r.data.preflightFailures??0)+1;r.data.reason='repository_unavailable';
   r.state=r.data.preflightFailures>=feedbackDispatchLimits.maxPreflightFailures?'blocked':'pending';
   if(r.state==='pending')r.data.nextAttemptAt=this.now()+feedbackDispatchLimits.retryMs*2**(r.data.preflightFailures-1);
   this.store.put(r);return;
  }
  r.data.attempts++;this.store.put(r); // Persist possible create before request.
  try{
   this.metrics.creates++;const remote=await this.transport.create(r.data.repository!,r.data.payload!,this.abort.signal);
   const receipt=matchingFeedbackIssue(remote,r.data.repository!,r);
   if(!receipt)throw Error('unknown_response');
   r.state='delivered';r.data.receipt={...receipt,at:new Date(this.now()).toISOString()};delete r.data.reason;this.store.put(r);
  }catch{
   // Includes failure persisting a successful receipt. Never convert to pending.
   r.state='uncertain';r.data.reason='remote_effect_unknown';this.store.put(r);
  }
 }
 private async reconcile(r:Delivery){
  if(r.state==='attempting'){r.state='uncertain';r.data.reason='interrupted';}
  r.data.repository??=this.configuration.repository;
  this.store.put(r); // Pin the restore/recovery lookup destination before request.
  try{
   if(!this.valid(r))throw Error('invalid_payload');
   this.metrics.lookups++;const values=await this.transport.lookup(r.data.repository,r.parent,this.abort.signal);
   const matched=values.map(v=>matchingFeedbackIssue(v,r.data.repository!,r)).filter(v=>!!v);
   // More than one candidate (even an edited one) may be a duplicate; do not
   // hide that ambiguity by selecting the first exact match.
   if(values.length===1&&matched.length===1){r.state='delivered';r.data.receipt={...matched[0]!,at:new Date(this.now()).toISOString()};delete r.data.reason;}
   else r.data.reason=values.length?'lookup_ambiguous':'lookup_no_match';
  }catch{r.data.reason='lookup_unavailable';}
  r.data.reconciledAt=new Date(this.now()).toISOString();this.store.put(r);
 }
 stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);this.timer=undefined;this.abort.abort();}
 async idle(){while(this.active)await this.active;}
}
