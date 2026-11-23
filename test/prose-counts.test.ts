import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,prepare,markdown,workshopMarkdown,workshopOpening,commissioned,source as admit} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
import {refusalText,EXISTING_PAGE_RULE} from '../src/refusals.ts';
const key=()=>crypto.randomUUID();
// All workshop fixtures below include the same opening and blank line.
const openingCharacters=workshopOpening.length+2;
const checks={original:'Compared the supplied fictional records.',preservation:'Checked the proposed fictional meaning.',connections:'Checked the fictional preparation and links.'};

test('stored-body counts exclude citations, definitions and generated markers, retain qualifications and use UTF-16',async()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional uncertainty','Keep doubt: maybe.',m.memoir);
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,workshopMarkdown('Index',`Keep doubt: maybe.[^note]\n\n[^note]: ${source}\n  Additional retained source machinery.`),key());
  const draft=e.draftRead(w.token,m.index);assert.equal(draft.proseCharacters,openingCharacters+18);
  e.publish(w.token,e.review(w.token,'Retain uncertainty','Preserve the qualification.',[source],key()).token,key());
  const current=e.read(s.token,m.index);assert.equal(current.proseCharacters,openingCharacters+18);
  if(current.status==='delivered'){assert.match(current.markdown,/maybe\.\[\^note\]/);assert.doesNotMatch(current.markdown,/Additional retained source/);}
  const next=worker(e,m.memoir);prepare(e,next.token,m.index);e.prepareEdit(next.token,m.index);
  const pageTool=workerTools(e,next.token).find(t=>t.name==='read')!;
  const pageOutput=await pageTool.execute(key(),{page:'index'});
  const deliveredPage=JSON.parse((pageOutput.content[0] as any).text);
  assert.equal(deliveredPage.proseCharacters,openingCharacters+18);
  assert.equal(deliveredPage.openingCharacters,workshopOpening.length);
  assert.equal(deliveredPage.openingMinimumCharacters,500);
  assert.match(pageTool.description,/proseCharacters.*stored body/);
  const body='Keep doubt: maybe. Review by #remind/2026-12-01.';
  e.draft(next.token,m.index,workshopMarkdown('Index',body),key());
  const dated=e.draftRead(next.token,m.index);assert.equal(dated.proseCharacters,openingCharacters+48);
  if(dated.status==='delivered')assert.match(dated.markdown,/<!-- memoir-review:dr_/);
  assert.equal(e.read(next.token,m.index).proseCharacters,openingCharacters+18,'Existing-page reads still use the published base.');
  const unicode=e.draft(next.token,null,workshopMarkdown('Seed','Maybe 🌱.'),key());
  const tool=workerTools(e,next.token).find(t=>t.name==='draft_read')!;
  const output=await tool.execute(key(),{page:'seed'});
  const deliveredDraft=JSON.parse((output.content[0] as any).text);
  assert.equal(deliveredDraft.proseCharacters,openingCharacters+9);
  assert.equal(deliveredDraft.openingCharacters,undefined,'A new page has no existing opening to assess before an edit.');
  assert.match(tool.description,/proseCharacters.*draft body/);
  assert.equal(e.read(next.token,unicode.page).proseCharacters,openingCharacters+9,'New-page reads route to the same owned draft.');
 }finally{e.close();}
});

for(const size of [4000,4001,8000,8001])test(`count ${size} matches the unchanged automatic size trigger`,()=>{
 const {e,m,s}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const body='Fictional detail. '+'x'.repeat(size-18);
  e.draft(w.token,m.index,markdown('Index',body),key());
  assert.equal(e.draftRead(w.token,m.index).proseCharacters,size);
  e.publish(w.token,e.review(w.token,'Retain detail','Fictional boundary fixture.',[],key()).token,key());
  assert.equal(e.read(s.token,m.index).proseCharacters,size);
  assert.equal(e.store.list('maintenance',{memoir:m.memoir,state:'pending'}).length,size>8000?1:0);
 }finally{e.close();}
});

test('withheld reads and draft previews expose no count; unauthorized drafts remain inaccessible',()=>{
 const {e,m,s,a}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const guide=e.draft(w.token,null,workshopMarkdown('Guide','Guidance is required.'),key());
  e.draft(w.token,m.index,workshopMarkdown('Index',`Workshop knowledge.\n\n[[${guide.page}]] explains preparation.`),key());
  for(const target of [m.index,guide.page])e.prepareEdit(w.token,target);e.publish(w.token,e.review(w.token,'Add guidance','Connect the guide.',[],key()).token,key());
  const fresh=e.contexts.open(a.token,key());prepare(e,fresh.token,fresh.entry);
  const blocked=e.read(fresh.token,guide.page);assert.equal(blocked.status,'withheld');assert.ok(!('proseCharacters' in blocked));
  const separate=setup(),privatePage=separate.m.index;separate.e.close();assert.throws(()=>e.read(s.token,privatePage),/unavailable|Reference unavailable/);
  const writer=worker(e,m.memoir);prepare(e,writer.token,guide.page);e.prepareEdit(writer.token,guide.page);
  const draft=e.draft(writer.token,null,workshopMarkdown('Plan','A plan uses the guide.'),key());
  e.draft(writer.token,guide.page,workshopMarkdown('Guide',`Guidance introduces the plan.\n\n[[${draft.page}]] describes the plan.`),key());
  e.tasks.handoff(writer.token,'Continue the preview in a fresh context.',key());
  const next=e.tasks.start(writer.task,key(),key());prepare(e,next.token,next.entry);for(const page of next.required)prepare(e,next.token,page);
  const withheld=e.draftRead(next.token,draft.page);assert.equal(withheld.status,'withheld');assert.ok(!('proseCharacters' in withheld));
  const other=worker(e,m.memoir);assert.throws(()=>e.draftRead(other.token,draft.page),/unavailable/);
 }finally{e.close();}
});

test('review-page counts follow frozen old and proposed bodies while current memory changes; packets carry per-page counts',async()=>{
 const {e,m,s}=setup();try{
  const initial=worker(e,m.memoir);prepare(e,initial.token,m.index);e.prepareEdit(initial.token,m.index);
  const child=e.draft(initial.token,null,workshopMarkdown('Detail','Keep doubt: maybe.'),key());
  // Written links are stored under the target's name (#138); size with that spelling.
  const link='\n\n[[detail]] explains detail.';
  const sized=(size:number)=>'Fictional detail. '+'x'.repeat(size-18-link.length)+link;
  e.draft(initial.token,m.index,markdown('Index',sized(8001)),key());
  for(const target of [m.index,child.page])e.prepareEdit(initial.token,target);e.publish(initial.token,e.review(initial.token,'Add detail','Connect fictional detail.',[],key()).token,key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;
  const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const page of w.required)prepare(e,w.token,page);
  e.tasks.scratchpad(w.token,'Compare the fictional size objective and snapshots.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,markdown('Index',sized(4000)),key());
  const extra=e.draft(w.token,null,markdown('Additional detail','Fictional detail. '+'x'.repeat(3983)),key());
  assert.equal(extra.sizeWarning?.error,'new_page_size');
  e.draft(w.token,m.index,markdown('Index',sized(4000)+'\n\n[[additional-detail]] retains additional detail.'),key());
  assert.equal(e.draftRead(w.token,extra.page).proseCharacters,4001);
  for(const target of [m.index,extra.page])e.prepareEdit(w.token,target);assert.throws(()=>e.review(w.token,'Reduce size','Check new-page cap.',[],key()),/new_page_size/);
  e.prepareEdit(w.token,extra.page);e.draft(w.token,extra.page,markdown('Additional detail','Fictional detail. '+'x'.repeat(3982)),key());
  assert.equal(e.draftRead(w.token,extra.page).proseCharacters,4000);
  for(const target of [m.index,extra.page])e.prepareEdit(w.token,target);const r=e.review(w.token,'Reduce size','Inspect fictional snapshots.',[],key());
  const retainedReview=JSON.stringify(e.store.get(r.token));
  const originalPart=e.publicationReviewPart(w.token,r.token,0,16000);assert.equal(originalPart.complete,true);
  // The index is the automatic size target and the extra page is new: both carry the 4,000 limit (#442).
  // The index, which has a published base, also carries paragraphs counts (#130).
  // Each delivered page carries its revision, as draft_read does (#809).
  assert.ok(r.candidate.every(p=>Object.keys(p).filter(k=>k!=='paragraphs').sort().join(',')==='id,markdown,proseCharacters,proseLimit,revision'&&p.proseLimit===4000));
  assert.deepEqual(r.candidate.map(p=>p.proseCharacters),r.candidate.map(p=>e.draftRead(w.token,p.id).proseCharacters));
  const reviewer=e.tasks.start(r.reviewers![0],key(),key());prepare(e,reviewer.token,reviewer.entry);
  const staged=e.reviewStage(reviewer.token);
  assert.ok(staged.old.every((p:any)=>Object.keys(p).sort().join(',')==='id,proseCharacters,title'));
  assert.ok(staged.proposed.every((p:any)=>Object.keys(p).filter(k=>k!=='paragraphs').sort().join(',')==='id,proseCharacters,title'));
  assert.deepEqual(staged.old.map((p:any)=>p.proseCharacters),[8001]);
  assert.deepEqual(new Set(staged.proposed.map((p:any)=>p.proseCharacters)),new Set([4000,4000+'\n\n[[additional-detail]] retains additional detail.'.length]));
  const blocked=e.reviewPage(reviewer.token,'proposed',child.page);assert.equal(blocked.status,'withheld');assert.ok(!('proseCharacters' in blocked));
  const old=e.reviewPage(reviewer.token,'old',m.index);assert.ok(old.status==='delivered');assert.equal(old.proseCharacters,8001);
  const proposed=e.reviewPage(reviewer.token,'proposed',m.index);
  assert.ok(proposed.status==='delivered');
  assert.equal(proposed.proseCharacters,4000+'\n\n[[additional-detail]] retains additional detail.'.length);
  const concurrent=worker(e,m.memoir);prepare(e,concurrent.token,child.page);
  e.prepareEdit(concurrent.token,child.page);e.draft(concurrent.token,child.page,workshopMarkdown('Detail','Keep doubt: maybe. Review by #remind/2026-12-01.'),key());
  e.publish(concurrent.token,e.review(concurrent.token,'Update detail','Current detail changes outside the protected index.',[],key()).token,key());
  prepare(e,s.token,child.page);assert.equal(e.read(s.token,child.page).proseCharacters,openingCharacters+48);
  const frozen=e.reviewPage(reviewer.token,'old',child.page);assert.ok(frozen.status==='delivered');assert.equal(frozen.proseCharacters,openingCharacters+18);
  const tools=workerTools(e,reviewer.token,'reviewer');const output=await tools.find(t=>t.name==='review_page')!.execute(key(),{version:'proposed',page:'detail'});
  assert.equal(JSON.parse((output.content[0] as any).text).proseCharacters,openingCharacters+18);
  assert.match(tools.find(t=>t.name==='review_page')!.description,/proseCharacters.*frozen body/);
  assert.equal(e.store.get(r.token)!.data.candidate.find((p:any)=>p.id===extra.page).body.length,4000);
  assert.equal(JSON.stringify(e.store.get(r.token)),retainedReview,'Count reads do not rewrite the retained review, fingerprints or token.');
  const finalPart=e.publicationReviewPart(w.token,r.token,0,16000);
  assert.equal(finalPart.text,originalPart.text);assert.equal(finalPart.version,originalPart.version);
 }finally{e.close();}
});

test('draft_write, draft_edit and publication_review return the draft count without another read (#442)',async()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const written=e.draft(w.token,m.index,workshopMarkdown('Index','Keep doubt: maybe.'),key());
  assert.equal(written.proseCharacters,openingCharacters+18);assert.ok(!('proseLimit' in written),'An existing page has no size limit to meet.');
  const edited=e.draftEdit(w.token,m.index,written.revision,[{old:'maybe.',new:'maybe 🌱.'}],key());
  assert.equal(edited.proseCharacters,e.draftRead(w.token,m.index).proseCharacters);assert.equal(edited.proseCharacters,openingCharacters+21);
  const created=e.draft(w.token,null,workshopMarkdown('Seed','Seeds sprout.'),key());assert.equal(created.proseCharacters,openingCharacters+13);assert.equal(created.proseLimit,4000);
  const tool=workerTools(e,w.token).find(t=>t.name==='draft_write')!;
  assert.ok(tool.description.endsWith(`${JSON.parse(refusalText('new_page_size')).message} ${EXISTING_PAGE_RULE}`),'Writers read the whole size policy before writing (#809).');
  for(const role of ['report','editor'] as const)assert.doesNotMatch(workerTools(undefined,'',role).find(t=>t.name==='draft_write')!.description,/8,000|reorganiz/,'The reorganization trigger is not the writers’ concern.');
  const editorDraft=workerTools(undefined,'','editor').find(t=>t.name==='draft_write')!.description;
  assert.ok(editorDraft.includes(JSON.parse(refusalText('new_page_size')).message));
  assert.ok(!editorDraft.includes(EXISTING_PAGE_RULE),'The editor’s existing-page goal belongs to its assigned work.');
  assert.ok(!('sizeWarning' in created));
  e.prepareEdit(w.token,created.page);const output=JSON.parse(((await tool.execute(key(),{page:'seed',markdown:workshopMarkdown('Seed','Seeds sprout slowly.')})).content[0] as any).text);
  assert.equal(output.proseCharacters,openingCharacters+20);
  e.draftEdit(w.token,m.index,edited.revision,[{old:'maybe 🌱.',new:`maybe 🌱.\n\n[[${created.page}]] covers seeds.`}],key());
  for(const target of [m.index,created.page])e.prepareEdit(w.token,target);const first=e.review(w.token,'Add seeds','Fictional seed fixture.',[],key());
  assert.deepEqual(Object.fromEntries(first.candidate.map(p=>[p.id,p.proseCharacters])),{[m.index]:e.draftRead(w.token,m.index).proseCharacters,[created.page]:openingCharacters+20});
  assert.deepEqual(Object.fromEntries(first.candidate.map(p=>[p.id,p.proseLimit])),{[m.index]:undefined,[created.page]:4000});
  const again=e.review(w.token,'Add seeds','Same candidate again.',[],key());
  assert.ok(again.candidate.every(p=>p.unchangedSince&&typeof p.proseCharacters==='number'&&!p.markdown),'Unchanged candidates keep their count without repeating text.');
 }finally{e.close();}
});

test('a structural writer sees the 4,000 limit only on new pages and its size target',()=>{
 const {e,m}=setup();try{
  const initial=worker(e,m.memoir);prepare(e,initial.token,m.index);e.prepareEdit(initial.token,m.index);
  const child=e.draft(initial.token,null,workshopMarkdown('Detail','Fictional detail.'),key());
  e.draft(initial.token,m.index,markdown('Index','Fictional detail. '+'x'.repeat(8001)+'\n\n[[detail]] explains detail.'),key());
  for(const target of [m.index,child.page])e.prepareEdit(initial.token,target);e.publish(initial.token,e.review(initial.token,'Add detail','Connect fictional detail.',[],key()).token,key());
  const w=e.tasks.start(e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,key(),key());prepare(e,w.token,w.entry);for(const page of w.required)prepare(e,w.token,page);
  prepare(e,w.token,child.page);e.prepareEdit(w.token,child.page);
  e.tasks.scratchpad(w.token,'Fictional size work.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,child.page],false,key());e.prepareEdit(w.token,m.index);
  const target=e.draft(w.token,m.index,workshopMarkdown('Index','Short index.\n\n[[detail]] explains detail.'),key());
  assert.equal(target.proseLimit,4000);assert.equal(target.proseCharacters,e.draftRead(w.token,m.index).proseCharacters);
  e.prepareEdit(w.token,child.page);const existing=e.draft(w.token,child.page,workshopMarkdown('Detail','Fictional detail, revised.'),key());
  assert.equal(existing.proseCharacters,openingCharacters+26);assert.ok(!('proseLimit' in existing),'Existing non-target pages carry an aim, not a limit.');
  const fresh=e.draft(w.token,null,workshopMarkdown('Extra','More fictional detail.'),key());assert.equal(fresh.proseLimit,4000);
 }finally{e.close();}
});

for(const role of ['report'] as const)test(`a ${role} writer meets the reorganization new-page limit but may extend existing pages`,()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir,undefined,role);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const body=(size:number)=>'Fictional detail. '+'x'.repeat(size-18);
  const page=e.draft(w.token,null,markdown('Detail',body(5000)),key());assert.equal(page.proseLimit,4000);
  // The save warns with review's own rule, before review refuses it.
  assert.deepEqual(page.sizeWarning,{error:'new_page_size',message:JSON.parse(refusalText('new_page_size')).message+' Review refuses this draft as saved.'});
  e.draft(w.token,m.index,workshopMarkdown('Index',`Workshop knowledge.\n\n[[${page.page}]] explains detail.`),key());
  assert.throws(()=>e.review(w.token,'Add detail','Fictional new-page fixture.',[],key()),(error:any)=>error.code==='new_page_size'&&error.message===refusalText('new_page_size'));
  e.prepareEdit(w.token,page.page);assert.ok(!('sizeWarning' in e.draft(w.token,page.page,markdown('Detail',body(4000)),key())));
  for(const target of [m.index,page.page])e.prepareEdit(w.token,target);e.publish(w.token,e.review(w.token,'Add detail','Fictional new-page fixture.',[],key()).token,key());
  assert.equal(e.store.list('maintenance',{memoir:m.memoir,state:'pending'}).length,0);
  const next=worker(e,m.memoir,undefined,role);prepare(e,next.token,m.index);e.prepareEdit(next.token,m.index);prepare(e,next.token,page.page);e.prepareEdit(next.token,page.page);
  assert.ok(!('sizeWarning' in e.draft(next.token,page.page,markdown('Detail',body(8001)),key())),'Extending an existing page has no cap to warn about.');
  e.publish(next.token,e.review(next.token,'Extend detail','Fictional existing-page fixture.',[],key()).token,key());
  assert.equal(e.store.list('maintenance',{memoir:m.memoir,state:'pending'}).length,1,'The unchanged 8,000 trigger still applies to an extended page.');
 }finally{e.close();}
});
