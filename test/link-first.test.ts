import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoirError} from '../src/store.ts';
import {worker,prepare,markdown as pageMarkdown} from './helpers.ts';
const key=()=>crypto.randomUUID();
const background:Record<string,string>={
 Index:'The workshop brings together equipment care, material storage and practical methods for volunteers preparing shared pottery sessions. Its records distinguish the operating arrangements from the observations collected during individual firings. A newcomer needs that distinction before choosing a detailed subject, because a note about one experiment does not establish a general procedure. The index introduces the areas that support this work and gives each a clear route, while detailed measurements and explanations remain with the subject they describe.',
 Kiln:'The kiln record explains how the workshop keeps track of its firing equipment and the observations made while using it. A firing can involve several materials and different conditions, so the record distinguishes equipment care from the outcome of a particular experiment. Volunteers consult the log to understand which observations belong together and which questions still require investigation. This context makes the individual firing entries intelligible without treating an isolated successful result as a universal rule for every material used in the workshop.',
 Glazes:'Glaze storage connects the workshop materials with the experiments that use them. Containers need an intelligible record of their contents so volunteers can distinguish a known mixture from an unidentified remainder. The storage notes explain how labels and observations support later comparison, while firing outcomes belong with the experiments that produced them. Keeping these subjects connected helps a newcomer understand what a jar represents without assuming that its appearance proves either its composition or the result it will produce in a different firing.',
 Notes:'Workshop notes retain observations that may become useful when volunteers compare pottery sessions. Each observation needs enough context to distinguish what was seen from the explanation proposed for it. A note about a kiln or glaze can lead a reader to the appropriate subject without replacing that subject’s own account. These notes therefore support investigation across sessions while leaving operating guidance in its established home. Their role is to keep the questions and circumstances understandable when the original observer is no longer present to explain them.',
 Methods:'The workshop compares dry and wet glazing as distinct practical methods whose results depend on the material and conditions recorded for each trial. A useful method description explains the distinction before offering particular observations, so volunteers do not confuse an individual result with a general instruction. The record keeps that background with the method even when the navigation changes. Readers can then compare later trials against the same explanation and decide which details matter for the pottery session they are preparing, without reconstructing its earlier location.',
 Practices:'Workshop practices organize related methods around the practical decisions a volunteer needs to make when preparing pottery work. A method retains its own explanation and observations, while this broader subject explains why those methods are considered together. Grouping the records should help readers choose a relevant route without changing the meaning of the material beneath it. A direct route may still serve someone who already knows which method is needed. Both routes must reach the same retained account, so navigation does not create competing versions of the underlying guidance.',
};
function markdown(title:string,body:string){return pageMarkdown(title,background[title]+'\n\n'+body);}
const body='The workshop opens at nine.\n\nDeliveries arrive on Tuesdays and Fridays.';
function refusal(f:()=>unknown,code:string){
 try{f();}catch(error){assert.ok(error instanceof MemoirError,String(error));assert.equal(error.code,code,error.message);return error.message.startsWith('{')?JSON.parse(error.message):{message:error.message};}
 assert.fail(`Expected ${code}`);
}
/** A published fictional index with a Kiln child, read by a fresh writer. */
function fixture(){
 const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const kiln=e.draft(w.token,null,markdown('Kiln','The kiln log records each firing.'),key()).page;
 e.draft(w.token,m.index,markdown('Index',`${body}\n\n[[${kiln}]] explains kiln care.`),key());
 for(const target of [m.index,kiln])e.prepareEdit(w.token,target);
 e.publish(w.token,e.review(w.token,'Fixture','Create fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
 const writer=worker(e,m.memoir);const read=e.read(writer.token,m.index) as any;e.prepareEdit(writer.token,m.index);
 return {...f,kiln,writer,read};
}
const indexLinks=(e:Engine,index:string)=>e.store.list<any>('draft',{state:'active'}).find(d=>d.parent===index)!.data.links;

test('a parent links a new page before it is drafted: the save warns, the page binds when drafted, and review publishes (D-251, #809)',()=>{
 const {e,m,kiln,writer,read}=fixture();try{
  const linked=e.draftEdit(writer.token,m.index,read.revision,[{old:'explains kiln care.',new:'explains kiln care.\n\n[[glazes]] explains glaze storage.'}],key()) as any;
  assert.equal(linked.status,'draft');
  assert.deepEqual(linked.linkWarning.links,['[[glazes]]']);
  assert.match(linked.linkWarning.message,/binds when you draft its page/);
  const pending=indexLinks(e,m.index).find((l:any)=>l.target!==kiln).target;
  assert.match((e.draftRead(writer.token,m.index) as any).markdown,/\[\[glazes\]\] explains glaze storage/);
  // Review refuses the unresolved link, names it and keeps every draft.
  const held=e.store.list('draft',{state:'active'}),publications=e.store.list('publication');
  const refused=refusal(()=>e.review(writer.token,'Glazes','Add glaze storage.',[],key()),'link_target');
  assert.equal(refused.link,'[[glazes]]');assert.match(refused.next,/Draft the page named glazes/);
  assert.deepEqual(e.store.list('draft',{state:'active'}),held);
  assert.deepEqual(e.store.list('publication'),publications);
  assert.equal(e.draftRead(writer.token,m.index).status,'delivered');
  // Drafting the page binds the link: it takes the ID the link holds, and the parent draft is unchanged.
  const created=e.draft(writer.token,null,markdown('Glazes','Glazes are kept in sealed jars.'),key()) as any;
  assert.equal(created.page,pending);
  assert.deepEqual(created.linkedFrom,[{page:m.index,title:'Index',canonical:true}]);
  assert.equal(created.next,'Saving this draft again and its review both need edit_prepare for this page in this context.','Its canonical link already exists: only the preparation remains.');
  assert.equal((e.draftRead(writer.token,created.page) as any).placement,'connected');
  assert.equal(refusal(()=>e.review(writer.token,'Glazes','Add glaze storage.',[],key()),'edit_preparation_required').page,created.page);
  for(const target of [m.index,created.page])e.prepareEdit(writer.token,target);
  e.publish(writer.token,e.review(writer.token,'Glazes','Add glaze storage.',[],key()).token,key());
  assert.deepEqual(e.store.get<any>(m.index)!.data.links,[{target:kiln,door:false},{target:created.page,door:false}]);
  assert.equal(e.store.get<any>(created.page)!.data.parent,m.index);
  assert.equal(e.page(created.page).body,background.Glazes+'\n\nGlazes are kept in sealed jars.');
  const fresh=worker(e,m.memoir);prepare(e,fresh.token,m.index);
  assert.match(e.read(fresh.token,created.page).markdown!,/Glazes are kept in sealed jars\./);
 }finally{e.close();}
});

test('a new page\'s first save says what its next save and its review need: edit_prepare, bound to the page\'s proposed path',()=>{
 const {e,m,writer,read}=fixture();try{
  const glazes=(storage:string)=>markdown('Glazes',`Glazes are kept in ${storage} jars.`);
  // The first save of a new page needs no preparation, and says what comes next.
  const created=e.draft(writer.token,null,glazes('sealed'),key()) as any;
  assert.equal(created.status,'draft');
  assert.equal(created.next,'Add a canonical link from its parent before publication, with a readable title and reason to visit. Saving this draft again and its review both need edit_prepare for this page in this context. That preparation is tied to the page\'s proposed path, so call it after the parent link is drafted; one made earlier has to be repeated then.');
  // Saving the draft again, whole or by passage, is refused until the page is prepared here.
  const prepare={operation:'edit_prepare',arguments:{page:created.page}};
  assert.deepEqual(refusal(()=>e.draft(writer.token,created.page,glazes('labelled'),key()),'edit_preparation_required').next,prepare);
  assert.deepEqual(refusal(()=>e.draftEdit(writer.token,created.page,created.revision,[{old:'sealed',new:'labelled'}],key()),'edit_preparation_required').next,prepare);
  e.prepareEdit(writer.token,created.page);
  const resaved=e.draft(writer.token,created.page,glazes('labelled'),key()) as any;
  assert.equal(resaved.status,'draft');assert.equal(resaved.next,undefined,'Only the first save of a new page carries the step.');
  // Drafting the parent link changes the page's proposed path: the earlier preparation no longer counts.
  e.draftEdit(writer.token,m.index,read.revision,[{old:'explains kiln care.',new:'explains kiln care.\n\n[[glazes]] explains glaze storage.'}],key());
  assert.deepEqual(refusal(()=>e.draft(writer.token,created.page,glazes('dated'),key()),'edit_preparation_required').next,prepare);
  assert.equal(refusal(()=>e.review(writer.token,'Glazes','Add glaze storage.',[],key()),'edit_preparation_required').page,created.page);
  // Prepared after the link exists, it holds for the next save and for the review.
  e.prepareEdit(writer.token,created.page);
  assert.equal(e.draft(writer.token,created.page,glazes('dated'),key()).status,'draft');
  e.publish(writer.token,e.review(writer.token,'Glazes','Add glaze storage.',[],key()).token,key());
  assert.equal(e.page(created.page).parent,m.index);
 }finally{e.close();}
});

test('where no editorial rules exist for the memoir, a new page\'s first save names only the parent link',()=>{
 const {e,writer}=fixture();try{
  // Stands in for a store without a unit, where nothing requires edit_prepare.
  e.companions.enabled=()=>false;
  const created=e.draft(writer.token,null,markdown('Glazes','Glazes are kept in sealed jars.'),key()) as any;
  assert.equal(created.next,'Add a canonical link from its parent before publication, with a readable title and reason to visit.');
  assert.equal(e.draft(writer.token,created.page,markdown('Glazes','Glazes are kept in labelled jars.'),key()).status,'draft');
 }finally{e.close();}
});

test('a link naming no page keeps its binding across saves and reverts; IDs and title spellings are still refused',()=>{
 const {e,m,writer,read}=fixture();try{
  e.draftEdit(writer.token,m.index,read.revision,[{old:'explains kiln care.',new:'explains kiln care.\n\n[[glazes]] explains glaze storage.'}],key());
  const pending=indexLinks(e,m.index)[1].target;
  // A whole-body rewrite and a second draft linking the same name share the binding.
  const index=e.draftRead(writer.token,m.index) as any;
  e.draft(writer.token,m.index,index.markdown.replace('glaze storage.','glaze storage and labels.'),key());
  assert.equal(indexLinks(e,m.index)[1].target,pending);
  const notes=e.draft(writer.token,null,markdown('Notes','Notes collect kiln observations.\n\n→ [[glazes]] explains storage.'),key()) as any;
  assert.deepEqual(notes.linkWarning.links,['[[glazes]]']);
  const glazes=e.draft(writer.token,null,markdown('Glazes','Glazes are kept in sealed jars.'),key()) as any;
  assert.equal(glazes.page,pending);
  assert.deepEqual(new Set(glazes.linkedFrom.map((l:any)=>l.page)),new Set([m.index,notes.page]));
  // Reverting the new page leaves the link unresolved again; drafting it again rebinds.
  e.revertDraft(writer.token,glazes.page,key());
  assert.deepEqual((e.draftRead(writer.token,m.index) as any).status,'delivered');
  const again=e.draftRead(writer.token,m.index) as any;
  const resaved=e.draft(writer.token,m.index,again.markdown,key()) as any;
  assert.deepEqual(resaved.linkWarning.links,['[[glazes]]']);
  assert.equal(refusal(()=>e.review(writer.token,'Glazes','Add glazes.',[],key()),'link_target').link,'[[glazes]]');
  assert.equal(e.draft(writer.token,null,markdown('Glazes','Glazes are kept in sealed jars.'),key()).page,pending);
  // Only a page name is a page still to draft.
  const current=(e.draftRead(writer.token,m.index) as any).markdown;
  const held=e.store.list('draft',{state:'active'});
  assert.match(refusal(()=>e.draft(writer.token,m.index,current.replace('[[glazes]]','[[Glaze Notes]]'),key()),'link_target').message,/Link it as \[\[glaze-notes\]\]/);
  assert.deepEqual(e.store.list('draft',{state:'active'}),held);
  assert.match(refusal(()=>e.draft(writer.token,m.index,current.replace('[[glazes]]',`[[p_${'0'.repeat(32)}]]`),key()),'link_target').message,/^Unknown page reference/);
  assert.deepEqual(e.store.list('draft',{state:'active'}),held);
  assert.match(refusal(()=>e.draft(writer.token,m.index,current.replace('[[glazes]]','[[sys_absent]]'),key()),'link_target').message,/^Unknown page reference/);
  assert.deepEqual(e.store.list('draft',{state:'active'}),held);
  // The recreated identity and both references survive an actual publication.
  e.draft(writer.token,m.index,current+'\n\n[[notes]] collects workshop observations.',key());
  for(const target of [m.index,pending,notes.page])e.prepareEdit(writer.token,target);
  e.publish(writer.token,e.review(writer.token,'Glazes and notes','Connect the retained drafts without changing their identities.',[],key()).token,key());
  assert.deepEqual(e.page(notes.page).links,[{target:pending,door:true}]);
  assert.equal(e.page(pending).parent,m.index);
  assert.equal(e.page(pending).body,background.Glazes+'\n\nGlazes are kept in sealed jars.');
 }finally{e.close();}
});

test('a link to a published page binds at save as before, and a pending link does not hide placement warnings',()=>{
 const {e,m,kiln,writer,read}=fixture();try{
  prepare(e,writer.token,kiln);
  const saved=e.draftEdit(writer.token,m.index,read.revision,[{old:'explains kiln care.',new:'explains kiln care.\n\n→ [[kiln]] lists firings.'}],key()) as any;
  assert.equal(saved.linkWarning,undefined);
  assert.deepEqual(indexLinks(e,m.index),[{target:kiln,door:false},{target:kiln,door:true}]);
  const notes=e.draft(writer.token,null,markdown('Notes','Notes collect kiln observations.\n\n[[kiln]] is a second parent.\n\n[[glazes]] comes later.'),key()) as any;
  assert.deepEqual(notes.linkWarning.links,['[[glazes]]']);
  assert.ok(notes.placementWarnings.some((w:any)=>w.error==='canonical_parent'&&w.page.id===kiln));
 }finally{e.close();}
});

test('a reorganization stage links a new page before drafting it (#809)',()=>{
 const f=setup(),{e,m}=f;try{
  const filler='Retained workshop context. '.repeat(320);
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  const methods=e.draft(seed.token,null,markdown('Methods','The method keeps a useful distinction between dry and wet glazing.'),key()).page;
  e.draft(seed.token,m.index,markdown('Index',`The workshop organizes its methods.\n\n[[${methods}]] explains the method.\n\n${filler}`),key());
  for(const target of [m.index,methods])e.prepareEdit(seed.token,target);
  e.publish(seed.token,e.review(seed.token,'Add methods','Fictional fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved fictional fixture.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());
  prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);prepare(e,w.token,methods);
  e.tasks.scratchpad(w.token,'Group the method under a new Practices page.',key());
  e.reorganizationCheck(w.token,{original:'Checked the fictional pages.',preservation:'Every method remains reachable.',connections:'Compared parents and doors.'},key());
  e.reorganizationProtect(w.token,[m.index,methods],false,key());
  e.prepareEdit(w.token,m.index);
  const index=e.draft(w.token,m.index,markdown('Index',`The workshop organizes its methods.\n\n[[practices]] organizes practical methods.\n\n→ [[${methods}]] provides the method directly.\n\n${filler}`),key()) as any;
  assert.deepEqual(index.linkWarning.links,['[[practices]]']);
  const practices=e.draft(w.token,null,markdown('Practices',`Workshop practices share an explanation.\n\n[[${methods}]] explains the method.`),key()) as any;
  assert.deepEqual(practices.linkedFrom,[{page:m.index,title:'Index',canonical:true}]);
  prepare(e,w.token,methods);
  for(const target of [m.index,methods,practices.page])e.prepareEdit(w.token,target);
  const r=e.review(w.token,'Group methods','Move Methods under Practices.',[],key()) as any;
  assert.ok(r.reviewers?.length,'The stage reached independent review.');
  assert.ok(r.candidate.some((p:any)=>p.id===practices.page));
  const v=e.tasks.start(r.reviewers[0],key(),key());prepare(e,v.token,v.entry);
  for(const page of v.required)prepare(e,v.token,page);
  const packet=e.reviewStage(v.token);
  const read=(version:'old'|'proposed',page:string)=>{let p=e.reviewPage(v.token,version,page);if(p.status==='withheld'){for(const q of p.missing!)read(version,q.id);p=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(p.status));};
  for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
  e.reviewVerdict(v.token,r.token,true,{original:'Compared the fictional method.',preservation:'Retained the exact method through grouping.',connections:'Checked both routes through the new parent.'},key());
  e.tasks.finish(v.token,'success','Verified the grouped method.',key());
  const methodBody=e.page(methods).body;
  e.publish(w.token,r.token,key());
  assert.equal(e.page(methods).parent,practices.page);assert.equal(e.page(methods).body,methodBody);
  assert.deepEqual(e.page(practices.page).links,[{target:methods,door:false}]);
  assert.deepEqual(e.page(m.index).links,[{target:practices.page,door:false},{target:methods,door:true}]);
  const fresh=worker(e,m.memoir);prepare(e,fresh.token,m.index);prepare(e,fresh.token,practices.page);
  assert.match(e.read(fresh.token,methods).markdown!,/useful distinction between dry and wet glazing/);
 }finally{e.close();}
});
