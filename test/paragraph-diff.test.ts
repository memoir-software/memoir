import {setupUnit as setup} from './native-helpers.ts';
import {reviewSequentially} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {paragraphChanges,paragraphCounts,changedParagraphsLimit,requestedParagraphsLimit,requestedParagraphChanges} from '../src/paragraph-diff.ts';
import {MemoirError} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
import {commissioned,worker,prepare,markdown,workshopMarkdown,workshopOpening} from './helpers.ts';
const key=()=>crypto.randomUUID();
const page=(...ps:string[])=>ps.join('\n\n');
const checks={original:'Compared the fictional old and proposed pages.',preservation:'Preserved every fictional fact.',connections:'Checked fictional links.'};

test('paragraph changes pair edits and name insertions, deletions and moves in proposed order',()=>{
 assert.deepEqual(paragraphChanges(page('A','B','C'),page('A','B2','C')),{unchanged:2,changes:[{old:'B',new:'B2'}]});
 assert.deepEqual(paragraphChanges(page('A','C'),page('A','B','C')),{unchanged:2,changes:[{new:'B'}]});
 assert.deepEqual(paragraphChanges(page('A','B','C'),page('A','C')),{unchanged:2,changes:[{old:'B'}]});
 assert.deepEqual(paragraphChanges(page('A','B','C','D'),page('B','C','D','A')),{unchanged:3,changes:[{moved:'A'}]});
 assert.deepEqual(paragraphChanges(page('A','B','C','D'),page('D','A','B','C')),{unchanged:3,changes:[{moved:'D'}]});
 // A rewrite beside a deletion pairs in order; the surplus is a deletion.
 assert.deepEqual(paragraphChanges(page('A','B','C','D'),page('A','X','D')),{unchanged:2,changes:[{old:'B',new:'X'},{old:'C'}]});
 assert.deepEqual(paragraphChanges(page('A','B'),page('A','B')),{unchanged:2,changes:[]});
 // Blank-line spacing and trailing whitespace do not count as changes.
 assert.deepEqual(paragraphChanges('A\n\nB\n','A\n \n\nB'),{unchanged:2,changes:[]});
});

test('paragraph changes stay within their size limit without cutting a paragraph',()=>{
 const long=(c:string)=>c.repeat(900);
 const before=page('Intro',long('a'),long('b'),long('c')),after=page('Intro',long('x'),long('y'),long('z'));
 const out=paragraphChanges(before,after);
 assert.equal(out.unchanged,1);assert.deepEqual(out.changes,[{old:long('a'),new:long('x')}]);assert.equal(out.omitted,2);
 assert.ok(JSON.stringify(out.changes).length<changedParagraphsLimit+100);
 assert.deepEqual(paragraphChanges(page('A',long('q').repeat(3)),page('B',long('q').repeat(3))),{unchanged:1,changes:[{old:'A',new:'B'}]});
 assert.deepEqual(paragraphChanges(page('A',long('q').repeat(3)),page('A',long('r').repeat(3))),{unchanged:1,changes:[],omitted:1});
 // Shown text never exceeds the proposed page itself; a long edit is narrowed to its differing words.
 assert.deepEqual(paragraphChanges(page('A','Old line.'),page('A','New line.')),{unchanged:1,changes:[{old:'Old…',new:'New…'}]});
 assert.deepEqual(paragraphChanges(page('A','Old first line.'),page('A','Old final line.')),{unchanged:1,changes:[{old:'…first…',new:'…final…'}]});
 const words=(n:number)=>Array.from({length:n},(_,i)=>`word${i}`).join(' ');
 const longEdit=paragraphChanges(page('A',`${words(300)} opens at nine. ${words(300)}`),page('A',`${words(300)} opens at ten. ${words(300)}`));
 assert.deepEqual(longEdit,{unchanged:1,changes:[{old:'…nine.…',new:'…ten.…'}]});
 // A change larger than the bound is omitted, and smaller changes after it are still shown (#130).
 const big=page('Top',long('a'),'Middle','Tail'),split=page('Top',long('b').repeat(3),'Middle two','Tail','Added note.');
 assert.deepEqual(paragraphChanges(big,split),{unchanged:2,changes:[{old:'Middle',new:'Middle two'},{new:'Added note.'}],omitted:1});
 const huge=paragraphChanges(page('Head',long('m').repeat(5),'Foot'),page('Head',...Array.from({length:6},(_,i)=>`Fictional section ${i}.`),'Foot'));
 assert.equal(huge.changes.length,5);assert.deepEqual(huge.changes[0],{new:'Fictional section 1.'});assert.equal(huge.omitted,1);
 // Many differing paragraphs fall back to one changed block, still bounded.
 const many=(c:string)=>Array.from({length:300},(_,i)=>`${c}${i}`);
 const wide=paragraphChanges(page('Top',...many('o'),'End'),page('Top',...many('n'),'End'));
 assert.equal(wide.unchanged,2);assert.deepEqual(wide.changes[0],{old:'o0',new:'n0'});assert.equal(wide.changes.length+(wide.omitted??0),300);
});

test('paragraph counts summarize the whole comparison, however large',()=>{
 const long=(c:string)=>c.repeat(900);
 assert.deepEqual(paragraphCounts(page('A','B','C','D'),page('A','B2','C2','D','New'),false),{unchanged:2,edited:2,added:1});
 assert.deepEqual(paragraphCounts(page('A','B','C','D'),page('B','C','D','A'),false),{unchanged:3,moved:1});
 // A change too large to show is still counted, and an identical body is marked.
 assert.deepEqual(paragraphCounts(page('A',long('q')),page('A',long('r')),false),{unchanged:1,edited:1});
 assert.deepEqual(paragraphCounts(page('Old title','A'),page('New title','A'),true),{unchanged:1,edited:1,sameBody:true});
 assert.deepEqual(paragraphCounts(page('A','B'),page('A'),false),{unchanged:1,removed:1});
 // Asked for, the comparison may pass the proposed page's own length.
 assert.deepEqual(paragraphChanges(page('A','Old line.'),page('A','New line.'),requestedParagraphsLimit,requestedParagraphsLimit),{unchanged:1,changes:[{old:'Old line.',new:'New line.'}]});
});

test('publication review counts changed paragraphs; draft_read shows them when asked',async()=>{
 const {e,m}=setup();
 try{
  const intro=workshopOpening+' The fictional workshop opens at nine.',
    laterIntro=workshopOpening+' The fictional workshop opens at ten.',kept='Tea is served in the east room.';
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  const child=e.draft(w.token,null,workshopMarkdown('Schedule','A fictional schedule.'),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',page(intro,kept,'[[schedule]] lists sessions.')),key());
  e.prepareEdit(w.token,child);
  const first=e.review(w.token,'Seed','Fictional seed.',[],key()) as any;
  // A brand-new page has no published base to compare.
  assert.equal(first.candidate.find((p:any)=>p.id===child).paragraphs,undefined);
  assert.ok(first.candidate.find((p:any)=>p.id===m.index).paragraphs);
  e.publish(w.token,first.token,key());e.tasks.finish(w.token,'success','Seeded.',key());
  const v=worker(e,m.memoir);prepare(e,v.token,m.index);
  e.prepareEdit(v.token,m.index);e.draft(v.token,m.index,markdown('Index',page(laterIntro,kept,'[[schedule]] lists sessions.','Parking is behind the hall.')),key());
  const review=e.review(v.token,'Opening time','Fictional correction.',[],key()) as any;
  const index=review.candidate.find((p:any)=>p.id===m.index);
  assert.deepEqual(index.paragraphs,{unchanged:3,edited:1,added:1});assert.equal(index.changedParagraphs,undefined);
  assert.match(index.markdown,/Tea is served in the east room/);
  assert.match(review.paragraphsNote,/draft_read with diff:true/);
  assert.deepEqual((e.draftReadCompared(v.token,m.index,true) as any).changedParagraphs,{unchanged:3,changes:[{old:intro,new:laterIntro},{new:'Parking is behind the hall.'}]});
  assert.equal((e.draftReadCompared(v.token,m.index) as any).changedParagraphs,undefined);
  const tool=workerTools(e,v.token).find(t=>t.name==='draft_read')!,asked=JSON.parse(((await tool.execute(key(),{page:'index',diff:true})).content[0] as any).text);
  assert.equal(asked.changedParagraphs.changes.length,2);assert.match(asked.markdown,/opens at ten/);
  assert.equal(review.candidate.some((p:any)=>p.id===child),false);
  // An identical page repeated in the same context keeps no diff either.
  const again=e.review(v.token,'Opening time','Fictional correction.',[],key()) as any;
  assert.ok(again.candidate.find((p:any)=>p.id===m.index).unchangedSince);
  assert.equal(again.candidate.find((p:any)=>p.id===m.index).paragraphs,undefined);assert.equal(again.paragraphsNote,undefined);
 }finally{e.close();}
});

test('a stage reviewer receives paragraph counts, the comparison on request, and still reads each page',()=>{
 const {e,m}=setup();
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  // Long enough for automatic reorganization.
  const context='Retained fictional background for the hall. '.repeat(200);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Doors close at six.','Keys stay at the desk.',context)),key());
  e.publish(w.token,e.review(w.token,'Seed','Fictional seed.',[],key()).token,key());e.tasks.finish(w.token,'success','Seeded.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,r=e.tasks.start(task,key(),key());prepare(e,r.token,r.entry);
  for(const required of r.required)prepare(e,r.token,required);
  prepare(e,r.token,m.index);
  e.tasks.scratchpad(r.token,'Reorder the fictional hall rules.',key());e.reorganizationCheck(r.token,checks,key());e.reorganizationProtect(r.token,[m.index],false,key());
  e.prepareEdit(r.token,m.index);e.draft(r.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Keys stay at the desk.','Doors close at six.',context)),key());
  const stage=e.review(r.token,'Reorder','Keys first.',[],key());
  const v=e.tasks.start(stage.reviewers![0],key(),key());prepare(e,v.token,v.entry);
  const packet=e.reviewStage(v.token) as any;
  const proposed=packet.proposed.find((p:any)=>p.id===m.index);
  assert.deepEqual(proposed.paragraphs,{unchanged:4,moved:1});assert.equal(proposed.changedParagraphs,undefined);
  assert.match(packet.paragraphsNote,/review_page with diff:true/);
  assert.ok(packet.reads.some((x:any)=>x.version==='proposed'&&x.id===m.index));
  assert.throws(()=>e.reviewVerdict(v.token,stage.token,true,checks,key()),(x:unknown)=>x instanceof MemoirError&&x.code==='review_pages_unread');
  // The comparison rides on the required whole read; the old version has the page too.
  const read=reviewSequentially(e,v.token,'proposed',m.index,true) as any;
  assert.equal(read.status,'delivered');assert.match(read.markdown,/Keys stay at the desk/);
  assert.equal(read.changedParagraphs.unchanged,4);assert.equal(read.changedParagraphs.changes.length,1);
  assert.ok(['Doors close at six.','Keys stay at the desk.'].includes(read.changedParagraphs.changes[0].moved));
  assert.equal((reviewSequentially(e,v.token,'old',m.index) as any).changedParagraphs,undefined);
 }finally{e.close();}
});

for(const changedNotes of [false,true])test(`a correction round compares the last reviewed version and ${changedNotes?'delivers changed':'omits unchanged'} writer notes (#130, #766)`,()=>{
 const {e,m}=setup();
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);
  const context='Retained fictional background for the hall. '.repeat(200);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Doors close at six.','Keys stay at the desk.',context)),key());
  e.publish(w.token,e.review(w.token,'Seed','Fictional seed.',[],key()).token,key());e.tasks.finish(w.token,'success','Seeded.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,r=e.tasks.start(task,key(),key());prepare(e,r.token,r.entry);
  for(const required of r.required)prepare(e,r.token,required);
  prepare(e,r.token,m.index);
  e.tasks.scratchpad(r.token,'Reorder the fictional hall rules.',key());e.reorganizationCheck(r.token,checks,key());e.reorganizationProtect(r.token,[m.index],false,key());
  e.prepareEdit(r.token,m.index);e.draft(r.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Keys stay at the desk.','Doors close at six.',context)),key());
  const first=e.review(r.token,'Reorder','Keys first.',[],key());
  const v=e.tasks.start(first.reviewers![0],key(),key());prepare(e,v.token,v.entry);
  const initial=e.reviewStage(v.token) as any;
  assert.equal(initial.explanation,undefined);assert.equal(initial.writerNotes,'Keys first.');assert.equal(initial.writerNotesUnchanged,undefined);
  assert.equal(initial.proposed[0].sincePreviousReview,undefined);
  reviewSequentially(e,v.token,'old',m.index);reviewSequentially(e,v.token,'proposed',m.index);
  e.reviewVerdict(v.token,first.token,false,{...checks,preservation:'Doors close at six only on weekdays.'},key());
  if(!changedNotes){
    e.prepareEdit(r.token,m.index);
    e.draft(r.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Keys stay at the desk.','Doors close at six on weekdays.',context)),key());
  }
  const revisedNotes='Keys first; the weekday qualification still needs checking.';
  const second=e.review(r.token,'Reorder',changedNotes?revisedNotes:'Keys first.',[],key());
  assert.deepEqual(second.reviewers,first.reviewers);
  const revised=e.reviewStage(v.token) as any;
  assert.equal(revised.explanation,undefined);assert.equal(revised.writerNotesUnchanged,changedNotes?undefined:true);
  assert.equal(revised.writerNotes,changedNotes?revisedNotes:undefined);
  assert.deepEqual(revised.proposed.find((p:any)=>p.id===m.index).sincePreviousReview,
    changedNotes?'same':{unchanged:4,changes:[{old:'Doors close at six.',new:'Doors close at six on weekdays.'}]});
  // The whole changed page is still required reading. Identical pages in an
  // intact context can reuse the credit from the first round.
  assert.deepEqual(revised.reads.map((x:any)=>[x.version,x.id]),changedNotes?[]:[['proposed',m.index]]);
  reviewSequentially(e,v.token,'proposed',m.index);
  e.reviewVerdict(v.token,second.token,false,{...checks,connections:'Name the desk.'},key());
  e.tasks.finish(v.token,'success','Returned final findings.',key());
  e.prepareEdit(r.token,m.index);e.draft(r.token,m.index,markdown('Index',page(workshopOpening+' Fictional hall rules.','Keys stay at the registration desk.','Doors close at six on weekdays.',context)),key());
  const final=e.review(r.token,'Reorder','Name the desk in the final correction.',[],key());
  assert.deepEqual(final.reviewers,[]);
  assert.ok(final.finalJudgment);
  assert.equal(e.publish(r.token,final.token,key()).status,'published');
 }finally{e.close();}
});

test('a page comparison keeps labeled lines around edits without repeating unchanged list ends',()=>{
 const before=Array.from({length:110},(_,i)=>`- Station ${i}: Tuesday after opening.`);
 for(const i of [0,52,109]){
  const after=before.with(i,`- Station ${i}: Thursday after opening.`),shown=(text:string)=>(i?'…\n':'')+text+(i<109?'\n…':'');
  assert.deepEqual(requestedParagraphChanges(before.join('\n'),after.join('\n')),{unchanged:0,changes:[{old:shown(before[i]),new:shown(after[i])}]});
 }
 const a='North\n- ② 🧭 Open\n- East\n- ② 🧭 Open\nSouth',b=a.replaceAll('Open','Closed');
 assert.deepEqual(requestedParagraphChanges(a,b).changes,[{old:'…\n- ② 🧭 Open\n- East\n- ② 🧭 Open\n…',new:'…\n- ② 🧭 Closed\n- East\n- ② 🧭 Closed\n…'}]);
 assert.deepEqual(paragraphChanges(a,b,8000,8000).changes,[{old:a,new:b}]);
 const huge='x'.repeat(requestedParagraphsLimit);
 assert.deepEqual(requestedParagraphChanges(page(huge,a),page('y'+huge,b)),{unchanged:0,omitted:1,changes:requestedParagraphChanges(a,b).changes});
 assert.deepEqual(requestedParagraphChanges(huge+' first',huge+' last').changes,[{old:'…first',new:'…last'}]);
});

test('a single inserted or deleted line keeps a matching neighbor on both sides',()=>{
 const list=['North','East','West','South'];
 for(const [i,short,long] of [[0,'North\n…','New\nNorth\n…'],[2,'…\nEast\n…','…\nEast\nNew\n…'],[4,'…\nSouth','…\nSouth\nNew']] as const){
  const a=list.join('\n'),b=list.toSpliced(i,0,'New').join('\n');
  assert.deepEqual(requestedParagraphChanges(a,b).changes,[{old:short,new:long}]);
  assert.deepEqual(requestedParagraphChanges(b,a).changes,[{old:long,new:short}]);
 }
});

test('the optional draft and review comparison leaves both full reads and the verdict gate intact',()=>{
 const {e,m,s}=setup();
 try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const before=markdown('Index',page(workshopOpening,'- East: Monday\n- South: Thursday\n- West: Friday')),after=before.replace('South: Thursday','South: Tuesday');
  e.draft(w.token,m.index,before,key());e.publish(w.token,e.review(w.token,'Schedule','Seed days.',[],key()).token,key());e.tasks.finish(w.token,'success','Seeded.',key());
  const ed=commissioned(e,m.memoir,s.token,[m.index]);e.prepareEdit(ed.token,m.index);e.draft(ed.token,m.index,after,key());
  const change={old:'…\n- South: Thursday\n…',new:'…\n- South: Tuesday\n…'};
  const draft=e.draftReadCompared(ed.token,m.index,true);assert.ok("changedParagraphs" in draft);assert.deepEqual(draft.changedParagraphs?.changes,[change]);
  const stage=e.review(ed.token,'Correct schedule','Volunteer days.',[],key()),v=e.tasks.start(stage.reviewers![0],key(),key());
  prepare(e,v.token,v.entry);for(const p of v.required)prepare(e,v.token,p);
  assert.equal(e.reviewStage(v.token).reads.length,2);
  const proposed=reviewSequentially(e,v.token,'proposed',m.index,true);
  assert.equal(proposed.status,'delivered');assert.deepEqual(proposed.changedParagraphs?.changes,[change]);
  assert.match(proposed.markdown,/- East: Monday\n- South: Tuesday\n- West: Friday/);
  assert.throws(()=>e.reviewVerdict(v.token,stage.token,true,checks,key()),(x:unknown)=>x instanceof MemoirError&&x.code==='review_pages_unread');
  const old=reviewSequentially(e,v.token,'old',m.index);
  assert.equal(old.status,'delivered');assert.equal(old.changedParagraphs,undefined);assert.equal(old.markdown.replace('South: Thursday','South: Tuesday'),proposed.markdown);
  e.reviewVerdict(v.token,stage.token,true,checks,key());
 }finally{e.close();}
});
