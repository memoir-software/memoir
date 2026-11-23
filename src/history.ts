import { Store, row, fail, type RecordRow } from './store.ts';
import { renderPage, citations, deliveredCitations, sourceHandle, type Page } from './pages.ts';
import { handleFor, resolveHandle } from './handles.ts';
import type {DatabaseSync} from 'node:sqlite';
import {archiveRecord} from './archive-storage.ts';
import {storedRow} from './content.ts';

import {atomicHistoryReason} from './history-boundary.ts';
/** Safe import boundary for inspection; never expose the private mapping,
 * endpoints, omitted private counts or snapshot paths to memoir readers. */
export function importedHistory(store:Store) {
  const raw=store.db.prepare("SELECT value FROM config WHERE key='legacy-conversion-provenance'").get()?.value;
  const value=typeof raw==='string'?JSON.parse(raw):undefined;
  return value?.format==='memoir-memory-import-provenance-1'?{throughSequence:Number(value.historyHighWater),publicationDetails:'omitted-during-import' as const,workRecords:'omitted-during-import' as const,
    ...(value.summary?.profile==='account-current-state-v1'?{sourceCoverage:'cited-current-pages-only' as const,sourceRecordAttribution:'unavailable-during-import' as const}:{}),
    ...(value.summary?.historyMode==='current-state-only'?{pageHistory:'omitted-before-import-baseline' as const,retiredPages:'omitted-during-import' as const}:{})}:undefined;
}
/** Reader/export notice excludes the sequence shared by both audiences. */
export function importedHistoryNotice(store:Store){
  const imported=importedHistory(store);if(!imported)return;
  const {throughSequence,...notice}=imported;return notice;
}
type Revision = RecordRow<{page:Page;reason:string;retired?:boolean}> & {seq:number};
const occurrences=(text:string,quote:string) => {
  let count=0,start=0;
  while((start=text.indexOf(quote,start))!==-1){count++;start++;}
  return count;
};
const bound=(value:number,max:number) => {
  if(!Number.isSafeInteger(value)||value<1||value>max)fail('history_limit',`Choose an integer from 1 to ${max}.`);
  return value;
};

/** Fixed read relations; an archive never impersonates the live Store. */
export class HistoryRecords {
  readonly archive?:string;
  private db:DatabaseSync;
  constructor(db:DatabaseSync,archive?:string){this.db=db;this.archive=archive;}
  get(key:string):RecordRow|undefined {
    if(this.archive)return archiveRecord(this.db,this.archive,key);
    const r=this.db.prepare('SELECT * FROM records WHERE id=?').get(key);return r?storedRow(this.db,r):undefined;
  }
  private joined(where:string,args:any[],tail='') {
    const archive=this.archive,records=archive?'archive_records':'records',history=archive?'archive_history_order':'history_order';
    return this.db.prepare(`SELECT h.seq,r.* FROM ${history} h JOIN ${records} r ON r.id=h.revision${archive?' AND r.archive=h.archive':''} WHERE ${where}${archive?' AND h.archive=?':''} ${tail}`).all(...args,...(archive?[archive]:[])).map(r=>storedRow(this.db,r) as Revision);
  }
  revision(key:string){return this.joined('h.revision=?',[key])[0];}
  cutoff(key:string){const r=this.revision(key);if(!r)fail('unavailable');const reason=r.data.reason;return atomicHistoryReason(reason)?Math.max(...this.publication(r.memoir,reason).map(r=>r.seq)):r.seq;}
  before(page:string,cutoff:number){return this.joined('h.page=? AND h.seq<=?',[page,cutoff],'ORDER BY h.seq DESC LIMIT 1')[0];}
  prior(page:string,cutoff:number,limit:number){return this.joined('h.page=? AND h.seq<?',[page,cutoff],`ORDER BY h.seq DESC LIMIT ${limit}`);}
  publication(memoir:string,reason:string){return this.joined('h.memoir=? AND h.reason=?',[memoir,reason],'ORDER BY h.seq');}
}

/** Explicit historical inspection only. Durable revision record IDs, not content
 * hashes, distinguish cosmetic rewrites and repeated representations. */
export class History {
  private store:Store;
  private session:string;
  private allowed:(memoir:string)=>boolean;
  private currentRead:(page:string)=>boolean;
  private delivered:(data:unknown)=>void;
  private ordinaryReader:boolean;
  private readingSessions:string[];
  /** The operation that supplies a current published read: base_read for a
   * reorganization writer, whose read supplies its task branch. */
  private currentReadOperation:string;
  private handleScope:string;
  private records:HistoryRecords;
  private creditScope?:string;
  private archiveName?:string;
  constructor(store:Store,session:string,allowed:(memoir:string)=>boolean,
    currentRead:(page:string)=>boolean,delivered:(data:unknown)=>void,ordinaryReader=false,readingSessions=[session],currentReadOperation='read',handleScope='',records?:HistoryRecords,creditScope?:string,archiveName?:string) {
    this.store=store;this.session=session;this.allowed=allowed;
    this.currentRead=currentRead;this.delivered=delivered;this.ordinaryReader=ordinaryReader;this.readingSessions=readingSessions;
    this.currentReadOperation=currentReadOperation;
    this.handleScope=handleScope;this.records=records??new HistoryRecords(store.db);this.creditScope=creditScope;this.archiveName=archiveName;
  }

  private revision(key:string):Revision {
    const r=this.records.revision(key);
    if(!r||!this.allowed(r.memoir))fail('unavailable');
    return r;
  }
  private before(page:string,cutoff:number):Revision|undefined {
    const r=this.records.before(page,cutoff);
    if(!r||!this.allowed(r.memoir))return undefined;
    return r;
  }
  private snapshot(key:string) {
    const anchor=this.revision(key);
    // All revisions of an atomic publication share one reason. Complete the
    // transaction boundary, including pages inserted later than the anchor.
    const reason=anchor.data.reason;
    const cutoff=this.records.cutoff(key);
    return {anchor,cutoff};
  }
  private publicationDetails(r:Revision) {
    if(r.data.reason.startsWith('import-baseline:'))return {publication:null,importedBaseline:true as const,priorPageHistory:'omitted-during-import' as const};
    const publication=r.data.reason.startsWith('pub_')?r.data.reason:null;
    if(!publication||this.records.get(publication)?.kind==='publication')return {publication};
    const imported=importedHistory(this.store);
    return imported&&r.seq<=imported.throughSequence
      ?{publication:null,originalPublication:publication,publicationDetails:'omitted-during-import'}:{publication};
  }
  private description(r:Revision) {
    return {revision:r.id,page:this.records.archive?r.data.page.name:r.parent,title:r.data.page.title,contentRevision:r.data.page.revision,pageStatus:r.data.retired?'retired':'published',
      ...this.publicationDetails(r),origin:r.data.reason};
  }
  private preparation(page:string,cutoff:number) {
    const done=new Set<string>(),active=new Set<string>(),order:Revision[]=[];
    const walk=(key:string)=>{
      if(done.has(key))return;
      if(active.has(key))fail('historical_preparation_cycle');
      const r=this.before(key,cutoff);if(!r||r.data.retired)fail('unavailable_preparation','Historical preparation is unavailable under current access.');
      active.add(key);
      if(r.data.page.parent)walk(r.data.page.parent);
      for(const dep of (r.memoir==='system'?r.data.page.requires:[]))walk(dep);
      active.delete(key);done.add(key);order.push(r);
    };
    walk(page);return order;
  }
  private credited(snapshot:string,r:Revision) {
    return this.readingSessions.some(session=>!!this.store.get(`${session}:history:${snapshot}:${r.parent}`));
  }
  private requireRead(page:string,snapshot:string,cutoff:number) {
    const prep=this.preparation(page,cutoff);
    if(prep.every(r=>this.credited(snapshot,r)))return;
    const current=this.records.get(page);
    const selected=prep.at(-1)!;
    // A current read is usable only for the same complete representation and
    // the same recursive preparation, never a matching content hash alone.
    if(current?.kind==='page'&&current.state==='active'&&this.currentRead(page)&&prep.every(r=>{
      const live=this.records.get(r.parent);
      return live?.kind==='page'&&JSON.stringify(live.data)===JSON.stringify(r.data.page);
    }))return;
    fail('history_preparation',JSON.stringify({error:'history_preparation',nextRead:{operation:'history_read',arguments:{page:this.records.archive?selected.data.page.name:page,snapshot,...(this.archiveName?{archive:this.archiveName}:{})}},revision:selected.id}));
  }
  requireHistoricalRead(page:string,snapshot:string) {
    this.requireRead(page,snapshot,this.snapshot(snapshot).cutoff);
  }
  pageHistory(page:string,before?:string,limit=20) {
    bound(limit,100);
    const live=this.records.get(page);
    if(!live||live.kind!=='page'||!this.allowed(live.memoir))fail('unavailable');
    const retirement=live.state==='retired'?this.records.get(`retirement:${page}`)?.data:null;
    if(retirement)this.requireHistoricalRead(page,retirement.snapshot);
    else if(this.records.archive){const last=this.records.before(page,Number.MAX_SAFE_INTEGER);if(!last)fail('unavailable');this.requireHistoricalRead(page,last.id);}
    else if(!this.currentRead(page))fail('history_preparation',JSON.stringify({error:'history_preparation',
      message:'Read the current published page and its preparation in this context before listing its history.',nextRead:{operation:this.currentReadOperation,arguments:{page}}}));
    let cutoff=Number.MAX_SAFE_INTEGER;
    if(before){const r=this.revision(before);if(r.parent!==page)fail('unavailable');cutoff=r.seq;}
    const rows=this.records.prior(page,cutoff,limit+1);
    const revisions=rows.slice(0,limit).map(r=>this.description(r));
    const retiredRevision=retirement&&this.records.revision(retirement.snapshot);
    const retainedRetirement=retiredRevision&&typeof retirement.publication==='string'?{...retirement,...this.publicationDetails({...retiredRevision,data:{...retiredRevision.data,reason:retirement.publication}})}:retirement;
    const imported=importedHistoryNotice(this.store);
    return {page,retirement:retainedRetirement,revisions,nextBefore:rows.length>limit?revisions.at(-1)!.revision:null,...(imported?{importedHistory:imported}:{})};
  }
  read(page:string,snapshot:string) {
    const {cutoff}=this.snapshot(snapshot);
    const target=this.before(page,cutoff);if(!target)fail('unavailable');
    if(target.data.retired){
      const previous=this.before(page,target.seq-1);
      return {status:'retired' as const,snapshot,...this.description(target),currentReadingCredit:false,
        nextRead:previous?{operation:'history_read',arguments:{page:this.records.archive?previous.data.page.name:page,snapshot:previous.id,...(this.archiveName?{archive:this.archiveName}:{})}}:null};
    }
    const prep=this.preparation(page,cutoff);
    const missing=prep.slice(0,-1).filter(r=>!this.credited(snapshot,r));
    if(missing.length)return {status:'withheld' as const,snapshot,missing:missing.map(r=>({...this.description(r),nextRead:{operation:'history_read',arguments:{page:this.records.archive?r.data.page.name:r.parent,snapshot,...(!this.records.archive?{memoir:r.memoir}:{}),...(this.archiveName?{archive:this.archiveName}:{})}}}))};
    const result={status:'delivered' as const,snapshot,...this.description(target),historical:true,
      markdown:renderPage(this.ordinaryReader?target.data.page:this.workerView(target.data.page),this.ordinaryReader),references:Object.fromEntries(citations(target.data.page.body)),
      currentReadingCredit:false};
    this.store.put(row('history-read',`${this.session}:history:${snapshot}:${page}`,this.creditScope??target.memoir,{snapshot,revision:target.id,...(this.records.archive?{archive:this.records.archive}:{})},this.session,page));
    this.delivered(result);
    return result;
  }
  publication(publication:string,summaryOnly=false) {
    const p=this.records.get(publication);
    if(!p||p.kind!=='publication'||!this.allowed(p.memoir))fail('unavailable');
    // Never spread publication.data: it includes whole-store freshness bindings,
    // grants and snapshots which can name otherwise inaccessible memoirs.
    const revisions=this.records.publication(p.memoir,publication);
    return {publication,memoir:p.memoir,summary:p.data.summary,explanation:p.data.explanation,
      ...(summaryOnly?{summaryOnly:true}:{}),sources:p.data.sources,...(!summaryOnly&&p.data.evidencePassages?{evidencePassages:p.data.evidencePassages.map((r:any)=>({receipt:r.receipt,source:r.source,version:r.version,offset:r.offset,end:r.end}))}:{}),
      ...(!summaryOnly&&p.data.companions?{companions:p.data.companions}:{}),
      task:p.data.task,session:p.data.session,at:p.data.at,...(summaryOnly?{}:{plan:p.data.explanation}),
      warnings:p.data.warnings??[],intentionalCitationRemovals:p.data.intentionalCitationRemovals??[],
      changes:revisions.map(raw=>{
        const r:Revision=raw;
        const old=this.before(r.parent,r.seq-1);
        return {...this.description(r),previous:old?this.description(old):null};
      })};
  }
  /** A page as a worker reads it: definitions name sources by handle (#867). */
  private workerView(p:Page):Page {
    return {...p,body:deliveredCitations(p.body,source=>`${this.handleScope?this.handleScope+'/':''}${handleFor(this.store,'s',source)}`)};
  }
  passage(page:string,quote:string,snapshot?:string,limit=100) {
    bound(limit,500);
    if(typeof quote!=='string'||!quote.trim())fail('quote_required');
    const anchor=snapshot?this.snapshot(snapshot):undefined;
    const current=this.before(page,anchor?.cutoff??Number.MAX_SAFE_INTEGER);if(!current)fail('unavailable');
    if(current.data.retired)fail('page_retired','Select and read a pre-retirement snapshot before investigating its wording.');
    if(snapshot)this.requireRead(page,snapshot,anchor!.cutoff);
    else if(this.records.archive)this.requireRead(page,current.id,current.seq);
    else if(!this.currentRead(page))fail('history_preparation',JSON.stringify({error:'history_preparation',nextRead:{operation:this.currentReadOperation,arguments:{page}}}));
    // A worker's quote may copy a definition's source handle as its reads show it (#867).
    const original=(handle:string)=>{const t=resolveHandle(this.store,handle);return typeof t==='string'&&t.startsWith('s_')?t:undefined;};
    // Only generated definition syntax is normalized for a remote reader.
    // Literal evidence and quotes already present in storage win unchanged.
    const text=this.ordinaryReader||occurrences(current.data.page.body,quote)?quote:this.handleScope
      ?quote.replace(new RegExp('^(\\[\\^[^\\]]+\\]:[ \\t]+)'+this.handleScope+'/(s-[a-z0-9]{6})(?![A-Za-z0-9_-])','gm'),(shown,prefix,h)=>{const target=original(h);return target?prefix+target:shown;})
      :quote.replace(sourceHandle,h=>original(h)??h);
    const count=occurrences(current.data.page.body,text);
    if(count!==1)fail(count?'quote_ambiguous':'quote_not_found','Use an exact, unique passage from the selected page body.');
    const prior=this.records.prior(page,current.seq,limit+1);
    let changed=current,visited=0;
    for(const raw of prior){
      if(visited===limit)return {status:'more_history' as const,quote,examined:visited,continuation:{page:this.records.archive?changed.data.page.name:page,quote,snapshot:changed.id,limit,...(this.archiveName?{archive:this.archiveName}:{})},meaning:'Exact-text investigation is unfinished; read the continuation snapshot before continuing.'};
      const previous:Revision=raw;visited++;
      const matches=occurrences(previous.data.page.body,text);
      if(matches!==1)return this.passageResult(changed,previous,quote,text,matches>1?'ambiguous_previous':'text_changed');
      changed=previous;
    }
    return this.passageResult(changed,undefined,quote,text,'first_retained_version');
  }
  private passageResult(changed:Revision,previous:Revision|undefined,quote:string,text:string,status:'ambiguous_previous'|'text_changed'|'first_retained_version') {
    const publication=changed.data.reason.startsWith('pub_')?changed.data.reason:null;
    const leads:{revision:string;page:string;title:string;matches:number}[]=[];
    if(publication){
      // Inspect only other pages changed by this publication, at their previous
      // version. Matching words are leads, never an asserted movement relation.
      const peers=this.records.publication(changed.memoir,publication);
      const beforeStage=Math.min(...peers.map(p=>Number(p.seq)))-1;
      for(const peer of peers){
        if(peer.parent===changed.parent)continue;
        const old=this.before(peer.parent,beforeStage);if(!old)continue;
        const matches=occurrences(old.data.page.body,text);
        if(matches)leads.push({revision:old.id,page:this.records.archive?old.data.page.name:old.parent,title:old.data.page.title,matches});
      }
    }
    return {status,quote,change:this.description(changed),previous:previous?this.description(previous):null,
      ...this.publicationDetails(changed),crossPageLeads:leads,
      meaning:'This locates an exact-text boundary, not the origin or truth of a claim. Inspect the publication, earlier pages and sources; matches do not establish provenance.'};
  }
}
