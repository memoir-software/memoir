/** A stage reviewer's reads: review_stage lists every review_page call the
 * context still owes, in an order in which none is withheld; the withheld
 * answer and the verdict's refusal say the same thing by the same rule.
 * Reading credit itself is unchanged. Native fictional trees only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine} from '../src/engine/core.ts';
import {digest} from '../src/store.ts';
import {proseLength} from '../src/pages.ts';
import {STAGE_PAGE_UNAVAILABLE} from '../src/refusals.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {workerTools} from '../src/runner.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {setupUnit,prepare,worker,start,markdown,key,checks,followReads,prepareDrafts} from './snapshot-fixture.ts';

type Version='old'|'proposed';
type Call=[Version,string,string];
const account=(title:string)=>`The ${title} account introduces one part of a fictional workshop record and says what a reader should expect from the pages below it. A reader follows this part of the record to understand the scope of the account before interpreting the more specific information below. The account distinguishes an observed condition from permission for future use: a check made on one occasion cannot establish that equipment remains suitable under different conditions. Unrecorded details remain unknown, and a planned check is not a completed check.`;
const chain:[string,string][]=[['Sessions','Index'],['Autumn','Sessions'],['Bench','Autumn'],['Inspection','Bench'],['Lamp','Inspection']];
const branches:[string,string][]=[['Tools','Index'],['Wrench','Tools'],['Lamps','Index'],['Lamp','Lamps']];
const intent=['Clarify the account','Keep the recorded observation within its original scope.'] as const;

/** A published tree of [title,parent] rows under the memoir's index. */
function build(tree:[string,string][]){
 const f=setupUnit(),{e,m}=f,seed=worker(e,m.memoir),ids:Record<string,string>={Index:m.index};
 prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 const children=(t:string)=>tree.filter(([,p])=>p===t).map(([c])=>c);
 const make=(t:string)=>{for(const c of children(t))make(c);
  const body=account(t)+children(t).map(c=>`\n\n[[${ids[c]}]] supplies the ${c} detail.`).join('');
  if(t==='Index')e.draft(seed.token,m.index,markdown('Index',body),key());else ids[t]=e.draft(seed.token,null,markdown(t,body),key()).page;};
 make('Index');
 for(const t of Object.keys(ids))e.prepareEdit(seed.token,ids[t]);
 e.publish(seed.token,e.review(seed.token,'Retain the workshop account','Keep each scope on its own canonical path.',[],key()).token,key());
 e.tasks.finish(seed.token,'success','Saved the fictional tree.',key());
 const title=(id:string)=>Object.keys(ids).find(t=>ids[t]===id)!;
 return {...f,ids,title,calls:(reads:{version:Version;id:string}[])=>reads.map(x=>`${x.version} ${title(x.id)}`)};
}
function editor(e:Engine,memoir:string){
 const w=start(e,fixtureEditor(e,memoir,'Clarify the fictional observation.').task);
 e.tasks.scratchpad(w.token,'Preserve the observation and its contextual qualifications.',key());e.reorganizationCheck(w.token,checks,key());
 return w;
}
/** Draft a clarification on each page, in this order: the stage's own order. */
function change(e:Engine,token:string,pages:string[],structural:boolean,note='This clarification preserves the limits of the recorded check.'){
 for(const p of pages){prepare(e,token,p);e.prepareEdit(token,p);}
 if(structural)e.reorganizationProtect(token,pages,false,key());
 for(const p of pages){const page=e.page(p);e.draft(token,p,markdown(page.title,page.body+'\n\n'+note),key());}
 for(const p of pages)e.prepareEdit(token,p);
}
/** Publish a This page rule on one page, so a scribe's edit of it gets a rules review. */
function rule(e:Engine,memoir:string,page:string,thisPage='Preserve the distinction between an observation and permission for future use.'){
 const p=editor(e,memoir);prepare(e,p.token,page);e.prepareEdit(p.token,page);e.reorganizationProtect(p.token,[page],false,key());
 e.draft(p.token,page,ruleDocument({thisPage,everythingBelow:''}),key(),'editorial-rules');
 e.prepareEdit(p.token,page);const r=e.review(p.token,'State the observation rule','Apply a local preservation rule.',[],key()),v=start(e,r.reviewers![0]);
 followReads(e,v.token);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the fictional rule.',key());
 e.publish(p.token,r.token,key());e.tasks.inspectResult(p.token,v.task);e.tasks.finish(p.token,'success','Published the local rule.',key());
}
/** A stage over `changed` titles, in that draft order, and its started reviewer. */
function stage(tree:[string,string][],changed:string[],scope:'structural'|'rules'='structural'){
 const f=build(tree),{e,m,ids}=f;
 if(scope==='rules')rule(e,m.memoir,ids[changed.at(-1)!]);
 const w=scope==='rules'?worker(e,m.memoir):editor(e,m.memoir);change(e,w.token,changed.map(t=>ids[t]),scope==='structural');
 const r=e.review(w.token,...intent,[],key()),v=start(e,r.reviewers![0]);
 return {...f,w,r,v};
}
const refusal=(run:()=>unknown)=>{try{run();}catch(error){const {code,message}=error as {code:string;message:string};try{return {code,...JSON.parse(message)};}catch{return {code,message};}}assert.fail('The call was not refused.');};
/** One call; a withheld answer is recovered through nextRead alone. */
function read(f:ReturnType<typeof build>,token:string,version:Version,page:string,trace:Call[]=[]):any{
 for(;;){const result=f.e.reviewPage(token,version,page) as any;trace.push([version,f.title(page),result.status]);
  if(result.status!=='withheld')return result;read(f,token,version,result.missing[0].id,trace);}
}
/** This context's review credit as [version, title] rows, and its ordinary reads as ['read', title]. */
function credits(f:ReturnType<typeof build>,session:string,review:string){
 return (f.e.store.db.prepare('SELECT session,page,revision FROM credits WHERE session=? OR session GLOB ? ORDER BY session,page').all(session,`${session}:${review}:*`) as {session:string;page:string;revision:string}[])
  .filter(c=>f.title(c.page)).map(c=>`${c.session===session?'read':c.session.slice(c.session.lastIndexOf(':')+1)} ${f.title(c.page)}`).sort();
}
const removed=['firstReads','readingRequired','preparationRequired','preparationNote'];

for(const scope of ['structural','rules'] as const)test(`${scope} review: reads is the whole route, each call once, and following it leaves nothing unread`,()=>{
 const f=stage(chain,['Lamp'],scope),{e,v,r,ids,w}=f;try{
  const packet=e.reviewStage(v.token);assert.equal(packet.reviewScope,scope);
  for(const field of removed)assert.equal(field in packet,false,field);
  assert.deepEqual(f.calls(packet.reads),['old Index','old Sessions','old Autumn','old Bench','old Inspection','old Lamp','proposed Lamp']);
  // Each entry says why it is owed, with the size to plan by; a shared ancestor is listed once.
  assert.deepEqual(packet.reads[0],{version:'old',id:ids.Index,page:'index',title:'Index',proseCharacters:proseLength(e.page(ids.Index).body),because:{relation:'parent',of:'sessions',ofTitle:'Sessions'}});
  assert.deepEqual(packet.reads.slice(-2).map(x=>x.because),[{relation:'comparison'},{relation:'comparison'}]);
  // Before the reads, the verdict's refusal carries the same list.
  const early=refusal(()=>e.reviewVerdict(v.token,r.token,true,checks,key()));
  assert.equal(early.code,'review_pages_unread');assert.equal('unread' in early,false);
  assert.deepEqual(early.reads,e.reviewStage(v.token).reads);assert.deepEqual(early.nextRead,{operation:'review_page',arguments:{version:'old',page:early.reads[0].page}});
  // No call is withheld, each delivers a body, and after any prefix review_stage lists the rest.
  assert.equal(followReads(e,v.token).length,7);
  assert.deepEqual(e.reviewStage(v.token).reads,[]);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
  e.tasks.finish(v.token,'success','Compared both fictional stage versions.',key());
  assert.equal(e.publish(w.token,r.token,key()).status,'published');
 }finally{e.close();}
});

test('a changed parent and its deeper changed child: the proposed parent is listed before the child, whatever the stage order',()=>{
 const f=stage(chain,['Lamp','Autumn']),{e,v,r,ids}=f;try{
  const packet=e.reviewStage(v.token);
  assert.deepEqual(packet.proposed.map(p=>f.title(p.id)),['Lamp','Autumn'],'The stage lists the child first.');
  assert.deepEqual(f.calls(packet.reads),['old Index','old Sessions','old Autumn','old Bench','old Inspection','old Lamp','proposed Autumn','proposed Lamp']);
  assert.deepEqual(packet.reads.map(x=>x.because.relation),['parent','parent','comparison','parent','parent','comparison','comparison','comparison']);
  // Eight calls for eight bodies: the unchanged ancestors are credited in the proposed version without a call.
  const results=followReads(e,v.token);assert.equal(results.length,8);
  assert.deepEqual(results.at(-1)!.creditedPreparation?.map(p=>f.title(p.id)),['Bench','Inspection']);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
  assert.equal(ids.Autumn,packet.reads[6].id);
 }finally{e.close();}
});

test('a rules review lists a changed parent that is not compared, with the page it prepares',()=>{
 const f=stage(chain,['Autumn','Lamp'],'rules'),{e,v,r,ids}=f;try{
  const packet=e.reviewStage(v.token);assert.deepEqual(packet.proposed.map(p=>p.id),[ids.Lamp]);
  assert.deepEqual(f.calls(packet.reads),['old Index','old Sessions','old Autumn','old Bench','old Inspection','old Lamp','proposed Autumn','proposed Lamp']);
  assert.deepEqual(packet.reads[6].because,{relation:'parent',of:'bench',ofTitle:'Bench'});
  assert.equal(followReads(e,v.token).length,8);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('two comparison pages in different branches: each is listed after its own parents, old then proposed',()=>{
 const f=stage(branches,['Wrench','Lamp']),{e,v,r}=f;try{
  assert.deepEqual(f.calls(e.reviewStage(v.token).reads),['old Index','old Tools','old Wrench','proposed Wrench','old Lamps','old Lamp','proposed Lamp']);
  assert.equal(followReads(e,v.token).length,7);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('the verdict refusal lists the reads that remain, and its nextRead is delivered, not withheld',()=>{
 const f=stage(branches,['Wrench','Lamp']),{e,v,r,ids}=f;try{
  for(const {version,page} of e.reviewStage(v.token).reads.slice(0,4))assert.equal(e.reviewPage(v.token,version,page).status,'delivered');
  const refused=refusal(()=>e.reviewVerdict(v.token,r.token,true,checks,key()));assert.equal(refused.code,'review_pages_unread');
  assert.deepEqual(f.calls(refused.reads),['old Lamps','old Lamp','proposed Lamp']);
  assert.deepEqual(refused.reads[0].because,{relation:'parent',of:'lamp',ofTitle:'Lamp'});
  assert.deepEqual(refused.nextRead.arguments,{version:'old',page:'lamps'});
  assert.equal(e.reviewPage(v.token,refused.nextRead.arguments.version,refused.nextRead.arguments.page).status,'delivered');
  // A refused approval credits nothing: the list is what it was, less the call just made.
  assert.deepEqual(f.calls(e.reviewStage(v.token).reads),['old Lamp','proposed Lamp']);
  // A rejection needs no reading.
  assert.equal(e.reviewVerdict(v.token,r.token,false,checks,key()).status,'waiting_revision');
 }finally{e.close();}
});

test('a second round lists only what changed; a fresh context after a handoff is owed everything again',()=>{
 const f=stage(branches,['Wrench','Lamp']),{e,v,r,w,ids}=f;try{
  const first=e.reviewStage(v.token).reads;followReads(e,v.token);e.reviewVerdict(v.token,r.token,false,checks,key());
  for(const p of [ids.Wrench,ids.Lamp]){const draft=e.draftRead(w.token,p) as {markdown:string};e.draft(w.token,p,draft.markdown+'\n\nA correction keeps the season of the check explicit.',key());}
  change(e,w.token,[ids.Tools,ids.Lamps],true,'A correction names the season on the parent as well.');
  for(const p of [ids.Wrench,ids.Lamp])e.prepareEdit(w.token,p);
  const second=e.review(w.token,...intent,[],key()),packet=e.reviewStage(v.token);assert.equal(packet.reviewRound,2);
  // Every old page was read in round one, and Tools and Lamps as parents: only the four corrected texts are owed.
  assert.deepEqual(f.calls(packet.reads),['proposed Tools','proposed Wrench','proposed Lamps','proposed Lamp']);
  assert.equal(followReads(e,v.token).length,4);
  e.tasks.handoff(v.token,'Continue the same review; prepare independently in the new context.',key());
  const fresh=start(e,v.task);assert.notEqual(fresh.session,v.session);
  assert.deepEqual(f.calls(first),['old Index','old Tools','old Wrench','proposed Wrench','old Lamps','old Lamp','proposed Lamp']);
  assert.deepEqual(f.calls(e.reviewStage(fresh.token).reads),['old Index','old Tools','old Wrench','proposed Tools','proposed Wrench','old Lamps','old Lamp','proposed Lamps','proposed Lamp']);
  assert.equal(refusal(()=>e.reviewVerdict(fresh.token,second.token,true,checks,key())).code,'review_pages_unread');
  assert.equal(followReads(e,fresh.token).length,9);
  assert.equal(e.reviewVerdict(fresh.token,second.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('a dependency recheck lists the one changed ancestor: what it prepares was delivered and is credited without a call',()=>{
 const f=stage(branches,['Wrench','Lamp']),{e,m,v,r,w,ids}=f;try{
  followReads(e,v.token);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Compared both versions.',key());
  const other=worker(e,m.memoir);change(e,other.token,[ids.Index],false,'Another writer adds an unrelated status line.');
  e.publish(other.token,e.review(other.token,'Add a status line','An unrelated note.',[],key()).token,key());e.tasks.finish(other.token,'success','Saved the note.',key());
  prepare(e,w.token,ids.Index);for(const p of [ids.Wrench,ids.Lamp])e.prepareEdit(w.token,p);
  const next=e.review(w.token,...intent,[],key());assert.deepEqual(next.reviewers,r.reviewers);
  const packet=e.reviewStage(v.token);assert.ok(packet.dependencyDelta);
  assert.deepEqual(f.calls(packet.reads),['old Index']);
  assert.deepEqual(packet.reads[0].because,{relation:'parent',of:'tools',ofTitle:'Tools'});
  assert.equal(followReads(e,v.token).length,1);
  assert.equal(e.reviewVerdict(v.token,next.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('target-first reading still withholds an unchanged ancestor behind changed proposed preparation, and names only the call it needs',()=>{
 const f=stage(chain,['Autumn','Lamp']),{e,v,r,ids}=f,trace:Call[]=[];try{
  read(f,v.token,'old',ids.Lamp,trace);
  assert.deepEqual(f.calls(e.reviewStage(v.token).reads),['proposed Autumn','proposed Lamp']);
  const blocked=e.reviewPage(v.token,'proposed',ids.Lamp);assert.equal(blocked.status,'withheld');
  if(blocked.status!=='withheld')assert.fail('Changed preparation must block.');
  assert.deepEqual(blocked.creditedPreparation?.map(p=>f.title(p.id)),['Index','Sessions']);
  // Bench and Inspection were delivered whole as old pages: the retry credits them, so they are not missing.
  assert.deepEqual(blocked.missing.map(p=>p.id),[ids.Autumn]);
  assert.equal(blocked.nextRead.arguments.page,'autumn');
  const autumn=read(f,v.token,'proposed',ids.Autumn).proseCharacters as number;
  const result=e.reviewPage(v.token,'proposed',ids.Lamp);assert.equal(result.status,'delivered');
  assert.deepEqual(blocked.remainingDelivery,{pages:2,proseCharacters:autumn+result.proseCharacters});
  if(result.status==='delivered')assert.deepEqual(result.creditedPreparation?.map(p=>f.title(p.id)),['Bench','Inspection']);
  assert.deepEqual(e.reviewStage(v.token).reads,[]);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('a fresh reviewer context must receive its own deep preparation',()=>{
 const f=stage(chain,['Lamp']),{e,v,r,ids}=f;try{
  read(f,v.token,'old',ids.Lamp);read(f,v.token,'proposed',ids.Lamp);
  e.tasks.handoff(v.token,'Continue the same review; prepare independently in the new context.',key());
  const fresh=start(e,v.task);assert.notEqual(fresh.session,v.session);e.reviewStage(fresh.token);
  const result=e.reviewPage(fresh.token,'proposed',ids.Lamp);assert.equal(result.status,'withheld');
  if(result.status!=='withheld')assert.fail('Earlier context delivery supplies no fresh reading credit.');
  assert.deepEqual(result.missing.map(p=>f.title(p.id)),['Index','Sessions','Autumn','Bench','Inspection']);assert.equal('creditedPreparation' in result,false);
  assert.equal(refusal(()=>e.reviewVerdict(fresh.token,r.token,true,checks,key())).code,'review_pages_unread');
 }finally{e.close();}
});

// Reading credit is what it was before the list existed: the same rows after
// the same calls, in the listed order and in any other.
const listed:[Version,string][]=[['old','Index'],['old','Sessions'],['old','Autumn'],['old','Bench'],['old','Inspection'],['old','Lamp'],['proposed','Autumn'],['proposed','Lamp']];
const every=(version:Version)=>['Autumn','Bench','Index','Inspection','Lamp','Sessions'].map(title=>`${version} ${title}`);
const orders:Record<string,{calls:(f:ReturnType<typeof build>,token:string)=>void;statuses:string;before:string[]}>={
 'the listed order':{calls:(f,token)=>{for(const [version,title] of listed)f.e.reviewPage(token,version,f.ids[title]);},
  statuses:'delivered '.repeat(8).trim(),before:[...every('old'),...every('proposed')]},
 'every old page, then every proposed page, in the stage order':{calls:(f,token)=>{for(const version of ['old','proposed'] as const)for(const title of ['Lamp','Autumn'])read(f,token,version,f.ids[title]);},
  statuses:'',before:[...every('old'),...every('proposed')]},
 'targets first, proposed before old':{calls:(f,token)=>{for(const version of ['proposed','old'] as const)for(const title of ['Lamp','Autumn'])read(f,token,version,f.ids[title]);},
  statuses:'',before:[...every('old'),...every('proposed')]},
 'ordinary reads of the published path first':{calls:(f,token)=>{prepare(f.e,token,f.ids.Lamp);for(const title of ['Autumn','Lamp'])read(f,token,'proposed',f.ids[title]);},
  statuses:'',before:[...every('proposed'),...['Autumn','Bench','Index','Inspection','Lamp','Sessions'].map(title=>`read ${title}`)]},
};
for(const [order,expected] of Object.entries(orders))test(`reading credit is unchanged: ${order}`,()=>{
 const f=stage(chain,['Lamp','Autumn']),{e,v,r}=f;try{
  e.reviewStage(v.token);const from=e.store.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events').get()!.seq as number;
  expected.calls(f,v.token);
  if(expected.statuses)assert.equal(e.store.db.prepare("SELECT data FROM events WHERE type='review_page_delivered' AND seq>? ORDER BY seq").all(from).map(x=>JSON.parse(String(x.data)).status).join(' '),expected.statuses);
  assert.deepEqual(credits(f,v.session,r.token),[...expected.before].sort());
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
  assert.deepEqual(credits(f,v.session,r.token),[...new Set([...expected.before,...every('old'),...every('proposed')])].sort());
 }finally{e.close();}
});

/** The reviewer of the stage a structural writer drafted on a published tree. */
function drafted(tree:[string,string][],draft:(f:ReturnType<typeof build>,token:string)=>void,summary:readonly [string,string]=intent){
 const f=build(tree),{e,m}=f,w=editor(e,m.memoir);draft(f,w.token);
 const r=e.review(w.token,...summary,[],key()),v=start(e,r.reviewers![0]);
 return {...f,w,r,v};
}
const protect=(e:Engine,token:string,pages:string[])=>{for(const p of pages){prepare(e,token,p);e.prepareEdit(token,p);}e.reorganizationProtect(token,pages,false,key());for(const p of pages)e.prepareEdit(token,p);};
const link=(id:string,title:string)=>`\n\n[[${id}]] supplies the ${title} detail.`;
/** Follow reads strictly, then approve: nothing is withheld and nothing is left unread. */
function approve(f:ReturnType<typeof drafted>,calls:string[]){
 const {e,v,r}=f,packet=e.reviewStage(v.token);
 assert.deepEqual(f.calls(packet.reads),calls);
 assert.equal(followReads(e,v.token).length,calls.length);assert.deepEqual(e.reviewStage(v.token).reads,[]);
 assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 return packet;
}

/** A new page under an existing parent, which now introduces it. */
const added=()=>drafted(branches,({e,ids},token)=>{
 protect(e,token,[ids.Tools]);ids.Note=e.draft(token,null,markdown('Note',account('Note')),key()).page;
 e.draft(token,ids.Tools,markdown('Tools',e.page(ids.Tools).body+link(ids.Note,'Note')),key());prepareDrafts(e,token);
});
/** A new page under a new parent, which the index now introduces. */
const nested=()=>drafted(branches,({e,m,ids},token)=>{
 protect(e,token,[m.index]);ids.Note=e.draft(token,null,markdown('Note',account('Note')),key()).page;
 ids.Shelf=e.draft(token,null,markdown('Shelf',account('Shelf')+link(ids.Note,'Note')),key()).page;
 e.draft(token,m.index,markdown('Index',e.page(m.index).body+link(ids.Shelf,'Shelf')),key());prepareDrafts(e,token);
});
/** Lamp is retired and its account kept in its parent. */
const retiring=()=>drafted(branches,({e,ids},token)=>{
 protect(e,token,[ids.Lamps,ids.Lamp]);
 e.draft(token,ids.Lamps,markdown('Lamps',account('Lamps')+'\n\n'+account('Lamp')),key());
 e.prepareEdit(token,ids.Lamp);e.retirePage(token,ids.Lamp,key());for(const p of [ids.Lamps,ids.Lamp])e.prepareEdit(token,p);
});
/** Lamp moves from Lamps to Tools. */
const moving=()=>drafted(branches,({e,ids},token)=>{
 for(const p of [ids.Lamps,ids.Tools,ids.Lamp,ids.Wrench]){prepare(e,token,p);e.prepareEdit(token,p);}
 e.reorganizationProtect(token,[ids.Lamps,ids.Tools,ids.Lamp],false,key());
 e.prepareEdit(token,ids.Lamps);e.draft(token,ids.Lamps,markdown('Lamps',account('Lamps')+'\n\nThe lamp detail now sits with the tools.'),key());
 e.prepareEdit(token,ids.Tools);e.draft(token,ids.Tools,markdown('Tools',e.page(ids.Tools).body+link(ids.Lamp,'Lamp')),key());
 prepareDrafts(e,token);for(const p of [ids.Lamps,ids.Tools,ids.Lamp])e.prepareEdit(token,p);
});
/** Travel is renamed: Index and Other keep their revision, and their links read otherwise. */
const renamed=()=>drafted([['Travel','Index'],['Other','Index']],({e,m,ids},token)=>{
 const add=worker(e,m.memoir);prepare(e,add.token,ids.Other);e.prepareEdit(add.token,ids.Other);
 e.draft(add.token,ids.Other,markdown('Other',e.page(ids.Other).body+'\n\n→ [[travel]] explains bookings.'),key());e.prepareEdit(add.token,ids.Other);
 e.publish(add.token,e.review(add.token,'Point to travel','Add a route.',[],key()).token,key());e.tasks.finish(add.token,'success','Saved the route.',key());
 const pages=[ids.Index,ids.Travel,ids.Other];protect(e,token,pages);e.renamePage(token,ids.Travel,'Journeys',key());
 for(const p of pages){e.draftRead(token,p);e.prepareEdit(token,p);}
},['Rename travel','The subject is better described as journeys.']);

test('a new page under an existing parent: the parent is listed old then proposed, before the page it now introduces',()=>{
 const f=added();try{
  const packet=approve(f,['proposed Index','old Tools','proposed Tools','proposed Note']);
  assert.deepEqual(packet.old.map(p=>f.title(p.id)),['Tools']);
  assert.deepEqual(packet.reads.map(x=>x.because.relation),['parent','comparison','comparison','comparison']);
 }finally{f.e.close();}
});

test('a new page under a new parent: each changed ancestor keeps old before proposed, though the new pages are listed first',()=>{
 const f=nested();try{
  const packet=approve(f,['old Index','proposed Index','proposed Shelf','proposed Note']);
  assert.deepEqual(packet.proposed.map(p=>f.title(p.id)).at(-1),'Index','The stage lists the changed parent last.');
 }finally{f.e.close();}
});

test('a retired page is listed in its old version only, after the old parent that introduced it',()=>{
 const f=retiring();try{
  const packet=approve(f,['old Index','old Lamps','proposed Lamps','old Lamp']);
  assert.deepEqual(packet.retired.map((p:{id:string})=>f.title(p.id)),['Lamp']);
 }finally{f.e.close();}
});

test('a moved page is listed under its old parent and then under its new one',()=>{
 const f=moving();try{
  approve(f,['old Index','old Lamps','proposed Lamps','old Tools','proposed Tools','old Lamp','proposed Lamp']);
 }finally{f.e.close();}
});

/** The reviewer's own tools, as the runner offers them: each result and refusal as the reviewer is shown it. */
function shown(e:Engine,token:string){
 const tools=workerTools(e,token,'reviewer',undefined,undefined,true);
 return async(name:string,args:Record<string,unknown>={}):Promise<any>=>{
  const tool=tools.find(t=>t.name===name)!;
  try{return JSON.parse(((await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0] as any).text);}
  catch(error){return JSON.parse((error as Error).message);}
 };
}
type Shown={version:Version;page:string;title:string;because:unknown};
test('a local rule can require evidence at a destination outside the ordered comparison',async()=>{
 const {e,m,ids,s}=build(branches);try{
  const note='A volunteer reported a loose handle on Tuesday.',source=e.admitSource(m.memoir,e.session(s.token).actor,'Volunteer report',note);
  const seed=worker(e,m.memoir);e.sourceRead(seed.token,source);
  change(e,seed.token,[ids.Wrench],false,note+'[^1]\n\n[^1]: '+source);
  e.publish(seed.token,e.review(seed.token,'Record handle condition','Keep the observation separate from any repair.',[source],key()).token,key());
  e.tasks.finish(seed.token,'success','Recorded the observation.',key());
  rule(e,m.memoir,ids.Lamp,'Verify every linked observation against the citation at its destination.');
  const w=worker(e,m.memoir);prepare(e,w.token,ids.Wrench);
  change(e,w.token,[ids.Lamp],false,'See → [[wrench]] for the volunteer’s loose handle report.');
  const r=e.review(w.token,...intent,[],key()),v=start(e,r.reviewers![0]),call=shown(e,v.token);
  const packet=await call('review_stage');assert.equal(packet.reviewScope,'rules');
  assert.match(JSON.stringify(packet),/Verify every linked observation/);
  assert.ok(!packet.reads.some((entry:Shown)=>['tools','wrench'].includes(entry.page)));
  const verdict={review:packet.review,approved:true,findings:checks};
  for(const {version,page} of packet.reads){
   if(version==='proposed'&&page==='lamp'){
    prepare(e,v.token,ids.Lamp);
    assert.equal((await call('review_verdict',verdict)).error,'review_pages_unread');
   }
   const read=await call('review_page',{version,page});assert.equal(read.status,'delivered');
   if(version==='proposed'&&page==='lamp')assert.match(read.markdown,/\[\[wrench\]\]/);
  }
  assert.deepEqual((await call('review_stage')).reads,[]);
  const target={version:'proposed',page:'wrench'},missing=await call('review_page',target);
  assert.equal(missing.status,'withheld');assert.equal(missing.nextRead.arguments.page,'tools');
  await call('review_page',missing.nextRead.arguments);
  const dest=await call('review_page',target);assert.equal(dest.status,'delivered');
  const id=dest.markdown.match(/\[\^1\]: (s-[a-z0-9]{6})/)[1];
  assert.equal((await call('source_read',{source:id})).content,note);
  assert.equal((await call('review_verdict',verdict)).status,'awaiting_completion');
 }finally{e.close();}
});

test('a rule can depend on a revised destination even when the second comparison owes no reads',async()=>{
 const {e,m,ids}=build(branches);try{
  rule(e,m.memoir,ids.Tools,'Each link must name the observation recorded on its child page.');
  const w=worker(e,m.memoir);prepare(e,w.token,ids.Wrench);
  change(e,w.token,[ids.Tools],false,'The wrench entry covers a loose handle.');
  const first=e.review(w.token,...intent,[],key()),v=start(e,first.reviewers![0]),call=shown(e,v.token);
  const packet=await call('review_stage'),target={version:'proposed',page:'wrench'};
  for(const {version,page} of packet.reads)await call('review_page',{version,page});
  assert.doesNotMatch((await call('review_page',target)).markdown,/loose handle/);
  const findings={...checks,connections:'The wrench entry does not mention a loose handle.'};
  assert.equal((await call('review_verdict',{review:packet.review,approved:false,findings})).status,'waiting_revision');

  change(e,w.token,[ids.Wrench],false,'A volunteer observed a loose handle.');
  const second=e.review(w.token,...intent,[],key());assert.deepEqual(second.reviewers,first.reviewers);
  const next=await call('review_stage');
  assert.equal(next.lastReview,true);assert.deepEqual(next.reads,[]);
  assert.deepEqual(next.proposed.map((p:{page:string;sincePreviousReview:string})=>[p.page,p.sincePreviousReview]),[['tools','same']]);
  assert.equal(next.companions.affected.find((group:{pages:string[]})=>group.pages.includes('wrench')).changed,false);
  assert.doesNotMatch((await call('read',{page:'wrench'})).markdown,/loose handle/);
  assert.match((await call('review_page',target)).markdown,/observed a loose handle/);
  assert.equal((await call('review_verdict',{review:next.review,approved:true,findings:checks})).status,'awaiting_completion');
 }finally{e.close();}
});

/** Pass each entry of reads to review_page exactly as review_stage showed it,
 * then approve. A stage can rename a page, so an entry names its page as its
 * own version does; the refusal of an early approval shows the same entries. */
async function followShown(f:ReturnType<typeof drafted>,entries:string[]){
 const call=shown(f.e,f.v.token),packet=await call('review_stage'),reads:Shown[]=packet.reads,verdict={review:packet.review,approved:true,findings:checks};
 assert.deepEqual(reads.map(x=>`${x.version} ${x.page}`),entries);assert.doesNotMatch(JSON.stringify(reads),/\bp_[0-9a-f]{32}\b/);
 const early=await call('review_verdict',verdict);
 assert.equal(early.error,'review_pages_unread');assert.deepEqual(early.reads,reads);
 assert.deepEqual(early.nextRead,{operation:'review_page',arguments:{version:reads[0].version,page:reads[0].page}});
 const results=[];
 for(const {version,page,title} of reads){
  const result=await call('review_page',{version,page});results.push(result);
  assert.equal(result.status,'delivered',`${version} ${page}: ${result.error??result.status}`);
  assert.equal(result.version,version);assert.match(result.markdown,new RegExp(`^# ${title}$`,'m'),`${version} ${page} delivers the page that version titles ${title}.`);
 }
 assert.deepEqual((await call('review_stage')).reads,[]);
 assert.equal((await call('review_verdict',verdict)).status,'awaiting_completion');
 return {reads,results};
}

test('a mechanical rename: reads names the proposed text of each page whose links it rewrote, and each entry, passed as the reviewer is shown it, delivers that text',async()=>{
 const f=renamed();try{
  // The renamed page is named as each version names it: its published name selects nothing in the proposed version.
  const {reads,results}=await followShown(f,['old index','proposed index','old travel','proposed journeys','old other','proposed other']);
  assert.deepEqual(reads.map(x=>x.title),['Index','Index','Travel','Journeys','Other','Other']);
  // Proposed Index and Other keep their revision; they are listed for the links the rename rewrote.
  for(const at of [1,5]){assert.deepEqual(reads[at].because,{relation:'comparison'});assert.match(results[at].markdown,/\[\[journeys\]\]/);assert.match(results[at-1].markdown,/\[\[travel\]\]/);}
 }finally{f.e.close();}
});

test('as the reviewer is shown them, reads and the refusal\'s nextRead reach each page in its version: new pages, a retired page and a moved page',async()=>{
 for(const [make,entries] of [
  [added,['proposed index','old tools','proposed tools','proposed note']],
  [nested,['old index','proposed index','proposed shelf','proposed note']],
  [retiring,['old index','old lamps','proposed lamps','old lamp']],
  [moving,['old index','old lamps','proposed lamps','old tools','proposed tools','old lamp','proposed lamp']],
 ] as const){const f=make();try{await followShown(f,[...entries]);}finally{f.e.close();}}
});

/** Travel becomes Journeys and a new page takes the title Travel. */
const renamedAndNew=()=>drafted([['Travel','Index'],['Other','Index']],({e,m,ids},token)=>{
 const pages=[m.index,ids.Travel];protect(e,token,pages);e.renamePage(token,ids.Travel,'Journeys',key());
 for(const p of pages){e.draftRead(token,p);e.prepareEdit(token,p);}
 ids.Bookings=e.draft(token,null,markdown('Travel',account('Travel bookings')),key()).page;
 e.draft(token,m.index,(e.draftRead(token,m.index) as {markdown:string}).markdown+link(ids.Bookings,'new Travel'),key());
 prepareDrafts(e,token);for(const p of pages){e.draftRead(token,p);e.prepareEdit(token,p);}
},['Rename travel and add an overview','Journeys keeps the account; a new Travel page introduces bookings.']);
/** Lamp is retired into its parent and Wrench takes the title Lamp. */
const retiredAndRenamed=()=>drafted(branches,({e,ids},token)=>{
 protect(e,token,[ids.Lamps,ids.Lamp,ids.Tools,ids.Wrench]);
 e.draft(token,ids.Lamps,markdown('Lamps',account('Lamps')+'\n\n'+account('Lamp')),key());
 e.prepareEdit(token,ids.Lamp);e.retirePage(token,ids.Lamp,key());
 for(const p of [ids.Tools,ids.Wrench])e.prepareEdit(token,p);
 e.renamePage(token,ids.Wrench,'Lamp',key());
 for(const p of [ids.Lamps,ids.Tools,ids.Wrench]){e.draftRead(token,p);e.prepareEdit(token,p);}
 e.prepareEdit(token,ids.Lamp);
},['Retire the lamp page and rename the wrench','The lamp account moves to its parent; the wrench page is retitled.']);
/** Lamp is retired into its parent and a new page titled Lamp is added under Tools. */
const retiredAndNew=()=>drafted(branches,({e,ids},token)=>{
 protect(e,token,[ids.Lamps,ids.Lamp,ids.Tools]);
 e.draft(token,ids.Lamps,markdown('Lamps',account('Lamps')+'\n\n'+account('Lamp')),key());
 e.prepareEdit(token,ids.Lamp);e.retirePage(token,ids.Lamp,key());
 ids.Storage=e.draft(token,null,markdown('Lamp',account('Lamp storage')),key()).page;
 e.prepareEdit(token,ids.Tools);e.draft(token,ids.Tools,markdown('Tools',e.page(ids.Tools).body+link(ids.Storage,'new Lamp')),key());
 prepareDrafts(e,token);for(const p of [ids.Lamps,ids.Tools,ids.Lamp])e.prepareEdit(token,p);
},['Retire the lamp page and add a new one','The lamp account moves to its parent; a new Lamp page covers storage.']);

// One stage can give a page's old name to another page: the two versions then hold
// that name for different pages, and each entry reaches the one its own version names.
for(const [reuse,make,entries,reached] of [
 ['a renamed page and a new page that takes its old name',renamedAndNew,['old index','proposed index','old travel','proposed journeys','proposed travel'],
  {'old travel':'The Travel account','proposed journeys':'The Travel account','proposed travel':'The Travel bookings account'}],
 ['a retired page and a page renamed to its name',retiredAndRenamed,['old index','old lamps','proposed lamps','old tools','old wrench','proposed tools','proposed lamp','old lamp'],
  {'old wrench':'The Wrench account','proposed lamp':'The Wrench account','old lamp':'The Lamp account'}],
 ['a retired page and a new page with its name',retiredAndNew,['old index','old lamps','proposed lamps','old tools','proposed tools','proposed lamp','old lamp'],
  {'proposed lamp':'The Lamp storage account','old lamp':'The Lamp account'}],
] as const)test(`a name reused within one stage, ${reuse}: each entry, passed as the reviewer is shown it, delivers its own version's page`,async()=>{
 const f=make();try{
  const {results}=await followShown(f,[...entries]);
  for(const [entry,opening] of Object.entries(reached))assert.ok(results[entries.indexOf(entry as never)].markdown.includes(opening),`${entry} delivers the page that opens "${opening}".`);
 }finally{f.e.close();}
});

test('a mechanical rename: an approval is accepted without the calls listed only for their text, since credit goes by revision',()=>{
 const f=renamed(),{e,v,r}=f;try{
  const reads=e.reviewStage(v.token).reads,waited=reads.filter((x,i)=>!['proposed Index','proposed Other'].includes(f.calls(reads)[i]));
  assert.equal(waited.length,reads.length-2);
  for(const {version,page} of waited)assert.equal(e.reviewPage(v.token,version,page).status,'delivered');
  // Proposed Index was credited as preparation of the renamed page below it; proposed Other still lacks its text.
  assert.deepEqual(f.calls(e.reviewStage(v.token).reads),['proposed Other']);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
  assert.deepEqual(credits(f,v.session,r.token),['Index','Other','Travel'].flatMap(title=>[`old ${title}`,`proposed ${title}`]).sort());
 }finally{e.close();}
});

test('a rules review lists a rewritten page for its text only where it is compared: preparation keeps credit by revision',()=>{
 const f=build([['Travel','Index'],['Other','Index']]),{e,m,ids}=f;try{
  // A scribe edits the rule page Other and renames Travel, which rewrites a link of Index, Other's parent.
  rule(e,m.memoir,ids.Other);const w=worker(e,m.memoir);
  for(const p of [ids.Index,ids.Travel]){prepare(e,w.token,p);e.prepareEdit(w.token,p);}
  e.renamePage(w.token,ids.Travel,'Journeys',key());change(e,w.token,[ids.Other],false);
  for(const p of [ids.Index,ids.Travel]){e.draftRead(w.token,p);e.prepareEdit(w.token,p);}
  const r=e.review(w.token,...intent,[],key()),v=start(e,r.reviewers![0]),packet=e.reviewStage(v.token);
  assert.equal(packet.reviewScope,'rules');assert.deepEqual(packet.proposed.map(p=>p.id),[ids.Other]);
  // Proposed Index is not compared: read as old Index at the same revision, it is credited without a call.
  assert.deepEqual(f.calls(packet.reads),['old Index','old Other','proposed Other']);
  const results=followReads(e,v.token);assert.deepEqual(results.at(-1)!.creditedPreparation?.map(p=>f.title(p.id)),['Index']);
  // Its text does differ from the old one: asked for, it is delivered rather than called already delivered.
  const index=e.reviewPage(v.token,'proposed',ids.Index);assert.equal(index.status,'delivered');
  if(index.status==='delivered')assert.match(index.markdown,/\[\[journeys\]\]/);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('a stage the context may no longer read: the packet and its pages are refused, and the verdict says a page is unavailable without naming one',()=>{
 const f=stage(chain,['Lamp']),{e,m,v,r,ids}=f;try{
  e.reviewStage(v.token);const allowed=e.allowed.bind(e);let blocked=true;
  e.allowed=(s,memoir,available)=>!(blocked&&s.id===v.session&&memoir===m.memoir)&&allowed(s,memoir,available);
  assert.equal(refusal(()=>e.reviewStage(v.token)).code,'unavailable_preparation');
  assert.equal(refusal(()=>e.reviewPage(v.token,'old',ids.Lamp)).code,'unavailable');
  const verdict=refusal(()=>e.reviewVerdict(v.token,r.token,true,checks,key()));
  assert.equal(verdict.code,'review_pages_unread');assert.equal(verdict.message,STAGE_PAGE_UNAVAILABLE);
  assert.deepEqual(verdict.reads,[]);assert.equal('nextRead' in verdict,false);
  assert.doesNotMatch(JSON.stringify(verdict),new RegExp(`${ids.Lamp}|"Lamp"`));
  blocked=false;assert.equal(e.reviewStage(v.token).reads.length,7);
 }finally{e.close();}
});

/** No fixture stage spans two memoirs, so the frozen versions present one of
 * their pages as another memoir's, which no context here may read. */
function seal(e:Engine,page:string){
 const delivery=(e as any).reviewDelivery,snapshot=delivery.snapshot.bind(delivery),wrapped=new WeakSet<object>();let sealed=true;
 delivery.snapshot=(...a:unknown[])=>{const held=snapshot(...a);
  if(!wrapped.has(held)){wrapped.add(held);const get=held.get.bind(held);held.get=(id:string)=>{const p=get(id);return p&&sealed&&id===page?{...p,memoir:'elsewhere'}:p;};}
  return held;};
 return ()=>{sealed=false;};
}
test('one comparison page the context may not read: the verdict says so, names no page and carries the reads that remain; with access, reads ends in an accepted approval',()=>{
 const f=stage(branches,['Wrench','Lamp']),{e,v,r,ids}=f;try{
  e.reviewStage(v.token);const unseal=seal(e,ids.Lamp),unnamed=new RegExp(`${ids.Lamp}|"Lamp"`);
  assert.equal(refusal(()=>e.reviewPage(v.token,'old',ids.Lamp)).code,'unavailable');
  const first=refusal(()=>e.reviewVerdict(v.token,r.token,true,checks,key()));
  assert.equal(first.code,'review_pages_unread');assert.equal(first.message,STAGE_PAGE_UNAVAILABLE);assert.doesNotMatch(JSON.stringify(first),unnamed);
  assert.deepEqual(f.calls(first.reads),['old Index','old Tools','old Wrench','proposed Wrench']);
  assert.deepEqual(first.nextRead.arguments,{version:'old',page:'index'});
  for(const {version,page} of first.reads)assert.equal(e.reviewPage(v.token,version,page).status,'delivered');
  // Everything this context can read is read: an approval is still not acceptable, and no list is left to follow.
  const second=refusal(()=>e.reviewVerdict(v.token,r.token,true,checks,key()));
  assert.equal(second.code,'review_pages_unread');assert.equal(second.message,STAGE_PAGE_UNAVAILABLE);assert.doesNotMatch(JSON.stringify(second),unnamed);
  assert.deepEqual(second.reads,[]);assert.equal('nextRead' in second,false);
  unseal();
  assert.deepEqual(f.calls(e.reviewStage(v.token).reads),['old Lamps','old Lamp','proposed Lamp']);
  assert.equal(followReads(e,v.token).length,3);
  assert.equal(e.reviewVerdict(v.token,r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('review_stage_part pages the packet with its reads; a part of the earlier packet shape restarts at offset 0',()=>{
 const f=stage(chain,['Lamp','Autumn']),{e,v}=f;try{
  const packet=e.reviewStage(v.token),{reads,...rest}=packet;
  // What a reviewer was paging before this list replaced four fields: the same stage, another text.
  const earlier=e.partText(e.session(v.token),{...rest,firstReads:reads.slice(0,3).map(({version,page})=>({version,page})),readingRequired:{old:[],proposed:[]},preparationRequired:{old:[],proposed:[]}});
  assert.equal(refusal(()=>e.reviewStagePart(v.token,400,400,digest(earlier))).code,'inspection_changed');
  let part=e.reviewStagePart(v.token,0,700),text=part.text;
  while(part.nextOffset!==null){part=e.reviewStagePart(v.token,part.nextOffset,700,part.version);text+=part.text;}
  assert.equal(part.complete,true);assert.deepEqual(JSON.parse(text).reads.length,reads.length);
  for(const field of removed)assert.equal(field in JSON.parse(text),false,field);
  // A page read between parts still changes the list, and with it the text being paged.
  const first=e.reviewStagePart(v.token,0,700);e.reviewPage(v.token,reads[0].version,reads[0].page);
  assert.equal(refusal(()=>e.reviewStagePart(v.token,first.nextOffset!,700,first.version)).code,'inspection_changed');
 }finally{e.close();}
});
