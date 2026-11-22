/** Named private operator decisions. Ordinary tools cannot retry GitHub effects. */
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,fail} from './store.ts';
import {encodeJson,refsCell,storedRow} from './content.ts';
import {recoveryInstance,recoveryRead,requireRecoveryWritable} from './local-recovery-state.ts';
import {ownLocalInstance} from './local-ownership.ts';
import {markRestoredFeedbackUncertain} from './feedback-delivery.ts';
export const feedbackRetryWarning='A previous issue may exist even when lookup found none. Retrying can create a duplicate. Investigate the pinned repository before authorizing this named item.';
function plan(db:DatabaseSync,feedback:string){
 const raw=db.prepare("SELECT * FROM records WHERE kind='feedback-delivery' AND parent=?").get(feedback);
 if(!raw)fail('feedback_unavailable');const r=storedRow(db,raw);
 return {feedback,state:r.state,repository:r.data.repository??null,attempts:r.data.attempts,
  eligible:['uncertain','blocked'].includes(r.state)&&!!r.data.payload&&r.data.reason!=='payload_invalid',
  review:digest(JSON.stringify(r)),warning:feedbackRetryWarning};
}
export function previewFeedbackRetry(directory:string,feedback:string){const x=recoveryInstance(directory);return recoveryRead(x.database,db=>plan(db,feedback));}
export function authorizeFeedbackRetry(directory:string,feedback:string,review:string,reason:string,key:string,confirmation:{effectsReviewed:boolean;duplicateRiskAccepted:boolean}){
 if(!reason.trim()||reason.length>1000||!key.trim()||key.length>200||confirmation.effectsReviewed!==true||confirmation.duplicateRiskAccepted!==true)fail('feedback_retry_confirmation');
 const x=recoveryInstance(directory),release=ownLocalInstance(x.directory,'recovery'),db=new DatabaseSync(x.database);
 const receipt=`feedback-retry:${digest(key)}`,input=JSON.stringify({feedback,review,reason,...confirmation});
 try{
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');requireRecoveryWritable(db);
  const prior=db.prepare('SELECT * FROM records WHERE id=?').get(receipt);
  if(prior){if(storedRow(db,prior).data.input!==input)fail('idempotency_conflict');db.exec('COMMIT');return {feedback,state:'authorized',receipt};}
  const p=plan(db,feedback);if(p.review!==review)fail('stale_feedback_review');if(!p.eligible)fail('feedback_retry_blocked');
  const raw=db.prepare("SELECT * FROM records WHERE kind='feedback-delivery' AND parent=?").get(feedback)!,r=storedRow(db,raw);
  r.data.preflightFailures=0;delete r.data.nextAttemptAt;delete r.data.reason;
  const data=encodeJson(db,r.data),decision=encodeJson(db,{input,at:new Date().toISOString(),warning:feedbackRetryWarning});
  db.prepare("UPDATE records SET state='pending',data=?,refs=? WHERE id=?").run(data.json,refsCell(data.refs),r.id);
  db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(receipt,'feedback-retry','','admin',feedback,'authorized',decision.json,refsCell(decision.refs));
  db.exec('COMMIT');return {feedback,state:'authorized',receipt};
 }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();release();}
}
/** Required before restarting services after the documented raw SQL copy.
 * Host attestation cannot detect an unsupported rollback that omits this step. */
export function reconcileRawRestoredFeedback(directory:string,confirmation:{processesStopped:boolean;effectsReviewed:boolean}){
 if(confirmation.processesStopped!==true||confirmation.effectsReviewed!==true)fail('feedback_restore_confirmation');
 const x=recoveryInstance(directory),release=ownLocalInstance(x.directory,'recovery'),db=new DatabaseSync(x.database);
 try{
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');requireRecoveryWritable(db);
  const count=markRestoredFeedbackUncertain(db),receipt=`feedback-restore:${crypto.randomUUID()}`;
  const encoded=encodeJson(db,{at:new Date().toISOString(),...confirmation,count});
  db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)').run(receipt,'feedback-restore','','admin','','reviewed',encoded.json,refsCell(encoded.refs));
  db.exec('COMMIT');return {receipt,uncertain:count,workersStarted:false};
 }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}finally{db.close();release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const [action,directory,feedback,...args]=process.argv.slice(2);let result;
  if(action==='restore-reconcile'&&directory&&feedback==='--processes-stopped'&&args.length===1&&args[0]==='--effects-reviewed')
   result=reconcileRawRestoredFeedback(directory,{processesStopped:true,effectsReviewed:true});
  else if(action==='preview'&&directory&&feedback&&!args.length)result=previewFeedbackRetry(directory,feedback);
  else if(action==='retry'&&directory&&feedback&&args.length===5&&args[3]==='--effects-reviewed'&&args[4]==='--duplicate-risk-accepted')
   result=authorizeFeedbackRetry(directory,feedback,args[0],args[1],args[2],{effectsReviewed:true,duplicateRiskAccepted:true});
  else throw Error();
  console.log(JSON.stringify(result,null,2));
 }catch{console.error('Private feedback recovery: restore-reconcile DIR --processes-stopped --effects-reviewed | preview DIR FEEDBACK | retry DIR FEEDBACK REVIEW REASON KEY --effects-reviewed --duplicate-risk-accepted. Stop processing first. '+feedbackRetryWarning);process.exitCode=1;}
}
