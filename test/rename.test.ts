import {openUnitEngine} from '../src/unit-engine.ts';
import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {worker,prepare,markdown,seedRequires,source as admit,sendMemory} from './helpers.ts';
const key=()=>crypto.randomUUID();
const bookingQuote='The workshop organizer recommends planning travel before choosing an on-site activity. This is planning advice, not confirmation of a booking.';
const checks={original:'Checked the supplied fictional records.',preservation:'Useful meaning is unchanged.',connections:'Checked incoming links and preparation.'};

// Fictional authored context, kept separate from the exact link paragraphs whose
// mechanical rewrites and reviewer comparisons these cases exercise.
const travelContext = 'Travel guidance preserves the workshop booking process. Volunteers use this subject to distinguish arrangements for getting to a workshop from the work they perform after arrival. A booking suggestion is advice until an organizer confirms a particular journey; changing the heading should not turn that advice into a reservation or change who it concerns. The page keeps the practical context for interpreting later booking updates, while separate workshop subjects describe the activities at the destination. Its title can evolve as readers find a more useful name for the same continuing subject.';
const otherContext = 'Other guidance supports workshop work. This subject introduces the activities volunteers carry out at the venue and explains how their practical preparation relates to the rest of the workshop. Travel arrangements remain a separate subject: a volunteer may need to consult them while planning attendance, but those arrangements do not define the work performed after arrival. The reference below offers that route without duplicating its instructions or promising a confirmed reservation. Future additions should develop the on-site work while preserving the distinction between the two subjects.';
const indexContext = 'Workshop guidance is organized by subject. This memoir gives volunteers the context needed to prepare for a fictional workshop and find the detailed guidance that concerns their role. Getting to the venue and carrying out activities there are related planning questions, but they have separate homes so an update to one does not silently rewrite the other. The directory below explains those routes rather than treating a heading as the complete instruction. Readers should open the relevant subject before relying on a remembered arrangement, and distinguish a suggestion from a confirmed commitment.';
const replacementContext = 'This is a different subject with a reused name. The fictional workshop also includes an exercise about travel writing, where participants compare how a narrative explains a journey to readers who did not make it. This subject concerns the classroom exercise rather than volunteer bookings or attendance arrangements. A familiar heading does not make it a continuation of the earlier booking guidance, and the exercise should not inherit those instructions merely because the old title is available. Its own examples and discussion belong here, while operational journeys remain a separate subject.';
const careContext = 'Care findings describe what volunteers learned while preparing the fictional workshop materials for later use. The subject distinguishes an observation from a settled maintenance rule: a finding can explain why someone investigated a problem without establishing that every similar item needs the same treatment. Retaining the surrounding context helps a future volunteer decide whether the observation applies to the task at hand. The page holds the findings themselves, while its parent explains how this practical care subject relates to the broader workshop and gives readers a useful route into it.';
const careIndexContext = 'This memoir preserves useful care findings. Its purpose is to help fictional workshop volunteers find earlier observations about the materials they use and understand the limits of those observations. The index provides a shared setting and routes to the subjects that carry the detailed accounts. It should not turn a tentative finding into a universal maintenance rule or duplicate the findings on every navigation page. Readers can use a route to choose what to open, then examine the actual account before relying on it for a new care decision involving different materials or circumstances.';
const freshContext = 'Fresh fictional workshop guidance introduces a newly documented activity for volunteers who have already read the shared orientation. The activity has its own practical questions and does not replace the existing travel arrangements or on-site work. Its addition gives readers another place to develop that subject without changing what the established routes mean. At this stage the page records only the setting needed to interpret later details, and it makes no claim that a journey has been booked or that any other workshop activity is complete. The parent directory explains when to open this new subject.';


test('ordinary link spelling repair preserves bound identity without requiring structural authority',()=>{
 const f=setup(),{e,m}=f;try{
  const writer=worker(e,m.memoir);prepare(e,writer.token,m.index);e.prepareEdit(writer.token,m.index);
  const child=e.draft(writer.token,null,markdown('Care findings',careContext),key()).page;
  e.draft(writer.token,m.index,markdown('Index',careIndexContext+'\n\n[[care-findings]] explains prior investigation.'),key());
  e.prepareEdit(writer.token,child);
  const seeded=e.review(writer.token,'Seed','Create the fictional linked pages.',[],key());e.publish(writer.token,seeded.token,key());e.tasks.finish(writer.token,'success','Retained.',key());
  const original=e.store.get(m.index)!.data,originalChild=e.store.get(child)!.data;
  const report=worker(e,m.memoir,undefined,'report');prepare(e,report.token,m.index);e.prepareEdit(report.token,m.index);
  assert.equal(e.preparationStatus(report.token,'care-findings').at(-1)!.id,child);
  e.draft(report.token,m.index,markdown('Index',original.body.replace('[[care-findings]]',`[[${child}]]`)),key());
  const r=e.review(report.token,'Make the link directly usable','Keep the same target and meaning; spell its stable ID.',[],key());
  assert.equal(r.candidate.length,1);e.publish(report.token,r.token,key());
  // An identifier spelling is stored under the readable name (#138).
  const repaired=e.store.get(m.index)!.data;assert.equal(repaired.body,original.body);
  assert.deepEqual(repaired.links,original.links);assert.equal(repaired.parent,original.parent);
  assert.equal(repaired.revision,original.revision);assert.equal(repaired.updated,original.updated);
  assert.deepEqual(e.store.get(child)!.data,originalChild);prepare(e,report.token,child);assert.equal(e.read(report.token,child).status,'delivered');
 }finally{e.close();}
});

test('explicit ordinary drafts still cannot move an existing canonical child',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const report=worker(e,m.memoir,undefined,'report');prepare(e,report.token,m.index);e.prepareEdit(report.token,m.index);prepare(e,report.token,other);e.prepareEdit(report.token,other);
  const index=e.store.get(m.index)!.data,otherPage=e.store.get(other)!.data;
  e.draft(report.token,m.index,markdown('Index',index.body.replace('[[travel]] explains travel.\n','')),key());
  e.draft(report.token,other,markdown('Other',otherPage.body.replace('→ [[travel]]',`[[${travel}]]`)),key());
  assert.throws(()=>e.review(report.token,'Move travel','This needs structural authority.',[],key()),{code:'reorganization_required'});
  assert.equal(e.store.get(travel)!.data.parent,m.index);assert.equal(e.store.get(m.index)!.data.body,index.body);
 }finally{e.close();}
});
function fixture(){
 const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const bookingSource=admit(e,f.s.token,'Fictional workshop organizer — travel guidance',bookingQuote,m.memoir);
 assert.equal(e.sourceRead(w.token,bookingSource).content,bookingQuote);
 const travelBody=travelContext+'\n\n'+bookingQuote+'[^booking]\n\n[^booking]: '+bookingSource;
 const travel=e.draft(w.token,null,markdown('Travel',travelBody),key()).page;
 const other=e.draft(w.token,null,markdown('Other',otherContext+'\n\n→ [[travel]] explains bookings.'),key()).page;
 e.draft(w.token,m.index,markdown('Index',indexContext+'\n\n[[travel]] explains travel.\n[[other]] explains other work.'),key());
 for(const target of [m.index,travel,other])e.prepareEdit(w.token,target);
 const r=e.review(w.token,'Seed','Fictional initial pages with attributed booking advice.',[bookingSource],key());const initialPublication=e.publish(w.token,r.token,key()).publication;e.tasks.finish(w.token,'success','Saved.',key());
 return {...f,travel,other,bookingSource,travelBody,initialPublication};
}
function start(f:ReturnType<typeof fixture>){
 const {e,m}=f;prepare(e,f.s.token,m.index);
 e.unsent.add(f.s.token,m.memoir,{kind:'message',text:'Rename the travel subject to make workshop booking guidance easier to find while preserving its meaning and bound references.'},key());e.unsent.send(f.s.token,m.memoir,key());
 const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,s=e.tasks.start(task,key(),key());
 prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);prepare(e,s.token,m.index);prepare(e,s.token,f.travel);prepare(e,s.token,f.other);
 const attention=e.editor.attention(s.token).work!;assert.equal(attention.kind,'message');e.editor.read(s.token,attention.id);e.editor.consider(s.token,'Keep the booking subject and its references intact while improving its title.',key());
 e.tasks.scratchpad(s.token,'Rename Travel to Journeys; preserve the booking guidance and every bound reference.',key());e.reorganizationCheck(s.token,checks,key());
 for(const target of [m.index,f.travel,f.other])e.prepareEdit(s.token,target);
 return {...s,task};
}
function protect(f:ReturnType<typeof fixture>,token:string){f.e.reorganizationProtect(token,[f.m.index,f.travel,f.other],false,key());}
function approve(e:Engine,r:ReturnType<Engine['review']>){
 const v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);const packet=e.reviewStage(v.token);
 function read(version:'old'|'proposed',page:string){let result=e.reviewPage(v.token,version,page);if(result.status==='withheld'){for(const p of result.missing!)read(version,p.id);result=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(result.status));}
 for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
 e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked rename and connections.',key());
}
test('rename retains identity, pending request and requirements; mechanical rewrites retain content time and reading credit',()=>{
 const f=fixture(),{e,m,s,travel,other}=f;try{
 prepare(e,s.token,other);const indexBefore=e.store.get(m.index)!.data,otherBefore=e.store.get(other)!.data;
 const sent=sendMemory(e,s.token,'Book earlier.',{source:{title:'Booking update',content:'Book earlier.'},pages:['travel']}),request={request:sent.batch};
 const w=start(f);protect(f,w.token);const renameKey=key(),result=e.renamePage(w.token,travel,'Journeys',renameKey);assert.deepEqual(e.renamePage(w.token,travel,'Journeys',renameKey),result);
 assert.equal(e.store.get(travel)!.data.title,'Travel');assert.equal(e.store.get(sent.batch)!.data.items[0].pages[0].page,travel);
 const r=e.review(w.token,'Rename travel','The subject is better described as journeys.',[],key());assert.equal(r.candidate.length,3);approve(e,r);
 (e as any).now=()=> '2026-10-07T10:00:00Z';e.publish(w.token,r.token,key());
 assert.equal(e.store.get(travel)!.data.title,'Journeys');assert.equal(e.store.get(travel)!.data.id,travel);
 for(const [page,before] of [[m.index,indexBefore],[other,otherBefore]] as const){const after=e.store.get(page)!.data;assert.ok(after.body.includes('[[journeys]]'));assert.equal(after.revision,before.revision);assert.equal(after.updated,before.updated);assert.equal(e.store.list('revision',{parent:page}).at(-1)!.data.page.updated,before.updated);}
 assert.ok(e.preparationStatus(s.token,other).every(p=>p.delivered));
 const pending=worker(e,m.memoir,request.request);assert.match(e.batches.read(pending.token).text,/"page":"journeys"/);prepare(e,pending.token,travel);assert.match(e.read(pending.token,travel).markdown!,/Journeys/);
 assert.equal(e.batches.wait(s.token,sent.batch).reply,undefined);
 const update=sent.sources[0];assert.equal(e.sourceRead(pending.token,update).content,'Book earlier.');
 e.prepareEdit(pending.token,travel);
 const integrated=f.travelBody+'\n\nThe booking update asks volunteers to book earlier.[^update]\n\n[^update]: '+update;
 e.draft(pending.token,travel,markdown('Journeys',integrated),key());
 const prepared=e.review(pending.token,'Apply the pending booking update','Keep the accepted suggestion attached to its original subject after the rename.',[update],key());
 const commitKey=key(),published=e.publish(pending.token,prepared.token,commitKey);assert.deepEqual(e.publish(pending.token,prepared.token,commitKey),published);
 e.batches.confirm(pending.token,{item:1,result:'saved',pages:['journeys']},key());
 const finishKey=key(),reply='Saved the booking update in Journeys, preserving the earlier advice and its attribution.';
 const finished=e.tasks.finish(pending.token,'success',reply,finishKey);assert.deepEqual(e.tasks.finish(pending.token,'success',reply,finishKey),finished);
 assert.equal(e.batches.wait(s.token,sent.batch).reply,reply+'\n\nItem 1: saved in “Journeys” (journeys).');
 assert.equal(e.store.list('publication',{parent:pending.task}).length,1);
 assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(pending.task)!.n),1);
 const fresh=e.contexts.open(f.a.token,key());prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
 const current=e.read(fresh.token,'journeys');assert.equal(current.id,travel);assert.equal(e.store.get(travel)!.data.body,integrated);assert.ok(current.markdown!.includes(bookingQuote+'[^booking]'));assert.ok(current.markdown!.includes('The booking update asks volunteers to book earlier.[^update]'));
 assert.equal(e.sourceReadReference(fresh.token,'journeys','booking').source.content,bookingQuote);
 assert.equal(e.sourceReadReference(fresh.token,'journeys','update').source.content,'Book earlier.');

 }finally{e.close();}
});
test('a reviewer receives the text a rename rewrote; the commit counts it changed and ordinary reading credit stays (#873)',()=>{
 const f=fixture(),{e,m,s,travel,other}=f;try{
 prepare(e,s.token,other);
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());
 const r=e.review(w.token,'Rename travel','The subject is better described as journeys.',[],key());assert.equal(r.candidate.length,3);
 const v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);e.reviewStage(v.token);
 const read=(version:'old'|'proposed',page:string,diff=false):any=>{let out:any=e.reviewPage(v.token,version,page,diff);
  if(out.status==='withheld'){for(const p of out.missing)read(version,p.id);out=e.reviewPage(v.token,version,page,diff);}return out;};
 // Old and proposed share a revision but not their link names: neither is withheld as already delivered.
 const oldOther=read('old',other),proposedOther=read('proposed',other,true);
 assert.equal(oldOther.status,'delivered');assert.match(oldOther.markdown,/\[\[travel\]\]/);
 assert.equal(proposedOther.status,'delivered');assert.equal(proposedOther.revision,oldOther.revision);assert.match(proposedOther.markdown,/\[\[journeys\]\]/);
 assert.deepEqual(proposedOther.changedParagraphs.changes,[{old:'→ [[travel]] explains bookings.',new:'→ [[journeys]] explains bookings.'}]);
 // Preparation keeps revision credit; the page opened itself is still delivered, whichever version came first.
 assert.equal(read('proposed',m.index).status,'delivered');
 for(const version of ['old','proposed'] as const)read(version,travel);
 e.reviewVerdict(v.token,r.token,false,{...checks,connections:'Name the subject trips.'},key());
 e.renamePage(w.token,travel,'Trips',key());
 const next=e.review(w.token,'Rename travel','The subject is better described as trips.',[],key());
 const packet=e.reviewStage(v.token) as any;
 assert.deepEqual(packet.proposed.find((p:any)=>p.id===other).sincePreviousReview,{unchanged:2,changes:[{old:'→ [[journeys]] explains bookings.',new:'→ [[trips]] explains bookings.'}]});
 const again=read('proposed',other);assert.equal(again.status,'delivered');assert.match(again.markdown,/\[\[trips\]\]/);
 for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
 e.reviewVerdict(v.token,next.token,true,checks,key());e.tasks.finish(v.token,'success','Checked rename and connections.',key());
 assert.deepEqual(e.publish(w.token,next.token,key()).pageCounts,{created:0,changed:3,retired:0});
 // Reading credit follows the revision: an ordinary reader of Other need not reread it.
 assert.ok(e.store.get(other)!.data.body.includes('[[trips]]'));assert.ok(e.preparationStatus(s.token,other).every(p=>p.delivered));
 }finally{e.close();}
});
test('a renamed title keeps its colon; its derived name and the links to it do not',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
 const w=start(f);protect(f,w.token);
 assert.deepEqual(e.renamePage(w.token,travel,'Travel: journeys',key()).name,'travel-journeys');
 assert.throws(()=>e.renamePage(w.token,travel,':',key()),/page_title/);
 const r=e.review(w.token,'Rename travel','Name the journeys.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 assert.deepEqual([e.store.get(travel)!.data.title,e.store.get(travel)!.data.name],['Travel: journeys','travel-journeys']);
 for(const page of [m.index,other])assert.ok(e.store.get(page)!.data.body.includes('[[travel-journeys]]'));
 }finally{e.close();}
});
test('rename is protected, authority-bound and reviewed including title changes after approval',()=>{
 const f=fixture(),{e,travel}=f;try{
 const w=start(f);assert.throws(()=>e.renamePage(w.token,travel,'Journeys',key()),/protection_required/);assert.equal(e.store.list('draft',{actor:w.task,state:'active'}).length,0);protect(f,w.token);
 assert.throws(()=>e.renamePage(w.token,travel,'Other',key()),/duplicate_title/);assert.throws(()=>e.renamePage(w.token,travel,'Bad\nTitle',key()),/page_title/);
 e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Preserve meaning.',[],key());approve(e,r);e.renamePage(w.token,travel,'Trips',key());assert.throws(()=>e.publish(w.token,r.token,key()),/stale_review/);
 const next=e.review(w.token,'Rename again','Use Trips.',[],key());approve(e,next);e.publish(w.token,next.token,key());assert.equal(e.store.get(travel)!.data.title,'Trips');
 }finally{e.close();}
});
test('ordinary draft held across rename keeps bound targets even when the old name is reused',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
 const ordinary=worker(e,m.memoir);prepare(e,ordinary.token,other);e.prepareEdit(ordinary.token,other);const oldBody=e.store.get(other)!.data.body;
 e.draft(ordinary.token,other,markdown('Other',oldBody+'\n\nA useful addition.'),key());
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());const first=e.review(w.token,'Rename','Preserve bindings.',[],key());approve(e,first);e.publish(w.token,first.token,key());
 prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());const newTravel=e.draft(w.token,null,markdown('Travel',replacementContext),key()).page;
 e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${newTravel}]] describes another subject.`),key());e.prepareEdit(w.token,newTravel);const second=e.review(w.token,'Add distinct page','Reused spelling is a different identity.',[],key());approve(e,second);e.publish(w.token,second.token,key());
 prepare(e,ordinary.token,other);e.prepareEdit(ordinary.token,other);e.draft(ordinary.token,other,markdown('Other',oldBody+'\n\nA useful revised addition.'),key());
 const r=e.review(ordinary.token,'Add detail','Preserve original link identity.',[],key());e.publish(ordinary.token,r.token,key());
 assert.equal(e.store.get(other)!.data.links[0].target,travel);assert.notEqual(travel,newTravel);assert.match(e.store.get(other)!.data.body,/\[\[journeys\]\]/);
 }finally{e.close();}
});
test('renamed private stage survives database reopen and fresh-context reading',()=>{
 const f=fixture();let e=f.e;try{const w=start(f);protect(f,w.token);e.renamePage(w.token,f.travel,'Journeys',key());e.tasks.handoff(w.token,'Review and publish the retained rename.',key());e.close();e=openUnitEngine(f.directory);const next=e.tasks.start(w.task,key(),key());prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);prepare(e,next.token,f.m.index);prepare(e,next.token,f.travel);prepare(e,next.token,f.other);assert.match(e.read(next.token,f.travel).markdown!,/Journeys/);for(const target of [f.m.index,f.travel,f.other])e.prepareEdit(next.token,target);const r=e.review(next.token,'Rename','Preserved stage after reopen.',[],key());approve(e,r);e.publish(next.token,r.token,key());assert.equal(e.store.get(f.travel)!.data.title,'Journeys');}finally{e.close();}
});
test('an old delivered link stays bound without an existing draft and an ordinary stale title cannot reverse a rename',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
 const writer=worker(e,m.memoir);prepare(e,writer.token,other);const oldBody=e.read(writer.token,other).markdown!;
 const stale=worker(e,m.memoir);prepare(e,stale.token,travel);e.prepareEdit(stale.token,travel);e.draft(stale.token,travel,markdown('Travel',travelContext+'\n\nAn earlier addition.'),key());
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Keep identity.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 assert.throws(()=>e.review(stale.token,'Old draft','Must not reverse rename.',[],key()),(error:any)=>{
  // The stale draft is named, not the index whose link spelling it rewrote.
  const detail=JSON.parse(error.message);assert.equal(error.code,'draft_base_changed');assert.equal(detail.page,travel);assert.equal(detail.draftsToReconcile.find((d:any)=>d.page===travel).changed.title,true);return true;});
 e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());const replacement=e.draft(w.token,null,markdown('Travel',replacementContext),key()).page;e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${replacement}]] describes the new subject.`),key());e.prepareEdit(w.token,replacement);const rr=e.review(w.token,'Add','Separate identity.',[],key());approve(e,rr);e.publish(w.token,rr.token,key());
 prepare(e,writer.token,m.index);e.prepareEdit(writer.token,other);e.draft(writer.token,other,oldBody+'\n\nA later addition.',key());const final=e.review(writer.token,'Add detail','Preserve old binding.',[],key());e.publish(writer.token,final.token,key());assert.equal(e.store.get(other)!.data.links[0].target,travel);
 }finally{e.close();}
});
test('requirements bind the renamed identity, and named-link rewrites alone need no new citation evidence',()=>{
 const f=fixture(),{e,m,s,travel,other}=f;try{
 const source=admit(e,s.token,'Fictional cross reference','Consult travel for bookings.',m.memoir);
 const seed=worker(e,m.memoir);prepare(e,seed.token,other);e.prepareEdit(seed.token,other);prepare(e,seed.token,travel);e.draft(seed.token,other,markdown('Other',`${otherContext}\n\n→ [[travel]] explains bookings.[^1]\n\n[^1]: ${source}`),key());const sr=e.review(seed.token,'Add evidence','The reference has an explicit source.',[source],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved.',key());seedRequires(e,other,[travel]);
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Only title and link spellings change.',[],key());approve(e,r);e.publish(w.token,r.token,key());assert.deepEqual(e.store.get(other)!.data.requires,[travel]);assert.match(e.store.get(other)!.data.body,/journeys/);
 }finally{e.close();}
});
test('reverting an induced link draft cannot omit its mechanical rewrite from publication',()=>{
 const f=fixture(),{e,m,travel}=f;try{const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());e.revertDraft(w.token,m.index,key());const r=e.review(w.token,'Rename','Include every resulting link change.',[],key());assert.ok(r.candidate.some(p=>p.id===m.index));approve(e,r);e.publish(w.token,r.token,key());assert.match(e.store.get(m.index)!.data.body,/\[\[journeys\]\]/);}finally{e.close();}
});
test('pending ordinary creation cannot introduce a duplicate name after a structural rename',()=>{
 const f=fixture(),{e,m,travel}=f;try{
 const ordinary=worker(e,m.memoir);prepare(e,ordinary.token,m.index);e.prepareEdit(ordinary.token,m.index);const newPage=e.draft(ordinary.token,null,markdown('Journeys',replacementContext),key()).page;
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());const r=e.review(w.token,'Rename','Preserve identity.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 prepare(e,ordinary.token,m.index);e.prepareEdit(ordinary.token,m.index);e.draft(ordinary.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${newPage}]] describes a separate subject.`),key());assert.throws(()=>e.review(ordinary.token,'Create','Duplicate introduced across writers.',[],key()),/duplicate_title/);
 }finally{e.close();}
});


test('current names win before and after rereading while stored history retains identities',()=>{
 const f=fixture(),{e,m,s,travel}=f;try{
 prepare(e,s.token,m.index);assert.equal(e.read(s.token,'[[travel]]').id,travel);
 const oldIndexSnapshot=e.pageHistory(s.token,m.index).revisions[0].revision;
 prepare(e,s.token,travel);const oldTravelSnapshot=e.pageHistory(s.token,travel).revisions[0].revision;
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());
 // Private draft links are usable in this worker, without granting visibility to other contexts.
 e.read(w.token,m.index);assert.equal(e.read(w.token,'[[journeys]]').id,travel);
 assert.throws(()=>e.read(s.token,'journeys'),{code:'unavailable'});
 const first=e.review(w.token,'Rename','Preserve bindings.',[],key());approve(e,first);e.publish(w.token,first.token,key());
 assert.throws(()=>e.read(s.token,'travel'),{code:'unavailable'});e.read(s.token,m.index);assert.equal(e.read(s.token,'[[journeys]]').id,travel);
 e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
 const replacement=e.draft(w.token,null,markdown('Travel',replacementContext),key()).page;
 e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+'\n\n[[travel]] describes the new subject.'),key());
 e.prepareEdit(w.token,replacement);const second=e.review(w.token,'Add distinct subject','Reused spelling is a different identity.',[],key());approve(e,second);e.publish(w.token,second.token,key());
 // Current preparation still gates the newly named live target.
 assert.equal(e.read(s.token,'travel').status,'withheld');prepare(e,s.token,m.index);
 for(const name of ['travel','[[travel]]'])assert.equal(e.read(s.token,name).id,replacement);
 assert.equal(e.read(s.token,travel).id,travel);assert.equal(e.read(s.token,replacement).id,replacement);
 const fresh=e.contexts.open(f.a.token,key());prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
 assert.equal(e.read(fresh.token,'travel').id,replacement);
 const liveBindings=structuredClone(e.store.get(`${fresh.session}:links:${m.index}`)!.data);
 assert.equal(e.historyRead(fresh.token,m.index,oldIndexSnapshot).status,'delivered');
 assert.equal(e.read(fresh.token,'travel').id,replacement);
 const afterHistory=e.store.get(`${fresh.session}:links:${m.index}`)!.data;
 assert.equal(afterHistory.revision,liveBindings.revision);assert.deepEqual(afterHistory.links,liveBindings.links);
 let beforeRename=e.historyRead(fresh.token,travel,oldTravelSnapshot);
 assert.equal(beforeRename.status,'withheld','Current preparation and another snapshot do not grant this historical path.');
 for(const p of beforeRename.missing!)assert.equal(e.historyRead(fresh.token,p.page,oldTravelSnapshot).status,'delivered');
 beforeRename=e.historyRead(fresh.token,travel,oldTravelSnapshot);assert.equal(beforeRename.status,'delivered');
 assert.equal(beforeRename.title,'Travel');assert.equal(e.store.get(oldTravelSnapshot)!.data.page.body,f.travelBody);assert.equal(beforeRename.markdown,'# Travel\n\n'+travelContext+'\n\n'+bookingQuote+'[^booking]\n');assert.equal(beforeRename.references!['booking'],f.bookingSource);
 assert.equal(e.sourceRead(fresh.token,f.bookingSource).content,bookingQuote);
 const current=e.read(fresh.token,'journeys');assert.equal(current.id,travel);assert.equal(current.markdown,'# Journeys\n\n'+travelContext+'\n\n'+bookingQuote+'[^booking]\n');assert.equal(e.store.get(travel)!.data.body,f.travelBody);
 assert.equal(e.sourceReadReference(fresh.token,'journeys','booking').source.content,bookingQuote);
 assert.equal(e.read(fresh.token,'travel').id,replacement);assert.equal(e.store.get(replacement)!.data.body,replacementContext);
 assert.equal(e.publicationRead(fresh.token,f.initialPublication).sources[0],f.bookingSource);

 }finally{e.close();}
});

test('bare IDs and wrapped links distinguish a real structural rename to another page ID',()=>{
 const f=fixture(),{e,m,s,travel,other}=f;try{
 const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,other,key());
 const r=e.review(w.token,'Rename to identifier spelling','Keep the same bound identity.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 prepare(e,s.token,m.index);assert.equal(e.read(s.token,other).id,other);
 assert.equal(e.read(s.token,`[[${other}]]`).id,travel);
 }finally{e.close();}
});

test('review_page takes links and names delivered in this context, as read does, and names a page\'s other version (#532)',()=>{
 const f=fixture(),{e,m,travel,other}=f;try{
  const w=start(f);protect(f,w.token);e.renamePage(w.token,travel,'Journeys',key());
  const index=e.store.get(m.index)!.data;
  const fresh=e.draft(w.token,null,markdown('Fresh',freshContext),key()).page;
  e.draft(w.token,m.index,markdown('Index',index.body.replace('[[other]] explains other work.','[[other]] explains other work.\n[[fresh]] explains fresh work.')),key());
  e.prepareEdit(w.token,fresh);
  const r=e.review(w.token,'Rename travel','The subject is better described as journeys.',[],key());
  const v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);e.reviewStage(v.token);
  // A page name also reads before any link to it was delivered; an unknown one does not.
  assert.throws(()=>e.reviewPage(v.token,'old','[[no-such-page]]'),{code:'unavailable'});
  assert.equal(e.reviewPage(v.token,'old',m.index).status,'delivered');
  for(const spelling of ['[[other]]','other'])assert.equal((e.reviewPage(v.token,'old',spelling) as any).page,other);
  assert.equal((e.reviewPage(v.token,'proposed',m.index) as any).status,'delivered');
  assert.equal((e.reviewPage(v.token,'proposed','[[journeys]]') as any).page,travel);
  assert.equal((e.reviewPage(v.token,'proposed','[[fresh]]') as any).page,fresh);
  assert.throws(()=>e.reviewPage(v.token,'old','[[fresh]]'),(error:any)=>error.code==='review_page_version'&&JSON.parse(error.message).version==='proposed');
 }finally{e.close();}
});
