import test from 'node:test';
import assert from 'node:assert/strict';
import { fail, MemoirError } from '../src/store.ts';
import { refusalFields } from '../src/refusals.ts';
import { parsePage, citations } from '../src/pages.ts';
import { workerTools } from '../src/runner.ts';
import { setup,prepare,worker,markdown,workshopMarkdown,source as sourceFixture } from './helpers.ts';
const key=()=>crypto.randomUUID();
/** The refusal's code and its parsed explanation. */
function refusal(call:()=>unknown):{code:string;detail:any} {
  try{call();}catch(error){assert.ok(error instanceof MemoirError);return {code:error.code,detail:JSON.parse(error.message)};}
  assert.fail('expected a refusal');
}

test('a bare refusal carries its shared explanation; exact wording and unexplained codes are unchanged',()=>{
  const {detail}=refusal(()=>fail('read_before_write'));
  assert.equal(detail.error,'read_before_write');assert.equal(detail.transient,false);assert.match(detail.message,/current read, in this context/);
  assert.equal(refusal(()=>fail('reorganization_busy',{busyTask:{id:'t_1',state:'running'}})).detail.transient,true);
  assert.throws(()=>fail('unexplained_code'),{message:'unexplained_code'});
  assert.throws(()=>fail('unavailable','Exact wording.'),{message:'Exact wording.'});
  // A site's own message replaces the shared one; its fields are kept.
  assert.deepEqual(refusal(()=>fail('write_authority',{closedWriting:true,message:'Closed.'})).detail,{error:'write_authority',message:'Closed.',closedWriting:true,transient:false});
});

test('an AI-facing refusal is one flat object: detail beside message, transient only when true',()=>{
  const flat=(call:()=>unknown)=>{try{call();}catch(error){assert.ok(error instanceof MemoirError);return refusalFields(error.code,error.message);}assert.fail('expected a refusal');};
  assert.deepEqual(flat(()=>fail('relevant_page',{reason:'No such page.'})),{error:'relevant_page',message:flat(()=>fail('relevant_page')).message,reason:'No such page.'});
  assert.deepEqual(flat(()=>fail('reorganization_busy',{busyTask:'t_1'})),{error:'reorganization_busy',message:flat(()=>fail('reorganization_busy')).message,busyTask:'t_1',transient:true});
  assert.deepEqual(flat(()=>fail('unavailable','Exact wording.')),{error:'unavailable',message:'Exact wording.'});
  assert.deepEqual(flat(()=>fail('unexplained_code')),{error:'unexplained_code',message:'unexplained_code'});
});

test('internal workers receive the explanation, not a bare code',async()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);
    const revert=workerTools(e,w.token).find(t=>t.name==='draft_revert')!;
    const error=await revert.execute('call-1',{page:'index'} as any).then(()=>undefined,(error:unknown)=>error as MemoirError);
    assert.ok(error);const detail=JSON.parse(error.message);
    assert.equal(detail.error,'unavailable');assert.equal(detail.reverted,false);assert.match(detail.message,/holds no draft for that page\./);
  }finally{e.close();}
});

test('read_before_write names the page that changed after it was read',()=>{
  const {e,m}=setup();try{
    const first=worker(e,m.memoir),second=worker(e,m.memoir);prepare(e,first.token,m.index);e.prepareEdit(first.token,m.index);prepare(e,second.token,m.index);e.prepareEdit(second.token,m.index);
    const prior=e.page(m.index).revision;
    e.draft(first.token,m.index,workshopMarkdown('Index','This memoir concerns the workshop and its evidence.'),key());
    e.publish(first.token,e.review(first.token,'Clarify','Clarify scope.',[],key()).token,key());
    const {code,detail}=refusal(()=>e.draft(second.token,m.index,workshopMarkdown('Index','An edit based on the old text.'),key()));
    assert.equal(code,'read_before_write');assert.equal(detail.page,m.index);
    assert.deepEqual(detail.missing,[{id:m.index,title:'Index',changed:true}]);
    assert.deepEqual(detail.nextRead,{operation:'read',arguments:{page:m.index,changesSince:prior}});
  }finally{e.close();}
});

test('writing after publication says the session closed writing and how to continue',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,workshopMarkdown('Index','This memoir concerns the workshop.'),key());
    const result=e.publish(w.token,e.review(w.token,'Edit','Edit.',[],key()).token,key()) as any;
    assert.deepEqual({pages:result.pages,retired:result.retired,writingClosed:result.writingClosed,activeDrafts:result.activeDrafts},{pages:[m.index],retired:[],writingClosed:true,activeDrafts:[]});
    assert.deepEqual(result.pageCounts,{created:0,changed:1,retired:0});
    assert.match(result.next,/session_handoff/);
    const {code,detail}=refusal(()=>e.draft(w.token,m.index,workshopMarkdown('Index','A second edit.'),key()));
    assert.equal(code,'write_authority');assert.equal(detail.closedWriting,true);assert.match(detail.message,/session_handoff/);
    // The stranded writer learns what it published and that nothing remains drafted.
    assert.deepEqual(detail.published,[{publication:result.publication,pages:[m.index]}]);assert.deepEqual(detail.activeDrafts,[]);
    assert.deepEqual(e.tasks.draftList(w.token).items,[]);
    // The route the refusal names is open after publication.
    assert.equal(e.tasks.handoff(w.token,'Draft the reverted page change.',key()).task,w.task);
  }finally{e.close();}
});

test('a repeated new-page draft points at the writer\'s own earlier draft',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const first=e.draft(w.token,null,workshopMarkdown('Launch','The launch brings the prints together.'),key());
    const {code,detail}=refusal(()=>e.draft(w.token,null,workshopMarkdown('Launch','A second attempt at the same page.'),key()));
    assert.equal(code,'duplicate_title');assert.deepEqual(detail.existing,{id:first.page,title:'Launch',status:'your_draft'});
    assert.match(detail.message,/passing its page name instead of null/);
  }finally{e.close();}
});

test('a cited source names its ID and private editor sources cannot become ordinary evidence (#261)',()=>{
  const {e,m,s}=setup();try{
    const local={source:sourceFixture(e,s.token,'Architecture notes','Pages are stored in SQLite.')};
    const connected=sourceFixture(e,s.token,'Private notes','A private note.',m.editor);
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    assert.equal(e.sourceRead(w.token,local.source).citableHere,true);assert.equal(e.sourceRead(s.token,connected).citableHere,false);assert.throws(()=>e.sourceRead(w.token,connected),{code:'unavailable'});
    const cite=(source:string)=>refusal(()=>e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop. Pages live in SQLite.[^a]\n\n[^a]: ${source}`),key()));
    // Text joined by a hyphen becomes part of the ID; the writer sees exactly what it cited.
    const runOn=cite(`${local.source}-architecture-notes`);
    assert.equal(runOn.code,'source_audience');assert.equal(runOn.detail.source,`${local.source}-architecture-notes`);assert.equal(runOn.detail.reference,'a');
    assert.match(runOn.detail.message,/joined to an ID by - or _/);assert.equal(runOn.detail.reason,undefined);
    const foreign=cite(connected);
    assert.equal(foreign.code,'source_audience');assert.equal(foreign.detail.reason,undefined);
    assert.equal(e.store.list('draft',{actor:w.session}).length,0);
    // The same answer reaches the sources list at review.
    e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop. Pages live in SQLite.[^a]\n\n[^a]: ${local.source}`),key());
    assert.equal(refusal(()=>e.review(w.token,'Storage','Add storage.',[local.source,connected],key())).code,'source_audience');
  }finally{e.close();}
});

test('an ordinary writer moving an existing page is told it is reorganization work',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const a=e.draft(w.token,null,workshopMarkdown('Garden','The garden holds the outdoor work.'),key()).page;
    const b=e.draft(w.token,null,workshopMarkdown('Tools','The tools serve the garden and the workshop.'),key()).page;
    e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop.\n\n[[${a}]] covers outdoor work.\n\n[[${b}]] covers tools.`),key());
    for(const target of [m.index,a,b])e.prepareEdit(w.token,target);
    e.publish(w.token,e.review(w.token,'Create','Create pages.',[],key()).token,key());
    // Move Tools under Garden: link it from Garden and drop it from the index.
    const mover=worker(e,m.memoir);prepare(e,mover.token,a);e.prepareEdit(mover.token,a);prepare(e,mover.token,b);e.prepareEdit(mover.token,b);
    e.prepareEdit(mover.token,m.index);e.draft(mover.token,m.index,workshopMarkdown('Index',`This memoir concerns the workshop.\n\n[[${a}]] covers outdoor work.`),key());
    e.prepareEdit(mover.token,a);e.draft(mover.token,a,workshopMarkdown('Garden',`The garden holds the outdoor work.\n\n[[${b}]] covers tools.`),key());
    for(const page of [m.index,a])e.draftRead(mover.token,page);for(const target of [m.index,a,b])e.prepareEdit(mover.token,target);
    const {code,detail}=refusal(()=>e.review(mover.token,'Move','Move tools.',[],key()));
    assert.equal(code,'reorganization_required');assert.equal(detail.reviewCreated,false);
    assert.deepEqual(detail.page,{id:b,title:'Tools'});assert.equal(detail.publishedParent,m.index);assert.equal(detail.proposedParent,a);
    assert.match(detail.message,/Your drafts give this existing page a different canonical parent/);
    assert.match(detail.message,/Only an editor moves existing pages/);assert.match(detail.message,/keep your other drafts, including new pages/);assert.match(detail.message,/tell the sender the page was not moved/);
  }finally{e.close();}
});

test('draft_revert says when a draft was already reverted',()=>{
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,workshopMarkdown('Index','A changed introduction.'),key());e.revertDraft(w.token,m.index,key());
    const {code,detail}=refusal(()=>e.revertDraft(w.token,m.index,key()));
    assert.equal(code,'unavailable');assert.equal(detail.draftState,'reverted');assert.match(detail.message,/already reverted/);
  }finally{e.close();}
});

test('page validators name the rule that failed',()=>{
  const opening=(body:string)=>refusal(()=>parsePage(markdown('Page',body))).detail;
  assert.equal(opening('A useful sentence with a pointer to [[other]].\n\nMore.').issue,'link_in_opening_paragraph');
  assert.match(opening('A useful sentence with a pointer to [[other]].').message,/whole first paragraph/);
  assert.equal(opening('No sentence end here').issue,'no_complete_sentence');
  assert.equal(opening('').issue,'missing_opening_paragraph');
  const twoSources=refusal(()=>citations('A claim.[^a]\n\n[^a]: s_first; s_second')).detail;
  assert.equal(twoSources.issue,'definition_format');assert.equal(twoSources.reference,'a');assert.match(twoSources.message,/exactly one source/);
  assert.equal(refusal(()=>citations('A claim.[^a]')).detail.issue,'missing_definition');
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const listed=refusal(()=>e.draft(w.token,m.index,workshopMarkdown('Index','A claim.[^a]\n\n[^a]: s_first s_second'),key())).detail;
    assert.equal(listed.issue,'definition_format');assert.equal(listed.reference,'a');assert.match(listed.message,/more than one source ID/);
  }finally{e.close();}
});

test('an unmet size target explains how to finish without denser sentences',()=>{
  const {detail}=refusal(()=>fail('reorganization_target_size',{page:'p_fictional',maximum:4000}));
  assert.equal(detail.page,'p_fictional');assert.equal(detail.maximum,4000);assert.equal(detail.transient,false);
  assert.match(detail.message,/Move detail by subject to a child or sibling/);assert.match(detail.message,/never make sentences denser to fit/);
});
