/** Service-account inspection. Only purpose-written shared text, its sender
 * (account ID and name, memoir name) and allowlisted context metadata are
 * returned; never credentials, generic records, event text or transcripts.
 * The output names the release whose code produced it (null from a checkout),
 * so a command bound to an old release shows its age. */
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isReleaseCommit,release,version} from './release.ts';
import {resolveJson} from './content.ts';
export function inspectDeveloperFeedback(database:string,after=0,limit=50){
 if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid cursor or limit');
 const db=new DatabaseSync(database,{readOnly:true});
 try{
  const rows=db.prepare(`SELECT rowid AS cursor,id,parent AS context,
    data,refs,
    json_extract(data,'$.at') AS at,json_extract(data,'$.role') AS role,json_extract(data,'$.host') AS host,
    json_extract(data,'$.account') AS account,json_extract(data,'$.memoir') AS memoir,json_extract(data,'$.intakeRelease') AS intakeRelease
    FROM records WHERE kind='developer-feedback' AND state='shared' AND rowid>? ORDER BY rowid LIMIT ?`).all(after,limit+1),page=rows.slice(0,limit);
  // Backfill: an item recorded before senders were stored takes them from its
  // test_feedback event's memoir and actor columns, never the event's text. The
  // memoir list lets the events_activity index read only test_feedback events.
  const unattributed=page.filter(r=>r.account===null).map(r=>String(r.id));
  if(unattributed.length){
   const events=new Map(db.prepare(`SELECT json_extract(data,'$.id') AS id,memoir,actor FROM events
     WHERE memoir IN (SELECT id FROM records WHERE kind='memoir') AND type='test_feedback'
     AND json_extract(data,'$.id') IN (SELECT value FROM json_each(?))`).all(JSON.stringify(unattributed)).map(e=>[String(e.id),e]));
   for(const r of page){const e=r.account===null?events.get(String(r.id)):undefined;if(e){r.account=e.actor;r.memoir=e.memoir;}}
  }
  const nameOf=db.prepare(`SELECT json_extract(data,'$.name') AS name FROM records WHERE id=? AND kind=?`);
  const named=(key:unknown,kind:string)=>{const name=key===null?undefined:nameOf.get(String(key),kind)?.name;return name==null?undefined:String(name);};
  const sender=(r:Record<string,unknown>)=>{if(r.account===null)return {};const name=named(r.account,'account'),memoir=named(r.memoir,'memoir');
    return {sender:{account:String(r.account),...(name===undefined?{}:{name}),...(memoir===undefined?{}:{memoir})}};};
  const contexts=db.prepare(`SELECT id AS context,state AS status,json_extract(data,'$.role') AS role,
    json_extract(data,'$.started') AS started,json_extract(data,'$.closed') AS closed,json_extract(data,'$.host') AS host,
    EXISTS(SELECT 1 FROM records f WHERE f.kind='developer-feedback' AND f.parent=c.id) AS reflected
    FROM records c WHERE kind='dogfood-context' ORDER BY rowid DESC LIMIT 100`).all();
  return {audience:'instance_developers',release,version,items:page.map(r=>({cursor:Number(r.cursor),id:String(r.id),context:String(r.context),text:String(resolveJson(db,r).text),at:String(r.at),role:String(r.role),...(isReleaseCommit(r.intakeRelease)?{intakeRelease:r.intakeRelease}:{}),...(r.host===null?{}:{host:String(r.host)}),...sender(r)})),next:rows.length>limit?rows[limit-1].cursor:null,
    recentContexts:contexts.map(r=>({context:String(r.context),status:String(r.status),role:String(r.role),started:String(r.started),closed:r.closed===null?null:String(r.closed),...(r.host===null?{}:{host:String(r.host)}),reflected:!!r.reflected,reflection:r.reflected?'retained':'missing',...(['open','stop_observed'].includes(r.status as string)?{completion:r.status==='open'?'not_confirmed_open_or_interrupted':'normal_reply_stop_observed_context_completion_unconfirmed'}:{})})),
    contextLimit:100,scope:'purpose_written_shared_feedback_only'};
 }finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const [database,after='0',limit='50',...extra]=process.argv.slice(2);if(!database||extra.length)throw Error();
  console.log(JSON.stringify(inspectDeveloperFeedback(database,Number(after),Number(limit)),null,2));
 }catch{console.error('Usage: node src/developer-feedback.ts EXISTING_PRIVATE_DATABASE [AFTER] [LIMIT_1_TO_100]. Run through the administrator-provided feedback-only service-account route.');process.exitCode=1;}
}
