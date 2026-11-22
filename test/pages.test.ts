import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePage } from '../src/pages.ts';
import { MemoirError } from '../src/store.ts';
import { setup as legacySetup,worker,markdown,workshopMarkdown,workshopOpening,sendMemory,commissioned } from './helpers.ts';

const setup=legacySetup;

test('rejected title-in-YAML drafts identify the missing heading and the existing help page',()=>{
  assert.throws(()=>parsePage('---\ntitle: Index\nrequires: []\n---\n\nThe venue has a deadline.'),error=>{
    assert.ok(error instanceof MemoirError);
    const detail=JSON.parse(error.message);
    assert.equal(detail.issue,'missing_markdown_title_heading');
    assert.equal(detail.expected,'# Title after the closing YAML delimiter');
    assert.deepEqual(detail.help,{operation:'read',arguments:{page:'sys_publish'}});
    return true;
  });
  assert.throws(()=>parsePage('---\ntitle: Index\n---\n# Index\n\nA useful opening sentence.'),error=>{
    assert.ok(error instanceof MemoirError);
    const detail=JSON.parse(error.message);assert.equal(detail.issue,'unsupported_fields');
    assert.deepEqual(detail.expected.invalidFields,['title']);return true;
  });
});
test('safe Markdown spacing parses identically; invalid replacement preserves an earlier draft',()=>{
  const text=markdown('Index',workshopOpening+' The instructions establish a delivery deadline.');
  assert.deepEqual(parsePage(text),parsePage(text.replace('---\n#','---\n\n#').replaceAll('\n','\r\n')));
  const {e,m}=setup();try{
    const w=worker(e,m.memoir);e.read(w.token,m.index);
    e.prepareEdit(w.token,m.index);const saved=e.draft(w.token,m.index,text,'valid');
    assert.throws(()=>e.draft(w.token,m.index,'---\ntitle: Index\n---\nOpening prose.','invalid'),/missing_markdown_title_heading/);
    const review=e.review(w.token,'Save the instructions','The retained draft must survive the rejected replacement.',[],'review');
    assert.equal(review.candidate.length,1);assert.equal(review.candidate[0].id,saved.page);
    assert.ok(review.candidate[0].markdown!.includes('delivery deadline'));
  }finally{e.close();}
});

test('an unplaced-page refusal identifies its link and ordinary index editing completes the same draft',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const created=e.draft(w.token,null,workshopMarkdown('Venue','The venue instructions govern delivery timing.'),'create');
  assert.throws(()=>e.review(w.token,'Save venue instructions','A dedicated page holds the venue instructions.',[],'unplaced'),error=>{
   assert.ok(error instanceof MemoirError);const d=JSON.parse(error.message);
   assert.equal(d.error,'unplaced_page');assert.equal(d.page.id,created.page);
   assert.equal(d.index,'index');assert.equal(d.memoir,'workshop');assert.equal(d.canonicalLink,'[[venue]]');
   assert.equal(d.expectedCanonicalParents,1);assert.equal(d.actualCanonicalParents,0);return true;
  });
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','This memoir preserves workshop knowledge.\n\n[[venue]] explains delivery arrangements.'),'index');
  e.prepareEdit(w.token,created.page);const review=e.review(w.token,'Save venue instructions','Connect the new knowledge within the existing memoir.',[],'review');
  const published=e.publish(w.token,review.token,'publish');assert.equal(published.status,'published');
  assert.equal(e.store.get(created.page)!.data.parent,m.index);
 }finally{e.close();}
});

test('draft saves report a published child left unplaced and a duplicate canonical parent; review still refuses both (#128)',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const venue=e.draft(w.token,null,workshopMarkdown('Venue','The venue instructions govern delivery timing.'),'venue');
  assert.equal('placementWarnings' in venue,false,'a new page awaiting its link is the ordinary either-order state');
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const catering=e.draft(w.token,null,workshopMarkdown('Catering','The caterer needs final numbers on Friday.'),'catering');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','This memoir preserves workshop knowledge.\n\n[[venue]] explains delivery arrangements.\n\n[[catering]] explains meals.'),'index');
  e.prepareEdit(w.token,venue.page);e.prepareEdit(w.token,catering.page);
  e.publish(w.token,e.review(w.token,'Add venue and catering','Two fictional workshop pages.',[],'review').token,'publish');
  // (a) Replacing the parent drops a published child's canonical link.
  const a=worker(e,m.memoir);e.read(a.token,m.index);
  e.prepareEdit(a.token,m.index);const replaced=e.draft(a.token,m.index,workshopMarkdown('Index','This memoir preserves workshop knowledge.\n\n[[catering]] explains meals.'),'replace') as any;
  assert.deepEqual(replaced.placementWarnings.map((w:any)=>[w.error,w.page.id]),[['unplaced_page',venue.page]]);
  assert.equal(replaced.placementWarnings[0].canonicalLink,'[[venue]]');
  assert.throws(()=>e.review(a.token,'Shorten the index','Drop the venue line.',[],'review'),{code:'unplaced_page'});
  // (b) A canonical link to a page that already has its parent, via draft_edit.
  const b=worker(e,m.memoir);e.read(b.token,m.index);const read=e.read(b.token,venue.page) as any;
  e.prepareEdit(b.token,venue.page);const edited=e.draftEdit(b.token,venue.page,read.revision,[{old:'delivery timing.',new:'delivery timing.\n\n[[catering]] lists the meal deadlines.'}],'edit') as any;
  assert.equal(edited.placementWarnings.length,1);const [d]=edited.placementWarnings;
  assert.equal(d.error,'canonical_parent');assert.equal(d.page.id,catering.page);
  assert.deepEqual(d.parents.map((p:any)=>p.id).sort(),[m.index,venue.page].sort());assert.equal(d.actualCanonicalParents,2);
  assert.throws(()=>e.review(b.token,'Link catering','Point to the meal deadlines.',[],'review'),{code:'canonical_parent'});
  // A door instead clears the warning.
  e.prepareEdit(b.token,venue.page);const door=e.draft(b.token,venue.page,workshopMarkdown('Venue','The venue instructions govern delivery timing.\n\n→ [[catering]] lists the meal deadlines.'),'door') as any;
  assert.equal('placementWarnings' in door,false);
 }finally{e.close();}
});

test('draft saves report canonical preparation loops up to five; review still refuses the loop',()=>{
 const {e,m,s}=setup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const venue=e.draft(w.token,null,workshopMarkdown('Venue','The venue instructions govern delivery timing.'),'venue').page;
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const catering=e.draft(w.token,null,workshopMarkdown('Catering','The caterer needs final numbers on Friday.'),'catering').page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','This memoir preserves workshop knowledge.\n\n[[venue]] explains delivery.\n\n[[catering]] explains meals.'),'index');
  e.prepareEdit(w.token,venue);e.prepareEdit(w.token,catering);
  e.publish(w.token,e.review(w.token,'Add venue and catering','Two fictional workshop pages.',[],'review').token,'publish');
  const a=commissioned(e,m.memoir,s.token,[m.index,venue,catering]);
  e.prepareEdit(a.token,m.index);e.draft(a.token,m.index,workshopMarkdown('Index','This memoir preserves workshop knowledge.'),'remove-root-links');
  e.prepareEdit(a.token,catering);e.draft(a.token,catering,workshopMarkdown('Catering','The caterer needs final numbers on Friday.\n\n[[venue]] explains delivery.'),'cat-child');
  e.prepareEdit(a.token,venue);const looped=e.draft(a.token,venue,workshopMarkdown('Venue','The venue instructions govern delivery timing.\n\n[[catering]] explains meals.'),'venue-child') as any;
  assert.deepEqual(looped.placementWarnings.map((warning:any)=>warning.error),['preparation_cycle']);
  assert.deepEqual(new Set(looped.placementWarnings[0].cycle.map((page:any)=>page.id)),new Set([venue,catering]));
  for(const step of looped.placementWarnings[0].cycle){assert.equal(step.as,'parent');assert.notEqual(step.needs,step.id);assert.ok(step.title);}
  assert.throws(()=>e.review(a.token,'Loops','Fictional canonical loops.',[],'review-loop'),(error:any)=>{
   assert.equal(error.code,'preparation_cycle');const detail=JSON.parse(error.message);assert.equal(detail.cycle.length,2);assert.match(detail.message,/own preparation/);return true;
  });
  // Independent self-parent loops still have a bounded diagnostic, even though
  // advisory self-recommendations are allowed by the authoring tests.
  let last:any;
  for(let i=0;i<6;i++){
   e.prepareEdit(a.token,e.store.unit.ordinary.root);const title=`Shift ${i}`,page=e.draft(a.token,null,workshopMarkdown(title,'A fictional shift note.'),`shift-${i}`).page;
   e.prepareEdit(a.token,page);last=e.draft(a.token,page,workshopMarkdown(title,`A fictional shift note.\n\n[[${page}]] supplies its own context.`),`shift-loop-${i}`) as any;
  }
  assert.equal(last.placementWarnings.filter((warning:any)=>warning.error==='preparation_cycle').length,5);
 }finally{e.close();}
});

test('task_finish closes writing when nothing is drafted, and refuses truthfully while a draft remains (#808)',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const draft=e.draft(w.token,null,workshopMarkdown('Venue','The venue instructions govern delivery timing.'),'create');
  assert.deepEqual(e.tasks.closingSteps(e.session(w.token))!.map(x=>x.operation),['task_finish','publication_commit','task_finish']);
  assert.throws(()=>e.tasks.finish(w.token,'unable','No changes were published.','early-finish'),error=>{
   assert.ok(error instanceof MemoirError);const d=JSON.parse(error.message);
   assert.equal(d.error,'writing_unfinished');assert.deepEqual(d.activeDrafts,[draft.page]);return true;
  });
  e.revertDraft(w.token,draft.page,'revert');
  assert.deepEqual(e.tasks.closingSteps(e.session(w.token))!.map(x=>x.operation),['task_finish','task_finish']);
  assert.equal(e.tasks.finish(w.token,'unable','No changes were published.','finish').status,'finished');
  // The finish is the durable no-change record: no empty publication, writing closed.
  assert.equal(e.session(w.token,false).data.closedWriting,true);
  assert.deepEqual(e.store.list('publication',{parent:w.task}),[]);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type='publication'").get()!.n,0);
  assert.equal(e.store.get(w.task)!.data.completion,'No changes were published.');
 }finally{e.close();}
});

test('an ordinary review needs a draft; a refused finish leaves writing open (#808)',()=>{
 const {e,m,s}=setup();try{
  const w=worker(e,m.memoir,sendMemory(e,s.token,'The fictional workshop opens at nine.').batch);e.read(w.token,m.index);
  // Larch-like fictional case: the writer describes needed changes but never drafts them.
  for(const review of [()=>e.review(w.token,'Update the demonstration plan','The newer revision supersedes the proposed date and room.',[],'review'),
   ()=>e.publicationPrepare(w.token,'Already represented','The page already records this fictional fact.',[],'prepare')])
   assert.throws(review,error=>{assert.ok(error instanceof MemoirError);assert.equal(error.code,'no_drafts');assert.match(JSON.parse(error.message).message,/task_finish/);return true;});
  assert.throws(()=>e.tasks.finish(w.token,'success','Saved.','early'),{code:'items_unconfirmed'});
  assert.equal(e.session(w.token).data.closedWriting,false);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index','The fictional workshop opens at nine.'),'draft');
  assert.equal(e.publish(w.token,e.review(w.token,'Record the opening time','Record the supplied opening time.',[],'review2').token,'publish').status,'published');
 }finally{e.close();}
});

test('alias refusal preserves drafts and guides a readable canonical link without exposing a guessed target',()=>{
 const {e,m}=legacySetup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const child=e.draft(w.token,null,workshopMarkdown('Tool care','Tool care explains how to choose maintenance for workshop tools.'),'create-care');
  const original=workshopMarkdown('Index','This memoir preserves workshop knowledge.');
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,original,'initial-index');
  const foreign={index:e.memoir(m.editor).data.index};
  let message='';
  for(const target of [child.page,'missing-page',foreign.index]){
   assert.throws(()=>e.draft(w.token,m.index,workshopMarkdown('Index',`This memoir preserves workshop knowledge.\n\n[[${target}|Tool care]]`),`alias-${target}`),error=>{
    assert.ok(error instanceof MemoirError);assert.equal(error.code,'link_target');
    assert.match(error.message,/readable label and reason to visit in prose beside the link/);
    assert.match(error.message,/sys_publish/);
    if(message)assert.equal(error.message,message);else message=error.message;
    return true;
   });
  }
  const drafts=e.store.list('draft',{state:'active'});
  assert.equal(drafts.find(d=>d.parent===m.index)!.data.body,workshopOpening+'\n\nThis memoir preserves workshop knowledge.');
  assert.ok(drafts.some(d=>d.parent===child.page));
  const body=`${workshopOpening}\n\nThis memoir preserves workshop knowledge.\n\nFor choosing a tool's care, [[${child.page}]] explains the available methods.`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),'readable-index');
  e.prepareEdit(w.token,child.page);const review=e.review(w.token,'Add tool care','Connect new guidance with a useful route.',[],'review-care');
  assert.equal(e.publish(w.token,review.token,'publish-care').status,'published');
  assert.equal(e.store.get(child.page)!.data.parent,m.index);
  // The identifier is stored under the target's readable name (#138).
  assert.equal(e.store.get(m.index)!.data.body,body.replace(child.page,'tool-care'));
 }finally{e.close();}
});
