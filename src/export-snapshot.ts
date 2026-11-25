import {mayInspectBatch,observationData,reportWorkView,submittedItems,reportTaskStatus,type ReportAudience} from './report-evidence.ts';
import {exportArchive} from './archive-export.ts';
import {optionalDoor} from './foreign-references.ts';
import {readingReach} from './reading-access.ts';
import {modelInputEvent} from './model-input.ts';
import {wikiLinks} from './wiki-links.ts';
/** Audience-filtered inspection snapshot. Never a restorable instance archive. */
import {History,importedHistoryNotice} from './history.ts';
import {atomicHistoryReason} from './history-boundary.ts';
import {renderPage,type Page} from './pages.ts';
import {fail,type Store,type RecordRow} from './store.ts';
import {storedRow,withoutPointer} from './content.ts';

export function publicTaskEvent(type:string,data:any):any {
  if(type==='inference_failure')return {call:data.call,summary:'An inference attempt failed without tool dispatch. Private diagnostics remain with the administrator; inspect current task state for continuation status.'};
  if(['alarm','failed'].includes(type))return {incident:data.incident,record:data.record,taskState:data.taskState,summary:'Execution failed or halted; private host diagnostics remain with the administrator.'};
  return data;
}
export function exportTask(r:RecordRow,verdict?:unknown,statusOnly=false) {
  const d=r.data;
  if(statusOnly||d.restrictedIntake)return {...reportTaskStatus(r),assignment:'Process a submitted report.'};
  return {id:r.id,state:r.state,parent:r.parent||null,assignment:d.assignment,role:d.role,required:d.required,batch:d.batch,
    restrictedIntake:d.restrictedIntake,spent:d.spent,activeSession:d.activeSession,scratchpad:d.scratchpad,
    handoff:d.handoff,outcome:d.outcome,completion:d.completion,owner:d.owner,resource:d.resource,
    created:d.created,assignmentSource:d.assignmentSource,maintenanceWait:d.maintenanceWait,stage:d.stage,
    failure:d.failure,datedReview:d.datedReview,processingPause:d.processingPause,reviewFeedback:verdict};
}
export function exportBatch(r:RecordRow){
  const d=r.data;
  return {id:r.id,kind:r.kind,memoir:r.memoir,actor:r.actor,state:r.state,
    data:{kind:d.kind,items:submittedItems(d),sent:d.sent,task:d.task,reply:d.reply}};
}
export interface ExportPage {key:string;memoirName:string;page:Page;record:string;retired:boolean;cutoff:number;routes:Record<string,string|null>;}
export function exportSnapshot(store:Store,memoir:string,allowed:(memoir:string)=>boolean,evidenceBodies=true,audience:ReportAudience={}) {
  // All discovery, including existence/kind, follows the permission check.
  if(!allowed(memoir))fail('unavailable');
  const memory=store.get(memoir);
  if(memory?.kind!=='memoir'||memory.data.kind==='editor')fail('unavailable');
  const permitted=(target:string,from=memoir)=>{
    if(!allowed(target)||store.get(target)?.data.kind==='editor')return false;
    if(target===from||target==='system')return true;
    return readingReach(store,from).memoirs.has(target);
  };
  const history=new History(store,'export',permitted,()=>false,()=>{});
  const revisions=store.list('revision',{memoir});
  const revisionOrder=store.db.prepare('SELECT seq,revision,page,reason FROM history_order WHERE memoir=? ORDER BY seq').all(memoir) as {seq:number;revision:string;page:string;reason:string}[];
  const sourceMetadata=(id?:string)=>{const rows=store.db.prepare("SELECT id,kind,memoir,actor,parent,state,json_remove(data,'$.content') AS data,refs FROM records WHERE kind='source' AND "+(id?'id=?':'memoir=?')).all(id??memoir) as any[];
    // Metadata only: the content pointer goes with the content it addressed.
    return rows.map(r=>storedRow(store.db,{...r,refs:withoutPointer(r.refs,'/content')}));};
  const sources=new Map((evidenceBodies?store.list('source',{memoir}):sourceMetadata()).map(r=>[r.id,r]));
  const views=new Map<string,ExportPage>();
  const pending:ExportPage[]=[];
  const add=(page:Page,record:string,retired:boolean,cutoff:number)=>{
    const key=`${record}@${cutoff}`;
    if(!views.has(key)){const view={key,memoirName:String(store.get(page.memoir)!.data.name),page,record,retired,cutoff,routes:{}};views.set(key,view);pending.push(view);}
    return key;
  };
  const cutoffFor=(r:RecordRow,seq:number)=>atomicHistoryReason(r.data.reason)
    ?Number(store.db.prepare('SELECT MAX(seq) AS last FROM history_order WHERE memoir=? AND reason=?').get(r.memoir,r.data.reason)!.last):seq;
  const current=store.list<Page>('page',{memoir,state:'active'}).map(r=>{
    const revision=store.db.prepare('SELECT revision FROM history_order WHERE page=? ORDER BY seq DESC LIMIT 1').get(r.id)!.revision as string;
    return add(r.data,revision,false,Number.MAX_SAFE_INTEGER);
  });
  const historical=revisionOrder.map(order=>{const r=revisions.find(r=>r.id===order.revision)!;return add(r.data.page,r.id,!!r.data.retired,cutoffFor(r,order.seq));});
  // Resolve saved identities, never names. Historical links use their publication
  // boundary, including other revisions written in the same atomic publication.
  for(let i=0;i<pending.length;i++){
    const view=pending[i],p=view.page;
    for(const target of new Set([...(p.parent?[p.parent]:[]),...p.requires,...p.links.map(l=>l.target),...(p.memoir==='system'?wikiLinks(p.body,p.links.length).filter(m=>m[2].startsWith('sys_')).map(m=>m[2]):[])])){
      const live=store.get<Page>(target);
      if(live?.kind!=='page'||!permitted(live.memoir,p.memoir)){view.routes[target]=null;continue;}
      const raw=store.db.prepare('SELECT r.*,h.seq FROM history_order h JOIN records r ON r.id=h.revision WHERE h.page=? AND h.seq<=? ORDER BY h.seq DESC LIMIT 1').get(target,view.cutoff) as any;
      if(!raw){view.routes[target]=null;continue;}
      const r=storedRow(store.db,raw);
      view.routes[target]=add(r.data.page,r.id,!!r.data.retired,view.cutoff);
    }
    // Every source of a bundled connected page shares that page's authorized
    // memoir audience. Include complete captures, not selected quoted passages.
    for(const match of p.body.matchAll(/^\[\^[^\]]+\]:[ \t]+(s_[a-zA-Z0-9_-]+)/gm)){
      if(sources.has(match[1]))continue;
      const source=evidenceBodies?store.get(match[1]):sourceMetadata(match[1])[0];
      if(source?.kind==='source'&&source.memoir===p.memoir&&permitted(source.memoir,p.memoir))sources.set(source.id,source);
    }
  }
  const tasks=store.list('task',{memoir}).filter(r=>['report','reviewer'].includes(r.data.role)).flatMap(r=>{
    const view=reportWorkView(r,id=>store.get(id),audience);
    if(view==='unavailable')return [];
    if(view==='status')return [exportTask(r,undefined,true)];
    return [exportTask(r,r.data.role==='reviewer'&&r.data.stage?store.get(`verdict:${r.id}:${r.data.stage}`)?.data:undefined)];
  });
  const taskIds=new Set(tasks.filter(t=>!t.restrictedIntake).map(t=>t.id));
  const requests=store.list('batch',{memoir}).filter(r=>mayInspectBatch(audience,r)).map(exportBatch);
  const events=evidenceBodies?store.db.prepare("SELECT * FROM events WHERE memoir=? ORDER BY seq").all(memoir).filter((e:any)=>taskIds.has(e.subject)||(e.type==='source_admitted'&&sources.has(e.subject))).map((e:any)=>{const r=storedRow(store.db,e);return {...r,data:publicTaskEvent(e.type,modelInputEvent(store.db,r))};}):[];
  const imported=importedHistoryNotice(store);
  return {format:'memoir-export-2' as const,memoir:{id:memoir,name:memory.data.name,index:memory.data.index,kind:memory.data.kind,created:memory.data.created},
    ...(store.unit?.memoir===memoir&&store.unit.archivalScopes.length?{archives:store.unit.archivalScopes.filter(a=>allowed(a.scope)).map(a=>exportArchive(store,a,true,audience))}:{}),
    pages:store.list<Page>('page',{memoir,state:'active'}).map(r=>({...r.data,markdown:renderPage(r.data)})),
    additionalReading:'advisory' as const,...(imported?{importedHistory:imported}:{}),companions:store.list('companion',{memoir}),companionHistory:store.list('companion-revision',{memoir}),
    revisionOrder,revisions,retirements:store.list('retirement',{memoir}),sources:[...sources.values()],
    publications:store.list('publication',{memoir}).map(r=>({...r,data:{...history.publication(r.id),candidate:revisions.filter(v=>v.data.reason===r.id&&!v.data.retired).map(v=>v.data.page)}})),tasks,requests,events,
    curationIssues:store.list('curation-issue',{memoir}).map(r=>{
      const batch=r.data.batch&&store.get(r.data.batch);
      return {...r,data:observationData(r,!!batch&&batch.memoir===memoir&&mayInspectBatch(audience,batch))};
    }),
    datedTags:store.list('dated-tag',{memoir}),datedReviews:store.list('dated-review',{memoir}),
    foreignReferences:[...new Map([...views.values()].flatMap(v=>[...v.page.links.filter(l=>l.door).map(l=>l.target),...v.page.requires].flatMap(target=>{const r=optionalDoor(store,v.page.memoir,target);return r?[[r.id,{...r.retainedRecord,binding:r.binding}] as const]:[];}))).values()],navigation:{current,historical,views:[...views.values()]}};
}
export type MemoirExport=ReturnType<typeof exportSnapshot>;
