import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {taskStopPlan} from './task-stop-state.ts';
import {EMERGENCY_HALT_FILE} from './availability.ts';
import {resolveJson,storedRow} from './content.ts';
import {digest,fail} from './store.ts';
import {subscriptionAuthOverload} from './provider-retry.ts';
import {operationalHolds} from './operational-holds.ts';
import {hasSettledModelError} from './durable-files.ts';

export function overloadRetryPlan(db:DatabaseSync,directory:string,incident:string){
  const record=(kind:string,id:string)=>{const raw=db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind,id);return raw&&storedRow(db,raw);};
  const i=record('incident',incident);
  if(!i||i.state!=='active'||i.actor!=='host'||i.data.origin!=='inference'||i.data.code!=='inference_attention'||
     i.data.scope!=='memoir'||i.data.availability!=='processing_paused'||!i.parent||i.parent!==i.data.task||!i.data.run)fail('overload_retry_scope');
  const task=i.parent,base=taskStopPlan(db,task),blockers=[...base.blockers];
  const t=record('task',task)!,run=record('runner',i.data.run),pause=t.data.processingPause;
  const batch=base.requests[0];
  if(t.memoir!==i.memoir||base.requests.length!==1||batch?.state!=='pending'||batch.task!==task||batch.reply||batch.executionFailure||
     pause?.next!=='administrator_review'||pause.task!==task||pause.run!==run?.id||pause.reason!=='inference_attention'||
     !run||run.parent!==task||run.state!=='paused'||run.data.durable?.format!=='pi-durable-1.2.0'||run.data.providerRetry||
     run.data.providerBackoff||run.data.pauseReason!=='inference_attention')blockers.push('overload_retry_state');
  const events=db.prepare(`SELECT type,data,refs FROM events WHERE subject=? AND type IN
    ('model_request','model_message','tool_call','tool_result','inference_failure') ORDER BY seq DESC LIMIT 2`).all(task);
  const [failure,message]=events.map(r=>resolveJson(db,r));
  const call=run?.id+':'+run?.data.calls,usage=record('usage','usage:'+task+':'+call);
  if(events.map(e=>e.type).join()!=='inference_failure,model_message'||failure?.call!==call||failure.notDispatched!==false||
     failure.code!==null||failure.toolDispatches!==0||failure.recoveryExhausted||!Array.isArray(failure.facts)||
     failure.facts.map((f:{type:string})=>f.type).join()!=='subscription_route,transport_invoked,http_response'||
     JSON.stringify(failure)!==JSON.stringify(run?.data.inferenceAttention)||JSON.stringify(failure)!==JSON.stringify(run?.data.inferenceFailure)||
     !subscriptionAuthOverload(message,failure.facts)||usage?.state!=='known'||usage.data.amount!==0||
     usage.data.allocation?.basis!=='failed-subscription-zero-v1')blockers.push('overload_retry_attempt');
  if(operationalHolds(db).length||existsSync(join(directory,EMERGENCY_HALT_FILE))||
     db.prepare("SELECT 1 FROM records WHERE kind='incident' AND state='active' AND id<>? LIMIT 1").get(incident))blockers.push('overload_retry_other_hold');
  if(!blockers.length&&!hasSettledModelError(directory,run!.id))blockers.push('overload_retry_conversation');
  const review=digest(JSON.stringify({base:base.review,i,events,usage,blockers}));
  return {incident,task,run:i.data.run as string,call,batch:batch?.id,review,eligible:!blockers.length,blockers};
}
