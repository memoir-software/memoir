/** Reviewed stream-fault settlement. This authorizes no replay. */
import type {DatabaseSync} from 'node:sqlite';
import {digest,fail} from './store.ts';
import {storedRow,resolveJson} from './content.ts';
import {failurePlan,requireRunnerCessation} from './failure-state.ts';
import {operationalHolds} from './operational-holds.ts';

export function streamFaultPlan(db:DatabaseSync,task:string,incident:string){
  const record=(id:string,kind:string)=>{
    const raw=db.prepare('SELECT * FROM records WHERE id=? AND kind=?').get(id,kind);
    return raw && storedRow(db,raw);
  };
  const t=record(task,'task'),i=record(incident,'incident');
  if(!t||!i)fail('recovery_record_unavailable');
  const base=failurePlan(db,task), blockers:string[]=[];
  const batch=base.requests[0];
  const memoirKind=record(t.memoir,'memoir')?.data.kind;
  const cycle=t.data.role==='editor'?record('cycle:'+task,'editor-cycle'):undefined;
  const editor=memoirKind==='ordinary'&&!batch&&cycle?.state==='active'&&cycle.parent===task&&cycle.memoir===t.memoir;
  const report=t.data.role==='report'&&['ordinary','editor'].includes(memoirKind)&&
    batch?.task===task&&batch.state==='pending'&&!batch.reply&&batch.executionFailure?.state==='fault'&&batch.executionFailure.task===task;
  if(t.parent||t.state!=='fault'||(!editor&&!report))blockers.push('stream_fault_scope');
  if(i.parent!==task||i.memoir!==t.memoir||i.data.task!==task||i.state!=='active'||
     i.data.reason!=='Unrecognized provider failure; administrator investigation required.')blockers.push('stream_fault_incident');
  const holds=operationalHolds(db);
  if(holds.length)blockers.push('stream_fault_host_hold');
  const others=db.prepare("SELECT id FROM records WHERE kind='incident' AND state='active' AND id<>? ORDER BY id").all(incident);
  if(others.length)blockers.push('stream_fault_other_incidents');
  const sessions=db.prepare("SELECT id FROM records WHERE kind='session' AND parent=? AND state='active'").all(task);
  const runRow=db.prepare("SELECT id FROM records WHERE kind='runner' AND parent=? AND state='fault'").get(task);
  const run=base.runners.length===1 && runRow ? record(String(runRow.id),'runner') : undefined;
  if(sessions.length!==1||sessions[0].id!==t.data.activeSession||run?.data.session!==t.data.activeSession||
     run?.state!=='fault'||run.data.task!==task||base.children.length||base.protectedPages.length||t.data.stage||t.data.maintenance||t.data.failure||t.data.completion||t.data.outcome)
    blockers.push('stream_fault_work_changed');
  try{requireRunnerCessation(base.runners);}catch(error){blockers.push((error as {code:string}).code);}
  const events=db.prepare(`SELECT type,data,refs FROM events WHERE subject=? AND type IN
    ('model_input','model_message','tool_call','tool_result','inference_failure','alarm') ORDER BY seq DESC LIMIT 3`).all(task);
  const [alarm,failure,message]=events.map(r=>resolveJson(db,r));
  const facts=failure?.facts;
  // Require the exact ordered request boundary for each supported disposition.
  // Settlement never reissues the generation or its proposed tool.
  const call=run && run.id+':'+run.data.calls;
  const usage=call && record('usage:'+task+':'+call,'usage');
  const types=Array.isArray(facts)?facts.map(f=>f?.type).join():'';
  const opened='subscription_route,transport_invoked,http_response,stream_open';
  const zero=usage?.data.amount===0&&usage.data.allocation?.basis==='failed-subscription-zero-v1';
  const terminated=facts?.[2]?.status===200&&message?.errorMessage==='terminated';
  const legacyReport=report&&types===opened&&zero&&terminated;
  // The client's own request deadline ended the call before any response: the
  // SDK's exact text, with the transport invoked and nothing after it. Releases
  // before the deadline fact recorded a call the host slept through this way.
  const deadlineReport=report&&types==='subscription_route,transport_invoked'&&zero&&message?.errorMessage==='Request timed out.';
  // The editor received a completed, metered response, then its body reset.
  // Preserve that actual charge and return the failed cycle's work normally.
  const completedEditor=editor&&terminated&&types===opened+',terminal,stream_interrupted'&&
    facts[4].event==='response.completed'&&facts[4].usagePresent===true&&
    ['input','output','cacheRead','cacheWrite'].every(k=>Number.isSafeInteger(facts[4].usage?.[k])&&facts[4].usage[k]>=0)&&
    facts[5].code==='ECONNRESET'&&Number.isFinite(usage?.data.amount)&&usage.data.amount>=0;
  if(events.map(e=>e.type).join()!=='alarm,inference_failure,model_message'||alarm?.incident!==incident||
     !call||failure?.call!==call||JSON.stringify(run?.data.inferenceFailure)!==JSON.stringify(failure)||failure.notDispatched!==false||
     failure.code!==null||failure.toolDispatches!==0||!Array.isArray(facts)||
     (!legacyReport&&!deadlineReport&&!completedEditor)||
     message?.role!=='assistant'||message.api!=='openai-responses'||message.stopReason!=='error'||
     usage?.parent!==task||usage.data.call!==call||usage.state!=='known'||
     db.prepare("SELECT 1 FROM records WHERE kind='usage' AND parent=? AND state='unknown' LIMIT 1").get(task))
    blockers.push('stream_fault_unverified_attempt');
  const drafts=db.prepare(`SELECT id,state,data,refs FROM records WHERE kind IN ('draft','retire-draft') AND
    (actor=? OR actor IN (SELECT id FROM records WHERE kind='session' AND parent=?)) ORDER BY id`).all(task,task);
  if(editor&&drafts.length)blockers.push('stream_fault_editor_drafts');
  const review=digest(JSON.stringify({base:base.review,i,run,events,usage,drafts,sessions,holds,others}));
  return {task,incident,batch:batch?.id,review,eligible:!blockers.length,blockers,retainedDrafts:drafts.length,
    effects:editor?'End the editor cycle as failed, release its unfinished assignments through editor recovery, retain prior effects and charges, and resolve the selected incident. No tool replay.':'End the report as failed, answer its batch with a system failure notice, and resolve the selected incident. Keep all drafts and prior effects. No publication, replay or replacement task.'};
}
