import test from 'node:test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {MemoirError} from '../src/store.ts';
import type {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {setupUnit as setup} from './native-helpers.ts';
import {workerTools} from '../src/runner.ts';
import {worker,prepare,markdown,source as admit,fixtureScribe} from './helpers.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Compared the fictional source and earlier wording.',preservation:'Preserved useful meaning and qualifications.',connections:'Checked all affected preparation and links.'};
// Local narratives explain this fictional workshop; none exist merely to launch
// size maintenance. Exact source wording lives in the body, where history tracks it.
const delivery = 'Delivery instructions guide workshop setup. This subject concerns how volunteers interpret a supplier’s delivery conditions while preparing a workshop, rather than the venue’s address or a general promise that every delivery will arrive on time. The useful distinction is between what the supplier actually instructed and what a later planner infers from it. The account below keeps that attribution visible so a reader checking a deadline can return to the retained testimony and distinguish an operational constraint from surrounding planning context.';
const index = 'Workshop setup has its own delivery instructions. This memoir organizes the context needed to prepare a fictional workshop, with operational constraints kept distinct from the orientation a new volunteer needs. The index explains where that knowledge belongs so people can find practical guidance without treating a route description as the complete instruction. Detailed pages carry the relevant testimony and qualifications, while this opening supplies the shared setting for delivery planning and the broader organization used to make that guidance discoverable.';
const logisticsNarrative = 'Logistics guidance supports workshop setup. This subject collects operational constraints that affect how volunteers coordinate a delivery with the rest of a workshop’s preparation. It distinguishes a supplier’s stated conditions from the organizers’ own planning judgments, because an instruction can matter without establishing where the venue is or whether a particular shipment has been confirmed. The detailed record below provides the attributed constraint; the surrounding delivery page supplies the route for readers who begin with the narrower planning question.';
const definitions = 'Workshop definitions distinguish the supplier’s conditions from the volunteers’ own arrangements for receiving a shipment. A delivery deadline is the supplier’s stated limit; a planned arrival is an organizer’s expectation and may still be uncertain. Setup concerns preparing the space for use, while delivery concerns receiving the materials needed there. These distinctions help a volunteer ask the right practical question before relying on a remembered instruction. They do not establish a venue address, confirm a particular shipment or replace the supplier’s original words.';
const instructions = 'These instructions assume the shared definitions as optional vocabulary rather than as mandatory preparation. Volunteers planning workshop setup need to distinguish a supplier’s stated delivery conditions from their own expectations about when materials will arrive. Check whose instruction is being recalled and which activity it governs before treating it as a promise about a shipment. The local account explains the practical setting for that distinction, while a separate vocabulary page can clarify unfamiliar terms. An unresolved arrival plan should remain unresolved rather than becoming a confirmed booking through repetition.';
const privateContext = 'The editor’s private memory follows whether workshop volunteers can find operational guidance without confusing it with general orientation. The delivery subject should lead to the supplier’s attributed conditions, while the index should explain how the workshop’s subjects fit together. The editor is watching whether a broader logistics heading makes the route easier to recognize or merely adds another unfamiliar label. Later reader experience can reopen that choice. Its assessment concerns the organization of the guidance and does not establish any new delivery condition, venue address or confirmed shipment.';
function editor(e:Engine,memoir:string,owner:string,text:string) {
 prepare(e,owner,e.memoir(memoir).data.index);
 e.unsent.add(owner,memoir,{kind:'message',text},key());e.unsent.send(owner,memoir,key());
 const launch=e.editor.launch(memoir,{},key());assert.ok(launch.task);
 const w=e.tasks.start(launch.task,key(),key());prepare(e,w.token,w.entry);
 for(const p of w.required)prepare(e,w.token,p);
 const work=e.editor.attention(w.token).work!;assert.equal(work.kind,'message');
 assert.equal(e.editor.launch(memoir,{trigger:work.id},key()).task,null,'The claimed message cannot start duplicate work.');
 e.editor.read(w.token,work.id);e.editor.consider(w.token,'Investigated the owner’s requested reader outcome.',key());
 return {...w,task:launch.task};
}
function save(e:Engine,w:{token:string},summary:string,sources:string[]=[]) {
 // These fixed history fixtures deliberately paraphrase or remove wording.
 for(const source of sources)e.sourceRead(w.token,source);
 const r=e.review(w.token,summary,`${summary}: fictional history test.`,sources,key());return e.publish(w.token,r.token,key(),r.warnings.map(w=>w.id)).publication;
}
function historical(e:Engine,token:string,page:string,snapshot:string):any {
 let out=e.historyRead(token,page,snapshot);
 if(out.status==='withheld'){for(const p of out.missing)historical(e,token,p.page,snapshot);out=e.historyRead(token,page,snapshot);}
 assert.equal(out.status,'delivered');return out;
}
function approve(e:Engine,r:ReturnType<Engine['review']>) {
 assert.equal(r.reviewers?.length,1);
 const v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);const packet=e.reviewStage(v.token);assert.equal(packet.reviewScope,'structural');
 for(const source of packet.sources??[])e.sourceRead(v.token,source.id);
 function read(version:'old'|'proposed',page:string){let result=e.reviewPage(v.token,version,page);if(result.status==='withheld'){for(const p of result.missing!)read(version,p.id);result=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(result.status));}
 for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
 e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Reviewed fictional transformation.',key());
 return v;
}
async function publishEditor(e:Engine,w:{token:string},review:ReturnType<Engine['review']>) {
 assert.throws(()=>e.publish(w.token,review.token,key()),{code:'independent_review_required'});
 approve(e,review);const publication=e.publish(w.token,review.token,key()).publication;
 for(const reviewer of review.reviewers!)assert.equal((await e.tasks.childWait(w.token,reviewer)).state,'finished');
 return publication;
}
function fixture() {
 const f=setup(),{e,m,s}=f;
 const original='The supplier says deliveries must end by 17:00.';
 const paraphrase='According to the supplier, the delivery deadline is 17:00.';
 const source=admit(e,s.token,'Fictional supplier instructions','Deliveries must end by 17:00. This is a supplier instruction, not a venue location.',m.memoir);
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 const page=e.draft(w.token,null,markdown('Delivery',`${delivery}\n\n${original}[^1]\n\n[^1]: ${source}`),key()).page;
 e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[delivery]] explains the supplier’s operational deadline.`),key());
 for(const target of [m.index,page])e.prepareEdit(w.token,target);
 const first=save(e,w,'Preserve supplier instructions',[source]);e.tasks.finish(w.token,'success','Saved instructions.',key());
 const secondWorker=worker(e,m.memoir);prepare(e,secondWorker.token,page);e.prepareEdit(secondWorker.token,page);
 e.draft(secondWorker.token,page,markdown('Delivery',`${delivery}\n\n${paraphrase}[^1]\n\n[^1]: ${source}`),key());
 const second=save(e,secondWorker,'Paraphrase with attribution intact',[source]);e.tasks.finish(secondWorker.token,'success','Reworded instructions.',key());
 return {...f,page,source,original,paraphrase,first,second,firstTask:w.task,secondTask:secondWorker.task};
}

test('investigation follows rename, cross-page move, paraphrase, publication and original testimony after reopen',async()=>{
 const f=fixture();let e=f.e;const {m,a,page,source,original,paraphrase}=f;
 try{
  const w=editor(e,m.memoir,f.s.token,'Make supplier instructions easier to find under operational logistics, preserving attribution and delivery planning.');prepare(e,w.token,page);e.sourceRead(w.token,source);
  e.tasks.scratchpad(w.token,'Move delivery instructions under a logistics page and shorten the index, preserving source and attribution.',key());
  e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,page],false,key());for(const target of [m.index,page])e.prepareEdit(w.token,target);
  const logistics=e.draft(w.token,null,markdown('Logistics',`${logisticsNarrative}\n\n${paraphrase}[^1]\n\n[^1]: ${source}`),key()).page;
  e.draft(w.token,page,markdown('Delivery',`${delivery}\n\n→ [[logistics]] explains the supplier deadline.`),key());
  e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[delivery]] explains delivery planning.\n[[logistics]] explains operational constraints.`),key());
  for(const target of [m.index,page,logistics])e.prepareEdit(w.token,target);
  const moved=e.review(w.token,'Move supplier instructions','Keep the supplied statement and source in logistics.',[source],key());const move=await publishEditor(e,w,moved);
  prepare(e,w.token,logistics);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,page,logistics],false,key());for(const target of [m.index,page,logistics])e.prepareEdit(w.token,target);e.renamePage(w.token,logistics,'Operations',key());
  const renamed=e.review(w.token,'Rename logistics','Operations better describes the continuing subject.',[],key());const rename=await publishEditor(e,w,renamed);e.tasks.finish(w.token,'success','Reorganized fictional setup.',key());
  assert.equal(e.editor.eligibility(m.memoir).eligible,false,'Completed editorial work does not wake another editor.');
  const ordinary=e.createCredential(m.memoir,'History reader');
  e.close();e=openUnitEngine(f.directory);const reader=e.contexts.open(ordinary.token,'fresh-history-reader');prepare(e,reader.token,reader.entry);prepare(e,reader.token,logistics);
  assert.throws(()=>e.tasks.inspect(reader.token,w.task,true),{code:'unavailable'});
  const history=e.pageHistory(reader.token,logistics);assert.equal(history.revisions[0].publication,rename);assert.equal(history.revisions[1].publication,move);
  const boundary=e.passageHistory(reader.token,logistics,paraphrase) as any;
  assert.equal(boundary.publication,move);assert.equal(boundary.crossPageLeads.length,1);assert.equal(boundary.crossPageLeads[0].page,page);
  const lead=boundary.crossPageLeads[0];const old=historical(e,reader.token,page,lead.revision);assert.match(old.markdown,/delivery deadline/);assert.doesNotMatch(old.markdown,/\[\^1\]:/);assert.equal(old.references['1'],source);
  const prior=e.passageHistory(reader.token,page,paraphrase,lead.revision) as any;assert.equal(prior.publication,f.second);assert.ok(prior.previous);
  const before=historical(e,reader.token,page,prior.previous.revision);assert.match(before.markdown,/deliveries must end/);
  const origin=e.passageHistory(reader.token,page,original,prior.previous.revision) as any;assert.equal(origin.publication,f.first);
  const publication=e.publicationRead(reader.token,origin.publication);assert.deepEqual(publication.sources,[source]);assert.equal(publication.task,f.firstTask);assert.match(publication.explanation,/supplier instructions/);
  const work=e.tasks.inspect(reader.token,publication.task);assert.equal(work.events!.some(x=>x.type==='publication'),true);
  const testimony=e.sourceRead(reader.token,publication.sources[0]);
  assert.match(testimony.content,/This is a supplier instruction, not a venue location/);
  if(process.env.MEMOIR_HISTORY_EVIDENCE){
   const dir=process.env.MEMOIR_HISTORY_EVIDENCE;mkdirSync(dir,{recursive:true});
   writeFileSync(join(dir,'investigation.json'),JSON.stringify({history,boundary,old,prior,before,origin,publication,work,testimony},null,2));
   writeFileSync(join(dir,'memory-export.json'),JSON.stringify(e.exportMemoir(reader.token,m.memoir),null,2));
  }
 }finally{e.close();}
});

test('same content hash does not collapse exact revisions, and listing pagination is stable',async()=>{
 const f=fixture(),{e,m,s,page}=f;try{
  const w=editor(e,m.memoir,s.token,'Rename the delivery subject while keeping its identity and source history.');prepare(e,w.token,page);e.tasks.scratchpad(w.token,'Rename the same delivery subject.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,page],false,key());for(const target of [m.index,page])e.prepareEdit(w.token,target);
  const before=e.store.get(m.index)!.data.revision;e.renamePage(w.token,page,'Deliveries',key());const r=e.review(w.token,'Rename delivery','Preserve the subject.',[],key());await publishEditor(e,w,r);e.tasks.finish(w.token,'success','Renamed while retaining identity.',key());
  assert.equal(e.store.get(m.index)!.data.revision,before);prepare(e,s.token,m.index);
  const latest=e.pageHistory(s.token,m.index,undefined,1);const older=e.pageHistory(s.token,m.index,latest.nextBefore!,1);
  assert.notEqual(latest.revisions[0].revision,older.revisions[0].revision);assert.equal(latest.revisions[0].contentRevision,older.revisions[0].contentRevision);
  const old=historical(e,s.token,m.index,older.revisions[0].revision),now=historical(e,s.token,m.index,latest.revisions[0].revision);
  assert.match(old.markdown,/\[\[delivery\]\]/);assert.match(now.markdown,/\[\[deliveries\]\]/);
  assert.throws(()=>e.pageHistory(s.token,m.index,undefined,0),/Choose an integer/);
 }finally{e.close();}
});

test('missing and repeated quotes refuse attribution; long unchanged history has explicit continuation',()=>{
 const f=fixture(),{e,m,s,page,paraphrase}=f;try{
  for(let i=0;i<3;i++){const w=worker(e,m.memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,markdown('Delivery',e.store.get(page)!.data.body+`\n\nAdditional background ${i}.`),key());save(e,w,`Add background ${i}`);e.tasks.finish(w.token,'success','Added.',key());}
  prepare(e,s.token,page);assert.throws(()=>e.passageHistory(s.token,page,'Absent quote'),/exact, unique/);
  const partial=e.passageHistory(s.token,page,paraphrase,undefined,1) as any;assert.equal(partial.status,'more_history');assert.equal('change' in partial,false);
  historical(e,s.token,page,partial.continuation.snapshot);const next=e.passageHistory(s.token,page,paraphrase,partial.continuation.snapshot) as any;assert.equal(next.publication,f.second);
  const w=worker(e,m.memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,markdown('Delivery',`${delivery}\n\nRepeated sentence. Repeated sentence.`),key());save(e,w,'Test repeated wording');e.tasks.finish(w.token,'success','Saved.',key());prepare(e,s.token,page);
  assert.throws(()=>e.passageHistory(s.token,page,'Repeated sentence.'),/exact, unique/);
 }finally{e.close();}
});

test('complete task history requires actual system preparation while compact status stays available',async()=>{
 const f=fixture(),{e,m}=f;try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Investigate recorded work.'},key());
  const w=e.tasks.start(t.task,key(),key());const tools=workerTools(e,w.token,'report');
  await assert.rejects(()=>tools.find(x=>x.name==='task_history')!.execute(key(),{task:f.firstTask}),{code:'system_preparation'});
  assert.equal(e.tasks.inspect(w.token,t.task,false).id,t.task);
  prepare(e,w.token,w.entry);assert.ok(e.tasks.inspect(w.token,f.firstTask,true).events!.length);
 }finally{e.close();}
});

test('historical preparation uses the full atomic publication and never substitutes later parent content',()=>{
 const f=fixture(),{e,m,s,page}=f;try{
  const original=e.publicationRead(s.token,f.first).changes.find(x=>x.page===page)!;
  // The child was drafted first, but its parent was inserted later in the stage.
  const first=historical(e,s.token,page,original.revision);assert.match(first.markdown,/deliveries must end/);
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,markdown('Index',`${index.replace('Workshop setup has its own delivery instructions.','The current parent now supplies different context.')}\n\n[[delivery]] explains deliveries.`),key());save(e,w,'Change parent later');e.tasks.finish(w.token,'success','Updated.',key());
  const old=historical(e,s.token,m.index,original.revision);assert.match(old.markdown,/Workshop setup has its own delivery instructions/);assert.doesNotMatch(old.markdown,/now supplies/);
  const fresh=e.contexts.open(f.a.token,key());prepare(e,fresh.token,fresh.entry);assert.equal(e.historyRead(fresh.token,page,original.revision).status,'withheld');
  // The current page did not change when its parent did. Default investigation
  // must use current preparation, not its last publication's old context.
  prepare(e,fresh.token,page);assert.equal((e.passageHistory(fresh.token,page,f.paraphrase) as any).publication,f.second);
 }finally{e.close();}
});

test('durable indexed order survives vacuum and reopen',()=>{
 const f=fixture();let e=f.e;try{
  prepare(e,f.s.token,f.page);const before=e.pageHistory(f.s.token,f.page);const exported=e.exportMemoir(f.s.token,f.m.memoir);
  assert.ok(exported.revisionOrder.length);e.store.db.exec('VACUUM');assert.deepEqual(e.pageHistory(f.s.token,f.page),before);
  const plan=e.store.db.prepare('EXPLAIN QUERY PLAN SELECT h.seq,r.* FROM history_order h JOIN records r ON r.id=h.revision WHERE h.page=? AND h.seq<? ORDER BY h.seq DESC LIMIT ?').all(f.page,Number.MAX_SAFE_INTEGER,20);
  assert.match(JSON.stringify(plan),/history_page/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE|SCAN /);
  const order=e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all();e.close();e=openUnitEngine(f.directory);
  assert.deepEqual(e.store.db.prepare('SELECT * FROM history_order ORDER BY seq').all(),order);
  assert.deepEqual(e.pageHistory(f.s.token,f.page),before);
 }finally{e.close();}
});

test('whole scribe work spans handoff, intermediate drafts and held reports without releasing them',()=>{
 const f=fixture(),{e,m,s,page}=f;try{
  const w=worker(e,m.memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);
  const body=e.store.get(page)!.data.body;e.draft(w.token,page,markdown('Delivery',body+'\n\nAn intermediate thought.'),key());e.revertDraft(w.token,page,key());
  e.tasks.scratchpad(w.token,'Continue the investigation without editing.',key());e.tasks.handoff(w.token,'Inspect retained evidence next.',key());
  const later=e.tasks.start(w.task,key(),key());prepare(e,later.token,later.entry);
  e.tasks.scratchpad(later.token,'An unresolved question retained for later reporting.',key());
  const work=e.tasks.inspect(s.token,w.task,true);
  assert.equal(work.events!.filter(x=>x.type==='session_started').length,2);assert.ok(work.events!.some(x=>JSON.stringify(x.data).includes('An intermediate thought.')));
  assert.ok(work.events!.some(x=>JSON.stringify(x.data).includes('An unresolved question')));
  assert.equal(e.store.get(w.task)!.state,'running');
 }finally{e.close();}
});

test('deleted and reintroduced wording has a new occurrence even when its content hash returns',()=>{
 const f=fixture(),{e,m,s,page}=f;try{
  const body=e.store.get(page)!.data.body,hash=e.store.get(page)!.data.revision;
  const omit=worker(e,m.memoir);prepare(e,omit.token,page);e.prepareEdit(omit.token,page);e.draft(omit.token,page,markdown('Delivery',`${delivery}\n\nDelivery wording is temporarily absent in this fictional history case.`),key());save(e,omit,'Omit wording in fixture');e.tasks.finish(omit.token,'success','Saved fixture stage.',key());
  const restore=worker(e,m.memoir);prepare(e,restore.token,page);e.prepareEdit(restore.token,page);e.draft(restore.token,page,markdown('Delivery',body),key());const reintroduced=save(e,restore,'Reintroduce wording',[f.source]);e.tasks.finish(restore.token,'success','Restored fixture wording.',key());
  assert.equal(e.store.get(page)!.data.revision,hash);prepare(e,s.token,page);
  const result=e.passageHistory(s.token,page,f.paraphrase) as any;
  assert.equal(result.publication,reintroduced);assert.notEqual(result.publication,f.second);
 }finally{e.close();}
});

async function recommend(e:Engine,memoir:string,owner:string,page:string,requires:string[]) {
 const w=editor(e,memoir,owner,'Keep the instruction’s vocabulary recommendation current without making it mandatory.');
 prepare(e,w.token,page);e.tasks.scratchpad(w.token,'Update only the optional recommendation, preserving prose and canonical ancestry.',key());
 e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[page],false,key());e.prepareEdit(w.token,page);
 const p=e.store.get<any>(page)!.data;e.draft(w.token,page,markdown(p.title,p.body,requires),key());e.prepareEdit(w.token,page);
 const review=e.review(w.token,'Update optional vocabulary','Preserve instructions and their canonical route; change only the optional recommendation.',[],key());
 const publication=await publishEditor(e,w,review);e.tasks.finish(w.token,'success','Published the recommendation.',key());return publication;
}
async function retireDefinition(e:Engine,memoir:string,owner:string,root:string,definition:string,instruction:string) {
 const w=editor(e,memoir,owner,'Fold the optional vocabulary background into Instructions and retire the separate definition page.');
 for(const page of [root,definition,instruction])prepare(e,w.token,page);
 e.tasks.scratchpad(w.token,'Preserve the definition background in Instructions, retaining the older recommendation and page through history.',key());
 e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[root,definition,instruction],false,key());
 for(const page of [root,definition,instruction])e.prepareEdit(w.token,page);
 e.retirePage(w.token,definition,key());
 e.draft(w.token,instruction,markdown('Instructions',`${instructions.replace('while a separate vocabulary page can clarify unfamiliar terms.','and the vocabulary background below clarifies unfamiliar terms.')}\n\n## Vocabulary background\n\n${definitions}`),key());
 e.draft(w.token,root,markdown('Index',`${index}\n\n[[instructions]] explains work and its vocabulary background.`),key());
 for(const page of [root,definition,instruction])e.prepareEdit(w.token,page);
 const review=e.review(w.token,'Fold vocabulary into instructions','Keep all vocabulary context beside its practical use and preserve the earlier route in history.',[],key());
 await publishEditor(e,w,review);e.tasks.finish(w.token,'success','Published the combined instruction and retained the old vocabulary history.',key());
 assert.ok(e.store.get(instruction)!.data.body.endsWith(definitions),'Retirement retains the complete vocabulary background.');
}

test('historical reads require then-current ancestors, keep recommendations optional and grant no live credit',async()=>{
 const {e,m,s,a}=setup();try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  const definition=e.draft(seed.token,null,markdown('Definitions',definitions),key()).page;
  e.draft(seed.token,m.index,markdown('Index',`${index}\n\n[[definitions]] explains vocabulary.`),key());for(const p of [m.index,definition])e.prepareEdit(seed.token,p);save(e,seed,'Definitions');e.tasks.finish(seed.token,'success','Saved.',key());
  const other={index:definition};
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,other.index);
  const page=e.draft(w.token,null,markdown('Instructions',instructions),key()).page;
  e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[definitions]] explains terms. [[instructions]] explains work.`),key());e.prepareEdit(w.token,page);save(e,w,'Add instructions');e.tasks.finish(w.token,'success','Saved.',key());
  const pub=await recommend(e,m.memoir,s.token,page,[other.index]);
  const rev=e.publicationRead(s.token,pub).changes.find(c=>c.page===page)!.revision;
  const reader=e.contexts.open(a.token,key());prepare(e,reader.token,reader.entry);
  const result=e.historyRead(reader.token,page,rev);assert.equal(result.status,'withheld');if(result.status==='withheld')assert.deepEqual(result.missing.map(p=>p.page),[m.index]);
  historical(e,reader.token,page,rev);assert.equal(e.preparationStatus(reader.token,page).every(p=>!p.delivered),true);
  await recommend(e,m.memoir,s.token,page,[]);
  await retireDefinition(e,m.memoir,s.token,m.index,other.index,page);
  prepare(e,reader.token,page);
  assert.equal(e.historyRead(reader.token,page,rev).status,'delivered');
  assert.equal((e.passageHistory(reader.token,page,'shared definitions',rev) as any).status,'first_retained_version');
  assert.throws(()=>e.read(reader.token,other.index),{code:'page_retired'});
  assert.equal(e.historyRead(reader.token,other.index,e.store.list('revision',{parent:other.index}).at(-1)!.id).status,'retired');
  assert.equal(e.read(reader.token,page).status,'delivered');
 }finally{e.close();}
});

test('publication projection and history checks hide private global bindings and perform no writes on inspection',()=>{
 const f=fixture(),{e,page}=f;const reader=e.createAccount(f.m.memoir,'Ordinary reader'),s=e.contexts.open(reader.token,key());prepare(e,s.token,s.entry);try{
  const privateMemoir={memoir:f.m.editor,index:e.memoir(f.m.editor).data.index};
  const privateWorker=worker(e,privateMemoir.memoir);prepare(e,privateWorker.token,privateMemoir.index);e.prepareEdit(privateWorker.token,privateMemoir.index);e.draft(privateWorker.token,privateMemoir.index,markdown('Index',`${privateContext}\n\nA private secret that must not escape.`),key());const secret=save(e,privateWorker,'Secret summary');
  const w=worker(e,f.m.memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);e.draft(w.token,page,markdown('Delivery',`${delivery}\n\nDelivery instructions remain as in the prior record.`),key());const publicPub=save(e,w,'Public update');
  prepare(e,s.token,page);const writes=e.store.writes;const projected=e.publicationRead(s.token,publicPub);e.pageHistory(s.token,page);e.passageHistory(s.token,page,'Delivery instructions remain as in the prior record.');assert.equal(e.store.writes,writes);
  const concise=e.publicationRead(s.token,publicPub,true);assert.equal(concise.summaryOnly,true);assert.deepEqual(concise.changes,projected.changes);assert.deepEqual(concise.sources,projected.sources);assert.equal(e.store.writes,writes);
  assert.throws(()=>e.publicationRead(s.token,secret,true),/unavailable/);
  assert.equal(JSON.stringify(projected).includes(privateMemoir.index),false);assert.equal('grants' in projected,false);assert.equal('revisions' in projected,false);
  assert.throws(()=>e.publicationRead(s.token,secret),/unavailable/);assert.throws(()=>e.publicationRead(s.token,'pub_unknown'),/unavailable/);
  const privateRevision=e.store.list('revision',{parent:privateMemoir.index}).at(-1)!.id;
  // Private and unknown records get the same refusal, which names neither.
  const refusal=(call:()=>unknown)=>{try{call();}catch(error){return error as MemoirError;}assert.fail('expected a refusal');};
  for(const [hidden,unknown] of [[()=>e.historyRead(s.token,privateMemoir.index,privateRevision),()=>e.historyRead(s.token,'p_unknown','rev_unknown')],
    [()=>e.passageHistory(s.token,privateMemoir.index,'secret'),()=>e.passageHistory(s.token,'p_unknown','secret')]]){
   const a=refusal(hidden),b=refusal(unknown);assert.equal(a.code,'unavailable');assert.equal(a.message,b.message);
   assert.doesNotMatch(a.message,new RegExp(`${privateMemoir.index}|${privateRevision}|secret`,'i'));
  }
 }finally{e.close();}
});
