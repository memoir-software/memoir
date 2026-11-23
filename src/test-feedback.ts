import type {Engine,Context} from './engine/core.ts';
import {digest,fail,id,row,type RecordRow} from './store.ts';
import {feedbackDeliveryRecord,type SubmittedFeedback} from './feedback-delivery.ts';
import {isReleaseCommit,release} from './release.ts';

/** Explicit host opt-in. A multi-memoir native context shares one obligation. */
export function enrollDogfood(e:Engine,session:string,context=`internal:${session}`){
 const s=e.store.get<Context>(session);if(s?.kind!=='session')fail('unavailable');
 const key=`dogfood:${digest(context)}`;
 e.store.transaction(()=>{
  if(!e.feedbackStore.get(key))e.feedbackStore.put(row('dogfood-context',key,'',{role:s.data.role,started:e.now(),closed:null,...(context.startsWith('internal:')?{host:'internal'}:{})},'','','open'));
  e.feedbackStore.put(row('dogfood-session',`dogfood-session:${session}`,'',{context:key},'',session));
 });
 if(e.store.unit)e.store.put(row('unit-dogfood',`unit-dogfood:${session}`,s.memoir,{}));
 return key;
}
/** The host's self-reported client identity (an HTTP User-Agent), kept on an
 * outside test context for the developers only; the first startup's value stays. */
export function recordDogfoodHost(e:Engine,context:string,host:string|undefined){
 const clean=(host??'').replace(/[^\x20-\x7e]+/g,' ').replace(/ +/g,' ').trim().slice(0,120).trim();
 const record=e.feedbackStore.get(`dogfood:${digest(context)}`);
 if(!clean||record?.kind!=='dogfood-context'||record.data.host)return;
 record.data.host=clean;e.feedbackStore.put(record);
}
export function dogfoodStatus(e:Engine,session:string){
 if(e.store.unit&&!e.store.get(`unit-dogfood:${session}`))return {enabled:false,reflected:false};
 const link=e.feedbackStore.get(`dogfood-session:${session}`),context=link?e.feedbackStore.get(link.data.context):undefined;
 if(!context)return {enabled:false,reflected:false};
 return {enabled:true,context:context.id,status:context.state,reflected:finalTestFeedback(e,session).length>0};
}
export function closeDogfood(e:Engine,session:string,completed:boolean|'stop_observed'){
 if(e.store.unit&&!e.store.get(`unit-dogfood:${session}`))return;
 const link=e.feedbackStore.get(`dogfood-session:${session}`),context=link?e.feedbackStore.get(link.data.context):undefined;
 if(!context)return;
 if(completed&&!finalTestFeedback(e,session).length)fail('test_final_reflection_missing');
 e.store.transaction(()=>{context.state=completed==='stop_observed'?'stop_observed':completed?'completed':'interrupted';context.data.closed=e.now();e.feedbackStore.put(context);});
}
/** Retain one feedback text, a context's reflection sent through its unsent items,
 * for the instance developers. Only deliberately submitted text enters shared
 * storage, with its sender's account and memoir IDs in its data, never its
 * columns, so no per-memoir selection carries it. */
export function recordFeedback(e:Engine,session:RecordRow<Context>,text:string,submission?:{key:string;at:string;intakeRelease?:string}) {
 return e.store.transaction(()=>{
 const status=dogfoodStatus(e,session.id);if(!status.enabled)fail('dogfood_not_enabled');
 const feedback=submission?'feedback_'+digest(JSON.stringify([session.memoir,session.id,submission.key])).slice(0,32):id('feedback');
 const host=e.feedbackStore.get(status.context!)?.data.host;
 const submitted:SubmittedFeedback={text,at:submission?.at??e.now(),role:session.data.role,account:session.actor,memoir:session.memoir,...(host?{host}:{})};
 e.feedbackStore.transaction(()=>{
  const prior=e.feedbackStore.get(feedback);
  if(prior){
    // A cross-store replay preserves the original observation of the build.
    const {intakeRelease:_,...original}=prior.data;
    if(JSON.stringify(original)!==JSON.stringify(submitted))fail('feedback_operation_reused');
    return;
  }
  const intakeRelease=submission?submission.intakeRelease:release;
  const retained=isReleaseCommit(intakeRelease)?{...submitted,intakeRelease}:submitted;
  e.feedbackStore.put(row('developer-feedback',feedback,'',retained,'',status.context!,'shared'));
  e.feedbackStore.put(feedbackDeliveryRecord(feedback,submitted));
 });
 e.store.event(session.memoir,session.actor,['report'].includes(session.data.role)?'memoir':'private',session.data.task??session.id,'test_feedback',
   {id:feedback,session:session.id,role:session.data.role,text},e.now());
 return {feedback,status:'retained',audience:'instance_developers'};
 });
}
export function finalTestFeedback(e:Engine,session:string) {
 if(e.store.unit&&!e.store.get(`unit-dogfood:${session}`))return [];
 const link=e.feedbackStore.get(`dogfood-session:${session}`);if(!link)return [];
 return e.feedbackStore.list('developer-feedback',{parent:link.data.context}).map(r=>({id:r.id,...r.data}));
}
