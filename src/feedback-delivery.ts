/** Frozen admission and private delivery metadata. Send acknowledges local retention. */
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,row,type RecordRow} from './store.ts';
import {release,version} from './release.ts';
import {encodeJson,refsCell,resolveJson} from './content.ts';

export interface SubmittedFeedback {
 text:string;at:string;role:string;account:string;memoir:string;host?:string;
}
export interface FeedbackPayload {title:string;body:string;sha256:string;}
export interface FeedbackDelivery {
 format:1;at:string;attempts:number;
 repository?:string;attemptedAt?:string;nextAttemptAt?:number;preflightFailures?:number;
 receipt?:{number:number;url:string;at:string};reconciledAt?:string;
 payload?:FeedbackPayload;
 reason?:'payload_too_large'|'interrupted'|'restored'|'remote_effect_unknown'|'lookup_unavailable'|'lookup_ambiguous'|'lookup_no_match'|'repository_unavailable'|'payload_invalid';
}
export const feedbackBodyLimit={characters:60_000,bytes:128*1024} as const;

/** Construct from explicit fields only, never spread a stored record into an
 * outward payload. IDs retain attribution without a later mutable-name lookup.
 * The generated footer plus the complete body hash identify this exact item;
 * matching a marker somewhere inside submitted text is not reconciliation. */
export function feedbackDeliveryRecord(feedback:string,submitted:SubmittedFeedback):RecordRow<FeedbackDelivery> {
 const metadata={feedback,at:submitted.at,role:submitted.role,account:submitted.account,memoir:submitted.memoir,
  ...(submitted.host?{host:submitted.host}:{}),origin:{version,release}};
 const marker=`<!-- memoir-feedback:${feedback} -->`;
 const body=`${submitted.text}\n\n---\nMemoir feedback metadata: ${JSON.stringify(metadata)}\n\n${marker}\n`;
 const data:FeedbackDelivery={format:1,at:submitted.at,attempts:0};
 const oversized=body.length>feedbackBodyLimit.characters||Buffer.byteLength(body,'utf8')>feedbackBodyLimit.bytes;
 if(oversized)data.reason='payload_too_large';
 else data.payload={title:`[Feedback intake] ${feedback}`,body,sha256:digest(body)};
 return row('feedback-delivery',`feedback-delivery:${feedback}`,'',data,'',feedback,oversized?'blocked':'pending');
}

/** Called under the supported restore/activation reservation, including the
 * documented stopped-service raw-copy recovery. No network or history backfill. */
export function markRestoredFeedbackUncertain(db:DatabaseSync){
 let changed=0;
 for(const r of db.prepare("SELECT id,data,refs FROM records WHERE kind='feedback-delivery' AND state!='delivered'").all()){
  const data=resolveJson(db,r);if(!data.payload)continue;
  data.reason='restored';delete data.nextAttemptAt;
  const encoded=encodeJson(db,data);
  db.prepare("UPDATE records SET state='uncertain',data=?,refs=? WHERE id=?").run(encoded.json,refsCell(encoded.refs),r.id!);changed++;
 }
 return changed;
}

/** Private operator inspection. Bounded metadata only; no Engine construction,
 * migration, body resolution, credential access or delivery activation. */
export function inspectFeedbackDelivery(database:string,after=0,limit=50){
 if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid cursor or limit');
 const db=new DatabaseSync(database,{readOnly:true});
 try{
  const rows=db.prepare(`SELECT rowid AS cursor,parent AS feedback,state,
   json_extract(data,'$.at') AS at,json_extract(data,'$.attempts') AS attempts,
   json_extract(data,'$.reason') AS reason,json_extract(data,'$.repository') AS repository,
   json_extract(data,'$.nextAttemptAt') AS nextAttemptAt,json_extract(data,'$.receipt.url') AS url
   FROM records WHERE kind='feedback-delivery' AND rowid>? ORDER BY rowid LIMIT ?`).all(after,limit+1);
  return {dispatch:'processor_configured_separately',items:rows.slice(0,limit).map(r=>({cursor:Number(r.cursor),feedback:String(r.feedback),
   state:String(r.state),at:String(r.at),attempts:Number(r.attempts),...(r.reason===null?{}:{reason:String(r.reason)}),
   ...(r.repository===null?{}:{repository:String(r.repository)}),...(r.url===null?{}:{url:String(r.url)}),
   ...(r.nextAttemptAt===null?{}:{nextAttemptAt:Number(r.nextAttemptAt)})})),
   next:rows.length>limit?Number(rows[limit-1].cursor):null};
 }finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const [database,after='0',limit='50',...extra]=process.argv.slice(2);if(!database||extra.length)throw Error();
  console.log(JSON.stringify(inspectFeedbackDelivery(database,Number(after),Number(limit)),null,2));
 }catch{console.error('Usage: node src/feedback-delivery.ts EXISTING_PRIVATE_DATABASE [AFTER] [LIMIT_1_TO_100]. Private operator access required; configure dispatch separately on the processor.');process.exitCode=1;}
}
