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
interface ReviewDeliveryDependencies {
  store:Store;
  now:()=>string;
  allowed:(context:RecordRow<Context>,memoir:string)=>boolean;
  preparation:(context:RecordRow<Context>,page:string,graph:Map<string,Page>)=>Page[];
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
  /** Reading credit for one frozen version of a reviewer's stage. The same
   * revision already delivered whole in this intact context, as the other
   * version or an ordinary read, needs no reread once its own preparation in
   * this version is credited (#352, #357). */
  private reviewCredits(s:RecordRow<Context>,r:RecordRow,version:ReviewVersion) {
    const graph=this.snapshot(r,version),credit=`${s.id}:${r.id}:${version}`;
    const credited=(p:Page)=>this.store.db.prepare('SELECT revision FROM credits WHERE session=? AND page=?').get(credit,p.id)?.revision===p.revision;
    const earlier=(p:Page)=>!!this.store.db.prepare('SELECT session FROM credits WHERE (session=? OR session GLOB ?) AND session!=? AND page=? AND revision=? LIMIT 1').get(s.id,`${s.id}:*`,credit,p.id,p.revision);
    const grant=(p:Page)=>this.store.db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(credit,p.id,p.revision,this.now());
    // Whether that earlier delivery gave this same text: a mechanical rename
    // keeps the revision but not the link names (#873). Another review
    // version's text is its frozen snapshot; an ordinary read's, the published page.
    const delivered=(p:Page)=>this.store.db.prepare('SELECT session FROM credits WHERE (session=? OR session GLOB ?) AND session!=? AND page=? AND revision=?').all(s.id,`${s.id}:*`,credit,p.id,p.revision).some(c=>{
      const key=String(c.session).slice(s.id.length+1),at=key.lastIndexOf(':'),review=['old','proposed'].includes(key.slice(at+1))?this.store.get(key.slice(0,at)):undefined;
      const was=review?review.kind==='review'&&review.data.snapshots?this.snapshot(review,key.slice(at+1) as 'old'|'proposed').get(p.id):undefined:this.store.get<Page>(p.id)?.data;
      return !!was&&sameText(was,p);
    });
    // Credit an already delivered page, after its preparation, without text.
    const settle=(p:Page):boolean=>this.dependencies.allowed(s,p.memoir)&&(credited(p)||earlier(p)&&this.dependencies.preparation(s,p.id,graph).slice(0,-1).every(settle)&&(grant(p),true));
    return {graph,credited,earlier,grant,settle,delivered};
  }
  /** The stage pages of one version this context must still read, and the
   * other preparation they need, both in delivery order (#357). A page already
   * delivered whole here is omitted when its preparation is credited, delivered
   * or listed itself; the verdict credits it then. */
  private reviewedPages(r:RecordRow,version:ReviewVersion):Page[]{
    const pages=(version==='old'?r.data.old.filter(Boolean):r.data.candidate) as Page[];
    return r.data.reviewScope==='rules'?pages.filter(p=>r.data.rulePages.includes(p.id)):pages;
  }
  private reviewReading(s:RecordRow<Context>,r:RecordRow,version:ReviewVersion) {
    const {graph,credited,earlier}=this.reviewCredits(s,r,version);
    const stage=this.reviewedPages(r,version).map(p=>graph.get(p.id)??p),ids=new Set(stage.map(p=>p.id));
    const covered=new Map<string,boolean>(),cover=(p:Page):boolean=>{
      if(!covered.has(p.id))covered.set(p.id,credited(p)||earlier(p)&&this.dependencies.preparation(s,p.id,graph).slice(0,-1).every(x=>ids.has(x.id)||cover(x)));
      return covered.get(p.id)!;};
    const listed=new Set(stage.filter(p=>!cover(p)).map(p=>p.id)),order=new Map<string,Page>();
    for(const p of stage)if(listed.has(p.id))for(const x of this.dependencies.preparation(s,p.id,graph))if(!order.has(x.id)&&(listed.has(x.id)||!ids.has(x.id)&&!cover(x)))order.set(x.id,x);
    const orderedIds=[...order.keys()],pages=orderedIds.filter(id=>listed.has(id));
    const preparation=[...order.values()].filter(p=>!listed.has(p.id));
    // Stop at the first comparison page. Later reads may credit the other version.
    const firstReads=orderedIds.slice(0,orderedIds.indexOf(pages[0])+1).map(page=>({version,page}));
    return {pages,preparation:preparation.map(p=>({id:p.id,title:p.title,proseCharacters:proseLength(p.body)})),firstReads};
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
    const reading={old:this.reviewReading(s,r,'old'),proposed:this.reviewReading(s,r,'proposed')},
      changed=reviewParagraphCounts(r,'review_page',new Set((r.data.candidate as Page[]).filter(p=>!this.dependencies.allowed(s,p.memoir)).map(p=>p.id)));
    const delta=r.data.dependencyDelta?{dependencyDelta:{...r.data.dependencyDelta,changed:r.data.dependencyDelta.changed.filter((c:{page:string})=>{const p=this.store.get<Page>(c.page);return p&&this.dependencies.allowed(s,p.memoir);}),
      message:'You approved previousReview, and this candidate is identical to it. changed lists every published dependency that changed since or was included unchanged in its scope, with because saying why the stage depends on it and changedParagraphs comparing old with new. Check the candidate against each change, then approve this review or withdraw with findings.'}}:{};
    const revised=r.data.dependencyDelta?()=>({}):this.compareCandidates(s,r,r.data.previousReview);
    const compactIntent=r.data.reviewerPacketVersion===2;
    const packet={review:r.id,reviewScope:r.data.reviewScope??'structural',reviewRound:r.data.reviewRound??1,lastReview:r.data.reviewRound===2,rulePages:r.data.rulePages??[],previousReview:r.data.previousReview??null,previousFindings:previous?.findings??null,
      ...(compactIntent&&r.data.previousReview&&!previous?.findings?{previousFindingsNote:'No findings from the previous review are available to this reviewer task. Assess the current stage independently.'}:{}),
      ...delta,summary:r.data.summary,...(compactIntent?{}:{explanation:r.data.explanation}),
      ...(r.data.companions?{companions:this.dependencies.rules(r.data.companions)}:{}),
      ...(this.planDelivered(s,t,r)?{writerNotesUnchanged:true}:{writerNotes:r.data.explanation}),
      firstReads:reading.old.firstReads.length?reading.old.firstReads:reading.proposed.firstReads,
      readingRequired:{old:reading.old.pages,proposed:reading.proposed.pages},preparationRequired:{old:reading.old.preparation,proposed:reading.proposed.preparation},
      ...(reading.old.preparation.length||reading.proposed.preparation.length?{
        preparationNote:'Use firstReads in order with review_page. Then request the remaining comparison pages directly. The preparation lists overlap when the versions share ancestors; review_page credits unchanged reads.',
      }:{}),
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
    page=this.dependencies.readTarget(s,page,stage);
    if(!graph.has(page)&&stage.has(page)&&this.dependencies.allowed(s,stage.get(page)!.memoir))fail('review_page_version',{page,version:other});
    if(!graph.has(page)||!this.dependencies.allowed(s,graph.get(page)!.memoir))fail('unavailable');
    const path=this.dependencies.preparation(s,page,graph),{credited,earlier,grant,delivered}=this.reviewCredits(s,r,version);
    // Preparation already delivered whole here is credited too, in order and
    // only after its own preparation in this version, rather than one call
    // per page (#357).
    const creditedPreparation:{id:string;title:string;revision:string}[]=[];
    for(const prep of path.slice(0,-1))if(!credited(prep)&&earlier(prep)&&this.dependencies.preparation(s,prep.id,graph).slice(0,-1).every(credited)){
      grant(prep);creditedPreparation.push({id:prep.id,title:prep.title,revision:prep.revision});
    }
    const receipt=creditedPreparation.length?{creditedPreparation}:{};
    if(creditedPreparation.length)this.dependencies.event(s.memoir,s.actor,'memoir',t.id,'review_preparation_credited',{session:s.id,review:r.id,version,page,creditedPreparation});
    const missing=path.slice(0,-1).filter(p=>!credited(p));
    if(missing.length)return {status:'withheld' as const,missing:missing.map(p=>({id:p.id,page:this.dependencies.pageSpelling(s.memoir,p.id,graph),title:p.title,proseCharacters:proseLength(p.body)})),
      nextRead:{operation:'review_page',arguments:{version,page:this.dependencies.pageSpelling(s.memoir,missing[0].id,graph)}},
      remainingDelivery:{pages:missing.length+1,proseCharacters:[...missing,graph.get(page)!].reduce((n,p)=>n+proseLength(p.body),0)},version,...receipt};
    const p=graph.get(page)!,already=delivered(p);
    grant(p);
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
  /** Verdict preparation settles exact earlier deliveries, never fetching a whole version. */
  unread(s:RecordRow<Context>,r:RecordRow) {
    return (['old','proposed'] as const).flatMap(version=>{const {graph,settle}=this.reviewCredits(s,r,version);
      return this.reviewedPages(r,version).filter(p=>!settle(graph.get(p.id)??p)).map(p=>({version,page:p.id,title:p.title}));});
  }
}
