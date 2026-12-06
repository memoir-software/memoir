/** Private native task inspection and reviewed stop; never account/worker tools. */
import {EMERGENCY_HALT_FILE} from './availability.ts';
import {overloadRetryPlan} from './subscription-overload-recovery.ts';
import {streamFaultPlan} from './stream-fault-recovery.ts';
import {existsSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fail,MemoirError} from './store.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {loadRuntimeConfig} from './runtime-config.ts';
import {parseProcessingConfig} from './local-processing.ts';
import {previewTaskStop} from './task-stop.ts';
import {RecoveryInspection} from './recovery-inspection.ts';
import {privateDirectory} from './private-files.ts';
import {inspectUnit} from './unit-inspection.ts';
import {incidentReleasePlan,stalledReviewPlan} from './repair-state.ts';
import {DatabaseSync} from 'node:sqlite';
import {openUnitEngine} from './unit-engine.ts';

/** Shared private processing input; reading it starts no worker. */
export function processingInput(filename:string){
  const path=resolve(filename),config=parseProcessingConfig(JSON.parse(readFileSync(path,'utf8')));
  const runtime=loadRuntimeConfig(resolve(dirname(path),config.runtime)),privateStateRoot=resolve(dirname(path),config.privateStateRoot);
  return {config,runtime,privateStateRoot};
}
const streamUsage='stream-fault-preview --unit UNIT_DIR TASK INCIDENT or stream-fault-apply --unit UNIT_DIR TASK INCIDENT REVIEW EVIDENCE KEY --processes-stopped --effects-reviewed --cause-repaired';
const overloadUsage='overload-retry-preview --unit UNIT_DIR INCIDENT or overload-retry-apply --unit UNIT_DIR INCIDENT REVIEW EVIDENCE KEY --processes-stopped --effects-reviewed --cause-repaired';
const usage=overloadUsage+'; '+streamUsage+'; node src/local-recovery.ts inspect|task-stop-preview|incident-release-preview --unit UNIT_DIR TASK|INCIDENT, review-release-preview --unit UNIT_DIR TASK INCIDENT, task-stop-apply --unit UNIT_DIR TASK REVIEW REASON KEY --processes-stopped --effects-reviewed --stop-selected-task, incident-release-apply --unit UNIT_DIR INCIDENT REVIEW REASON KEY --processes-stopped --cause-repaired, or review-release-apply --unit UNIT_DIR TASK INCIDENT REVIEW EVIDENCE KEY --processes-stopped --cause-repaired';
/** Server-administrator CLI only: it needs filesystem custody of the private
 * unit and is never registered as an account, outside or worker command. */
export async function localRecovery(args:string[]){
  const [action,selector,path,...rest]=args;
  const flags=rest[4]==='--processes-stopped'&&rest[5]==='--effects-reviewed'&&rest[6]==='--stop-selected-task';
  const releaseFlags=rest[4]==='--processes-stopped'&&rest[5]==='--cause-repaired';
  const reviewFlags=rest[5]==='--processes-stopped'&&rest[6]==='--cause-repaired';
  const streamPreview=action==='stream-fault-preview'&&rest.length===2;
  const streamApply=action==='stream-fault-apply'&&rest.length===8&&
    rest.slice(5).join(' ')==='--processes-stopped --effects-reviewed --cause-repaired';
  const validSinglePreview=rest.length===1&&['inspect','task-stop-preview','incident-release-preview'].includes(action);
  const overloadPreview=action==='overload-retry-preview'&&rest.length===1;
  const overloadApply=action==='overload-retry-apply'&&rest.length===7&&rest.slice(4).join(' ')==='--processes-stopped --effects-reviewed --cause-repaired';
  const validAction=overloadPreview||overloadApply||validSinglePreview||streamPreview||streamApply||
    (action==='task-stop-apply'&&rest.length===7&&flags)||
    (action==='incident-release-apply'&&rest.length===6&&releaseFlags)||
    (action==='review-release-preview'&&rest.length===2)||
    (action==='review-release-apply'&&rest.length===7&&reviewFlags);
  if(selector!=='--unit'||!path||!validAction)fail('recovery_usage');
  // Observation remains available under holds and never constructs an Engine.
  const selected=()=>{const directory=privateDirectory(path);inspectUnit(directory);return {directory,database:join(directory,'unit.sqlite')};};
  const {database,directory}=selected();let result:unknown;
  if(overloadPreview){
    const db=new DatabaseSync(database,{readOnly:true});
    try{db.exec('BEGIN');result=overloadRetryPlan(db,directory,rest[0]);}finally{db.close();}
  }else if(overloadApply){
    const release=ownLocalInstance(directory,'recovery');
    try{
      selected();const engine=openUnitEngine(directory);
      try{result=engine.tasks.retrySubscriptionOverload(directory,rest[0],rest[1],rest[2],rest[3]);}
      finally{engine.close();}
    }finally{release();}
  }else if(streamPreview){
    const db=new DatabaseSync(database,{readOnly:true});
    try{
      db.exec('BEGIN');
      const plan=streamFaultPlan(db,rest[0],rest[1]);
      if(existsSync(join(directory,EMERGENCY_HALT_FILE))){plan.eligible=false;plan.blockers.push('stream_fault_host_hold');}
      result=plan;
    }finally{db.close();}
  }else if(streamApply){
    const release=ownLocalInstance(directory,'recovery');
    try{
      selected();const engine=openUnitEngine(directory);
      try{result=engine.tasks.settleStreamFault(rest[0],rest[1],rest[2],rest[3],rest[4]);}
      finally{engine.close();}
    }finally{release();}
  }else if(action==='inspect'){
    const inspection=new RecoveryInspection(database);try{result=inspection.task(rest[0]);}finally{inspection.close();}
  }else if(action==='task-stop-preview')result=previewTaskStop(database,rest[0]);
  else if(action==='incident-release-preview'){const db=new DatabaseSync(database,{readOnly:true});try{result=incidentReleasePlan(db,rest[0]);}finally{db.close();}}
  else if(action==='review-release-preview'){const db=new DatabaseSync(database,{readOnly:true});try{result=stalledReviewPlan(db,rest[0],rest[1]);}finally{db.close();}}
  else if(action==='review-release-apply'){
    const release=ownLocalInstance(directory,'recovery');
    try{
      selected();const engine=openUnitEngine(directory);
      try{result=engine.tasks.releaseStalledReview(rest[0],rest[1],rest[2],{processesStopped:true,causeRepaired:true,evidence:rest[3]},rest[4]);}
      finally{engine.close();}
    }finally{release();}
  }
  else if(action==='incident-release-apply'){
    const release=ownLocalInstance(directory,'recovery');
    try{
      selected();const engine=openUnitEngine(directory);
      try{result=engine.tasks.releaseIncident(rest[0],rest[1],{processesStopped:true,causeRepaired:true,evidence:rest[2]},rest[3]);}
      finally{engine.close();}
    }finally{release();}
  }
  else{
    const release=ownLocalInstance(directory,'recovery');
    try{
      selected();const engine=openUnitEngine(directory);
      try{result=engine.tasks.stopTaskAfterReview(rest[0],rest[1],{processesStopped:true,effectsReviewed:true,stopSelectedTask:true,reason:rest[2]},rest[3]);}
      finally{engine.close();}
    }finally{release();}
  }
  console.log(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  localRecovery(process.argv.slice(2)).catch(error=>{const code=error instanceof MemoirError?error.code:(error as NodeJS.ErrnoException).code??'recovery_failed';
    console.error(JSON.stringify({error:code,help:usage,message:'Preserve evidence and inspect the refusal. No automatic replacement or uncertain-effect replay is authorized.'}));process.exitCode=1;});
}
