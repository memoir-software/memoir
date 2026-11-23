/** Unit-local editorial policy, delivered separately from ordinary exploration.
 * Publication retains the exact paths and policy texts observed by its writer. */
import {digest,fail,id,row,type RecordRow} from './store.ts';
import type {Engine,Context,Task} from './engine/core.ts';
import type {Page} from './pages.ts';
import {parseRuleDocument,ruleDocument,rulesFromText} from './editorial-rule-document.ts';
import {handleFor,resolveHandle} from './handles.ts';
import {applyPassageEdits} from './pages.ts';
import {paragraphChanges,changedParagraphsLimit} from './paragraph-diff.ts';
export type CompanionPathEntry={page:string;parent:string|null;revision:string|null;text:string|null;scope?:'page'|'subtree'};
export type CompanionPreparation={page:string;base:string|null;old:CompanionPathEntry[];proposed:CompanionPathEntry[];fingerprint:string};
export type CompanionMutation={page:string;text:string|null;base:string|null;preparation:CompanionPreparation;retired?:true};
export type CompanionReview={mutations:CompanionMutation[];paths:CompanionPreparation[];authority:{task:string;policy:boolean;mode:'authorized-policy'|'apply-policy'}};
const ambiguousParent=':ambiguous-parent:';
/** Project canonical policy without allowing local rules into descendants. */
export function companionText(data:{text?:string|null}|undefined,local=true):string|null {
  const rules=rulesFromText(data?.text);if(!rules)return null;
  const here=!!rules.thisPage.trim()||!!rules.exclusions?.some(e=>e.scope==='this-page'),below=!!rules.everythingBelow.trim()||!!rules.exclusions?.some(e=>e.scope==='subtree');
  if(!below&&(!local||!here))return null;
  if(local)return ruleDocument(rules);
  return ['# Everything below',rules.everythingBelow.trim(),...(rules.exclusions??[]).filter(e=>e.scope==='subtree')
    .map(e=>`## Exclusion (owner message: ${e.message})\n\n${e.text.trim()}`)].filter(Boolean).join('\n\n');
}
/** One rule text that governs a page: an entry of its canonical path whose
 * text applies there. Ancestors without applicable text govern nothing. */
type Governing={page:string;revision:string|null;scope?:'page'|'subtree'};
/** Deliver the policy that governs each affected page, grouped: pages with
 * the same old and proposed governing texts share one entry, and each text
 * is delivered once. Ancestors without applicable text, preparation
 * fingerprints and bases are not repeated per page; the retained record
 * keeps the complete paths as evidence. A whole canonical path per page made
 * delivery grow with subtree size times depth (incident of 2026-11-17). */
function presentation(){
  const guidance=new Map<string,Governing&{text:string}>();
  const governing=(path:CompanionPathEntry[],deliver=true):Governing[]=>path.filter(e=>e.text!==null).map(({text,page,revision,scope})=>{
    if(deliver)guidance.set(JSON.stringify([page,revision,scope]),{page,revision,scope,text:text!});return {page,revision,scope};});
  const groups=<T>(items:{page:string;value:T}[])=>{
    const held=new Map<string,{pages:string[]}&T>();
    for(const {page,value} of items){const key=JSON.stringify(value),group=held.get(key);if(group)group.pages.push(page);else held.set(key,{pages:[page],...value});}
    return [...held.values()];
  };
  return {governing,groups,guidance:()=>[...guidance.values()]};
}
export class Companions {
  private e:Engine;
  constructor(e:Engine){this.e=e;}
  private get store(){return this.e.store;}
  enabled(s:RecordRow<Context>){return !!this.store.unit&&[this.store.unit.memoir,this.store.unit.editor.scope].includes(s.memoir);}
  private indexes=new WeakMap<Map<string,Page>,{generation:number;old:Map<string,Page>;before:Map<string,string>;after:Map<string,string>;children:Map<string,string[]>}>();
  private index(graph:Map<string,Page>,memoir:string){
    const prior=this.indexes.get(graph);if(prior?.generation===this.store.generation)return prior;
    const old=new Map(this.store.list<Page>('page',{memoir,state:'active'}).map(r=>[r.id,r.data]));
    // Incomplete branch drafts may temporarily give another page two parents.
    // Refuse only when that ambiguity is on the path being prepared; ordinary
    // graph validation still refuses every ambiguous candidate at review.
    const parents=(pages:Map<string,Page>)=>{const result=new Map<string,string>();for(const p of pages.values())for(const l of p.links)if(!l.door)result.set(l.target,result.has(l.target)?ambiguousParent:p.id);return result;};
    const before=parents(old),after=parents(graph),children=new Map<string,string[]>();
    for(const [child,parent] of after){const held=children.get(parent)??[];held.push(child);children.set(parent,held);}
    const value={generation:this.store.generation,old,before,after,children};this.indexes.set(graph,value);return value;
  }
  private path(page:string,graph:Map<string,Page>,parents:Map<string,string>,parent?:string,mutations:Map<string,CompanionMutation>=new Map()):CompanionPathEntry[]{
    const result:CompanionPathEntry[]=[],seen=new Set<string>();let key:string|null=page;
    while(key){
      if(seen.has(key))fail('preparation_cycle');seen.add(key);
      const p=graph.get(key),next:string|null=key===page&&parent!==undefined?parent:parents.get(key)??p?.parent??null;
      if(next===ambiguousParent)fail('canonical_parent');
      if(!p&&key!==page)fail('unavailable');
      const c=this.store.get(`companion:${key}`),draft=mutations.get(key);
      const policy=draft??(c?.state==='active'?c.data:undefined);
      result.unshift({page:key,parent:next,revision:draft?digest(JSON.stringify([draft.page,draft.base,draft.text])):c?.data.revision??null,text:companionText(policy,key===page),scope:key===page?'page':'subtree'});key=next;
    }
    return result;
  }
  state(s:RecordRow<Context>,page:string,graph:Map<string,Page>,parent?:string){
    const index=this.index(graph,s.memoir),current=index.old.get(page),candidate=graph.get(page);
    if(current&&current.memoir!==s.memoir||candidate&&candidate.memoir!==s.memoir)fail('write_authority');
    const retired=this.store.get(`${this.e.draftOwner(s)}:retire:${page}`)?.state==='active';
    const mutations=new Map(this.drafts(s).map(d=>[d.parent,d.data as CompanionMutation]));
    const state={page,base:current?.revision??null,old:current?this.path(page,index.old,index.before):[],proposed:retired?[]:this.path(page,graph,index.after,parent,mutations)};
    // A parent's local policy can change its document revision without changing
    // the inherited guidance this writer prepared. Bind edit credit to that
    // exact scoped text (including exclusions), ancestry and published base;
    // the target's own rule revision still binds. Keep full revision evidence
    // in state: review/current must still compare the exact reviewed paths.
    const prepared=(path:CompanionPathEntry[])=>path.map(entry=>{
      if(entry.scope!=='subtree')return entry;
      const {revision:_,...projection}=entry;return projection;
    });
    return {...state,fingerprint:digest(JSON.stringify({...state,old:prepared(state.old),proposed:prepared(state.proposed)}))};
  }
  prepare(s:RecordRow<Context>,page:string,graph:Map<string,Page>,parent?:string){
    if(!this.enabled(s))fail('companions_unavailable');
    const state=this.state(s,page,graph,parent);
    this.store.put(row('edit-preparation',`${s.id}:edit:${page}`,s.memoir,state,s.id,page));
    return state;
  }
  private assembled(path:CompanionPathEntry[]){return path.filter(p=>p.text).map(p=>({page:p.page,revision:p.revision,text:p.text!}));}
  private deliveryKey(s:RecordRow<Context>,entry:CompanionPathEntry){
    return s.id+':rules-delivery:'+digest(JSON.stringify([entry.page,entry.revision,entry.scope,entry.text]));
  }
  private deliverRules(s:RecordRow<Context>,entries:CompanionPathEntry[]){
    return entries.filter(entry=>{
      const key=this.deliveryKey(s,entry);
      if(this.store.get(key))return false;
      this.store.put(row('rules-delivery',key,s.memoir,{},s.id,entry.page));return true;
    });
  }
  preparationDelivery(s:RecordRow<Context>,state:CompanionPreparation){
    const guidance=new Map([...state.old,...state.proposed].map(entry=>[this.deliveryKey(s,entry),entry]));
    const delivered=this.deliverRules(s,[...guidance.values()]).filter(entry=>entry.text);
    const included=new Set(delivered.map(entry=>this.deliveryKey(s,entry)));
    const describe=(entry:CompanionPathEntry)=>{
      const {text,...reference}=entry;
      const ruleText=text
        ?(included.has(this.deliveryKey(s,entry))?'included':'previously_delivered')
        :(entry.revision===null?'absent':'none_applicable');
      return {...reference,ruleText};
    };
    return {...state,old:state.old.map(describe),proposed:state.proposed.map(describe),
      rules:delivered.map(p=>`Rules from ${p.page} (revision ${p.revision}):\n\n${p.text}`).join('\n\n')};
  }
  /** Refer to the rule the scribe actually received, even if it has since changed. */
  preparedRule(s:RecordRow<Context>,page:string,revision:string){
    const retained=this.store.get(revision);
    const preparation=this.store.get<CompanionPreparation>(s.id+':edit:'+page);
    const path=preparation?[...preparation.data.old,...preparation.data.proposed]:[];
    const entry=path.find(p=>p.revision===revision&&p.text&&p.page===retained?.parent&&this.store.get(this.deliveryKey(s,p)));
    if(retained?.kind!=='companion-revision'||retained.memoir!==s.memoir||!entry)
      fail('unavailable','Use a rule revision delivered by edit_prepare for the affected page.');
    return {page:entry.page,revision,scope:entry.scope==='subtree'?'subtree' as const:'document' as const};
  }
  receivedDocument(s:RecordRow<Context>,page:string){
    const c=this.store.get(`companion:${page}`);
    this.deliverRules(s,[{page,parent:null,revision:c?.data.revision??null,text:companionText(c?.state==='active'?c.data:undefined),scope:'page'}]);
  }
  /** Automatic editor reading is policy delivery, not edit preparation. */
  reading(s:RecordRow<Context>,page:Page,graph:Map<string,Page>){
    if(s.data.role!=='editor'||!this.store.unit||![this.store.unit.memoir,this.store.unit.editor.scope].includes(page.memoir))return undefined;
    if(page.memoir!==s.memoir)graph=new Map(this.store.list<Page>('page',{memoir:page.memoir,state:'active'}).map(r=>[r.id,r.data]));
    const index=this.index(graph,page.memoir),mutations=page.memoir===s.memoir?new Map(this.drafts(s).map(d=>[d.parent,d.data as CompanionMutation])):new Map();
    return this.assembled(this.deliverRules(s,this.path(page.id,graph,index.after,undefined,mutations)));
  }
  /** Only a changed page's own local rules trigger nonstructural review. */
  reviewPages(s:RecordRow<Context>,graph:Map<string,Page>):string[]{
    if(!this.enabled(s))return [];
    return this.store.list('draft',{actor:this.e.draftOwner(s),state:'active'}).map(d=>d.parent).filter(page=>{
      if(!graph.has(page))return false;
      const rules=rulesFromText((this.drafts(s).find(d=>d.parent===page)?.data??this.store.get(`companion:${page}`)?.data)?.text);
      return !!rules&&(!!rules.thisPage.trim()||!!rules.exclusions?.some(e=>e.scope==='this-page'));
    });
  }
  requiresReview(s:RecordRow<Context>,graph:Map<string,Page>){return this.reviewPages(s,graph).length>0;}
  require(s:RecordRow<Context>,page:string,graph:Map<string,Page>){
    if(!this.enabled(s))return;
    const state=this.state(s,page,graph),credit=this.store.get(`${s.id}:edit:${page}`);
    if(credit?.data.fingerprint!==state.fingerprint)fail('edit_preparation_required',JSON.stringify({error:'edit_preparation_required',page,next:{operation:'edit_prepare',arguments:{page}},message:'Read the current old and proposed canonical companion paths before editing or reviewing.'}));
    return state;
  }
  drafts(s:RecordRow<Context>){return this.store.list('companion-draft',{actor:this.e.draftOwner(s),state:'active'});}
  draft(s:RecordRow<Context>,page:string,markdown:string,graph:Map<string,Page>){
    if(!this.enabled(s))fail('companions_unavailable');
    if(!this.e.structuralWriter(s))fail('companion_policy_authority','Only an editor may change editorial policy.');
    const target=graph.get(page);if(!target||target.memoir!==s.memoir)fail('unavailable');
    const preparation=this.require(s,page,graph)!;
    const rules=parseRuleDocument(markdown);
    for(const exclusion of rules.exclusions??[]){exclusion.message=String(resolveHandle(this.store,exclusion.message));this.ownerEvidence(s,exclusion.message);}
    const text=rules.thisPage||rules.everythingBelow||rules.exclusions?.length?ruleDocument(rules):null;
    if(text!==null&&(!text||text.length>(page===this.e.memoir(s.memoir).data.index?4000:2000)))fail('companion_size');
    const held=this.drafts(s).find(d=>d.parent===page);if(held)this.requireDraft(s,held);
    const mutation={page,text,base:this.store.get(`companion:${page}`)?.data.revision??null,preparation};
    this.store.put(row('companion-draft',`${this.e.draftOwner(s)}:companion:${page}`,s.memoir,mutation,this.e.draftOwner(s),page));
    this.creditDraft(s,page,mutation);
    // The author received its own exact new text. Other actual write targets
    // still need preparation; inherited-only scope arrives in review.
    this.prepare(s,page,graph);
    return {page,document:'editorial-rules' as const,status:'draft' as const,revision:this.version(mutation)};
  }
  private version(data:unknown){return digest(JSON.stringify(data));}
  private baseChange(mutation:CompanionMutation){
    const current=this.store.get(`companion:${mutation.page}`),revision=current?.data.revision??null;
    if(revision===mutation.base)return undefined;
    const before=mutation.base?this.store.get(mutation.base):undefined;
    return {page:mutation.page,document:'editorial-rules',baseRevision:mutation.base,currentRevision:revision,
      ...(!mutation.base||before?.kind==='companion-revision'?{changedParagraphs:paragraphChanges(this.markdown(before?.data??{}),this.markdown(current?.data??{}),changedParagraphsLimit,changedParagraphsLimit)}:{}),
      next:[{operation:'base_read',arguments:{page:mutation.page,document:'editorial-rules'}},{operation:'draft_read',arguments:{page:mutation.page,document:'editorial-rules',diff:true}}],
      message:'Published editorial rules changed. Read the current rules and retained draft, reconcile their meaning, then rewrite or revert and edit again before a fresh publication review. Nothing was published.'};
  }
  markdown(data:{text?:string|null},scope=''){return ruleDocument(rulesFromText(data.text),id=>(scope?scope+'/':'')+handleFor(this.store,'m',id));}
  placement(page:string){
    const current=this.store.get(`companion:${page}`),rules=rulesFromText(current?.state==='active'?current.data.text:null);
    return {document:'editorial-rules',revision:current?.data.revision??null,scopes:rules?[...(rules.thisPage.trim()||rules.exclusions?.some(e=>e.scope==='this-page')?['this-page']:[]),...(rules.everythingBelow.trim()||rules.exclusions?.some(e=>e.scope==='subtree')?['subtree']:[])]:[]};
  }
  edit(s:RecordRow<Context>,page:string,revision:string|undefined,edits:{old:string;new:string}[],graph:Map<string,Page>){
    this.require(s,page,graph);
    const held=this.drafts(s).find(d=>d.parent===page),published=this.store.get(`companion:${page}`);
    if(held)this.requireDraft(s,held);
    const currentRevision=held?this.version(held.data):published?.data.revision??null;
    const changed=held&&this.baseChange(held.data);if(changed)fail('edit_base',changed);
    if(revision!==undefined&&revision!==currentRevision)fail('edit_base',{page,document:'editorial-rules',currentRevision,message:'Use the revision and exact passages from the current rules or your retained draft.'});
    return this.draft(s,page,applyPassageEdits(this.markdown(held?.data??published?.data??{}),edits),graph);
  }
  private ownerEvidence(s:RecordRow<Context>,message:string){
    const home=this.store.unit.memoir,m=this.store.get(message),authority=m?.data.ownerAuthority;
    if(m?.kind!=='message'||m.memoir!==home||m.data.kind!=='message'||m.data.recipient!==`editor:${home}`||authority?.memoir!==home||authority.account!==m.data.sender)
      fail('companion_owner_evidence','An exclusion needs a retained message sent by this memoir’s owner to its editor, with recorded owner authority. A report, assignment or unstamped historical message is not that evidence.');
  }
  private creditDraft(s:RecordRow<Context>,page:string,data:unknown){this.store.put(row('companion-draft-credit',`${s.id}:companion-credit:${page}`,s.memoir,{digest:digest(JSON.stringify(data))},s.id,page));}
  private requireDraft(s:RecordRow<Context>,draft:RecordRow){if(this.store.get(`${s.id}:companion-credit:${draft.parent}`)?.data.digest!==digest(JSON.stringify(draft.data)))fail('companion_draft_unread',{page:draft.parent,next:{operation:'draft_read',arguments:{page:draft.parent,document:'editorial-rules'}},message:'Read retained editorial rules before replacing or reviewing them.'});}
  readDraft(s:RecordRow<Context>,page:string){
    const held=this.drafts(s).find(d=>d.parent===page);if(!held)fail('unavailable');this.creditDraft(s,page,held.data);
    const d=held.data as CompanionMutation;
    this.deliverRules(s,[{page,parent:null,revision:digest(JSON.stringify([d.page,d.base,d.text])),scope:'page',text:companionText(d)}]);
    return {page,document:'editorial-rules' as const,status:'delivered' as const,revision:this.version(d),base:d.base,markdown:this.markdown(d),baseChanged:this.baseChange(d),writingCredit:false};
  }
  revert(s:RecordRow<Context>,page:string){const held=this.drafts(s).find(d=>d.parent===page);if(!held)fail('unavailable');held.state='reverted';this.store.put(held);return {page,status:'reverted'};}
  review(s:RecordRow<Context>,graph:Map<string,Page>):CompanionReview|undefined{
    if(!this.enabled(s))return undefined;
    const drafts=this.drafts(s);for(const d of drafts)this.requireDraft(s,d);
    const mutations=drafts.map(d=>d.data as CompanionMutation),retired=this.store.list('retire-draft',{actor:this.e.draftOwner(s),state:'active'}).map(d=>d.parent),touched=new Set([...this.store.list('draft',{actor:this.e.draftOwner(s),state:'active'}).map(d=>d.parent),...mutations.map(d=>d.page),...retired]);
    // Actual edits need their current edit preparation. An inherited-only
    // consequence needs policy inspection, not a read of an unchanged body:
    // the existing full/bounded publication review delivers that complete map.
    const edited=new Set(touched);
    // A moved ancestor changes every descendant's ancestry. A policy mutation
    // reaches descendants only when it changes the text they inherit
    // (Everything below and subtree exclusions): This page rules govern the
    // page alone, and its own path above already shows them.
    const inherited=(m:CompanionMutation)=>{const c=this.store.get(`companion:${m.page}`);return companionText(c?.state==='active'?c.data:undefined,false)!==companionText(m,false);};
    const index=this.index(graph,s.memoir),moved=[...new Set([...index.old.values()].filter(p=>graph.has(p.id)&&(index.before.get(p.id)??null)!==(index.after.get(p.id)??null)).map(p=>p.id).concat(mutations.filter(inherited).map(d=>d.page)))];
    for(let i=0;i<moved.length;i++){const page=moved[i];if(!touched.has(page))touched.add(page);for(const child of index.children.get(page)??[])if(!moved.includes(child))moved.push(child);}
    const paths=[...touched].map(page=>edited.has(page)?this.require(s,page,graph)!:this.state(s,page,graph));
    for(const page of retired){
      if(mutations.some(m=>m.page===page))fail('retirement_drafted','Revert the companion draft before retiring its page. Retirement preserves its old policy and removes the current companion.');
      const current=this.store.get(`companion:${page}`);
      if(current?.state==='active')mutations.push({page,text:null,base:current.data.revision,preparation:paths.find(p=>p.page===page)!,retired:true});
    }
    for(const mutation of mutations){
      const changed=this.baseChange(mutation);if(changed)fail('draft_base_changed',changed);
      for(const exclusion of rulesFromText(mutation.text)?.exclusions??[])this.ownerEvidence(s,exclusion.message);
    }
    const policy=this.e.structuralWriter(s);
    if(mutations.length&&!policy)fail('companion_policy_authority');
    return {mutations,paths,authority:{task:s.data.task!,policy,mode:policy?'authorized-policy':'apply-policy'}};
  }
  current(s:RecordRow<Context>,review:CompanionReview|undefined,graph:Map<string,Page>){
    if(!this.enabled(s))return;
    if(JSON.stringify(this.review(s,graph))!==JSON.stringify(review))fail('stale_review','Companion policy, preparation, task authority or ancestry changed. Prepare and review again.');
  }
  /** Dependency observations may change while the proposed policy stays the
   * same. Mutation/authority changes are a new candidate, never a delta-only
   * approval of an earlier policy. */
  candidate(review:CompanionReview|undefined){return review?JSON.stringify({mutations:review.mutations.map(m=>({page:m.page,text:m.text,retired:m.retired??false})),authority:review.authority}):undefined;}
  /** The reviewed policy for a reader: `affected` groups pages by the texts
   * governing them in the old and proposed versions; `changed` says whether
   * those differ. Optionally only the given pages. */
  delivery(review:CompanionReview,pages?:Set<string>){
    const p=presentation(),paths=pages?review.paths.filter(x=>pages.has(x.page)):review.paths;
    const affected=p.groups(paths.map(x=>{const old=p.governing(x.old),proposed=p.governing(x.proposed);return {page:x.page,value:{changed:JSON.stringify(old)!==JSON.stringify(proposed),old,proposed}};}));
    return {authority:review.authority,mutations:review.mutations.map(({preparation:_,...mutation})=>mutation),affected,guidance:p.guidance()};
  }
  /** Pages whose governing policy differs between two reviews, grouped like
   * delivery. A revision of an ancestor that governs nothing is no change. */
  delta(previous:CompanionReview|undefined,next:CompanionReview|undefined){
    const prior=new Map(previous?.paths.map(p=>[p.page,p])??[]),current=new Map(next?.paths.map(p=>[p.page,p])??[]),p=presentation();
    const view=(x:CompanionPreparation|undefined,deliver=false)=>x?{old:p.governing(x.old,deliver),proposed:p.governing(x.proposed,deliver)}:null;
    const changed=[...new Set([...prior.keys(),...current.keys()])].flatMap(page=>JSON.stringify(view(prior.get(page)))===JSON.stringify(view(current.get(page)))?[]
      :[{page,value:{before:view(prior.get(page),true),after:view(current.get(page),true)}}]);
    return {affected:p.groups(changed),guidance:p.guidance()};
  }
  publish(s:RecordRow<Context>,review:CompanionReview|undefined,publication:string){
    if(!review)return;
    for(const mutation of review.mutations){
      const revision=id('rev'),data={page:mutation.page,text:mutation.text,revision,publication,at:this.e.now()};
      this.store.put(row('companion-revision',revision,s.memoir,{...data,previous:this.store.get(`companion:${mutation.page}`)?.data??null,preparation:review.paths.find(p=>p.page===mutation.page)},s.data.task!,mutation.page,'retained'));
      this.store.put(row('companion',`companion:${mutation.page}`,s.memoir,data,s.data.task!,mutation.page,mutation.text===null?'removed':'active'));
    }
    for(const path of review.paths){
      const text=path.proposed.map(p=>p.text??'').join('\n'),key=`rule-maintenance:${path.page}`,held=this.store.get(key);
      if(text.length>8000&&held?.data.fingerprint!==digest(text)){
        this.store.put(row('maintenance',key,s.memoir,{reason:'rules',page:path.page,triggered:held?.state==='pending'?held.data.triggered??this.e.now():this.e.now(),fingerprint:digest(text),...(held?.data.editorTask?{editorTask:held.data.editorTask}:{})},held?.actor??'',path.page,'pending'));
      }
    }
    for(const d of this.drafts(s)){d.state='published';this.store.put(d);}
  }
}
