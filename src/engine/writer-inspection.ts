/** The writer's exact, context-local inspection of a frozen review. Preparing
 * this view confers no independent approval and writes no public pages. */
import {digest,row,type RecordRow,type Store} from '../store.ts';
import type {Page} from '../pages.ts';
import {writerChanges,type WriterChange} from '../writer-changes.ts';
import type {Context} from './core.ts';

type Session=RecordRow<Context>;
type Render=(session:Session,page:Page,review?:RecordRow)=>string;
interface Baseline {page:Page;text:string;fromReview?:string;fromDraft?:true}
export interface WriterPagePlan {
  presentation:string; baseline?:string; fromReview?:string; fromDraft?:true;
  changes?:WriterChange[]; inline?:true; inspect?:string;
}
const excerptBudget=6000;

export class WriterInspection {
  private readonly store:Store;
  private readonly render:Render;
  constructor(store:Store,render:Render){this.store=store;this.render=render;}

  /** Same revision may render differently after a link rename. A save or
   * inherited preparation credit does not establish a delivered baseline. */
  remember(s:Session,p:Page,markdown:string,draft=false) {
    if(!s.data.task||s.memoir!==p.memoir||!['editor','report'].includes(s.data.role))return;
    const proof={page:p.id,revision:p.revision,presentation:digest(markdown)};
    const key=draft?`${s.id}:last-read-draft:${p.id}`:`${s.id}:writer-text:${p.id}:${p.revision}`;
    this.store.put(row('read-version',key,s.memoir,draft?{...proof,draft:p}:proof,s.id,p.id));
  }
  proof(s:Session,p:string,revision:string){
    return this.store.get(`${s.id}:writer-text:${p}:${revision}`)?.data.presentation as string|undefined;
  }
  private baseline(s:Session,p:Page,proof:string|undefined,review?:RecordRow):Baseline|undefined {
    if(!proof)return;
    const text=this.render(s,p,review);
    if(digest(text)===proof)return {page:p,text};
  }
  /** Most recent fully inspected review first; a rebased page is compared
   * to the current published page the writer just checked. An actual draft
   * read can also represent a broad rewrite followed by a small correction. */
  private *baselines(s:Session,p:Page,review:RecordRow,previous?:RecordRow):Generator<Baseline>{
    if(previous&&!review.data.rebased?.some((item:{page:string})=>item.page===p.id)){
      const was=(previous.data.candidate as Page[]).find(q=>q.id===p.id);
      const from=was&&this.baseline(s,was,previous.data.writerPages?.[p.id]?.presentation,previous);
      if(from)yield {...from,fromReview:previous.id};
    }
    const published=this.store.get<Page>(p.id);
    if(published?.kind==='page'&&published.state==='active'){
      const from=this.baseline(s,published.data,this.proof(s,p.id,published.data.revision));
      if(from)yield from;
    }
    const draft=this.store.get(`${s.id}:last-read-draft:${p.id}`)?.data;
    const from=draft?.draft&&this.baseline(s,draft.draft,draft.presentation);
    if(from)yield {...from,fromDraft:true};
  }
  /** A reorganization can redistribute prose between a moved or retired
   * page and its parents. Name the edited participants for inspection. A
   * pure move is already visible in the stage structure and repeats no prose. */
  private placementChanges(r:RecordRow,candidate:Page[]) {
    const related=new Set<string>();
    if(r.data.reviewScope!=='structural')return related;
    for(const p of candidate){
      const old=this.store.get<Page>(p.id)?.data;
      if(old?.parent===p.parent)continue;
      related.add(p.id);
      if(old?.parent)related.add(old.parent);
      if(p.parent)related.add(p.parent);
    }
    for(const p of r.data.retired??[])if(p.parent)related.add(p.parent);
    return related;
  }
  private pagePlans(s:Session,r:RecordRow,previous?:RecordRow) {
    const plans:Record<string,WriterPagePlan>={};
    const candidate=r.data.candidate as Page[];
    const placements=this.placementChanges(r,candidate);
    let budget=excerptBudget;
    for(const p of candidate){
      const text=this.render(s,p,r),plan:WriterPagePlan={presentation:digest(text)};
      let known=false;
      for(const base of this.baselines(s,p,r,previous)){
        known=true;
        const changes=writerChanges(base.text,text,budget);
        if(!changes)continue;
        if(placements.has(p.id)&&changes.length){
          plan.inspect='Inspect the wording together with the changed page placement shown in structure.';
          break;
        }
        plan.baseline=base.page.revision;plan.changes=changes;
        if(base.fromReview)plan.fromReview=base.fromReview;
        if(base.fromDraft)plan.fromDraft=true;
        budget-=JSON.stringify(changes).length;
        break;
      }
      if(!plan.inspect&&!plan.changes&&this.proof(s,p.id,p.revision)===plan.presentation){
        plan.baseline=p.revision;plan.changes=[];
      }
      if(!plan.inspect&&!plan.changes){
        plan.inspect=known?'Check the complete proposed wording.':'No exact baseline for this page was read in this context.';
      }
      plans[p.id]=plan;
    }
    return plans;
  }
  plan(s:Session,r:RecordRow,previous?:RecordRow) {
    const plans=this.pagePlans(s,r,previous);
    r.data.writerPages=plans;
    // Older bounded overviews must keep their original bytes across an upgrade.
    r.data.writerOverviewVersion=4;
    if(r.data.unchanged){
      r.data.unchanged.pages=r.data.unchanged.pages.filter((id:string)=>plans[id]?.fromReview===previous?.id&&plans[id]?.changes?.length===0);
      if(!r.data.unchanged.pages.length)delete r.data.unchanged;
    }
    this.store.put(r);
  }
  /** A retained stage belongs to the task. Freeze its overview separately for
   * each successor so reading another page between parts cannot change the bytes. */
  pages(s:Session,r:RecordRow,prepare=false):Record<string,WriterPagePlan>|undefined {
    if(!r.data.writerPages||r.data.session===s.id)return r.data.writerPages;
    const key=`${s.id}:publication-plan:${r.id}`;
    const saved=this.store.get(key);
    if(saved||!prepare)return saved?.data.pages;
    const pages=this.pagePlans(s,r);
    this.store.put(row('read-version',key,s.memoir,{pages},s.id,r.id));
    return pages;
  }
  unread(s:Session,r:RecordRow) {
    if(!r.data.writerPages)return [];
    const plans=this.pages(s,r);
    return (r.data.candidate as Page[]).filter(p=>{
      const plan=plans?.[p.id];
      return !plan?.inline&&plan?.changes===undefined&&
        !this.store.get(`${s.id}:inspection:publication-page:${r.id}:${p.id}`)?.data.complete;
    });
  }
  inspected(s:Session,r:RecordRow) {
    const needsOverview=r.data.boundedInspection||s.id!==r.data.session;
    return (!needsOverview||this.store.get(`${s.id}:inspection:publication:${r.id}`)?.data.complete)&&!this.unread(s,r).length;
  }
}
