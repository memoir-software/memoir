import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoirError} from '../src/store.ts';
import {applyPassageEdits} from '../src/pages.ts';
import {workerTools} from '../src/runner.ts';
import {setupUnit as setup} from './native-helpers.ts';
import {worker,prepare,markdown as pageMarkdown,source as admit} from './helpers.ts';
const key=()=>crypto.randomUUID();
// The opening supplies each subject's context; the short observations below
// it retain the exact, independently editable passages used by these cases.
const introductions:Record<string,string>={
 Index:'This fictional workshop memoir records the practical arrangements that let people prepare and care for their work together. Its index gives the shared operating context, while subject pages explain particular equipment and materials in greater depth. Opening arrangements, incoming supplies and care of equipment are related parts of workshop life, but a change to one does not automatically change the others. The account keeps those observations distinct so that a reader can understand what a correction affects. Details that have not been recorded remain unknown, and a routine described here is an account of current practice rather than a guarantee about future arrangements.',
 Kiln:'The kiln is part of the equipment used by this fictional workshop, and its record helps readers understand how it is cared for and how its use is documented. This page supplies the equipment-specific context beneath the general workshop arrangements. A record of use and a maintenance routine answer different questions: one describes what happened during a firing, while the other describes the checks expected around continued use. Neither should be inferred from the other when the relevant observation is absent. The notes below preserve the limited account available without inventing temperatures, operating instructions or assurances about safe use.',
 Glazes:'Glazes are among the materials kept for work in this fictional workshop. This page provides a home for observations about their storage and handling so that the general operating account does not become a collection of unrelated material details. A storage arrangement describes where or how the material is kept; it does not by itself establish a recipe, a firing schedule or suitability for a particular piece. Those questions would need their own recorded support. The account below is deliberately limited to what has been stated, and can develop as further observations explain the workshop\'s choices.',
 Clay:'Clay preparation is one part of the practical work carried out in this fictional workshop. This page records the preparation practice known to the workshop while leaving room to distinguish particular materials or methods when those distinctions are actually documented. A brief observation about preparation should not be stretched into a complete operating procedure or a claim that every material behaves alike. Related material records may help a reader investigate a particular task, but they do not replace the explanation on this page. The statement below preserves the practice currently described without adding unrecorded steps.',
 Tools:'Tools support the practical activities of this fictional workshop, and their arrangement can matter to someone preparing a task or returning equipment after use. This page holds the known account of where tools are kept rather than assuming that general workshop guidance explains every storage detail. A location observation is limited: it does not establish an inventory, ownership, permission to use a tool or instructions for operating it. Those matters would require further information. The record below keeps the stated arrangement available while leaving such missing details open instead of filling them by inference.'
};
function markdown(title:string,body:string,requires:string[]=[]){
 assert.ok(introductions[title],`Missing workshop introduction for ${title}`);
 return pageMarkdown(title,`${introductions[title]}\n\n${body}`,requires);
}
const body='The workshop opens at nine.\n\nDeliveries arrive on Tuesdays and Fridays.\n\nThe kiln is checked weekly.';
function refusal(f:()=>unknown,code:string){
 try{f();}catch(error){assert.ok(error instanceof MemoirError,String(error));assert.equal(error.code,code,error.message);return error.message.startsWith('{')?JSON.parse(error.message):{};}
 assert.fail(`Expected ${code}`);
}
/** A published fictional index with a child page, read by a fresh writer. */
function fixture(){
 const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);
 const child=e.draft(w.token,null,markdown('Kiln','The kiln log records each firing.'),key()).page;
 e.prepareEdit(w.token,m.index);
 e.draft(w.token,m.index,markdown('Index',`${body}\n\n[[${child}]] explains kiln care.`),key());
 e.prepareEdit(w.token,child);
 e.publish(w.token,e.review(w.token,'Fixture','Create fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
 const writer=worker(e,m.memoir);const read=e.read(writer.token,m.index) as any;e.prepareEdit(writer.token,m.index);
 return {...f,child,writer,read};
}
function drafted(e:Engine,token:string,page:string):string{const r=e.draftRead(token,page) as any;assert.equal(r.status,'delivered');return r.markdown;}
function published(e:Engine,token:string,page:string){const r=e.read(token,page) as any;assert.equal(r.status,'delivered');e.prepareEdit(token,page);return r;}

test('applyPassageEdits replaces exactly-once passages and refuses missing, repeated and overlapping ones',()=>{
 assert.equal(applyPassageEdits('a b c',[{old:'c',new:'C'},{old:'a',new:'A'}]),'A b C');
 assert.equal(applyPassageEdits('one\ntwo',[{old:'one\n',new:'one\nnew\n'}]),'one\nnew\ntwo');
 const issue=(edits:{old:string;new:string}[])=>refusal(()=>applyPassageEdits('ab ab cd',edits),'passage_edit');
 assert.deepEqual([issue([{old:'zz',new:''}]).issue,issue([{old:'zz',new:''}]).occurrences],['not_found',0]);
 const repeated=issue([{old:'cd',new:''},{old:'ab',new:''}]);assert.equal(repeated.issue,'ambiguous');assert.equal(repeated.occurrences,2);assert.equal(repeated.edit,1);
 assert.equal(issue([{old:'',new:'x'}]).issue,'empty_old');
 const overlap=issue([{old:'b cd',new:''},{old:'ab c',new:''}]);assert.equal(overlap.issue,'overlap');assert.match(overlap.message,/^Nothing was saved/);
 // Overlapping occurrences count too, so an edit never picks one silently.
 assert.equal(refusal(()=>applyPassageEdits('aaa',[{old:'aa',new:'b'}]),'passage_edit').occurrences,2);
});

test('a passage edit saves the same complete draft and review candidate as the equivalent full write',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const edits=[{old:'Tuesdays and Fridays',new:'Wednesdays'},{old:'checked weekly.',new:'checked weekly.\n\nGlazes are stored in the back room.'}];
  const edited=e.draftEdit(writer.token,m.index,read.revision,edits,key());
  assert.equal(edited.status,'draft');assert.equal(edited.page,m.index);
  const full=worker(e,m.memoir),fresh=published(e,full.token,m.index);
  const written=e.draft(full.token,m.index,applyPassageEdits(fresh.markdown,edits),key());
  assert.equal(edited.revision,written.revision);
  const a=e.review(writer.token,'Delivery day','The supplier moved deliveries.',[],key()),b=e.review(full.token,'Delivery day','The supplier moved deliveries.',[],key());
  assert.deepEqual(a.candidate,b.candidate);
  assert.match(a.candidate[0].markdown!,/arrive on Wednesdays\.[\s\S]*Glazes are stored/);
  assert.match(a.candidate[0].markdown!,/\[\[kiln\]\] explains kiln care/);
  assert.equal(e.publish(writer.token,a.token,key()).status,'published');
  assert.equal(e.store.get(f.child)!.data.parent,m.index);
 }finally{e.close();}
});

test('a passage edit that adds a citation marker says so as a full write does, for all the writer\'s drafts',()=>{
 const f=fixture(),{e,m,s,writer,read}=f;try{
  const log=admit(e,s.token,'Kiln log','The kiln was checked on Monday.',m.memoir);
  // A source no published page cites, added by one edit.
  const first=e.draftEdit(writer.token,m.index,read.revision,[{old:'The kiln is checked weekly.',new:`The kiln is checked weekly.[^log]\n\n[^log]: ${log}`}],key());
  assert.deepEqual(first.citedMoreOften!.sources,[log]);assert.match(first.citedMoreOften!.message,/publication_review needs each such source in sources/);
  // An edit that cites nothing new still reports the current drafts' list.
  const second=e.draftEdit(writer.token,m.index,first.revision,[{old:'opens at nine',new:'opens at ten'}],key());
  assert.deepEqual(second.citedMoreOften,first.citedMoreOften);
  assert.deepEqual(refusal(()=>e.review(writer.token,'Kiln check','Cite the kiln log.',[],key()),'commit_evidence').missing,second.citedMoreOften!.sources);
  // Removing the marker and its definition removes the field.
  const third=e.draftEdit(writer.token,m.index,second.revision,[{old:'weekly.[^log]',new:'weekly.'}],key());
  assert.equal('citedMoreOften' in third,false);
  assert.deepEqual(e.review(writer.token,'Opening','Correct the opening hour.',[],key()).warnings,[]);
 }finally{e.close();}
});

test('a missing or repeated old passage saves nothing',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const missing=refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'Deliveries arrive on Mondays.',new:'x'}],key()),'passage_edit');
  assert.equal(missing.issue,'not_found');
  const repeated=refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'The kiln log',new:'x'},{old:'The ',new:'A '}],key()),'passage_edit');
  assert.equal(repeated.edit,0);assert.equal(repeated.issue,'not_found');
  assert.equal(refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'The ',new:'A '}],key()),'passage_edit').issue,'ambiguous');
  assert.equal(e.store.list('draft',{actor:writer.task,state:'active'}).length,0);
 }finally{e.close();}
});

test('recommendations and child links are edited in place and validated as in draft_write',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const kiln=published(e,writer.token,f.child),requiring=[{old:'requires: []',new:`requires:\n  - ${m.index}`}];
  e.draftEdit(writer.token,f.child,kiln.revision,requiring,key());
  assert.match(drafted(e,writer.token,f.child),/requires:\n  - index\n/);
  const created=e.draft(writer.token,null,markdown('Glazes','Glazes are kept in sealed jars.'),key());
  e.draftEdit(writer.token,m.index,read.revision,[{old:'explains kiln care.',new:'explains kiln care.\n\n[[glazes]] explains glaze storage.'}],key());
  const draft=e.draftRead(writer.token,m.index) as any;
  assert.match(draft.markdown,/\[\[glazes\]\] explains glaze storage/);
  assert.equal(e.store.list('draft',{state:'active'}).find(d=>d.parent===m.index)!.data.links.filter((l:any)=>l.target===created.page&&!l.door).length,1);
  // A title-shaped reference is still refused; only the normalized page
  // name is an admissible link to a page that has not been drafted yet.
  refusal(()=>e.draftEdit(writer.token,m.index,draft.revision,[{old:'[[glazes]]',new:'[[Missing Page]]'}],key()),'link_target');
  assert.equal(drafted(e,writer.token,m.index),draft.markdown);
  const publications=e.store.list('publication').length;
  const incomplete=e.draftEdit(writer.token,m.index,draft.revision,[{old:'[[glazes]]',new:'[[missing-page]]'}],key());
  assert.equal(incomplete.status,'draft');
  assert.deepEqual(incomplete.linkWarning?.links,['[[missing-page]]']);
  const held=e.draftRead(writer.token,m.index);assert.ok(held.status==='delivered');
  assert.equal(held.revision,incomplete.revision);assert.match(held.markdown,/\[\[missing-page\]\]/);
  const unresolved=refusal(()=>e.review(writer.token,'Materials','The named child is still missing.',[],key()),'link_target');
  assert.equal(unresolved.link,'[[missing-page]]');
  assert.equal(e.store.list('publication').length,publications);
  assert.equal(drafted(e,writer.token,m.index),held.markdown);
  // The parse rules are unchanged: an edit cannot drop the title heading.
  refusal(()=>e.draftEdit(writer.token,m.index,incomplete.revision,[{old:'# Index\n',new:''}],key()),'page_format');
  const retained=e.draftRead(writer.token,m.index);assert.ok(retained.status==='delivered');
  assert.equal(retained.revision,incomplete.revision);assert.equal(retained.markdown,held.markdown);
  e.draftEdit(writer.token,m.index,retained.revision,[{old:'[[missing-page]]',new:'[[glazes]]'}],key());
  for(const page of [m.index,f.child,created.page])e.prepareEdit(writer.token,page);
  assert.equal(e.publish(writer.token,e.review(writer.token,'Materials','Restore the intended child link.',[],key()).token,key()).status,'published');
  assert.equal(e.store.get(created.page)!.data.parent,m.index);
  assert.deepEqual(e.store.get(f.child)!.data.requires,[m.index]);
 }finally{e.close();}
});

test('a changed published base needs a fresh read, and the expected revision must name it',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const other=worker(e,m.memoir),current=published(e,other.token,m.index);
  e.draftEdit(other.token,m.index,current.revision,[{old:'opens at nine',new:'opens at eight'}],key());
  e.publish(other.token,e.review(other.token,'Hours','Opening hour changed.',[],key()).token,key());
  const unread=refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'The kiln is checked weekly.',new:'The kiln is checked daily.'}],key()),'read_before_write');
  assert.equal(unread.missing.find((p:any)=>p.id===m.index).changed,true);
  const fresh=published(e,writer.token,m.index);
  // The old revision is refused even after the fresh read: edits name the text they were copied from.
  const stale=refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'checked weekly',new:'checked daily'}],key()),'edit_base');
  // That read is held, so currentRevision, not another read, is the recovery (#809).
  assert.equal(stale.nextRead,undefined);assert.equal(stale.revision,undefined);assert.equal(stale.currentRevision,fresh.revision);
  e.draftEdit(writer.token,m.index,fresh.revision,[{old:'checked weekly',new:'checked daily'}],key());
  const r=e.review(writer.token,'Kiln','Daily checks.',[],key());
  assert.match(r.candidate[0].markdown!,/opens at eight[\s\S]*checked daily/);
 }finally{e.close();}
});

test('refusals reveal no unread text: reading is checked before any passage is compared',()=>{
 const f=fixture(),{e,m,child}=f;try{
  const stranger=worker(e,m.memoir);
  const present='The kiln log records each firing.',absent='Not on the page.';
  assert.ok(e.store.get(child)!.data.body.includes(present));assert.ok(!e.store.get(child)!.data.body.includes(absent));
  const outcomes=[present,absent].map(old=>refusal(()=>e.draftEdit(stranger.token,child,'guess',[{old,new:'x'}],key()),'read_before_write'));
  assert.deepEqual(outcomes[0],outcomes[1],'Passage presence cannot be inferred before the page is read.');
  for(const result of outcomes){assert.equal(result.issue,undefined);assert.equal(result.occurrences,undefined);assert.ok(!JSON.stringify(result).includes(present));}
  assert.equal(e.preparationStatus(stranger.token,child).find(p=>p.id===child)!.delivered,false);
  assert.equal(e.store.list('draft',{state:'active'}).filter(d=>d.parent===child).length,0);
 }finally{e.close();}
});

test('a held draft is edited at its own revision until reverted; a draft on an outdated base is rewritten or reverted explicitly',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const first=e.draftEdit(writer.token,m.index,read.revision,[{old:'opens at nine',new:'opens at ten'}],key());
  e.draftEdit(writer.token,m.index,first.revision,[{old:'checked weekly',new:'checked monthly'}],key());
  assert.match(drafted(e,writer.token,m.index),/opens at ten[\s\S]*checked monthly/);
  // The published revision no longer names the base: a second edit cannot silently drop the first.
  const held=refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'checked weekly',new:'checked hourly'}],key()),'edit_base');
  // This context holds the draft it saved: draftRevision is the whole recovery (#809).
  assert.equal(held.nextRead,undefined);assert.match(held.message,/draft_revert/);
  // The draft's current revision comes with the refusal, as draft_base_changed carries it (#463).
  assert.equal(held.draftRevision,e.store.list('draft',{state:'active'}).find(d=>d.parent===m.index)!.data.revision);
  e.revertDraft(writer.token,m.index,key());
  const restarted=e.draftEdit(writer.token,m.index,read.revision,[{old:'checked weekly',new:'checked hourly'}],key());
  assert.match(drafted(e,writer.token,m.index),/opens at nine[\s\S]*checked hourly/);
  // A concurrent publication leaves this draft on an outdated base.
  const other=worker(e,m.memoir),current=published(e,other.token,m.index);
  e.draftEdit(other.token,m.index,current.revision,[{old:'Tuesdays and Fridays',new:'Thursdays'}],key());
  e.publish(other.token,e.review(other.token,'Deliveries','Day changed.',[],key()).token,key());
  const fresh=published(e,writer.token,m.index);
  // Neither the draft's revision nor the fresh published one may edit it: the draft is rewritten or reverted explicitly.
  for(const revision of [restarted.revision,fresh.revision]){
   const outdated=refusal(()=>e.draftEdit(writer.token,m.index,revision,[{old:'checked weekly',new:'checked twice'}],key()),'edit_base');
   assert.equal(outdated.draftBaseChanged,true);assert.match(outdated.message,/earlier published version[\s\S]*draft_revert/);
  }
  assert.match(drafted(e,writer.token,m.index),/checked hourly/);
  e.revertDraft(writer.token,m.index,key());
  e.draftEdit(writer.token,m.index,fresh.revision,[{old:'checked weekly',new:'checked hourly'}],key());
  assert.match(e.review(writer.token,'Kiln','Rebuilt on the current page.',[],key()).candidate[0].markdown!,/Thursdays[\s\S]*checked hourly/);
 }finally{e.close();}
});

test('a draft edit in a fresh context needs the retained draft read first, as draft_write does',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const first=e.draftEdit(writer.token,m.index,read.revision,[{old:'opens at nine',new:'opens at ten'}],key());
  e.tasks.handoff(writer.token,'Continue the opening-hours edit.',key());
  const next=e.tasks.start(writer.task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);prepare(e,next.token,m.index);
  for(const revision of [first.revision,undefined])refusal(()=>e.draftEdit(next.token,m.index,revision,[{old:'opens at ten',new:'opens at eleven'}],key()),'draft_unread');
  e.draftRead(next.token,m.index);e.prepareEdit(next.token,m.index);
  e.draftEdit(next.token,m.index,first.revision,[{old:'opens at ten',new:'opens at eleven'}],key());
 }finally{e.close();}
});

test('protection refuses a passage edit exactly as it refuses a full write',()=>{
 const f=setup(),{e,m}=f;try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,pageMarkdown('Index','Fictional workshop observations. '.repeat(300)),key());
  e.publish(w.token,e.review(w.token,'Fixture','Grow the index.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;
  const r=e.tasks.start(task,key(),key());prepare(e,r.token,r.entry);for(const p of r.required)prepare(e,r.token,p);prepare(e,r.token,m.index);
  e.tasks.scratchpad(r.token,'Group the fictional observations.',key());
  refusal(()=>e.draftEdit(r.token,m.index,'other',[{old:'Not on the page.',new:'x'}],key()),'source_investigation_required');
  e.reorganizationCheck(r.token,{original:'Checked fictional observations.',preservation:'Keep all observations.',connections:'No other pages.'},key());
  refusal(()=>e.draftEdit(r.token,m.index,'other',[{old:'Not on the page.',new:'x'}],key()),'protection_required');
  e.reorganizationProtect(r.token,[m.index],false,key());
  const writer=worker(e,m.memoir),current=published(e,writer.token,m.index);
  const blocked=refusal(()=>e.draftEdit(writer.token,m.index,current.revision,[{old:'# Index',new:'# Index'}],key()),'under_maintenance');
  assert.equal(blocked.saved,false);assert.equal(blocked.page,m.index);
  // Protection is reported first, as draft_write reports it, whatever the passages or revision.
  refusal(()=>e.draftEdit(writer.token,m.index,'other',[{old:'Not on the page.',new:'x'}],key()),'under_maintenance');
  // The reorganization writer edits its protected branch version.
  const branch=e.read(r.token,m.index) as any;e.prepareEdit(r.token,m.index);
  e.draftEdit(r.token,m.index,branch.revision,[{old:'# Index\n\nFictional',new:'# Index\n\nGrouped fictional'}],key());
  assert.match((e.read(r.token,m.index) as any).markdown,/# Index\n\nGrouped fictional/);
 }finally{e.close();}
});

test('a retried call returns its first result; the same key with other edits is refused',()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const k=key(),edits=[{old:'opens at nine',new:'opens at ten'}];
  const first=e.draftEdit(writer.token,m.index,read.revision,edits,k);
  assert.deepEqual(e.draftEdit(writer.token,m.index,read.revision,edits,k),first);
  refusal(()=>e.draftEdit(writer.token,m.index,read.revision,[{old:'opens at nine',new:'opens at noon'}],k),'operation_key_reused');
 }finally{e.close();}
});

test('report writers and editors receive draft_edit with a bounded schema; reviewers do not',async()=>{
 const f=fixture(),{e,m,writer,read}=f;try{
  const tool=workerTools(e,writer.token,'report').find(t=>t.name==='draft_edit')!;
  assert.ok(tool);
  assert.throws(()=>tool.prepareArguments!({page:m.index,revision:read.revision,edits:[]}),/tool_arguments/);
  assert.throws(()=>tool.prepareArguments!({page:m.index,revision:read.revision,edits:[{old:'a',new:'b',extra:1}]}),/tool_arguments/);
  const args=tool.prepareArguments!({page:'index',revision:read.revision,edits:[{old:'opens at nine',new:'opens at ten'}]});
  const result=JSON.parse(((await tool.execute('call-1',args as any)).content[0] as any).text);
  assert.equal(result.status,'draft');
  assert.ok(!workerTools(undefined,'unused','reviewer').some(t=>t.name==='draft_edit'));
  for(const role of ['report','editor'] as const)assert.ok(workerTools(undefined,'unused',role).some(t=>t.name==='draft_edit'));
 }finally{e.close();}
});

test('draft_write reports an ID link it stored by name, so a later edit can copy the stored spelling',()=>{
 const f=fixture(),{e,m,writer,child}=f;try{
  const written=e.draft(writer.token,m.index,markdown('Index',`${body}\n\n[[${child}]] explains kiln care. See also [[${child}]].`),key()) as any;
  assert.deepEqual(written.linksNormalized,[{from:`[[${child}]]`,to:'[[kiln]]'}]);
  assert.match(drafted(e,writer.token,m.index),/\[\[kiln\]\] explains kiln care/);
  const fromSubmission=refusal(()=>e.draftEdit(writer.token,m.index,written.revision,[{old:`[[${child}]] explains`,new:`[[${child}]] describes`}],key()),'passage_edit');
  assert.equal(fromSubmission.issue,'not_found');
  const edited=e.draftEdit(writer.token,m.index,written.revision,[{old:`${written.linksNormalized[0].to} explains`,new:'[[kiln]] describes'}],key()) as any;
  assert.equal(edited.status,'draft');assert.equal(edited.linksNormalized,undefined);
 }finally{e.close();}
});

test('draft recommendations may name pages; the draft stores their identities (#762)',()=>{
 const f=fixture(),{e,m,writer}=f;try{
  const r=writer;
  const glazes=e.draft(r.token,null,markdown('Glazes','Glazes are kept in sealed jars.',['kiln','index']),key());
  const stored=e.store.list('draft',{state:'active'}).find(d=>d.parent===glazes.page)!.data;
  assert.deepEqual(stored.requires,[f.child,m.index]);
  // A draft-only page is named as well, and an unknown name is refused at the write.
  e.draft(r.token,null,markdown('Clay','Clay is wedged before use.',['glazes']),key());
  assert.ok(e.store.list('draft',{state:'active'}).some(d=>d.data.requires.includes(glazes.page)));
  assert.match(refusal(()=>e.draft(r.token,null,markdown('Tools','Tools hang by the door.',['missing-page']),key()),'requirement_target').message,/missing-page/);
  refusal(()=>e.draft(r.token,null,markdown('Tools','Tools hang by the door.',['kiln',f.child]),key()),'requirements');
 }finally{e.close();}
});

test('without a revision an edit applies to the version this context received, and a changed page is read first',()=>{
 const f=fixture(),{e,m,writer}=f;try{
  // Another writer publishes a change after this writer's read.
  const rival=worker(e,m.memoir);published(e,rival.token,m.index);
  e.draftEdit(rival.token,m.index,undefined,[{old:'opens at nine.',new:'opens at ten.'}],key());
  e.publish(rival.token,e.review(rival.token,'Hours','Fictional change.',[],key()).token,key());
  const stale=refusal(()=>e.draftEdit(writer.token,m.index,undefined,[{old:'Tuesdays and Fridays',new:'Wednesdays'}],key()),'read_before_write');
  assert.equal(stale.revisionStale,undefined);assert.equal(e.store.get(`${e.draftOwner(e.session(writer.token))}:${m.index}`),undefined);
  // Once it reads the current page, the same edit applies there.
  published(e,writer.token,m.index);
  e.draftEdit(writer.token,m.index,undefined,[{old:'Tuesdays and Fridays',new:'Wednesdays'}],key());
  assert.match(drafted(e,writer.token,m.index),/opens at ten\.[\s\S]*arrive on Wednesdays\./);
 }finally{e.close();}
});
