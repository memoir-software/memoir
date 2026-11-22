import {setupUnit as setup} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoirError} from '../src/store.ts';
import {worker,prepare,markdown as pageMarkdown} from './helpers.ts';
const key=()=>crypto.randomUUID();
// Keep introductory context separate from the exact paragraphs and list lines
// whose concurrent changes determine whether a passage can be rebased.
const introductions:Record<string,string>={
 Index:'This fictional workshop combines the production of ceramic pieces with the preparation of finished work for display. Its shared memoir keeps practical knowledge about those activities together while allowing each subject to develop in its own place. The index provides the common setting and routes to the subjects a reader may need for a particular job. A change to one workshop activity need not alter the others, so the record distinguishes general arrangements from the details of a particular craft. The observations below describe those arrangements and introduce the pages that explain individual activities.',
 Kiln:'The kiln is the part of this fictional workshop where prepared ceramic pieces are fired. Its operation connects the making of a piece with the surface and strength it has when finished, so the workshop keeps an account of firing and care as a distinct subject. This page provides context for reading those observations without treating a single firing as a permanent rule for every material. A useful log distinguishes what was done from what was observed afterwards, and leaves uncertain causes open to investigation. The notes below belong to that continuing account of the kiln and its use in the workshop.',
 Glazes:'Glazes are the surface materials applied to ceramic pieces before firing in this fictional workshop. Their appearance belongs to the finished work, while the account of how they are prepared and used helps explain differences between pieces. The workshop keeps this subject separate from general arrangements because a material observation can matter to later ceramic work without changing the schedule or the way other crafts are practiced. This page gathers that practical context and the observations associated with it. A recorded result describes the particular material and use observed, rather than promising the same result for every future piece.',
 Framing:'Framing concerns how this fictional workshop supports and presents finished work for display. A frame has a practical relationship to the piece it holds, as well as an appearance that a viewer encounters with the work itself. The workshop therefore keeps framing decisions with their purpose instead of treating one material choice as a general rule for every exhibition. This page gathers that context and the known arrangements for making frames. Details can change independently of ceramic production or workshop opening hours; recording them here allows a reader to follow the presentation work without confusing those separate activities.',
 Studio:'The studio is the working area of this fictional workshop where ideas become pieces that can be finished and displayed. Its records connect the practical activities that share that setting while leaving the details of each craft in their own accounts. A reader may arrive to understand one operation or to see how several operations fit into the preparation of a piece. This page introduces those relationships and the routes into the individual subjects. Changes in one activity should remain distinguishable from general studio arrangements, so observations about a particular process do not silently become rules for the whole workshop.'
};
function markdown(title:string,body:string){
 assert.ok(introductions[title],`Missing workshop introduction for ${title}`);
 return pageMarkdown(title,`${introductions[title]}\n\n${body}`);
}
function refusal(f:()=>unknown){try{f();}catch(error){if(error instanceof MemoirError)return {code:error.code,...JSON.parse(error.message)};throw error;}assert.fail('expected a refusal');}
/** A published fictional index whose links end with the given lines, and a
 * child page linked from it. */
function fixture(links:(kiln:string)=>string){
 const f=setup(),{e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const kiln=e.draft(w.token,null,markdown('Kiln','The kiln log records each firing.'),key()).page;
 e.draft(w.token,m.index,markdown('Index',`The workshop opens at nine.\n\nDeliveries arrive on Tuesdays.\n\n${links(kiln)}`),key());
 for(const target of [m.index,kiln])e.prepareEdit(w.token,target);
 e.publish(w.token,e.review(w.token,'Fixture','Create fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
 return {...f,kiln};
}
/** Author one child and its link, then explicitly prepare both edit paths for review. */
function addChild(e:Engine,memoir:string,index:string,title:string,anchor:string,line:(page:string)=>string){
 const w=worker(e,memoir);prepare(e,w.token,index);e.prepareEdit(w.token,index);const read=e.read(w.token,index) as any;
 const page=e.draft(w.token,null,markdown(title,`The workshop's ${title.toLowerCase()} notes.`),key()).page;
 const old=read.markdown.split('\n').find((l:string)=>l.includes(anchor));
 e.draftEdit(w.token,index,read.revision,[{old,new:`${old}\n${line(page)}`}],key());
 for(const target of [index,page])e.prepareEdit(w.token,target);
 return {w,page};
}
const text=(e:Engine,page:string)=>e.store.get(page)!.data.body as string;

test('a draft_edit link insertion is rebased onto a concurrently changed hub at the next review (#463)',()=>{
 const {e,m}=fixture(kiln=>`[[${kiln}]] explains kiln care.`);try{
  const glazes=addChild(e,m.memoir,m.index,'Glazes','kiln care',p=>`\n[[${p}]] covers glazes.`);
  const framing=addChild(e,m.memoir,m.index,'Framing','kiln care',p=>`\n[[${p}]] covers framing.`);
  const review=e.review(framing.w.token,'Add framing','New child.',[],key());
  e.publish(glazes.w.token,e.review(glazes.w.token,'Add glazes','New child.',[],key()).token,key());
  const r=refusal(()=>e.publish(framing.w.token,review.token,key()));
  assert.equal(r.code,'stale_review');
  assert.deepEqual(r.draftsToReconcile.map((d:any)=>[d.page,d.rebasable]),[[m.index,true]]);
  // One recovery, from the draft's actual state: no rewrite rule beside it (#809).
  assert.equal(r.rebase,undefined);assert.match(r.message,/publication_review re-applies your draft_edit passages to them\./);assert.doesNotMatch(r.message,/Rewrite/);
  // The draft was read here at its revision: only the current hub needs reading.
  assert.ok(!r.next.some((n:any)=>n.operation==='draft_read'));
  assert.ok(r.next.some((n:any)=>n.operation==='read'&&n.arguments.page===m.index));
  prepare(e,framing.w.token,m.index);for(const target of [m.index,framing.page])e.prepareEdit(framing.w.token,target);
  const fresh=e.review(framing.w.token,'Add framing','Rebased onto the glazes link.',[],key());
  assert.deepEqual(fresh.rebased!.pages,[{page:m.index,title:'Index'}]);
  const rebasedHub=fresh.candidate.find(p=>p.id===m.index)!;
  assert.match(rebasedHub.markdown!,/kiln care\.\n\n\[\[framing\]\] covers framing\.\n\n\[\[glazes\]\] covers glazes\./);
  // The review delivers the rebased draft's revision, as draft_read would, so
  // the next edit names it without another read (#809).
  e.draftEdit(framing.w.token,m.index,rebasedHub.revision!,[{old:'covers framing.',new:'covers framing in oak.'}],key());
  assert.equal(e.publish(framing.w.token,e.review(framing.w.token,'Add framing','Rebased and refined.',[],key()).token,key()).status,'published');
  assert.match(text(e,m.index),/covers framing in oak[\s\S]*covers glazes/);
 }finally{e.close();}
});

test('whole list lines are rebased into a changed list; the rebased draft is reviewed before it publishes (#463)',()=>{
 const {e,m}=fixture(kiln=>`Workshop pages:\n\n- [[${kiln}]] explains kiln care.`);try{
  const glazes=addChild(e,m.memoir,m.index,'Glazes','kiln care',p=>`- [[${p}]] covers glazes.`);
  const framing=addChild(e,m.memoir,m.index,'Framing','kiln care',p=>`- [[${p}]] covers framing.`);
  const baseline=e.page(m.index).revision;
  e.publish(glazes.w.token,e.review(glazes.w.token,'Add glazes','New child.',[],key()).token,key());
  // Without the current hub read, the review refuses and names the rebasable draft.
  const unread=refusal(()=>e.review(framing.w.token,'Add framing','Stale.',[],key()));
  assert.equal(unread.code,'draft_base_changed');assert.equal(unread.draftsToReconcile[0].rebasable,true);
  assert.deepEqual(unread.next,[{operation:'read',arguments:{page:m.index,changesSince:baseline}},{operation:'publication_review'}]);
  assert.match(unread.message,/After the reads in next, publication_review re-applies/);
  prepare(e,framing.w.token,m.index);for(const target of [m.index,framing.page])e.prepareEdit(framing.w.token,target);
  const fresh=e.review(framing.w.token,'Add framing','Rebased.',[],key());
  assert.match(fresh.candidate.find(p=>p.id===m.index)!.markdown!,/- \[\[kiln\]\] explains kiln care\.\n- \[\[framing\]\] covers framing\.\n- \[\[glazes\]\] covers glazes\./);
  assert.equal(e.publish(framing.w.token,fresh.token,key()).status,'published');
 }finally{e.close();}
});

test('a passage in a paragraph changed concurrently, or a draft rewritten whole, is never rebased (#463)',()=>{
 const {e,m}=fixture(kiln=>`[[${kiln}]] explains kiln care.`);try{
  const prose=worker(e,m.memoir),read=e.read(prose.token,m.index) as any;e.prepareEdit(prose.token,m.index);
  e.draftEdit(prose.token,m.index,read.revision,[{old:'opens at nine.',new:'opens at nine on weekdays.'}],key());
  const whole=worker(e,m.memoir),wholeRead=e.read(whole.token,m.index) as any;e.prepareEdit(whole.token,m.index);
  e.draftEdit(whole.token,m.index,wholeRead.revision,[{old:'Tuesdays.',new:'Tuesdays and Fridays.'}],key());
  e.draft(whole.token,m.index,(e.draftRead(whole.token,m.index) as any).markdown.replace('Fridays','Saturdays'),key());
  // A mid-line passage whose own paragraph is unchanged is still rebased.
  const elsewhere=worker(e,m.memoir),elsewhereRead=e.read(elsewhere.token,m.index) as any;e.prepareEdit(elsewhere.token,m.index);
  e.draftEdit(elsewhere.token,m.index,elsewhereRead.revision,[{old:'explains kiln care.',new:'explains kiln care and glazing.'}],key());
  const other=worker(e,m.memoir),current=e.read(other.token,m.index) as any;e.prepareEdit(other.token,m.index);
  e.draftEdit(other.token,m.index,current.revision,[{old:'opens at nine.',new:'opens at nine. Visitors sign in.'}],key());
  e.publish(other.token,e.review(other.token,'Visitors','Sign-in added.',[],key()).token,key());
  for(const w of [prose,whole]){
   prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
   const r=refusal(()=>e.review(w.token,'Edit','Stale.',[],key()));
   assert.equal(r.code,'draft_base_changed');assert.equal(r.draftsToReconcile[0].rebasable,undefined);
   // Both reads are held, so the recovery is the rewrite alone.
   assert.equal(r.next,undefined);assert.match(r.message,/^draftsToReconcile names .* Rewrite each on its current page with draft_write, or draft_revert it/);
  }
  assert.doesNotMatch((e.draftRead(prose.token,m.index) as any).markdown,/Visitors/);
  prepare(e,elsewhere.token,m.index);e.prepareEdit(elsewhere.token,m.index);
  const rebased=e.review(elsewhere.token,'Glazing','Rebased.',[],key());
  assert.match(rebased.candidate[0].markdown!,/Visitors sign in[\s\S]*kiln care and glazing/);
 }finally{e.close();}
});

test('a rebasable hub draft whose ancestor changed after its reads names that read in next (#809)',()=>{
 const f=setup(),{e,m}=f;try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const hub=e.draft(w.token,null,markdown('Studio','The studio pages follow.\n\n- Studio notes start here.'),key()).page;
  e.draft(w.token,m.index,markdown('Index',`The workshop opens at nine.\n\n[[${hub}]] gathers studio work.`),key());
  for(const target of [m.index,hub])e.prepareEdit(w.token,target);
  e.publish(w.token,e.review(w.token,'Fixture','Create fictional pages.',[],key()).token,key());e.tasks.finish(w.token,'success','Fixture ready.',key());
  const framing=addChild(e,m.memoir,hub,'Framing','Studio notes',p=>`- [[${p}]] covers framing.`);
  const glazes=addChild(e,m.memoir,hub,'Glazes','Studio notes',p=>`- [[${p}]] covers glazes.`);
  e.publish(glazes.w.token,e.review(glazes.w.token,'Add glazes','New child.',[],key()).token,key());
  // The writer reads the current hub; then the hub's parent changes.
  prepare(e,framing.w.token,hub);for(const target of [hub,framing.page])e.prepareEdit(framing.w.token,target);
  const baseline=e.page(m.index).revision;
  const other=worker(e,m.memoir);prepare(e,other.token,m.index);e.prepareEdit(other.token,m.index);
  e.draftEdit(other.token,m.index,(e.read(other.token,m.index) as any).revision,[{old:'opens at nine.',new:'opens at nine on weekdays.'}],key());
  e.publish(other.token,e.review(other.token,'Hours','Weekday hours.',[],key()).token,key());
  const r=refusal(()=>e.review(framing.w.token,'Add framing','Stale hub.',[],key()));
  assert.equal(r.code,'draft_base_changed');assert.equal(r.draftsToReconcile[0].rebasable,true);
  // The unmet precondition is the changed ancestor, not the hub or the draft.
  assert.deepEqual(r.next,[{operation:'read',arguments:{page:m.index,changesSince:baseline}},{operation:'publication_review'}]);
  prepare(e,framing.w.token,m.index);for(const target of [hub,framing.page])e.prepareEdit(framing.w.token,target);
  const fresh=e.review(framing.w.token,'Add framing','Rebased.',[],key());
  assert.deepEqual(fresh.rebased!.pages,[{page:hub,title:'Studio'}]);
  assert.equal(e.publish(framing.w.token,fresh.token,key()).status,'published');
  assert.match(text(e,hub),/covers framing[\s\S]*covers glazes|covers glazes[\s\S]*covers framing/);
 }finally{e.close();}
});

test('a handed-off passage draft needs fresh published and draft reads before its reviewed merge can publish',()=>{
 const {e,m}=fixture(kiln=>`[[${kiln}]] explains kiln care.`);try{
  const framing=addChild(e,m.memoir,m.index,'Framing','kiln care',p=>`\n[[${p}]] covers framing.`);
  const glazes=addChild(e,m.memoir,m.index,'Glazes','kiln care',p=>`\n[[${p}]] covers glazes.`);
  const held=e.draftRead(framing.w.token,m.index) as any;
  const beforeHandoff=text(e,m.index),publicationsBeforeHandoff=e.store.list('publication').length;
  e.tasks.handoff(framing.w.token,'Continue the framing addition after checking current workshop context.',key());
  assert.equal(text(e,m.index),beforeHandoff);
  assert.equal(e.store.list('publication').length,publicationsBeforeHandoff);
  e.publish(glazes.w.token,e.review(glazes.w.token,'Add glazes','New child.',[],key()).token,key());
  const current=text(e,m.index),publications=e.store.list('publication').length;
  const next=e.tasks.start(framing.w.task,key(),key());
  prepare(e,next.token,next.entry);for(const p of next.required)prepare(e,next.token,p);
  const unread=refusal(()=>e.review(next.token,'Add framing','Continue the retained draft.',[],key()));
  assert.equal(unread.code,'draft_base_changed');
  assert.equal(unread.draftsToReconcile[0].rebasable,true);
  assert.deepEqual(unread.next,[
   {operation:'read',arguments:{page:m.index}},
   {operation:'draft_read',arguments:{page:m.index}},
   {operation:'publication_review'}
  ]);
  prepare(e,next.token,m.index);
  const draftUnread=refusal(()=>e.review(next.token,'Add framing','Current page read, draft still unread.',[],key()));
  assert.equal(draftUnread.code,'draft_base_changed');
  assert.deepEqual(draftUnread.next,[{operation:'draft_read',arguments:{page:m.index}},{operation:'publication_review'}]);
  const retained=e.draftRead(next.token,m.index) as any;
  assert.equal(retained.revision,held.revision);assert.equal(retained.markdown,held.markdown);
  assert.equal(text(e,m.index),current);assert.equal(e.store.list('publication').length,publications);
  for(const page of [m.index,framing.page])e.prepareEdit(next.token,page);
  const reviewed=e.review(next.token,'Add framing','Preserve the new glazes route alongside framing.',[],key());
  assert.deepEqual(reviewed.rebased!.pages,[{page:m.index,title:'Index'}]);
  const merged=reviewed.candidate.find(p=>p.id===m.index)!;
  assert.notEqual(merged.revision,held.revision);
  assert.match(merged.markdown!,/kiln care\.\n\n\[\[framing\]\] covers framing\.\n\n\[\[glazes\]\] covers glazes\./);
  assert.equal(text(e,m.index),current);assert.equal(e.store.list('publication').length,publications);
  assert.equal(e.publish(next.token,reviewed.token,key()).status,'published');
  assert.equal(e.store.get(m.index)!.data.revision,merged.revision);
  assert.equal((e.read(next.token,m.index) as any).markdown,merged.markdown);
  assert.equal(e.store.list('publication').length,publications+1);
 }finally{e.close();}
});
