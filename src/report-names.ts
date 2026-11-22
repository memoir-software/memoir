import type {DatabaseSync} from 'node:sqlite';
import {modelInputId} from './model-input.ts';

/** A system page reference under its name after #686. */
export const reportReference=(v:string)=>v==='sys_issue'?'sys_report':v==='sys_issue-help'?'sys_report-help':v;
/** The contribution kind once called issue is called report again (#686).
 * A database written before the rename stores the old names: the scribe role
 * and its lane accounts (`issue:<memoir>`), batch and item kinds, an
 * outcome's `issue` field, `issue-dispatch` records, the scribe's system page
 * entries and the guidance memoir's name. This converts them once, in the
 * caller's transaction. Events are converted for their actors and these same
 * fields; receipts keep their stored outputs. System teaching belongs to the
 * routine update and is left alone. Running it again changes nothing. It reads
 * storage version 2 rows: content-migration.ts runs it before converting.
 *
 * Retained evidence keeps its exact content. Model input is content-addressed
 * by memoir, actor, task and data, so a renamed actor re-addresses each chain
 * (predecessor first) and its model_request heads; model events otherwise
 * stay as recorded. Pages, revisions, drafts, publications, retirements and
 * sources keep their data, whose revisions and checksums digest it. */
export function migrateReportNames(db:DatabaseSync) {
  const memoirs=new Set((db.prepare("SELECT id FROM records WHERE kind='memoir'").all() as {id:string}[]).map(r=>r.id));
  const reference=(v:string)=>v.startsWith('issue-dispatch:')?`report-dispatch:${v.slice('issue-dispatch:'.length)}`
    :v.startsWith('sys_')?reportReference(v)
    :v.replace(/(^|:)issue:([^:]+)/g,(whole,start,memoir)=>memoirs.has(memoir)?`${start}report:${memoir}`:whole);
  const convert=(value:unknown,key?:string):unknown=>{
    if(typeof value==='string')return ['role','kind'].includes(key!)&&value==='issue'?'report':reference(value);
    if(Array.isArray(value))return value.map(v=>convert(v,key));
    if(!value||typeof value!=='object')return value;
    // Only an outcome (with its disposition) names its report; refusal details
    // use "issue" in its plain sense.
    const outcome='disposition' in value;
    return Object.fromEntries(Object.entries(value).map(([k,v])=>[k==='issue'&&outcome?'report':k,convert(v,k)]));
  };
  const nodes=new Map<string,string>(),updateNode=db.prepare('UPDATE records SET id=?,actor=?,data=? WHERE rowid=?');
  for(const r of db.prepare(`SELECT rowid,* FROM records WHERE kind='model-input' AND actor LIKE 'issue:%'
    ORDER BY json_extract(data,'$.count'),rowid`).all() as {rowid:number;id:string;memoir:string;actor:string;parent:string;data:string}[]){
    const actor=reference(r.actor);if(actor===r.actor)continue;
    const data=JSON.parse(r.data);if(data.previous!==null)data.previous=nodes.get(data.previous)??data.previous;
    const id=modelInputId(r.memoir,actor,r.parent,data);
    nodes.set(r.id,id);updateNode.run(id,actor,JSON.stringify(data),r.rowid);
  }
  const content=new Set(['page','revision','draft','publication','retirement','source']);
  const rows=db.prepare(`SELECT rowid,* FROM records WHERE memoir<>'system' AND kind<>'model-input' AND (kind='issue-dispatch' OR id LIKE '%issue%'
    OR actor LIKE '%issue%' OR parent LIKE '%issue%' OR data LIKE '%issue%')`).all() as {rowid:number;id:string;kind:string;actor:string;parent:string;data:string}[];
  const update=db.prepare('UPDATE records SET id=?,kind=?,actor=?,parent=?,data=? WHERE rowid=?');
  let records=nodes.size,events=0;
  for(const r of rows){
    const data=(content.has(r.kind)?JSON.parse(r.data):convert(JSON.parse(r.data))) as any;
    if(r.kind==='account'&&data.name==='issue')data.name='report';
    if(r.kind==='memoir'&&typeof data.name==='string')data.name=data.name.replace(/ issue guidance$/,' report guidance');
    const next=[reference(r.id),r.kind==='issue-dispatch'?'report-dispatch':r.kind,reference(r.actor),reference(r.parent),JSON.stringify(data)];
    if(next.join('\0')!==[r.id,r.kind,r.actor,r.parent,JSON.stringify(JSON.parse(r.data))].join('\0')){update.run(...next,r.rowid);records++;}
  }
  const eventRows=db.prepare("SELECT seq,actor,type,data FROM events WHERE actor LIKE 'issue:%' OR data LIKE '%issue%'").all() as {seq:number;actor:string;type:string;data:string}[];
  const updateEvent=db.prepare('UPDATE events SET actor=?,data=? WHERE seq=?');
  for(const e of eventRows){
    const parsed=JSON.parse(e.data),head=parsed.messagesRef?.head;
    if(e.type.startsWith('model_')&&typeof head==='string'&&nodes.has(head))parsed.messagesRef.head=nodes.get(head);
    const actor=reference(e.actor),data=JSON.stringify(e.type.startsWith('model_')?parsed:convert(parsed));
    if(actor!==e.actor||data!==JSON.stringify(JSON.parse(e.data))){updateEvent.run(actor,data,e.seq);events++;}
  }
  const receipts=Number(db.prepare(`UPDATE receipts SET actor='report:'||substr(actor,7) WHERE actor LIKE 'issue:%'
    AND substr(actor,7) IN (SELECT id FROM records WHERE kind='memoir')`).run().changes);
  return {records,events,receipts};
}
