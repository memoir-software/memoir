import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoirError } from '../src/store.ts';
import { setup,prepare,worker,markdown as pageMarkdown,fixtureScribe } from './helpers.ts';
let n=0;const key=()=>`k${++n}`;
// Stable subject introductions keep each authored page within the current
// narrative contract. The changing observations remain separate paragraphs,
// so concurrency cases can compare exactly the facts each writer changed.
const introductions:Record<string,string>={
  Index:'This fictional workshop memoir brings together the knowledge needed to prepare printed work for exhibition and to obtain the materials that work depends on. Its subjects are organized around those activities so that a reader can understand a project without treating every purchasing detail as part of its plan. The index introduces the workshop as a shared setting; individual pages hold the observations that may change as arrangements develop. A statement about one activity does not settle another, and the account should preserve that distinction when different contributors update their parts of the record.',
  Launch:'The autumn launch is the public presentation of work produced by this fictional print workshop. This page gathers the account of what is being presented and how the presentation is arranged, so a reader can distinguish the artistic program from the workshop activities that support it. Arrangements may change while preparation continues; the current account needs to make those changes intelligible without turning every update into a separate subject. Details about materials belong with their suppliers unless they explain a decision about the presentation itself. The observations below describe the launch as it is currently understood.',
  Suppliers:'The workshop depends on outside suppliers for the materials used in its printed work. This page describes that supply relationship at the level needed to understand the workshop\'s purchasing arrangements, rather than mixing it into the account of a particular exhibition. The number and kind of suppliers may change independently of the artistic program, so an update here need not imply that the launch has changed. More detailed accounts of visits or material choices can develop beneath this subject when they help explain those relationships. The observations below record the arrangements known to this fictional workshop.',
  'Mill visits':'Visits to paper mills give this fictional workshop a way to connect its purchasing relationships with the printed work it prepares for presentation. This page holds the account of those visits and their relevance to the workshop, while the supplier page supplies the broader purchasing context. A visit can inform a later decision without itself establishing that the decision has been made. Links to the launch help a reader follow the activity affected by an observation; they do not move the launch account into the purchasing branch. The notes below state the relationship currently being recorded and leave unrecorded details unknown.',
  Framing:'Framing concerns how the fictional workshop presents and supports its finished printed work. It is a distinct practical subject because decisions about a frame can change without changing the print or the broader exhibition plan. This page records the workshop\'s known framing arrangements and provides a place for details that would otherwise interrupt the general account of the launch. Materials and construction choices should be described at the strength the available observations support. A brief record of one arrangement does not establish a permanent policy or imply that every future presentation will use the same approach.'
};
function markdown(title:string,body:string){
  assert.ok(introductions[title],`Missing workshop introduction for ${title}`);
  return pageMarkdown(title,`${introductions[title]}\n\n${body}`);
}
/** The refusal a writer actually receives, parsed. */
const refusal=(call:()=>unknown)=>{try{call();}catch(e){if(e instanceof MemoirError)return {code:e.code,...JSON.parse(e.message)};throw e;}assert.fail('expected a refusal');};

/** A fictional workshop memoir: the index with two independent child branches. */
function branches() {
  const f=setup(),{e,m}=f;
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const a=e.draft(w.token,null,markdown('Launch','The autumn launch shows finished prints.'),key()).page;
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const b=e.draft(w.token,null,markdown('Suppliers','The workshop buys paper from two mills.'),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`),key());
  for(const page of [m.index,a,b])e.prepareEdit(w.token,page);e.publish(w.token,e.review(w.token,'Create branches','Two independent areas.',[],key()).token,key());
  return {...f,a,b};
}
function edit(e:any,memoir:string,page:string,title:string,body:string) {
  const w=worker(e,memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,markdown(title,body),key());
  return {w,review:e.review(w.token,`Edit ${title}`,'Fictional edit.',[],key())};
}

test('an ordinary approval survives a publication in an unrelated branch',()=>{
  const {e,m,a,b}=branches();try{
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    const other=edit(e,m.memoir,b,'Suppliers','The workshop buys paper from three mills.');
    e.publish(other.w.token,other.review.token,key());
    assert.equal(e.publish(first.w.token,first.review.token,key()).status,'published');
    assert.match(e.store.get(a)!.data.body,/two proofs/);
  }finally{e.close();}
});

test('a stale ordinary approval names the changed preparation, and rereading it then a fresh review publishes',()=>{
  const {e,m,a,b}=branches();try{
    const baseline=e.page(m.index).revision;
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
    e.draft(other.token,m.index,markdown('Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`),key());
    e.publish(other.token,e.review(other.token,'Clarify index','Fictional edit.',[],key()).token,key());
    const r=refusal(()=>e.publish(first.w.token,first.review.token,key()));
    assert.equal(r.code,'stale_review');assert.equal(r.publicationCreated,false);assert.equal(r.transient,false);
    // The index is a dependency as the parent of the drafted Launch page (#463).
    assert.deepEqual(r.changed,[{page:m.index,title:'Index',change:'edited',because:[{relation:'parent',of:a,ofTitle:'Launch'},{relation:'read'}]}]);
    assert.match(r.message,/read/);
    assert.deepEqual(r.nextRead,{operation:'read',arguments:{page:m.index,changesSince:baseline}});
    assert.deepEqual(r.next,[{operation:'read',arguments:{page:m.index,changesSince:baseline}},{operation:'publication_review'}]);assert.equal(e.store.list('publication').length,2);
    assert.equal(e.store.get(first.review.token)!.state,'active');
    prepare(e,first.w.token,m.index);e.prepareEdit(first.w.token,m.index);
    const fresh=e.review(first.w.token,'Edit Launch','Index wording changed; the launch edit still fits.',[],key());
    assert.equal(e.publish(first.w.token,fresh.token,key()).status,'published');
  }finally{e.close();}
});

test('a stale ordinary approval names a new page linking to the candidate and the writer\'s own later edits',()=>{
  const {e,m,a,b}=branches();try{
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    const other=worker(e,m.memoir);prepare(e,other.token,b);e.prepareEdit(other.token,b);
    e.prepareEdit(other.token,e.store.unit.ordinary.root);const c=e.draft(other.token,null,markdown('Mill visits','Visits to the mills inform the launch.\n\n→ [['+a+']] explains the launch.'),key()).page;
    e.prepareEdit(other.token,b);e.draft(other.token,b,markdown('Suppliers',`The workshop buys paper from two mills.\n\n[[${c}]] records visits.`),key());
    for(const page of [b,c])e.prepareEdit(other.token,page);e.publish(other.token,e.review(other.token,'Add visits','Fictional edit.',[],key()).token,key());
    const r=refusal(()=>e.publish(first.w.token,first.review.token,key()));
    // The new referrer and its preparation now belong to the candidate's context.
    assert.deepEqual(r.changed.sort((x:any,y:any)=>x.title.localeCompare(y.title)),[
      {page:c,title:'Mill visits',change:'added',because:[{relation:'incoming link',of:a,ofTitle:'Launch'}]},
      {page:b,title:'Suppliers',change:'added',because:[{relation:'parent',of:c,ofTitle:'Mill visits'}]}]);

    const second=edit(e,m.memoir,a,'Launch','The autumn launch shows prints.');
    e.prepareEdit(second.w.token,a);e.draft(second.w.token,a,markdown('Launch','The autumn launch shows prints and frames.'),key());
    const own=refusal(()=>e.publish(second.w.token,second.review.token,key()));
    assert.deepEqual(own.changed,[{page:a,change:'draft edited',title:'Launch'}]);assert.match(own.message,/Your drafts changed/);
  }finally{e.close();}
});

test('a review from an earlier build says why it cannot publish',()=>{
  const {e,m,a}=branches();try{
    const old=edit(e,m.memoir,a,'Launch','The autumn launch shows prints.'),record=e.store.get(old.review.token)!;
    delete record.data.dependencyScope;e.store.put(record);
    assert.match(refusal(()=>e.publish(old.w.token,old.review.token,key())).message,/earlier Memoir version/);
  }finally{e.close();}
});

test('after an adjacent change, a fresh review in the same context names the unchanged candidate instead of repeating it',()=>{
  const {e,m,a,b}=branches();try{
    const long='The autumn launch shows finished prints. '+'Each print carries its edition note. '.repeat(60);
    const first=edit(e,m.memoir,a,'Launch',long);
    assert.match(first.review.candidate[0].markdown!,/edition note/);
    const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
    e.draft(other.token,m.index,markdown('Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`),key());
    e.publish(other.token,e.review(other.token,'Clarify index','Fictional edit.',[],key()).token,key());
    assert.equal(refusal(()=>e.publish(first.w.token,first.review.token,key())).code,'stale_review');
    prepare(e,first.w.token,m.index);e.prepareEdit(first.w.token,m.index);
    const fresh=e.review(first.w.token,'Edit Launch','Index wording changed; the launch edit still fits.',[],key());
    assert.deepEqual(fresh.candidate,[{id:a,title:'Launch',proseCharacters:first.review.candidate[0].proseCharacters,unchangedSince:first.review.token}]);
    assert.equal(fresh.unchangedSince!.review,first.review.token);
    assert.deepEqual(fresh.unchangedSince!.dependencyChanges,[{page:m.index,title:'Index',change:'edited',because:[{relation:'parent',of:a,ofTitle:'Launch'},{relation:'read'}]}]);
    assert.ok(!JSON.stringify(fresh).includes('edition note'),'Identical candidate text is not redelivered.');
    // Exact reuse only: an edited draft is shown in full again.
    e.prepareEdit(first.w.token,a);e.draft(first.w.token,a,markdown('Launch',long+' Frames are optional.'),key());
    const edited=e.review(first.w.token,'Edit Launch','Added frames.',[],key());
    assert.match(edited.candidate[0].markdown!,/Frames are optional/);assert.equal(edited.unchangedSince,undefined);
    assert.equal(e.publish(first.w.token,edited.token,key()).status,'published');
  }finally{e.close();}
});

test('another context and an unfinished bounded inspection never count as delivered candidates',()=>{
  const {e,m,a}=branches();try{
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    // A handoff successor is a fresh context: it receives the whole candidate.
    e.tasks.handoff(first.w.token,'Continue the launch edit.',key());
    const next=e.tasks.start(first.w.task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);
    prepare(e,next.token,a);e.draftRead(next.token,a);e.prepareEdit(next.token,a);
    const partial=e.publicationPrepare(next.token,'Edit Launch','Bounded.',[],key());
    e.publicationReviewPart(next.token,partial.token,0,10,partial.version);
    const complete=e.publicationPrepare(next.token,'Edit Launch','Partial inspection does not count.',[],key());
    const part=e.publicationReviewPart(next.token,complete.token,0,16000,complete.version);assert.equal(part.complete,true);
    assert.match(JSON.parse(part.text).candidate[0].markdown,/two proofs/);
    const reused=e.review(next.token,'Edit Launch','Reuse after complete inspection.',[],key());
    assert.equal(reused.candidate[0].unchangedSince,complete.token);
    assert.equal(e.publish(next.token,reused.token,key()).status,'published');
  }finally{e.close();}
});

test('a stale review names drafts whose own published page changed and how to reconcile them',()=>{
  const {e,m,a}=branches();try{
    const base=e.store.get(a)!.data.revision;
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    const other=edit(e,m.memoir,a,'Launch','The autumn launch moved to the north gallery.');
    e.publish(other.w.token,other.review.token,key());
    const draftId=`${e.draftOwner(e.session(first.w.token))}:${a}`;
    const before=e.store.get(draftId)!;
    const published=e.store.get(a)!.data.body,publications=e.store.list('publication').length;
    const r=refusal(()=>e.publish(first.w.token,first.review.token,key()));
    // The title and subject introduction are unchanged; the complete pair
    // of edited observations fits the comparison bound (#130, #463).
    const held=e.store.list('draft',{state:'active'}).find(d=>d.parent===a)!.data.revision;
    assert.equal(r.code,'stale_review');assert.deepEqual(r.draftsToReconcile,[{page:a,title:'Launch',draftRevision:held,baseRevision:base,currentRevision:e.store.get(a)!.data.revision,
      changed:{title:false,parent:false,text:true},changedParagraphs:{unchanged:2,changes:[{old:'The autumn launch shows finished prints.',new:'The autumn launch moved to the north gallery.'}]}}]);
    assert.equal(e.store.list('publication').length,publications);
    assert.equal(e.store.get(a)!.data.body,published);
    assert.deepEqual(e.store.get(draftId),before);
    assert.equal(e.preparationStatus(first.w.token,a).find(p=>p.id===a)!.delivered,false,'The comparison grants no current-page read credit.');
    assert.match(r.message,/draftsToReconcile names .* After the reads in next, rewrite each on its current page with draft_write, or draft_revert it/);
    // This context holds the draft it wrote: only the current page is unread (#809).
    assert.deepEqual(r.next,[{operation:'read',arguments:{page:a,changesSince:base}},{operation:'publication_review'}]);
    prepare(e,first.w.token,a);e.prepareEdit(first.w.token,a);
    assert.throws(()=>e.review(first.w.token,'Edit Launch','Unreconciled.',[],key()),/draft_base_changed/);
    e.prepareEdit(first.w.token,a);e.draft(first.w.token,a,markdown('Launch','The autumn launch moved to the north gallery and shows two proofs.'),key());
    const fresh=e.review(first.w.token,'Edit Launch','Rewritten on the current version.',[],key());
    assert.match(fresh.candidate[0].markdown!,/north gallery/);
    assert.equal(e.publish(first.w.token,fresh.token,key()).status,'published');
    assert.match(e.store.get(a)!.data.body,/north gallery and shows two proofs/);
  }finally{e.close();}
});

test('a stale review says why each changed page is a dependency and reports the writer\'s own edits with published changes at once (#463)',()=>{
  const {e,m,a,b}=branches();try{
    // The Launch draft opens a door onto Suppliers: an outgoing link.
    const w=worker(e,m.memoir);prepare(e,w.token,a);e.prepareEdit(w.token,a);prepare(e,w.token,b);e.prepareEdit(w.token,b);
    e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch',`The autumn launch shows finished prints.\n\nPaper comes from → [[${b}]].`),key());
    const review=e.review(w.token,'Edit Launch','Door to suppliers.',[],key());
    const baseline=e.page(b).revision;
    const other=edit(e,m.memoir,b,'Suppliers','The workshop buys paper from three mills.');
    e.publish(other.w.token,other.review.token,key());
    const r=refusal(()=>e.publish(w.token,review.token,key()));
    assert.deepEqual(r.changed,[{page:b,title:'Suppliers',change:'edited',because:[{relation:'outgoing link',of:a,ofTitle:'Launch'},{relation:'read'}]}]);
    assert.deepEqual(r.nextRead,{operation:'read',arguments:{page:b,changesSince:baseline}});
    // The writer's later draft edit and the published change arrive in one refusal.
    e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch',`The autumn launch shows finished prints and frames.\n\nPaper comes from → [[${b}]].`),key());
    const both=refusal(()=>e.publish(w.token,review.token,key()));
    assert.deepEqual(both.changed.map((c:any)=>[c.page,c.change]),[[a,'draft edited'],[b,'edited']]);
    assert.deepEqual(both.next,[{operation:'read',arguments:{page:b,changesSince:baseline}},{operation:'publication_review'}]);
    assert.match(both.message,/Your drafts changed.*Published pages it depends on also changed/);
    prepare(e,w.token,b);e.prepareEdit(w.token,b);
    assert.equal(e.publish(w.token,e.review(w.token,'Edit Launch','Suppliers reread; still fits.',[],key()).token,key()).status,'published');
  }finally{e.close();}
});

test('a draft edit names why preparation is missing, a stale revision and the revert route in its refusals (#463)',()=>{
  const {e,m,a}=branches();try{
    const w=worker(e,m.memoir);prepare(e,w.token,a);e.prepareEdit(w.token,a);
    const old=e.store.get(a)!.data.revision;
    // Another writer changes the index: the Launch edit needs it again, as Launch's parent.
    const other=edit(e,m.memoir,m.index,'Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${e.store.get(m.index)!.data.links.find((l:any)=>l.target!==a).target}]] lists suppliers.`);
    e.publish(other.w.token,other.review.token,key());
    let r=refusal(()=>e.draftEdit(w.token,a,'r_stale',[{old:'finished prints',new:'framed prints'}],key()));
    assert.equal(r.code,'read_before_write');
    assert.deepEqual(r.missing,[{id:m.index,title:'Index',changed:true,because:{relation:'parent',of:a,ofTitle:'Launch'}}]);
    assert.equal(r.revisionStale,true);assert.match(r.next,/read delivers and pass its revision/);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.prepareEdit(w.token,a);e.draftEdit(w.token,a,old,[{old:'finished prints',new:'framed prints'}],key());
    // Its own published page then changes under the held draft.
    const launch=edit(e,m.memoir,a,'Launch','The autumn launch moved to the north gallery.');
    e.publish(launch.w.token,launch.review.token,key());
    e.draftRead(w.token,a);
    const draft=e.store.list('draft',{state:'active'}).find(d=>d.parent===a)!.data.revision,current=e.store.get(a)!.data.revision;
    // The missing read and the changed draft base arrive in one refusal.
    // Each recovery names the held draft's revision, as draft_edit takes it.
    const summary={draftBaseChanged:true,draftRevision:draft,baseRevision:old,currentRevision:current,changed:{title:false,parent:false,text:true}};
    r=refusal(()=>e.draftEdit(w.token,a,draft,[{old:'framed prints',new:'framed prints and proofs'}],key()));
    assert.equal(r.code,'read_before_write');assert.deepEqual(r.missing.map((p:any)=>p.id),[a]);assert.deepEqual({...r,...summary},r);
    prepare(e,w.token,a);e.prepareEdit(w.token,a);
    r=refusal(()=>e.draftEdit(w.token,a,draft,[{old:'framed prints',new:'framed prints and proofs'}],key()));
    assert.equal(r.code,'edit_base');assert.deepEqual({...r,...summary},r);
    assert.deepEqual(r.next,[{operation:'draft_revert',arguments:{page:a}},{operation:'draft_edit',arguments:{page:a,revision:current}}]);
    e.revertDraft(w.token,a,key());
    e.prepareEdit(w.token,a);e.draftEdit(w.token,a,current,[{old:'north gallery',new:'north gallery with proofs'}],key());
    assert.equal(e.publish(w.token,e.review(w.token,'Edit Launch','Reapplied on the current page.',[],key()).token,key()).status,'published');
  }finally{e.close();}
});

test('draft_list flags drafts whose published page changed, and review names every one in its first refusal (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const w=worker(e,m.memoir);prepare(e,w.token,a);e.prepareEdit(w.token,a);prepare(e,w.token,b);e.prepareEdit(w.token,b);
    const [baseA,baseB]=[e.store.get(a)!.data.revision,e.store.get(b)!.data.revision];
    e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch','The autumn launch shows finished prints and two proofs.'),key());
    e.prepareEdit(w.token,b);e.draft(w.token,b,markdown('Suppliers','The workshop buys paper from two mills and one shop.'),key());
    assert.deepEqual(e.tasks.draftList(w.token).items.map((i:any)=>i.baseChanged),[undefined,undefined]);
    for(const [page,title,body] of [[a,'Launch','The autumn launch moved to the north gallery.'],[b,'Suppliers','The workshop buys paper from three mills.']]){
      const other=edit(e,m.memoir,page,title,body);e.publish(other.w.token,other.review.token,key());}
    const changed={title:false,parent:false,text:true},now=(p:string)=>e.store.get(p)!.data.revision;
    const paragraphsA={unchanged:2,changes:[{old:'The autumn launch shows finished prints.',new:'The autumn launch moved to the north gallery.'}]},paragraphsB={unchanged:2,changes:[{old:'The workshop buys paper from two mills.',new:'The workshop buys paper from three mills.'}]};
    const items=e.tasks.draftList(w.token).items as any[];
    assert.deepEqual(Object.fromEntries(items.map(i=>[i.id,i.baseChanged])),{[a]:{baseRevision:baseA,currentRevision:now(a),changed,changedParagraphs:paragraphsA},[b]:{baseRevision:baseB,currentRevision:now(b),changed,changedParagraphs:paragraphsB}});
    const held=(p:string)=>items.find(i=>i.id===p)!.revision;
    const reconcile=[{page:a,title:'Launch',draftRevision:held(a),baseRevision:baseA,currentRevision:now(a),changed,changedParagraphs:paragraphsA},{page:b,title:'Suppliers',draftRevision:held(b),baseRevision:baseB,currentRevision:now(b),changed,changedParagraphs:paragraphsB}]
      .sort((x,y)=>items.findIndex(i=>i.id===x.page)-items.findIndex(i=>i.id===y.page));
    const sorted=(r:any)=>[...r.draftsToReconcile].sort((x:any,y:any)=>items.findIndex(i=>i.id===x.page)-items.findIndex(i=>i.id===y.page));
    // The stale read asks for the reread and names both stale drafts at once.
    let r=refusal(()=>e.review(w.token,'Edit both','Stale.',[],key()));
    assert.equal(r.code,'read_before_write');assert.deepEqual(sorted(r),reconcile);
    prepare(e,w.token,a);e.prepareEdit(w.token,a);prepare(e,w.token,b);e.prepareEdit(w.token,b);
    r=refusal(()=>e.review(w.token,'Edit both','Stale.',[],key()));
    assert.equal(r.code,'draft_base_changed');assert.deepEqual(sorted(r),reconcile);
    // Rewriting on the current page clears the flag.
    e.draftRead(w.token,a);e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch','The autumn launch moved to the north gallery and shows two proofs.'),key());
    assert.deepEqual((e.tasks.draftList(w.token).items as any[]).filter(i=>i.baseChanged).map(i=>i.id),[b]);
  }finally{e.close();}
});

test('a changed draft base comes with a bounded paragraph comparison from base to current page (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const long=(topic:string,n:number)=>`The ${topic} notes record ${'one careful observation after another, '.repeat(n)}and end there.`,filler=`Background: ${'the workshop keeps its records in order, '.repeat(22)}as always.`;
    // Each page gains several paragraphs; another writer then edits one of them.
    for(const [page,title,topic] of [[a,'Launch','launch'],[b,'Suppliers','supplier']]){
      const setup=edit(e,m.memoir,page,title,`Opening ${topic} paragraph.\n\n${long(topic,20)}\n\n${filler}\n\nClosing ${topic} paragraph.`);e.publish(setup.w.token,setup.review.token,key());}
    const w=worker(e,m.memoir);prepare(e,w.token,a);e.prepareEdit(w.token,a);prepare(e,w.token,b);e.prepareEdit(w.token,b);
    e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch',`Opening launch paragraph.\n\n${long('launch',20)}\n\n${filler}\n\nClosing launch paragraph, revised here.`),key());
    e.prepareEdit(w.token,b);e.draft(w.token,b,markdown('Suppliers',`Opening supplier paragraph.\n\n${long('supplier',20)}\n\n${filler}\n\nClosing supplier paragraph, revised here.`),key());
    for(const [page,title,topic] of [[a,'Launch','launch'],[b,'Suppliers','supplier']]){
      const other=edit(e,m.memoir,page,title,`Opening ${topic} paragraph.\n\n${long(topic,21)}\n\n${filler}\n\nClosing ${topic} paragraph.`);e.publish(other.w.token,other.review.token,key());}
    const items=e.tasks.draftList(w.token).items as any[],[first,second]=items.map(i=>i.baseChanged.changedParagraphs);
    // The first comparison names the edited paragraph old against new; the
    // second would pass the bound the list shares, so it is narrowed to the
    // words that differ (#130).
    assert.deepEqual(first,{unchanged:5,changes:[{old:long(items[0].id===a?'launch':'supplier',20),new:long(items[0].id===a?'launch':'supplier',21)}]});
    assert.deepEqual(second,{unchanged:5,changes:[{old:'…and…',new:'…one careful observation after another, and…'}]});
    // A single draft's refusal has the whole bound to itself.
    const r=refusal(()=>e.draftEdit(w.token,items[1].id,'r_stale',[{old:'Closing',new:'Final'}],key()));
    assert.equal(r.code,'read_before_write');assert.equal(r.changedParagraphs.changes.length,1);
  }finally{e.close();}
});

test('a stale parent draft is named before the new child it omits is blamed as unplaced (#529)',()=>{
  const {e,m,a,b}=branches();try{
    const first=worker(e,m.memoir);prepare(e,first.token,m.index);
    e.prepareEdit(first.token,m.index);e.draft(first.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the autumn launch.\n\n[[${b}]] lists suppliers.`),key());
    const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
    e.prepareEdit(other.token,e.store.unit.ordinary.root);const c=e.draft(other.token,null,markdown('Framing','The workshop frames prints in oak.'),key()).page;
    e.prepareEdit(other.token,m.index);e.draft(other.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.\n\n[[${c}]] covers framing.`),key());
    for(const page of [m.index,c])e.prepareEdit(other.token,page);e.publish(other.token,e.review(other.token,'Add framing','New child.',[],key()).token,key());
    prepare(e,first.token,m.index);
    const r=refusal(()=>e.review(first.token,'Edit Index','Stale parent.',[],key()));
    assert.equal(r.code,'draft_base_changed');assert.equal(r.page,m.index);assert.deepEqual(r.draftsToReconcile.map((d:any)=>d.page),[m.index]);
  }finally{e.close();}
});

test('a placement warning names the stale draft behind it, not an unrelated change (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,a);e.prepareEdit(w.token,a);
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the autumn launch.\n\n[[${b}]] lists suppliers.`),key());
    // Another writer adds a child under the index.
    const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
    e.prepareEdit(other.token,e.store.unit.ordinary.root);const c=e.draft(other.token,null,markdown('Framing','The workshop frames prints in oak.'),key()).page;
    e.prepareEdit(other.token,m.index);e.draft(other.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.\n\n[[${c}]] covers framing.`),key());
    for(const page of [m.index,c])e.prepareEdit(other.token,page);e.publish(other.token,e.review(other.token,'Add framing','New child.',[],key()).token,key());
    // A reorganization then moves Suppliers under Launch (its publication simulated from drafts).
    const move=worker(e,m.memoir);prepare(e,move.token,m.index);prepare(e,move.token,a);
    e.prepareEdit(move.token,m.index);e.draft(move.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the launch.\n\n[[${c}]] covers framing.`),key());
    e.prepareEdit(move.token,a);e.draft(move.token,a,markdown('Launch',`The autumn launch shows finished prints.\n\n[[${b}]] lists suppliers.`),key());
    for(const page of [m.index,a]){const {revision:_,updated:__,...p}=e.store.get(`${(e as any).draftOwner(e.session(move.token))}:${page}`)!.data;(e as any).insertPage(p,'pub_fixture');}
    (e as any).insertPage((({revision:_,updated:__,...p})=>({...p,parent:a}))(e.store.get(b)!.data),'pub_fixture');
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,a);e.prepareEdit(w.token,a);
    const saved=e.draft(w.token,a,markdown('Launch',`The autumn launch shows finished prints and two proofs.\n\n[[${b}]] lists suppliers.`),key()) as any;
    const byPage=new Map(saved.placementWarnings.map((x:any)=>[x.page.id,x]));
    assert.deepEqual([...byPage.keys()].sort(),[b,c].sort());
    for(const page of [b,c])assert.deepEqual((byPage.get(page) as any).staleDrafts.pages,[{page:m.index,title:'Index'}]);
    assert.match((byPage.get(c) as any).staleDrafts.message,/current published page links this page/);
    assert.match((byPage.get(b) as any).staleDrafts.message,/no longer links this page/);
    // The writer's own deliberate link is no stale draft's doing.
    const own=worker(e,m.memoir);prepare(e,own.token,m.index);
    e.prepareEdit(own.token,m.index);const mine=e.draft(own.token,m.index,markdown('Index',`This memoir records workshop knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.\n\n[[${c}]] covers framing.`),key()) as any;
    assert.deepEqual(mine.placementWarnings.map((x:any)=>[x.page.id,'staleDrafts' in x]),[[b,false]]);
  }finally{e.close();}
});

test('a commit refused for changed task preparation also names its stale review in the same refusal (#463)',()=>{
  const {e,m,a,b}=branches();try{
    // A task that requires the index: its commit first meets task preparation.
    const t=fixtureScribe(e,m.memoir,{assignment:'Edit the launch.',required:[m.index]});
    const w=e.tasks.start(t.task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
    prepare(e,w.token,a);e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch','The autumn launch shows finished prints and two proofs.'),key());
    const review=e.review(w.token,'Edit Launch','Fictional edit.',[],key());
    const other=edit(e,m.memoir,m.index,'Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`);
    e.publish(other.w.token,other.review.token,key());
    const r=refusal(()=>e.publish(w.token,review.token,key()));
    assert.equal(r.code,"task_preparation");assert.deepEqual(r.nextRead,{operation:'read',arguments:{page:m.index}});
    assert.deepEqual(r.staleReview.changed,[{page:m.index,title:'Index',change:'edited',because:[{relation:'parent',of:a,ofTitle:'Launch'},{relation:'read'}]}]);
    assert.match(r.message,/also stale.*publication_review again.*instead of retrying this commit/);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    assert.equal(e.publish(w.token,e.review(w.token,'Edit Launch','Index reread; still fits.',[],key()).token,key()).status,'published');
  }finally{e.close();}
});

test('a second review labels a page newly in its scope but unchanged as included, not as a change (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const first=edit(e,m.memoir,a,'Launch','The autumn launch shows finished prints and two proofs.');
    // The candidate grows to Suppliers, unchanged since the first review.
    prepare(e,first.w.token,b);e.prepareEdit(first.w.token,b);e.draft(first.w.token,b,markdown('Suppliers','The workshop buys paper from two mills and one shop.'),key());
    const second=e.review(first.w.token,'Edit both','Suppliers too.',[],key());
    assert.equal(second.unchangedSince!.review,first.review.token);
    assert.deepEqual(second.unchangedSince!.dependencyChanges.map((c:any)=>[c.page,c.change]),[[b,'included']]);
    assert.match(second.unchangedSince!.message,/or included \(unchanged, newly in this candidate's scope\)/);
    // A page edited after the first review is still a change.
    const other=edit(e,m.memoir,m.index,'Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`);
    e.publish(other.w.token,other.review.token,key());prepare(e,first.w.token,m.index);e.prepareEdit(first.w.token,m.index);
    const third=e.review(first.w.token,'Edit both','Index reread.',[],key());
    assert.deepEqual(third.unchangedSince!.dependencyChanges.map((c:any)=>[c.page,c.change]),[[m.index,'edited']]);
  }finally{e.close();}
});

test('a commit refused for task preparation also names the writer\'s own draft edits since the review (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Edit the launch.',required:[m.index]});
    const w=e.tasks.start(t.task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
    prepare(e,w.token,a);e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch','The autumn launch shows finished prints and two proofs.'),key());
    const review=e.review(w.token,'Edit Launch','Fictional edit.',[],key());
    // The writer edits again after its review, then task preparation changes.
    e.prepareEdit(w.token,a);e.draft(w.token,a,markdown('Launch','The autumn launch shows finished prints and three proofs.'),key());
    const other=edit(e,m.memoir,m.index,'Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`);
    e.publish(other.w.token,other.review.token,key());
    const r=refusal(()=>e.publish(w.token,review.token,key()));
    assert.equal(r.code,'task_preparation');
    assert.deepEqual(r.staleReview.changed.map((c:any)=>[c.page,c.change]),[[a,'draft edited'],[m.index,'edited']]);
    assert.match(r.message,/also stale.*publication_review again/);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    assert.equal(e.publish(w.token,e.review(w.token,'Edit Launch','Index reread; still fits.',[],key()).token,key()).status,'published');
  }finally{e.close();}
});

test('a stale bounded review refuses as stale before its unread parts, so they are not read in vain (#463)',()=>{
  const {e,m,a,b}=branches();try{
    const w=worker(e,m.memoir);prepare(e,w.token,a);e.prepareEdit(w.token,a);
    e.draft(w.token,a,markdown('Launch','The autumn launch shows finished prints and two proofs.'),key());
    const review=e.publicationPrepare(w.token,'Edit Launch','Fictional edit.',[],key());
    const other=edit(e,m.memoir,m.index,'Index',`This memoir records the workshop's lasting knowledge.\n\n[[${a}]] holds the launch.\n\n[[${b}]] lists suppliers.`);
    e.publish(other.w.token,other.review.token,key());
    const r=refusal(()=>e.publish(w.token,review.token,key()));
    assert.equal(r.code,'stale_review');assert.deepEqual(r.changed.map((c:any)=>[c.page,c.change]),[[m.index,'edited']]);
    // A current bounded review still needs every part read first.
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const fresh=e.publicationPrepare(w.token,'Edit Launch','Index reread; still fits.',[],key());
    assert.throws(()=>e.publish(w.token,fresh.token,key()),{code:'publication_unread'});
    e.publicationReviewPart(w.token,fresh.token);
    assert.equal(e.publish(w.token,fresh.token,key()).status,'published');
  }finally{e.close();}
});
