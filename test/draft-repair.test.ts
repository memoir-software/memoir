import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoirError} from '../src/store.ts';
import {worker,markdown as pageMarkdown,prepare} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';

const introductions:Record<string,string>={
 Index:'This fictional workshop keeps practical knowledge about preparing a shared event, with separate accounts for the venue and the work of bringing supplies to it. The index explains that common setting and introduces the subjects a volunteer may need when planning a visit. Building access and delivery arrangements are related, but a change in one does not necessarily change the other. Keeping their records distinct lets a reader find the relevant instructions while understanding how the activities fit together. The routes below lead to those subjects and preserve their relationship as the workshop learns more.',
 Venue:'Venue instructions explain how volunteers enter and use the building where this fictional workshop holds its shared events. Access is a property of the place, while delivery planning concerns how people bring the materials needed for a particular session. Keeping the venue instructions in their own account lets several activities refer to them without making conflicting copies of the access guidance. This page introduces that practical distinction and records the arrangements available to a volunteer. Specific observations below describe what is known about access rather than promising that every future visit will have the same conditions.',
 'Delivery plan':'Delivery planning connects the supplies needed for a workshop session with the people and movements needed to bring them to the venue. The plan records the sequence of that work and directs volunteers to the venue instructions when they need building access details. Those instructions have their own home because other activities use the same building; linking to them does not make them part of the delivery plan. Keeping that distinction visible helps a new volunteer understand which record to consult and where a later correction belongs. The details below describe the fictional arrangements without making a second authoritative copy of venue guidance.',
 'Secret venue instructions':'This separate fictional workshop keeps its building arrangements in an independent memoir. Its participants use the venue record to understand where access instructions belong and how they relate to their own preparation work. A different workshop can have a page with a similar subject without gaining permission to read this one, so the description identifies only the local setting. The record below holds the particular access condition supplied for this fixture. Its title and body must remain within this memoir when an unrelated reader guesses an identifier or tries to use it in a canonical link.'
};
introductions['Venue guide']=introductions.Venue;
function markdown(title:string,body:string,requires:string[]=[]){
 assert.ok(introductions[title],`Missing fictional introduction for ${title}`);
 return pageMarkdown(title,`${introductions[title]}\n\n${body}`,requires);
}
function rendered(title:string,body:string){return `# ${title}\n\n${introductions[title]}\n\n${body}\n`;}
function refusal(call:()=>unknown){try{call();}catch(error){assert.ok(error instanceof MemoirError);return {code:error.code,message:error.message};}assert.fail('Expected refusal');}
function start(e:ReturnType<typeof setup>['e'],task:string){
 const next=e.tasks.start(task,crypto.randomUUID(),crypto.randomUUID());prepare(e,next.token,next.entry);for(const page of next.required)prepare(e,next.token,page);return {...next,task};
}

// Fictional reproduction of the observed create/create/link/review/repair path.
// The retired memory/report helper arguments produced the same report actor.
// Exercise immediate repair and actual same-task continuation instead.
for(const continued of [false,true])test(`ordinary report repairs a new draft in place ${continued?'after same-task handoff':'in its original context'}`,()=>{
 const {e,m,s,a}=setup();try{
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep venue access and delivery planning discoverable as separate workshop subjects.'},'contribute');
  const batch=e.unsent.send(s.token,m.memoir,'send').batches[0].batch;
  let w=worker(e,m.memoir,batch);assert.equal(e.session(w.token).data.role,'report');e.batches.read(w.token);e.read(w.token,m.index);e.prepareEdit(w.token,m.index);
  const venue=e.draft(w.token,null,markdown('Venue','Venue instructions describe setup access.'),'venue');
  const plan=e.draft(w.token,null,markdown('Delivery plan',`Deliveries follow venue instructions.\n\n[[${venue.page}]] explains access.`),'plan');
  e.draft(w.token,m.index,markdown('Index',`Workshop knowledge.\n\n[[${venue.page}]] explains the venue.\n\n[[${plan.page}]] records deliveries.`),'index');
  assert.throws(()=>e.review(w.token,'Add delivery knowledge','Retain venue instructions and the delivery plan.',[],'bad-review'),error=>{
   assert.ok(error instanceof MemoirError);assert.equal(error.code,'canonical_parent');
   const detail=JSON.parse(error.message);assert.equal(detail.page.id,venue.page);
   assert.deepEqual(new Set(detail.parents.map((p:any)=>p.id)),new Set([m.index,plan.page]));
   assert.equal(detail.actualCanonicalParents,2);assert.match(detail.message,/Saved drafts remain active/);return true;
  });
  assert.equal(e.store.list('draft',{state:'active'}).length,3);
  assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  assert.throws(()=>e.read(s.token,plan.page),{code:'unavailable'});
  if(continued){
   const prior=w;e.tasks.handoff(w.token,'Repair the delivery plan canonical link into a door, keeping the same page IDs.','handoff');
   assert.equal(e.batches.wait(s.token,batch).reply,undefined);
   w=start(e,prior.task);assert.notEqual(w.session,prior.session);assert.equal(w.task,prior.task);e.batches.read(w.token);
   prepare(e,w.token,m.index);e.draftRead(w.token,m.index);e.draftRead(w.token,plan.page);
  }
  // The same ID must stay usable: no revert, recreation or dangling-link repair.
  e.prepareEdit(w.token,plan.page);
  const repaired=e.draft(w.token,plan.page,markdown('Delivery plan',`Deliveries follow venue instructions.\n\n→ [[${venue.page}]] explains access.`),'repair');
  assert.equal(repaired.page,plan.page);
  const preview=e.draftRead(w.token,plan.page);assert.equal(preview.status,'delivered');
  if(preview.status==='delivered'){assert.equal(preview.draft,true);assert.equal(preview.placement,'connected');assert.match(preview.markdown,/→ \[\[/);}
  for(const target of [m.index,venue.page,plan.page]){e.draftRead(w.token,target);e.prepareEdit(w.token,target);}
  const review=e.review(w.token,'Add delivery knowledge','Retain venue instructions and the repaired plan.',[],'review');
  assert.equal(e.publish(w.token,review.token,'publish').status,'published');
  assert.equal(e.store.get(plan.page)!.data.parent,m.index);
  assert.equal(e.store.get(venue.page)!.data.parent,m.index);
  assert.deepEqual(e.page(plan.page).links.map(link=>({target:link.target,door:link.door})),[{target:venue.page,door:true}]);
  e.batches.confirm(w.token,{item:1,result:'saved',pages:[venue.page,plan.page]},'confirm');
  e.tasks.finish(w.token,'success','Venue access and deliveries now have distinct routes.','finish');
  assert.equal(e.batches.wait(s.token,batch).outcome,'success');
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(w.task)!.n),1);
  const fresh=e.contexts.open(a.token,'fresh-reader');prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
  const actual=e.read(fresh.token,plan.page);assert.equal(actual.status,'delivered');
  if(actual.status==='delivered')assert.equal(actual.markdown,rendered('Delivery plan','Deliveries follow venue instructions.\n\n→ [[venue]] explains access.'));
  assert.equal(e.read(fresh.token,venue.page).status,'delivered');
 }finally{e.close();}
});

test('a saved draft carries no preview pointer, is readable through the worker tool by name, and stays private',async()=>{
 const {e,m,s}=setup();try{
  const w=worker(e,m.memoir);e.read(w.token,m.index);e.prepareEdit(w.token,m.index);
  const d=e.draft(w.token,null,markdown('Venue','Venue instructions describe setup access.'),'create');
  // A step-shaped pointer read as a required call (#872); draft_read stays a listed tool.
  assert.equal('preview' in d,false);e.prepareEdit(w.token,d.page);assert.equal('preview' in e.draftEdit(w.token,d.page,d.revision,[{old:'setup access',new:'morning access'}],'edit'),false);
  const tool=workerTools(e,w.token).find(t=>t.name==='draft_read')!;
  const result=await tool.execute('preview',{page:'venue'});
  const delivered=JSON.parse(result.content.filter(c=>c.type==='text').map(c=>c.text).join(''));
  assert.equal(delivered.markdown,markdown('Venue','Venue instructions describe morning access.')+'\n');assert.equal(delivered.publishedReadingCredit,false);
  const read=e.read(w.token,d.page);assert.equal(read.status,'delivered');
  if(read.status==='delivered'){assert.ok('draft' in read&&read.draft);assert.ok('placement' in read&&read.placement==='unplaced');}
  assert.equal(e.store.get(d.page),undefined);
  const unknown=`p_${'f'.repeat(32)}`;
  assert.deepEqual(refusal(()=>e.read(s.token,d.page)),refusal(()=>e.read(s.token,unknown)));
  const other=worker(e,m.memoir);assert.deepEqual(refusal(()=>e.draftRead(other.token,d.page)),refusal(()=>e.draftRead(other.token,unknown)));
  // Editors now share document commands, but own-task authority still binds.
  const editor=start(e,fixtureEditor(e,m.memoir).task);prepare(e,editor.token,m.index);
  e.tasks.scratchpad(editor.token,'Inspect a separate venue draft without publishing it.','plan');
  e.reorganizationCheck(editor.token,{original:'Inspected the fictional venue material.',preservation:'No published page is changed.',connections:'The temporary draft remains unplaced.'},'checks');
  const own=e.draft(editor.token,null,markdown('Venue guide','Only this editor task owns the unpublished guide.'),'editor-create');
  const editorRead=workerTools(e,editor.token,'editor').find(t=>t.name==='draft_read')!;assert.ok(editorRead);
  const editorResult=await editorRead.execute('own',{page:'venue-guide'});
  assert.equal(JSON.parse(editorResult.content.filter(c=>c.type==='text').map(c=>c.text).join('')).markdown,markdown('Venue guide','Only this editor task owns the unpublished guide.')+'\n');
  assert.throws(()=>e.draftRead(editor.token,d.page),{code:'unavailable'});
  assert.throws(()=>e.draftRead(w.token,own.page),{code:'unavailable'});
  e.revertDraft(w.token,d.page,'revert');assert.throws(()=>e.draftRead(w.token,d.page),/unavailable/);
 }finally{e.close();}
});

test('preview withholds unread preparation and cannot replace published-base reading credit',()=>{
 const {e,m,s}=setup();try{
  const first=worker(e,m.memoir);e.read(first.token,m.index);e.prepareEdit(first.token,m.index);
  const guide=e.draft(first.token,null,markdown('Venue guide','The venue permits morning access.'),'guide');
  e.draft(first.token,m.index,markdown('Index',`Workshop knowledge.\n\n[[${guide.page}]] describes access.`),'index');
  e.prepareEdit(first.token,guide.page);
  e.publish(first.token,e.review(first.token,'Add venue','Preserve access instructions.',[],'review').token,'publish');
  // A fresh ordinary context must read the draft's canonical ancestor.
  const initial=worker(e,m.memoir);prepare(e,initial.token,m.index);prepare(e,initial.token,guide.page);e.prepareEdit(initial.token,guide.page);
  const plan=e.draft(initial.token,null,markdown('Delivery plan','Deliveries use the venue guidance.'),'plan');
  e.draft(initial.token,guide.page,markdown('Venue guide',`The venue permits morning access.\n\n[[${plan.page}]] describes deliveries.`),'place-plan');
  e.tasks.handoff(initial.token,'Continue the delivery plan.', 'handoff');
  const r=e.tasks.start(initial.task,'next','next');prepare(e,r.token,r.entry);for(const page of r.required)prepare(e,r.token,page);prepare(e,r.token,m.index);
  const withheld=e.draftRead(r.token,plan.page);assert.equal(withheld.status,'withheld');
  if(withheld.status==='withheld'){assert.deepEqual(withheld.missing.map(x=>x.id),[guide.page]);assert.deepEqual(withheld.missing[0].nextRead,{operation:'draft_read',arguments:{page:guide.page}});}
  assert.equal(e.draftRead(r.token,guide.page).status,'delivered');assert.equal(e.draftRead(r.token,plan.page).status,'delivered');
  // A preview does not grant the published guide's base reading for editing.
  assert.equal(e.credited(e.session(r.token),e.page(guide.page)),false);
  assert.throws(()=>e.prepareEdit(r.token,guide.page),{code:'read_before_write'});
  prepare(e,r.token,guide.page);
  // A cyclic recommendation supplies advice without changing preparation.
  e.prepareEdit(r.token,plan.page);e.draft(r.token,plan.page,markdown('Delivery plan','Deliveries use the venue guidance.',[plan.page]),'recommend-self');
  assert.equal(e.draftRead(r.token,plan.page).status,'delivered');
  e.revertDraft(r.token,plan.page,'revert-plan');e.revertDraft(r.token,guide.page,'revert-guide');
  e.tasks.finish(r.token,'success','Fixture preview checked.','finish-preview');
  const w=worker(e,m.memoir);e.read(w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,guide.page);e.prepareEdit(w.token,guide.page);
  e.draft(w.token,guide.page,markdown('Venue guide','The venue permits morning access. Bring a trolley.'),'edit-guide');
  assert.equal(e.draftRead(w.token,guide.page).status,'delivered');
  // A preview must not replace the base credit and make the second edit fail.
  e.draft(w.token,guide.page,markdown('Venue guide','The venue permits morning access. Bring two trolleys.'),'edit-again');
  const read=e.read(w.token,guide.page);assert.equal(read.status,'delivered');
  if(read.status==='delivered')assert.equal(read.markdown,markdown('Venue guide','The venue permits morning access.')+'\n');
 }finally{e.close();}
});

test('native drafting refuses a separate unit page like an unknown ID without disclosing its title',()=>{
 const {e,m}=setup(),foreign=setup();try{
  const f=foreign.e,writer=worker(f,foreign.m.memoir);prepare(f,writer.token,foreign.m.index);f.prepareEdit(writer.token,foreign.m.index);
  const secret=f.draft(writer.token,null,markdown('Secret venue instructions','The private fixture requires a badge.'),'secret').page;
  f.draft(writer.token,foreign.m.index,markdown('Index',`Foreign knowledge.\n\n[[${secret}]] holds venue instructions.`),'link');f.prepareEdit(writer.token,secret);
  f.publish(writer.token,f.review(writer.token,'Foreign fixture','Keep the separate native page.',[],'review').token,'publish');
  const w=worker(e,m.memoir);e.read(w.token,m.index);e.prepareEdit(w.token,m.index);
  const refusals=[];const indexBefore=e.page(m.index);
  for(const target of [secret,`p_${'f'.repeat(32)}`]){
   refusals.push(refusal(()=>e.read(w.token,target)));
   assert.doesNotMatch(JSON.stringify(refusals),/Secret venue instructions|requires a badge/);
   assert.throws(()=>e.draft(w.token,m.index,markdown('Index',`Workshop knowledge.\n\n[[${target}]] is an invalid child.`),target),
    error=>error instanceof MemoirError&&error.code==='link_target'&&/^Unknown page reference/.test(error.message)&&!error.message.includes('Secret venue instructions'));
  }
  assert.deepEqual(refusals[0],refusals[1]);assert.deepEqual(e.page(m.index),indexBefore);
  assert.equal(e.store.list('draft',{state:'active'}).length,0);
 }finally{e.close();foreign.e.close();}
});
