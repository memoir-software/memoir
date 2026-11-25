import {replaceWikiLinks} from './wiki-links.ts';
import {handleFor} from './handles.ts';
/** Authorized historical inspection. No live lookup, grants, task launch or edit. */
import type {Engine,Context} from './engine/core.ts';
import {fail,type RecordRow} from './store.ts';
import {archiveRecord,requireArchiveSeals} from './archive-storage.ts';
import {History,HistoryRecords} from './history.ts';
import {storedRow} from './content.ts';
import {presentResult,present} from './presentation.ts';
import {publicTaskEvent} from './export-snapshot.ts';
import {reportTaskStatus,reportWorkView} from './report-evidence.ts';
import {modelInputEvent} from './model-input.ts';
import {renderPage,deliveredCitations,type Page} from './pages.ts';
import type {ArchivalScope} from './unit-descriptor.ts';
export type ArchiveName='report-guidance'|'writing-guidance';
export const archiveName=(a:ArchivalScope):ArchiveName=>a.kind==='guidance'?'report-guidance':'writing-guidance';
export class ArchiveReader {
  readonly core:Engine;readonly session:RecordRow<Context>;readonly descriptor:ArchivalScope;readonly name:ArchiveName;
  constructor(core:Engine,session:RecordRow<Context>,name:string){
    const unit=core.store.unit;
    if(!unit||!core.allowed(session,unit.memoir))fail('unavailable');
    requireArchiveSeals(core.store.db,unit);
    const descriptor=unit.archivalScopes.find(a=>archiveName(a)===name);if(!descriptor||!core.allowed(session,descriptor.scope))fail('unavailable');
    this.core=core;this.session=session;this.descriptor=descriptor;this.name=name as ArchiveName;
  }
  record(id:string,kind?:string){const r=archiveRecord(this.core.store.db,this.descriptor.scope,id);if(!r||r.memoir!==this.descriptor.scope||kind&&r.kind!==kind)fail('unavailable');return r;}
  page(name:string,snapshot?:string){
    if(typeof name!=='string'||/^p_[a-f0-9]{32}$/.test(name))fail('page_name_required');
    const spelling=name.replace(/^\[\[|\]\]$/g,'');
    const records=new HistoryRecords(this.core.store.db,this.descriptor.scope);
    if(snapshot){const r=records.revision(snapshot);if(!r||r.memoir!==this.descriptor.scope)fail('unavailable');
      const matches=this.core.store.db.prepare("SELECT id FROM archive_records WHERE archive=? AND kind='page'").all(this.descriptor.scope).map(x=>records.before(String(x.id),records.cutoff(snapshot))).filter(r=>r?.data.page.name===spelling);
      if(matches.length!==1)fail('unavailable');return matches[0]!.parent;
    }
    const rows=this.core.store.db.prepare("SELECT id FROM archive_records WHERE archive=? AND kind='page' AND json_extract(data,'$.name')=?").all(this.descriptor.scope,spelling);
    if(rows.length!==1)fail('unavailable');return String(rows[0].id);
  }
  history(){
    const {core,session:s,descriptor:a}=this;
    return new History(core.store,s.id,m=>m===a.scope,()=>false,data=>core.event(s.memoir,s.actor,s.data.role==='external'||s.data.role==='editor'?'private':'memoir',s.data.task??s.id,'history_delivered',{archive:a.scope,...data as object}),
      s.data.role==='external',core.contexts.readingSessions(s),'history_read',s.data.remoteHandleScope,new HistoryRecords(core.store.db,a.scope),s.memoir,this.name);
  }
  private names(snapshot?:string){const records=new HistoryRecords(this.core.store.db,this.descriptor.scope);return{memoir:(id:string)=>id===this.descriptor.scope?this.name:id===this.core.store.unit?.memoir?id:undefined,page:(id:string)=>{if(snapshot)return records.before(id,records.cutoff(snapshot))?.data.page.name;const p=archiveRecord(this.core.store.db,this.descriptor.scope,id);return p?.kind==='page'?p.data.name:undefined;}};}
  output(value:any,snapshot?:string){
    const names=this.names(snapshot);
    return present({archive:this.name,historical:true,...value},names);
  }
  historyResult(value:any,snapshot?:string){
    const next=(n:any)=>n?{...n,arguments:{...n.arguments,archive:this.name}}:n;
    const result={...value,...(value.nextRead?{nextRead:next(value.nextRead)}:{}),...(value.missing?{missing:value.missing.map((m:any)=>({...m,nextRead:next(m.nextRead)}))}:{})};
    if(value.status==='delivered'&&snapshot){
      const records=new HistoryRecords(this.core.store.db,this.descriptor.scope),cutoff=records.cutoff(snapshot),p=records.revision(value.revision)!.data.page;
      const name=(id:string)=>records.before(id,cutoff)?.data.page.name??'Unavailable page';
      const body=replaceWikiLinks(p.body,(text,arrow,_raw,_offset,index)=>{const link=p.links[index];return link?`${arrow??''}[[${name(link.target)}]]`:text;},p.links.length);
      const ordinary=this.session.data.role==='external',requires=p.requires.map(name),shown={...p,body:ordinary?body:deliveredCitations(body,id=>`${this.session.data.remoteHandleScope?this.session.data.remoteHandleScope+'/':''}${handleFor(this.core.store,'s',id)}`),requires};
      result.markdown=renderPage(shown,ordinary)+(ordinary&&requires.length?`\nRecommended context (optional): ${requires.map(n=>`→ [[${n}]]`).join(', ')}.\n`:'');
    }
    return result;
  }

  list(after=0,limit=20){
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('history_window');
    const rows=this.core.store.db.prepare("SELECT id,data,refs FROM archive_records WHERE archive=? AND kind='page' ORDER BY id LIMIT ? OFFSET ?").all(this.descriptor.scope,limit+1,after);
    const records=new HistoryRecords(this.core.store.db,this.descriptor.scope);
    return {archive:this.name,root:this.record(this.descriptor.root,'page').data.name,pages:rows.slice(0,limit).map(raw=>{const r=storedRow(this.core.store.db,raw),last=records.before(String(raw.id),Number.MAX_SAFE_INTEGER)!;return {page:r.data.name,title:r.data.title,snapshot:last.id,nextRead:{operation:'history_read',arguments:{memoir:this.core.store.unit!.memoir,archive:this.name,page:r.data.name,snapshot:last.id}}};}),nextAfter:rows.length>limit?after+limit:null};
  }
  task(id:string){const t=this.record(id,'task');if(!['memory','report','reorganization','reviewer'].includes(t.data.role))fail('unavailable');return t;}
  private workView(t:RecordRow){
    if(this.session.data.role!=='external')return 'working';
    return reportWorkView(t,id=>archiveRecord(this.core.store.db,this.descriptor.scope,id),
      this.core.reportAudience(this.session,this.core.store.unit!.memoir));
  }
  taskInspect(task:string){const t=this.task(task),view=this.workView(t);
    if(view==='unavailable')fail('unavailable');
    if(view==='status')return reportTaskStatus(t);
    const {processingPause,assignmentSource,...data}=t.data;return {id:t.id,state:t.state,...data,...(assignmentSource?{assignmentRecord:assignmentSource}:{}),...(processingPause?.next==='administrator_review'?{processingPause}:{}),parent:t.parent||null};}
  taskHistory(task:string,after=0,limit=20,type?:string){
    if(this.workView(this.task(task))!=='working')fail('unavailable');
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('history_window');
    const rows=this.core.store.db.prepare(`SELECT seq,type,at FROM archive_events WHERE archive=? AND subject=? AND seq>?${type?' AND type=?':''} ORDER BY seq LIMIT ?`).all(this.descriptor.scope,task,after,...(type?[type]:[]),limit+1);
    const eventTypes=Object.fromEntries(this.core.store.db.prepare('SELECT type,count(*) AS n FROM archive_events WHERE archive=? AND subject=? GROUP BY type ORDER BY type').all(this.descriptor.scope,task).map(r=>[r.type,Number(r.n)]));
    return {task,events:rows.slice(0,limit),next:rows.length>limit?rows[limit-1].seq:null,eventTypes,reading:'event_metadata_only',operation:'task_history_event'};
  }
  taskEvent(task:string,event:number,offset=0,limit=8000){
    if(this.workView(this.task(task))!=='working')fail('unavailable');
    if(!Number.isSafeInteger(event)||event<1||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>16000)fail('history_window');
    const raw=this.core.store.db.prepare('SELECT seq,memoir,actor,audience,subject,type,at,data,refs FROM archive_events WHERE archive=? AND subject=? AND seq=?').get(this.descriptor.scope,task,event);if(!raw)fail('unavailable');
    const retained=storedRow(this.core.store.db,raw),data=publicTaskEvent(String(raw.type),modelInputEvent(this.core.store.db,retained,undefined,this.descriptor.scope));
    const text=JSON.stringify(presentResult(this.core.store,data,this.names(),this.session.data.role!=='external'));if(offset>text.length)fail('history_window');const end=Math.min(text.length,offset+limit);
    return {task,event,type:raw.type,at:raw.at,offset,totalCharacters:text.length,text:text.slice(offset,end),nextOffset:end<text.length?end:null,offsetUnits:'UTF-16 code units',format:'JSON text'};
  }
}
