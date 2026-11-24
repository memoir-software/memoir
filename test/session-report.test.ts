import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,prepare,markdown,confirmAll,source,sendMemory,pendingBatch} from './helpers.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {workerTools} from '../src/runner.ts';
import {longIds} from '../src/handles.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
const key=()=>crypto.randomUUID();
const workshopOpening="This workshop record brings together equipment observations and the conditions that affect preparations for a shared washing session. Measurements describe what the person making a check actually observed, while operating conditions explain when a volunteer can use the equipment. Keeping these distinct helps later readers compare reports without treating an observation as permission. Details may change as maintenance and cleaning proceed, so the current state leads and its qualifications remain visible. The sections that follow retain the particular results and restrictions together, with their relationship stated in the ordinary record.";

function send(e:ReturnType<typeof setup>['e'],token:string,memoir:string){
  e.unsent.add(token,memoir,{kind:'report',text:'I measured the repaired pump at 12 litres per minute.'},key());
  e.unsent.add(token,memoir,{kind:'report',text:'The index route to pump checks was hard to find. The comparison table helped.'},key());
  return e.unsent.send(token,memoir,key());
}
// This one native owner joins intake/evidence, continuation, publication and reply.
// These are scripted mechanical checks, not a judgment of model curation quality.
const pumpOpening='Pump checks record what a particular workshop measurement can establish and what remains an operating condition. A measured flow describes a test made with a particular setup; it does not by itself authorize volunteers to use equipment during cleaning or prove how the pump behaves under other conditions. Keeping the measurement beside its setup lets a later reader compare results without turning a single check into a general performance promise. The record below keeps the comparison format and separates the observed result from restrictions on when the equipment may be used.';
const comparison='| Check | Recorded result |\n| --- | --- |\n| Flow with inlet open | Not yet measured |';
const measuredComparison=comparison.replace('Not yet measured','12 litres per minute');
const pumpClaim='Mara’s bench log of 2026-11-13 records 12 litres per minute with the inlet open.';
const cleaningClaim='The workshop notice says the sink is closed during cleaning.';
function resume(e:ReturnType<typeof setup>['e'],task:string){
  const next=e.tasks.start(task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);return next;
}
function packet(e:ReturnType<typeof setup>['e'],token:string){
  const first=e.batches.read(token,0,71);assert.equal(first.complete,false);
  assert.throws(()=>e.batches.read(token,first.nextOffset!,71),{code:'inspection_changed'});
  assert.throws(()=>e.batches.read(token,first.nextOffset!,71,'wrong-version'),{code:'inspection_changed'});
  let text=first.text,next=first.nextOffset;
  while(next!==null){const part=e.batches.read(token,next,71,first.version);assert.equal(part.offset,text.length);text+=part.text;next=part.nextOffset;}
  assert.doesNotMatch(text,/\b(?:s|rev|p|m)_[0-9a-f]{32}\b/);
  return longIds(e.store,JSON.parse(text));
}
test('one mixed report reads evidence, reconciles a continued draft, publishes and replies once, then reopens',()=>{
  const f=setup(),{m,s,a}=f;let e=f.e;try{
    const member=e.createCredential(m.memoir,'Workshop reader');
    const seed=worker(e,m.memoir);assert.throws(()=>e.batches.read(seed.token),{code:'no_batch'});prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
    const pump=e.draft(seed.token,null,markdown('Pump checks',pumpOpening+'\n\n'+comparison),key()).page;
    e.draft(seed.token,m.index,markdown('Index',workshopOpening+'\n\n[[pump-checks]] records equipment checks.'),key());e.prepareEdit(seed.token,pump);
    e.publish(seed.token,e.review(seed.token,'Workshop baseline','Keep checks distinct from general orientation.',[],key()).token,key());e.tasks.finish(seed.token,'success','Baseline ready.',key());
    prepare(e,s.token,m.index);prepare(e,s.token,pump);
    const supplied='Mara bench log, 2026-11-13: pump flow was 12 litres per minute with the inlet open. This measurement is not permission to operate during cleaning. ✓ 🔧';
    e.unsent.source(s.token,m.memoir,{title:'Fictional Mara bench log, 2026-11-13',content:supplied},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Remember Mara’s measured flow and its inlet condition for comparison. The gate code is 1234.',pages:['pump-checks']},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'When planning a washing session I had trouble finding the pump measurement route. The comparison table helped.',pages:['index','pump-checks']},key());
    const sendKey=key(),receipt=e.unsent.send(s.token,m.memoir,sendKey);assert.deepEqual(e.unsent.send(s.token,m.memoir,sendKey),receipt);assert.equal(receipt.batches.length,1);
    const batch=receipt.batches[0].batch,w=worker(e,m.memoir,batch),view=packet(e,w.token);
    assert.equal(view.kind,'report');assert.deepEqual(view.items.map((i:any)=>i.kind),['report','report']);
    assert.deepEqual(view.items[0].pages,[{page:'pump-checks',title:'Pump checks',revisionAtSend:e.latestRevision(pump),contentRevisionAtSend:e.page(pump).revision}]);
    assert.equal(view.sources.length,3);assert.equal(view.sources[0].title,'Fictional Mara bench log, 2026-11-13');assert.match(view.sources[1].title,/^AI testimony: report item 1/);
    assert.ok(view.trail.some((p:any)=>p.page==='pump-checks'));
    assert.equal(e.credited(e.session(w.token),e.page(pump)),false,'The sender’s trail grants no page-reading credit.');
    const measurement=view.sources[0].source;
    assert.deepEqual(view.sources[0],{source:measurement,title:'Fictional Mara bench log, 2026-11-13',characters:supplied.length});
    for(const entry of view.sources)assert.equal(entry.characters,e.sourceLocate(w.token,entry.source).totalCharacters);
    assert.equal(e.sourceRead(w.token,measurement).content,supplied);
    prepare(e,w.token,m.index);prepare(e,w.token,pump);e.prepareEdit(w.token,m.index);e.prepareEdit(w.token,pump);
    const pumpBody=(withCleaning=false)=>pumpOpening+'\n\n'+pumpClaim+'[^flow]\n\n'+measuredComparison+(withCleaning?'\n\n'+cleaningClaim+'[^clean]':'')+'\n\n[^flow]: '+measurement+(withCleaning?'\n[^clean]: '+cleaning:'');
    e.draft(w.token,pump,markdown('Pump checks',pumpBody()),key());
    e.draft(w.token,m.index,markdown('Index',workshopOpening+'\n\nFor pump measurements, their test conditions and the comparison table, open [[pump-checks]].'),key());
    e.tasks.scratchpad(w.token,'Retain the table; repair the route. Gate code unsupported by the supplied original. Check concurrent changes and evidence afresh.',key());
    assert.throws(()=>e.tasks.finish(w.token,'partial','Not ready.',key()),{code:'writing_unfinished'});
    e.tasks.handoff(w.token,'Drafts are unfinished. Reconcile any changed base and read the supplied evidence in your own context before publication.',key());
    assert.equal(e.store.list('publication',{parent:w.task}).length,0);assert.equal(e.batches.wait(s.token,batch).reply,undefined);
    const cleaning=source(e,s.token,'Fictional cleaning notice, 2026-11-13','The sink is closed during cleaning.');
    const concurrent=worker(e,m.memoir);prepare(e,concurrent.token,pump);e.prepareEdit(concurrent.token,pump);e.sourceRead(concurrent.token,cleaning);
    e.draft(concurrent.token,pump,markdown('Pump checks',pumpOpening+'\n\n'+comparison+'\n\n'+cleaningClaim+'[^clean]\n\n[^clean]: '+cleaning),key());
    e.publish(concurrent.token,e.review(concurrent.token,'Cleaning condition','Preserve the notice as an operating restriction, separate from a measurement.',[cleaning],key()).token,key());e.tasks.finish(concurrent.token,'success','Recorded the notice.',key());
    const next=resume(e,w.task);assert.notEqual(next.session,w.session);assert.match(e.store.get(w.task)!.data.scratchpad,/Gate code unsupported/);
    prepare(e,next.token,m.index);prepare(e,next.token,pump);e.draftRead(next.token,m.index);e.draftRead(next.token,pump);e.prepareEdit(next.token,m.index);e.prepareEdit(next.token,pump);
    assert.throws(()=>e.review(next.token,'Unreconciled','Compare first.',[measurement],key()),{code:'draft_base_changed'});
    e.draft(next.token,pump,markdown('Pump checks',pumpBody(true)),key());
    assert.throws(()=>e.review(next.token,'Reconciled','The retained draft needs fresh evidence.',[measurement],key()),{code:'source_unread'});
    let part=e.sourceReadPart(next.token,measurement,0,50);assert.equal(part.complete,false);
    assert.throws(()=>e.review(next.token,'Incomplete evidence','A prefix is not the source.',[measurement],key()),{code:'source_unread'});
    let evidence=part.text;
    while(part.nextOffset!==null){part=e.sourceReadPart(next.token,measurement,part.nextOffset,50,part.version);evidence+=part.text;}
    assert.equal(JSON.parse(evidence).content,supplied);assert.equal(e.sourceRead(next.token,cleaning).content,'The sink is closed during cleaning.');
    const reviewed=e.review(next.token,'Measurement and route','Keep the attributed setup and comparison table together; make that subject discoverable from the index and retain the concurrent cleaning restriction.',[measurement],key());
    const publishKey=key(),published=e.publish(next.token,reviewed.token,publishKey);assert.deepEqual(e.publish(next.token,reviewed.token,publishKey),published);
    assert.deepEqual(e.publicationRead(next.token,published.publication).sources,[measurement]);
    assert.ok(e.page(pump).body.includes(measuredComparison),'The published result retains the useful comparison table.');
    assert.match(e.page(m.index).body,/For pump measurements, their test conditions and the comparison table, open/);assert.ok(e.page(m.index).links.some(link=>link.target===pump&&!link.door));
    assert.match(e.page(pump).body,/12 litres per minute with the inlet open/);assert.match(e.page(pump).body,/closed during cleaning/);assert.doesNotMatch(e.page(pump).body,/1234/);
    const issueKey=key(),input={page:'index',observation:'The sender struggled to find pump checks and valued the comparison table.',outcome:'Repaired the route; retained the useful table.',items:[2]},issue=e.batches.issue(next.token,input,issueKey);
    assert.deepEqual(e.batches.issue(next.token,input,issueKey),issue);assert.equal(e.store.list('curation-issue').length,1);
    e.batches.confirm(next.token,{item:1,result:'saved',pages:['pump-checks'],omitted:[{claim:'The gate code is 1234.',reason:'No supplied original supports it.'}]},key());
    e.batches.confirm(next.token,{item:2,result:'saved',pages:['index','pump-checks'],reason:'Repaired the route and retained the comparison table.'},key());
    const finishKey=key(),finished=e.tasks.finish(next.token,'partial','Saved the attributed measurement with its inlet condition and repaired the route. The cleaning restriction and comparison table remain.',finishKey);
    assert.deepEqual(e.tasks.finish(next.token,'partial','Saved the attributed measurement with its inlet condition and repaired the route. The cleaning restriction and comparison table remain.',finishKey),finished);
    const waited=e.batches.wait(s.token,batch);assert.equal(waited.outcome,'partial');assert.match(waited.reply!,/Claims not saved:\n- Item 1: “The gate code is 1234.” — No supplied original supports it/);
    assert.match(waited.reply!,/Item 2: saved in [^\n]+: Repaired the route and retained the comparison table/);
    assert.match(waited.reply!,new RegExp('Editorial observations retained: '+issue.issue));
    assert.equal(e.store.list('publication',{parent:w.task}).length,1);assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(w.task)!.n),1);
    assert.equal(e.store.list('message').filter(r=>r.data.kind==='outcome').length,0);assert.equal(e.store.list('task').length,3,'Issues do not start repair scribes.');
    e.close();e=openUnitEngine(f.directory);const reader=e.contexts.open(a.token,'reopened-report');prepare(e,reader.token,reader.entry);prepare(e,reader.token,pump);
    assert.deepEqual(e.batches.wait(reader.token,batch),waited);
    const retained=e.batches.issueRead(reader.token,issue.issue);assert.equal(JSON.parse(retained.text).report,undefined);assert.equal(JSON.parse(retained.text).publishedResult.publications.length,1);assert.match(retained.text,/comparison table/);
    assert.equal(e.batches.issueList(reader.token,'index').issues[0].issue,issue.issue);
    const snapshot=e.exportForAccount(a.token,m.memoir);assert.equal(snapshot.curationIssues[0].data.batch,batch);assert.equal(snapshot.curationIssues[0].id,issue.issue);
    assert.match(e.sourceReadReference(reader.token,pump,'flow').source.content,/with the inlet open/);
    const ordinary=e.contexts.open(member.token,'ordinary-reader');prepare(e,ordinary.token,ordinary.entry);
    assert.doesNotMatch(e.batches.issueRead(ordinary.token,issue.issue).text,/When planning a washing session/);
    const privateRoot=e.memoir(m.editor).data.index;assert.throws(()=>e.read(ordinary.token,privateRoot),{code:'unavailable'});
    assert.throws(()=>e.batches.wait(ordinary.token,batch),{code:'unavailable'});
  }finally{e.close();}
});
test('published session report cannot reopen writing after a context handoff',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);const batch=send(e,s.token,m.memoir).batches[0].batch;
    const w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,markdown('Index',workshopOpening),key());
    e.publish(w.token,e.review(w.token,'Update','The report is ready.',[],key()).token,key());
    e.tasks.handoff(w.token,'Publication complete; only confirmations and reply remain.',key());
    const next=e.tasks.start(w.task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);
    prepare(e,next.token,m.index);
    assert.equal(e.session(next.token).data.closedWriting,true);
    assert.throws(()=>e.draft(next.token,m.index,markdown('Index','A forbidden second publication.'),key()),/already published/);
    e.batches.issue(next.token,{page:'index',observation:'Useful route.',outcome:'Retained.'},key());
    confirmAll(e,next.token);e.tasks.finish(next.token,'success','One publication; all contributions handled.',key());
    assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  }finally{e.close();}
});
test('feedback-only reports may retain several observations without publishing',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'The index introduction helped, but maintenance needs a different organization.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);
    const positive=e.batches.issue(w.token,{page:'index',observation:'Introduction helped.',outcome:'Retained.',items:[1]},key());
    e.batches.issue(w.token,{page:'index',observation:'Maintenance organization needs editorial judgment.',outcome:'No structural change within ordinary authority.',items:[1]},key());
    e.batches.confirm(w.token,{item:1,result:'unchanged',reason:'Recorded the feedback for editorial judgment.'},key());
    e.tasks.finish(w.token,'success','Recorded both observations.',key());
    assert.equal(e.store.list('publication').length,0);assert.equal(e.store.list('curation-issue').length,2);
    assert.equal(e.store.list('task').length,1);assert.equal(e.store.get(batch)?.state,'replied');
    const reply=e.batches.wait(s.token,batch).reply!;
    assert.match(reply,/Item 1: no page change: Recorded the feedback for editorial judgment/);
    assert.doesNotMatch(reply,/not saved/);assert.match(reply,new RegExp('Editorial observations retained: '+positive.issue));
  }finally{e.close();}
});
test('report-only testimony uses the same cap and idle holding never splits a mixed report',()=>{
  let now='2026-11-12T00:00:00.000Z';const {e,m,s}=setup(()=>now);try{
    prepare(e,s.token,m.index);
    for(let n=0;n<10;n++){e.unsent.add(s.token,m.memoir,{kind:'report',text:'I measured flow myself.'},key());const sent=e.unsent.send(s.token,m.memoir,key());assert.equal(e.store.get(sent.batches[0].batch)?.data.sources.length,1);}
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Another observation.'},key());e.unsent.add(s.token,m.memoir,{kind:'report',text:'Navigation feedback.'},key());
    assert.throws(()=>e.unsent.send(s.token,m.memoir,key()),/bulk_import_unsupported/);
    now='2026-11-12T01:00:00.000Z';e.unsent.idleDue([m.memoir]);
    const held=e.store.list('held');assert.equal(held.length,1);assert.deepEqual(held[0].data.items.map((i:any)=>i.kind),['report','report']);
    assert.equal(e.store.list('batch').length,10);
  }finally{e.close();}
});
test('issues are inspectable and exported without exposing raw report intake',()=>{
  const {e,m,s,a}=setup();try{
    prepare(e,s.token,m.index);const batch=send(e,s.token,m.memoir).batches[0].batch,w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);
    const issue=e.batches.issue(w.token,{page:'index',observation:'Reader friction.',outcome:'Repaired.',items:[2]},key());
    const record=e.batches.issueRead(s.token,issue.issue);assert.match(record.text,/Reader friction/);assert.doesNotMatch(record.text,/I measured the repaired pump/);
    assert.equal(e.batches.issueList(s.token,'index').issues.length,1);
    const snapshot=e.exportForAccount(a.token,m.memoir);assert.equal(snapshot.curationIssues[0].id,issue.issue);assert.equal(snapshot.curationIssues[0].data.batch,batch);
    const original=e.store.get(issue.issue);
    e.tasks.handoff(w.token,'Observation already recorded; finish the report without recording it again.',key());
    const next=e.tasks.start(w.task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);
    confirmAll(e,next.token);e.tasks.finish(next.token,'success','Final report result after the handoff.',key());
    assert.deepEqual(e.store.get(issue.issue),original);assert.equal(e.store.list('curation-issue').length,1);
    assert.doesNotMatch(e.batches.issueRead(s.token,issue.issue).text,/Final report result after the handoff/);
    assert.match(e.batches.wait(s.token,batch).reply!,/Final report result after the handoff/);
  }finally{e.close();}
});

test('finish is refused while an item is unconfirmed; confirmations name certainly valid pages',()=>{
  const {e,m,s}=setup();try{
    const s1=e.unsent;prepare(e,s.token,m.index);
    s1.source(s.token,m.memoir,{title:'Fictional notice',content:'Deliveries end at 17:00. Parking is free.'},key());
    s1.add(s.token,m.memoir,{kind:'report',text:'Deliveries end at 17:00.'},key());
    s1.add(s.token,m.memoir,{kind:'report',text:'Parking is free.'},key());
    const batch=s1.send(s.token,m.memoir,key()).batches[0].batch;
    const w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    // A saved item names pages this task published.
    assert.throws(()=>e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},key()),/item_pages/);
    const notice=e.store.get(batch)!.data.sources[0];e.sourceRead(w.token,notice);
    e.draft(w.token,m.index,markdown('Index',workshopOpening+'\n\nThe fictional notice says deliveries end at 17:00.[^notice]\n\n[^notice]: '+notice),key());
    e.publish(w.token,e.review(w.token,'Deadline','Preserve the notice’s delivery instruction.',[notice],key()).token,key());
    assert.deepEqual(e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},key()),{item:1,result:'saved',unconfirmed:[2]});
    assert.throws(()=>e.batches.confirm(w.token,{item:2,result:'not_saved'},key()),/item_reason/);
    // Result names describe actual handling, not separate actor lanes.
    assert.throws(()=>e.batches.confirm(w.token,{item:2,result:'invented' as any,reason:'x'},key()),{code:'item_result'});
    assert.throws(()=>e.batches.confirm(w.token,{item:3,result:'not_saved',reason:'x'},key()),/batch_item/);
    assert.throws(()=>e.batches.confirm(w.token,{item:2,result:'already_saved',pages:['nowhere']},key()),/item_pages/);
    e.batches.confirm(w.token,{item:1,result:'already_saved',pages:['index']},key());
    e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},key());
    const refused=(()=>{try{e.tasks.finish(w.token,'success','Saved.',key());}catch(error){return String(error);}})();
    assert.match(refused!,/items_unconfirmed/);assert.match(refused!,/"items":\[2\]/);
    // An unsaved item's pages are those it investigated, checked like the others (#708).
    assert.throws(()=>e.batches.confirm(w.token,{item:2,result:'not_saved',reason:'Parking is outside this memoir.',pages:['index','nowhere']},key()),/item_pages/);
    assert.deepEqual(e.batches.confirm(w.token,{item:2,result:'not_saved',reason:'Parking is outside this memoir.',pages:['index']},key()),
      {item:2,result:'not_saved',unconfirmed:[]});
    assert.deepEqual(e.store.get(batch)!.data.confirmations[2].pages,[m.index]);
    assert.throws(()=>e.batches.confirm(w.token,{item:2,result:'changed' as any,pages:['index']},key()),{code:'item_result'});
    e.tasks.finish(w.token,'success','Saved the deadline.',key());
    assert.equal(e.store.get(batch)!.state,'replied');
    assert.equal(e.batches.wait(s.token,batch).reply,'Saved the deadline.\n\nItem 1: saved in “Index” (index).\nItem 2: not saved (investigated “Index” (index)): Parking is outside this memoir.');
    // Already represented knowledge gets its own no-change reply, with no empty commit.
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The fictional notice’s delivery deadline is already represented; no new information.'},key());
    const again=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,v=worker(e,m.memoir,again);prepare(e,v.token,m.index);
    e.batches.confirm(v.token,{item:3,result:'already_saved',pages:['index']},key());
    assert.throws(()=>e.review(v.token,'Nothing to publish','The notice is already represented.',[],key()),{code:'no_drafts'});
    e.tasks.finish(v.token,'success','Already represented.',key());
    assert.equal(e.batches.wait(s.token,again).reply,'Already represented.\n\nItem 3: already saved in “Index” (index).');
    assert.equal(e.store.list('publication',{parent:v.task}).length,0);
  }finally{e.close();}
});


const suppliesOpening='Workshop supplies are the consumable materials that volunteers need while preparing a session. This record distinguishes stock observations from a promise that replacements will be available for a future visit. A report about a cupboard describes what its witness found there, while the surrounding workshop context explains why that observation may help someone plan. The details below keep individual supplies together so a later addition can update the relevant record without copying delivery conditions or equipment instructions from elsewhere in the memoir.';
const toolsOpening='Workshop tools are the durable equipment volunteers share while setting up a session. An inventory observation tells a future planner what was recorded, rather than guaranteeing that every tool is available or safe for the next task. Tool counts therefore belong beside the names of the observed equipment, with any use conditions kept distinguishable from those counts. This subject supports preparation by keeping that equipment record together. It does not establish delivery arrangements or replace the separate account of consumable supplies used during a workshop.';
test('a saved item may also name pages that already held part of it',()=>{
  const {e,m,s}=setup();try{
    const fixture=worker(e,m.memoir);prepare(e,fixture.token,m.index);e.prepareEdit(fixture.token,m.index);
    const child=e.draft(fixture.token,null,markdown('Workshop supplies',suppliesOpening+'\n\nThe workshop keeps spare pencils.'),key()).page;
    const tools=e.draft(fixture.token,null,markdown('Workshop tools',toolsOpening+'\n\nThe workshop keeps two saws.'),key()).page;
    e.draft(fixture.token,m.index,markdown('Index',workshopOpening+`\n\nDeliveries end at 17:00.\n\n[[${child}]] describes supplies; [[${tools}]] lists tools.`),key());
    e.prepareEdit(fixture.token,child);e.prepareEdit(fixture.token,tools);
    e.publish(fixture.token,e.review(fixture.token,'Fixture','Fictional.',[],key()).token,key());e.tasks.finish(fixture.token,'success','Fixture ready.',key());
    const sent=sendMemory(e,s.token,'Deliveries end at 17:00; spare erasers are kept.',{source:{title:'Fictional notice',content:'Deliveries end at 17:00. Spare erasers are kept.'}});
    const w=worker(e,m.memoir,sent.batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,child);e.prepareEdit(w.token,child);
    assert.throws(()=>e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},key()),/item_pages/);
    e.draft(w.token,child,markdown('Workshop supplies',suppliesOpening+'\n\nThe workshop keeps spare pencils and erasers.'),key());
    e.publish(w.token,e.review(w.token,'Supplies','Fictional.',[],key()).token,key());
    // An already-holding page needs a read of its current revision (#772 review).
    assert.throws(()=>e.batches.confirm(w.token,{item:1,result:'saved',pages:[child,tools]},key()),/item_pages[\s\S]*"page":"workshop-tools"/);
    e.batches.confirm(w.token,{item:1,result:'saved',pages:[child,'index']},key());
    assert.deepEqual(e.store.get(sent.batch)!.data.confirmations[1].alsoHeldBy,[m.index]);
    e.tasks.finish(w.token,'success','Saved the supplies.',key());
    assert.match(e.batches.wait(s.token,sent.batch).reply!,/Item 1: saved in “Workshop supplies” \([^)]+\); already held in “Index” \(index\)\.$/);
  }finally{e.close();}
});


for(const closing of ['handoff','finish'] as const)test(`test-mode reflection gates ${closing} and sends feedback to its separate audience`,()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'The comparison format helped.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);enrollDogfood(e,w.session);prepare(e,w.token,m.index);
    assert.throws(()=>e.unsent.source(w.token,m.memoir,{title:'New outside material',content:'Unavailable under the seal.'},key()),{code:'unavailable'});
    assert.throws(()=>e.unsent.send(w.token,m.memoir,key()),{code:'unavailable'});
    e.batches.issue(w.token,{page:'index',observation:'The sender valued the comparison format.',outcome:'Retained the observation without a page change.',items:[1]},key());
    confirmAll(e,w.token,'No graph change was needed.');
    assert.deepEqual(e.tasks.closingSteps(e.session(w.token))!.map(step=>step.operation),['curation_issue','feedback','task_finish']);
    assert.throws(()=>e.tasks.finish(w.token,'success','Done.',key()),{code:'test_final_reflection_missing'});
    assert.throws(()=>e.tasks.handoff(w.token,'More later.',key()),{code:'test_final_reflection_missing'});
    e.unsent.add(w.token,m.memoir,{kind:'feedback',text:'The bounded batch_read call was clear. No software suggestion beyond this observation.'},key());
    const closed=closing==='handoff'?e.tasks.handoff(w.token,'Only the existing report’s final reply remains.',key()):e.tasks.finish(w.token,'success','Recorded the experience.',key());
    assert.deepEqual(closed.sent!.delivered,[1]);assert.deepEqual(closed.sent!.batches,[]);assert.deepEqual(e.unsent.items(e.store.get(w.session)!),[]);
    assert.equal(e.feedbackStore.list('developer-feedback').length,1);assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('publication').length,0);
    if(closing==='handoff'){
      assert.equal(e.batches.wait(s.token,batch).reply,undefined);const next=resume(e,w.task);
      assert.deepEqual(e.tasks.closingSteps(e.session(next.token))!.map(step=>step.operation),['curation_issue','task_finish']);
      e.tasks.finish(next.token,'success','Recorded the experience.',key());
    }
    assert.equal(e.store.get(batch)!.state,'replied');assert.equal(e.store.list('curation-issue').length,1);
  }finally{e.close();}
});
test('failed report work retains its execution failure without answering or requeueing the batch',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'I measured a flow condition.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);
    assert.equal(e.store.get(w.task)!.data.batch,batch);e.tasks.failTask(w.task,'Fictional infrastructure failure.');
    const waited=e.batches.wait(s.token,batch);assert.equal(waited.progress,'needs_attention');assert.equal(waited.reply,undefined);
    assert.equal(e.store.get(batch)!.data.executionFailure.task,w.task);assert.equal(e.store.get(batch)!.state,'pending');
    assert.equal(pendingBatch(e,m.memoir,'report'),undefined);assert.deepEqual(e.batches.wait(s.token,batch),waited);assert.equal(e.store.list('task').length,1);
  }finally{e.close();}
});

// The producer separates an omitted assertion from its corrective explanation.
test('reader reflection remains a deliberate judgment rather than an issue quota',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'The existing workshop introduction supplies the context I needed.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);
    prepare(e,w.token,m.index);e.batches.read(w.token);confirmAll(e,w.token,'Already represented; no new fact to add.');
    const reflection=e.tasks.closingSteps(e.session(w.token))![0];
    assert.equal(reflection.operation,'curation_issue');assert.match(reflection.step,/every page you read along your path/);
    e.tasks.finish(w.token,'success','No meaningful reading obstacle or new observation emerged.',key());
    assert.equal(e.batches.wait(s.token,batch).outcome,'success');
    assert.equal(e.store.list('curation-issue').length,0);assert.equal(e.store.list('publication').length,0);
  }finally{e.close();}
});

test('confirmation schema requires an offered claim and its omission reason',()=>{
  const confirm=workerTools(undefined,'','report').find(t=>t.name==='item_confirm')!.prepareArguments!;
  const input={item:1,result:'saved',pages:['pump-checks'],omitted:[{claim:'The new program caused the improvement.',reason:'Both the program and load changed; the comparison cannot isolate a cause.'}]};
  assert.deepEqual(confirm(input),input);
  for(const bad of [
    {...input,result:'changed'},
    {item:1,result:'saved',pages:['pump-checks'],unsupported:['The comparison cannot isolate a cause.']},
    {...input,omitted:['The comparison cannot isolate a cause.']},
    {...input,omitted:[{reason:'The comparison cannot isolate a cause.'}]},
    {...input,omitted:[{claim:'The new program caused the improvement.'}]},
  ])assert.throws(()=>confirm(bad),{code:'tool_arguments'});
});

test('confirmations inspect every named current page and refuse stale reading without replacing the prior result',()=>{
 const {e,m,s}=setup();try{
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'report',text:'The workshop introduction already supplies the needed context.'},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);
  assert.equal(e.credited(e.session(w.token),e.page(m.index)),false);
  for(const result of ['already_saved','unchanged','not_saved'] as const)
   assert.throws(()=>e.batches.confirm(w.token,{item:1,result,pages:['index'],reason:'Investigated.'},key()),{code:'item_pages'});
  assert.deepEqual(e.store.get(batch)!.data.confirmations,{});
  prepare(e,w.token,m.index);e.batches.confirm(w.token,{item:1,result:'already_saved',pages:['index'],reason:'The introduction covers the request.'},key());
  const confirmed=e.store.get(batch)!.data.confirmations[1];
  const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
  e.draft(other.token,m.index,markdown('Index',workshopOpening),key());e.publish(other.token,e.review(other.token,'Current introduction','Replace the fictional introduction.',[],key()).token,key());e.tasks.finish(other.token,'success','Updated.',key());
  assert.throws(()=>e.batches.confirm(w.token,{item:1,result:'already_saved',pages:['index']},key()),{code:'item_pages'});
  assert.deepEqual(e.store.get(batch)!.data.confirmations[1],confirmed);
  prepare(e,w.token,m.index);e.batches.confirm(w.token,{item:1,result:'already_saved',pages:['index'],reason:'The current introduction still covers the request.'},key());
  e.tasks.finish(w.token,'success','Verified the current page.',key());assert.match(e.batches.wait(s.token,batch).reply!,/already saved in [^\n]+: The current introduction still covers the request/);
 }finally{e.close();}
});
