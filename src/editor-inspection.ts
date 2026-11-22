import {optionalDoor} from './foreign-references.ts';
import {readingReach} from './reading-access.ts';
import {wikiLinks} from './wiki-links.ts';
import { Store, digest, fail, MemoirError, type RecordRow } from './store.ts';
import { parsePage, renderPage, pageName, proseLength, type Page } from './pages.ts';
import {storedRow} from './content.ts';
import {resolveJson} from './content.ts';

export interface HealthOptions { memoir?:string; cursor?:string; limit?:number; }
export interface ActivityOptions { section?:'changes'|'maintenance'|'editorRuns'; after?:number; limit?:number; }
export function inspectionLimit(limit=25) {
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('inspection_limit');return limit;
}
interface Finding {page:string;code:string;target?:string;characters?:number;}

/** Explicit inspection only. Scan local pages and authorized dependency metadata;
 * never deliver bodies, grant read credit, mutate topology, or repair stored data. */
export function editorHealth(store:Store,memoir:string,options:HealthOptions={}) {
  const limit=inspectionLimit(options.limit),home=store.get(memoir)!;
  const local=store.list<Page>('page',{memoir,state:'active'});
  type Dependency=Pick<Page,'id'|'memoir'|'parent'|'requires'|'revision'>;
  const graph=new Map<string,Dependency>(local.map(r=>[r.id,r.data]));
  const observed=new Map<string,unknown>(local.map(r=>[r.id,r.data]));
  const reach=readingReach(store,memoir),grants=new Map(reach.grants.map(r=>[r.id,r]));
  const findings:Finding[]=[];
  const add=(page:string,code:string,extra:Partial<Finding>={})=>findings.push({page,code,...extra});
  const permitted=(target:string)=>reach.memoirs.has(target);
  const resolve=(id:string):Dependency|undefined=>{
    if(graph.has(id))return graph.get(id);
    if(observed.has(id))return;
    const r=store.db.prepare('SELECT kind,memoir,state FROM records WHERE id=?').get(id);
    // Check access before fetching dependency metadata; foreign prose is never loaded.
    if(!r||r.kind!=='page'||r.state!=='active'||!permitted(r.memoir as string)){observed.set(id,null);return;}
    const fields=store.db.prepare("SELECT json_extract(data,'$.parent') AS parent,json_extract(data,'$.requires') AS requires,json_extract(data,'$.revision') AS revision FROM records WHERE id=?").get(id)!;
    const p:Dependency={id,memoir:r.memoir as string,parent:fields.parent as string|null,requires:JSON.parse(fields.requires as string),revision:fields.revision as string};
    graph.set(id,p);observed.set(id,p);return p;
  };
  const index=home.data.index as string;
  if(!graph.has(index))add(index,'index_missing');
  const names=new Map<string,string>(),parents=new Map<string,string[]>();
  for(const {data:p} of local) {
    const name=pageName(p.title);
    if(p.name!==name)add(p.id,'name_mismatch');
    if(names.has(name))add(p.id,'duplicate_title',{target:names.get(name)});else names.set(name,p.id);
    try{parsePage(renderPage(p));}catch(error){if(!(error instanceof MemoirError))throw error;add(p.id,error.code);}
    const length=proseLength(p.body);if(length>8000)add(p.id,'oversized',{characters:length});
    const syntax=wikiLinks(p.body,p.links.length,true);
    if(syntax.length!==p.links.length||syntax.some(m=>!!m[1]!==p.links[m.binding]?.door))add(p.id,'link_representation');
    for(const key of [p.parent,...p.requires,...p.links.map(l=>l.target)].filter(Boolean) as string[]){
      if(p.parent!==key&&optionalDoor(store,memoir,key))continue;
      if(p.requires.includes(key)&&p.parent!==key&&!p.links.some(l=>l.target===key))continue;
      const ref=store.db.prepare('SELECT kind,memoir,state FROM records WHERE id=?').get(key);
      if(!ref||ref.kind!=='page'||(ref.memoir===memoir&&ref.state!=='active'))add(p.id,'invalid_retained_reference');
    }
    for(const target of p.requires){
      if(optionalDoor(store,memoir,target))add(p.id,'foreign_recommendation_unchecked');
      else if(!resolve(target))add(p.id,'recommendation_unavailable');
    }
    for(const l of p.links) {
      if(l.door&&optionalDoor(store,memoir,l.target)){add(p.id,'foreign_door_unchecked');continue;}
      const target=resolve(l.target);
      if(!target){add(p.id,l.door?'door_unavailable':'canonical_target_unavailable');continue;}
      if(!l.door){
        if(target.memoir!==memoir)add(p.id,'foreign_canonical_child');
        else{const ps=parents.get(target.id)??[];ps.push(p.id);parents.set(target.id,ps);}
      }
    }
  }
  // Stored parents must agree with canonical links; inspection does not normalize them.
  for(const {data:p} of local){
    const incoming=parents.get(p.id)??[];
    if(p.id===index){if(incoming.length||p.parent!==null)add(p.id,'index_parent');}
    else if(incoming.length!==1)add(p.id,'canonical_parent_count');
    else if(p.parent!==incoming[0])add(p.id,'parent_mismatch',{target:incoming[0]});
  }
  // One memoized dependency walk per selected memoir. Each permitted node/edge
  // is visited once; a blocked required path propagates only a generic diagnostic.
  type Check='ok'|'cycle'|'unavailable';
  const merge=(a:Check,b:Check):Check=>a==='cycle'||b==='cycle'?'cycle':a==='unavailable'||b==='unavailable'?'unavailable':'ok';
  const state=new Map<string,'visiting'|'done'>(),results=new Map<string,Check>();
  const walk=(key:string):Check=>{
    if(state.get(key)==='done')return results.get(key)!;
    if(!resolve(key))return 'unavailable';
    type Frame={key:string;deps:string[];next:number;result:Check};
    const frame=(id:string):Frame=>{const p=resolve(id)!;state.set(id,'visiting');return {key:id,deps:[p.parent,...(p.memoir==='system'?p.requires:[])].filter(Boolean) as string[],next:0,result:'ok'};};
    const stack=[frame(key)];
    while(stack.length){
      const top=stack.at(-1)!;
      if(top.next<top.deps.length){
        const dep=top.deps[top.next++];
        if(state.get(dep)==='visiting')top.result='cycle';
        else if(state.get(dep)==='done'){const result=results.get(dep)!;top.result=merge(top.result,result);}
        else if(!resolve(dep))top.result=merge(top.result,'unavailable');
        else stack.push(frame(dep));
      }else{
        state.set(top.key,'done');results.set(top.key,top.result);stack.pop();
        if(stack.length)stack.at(-1)!.result=merge(stack.at(-1)!.result,top.result);
      }
    }
    return results.get(key)!;
  };
  for(const {data:p} of local){
    const result=walk(p.id);if(result!=='ok')add(p.id,result==='cycle'?'preparation_cycle':'unavailable_preparation');
    for(const link of p.links.filter(l=>l.door))if(resolve(link.target)){const result=walk(link.target);if(result!=='ok')add(p.id,result==='cycle'?'preparation_cycle':'door_preparation_unavailable');}
  }
  findings.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const snapshot=digest(JSON.stringify({index,observed:[...observed].sort(([a],[b])=>a.localeCompare(b)),grants:[...grants].sort(([a],[b])=>a.localeCompare(b))}));
  let offset=0;
  if(options.cursor){
    let cursor:any;try{cursor=JSON.parse(Buffer.from(options.cursor,'base64url').toString());}catch{fail('inspection_cursor');}
    if(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||cursor.memoir!==memoir||!Number.isSafeInteger(cursor.offset)||cursor.offset<0)fail('inspection_cursor');
    if(cursor.snapshot!==snapshot)fail('stale_health_cursor','Graph or connection state changed. Start editor_health again without cursor.');
    offset=cursor.offset;
  }
  const items=findings.slice(offset,offset+limit),next=offset+items.length;
  const expected=new Set(['foreign_recommendation_unchecked','recommendation_unavailable','foreign_door_unchecked','oversized','door_unavailable','door_preparation_unavailable','unavailable_preparation']);
  return {memoir,snapshot,pages:local.length,findingCount:findings.length,integrityFailureCount:findings.filter(f=>!expected.has(f.code)).length,findings:items,
    nextCursor:next<findings.length?Buffer.from(JSON.stringify({memoir,snapshot,offset:next})).toString('base64url'):null,
    scope:'current_published_graph',readingCredit:false,semanticQuality:'not_assessed'};
}

/** An editor task's fixed opening interval, or a window of recent days for
 * the owner acting as editor. */
export type ActivityScope={task:string;cycle:{fromSeq:number;cutoffSeq:number;from:string;cutoff:string;maintenance:string[];editorWork?:{kind:string;page?:string}}}|{window:{from:string;to:string;days:number}};
export function editorActivity(store:Store,memoir:string,scope:ActivityScope,options:ActivityOptions={}) {
  const limit=inspectionLimit(options.limit),after=options.after??0,owner='window' in scope;
  if(!Number.isSafeInteger(after)||after<0||(!options.section&&after))fail('inspection_cursor');
  if(options.section&&!['changes','maintenance','editorRuns'].includes(options.section))fail('inspection_section');
  const selected=(name:string)=>!options.section||options.section===name;
  const work=owner?["json_extract(data,'$.triggered')>=?",scope.window.from]:["id IN (SELECT value FROM json_each(?))",JSON.stringify(scope.cycle.maintenance)];
  const maintenance=selected('maintenance')?store.db.prepare(`SELECT rowid AS cursor,id,state,data,refs FROM records WHERE kind='maintenance' AND memoir=? AND ${work[0]} AND rowid>? ORDER BY rowid LIMIT ?`)
    .all(memoir,work[1],after,limit+1).map(({data,refs,...r})=>({...r,...resolveJson(store.db,{data,refs})})):[];
  const interval=owner?['at>=?',scope.window.from]:['seq>? AND seq<=?',Math.max(scope.cycle.fromSeq,after),scope.cycle.cutoffSeq];
  const changes=selected('changes')?store.db.prepare(`SELECT seq,subject,at,data,refs FROM events WHERE memoir=? AND type='publication' AND ${interval[0]} AND seq>? ORDER BY seq LIMIT ?`)
    .all(memoir,...interval.slice(1) as any[],after,limit+1).map(r=>storedRow(store.db,r)):[];
  const workTarget=!owner&&scope.cycle.editorWork;
  const runScope=owner?{from:scope.window.from}:workTarget&&['size','rules'].includes(workTarget.kind)&&workTarget.page?{task:scope.task,page:workTarget.page,kind:workTarget.kind}:null;
  const runs=selected('editorRuns')&&runScope?editorRuns(store,memoir,runScope,after,limit+1):[];
  // Null means the installation has no measured coverage start; an empty list
  // is only the result inside the requested interval and audience.
  const coverageSince=(store.db.prepare('SELECT value FROM config WHERE key=?').get(`usage-since:${memoir}`)?.value as string|undefined)??null;
  return {...(owner?{scope:'owner_window' as const,window:scope.window}:{scope:'current_editor_task' as const,task:scope.task,from:scope.cycle.from,cutoff:scope.cycle.cutoff}),
    changes:changes.slice(0,limit),maintenance:maintenance.slice(0,limit),editorRuns:runs.slice(0,limit),
    next:{changes:changes.length>limit?changes[limit-1].seq:null,maintenance:maintenance.length>limit?maintenance[limit-1].cursor:null,
      editorRuns:runs.length>limit?runs[limit-1].cursor:null},coverageSince};
}

/** Bounded discovery of editor work, without delivering its result. Owners
 * inspect their window; a task inspects earlier work for its exact size/rules
 * target and writable scope. Task row order fixes the cutoff even at equal times. */
function editorRuns(store:Store,memoir:string,scope:{from:string}|{task:string;page:string;kind:string},after:number,limit:number) {
  const rows='SELECT t.rowid AS cursor,t.id,t.state,t.data,t.refs FROM records t';
  const runs=('from' in scope?store.db.prepare(`${rows} WHERE t.kind='task' AND t.actor=? AND json_extract(t.data,'$.role')='editor'
    AND json_extract(t.data,'$.created')>=? AND t.rowid>? ORDER BY t.rowid LIMIT ?`).all(`editor:${memoir}`,scope.from,after,limit):
    store.db.prepare(`${rows} JOIN records c ON c.kind='editor-cycle' AND c.parent=t.id
      JOIN records current ON current.kind='task' AND current.id=?
      WHERE t.kind='task' AND t.actor=current.actor AND t.memoir=? AND json_extract(t.data,'$.role')='editor'
      AND json_extract(c.data,'$.editorWork.kind')=? AND json_extract(c.data,'$.editorWork.page')=?
      AND t.rowid<current.rowid AND t.rowid>? ORDER BY t.rowid LIMIT ?`).all(scope.task,memoir,scope.kind,scope.page,after,limit)) as {cursor:number;id:string;state:string;data:string;refs:string|null}[];
  const calls=store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='usage' AND parent=?");
  // Launched work includes each child's own reviewers.
  const launched=store.db.prepare(`WITH RECURSIVE tree(id,depth) AS (SELECT id,1 FROM records WHERE kind='task' AND parent=?
    UNION ALL SELECT r.id,depth+1 FROM records r JOIN tree ON r.kind='task' AND r.parent=tree.id)
    SELECT tree.id,depth,(SELECT count(*) FROM records u WHERE u.kind='usage' AND u.parent=tree.id) AS calls FROM tree`);
  return runs.map(r=>{
    const t=resolveJson(store.db,r),cycle=store.get(`cycle:${r.id}`)?.data,tree=launched.all(r.id) as {id:string;depth:number;calls:number}[];
    const children=tree.filter(c=>c.depth===1).map(c=>c.id),completion=typeof t.completion==='string'?t.completion:null;
    return {cursor:r.cursor,task:r.id,state:r.state,created:t.created,
      trigger:cycle?{from:cycle.from,cutoff:cycle.cutoff,incomingMessages:cycle.incoming.length,automaticWork:cycle.maintenance.length}:null,
      outcome:t.outcome??null,completion:completion&&completion.length>300?`${completion.slice(0,300)}…`:completion,completionCharacters:completion?.length??0,
      ...(t.failure?{failure:t.failure.kind}:{}),modelCalls:Number(calls.get(r.id)!.n),spent:t.spent,
      launched:{tasks:children.length,ids:children.slice(0,20),modelCalls:tree.reduce((n,c)=>n+Number(c.calls),0)}};
  });
}
