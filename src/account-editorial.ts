/** Read-only human inspection of the designated owner's two editable trees.
 * The caller authenticates the credential and supplies only its allowed scopes
 * in the same database snapshot. A connected memoir is never an editorial scope. */
import type {EditorWork} from './engine/core.ts';
import {Type} from 'typebox';
import {resolveJson} from './content.ts';
import {companionText} from './companions.ts';
import {fail,type Store} from './store.ts';
import {pageArgument} from './browsing.ts';

const optional=Type.Optional;
const name=()=>Type.String({minLength:1,maxLength:256});
const cursor=()=>Type.Integer({minimum:0,maximum:Number.MAX_SAFE_INTEGER});
export const editorialCommand={name:'editorial_view',description:'Owner inspection of rule ancestry, page issues and editor work. Use runs or run for tasks and sessions. Viewing grants no reading credit.',
  inputSchema:Type.Object({memoir:optional(name()),ids:optional(Type.Boolean()),
    view:Type.Union(['assigned','open','pages','rules','issues','issue','runs','run','changes'].map(v=>Type.Literal(v))),page:optional(name()),task:optional(name()),issue:optional(name()),
    before:optional(cursor()),offset:optional(cursor()),limit:optional(Type.Integer({minimum:1,maximum:50}))},{additionalProperties:false})};

export interface EditorialQuery {view:'assigned'|'open'|'pages'|'rules'|'issues'|'issue'|'runs'|'run'|'changes';page?:string;task?:string;issue?:string;before?:number;offset?:number;limit?:number;}
type TaskRow={data:string;refs:string|null};
type CursorRow={cursor:number;id:string;state:string;memoir:string};
const textPart=8000;

export function editorialView(store:Store,home:string,scopes:string[],q:EditorialQuery){
  const limit=q.limit??20,before=q.before??Number.MAX_SAFE_INTEGER,offset=q.offset??0;
  const scopeList=JSON.stringify(scopes);
  const pageRow=store.db.prepare(`SELECT id,memoir,substr(json_extract(data,'$.title'),1,1024) AS title,
    json_extract(data,'$.parent') AS parent FROM records WHERE id=? AND kind='page' AND state='active'
    AND memoir IN (SELECT value FROM json_each(?))`);
  type PageInfo={id:string;title:string;memoir:string;parent:string|null};
  const pageInfo=(id:string)=>pageRow.get(id,scopeList) as PageInfo|undefined;
  const base={format:'memoir-editorial-1',readingCredit:false};
  function listed<T extends {cursor:number},R>(rows:T[],project:(r:T)=>R){
    return {items:rows.slice(0,limit).map(project),next:rows.length>limit?rows[limit-1].cursor:null};
  }
  function issueData(id:string,size:number,start:number){
    const r=store.get(id)!;
    const d=r.data;
    const observation=String(d.observation??''),outcome=String(d.outcome??'');
    const end=start+size;
    const nextOffset=Math.max(observation.length,outcome.length)>end?end:null;
    return {issue:{id,page:r.parent,created:d.created,considerationState:r.state,observation:observation.slice(start,end),
      outcome:outcome.slice(start,end),request:r.memoir===home?d.batch??null:null,editorTask:d.considered?.task??d.claim??null,
      truncated:nextOffset!==null},nextOffset};
  }

  if(q.view==='open'){
    const rows=store.db.prepare(`SELECT rowid AS cursor,id,kind,memoir,parent,
      json_extract(data,'$.reason') AS reason,json_extract(data,'$.page') AS target
      FROM records WHERE memoir IN (SELECT value FROM json_each(?)) AND state='pending' AND rowid<?
      AND (kind='curation-issue' OR (kind='maintenance' AND json_extract(data,'$.reason') IN ('size','rules')))
      ORDER BY rowid DESC LIMIT ?`).all(scopeList,before,limit+1) as
      {cursor:number;id:string;kind:string;memoir:string;parent:string;reason:string;target:string}[];
    const {items:open,next}=listed(rows,r=>{
      const issue=r.kind==='curation-issue';
      const page=pageInfo(issue?r.parent:r.target);
      return {kind:issue?'issue':r.reason,page:page?.memoir===r.memoir?page:null,
        issue:issue?r.id:null,observation:issue?issueData(r.id,240,0).issue.observation:null};
    });
    return {...base,open,next};
  }

  if(q.view==='pages'){
    // Discover local rule documents and issue counts without reading their text.
    const rows=store.db.prepare(`WITH markers AS (
      SELECT parent,memoir,1 AS rules,0 AS issues FROM records
        WHERE kind='companion' AND state='active' AND memoir IN (SELECT value FROM json_each($scopes))
      UNION ALL
      SELECT parent,memoir,0,1 FROM records
        WHERE kind='curation-issue' AND memoir IN (SELECT value FROM json_each($scopes))
    )
    SELECT p.rowid AS cursor,p.id,p.memoir,substr(json_extract(p.data,'$.title'),1,1024) AS title,
      max(markers.rules) AS rules,sum(markers.issues) AS issues
    FROM markers JOIN records p ON p.id=markers.parent AND p.memoir=markers.memoir
    WHERE p.kind='page' AND p.state='active' AND p.rowid<$before
    GROUP BY p.rowid ORDER BY p.rowid DESC LIMIT $limit`)
      .all({scopes:scopeList,before,limit:limit+1}) as {cursor:number;id:string;memoir:string;title:string;rules:number;issues:number}[];
    const {items:pages,next}=listed(rows,r=>({id:r.id,memoir:r.memoir,title:r.title,hasRules:!!r.rules,issues:r.issues,privateEditor:r.memoir!==home}));
    return {...base,pages,next};
  }

  if(q.view==='rules'||q.view==='issues'){
    if(!q.page)fail('editorial_arguments');
    // Stable IDs work across the allowed home and editor trees. A page name
    // without an ID follows the home memoir, like structure without a selector.
    const target=pageInfo(q.page)??pageInfo(pageArgument(store,home,q.page));
    if(!target)fail('unavailable');
    if(q.view==='issues'){
      const rows=store.db.prepare(`SELECT rowid AS cursor,id,state,memoir FROM records
        WHERE kind='curation-issue' AND memoir=? AND parent=? AND rowid<? ORDER BY rowid DESC LIMIT ?`)
        .all(target.memoir,target.id,before,limit+1) as CursorRow[];
      const {items:issues,next}=listed(rows,r=>issueData(r.id,800,0).issue);
      return {...base,issues,next};
    }
    const path:PageInfo[]=[],seen=new Set<string>();
    let page:PageInfo=target;
    for(;;){
      if(seen.has(page.id))fail('unavailable');
      path.push(page);seen.add(page.id);
      if(!page.parent)break;
      const parent=pageInfo(page.parent);
      if(!parent||parent.memoir!==target.memoir)fail('unavailable');
      page=parent;
    }
    // Continue by count of path entries examined, including pages without
    // rules. Return only documents that contribute guidance on this path.
    const start=q.before??0;
    const rules=[];
    const ordered=path.reverse();
    for(let i=start;i<ordered.length;i++){
      const item=ordered[i],record=store.get('companion:'+item.id);
      if(record?.kind!=='companion'||record.state!=='active'||record.memoir!==target.memoir)continue;
      const local=item.id===target.id,text=companionText(record.data,local);
      if(!text)continue;
      if(rules.length===limit)return {...base,rules,next:i};
      rules.push({page:item.id,title:item.title,scope:local?'document':'subtree',revision:record.data.revision,text});
    }
    return {...base,rules,next:null};
  }
  if(q.view==='issue'){
    if(!q.issue)fail('editorial_arguments');
    if(!store.db.prepare(`SELECT 1 FROM records WHERE id=? AND kind='curation-issue'
      AND memoir IN (SELECT value FROM json_each(?))`).get(q.issue,scopeList))fail('unavailable');
    return {...base,...issueData(q.issue,textPart,offset)};
  }

  // Resolve records only after constraining both their owner and their writable
  // memoir. Summaries omit model input, transcripts and private working state.
  const runSelection=`FROM records WHERE kind='task' AND actor=? AND json_extract(data,'$.role')='editor'
    AND memoir IN (SELECT value FROM json_each(?))`;
  const actor='editor:'+home;
  function publishedChanges(memoir:string,task:string,before:number,limit:number){
    const rows=store.db.prepare(`WITH changes(cursor,page,kind) AS (
      SELECT r.rowid,h.page,'page' FROM records pub JOIN history_order h ON h.memoir=pub.memoir AND h.reason=pub.id
        JOIN records r ON r.id=h.revision WHERE pub.kind='publication' AND pub.memoir=? AND pub.parent=? AND r.rowid<?
      UNION ALL SELECT rowid,parent,'rules' FROM records WHERE kind='companion-revision' AND memoir=? AND actor=? AND rowid<?)
      SELECT c.cursor,c.kind,p.id,p.memoir,p.state,substr(json_extract(p.data,'$.title'),1,1024) AS title
      FROM changes c JOIN records p ON p.id=c.page AND p.memoir=? AND p.kind='page' ORDER BY c.cursor DESC LIMIT ?`)
      .all(memoir,task,before,memoir,task,before,memoir,limit+1) as (CursorRow&{kind:string;title:string})[];
    const changes=rows.slice(0,limit).map(r=>({kind:r.kind,page:{id:r.id,memoir:r.memoir,title:r.title,active:r.state==='active'}}));
    return {changes,next:rows.length>limit?rows[limit-1].cursor:null};
  }

  function runSummary(row:CursorRow&TaskRow,detail=false){
    // Only dereference displayed fields. Resolving an entire stored task
    // could decompress a large scratchpad or other private working text.
    const pointers:string[]=JSON.parse(row.refs??'[]');
    const refs=pointers.filter(p=>p==='/outcome'||p==='/completion');
    const data=resolveJson(store.db,{data:row.data,refs:JSON.stringify(refs)});
    const cycle=store.get('cycle:'+row.id);
    const work:EditorWork|undefined=cycle?.kind==='editor-cycle'&&cycle.memoir===row.memoir&&cycle.parent===row.id
      ?cycle.data.editorWork:undefined;
    const target=work?.page?pageInfo(work.page):null;
    const event=store.db.prepare(`SELECT data,refs FROM events WHERE subject=? AND type='editor_considered'
      AND memoir=? AND actor=? ORDER BY seq DESC LIMIT 1`).get(row.id,row.memoir,actor);
    const decision=event?resolveJson(store.db,event).text:null;
    let prompt:string|null=null,issue:string|null=null,condition:string|null=null;
    if(work?.kind==='issues'&&work.issues?.length){
      const first=store.db.prepare("SELECT id,data,refs FROM records WHERE id=? AND kind='curation-issue' AND memoir=? AND parent=?")
        .get(work.issues[0],row.memoir,work.page??'');
      if(first){prompt=resolveJson(store.db,first).observation;issue=String(first.id);}
    }else if(work?.kind==='message'){
      const message=store.db.prepare("SELECT data,refs FROM records WHERE id=? AND kind='message' AND memoir=? AND json_extract(data,'$.recipient')=?")
        .get(work.id,home,actor);
      if(message)prompt=resolveJson(store.db,message).information;
    }else if(work?.kind==='size'||work?.kind==='rules'){
      const record=store.db.prepare("SELECT state FROM records WHERE id=? AND kind='maintenance' AND memoir=? AND json_extract(data,'$.page')=?").get(work.id,row.memoir,work.page??'');
      condition=record?String(record.state):null;
    }
    const start=detail?offset:0,size=detail?textPart:320;
    const part=(value:unknown)=>typeof value==='string'?value.slice(start,start+size):null;
    const completion=typeof data.completion==='string'?data.completion:null;
    const publication=publishedChanges(row.memoir,row.id,Number.MAX_SAFE_INTEGER,3);
    const summary={id:row.id,state:row.state,created:data.created,trigger:work?.kind??null,
      page:target?{id:target.id,memoir:target.memoir,title:target.title}:null,outcome:data.outcome??null,
      prompt:part(prompt),issue,issueCount:work?.issues?.length??null,maximum:work?.maximum??null,
      considered:work?Boolean(work.considered):null,condition,decision:part(decision),completion:part(completion),
      excerpts:[prompt,decision,completion].some(v=>typeof v==='string'&&v.length>start+size),
      changes:publication.changes,moreChanges:publication.next!==null};
    return summary;
  }
  if(q.view==='runs'){
    const rows=store.db.prepare(`SELECT rowid AS cursor,id,state,memoir,data,refs ${runSelection} AND rowid<? ORDER BY rowid DESC LIMIT ?`)
      .all(actor,scopeList,before,limit+1) as (CursorRow&TaskRow)[];
    const {items:runs,next}=listed(rows,r=>runSummary(r));
    return {...base,runs,next,openPageWork:true};
  }
  if(!q.task)fail('editorial_arguments');
  if(q.view==='changes'){
    const writer=store.db.prepare(`SELECT memoir FROM records WHERE id=? AND kind='task' AND memoir IN (SELECT value FROM json_each(?))
      AND (json_extract(data,'$.role')='report' OR (json_extract(data,'$.role')='editor' AND actor=?))`).get(q.task,scopeList,actor);
    if(!writer)fail('unavailable');
    return {...base,...publishedChanges(String(writer.memoir),q.task,before,limit)};
  }
  const task=store.db.prepare(`SELECT rowid AS cursor,id,state,memoir,data,refs ${runSelection} AND id=?`).get(actor,scopeList,q.task) as (CursorRow&TaskRow)|undefined;
  if(!task)fail('unavailable');
  if(q.view==='assigned'){
    const cycle=store.get('cycle:'+task.id);
    const work:EditorWork|undefined=cycle?.kind==='editor-cycle'&&cycle.memoir===task.memoir&&cycle.parent===task.id
      ?cycle.data.editorWork:undefined;
    const ids=work?.issues??[];
    const start=q.before??0;
    const issues=ids.slice(start,start+limit).flatMap(id=>{
      const belongs=store.db.prepare("SELECT 1 FROM records WHERE id=? AND kind='curation-issue' AND memoir=? AND parent=?").get(id,task.memoir,work?.page??'');
      return belongs?[issueData(id,320,0).issue]:[];
    });
    return {...base,issues,next:start+limit<ids.length?start+limit:null};
  }
  const rows=store.db.prepare(`SELECT s.rowid AS cursor,s.id,s.state,s.memoir,
      (SELECT min(e.at) FROM events e WHERE e.subject=s.parent AND e.type='session_started'
        AND json_extract(e.data,'$.session')=s.id) AS started
    FROM records s WHERE s.kind='session' AND s.parent=? AND s.actor=? AND s.memoir=?
      AND json_extract(s.data,'$.role')='editor' AND s.rowid<? ORDER BY s.rowid DESC LIMIT ?`)
    .all(task.id,actor,task.memoir,before,limit+1) as (CursorRow&{started:string|null})[];
  const {items:sessions,next}=listed(rows,r=>({id:r.id,started:r.started,state:r.state}));
  const run=runSummary(task,true);
  return {...base,run,
    sessions,next,nextOffset:run.excerpts?offset+textPart:null};
}
