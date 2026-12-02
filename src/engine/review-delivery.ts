/** Frozen publication views and reviewer delivery. Admission, verdict effects and
 * publication freshness stay with Engine; this owner grants only read credits.
 * Cached pages are reused only within one transaction. Access is checked afresh. */
import {mayReadReportSource} from '../report-evidence.ts';
import {StageVersion,StageUnion} from '../review-snapshots.ts';
import {stageComparison} from '../stage-comparison.ts';
import {stageStructure} from '../stage-structure.ts';
import {deliveredWarnings} from '../citation-preservation.ts';
import {paragraphChanges,requestedParagraphsLimit,type ParagraphChanges,type ParagraphCounts} from '../paragraph-diff.ts';
import {citations,proseLength,sameText,type Page} from '../pages.ts';
import {Store,MemoirError,type RecordRow,fail} from '../store.ts';
import type {Companions} from '../companions.ts';
import type {Context,Task} from './core.ts';

type ReviewVersion='old'|'proposed';
/** One review_page call a reviewer context still owes for its stage, and why.
 * `page` and `because.of` are spelled as that version names the page, which is
 * what review_page takes: a stage can rename a page, and the published name
 * then selects nothing in the proposed version. */
export interface OwedRead {version:ReviewVersion;id:string;page:string;title:string;proseCharacters:number;
  because:{relation:'comparison'}|{relation:string;of:string;ofTitle:string}}
interface ReviewDeliveryDependencies {
  store:Store;
  now:()=>string;
  allowed:(context:RecordRow<Context>,memoir:string)=>boolean;
  preparation:(context:RecordRow<Context>,page:string,graph:Map<string,Page>)=>Page[];
  reasons:(missing:{id:string}[],pages:Page[])=>{id:string;because?:{relation:string;of:string;ofTitle:string}}[];
  readTarget:(context:RecordRow<Context>,reference:string,graph:Map<string,Page>)=>string;
  pageSpelling:(memoir:string,page:string,graph:Map<string,Page>)=>string;
  render:(context:RecordRow<Context>,page:Page,graph?:Pick<Map<string,Page>,'get'>)=>string;
  rememberLinks:(context:RecordRow<Context>,page:Page,graph:Pick<Map<string,Page>,'get'>)=>void;
  rules:Companions['delivery'];
  event:(memoir:string,actor:string,audience:string,subject:string,type:string,data:unknown)=>void;
}

/** The review's paragraph counts (#130), except for pages whose text is
 * not repeated, with one note naming the call that shows the comparison. */
export function reviewParagraphCounts(r:RecordRow,call:'draft_read'|'review_page',omit=new Set<string>()) {
  const all=(r.data.paragraphs??{}) as Record<string,ParagraphCounts>,shown=Object.keys(all).filter(id=>!omit.has(id));
  return {pages:(id:string)=>shown.includes(id)?{paragraphs:all[id]}:{},
    note:shown.length?{paragraphsNote:`paragraphs counts this page's paragraphs against the published page: unchanged, edited, added, removed, moved; sameBody marks an identical body. ${call} with diff:true shows the advisory comparison.`}:{}};
}

export class ReviewDelivery {
  private readonly dependencies:ReviewDeliveryDependencies;
  private readonly store:Store;
  private readonly now:()=>string;
  constructor(dependencies:ReviewDeliveryDependencies){this.dependencies=dependencies;this.store=dependencies.store;this.now=dependencies.now;}
  /** Pages of frozen stage versions decoded and verified: tests count work with it (#877). */
  pagesDecoded=0;
  private versions={generation:-1,held:new Map<string,StageVersion>()};
  /** One referenced frozen version of a stage review (#172), as
   * a lookup (review-snapshots.ts). Versions never change, so every caller in
   * one transaction shares one read of each. */
  snapshot(r:RecordRow,version:ReviewVersion):StageVersion {
    const value=r.data.snapshots[version],key=value?.snapshot;
    if(!this.store.inTransaction||this.versions.generation!==this.store.generation)this.versions={generation:this.store.generation,held:new Map()};
    let found=typeof key==='string'?this.versions.held.get(key):undefined;
    if(!found){found=new StageVersion(this.store.db,value,()=>this.pagesDecoded++);if(typeof key==='string'&&this.store.inTransaction)this.versions.held.set(key,found);}
    return found;
  }
  carryCredits(session:string,s:RecordRow<Context>,previous:RecordRow,next:RecordRow) {
    for(const version of ['old','proposed'] as const){
      const before=this.snapshot(previous,version),after=this.snapshot(next,version);
      const credits=new Map(this.store.db.prepare('SELECT page,revision FROM credits WHERE session=?').all(`${session}:${previous.id}:${version}`).map(c=>[c.page as string,c.revision as string]));
      for(const [page,revision] of credits){
        const p=after.get(page);if(!p||p.revision!==revision||!before.has(page))continue;
        let path:Page[],old:Page[];
        try{path=this.dependencies.preparation(s,page,after);old=this.dependencies.preparation(s,page,before);}
        catch(error){if(error instanceof MemoirError&&['unavailable','unavailable_preparation'].includes(error.code))continue;throw error;}
        if(path.length!==old.length||path.some((x,i)=>x.id!==old[i].id||x.revision!==old[i].revision||credits.get(x.id)!==x.revision))continue;
        this.store.db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(`${session}:${next.id}:${version}`,p.id,p.revision,this.now());
      }
    }
  }
  /** This context's reading credit for one stage review, with the one rule
   * that says what a page still needs in a version. A page is credited when it
   * holds that version's credit. The same revision already delivered whole in
   * this intact context, as the other version, an ordinary read or an earlier
   * round, needs no reread once its own preparation in this version is
   * credited (#352, #357). `place` records a call not made yet, so the rule
   * can be followed forward over the reads a list names. One ledger reads
   * each version's credit rows once, and asks once per page and revision
   * whether it was delivered elsewhere; `grant` keeps both answers true. */
  private ledger(s:RecordRow<Context>,r:RecordRow) {
    const db=this.store.db,key=(version:ReviewVersion)=>`${s.id}:${r.id}:${version}`,other=(version:ReviewVersion):ReviewVersion=>version==='old'?'proposed':'old';
    const graph=(version:ReviewVersion)=>this.snapshot(r,version);
    const placed=new Map<string,string>(),reads=new Set<string>();
    const rows=new Map<ReviewVersion,Map<string,string>>(),elsewhere=new Map<string,Map<string,boolean>>();
    const real=(version:ReviewVersion)=>{let held=rows.get(version);
      if(!held)rows.set(version,held=new Map(db.prepare('SELECT page,revision FROM credits WHERE session=?').all(key(version)).map(c=>[c.page as string,c.revision as string])));
      return held;};
    const credited=(version:ReviewVersion,p:Page)=>placed.get(`${version}:${p.id}`)===p.revision||real(version).get(p.id)===p.revision;
    const earlier=(version:ReviewVersion,p:Page)=>{
      if(reads.has(`${other(version)}:${p.id}:${p.revision}`))return true;
      let held=elsewhere.get(p.id);if(!held)elsewhere.set(p.id,held=new Map());
      let found=held.get(`${version}:${p.revision}`);
      if(found===undefined)held.set(`${version}:${p.revision}`,found=!!db.prepare('SELECT session FROM credits WHERE (session=? OR session GLOB ?) AND session!=? AND page=? AND revision=? LIMIT 1').get(s.id,`${s.id}:*`,key(version),p.id,p.revision));
      return found;};
    const preparation=(version:ReviewVersion,page:string)=>this.dependencies.preparation(s,page,graph(version));
    /** `read` means a call comes first: the page's own, or one its preparation still needs. */
    const needs=(version:ReviewVersion,p:Page):'nothing'|'credit'|'read'=>credited(version,p)?'nothing':
      earlier(version,p)&&preparation(version,p.id).slice(0,-1).every(x=>credited(version,x))?'credit':'read';
    const grant=(version:ReviewVersion,p:Page)=>{db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(key(version),p.id,p.revision,this.now());
      rows.get(version)?.set(p.id,p.revision);elsewhere.delete(p.id);};
    const place=(version:ReviewVersion,p:Page,read:boolean)=>{placed.set(`${version}:${p.id}`,p.revision);if(read)reads.add(`${version}:${p.id}:${p.revision}`);};
    // Whether an earlier delivery gave this same text: a mechanical rename
    // keeps the revision but not the link names (#873). Another review
    // version's text is its frozen snapshot; an ordinary read's, the published page.
    const delivered=(version:ReviewVersion,p:Page)=>db.prepare('SELECT session FROM credits WHERE (session=? OR session GLOB ?) AND session!=? AND page=? AND revision=?').all(s.id,`${s.id}:*`,key(version),p.id,p.revision).some(c=>{
      const k=String(c.session).slice(s.id.length+1),at=k.lastIndexOf(':'),review=['old','proposed'].includes(k.slice(at+1))?this.store.get(k.slice(0,at)):undefined;
      const was=review?review.kind==='review'&&review.data.snapshots?this.snapshot(review,k.slice(at+1) as ReviewVersion).get(p.id):undefined:this.store.get<Page>(p.id)?.data;
      return !!was&&sameText(was,p);
    });
    /** `delivered`, counting too a call the list has placed in the other version. */
    const given=(version:ReviewVersion,p:Page)=>{
      const was=reads.has(`${other(version)}:${p.id}:${p.revision}`)?graph(other(version)).get(p.id):undefined;
      return !!was&&sameText(was,p)||delivered(version,p);};
    const forget=()=>{placed.clear();reads.clear();};
    return {graph,credited,preparation,needs,grant,place,forget,delivered,given};
  }
  /** Credit, in order, each page of a path that needs no call: real credit. */
  private credit(l:ReturnType<ReviewDelivery['ledger']>,version:ReviewVersion,path:Page[]) {
    return path.filter(p=>l.needs(version,p)==='credit'&&(l.grant(version,p),true));
  }
  /** The calls a path still needs, in order, each placed on the ledger as if
   * made: a page credited without a call is placed too and not returned. */
  private calls(l:ReturnType<ReviewDelivery['ledger']>,version:ReviewVersion,path:Page[]) {
    return path.filter(p=>{const needs=l.needs(version,p);if(needs!=='nothing')l.place(version,p,needs==='read');return needs==='read';});
  }
  private reviewedPages(r:RecordRow,version:ReviewVersion):Page[]{
    const pages=(version==='old'?r.data.old.filter(Boolean):r.data.candidate) as Page[];
    return r.data.reviewScope==='rules'?pages.filter(p=>r.data.rulePages.includes(p.id)):pages;
  }
  /** The stage's comparison pages in its own order, the candidate's then the
   * retired pages, each as its old version and then its proposed one. */
  private compared(s:RecordRow<Context>,r:RecordRow,l:ReturnType<ReviewDelivery['ledger']>) {
    const pages={old:new Map(this.reviewedPages(r,'old').map(p=>[p.id,p])),proposed:new Map(this.reviewedPages(r,'proposed').map(p=>[p.id,p]))};
    const targets=[...new Set([...pages.proposed.keys(),...pages.old.keys()])].flatMap(id=>(['old','proposed'] as const).flatMap(version=>{
      const p=pages[version].get(id);return p?[{version,page:l.graph(version).get(id)??p}]:[];}));
    return {ids:pages,targets,readable:targets.filter(t=>this.dependencies.allowed(s,t.page.memoir))};
  }
  /** Every review_page call this context still owes for the stage, in an
   * order in which none is withheld and after which the verdict finds nothing
   * unread: each comparison page after the preparation it still lacks, and a
   * comparison page's old version before its proposed one wherever a page
   * needs either. A page already delivered whole here at the same revision is
   * credited by the read that follows it or by the verdict, and is not listed,
   * unless it is a comparison page whose text in this version was never
   * given: a mechanical rename keeps a revision and rewrites its links
   * (#873). That entry is a call like the others, but credit goes by
   * revision, so `unread` counts only the calls an approval waits for. Lists
   * what this context may read; `complete` is false when a comparison page
   * is not. */
  owed(s:RecordRow<Context>,r:RecordRow,l=this.ledger(s,r)) {
    const {ids,targets,readable}=this.compared(s,r,l),reads:OwedRead[]=[];let unread=0;
    const old=new Map(readable.flatMap(t=>t.version==='old'?[[t.page.id,t.page] as const]:[]));
    const spelled=(version:ReviewVersion,page:string)=>this.dependencies.pageSpelling(s.memoir,page,l.graph(version));
    const because=(version:ReviewVersion,p:Page,path:Page[]):OwedRead['because']=>{
      if(ids[version].has(p.id))return {relation:'comparison'};
      // Any other page of a path is there as the parent or a required page of a later one.
      const reason=this.dependencies.reasons([{id:p.id}],path)[0].because;
      if(!reason)throw Error(`Stage preparation ${p.id} prepares no page of its path.`);
      return {...reason,of:spelled(version,reason.of)};
    };
    const walk=(version:ReviewVersion,target:string)=>{
      const path=l.preparation(version,target);
      for(const p of path){
        const state=()=>{const needs=l.needs(version,p);return {needs,text:needs==='credit'&&ids[version].has(p.id)&&!l.given(version,p)};};
        let now=state();
        // A page below can need a comparison page's proposed version first: its old version still goes before.
        const before=version==='proposed'&&(now.needs==='read'||now.text)?old.get(p.id):undefined;
        if(before&&l.needs('old',before)!=='nothing'){walk('old',before.id);now=state();}
        if(now.needs==='nothing')continue;
        const call=now.needs==='read'||now.text;
        l.place(version,p,call);
        if(now.needs==='read')unread++;
        if(call)reads.push({version,id:p.id,page:spelled(version,p.id),title:p.title,proseCharacters:proseLength(p.body),because:because(version,p,path)});
      }
    };
    for(const {version,page} of readable)if(!l.credited(version,page))walk(version,page.id);
    return {reads,unread,complete:readable.length===targets.length};
  }
  /** The approving verdict's reading check: the reads still owed. With none,
   * every comparison page already delivered whole here is credited now that
   * its preparation in that version is (#357), never fetching a whole version. */
  settle(s:RecordRow<Context>,r:RecordRow) {
    const l=this.ledger(s,r),owed=this.owed(s,r,l);
    // The list placed calls nobody made: the grants follow the real rows alone.
    if(!owed.unread&&owed.complete){l.forget();
      for(const {version,page} of this.compared(s,r,l).targets)if(!l.credited(version,page))this.credit(l,version,l.preparation(version,page.id));}
    return owed;
  }
  /** The writer's selected sources, then those the stage's old or proposed
   * pages cite without selecting, each with its size (#712). */
  private reviewSources(s:RecordRow<Context>,r:RecordRow) {
    const selected=new Set<string>(r.data.sources),cited=new Set<string>(r.data.sources);
    for(const p of [...r.data.old.filter(Boolean),...r.data.candidate,...(r.data.retired??[])] as Page[])
      if(this.dependencies.allowed(s,p.memoir))for(const source of citations(p.body).values())cited.add(source);
    return [...cited].flatMap(id=>{const x=this.store.get(id);
      return x&&(x.kind==='source'||mayReadReportSource(this.store,s,x))&&this.dependencies.allowed(s,x.memoir)?[{id,title:x.data.description as string,characters:(x.data.content as string).length,selected:selected.has(id)}]:[];});
  }
  packet(s:RecordRow<Context>,t:RecordRow<Task>,r:RecordRow) {
    for(const p of r.data.preparation as Page[])if(!this.dependencies.allowed(s,p.memoir))fail('unavailable_preparation');
    const previous=r.data.previousReview?this.store.get(`verdict:${t.id}:${r.data.previousReview}`)?.data:null;
    const changed=reviewParagraphCounts(r,'review_page',new Set((r.data.candidate as Page[]).filter(p=>!this.dependencies.allowed(s,p.memoir)).map(p=>p.id)));
    const delta=r.data.dependencyDelta?{dependencyDelta:{...r.data.dependencyDelta,changed:r.data.dependencyDelta.changed.filter((c:{page:string})=>{const p=this.store.get<Page>(c.page);return p&&this.dependencies.allowed(s,p.memoir);}),
      message:'You approved previousReview, and this candidate is identical to it. changed lists every published dependency that changed since or was included unchanged in its scope, with because saying why the stage depends on it and changedParagraphs comparing old with new. Check the candidate against each change, then approve this review or withdraw with findings.'}}:{};
    const revised=r.data.dependencyDelta?()=>({}):this.compareCandidates(s,r,r.data.previousReview);
    const compactIntent=r.data.reviewerPacketVersion===2;
    const packet={review:r.id,reviewScope:r.data.reviewScope??'structural',reviewRound:r.data.reviewRound??1,lastReview:r.data.reviewRound===2,rulePages:r.data.rulePages??[],previousReview:r.data.previousReview??null,previousFindings:previous?.findings??null,
      ...(compactIntent&&r.data.previousReview&&!previous?.findings?{previousFindingsNote:'No findings from the previous review are available to this reviewer task. Assess the current stage independently.'}:{}),
      ...delta,summary:r.data.summary,...(compactIntent?{}:{explanation:r.data.explanation}),
      ...(r.data.companions?{companions:this.dependencies.rules(r.data.companions)}:{}),
      ...(this.planDelivered(s,t,r)?{writerNotesUnchanged:true}:{writerNotes:r.data.explanation}),
      reads:this.owed(s,r).reads,
      retired:(r.data.retired??[]).map((p:Page)=>({id:p.id,title:p.title})),old:this.reviewedPages(r,'old').map((p:Page)=>({id:p.id,title:p.title,proseCharacters:proseLength(p.body)})),proposed:this.reviewedPages(r,'proposed').map((p:Page)=>({id:p.id,title:p.title,proseCharacters:proseLength(p.body),...changed.pages(p.id),...revised(p)})),...changed.note,...(r.data.reviewScope==='rules'?{}:{sources:this.reviewSources(s,r),...deliveredWarnings(r.data.warnings??[])}),
      ...(r.data.reviewScope==='rules'?{}:this.structure(s,r))};
    return packet;
  }
  /** Whether this context already received the stage's writer notes, the
   * writer's public intent, unchanged in an earlier round (#766). */
  private planDelivered(s:RecordRow<Context>,t:RecordRow<Task>,r:RecordRow) {
    for(let x=r;x.data.previousReview;){const p=this.store.get(x.data.previousReview);
      if(!p||p.data.explanation!==r.data.explanation)return false;if(this.store.get(`stage-delivery:${t.id}:${s.id}:${p.id}`))return true;x=p;}
    return false;
  }
  /** Compare against the caller's selected baseline: the independent reviewer's
   * previous stage or the writer's last complete review in this context.
   * One excerpt budget covers all pages. This grants no reading credit. */
  compareCandidates(s:RecordRow<Context>,r:RecordRow,previousId:string|undefined) {
    const previous=previousId?this.store.get(previousId):undefined;
    if(!previous)return ()=>({});
    return stageComparison(previous.data.candidate,(p,version)=>{
      const review=version==='previous'?previous:r;
      return this.dependencies.render(s,p,review.data.snapshots?this.snapshot(review,'proposed'):undefined);
    },p=>this.dependencies.allowed(s,p.memoir));
  }
  /** A structural stage's map (#129): for each page it creates, changes or
   * retires, the title, canonical parent, ordered requirements, child links
   * and doors, plus doors and requirements reaching it from outside the stage,
   * old against proposed. Only IDs and titles from the review's frozen
   * snapshots, limited to what this context may read now: no page text, no
   * reading credit. A value that differs between versions is {old,new}. */
  structure(s:RecordRow<Context>,r:RecordRow,summarizeUnchanged=false):{structure?:unknown} {
    if(!r.data.snapshots)return {};
    // Doors and requirements into the stage are found by scanning each whole version.
    const version=(v:'old'|'proposed')=>new Map<string,Page>([...this.snapshot(r,v).values()].filter(p=>this.dependencies.allowed(s,p.memoir)).map(p=>[p.id,p]));
    const old=version('old'),proposed=version('proposed');
    return {structure:stageStructure(old,proposed,r.data.candidate,r.data.retired??[],summarizeUnchanged)};
  }
  page(s:RecordRow<Context>,t:RecordRow<Task>,r:RecordRow,version:ReviewVersion,page:string,diff=false) {
    const graph=this.snapshot(r,version);
    // An ID, or a [[link]] or name delivered in this context, as read
    // takes; one only the other version holds is named as such (#532).
    const other=version==='old'?'proposed':'old',stage=new StageUnion(graph,this.snapshot(r,other));
    // The requested version's own page by that name comes first: a stage can
    // give one page's old name to another, and the two versions together
    // then hold the name twice, which selects nothing.
    const own=(()=>{try{return this.dependencies.readTarget(s,page,graph);}catch(error){if(error instanceof MemoirError&&error.code==='unavailable')return undefined;throw error;}})();
    page=own??this.dependencies.readTarget(s,page,stage);
    if(!graph.has(page)&&stage.has(page)&&this.dependencies.allowed(s,stage.get(page)!.memoir))fail('review_page_version',{page,version:other});
    if(!graph.has(page)||!this.dependencies.allowed(s,graph.get(page)!.memoir))fail('unavailable');
    const l=this.ledger(s,r),path=l.preparation(version,page);
    // Preparation already delivered whole here is credited too, in order and
    // only after its own preparation in this version, rather than one call
    // per page (#357).
    const creditedPreparation=this.credit(l,version,path.slice(0,-1)).map(prep=>({id:prep.id,title:prep.title,revision:prep.revision}));
    const receipt=creditedPreparation.length?{creditedPreparation}:{};
    if(creditedPreparation.length)this.dependencies.event(s.memoir,s.actor,'memoir',t.id,'review_preparation_credited',{session:s.id,review:r.id,version,page,creditedPreparation});
    // Withheld: the preparation that needs a call, in order. What the first
    // of those reads will credit without one is not listed.
    const missing=this.calls(l,version,path.slice(0,-1));
    if(missing.length)return {status:'withheld' as const,missing:missing.map(p=>({id:p.id,page:this.dependencies.pageSpelling(s.memoir,p.id,graph),title:p.title,proseCharacters:proseLength(p.body)})),
      nextRead:{operation:'review_page',arguments:{version,page:this.dependencies.pageSpelling(s.memoir,missing[0].id,graph)}},
      remainingDelivery:{pages:missing.length+1,proseCharacters:[...missing,graph.get(page)!].reduce((n,p)=>n+proseLength(p.body),0)},version,...receipt};
    const p=graph.get(page)!,already=l.delivered(version,p);
    l.grant(version,p);
    // Asked for, the advisory old-to-proposed comparison of this stage page (#130).
    const oldGraph=diff?this.snapshot(r,'old'):undefined,proposedGraph=diff?this.snapshot(r,'proposed'):undefined;
    const old=oldGraph?.get(page),proposed=proposedGraph?.get(page);
    const comparison:{changedParagraphs?:ParagraphChanges}=old&&proposed?{changedParagraphs:paragraphChanges(this.dependencies.render(s,old,oldGraph),this.dependencies.render(s,proposed,proposedGraph),requestedParagraphsLimit,requestedParagraphsLimit)}:{};
    if(already){const result={status:'already_delivered' as const,version,page,revision:p.revision,title:p.title,proseCharacters:proseLength(p.body),...receipt,...comparison,
      message:'This exact revision was already delivered whole in this context, so its text is not repeated. It is now credited for this version too.'};
      this.dependencies.event(s.memoir,s.actor,'memoir',t.id,'review_page_delivered',{session:s.id,review:r.id,...result});return result;}
    const result={status:'delivered' as const,version,page,revision:p.revision,proseCharacters:proseLength(p.body),...receipt,markdown:this.dependencies.render(s,p,graph),...comparison};
    this.dependencies.rememberLinks(s,p,graph);
    this.dependencies.event(s.memoir,s.actor,'memoir',t.id,'review_page_delivered',{session:s.id,review:r.id,...result});return result;
  }
}
