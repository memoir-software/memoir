import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {workerTools} from '../src/runner.ts';
import {longIds} from '../src/handles.ts';
import {CITED_MORE_SAVED_RETIRING} from '../src/refusals.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {setup,worker,extendPage,prepare,markdown,seedRequires,source as admit,sendMemory,sendReport,fixtureScribe,pendingBatch} from './helpers.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Checked the supplied supplier testimony.',preservation:'Move the complete useful instruction with attribution.',connections:'Repair local links and requirements; keep the same evidence.'};
const delivery = 'Delivery instructions guide workshop setup. This subject concerns how volunteers interpret a supplier’s delivery conditions while preparing a workshop, rather than the venue’s address or a general promise that every delivery will arrive on time. The useful distinction is between what the supplier actually instructed and what a later planner infers from it. The account below keeps that attribution visible so a reader checking a deadline can return to the retained testimony and distinguish an operational constraint from surrounding planning context.';
const index = 'Workshop setup has its own delivery instructions. This memoir organizes the context needed to prepare a fictional workshop, with operational constraints kept distinct from the orientation a new volunteer needs. The index explains where that knowledge belongs so people can find practical guidance without treating a route description as the complete instruction. Detailed pages carry the relevant testimony and qualifications, while this opening supplies the shared setting for delivery planning and the broader organization used to make that guidance discoverable.';
const operations = 'Operations connect the practical constraints that workshop volunteers need when preparing shared sessions. A supplier’s instruction describes a condition on delivery, while an organizer’s expectation describes a plan that may still change. Keeping those forms of knowledge together makes it possible to check whether a proposed arrangement respects the known conditions without mistaking an estimate for a confirmation. This subject preserves attributed instructions and their supporting evidence, and gives later qualifications a place beside the guidance they affect. It does not establish a venue address or authorize activities beyond the supplied testimony.';
const namesake = 'Delivery now describes distributing finished workshop pieces to their recipients, a different subject from receiving supplies for workshop setup. Volunteers use this page to distinguish outgoing packages from incoming materials, because the same everyday word can describe both activities. An instruction about receiving equipment does not automatically govern the later dispatch of completed pieces. This page supplies the context for that distinction without asserting a courier booking, a confirmed collection time or a new deadline. Its reuse of a familiar heading creates no continuity with the earlier retired receiving instructions.';
const routes = 'Routes help workshop volunteers choose where to investigate an operational question before relying on a short description. A route introduces the subject at its destination; it does not reproduce the complete guidance or turn a supplier’s instruction into a general promise. A reader checking an arrangement still needs the destination’s current context and the testimony behind the relevant constraint. These navigation notes distinguish finding practical guidance from making a booking or approving a schedule. They can be revised when a subject moves while preserving the distinction between receiving supplies and distributing finished pieces.';
function finishEditor(e:Engine,w:{token:string;task:string},text:string){
 for(const child of e.store.list('task',{parent:w.task}).filter(x=>x.data.role==='reviewer'&&x.state==='finished'))e.tasks.inspectResult(w.token,child.id);
 return e.tasks.finish(w.token,'success',text,key());
}

test('batches naming a page keep its identity after retirement; each pending batch becomes its own task',()=>{
 const f=fixture(),{e,m,s,page}=f;try{
  prepare(e,s.token,m.index);
  const sent=Array.from({length:2},()=>sendMemory(e,s.token,'Retain a later delivery qualification.',{pages:['delivery']}));
  const w=start(f),st=stage(f,w);approve(e,st.r);e.publish(w.token,st.r.token,key());finishEditor(e,w,'Retired with useful meaning preserved.');
  for(const x of sent)assert.deepEqual(e.store.get(x.batch)!.data.items[0].pages,[{page,revision:f.snapshot,name:'delivery'}]);
  const launched=[e.tasks.launchBatch(pendingBatch(e,m.memoir,'report')!,key()),e.tasks.launchBatch(pendingBatch(e,m.memoir,'report')!,key())];
  assert.deepEqual(launched.map(l=>e.store.get(l.task!)!.data.batch),sent.map(x=>x.batch));
  const run=e.tasks.start(launched[0].task!,key(),key());prepare(e,run.token,run.entry);
  assert.deepEqual(longIds(e.store,JSON.parse(e.batches.read(run.token).text).items[0].pages[0]),{page:'delivery',title:'Delivery',state:'retired',revisionAtSend:f.snapshot,contentRevisionAtSend:e.store.get(f.snapshot)!.data.page.revision});
  // Neither the retired relevant page nor legacy guidance adds preparation.
  assert.deepEqual(run.required,[]);
 }finally{e.close();}
});
function history(e:Engine,token:string,page:string,snapshot:string):any {
 let out=e.historyRead(token,page,snapshot);
 if(out.status==='withheld'){for(const p of out.missing)history(e,token,p.page,snapshot);out=e.historyRead(token,page,snapshot);}
 assert.equal(out.status,'delivered');return out;
}
function reviewer(e:Engine,r:ReturnType<Engine['review']>,skip?:string){
 const s=e.tasks.start(r.reviewers![0],key(),key());prepare(e,s.token,s.entry);const packet=e.reviewStage(s.token);
 function read(version:'old'|'proposed',page:string){let out=e.reviewPage(s.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(s.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));}
 for(const v of ['old','proposed'] as const)for(const p of packet[v])if(p.id!==skip)read(v,p.id);
 return {...s,packet,read};
}
function approve(e:Engine,r:ReturnType<Engine['review']>,inspect?:(s:ReturnType<typeof reviewer>)=>void){const s=reviewer(e,r);for(const source of s.packet.sources??[])e.sourceRead(s.token,source.id);inspect?.(s);e.reviewVerdict(s.token,r.token,true,checks,key());e.tasks.finish(s.token,'success','Compared original, replacement and evidence.',key());return s;}
function fixture(){
 const f=setup(),{e,m,s}=f,quote='The supplier says deliveries must end by 17:00.';
 const source=admit(e,s.token,'Supplier testimony',quote,m.memoir);
 const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const page=e.draft(w.token,null,markdown('Delivery',`${delivery}\n\n${quote}[^1]\n\n[^1]: ${source}`),key()).page;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\n[[delivery]] explains the supplier instructions.\n\n'+'Background that the task will organize. '.repeat(230)),key());
 for(const target of [m.index,page])e.prepareEdit(w.token,target);e.sourceRead(w.token,source);const r=e.review(w.token,'Save original','Retain supplier testimony.',[source],key()),pub=e.publish(w.token,r.token,key()).publication;e.tasks.finish(w.token,'success','Saved.',key());
 const snapshot=e.publicationRead(s.token,pub).changes.find(x=>x.page===page)!.revision;
 return {...f,page,source,quote,snapshot,originalPublication:pub};
}
function start(f:ReturnType<typeof fixture>){
 const {e,m,page}=f,task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);prepare(e,s.token,page);e.editor.attention(s.token);e.editor.consider(s.token,'Consolidate the delivery instruction and reduce the oversized index.',key());
 e.tasks.scratchpad(s.token,'Consolidate the delivery subject into Operations; preserve its instruction, source and historical trail.',key());e.reorganizationCheck(s.token,checks,key());e.reorganizationProtect(s.token,[m.index,page],false,key());return {...s,task};
}
function stage(f:ReturnType<typeof fixture>,w:ReturnType<typeof start>,extra?:{text:string;source:string}){
 const {e,m,page,quote,source}=f;
 e.sourceRead(w.token,source);if(extra)e.sourceRead(w.token,extra.source);
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const replacement=e.draft(w.token,null,markdown('Operations',`${operations}\n\n${quote}[^1]${extra?'\n\n'+extra.text+'[^scope]':''}\n\n[^1]: ${source}${extra?'\n[^scope]: '+extra.source:''}`),key()).page;
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index+'\n\n[[operations]] explains operational constraints.'),key());
 e.prepareEdit(w.token,page);const retirement=e.retirePage(w.token,page,key());for(const target of [m.index,page,replacement])e.prepareEdit(w.token,target);const r=e.review(w.token,'Consolidate delivery','Move the complete instruction into Operations and retire the former container.',[source,...(extra?[extra.source]:[])],key());
 return {replacement,retirement,r};
}
test('retirement is an atomic independently reviewed move; a fresh reader traces it to original testimony after reopening',()=>{
 const f=fixture();let e=f.e;try{
 const w=start(f),st=stage(f,w);assert.equal(e.store.get(f.page)!.state,'active');
 assert.throws(()=>e.publish(w.token,st.r.token,key()),/independent_review_required/);
 const v=reviewer(e,st.r,f.page);assert.ok(v.packet.retired.some((p:any)=>p.id===f.page));assert.ok(!v.packet.proposed.some((p:any)=>p.id===f.page));
 assert.throws(()=>e.reviewVerdict(v.token,st.r.token,true,checks,key()),/review_pages_unread/);
 v.read('old',f.page);e.reviewVerdict(v.token,st.r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked removed page and surviving meaning.',key());
 const op=key(),result=e.publish(w.token,st.r.token,op) as any;assert.deepEqual(e.publish(w.token,st.r.token,op),result);assert.equal(result.pageCounts.retired,1);assert.equal(result.protectionHeld,0);finishEditor(e,w,'Consolidated.');
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});const s=e.contexts.open(f.a.token,key());prepare(e,s.token,s.entry);prepare(e,s.token,st.replacement);
 assert.equal(e.find(s.token,f.m.memoir,'Delivery').matches.some(p=>p.id===f.page),false);
 let route:any;assert.throws(()=>e.read(s.token,f.page),(err:any)=>{assert.equal(err.code,'page_retired');route=JSON.parse(err.message);return true;});
 assert.equal(route.currentReadingCredit,false);const old=history(e,s.token,f.page,route.snapshot);assert.match(old.markdown,/deliveries must end/);
 const list=e.pageHistory(s.token,f.page);assert.equal(list.revisions[0].pageStatus,'retired');assert.equal(list.revisions[0].publication,result.publication);
 const tombstone=e.historyRead(s.token,f.page,list.revisions[0].revision);assert.equal(tombstone.status,'retired');assert.equal('markdown' in tombstone,false);
 const trace=e.passageHistory(s.token,st.replacement,f.quote) as any;assert.equal(trace.publication,result.publication);assert.equal(trace.crossPageLeads[0].page,f.page);
 const lead=trace.crossPageLeads[0];history(e,s.token,f.page,lead.revision);const origin=e.passageHistory(s.token,f.page,f.quote,lead.revision) as any;assert.equal(origin.publication,f.originalPublication);
 const evidence=e.publicationRead(s.token,origin.publication);assert.match(e.sourceRead(s.token,evidence.sources[0]).content,/17:00/);
 const exported=e.exportMemoir(s.token,f.m.memoir);assert.ok(!exported.pages.some(p=>p.id===f.page));assert.ok(exported.retirements.some(r=>r.parent===f.page));assert.ok(exported.revisions.some(r=>r.parent===f.page&&r.data.retired));
 assert.throws(()=>e.sourceReadReference(s.token,f.page,'1',old.contentRevision),(err:any)=>err.code==='page_retired');
 if(process.env.MEMOIR_RETIREMENT_EVIDENCE){const dir=process.env.MEMOIR_RETIREMENT_EVIDENCE;mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'investigation.json'),JSON.stringify({route,old,list,tombstone,trace,origin,evidence},null,2));writeFileSync(join(dir,'memory-export.json'),JSON.stringify(exported,null,2));}
 }finally{e.close();}
});
test('a sent batch survives retirement and name reuse; explicit historical preparation and current integration remain distinct',async()=>{
 const f=fixture(),{m,s,page,source}=f;let e=f.e;try{
 const request='Retain the supplier’s conditional Friday exception beside the receiving instructions, without treating approval as received.';
 const update='The supplier says Friday deliveries may arrive by 18:00 only after separate written approval; none has been received.';
 prepare(e,s.token,m.index);const sent=sendReport(e,s.token,request,{pages:['delivery'],sources:[{title:'Fictional supplier Friday exception',content:update}]});
 const accepted=structuredClone(e.store.get(sent.batch)!.data.items[0].pages[0]);
 assert.deepEqual(accepted,{page,revision:f.snapshot,name:'delivery'});
 // This deliberately explicit task requirement is stronger than an ordinary report hint.
 const task=fixtureScribe(e,m.memoir,{assignment:'Integrate the supplied qualification after investigating the required receiving instructions.',batch:sent.batch,required:[page]},key());
 const old=e.tasks.start(task.task,key(),key());prepare(e,old.token,old.entry);prepare(e,old.token,page);const firstPacket=JSON.parse(e.batches.read(old.token).text);
 assert.equal(firstPacket.items[0].text,request);const originalBinding=firstPacket.items[0].pages[0];
 e.tasks.handoff(old.token,'Investigate the required receiving instructions afresh, then integrate the conditional Friday exception in its current home.',key());
 const scopeText='The supplier clarifies that its delivery deadline concerns receiving workshop supplies, not dispatching completed pieces.';
 const scopeSource=admit(e,s.token,'Fictional supplier scope clarification',scopeText,m.memoir);
 const latestBody=delivery+'\n\n'+f.quote+'[^1]\n\n'+scopeText+'[^scope]\n\n[^1]: '+source+'\n[^scope]: '+scopeSource;
 const revise=worker(e,m.memoir);prepare(e,revise.token,page);e.sourceRead(revise.token,source);e.sourceRead(revise.token,scopeSource);e.prepareEdit(revise.token,page);e.draft(revise.token,page,markdown('Delivery',latestBody),key());
 const updated=e.publish(revise.token,e.review(revise.token,'Clarify receiving scope','Keep the supplier’s clarification with its instruction.',[source,scopeSource],key()).token,key());e.tasks.finish(revise.token,'success','Saved the supplier’s clarification.',key());
 const lastLive=e.latestRevision(page);assert.notEqual(lastLive,f.snapshot);assert.equal(e.publicationRead(s.token,updated.publication).changes.find(x=>x.page===page)!.revision,lastLive);
 const priorBody=operations+'\n\n'+f.quote+'[^1]\n\n'+scopeText+'[^scope]\n\n[^1]: '+source+'\n[^scope]: '+scopeSource;
 const reviewedPage=(token:string,version:'old'|'proposed',page:string,title:string,body:string)=>{const out=e.reviewPage(token,version,page);assert.equal(out.status,'delivered');assert.equal(out.markdown!.replace(/s-[a-z0-9]{6}/g,h=>e.store.get(h)?.parent??h),markdown(title,body)+'\n');};
 const oldIndex=e.page(m.index).body,shortIndex=index+'\n\n[[operations]] explains operational constraints.';
 const w=start(f),st=stage(f,w,{text:scopeText,source:scopeSource});approve(e,st.r,v=>{
  assert.deepEqual(v.packet.retired.map((x:{id:string})=>x.id),[page]);assert.deepEqual(v.packet.proposed.map(x=>x.id).sort(),[m.index,st.replacement].sort());
  reviewedPage(v.token,'old',m.index,'Index',oldIndex);reviewedPage(v.token,'old',page,'Delivery',latestBody);reviewedPage(v.token,'proposed',m.index,'Index',shortIndex);reviewedPage(v.token,'proposed',st.replacement,'Operations',priorBody);
  assert.equal(e.sourceRead(v.token,source).content,f.quote);assert.equal(e.sourceRead(v.token,scopeSource).content,scopeText);
 });const retired=e.publish(w.token,st.r.token,key());
 assert.equal(e.store.get(`retirement:${page}`)!.data.snapshot,lastLive);
 assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'New items must name current memory.',pages:['delivery']},key()),{code:'relevant_page'});
 // A genuinely unrelated page takes the old spelling through a second reviewed publication.
 prepare(e,w.token,m.index);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,m.index);
 const reused=e.draft(w.token,null,markdown('Delivery',namesake),key()).page;e.draft(w.token,m.index,markdown('Index',e.page(m.index).body+'\n\n[[delivery]] explains dispatching completed pieces.'),key());
 for(const target of [m.index,reused])e.prepareEdit(w.token,target);const rr=e.review(w.token,'Name the outgoing delivery subject','Keep receiving and dispatching as distinct subjects with separate identities.',[],key());approve(e,rr,v=>{
  reviewedPage(v.token,'old',m.index,'Index',shortIndex);reviewedPage(v.token,'proposed',m.index,'Index',shortIndex+'\n\n[[delivery]] explains dispatching completed pieces.');reviewedPage(v.token,'proposed',reused,'Delivery',namesake);
 });e.publish(w.token,rr.token,key());finishEditor(e,w,'Preserved receiving instructions in Operations and established a distinct outgoing delivery subject.');
 assert.notEqual(reused,page);assert.equal(e.page(reused).body,namesake);assert.equal(e.store.get(page)!.state,'retired');
 const next=e.tasks.start(task.task,key(),key());prepare(e,next.token,next.entry);assert.notEqual(next.session,old.session);assert.deepEqual(next.required,[page]);
 let required:any;const blocked=()=>assert.throws(()=>e.batches.read(next.token),(err:any)=>{assert.equal(err.code,'task_preparation');required=JSON.parse(err.message);assert.equal(required.status,'retired');assert.equal(required.page,page);assert.equal(required.snapshot,lastLive);return true;});blocked();
 const tools=workerTools(e,next.token,'report');
 const call=async(name:string,args:any)=>{const tool=tools.find(t=>t.name===name)!;const out=await tool.execute(key(),tool.prepareArguments!(args) as any);return JSON.parse((out.content[0] as any).text);};
 const readHistory=async(name:string,snapshot:string):Promise<any>=>{let out=await call('history_read',{page:name,snapshot});if(out.status==='withheld'){for(const missing of out.missing)await readHistory(missing.page,snapshot);out=await call('history_read',{page:name,snapshot});}assert.equal(out.status,'delivered');return out;};
 const normalize=(text:string)=>text.replace(/s-[a-z0-9]{6}/g,h=>e.store.get(h)?.parent??h);
 // Follow the accepted spelling and exact revision delivered before handoff, despite reuse.
 const atSend=await readHistory(originalBinding.page,originalBinding.revisionAtSend);
 assert.equal(normalize(atSend.markdown),markdown('Delivery',delivery+'\n\n'+f.quote+'[^1]\n\n[^1]: '+source)+'\n');assert.equal(atSend.currentReadingCredit,false);blocked();
 prepare(e,next.token,m.index);assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM credits WHERE session=? AND page=?').get(next.session,reused)!.n,0);
 const live=await call('read',{page:'delivery'});assert.equal(live.status,'delivered');assert.equal(live.markdown,markdown('Delivery',namesake)+'\n');blocked();
 // Neither the current namesake nor the send revision is the last-live task requirement.
 const atRetirement=await readHistory('delivery',lastLive);
 assert.equal(normalize(atRetirement.markdown),markdown('Delivery',latestBody)+'\n');assert.equal(atRetirement.currentReadingCredit,false);
 const packet=e.batches.read(next.token);assert.equal(packet.complete,true);const batch=JSON.parse(packet.text);assert.equal(batch.items.length,1);assert.equal(batch.items[0].text,request);
 assert.deepEqual(longIds(e.store,batch.items[0].pages[0]),{page:'delivery',title:'Delivery',state:'retired',revisionAtSend:f.snapshot,contentRevisionAtSend:e.store.get(f.snapshot)!.data.page.revision});
 assert.deepEqual(e.store.get(sent.batch)!.data.items[0].pages[0],accepted);
 const supplied=longIds(e.store,batch.sources).find((x:any)=>x.title==='Fictional supplier Friday exception');assert.ok(supplied);assert.equal(supplied.source,sent.sources[0]);
 // History opens evidence investigation, never current reading or writing credit.
 assert.throws(()=>e.prepareEdit(next.token,st.replacement),{code:'read_before_write'});
 prepare(e,next.token,m.index);
 assert.throws(()=>e.sourceReadReference(next.token,page,'1'),{code:'page_retired'});
 const originalHandle=atSend.markdown.match(/\[\^1\]: (s-[a-z0-9]{6})/)![1];const oldSource=await call('source_read',{source:originalHandle});assert.equal(oldSource.content,f.quote);assert.equal(longIds(e.store,oldSource).id,source);
 const scopeHandle=atRetirement.markdown.match(/\[\^scope\]: (s-[a-z0-9]{6})/)![1];const clarification=await call('source_read',{source:scopeHandle});assert.equal(clarification.content,scopeText);assert.equal(longIds(e.store,clarification).id,scopeSource);
 assert.equal(e.sourceRead(next.token,supplied.source).content,update);prepare(e,next.token,st.replacement);
 assert.equal(e.page(st.replacement).body,priorBody);
 const finalBody=priorBody+'\n\n'+update+'[^friday]\n\n[^friday]: '+supplied.source;
 e.prepareEdit(next.token,st.replacement);e.draft(next.token,st.replacement,markdown('Operations',finalBody),key());const r=e.review(next.token,'Integrate conditional Friday exception','Keep the receiving deadline, its scope clarification and the unapproved exception together in Operations.',[source,scopeSource,supplied.source],key());
 const publishKey=key(),saved=e.publish(next.token,r.token,publishKey);assert.deepEqual(e.publish(next.token,r.token,publishKey),saved);
 e.batches.confirm(next.token,{item:batch.items[0].item,result:'saved',pages:[st.replacement]},key());
 const completion='Integrated the conditional Friday exception into Operations, where receiving guidance now lives; written approval remains unreceived. The unrelated outgoing Delivery page was left intact.';
 const reply=completion+'\n\nItem 1: saved in “Operations” (operations).';
 const finishKey=key(),done=e.tasks.finish(next.token,'success',completion,finishKey);assert.deepEqual(e.tasks.finish(next.token,'success',completion,finishKey),done);
 assert.equal(e.store.list('publication',{parent:task.task}).length,1);assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(task.task)!.n),1);
 assert.equal(e.store.get(sent.batch)!.state,'replied');assert.equal(e.batches.wait(s.token,sent.batch).reply,reply);assert.equal(e.page(st.replacement).body,finalBody);assert.equal(e.page(reused).body,namesake);
 // A new report's plain name means the live namesake, not the accepted old identity.
 e.unsent.add(s.token,m.memoir,{kind:'report',text:'Inspect the current outgoing delivery subject.',pages:['delivery']},key());
 const newlySent=e.unsent.send(s.token,m.memoir,key());assert.equal(e.store.get(newlySent.batches[0].batch)!.data.items[0].pages[0].page,reused);
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,st.replacement);
 assert.equal(e.page(st.replacement).body,finalBody);assert.equal(e.read(reader.token,'delivery').id,reused);
 for(const [label,id,content] of [['1',source,f.quote],['scope',scopeSource,scopeText],['friday',supplied.source,update]]){const cited=e.sourceReadReference(reader.token,st.replacement,label).source;assert.equal(cited.id,id);assert.equal(cited.content,content);}
 assert.deepEqual(e.publicationRead(reader.token,saved.publication).changes.map(x=>x.page),[st.replacement]);history(e,reader.token,page,lastLive);assert.equal(e.pageHistory(reader.token,page).revisions[0].publication,retired.publication);
 assert.equal(e.store.get(sent.batch)!.data.reply.text,reply);assert.deepEqual(e.store.get(sent.batch)!.data.items[0].pages[0],accepted);
 assert.equal(e.store.list('publication',{parent:task.task}).length,1);assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(task.task)!.n),1);assert.equal(e.store.get(page)!.state,'retired');assert.equal(e.page(reused).body,namesake);
 }finally{e.close();}
});
test('retirement refuses ordinary authority, index removal and unrepaired local canonical links',()=>{
 const f=fixture(),{e,m,page}=f;try{
 const ordinary=worker(e,m.memoir);prepare(e,ordinary.token,page);e.prepareEdit(ordinary.token,page);assert.throws(()=>e.retirePage(ordinary.token,page,key()),/reorganization_required/);assert.ok(!workerTools(e,ordinary.token,'report').some(t=>t.name==='page_retire'));
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);e.prepareEdit(seed.token,e.store.unit.ordinary.root);const dependent=e.draft(seed.token,null,markdown('Dependent','Workshop recommendations help volunteers decide which additional context may be useful for a particular planning question. They are suggestions to investigate, rather than prerequisites that every reader must follow. Receiving instructions can help a volunteer checking a delivery arrangement, while another reader may need only the general workshop orientation. The page distinguishes choosing a useful subject from treating that choice as a source of authority. It keeps a reason to look for relevant guidance without duplicating the supplier’s exact instruction or claiming that navigation alone establishes a confirmed plan.'),key()).page;
 e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${dependent}]] explains them.`),key());for(const target of [m.index,dependent])e.prepareEdit(seed.token,target);e.publish(seed.token,e.review(seed.token,'Add dependent','Fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());seedRequires(e,dependent,[page]);
 const w=start(f);assert.throws(()=>e.retirePage(w.token,m.index,key()),/index_retirement/);e.prepareEdit(w.token,page);const result=e.retirePage(w.token,page,key());assert.ok(result.incoming.some(p=>p.id===m.index));
 assert.throws(()=>e.review(w.token,'Retire','Must repair links.',[],key()),/link_target/);assert.equal(e.store.get(page)!.state,'active');
 // Retained recommendations are advisory; removing the canonical link is enough.
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[${dependent}]] explains how to choose additional planning context.`),key());e.prepareEdit(w.token,page);const proposal=e.review(w.token,'Retire','Keep the retained recommendation as historical navigation.',[],key());assert.ok(proposal.reviewers?.length);const v=reviewer(e,proposal);e.tasks.finish(v.token,'unable','This fixture deliberately abandons the proposed retirement.',key());
 e.revertDraft(w.token,page,key());assert.equal(e.store.get(`${w.task}:retire:${page}`)!.state,'reverted');assert.equal(e.read(w.token,page).status,'delivered');
 e.reorganizationAbandon(w.token,'Keep the published organization.',key());assert.equal(e.store.get(page)!.state,'active');assert.equal(e.store.list('publication',{parent:w.task}).length,0);assert.equal(e.store.get(`freeze:${page}`)!.state,'released');
 }finally{e.close();}
});
test('reverted retirement invalidates approval; retirement and its protection survive a fresh context and reopening',async()=>{
 const f=fixture();let e=f.e;try{
 const w=start(f),st=stage(f,w),first=approve(e,st.r);
 const original=e.page(f.page).body,replacement=e.store.get(`${w.task}:${st.replacement}`)!.data.body;
 e.revertDraft(w.token,f.page,key());
 assert.throws(()=>e.publish(w.token,st.r.token,key()),(error:any)=>{
  assert.equal(error.code,'stale_review');const refusal=JSON.parse(error.message);
  assert.equal(refusal.publicationCreated,false);
  assert.ok(refusal.changed.some((p:any)=>p.page===f.page&&p.change==='retirement withdrawn'));return true;
 });
 assert.equal(e.store.get(f.page)!.state,'active');assert.equal(e.page(f.page).body,original);
 assert.equal(e.store.get(st.replacement),undefined);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 assert.equal(e.store.get(`freeze:${f.page}`)!.state,'active');
 e.prepareEdit(w.token,f.page);e.retirePage(w.token,f.page,key());
 e.tasks.handoff(w.token,'Retained stage needs fresh preparation and rechecking of the restored retirement.',key());
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});const next=e.tasks.start(w.task,key(),key());
 assert.notEqual(next.session,w.session);prepare(e,next.token,next.entry);prepare(e,next.token,f.m.index);
 const call=namedWorker(e,next.token),missing=await taskRefusal(call,'source_read',{source:f.source});
 assert.equal(missing.missing.length,1);assert.equal(missing.nextRead.arguments.page,'workshop-editor-memory:index');
 assert.equal((await call(missing.nextRead.operation,missing.nextRead.arguments)).status,'delivered');
 for(const page of next.required)prepare(e,next.token,page);
 assert.equal(e.store.get(`${w.task}:retire:${f.page}`)!.state,'active');
 assert.equal(e.store.get(`${w.task}:retire:${f.page}`)!.data.snapshot,f.snapshot);
 assert.equal(e.store.get(`freeze:${f.page}`)!.state,'active');assert.equal(e.store.get(`freeze:${f.page}`)!.actor,w.task);
 // The resumed writer reads both the published original and the retained branch.
 await call('base_read',{page:'index'});await call('base_read',{page:'delivery (retired)'});
 for(const page of ['index','delivery','operations'])await call('edit_prepare',{page});
 const draft=await call('draft_read',{page:'operations'});
 assert.equal(draft.markdown.replace(/s-[a-z0-9]{6}/g,(h:string)=>e.store.get(h)?.parent??h),markdown('Operations',replacement)+'\n');
 assert.equal((await call('source_read',{source:f.source})).content,f.quote);
 const r=e.review(next.token,'Consolidate delivery','Preserve the supplier instruction in Operations and retire the former container after fresh preparation.',[f.source],key());
 // Restoring the exact candidate retains its reviewer and bounded review history.
 assert.deepEqual(r.reviewers,st.r.reviewers);const packet=e.reviewStage(first.token);
 const read=(version:'old'|'proposed',page:string):void=>{let out=e.reviewPage(first.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(first.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));};
 for(const {version,page} of packet.reads)assert.equal(e.reviewPage(first.token,version,page).status,'delivered');
 assert.deepEqual(packet.retired.map((p:any)=>p.id),[f.page]);
 e.reviewVerdict(first.token,r.token,true,checks,key());e.tasks.finish(first.token,'success','Rechecked the restored retirement.',key());
 const operation=key(),saved=e.publish(next.token,r.token,operation);assert.deepEqual(e.publish(next.token,r.token,operation),saved);
 finishEditor(e,{token:next.token,task:w.task},'Published the retained retirement after fresh preparation and review.');
 assert.equal(e.tasks.status(w.task).state,'finished');assert.equal(e.store.get(f.page)!.state,'retired');
 assert.equal(e.page(st.replacement).body,replacement);assert.equal(e.store.get(`freeze:${f.page}`)!.state,'released');
 assert.equal(e.store.list('publication',{parent:w.task}).length,1);
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});
 assert.equal(e.store.get(f.page)!.state,'retired');assert.equal(e.page(st.replacement).body,replacement);
 assert.equal(e.store.get(`freeze:${f.page}`)!.state,'released');assert.equal(e.tasks.status(w.task).state,'finished');
 assert.equal(e.store.list('publication',{parent:w.task}).length,1);
 }finally{e.close();}
});
test('a staged retirement counts as the published page it removes: a citation moved out of it is no longer listed, and reverting the retirement lists it again',()=>{
 const f=fixture(),{e,m,page,quote,source}=f;try{
 const w=start(f);e.sourceRead(w.token,source);
 const merged=(lead:string)=>markdown('Index',`${index}\n\n${lead} ${quote}[^1]\n\n[^1]: ${source}`);
 // The cited sentence moves into the Index, which no longer links the page it left.
 e.prepareEdit(w.token,m.index);const first=e.draft(w.token,m.index,merged('The delivery instruction now lives here.'),key());
 assert.deepEqual(first.citedMoreOften,{sources:[source],message:CITED_MORE_SAVED_RETIRING});
 // Staging the retirement of the page it left returns no list; the next save has none.
 e.prepareEdit(w.token,page);assert.equal('citedMoreOften' in e.retirePage(w.token,page,key()),false);
 assert.deepEqual(e.draftCitations(w.token,0).citedMoreOften.sources,[]);
 e.prepareEdit(w.token,m.index);const second=e.draft(w.token,m.index,merged('The supplier instruction now lives here.'),key());
 assert.equal('citedMoreOften' in second,false,'The retired page\'s citation is on the published side of the count.');
 // A revert counts the staged retirement as a save does: reverting another draft lists nothing.
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const other=e.draft(w.token,null,markdown('Operations',operations),key()).page;
 assert.deepEqual(e.revertDraft(w.token,other,key()),{page:other,status:'reverted'});
 // Reverting the retirement puts the page back beside the draft that copied its citation.
 assert.deepEqual(e.revertDraft(w.token,page,key()),{page,status:'reverted',citedMoreOften:first.citedMoreOften});
 assert.deepEqual(e.draftCitations(w.token,0).citedMoreOften.sources,[source]);
 // With the retirement staged again, the review needs no source for the moved citation.
 e.prepareEdit(w.token,page);e.retirePage(w.token,page,key());for(const target of [m.index,page])e.prepareEdit(w.token,target);
 const r=e.review(w.token,'Merge delivery','Move the supplier instruction into the Index and retire its former page.',[],key());
 assert.equal(typeof r.token,'string');assert.equal(r.reviewers!.length,1);
 }finally{e.close();}
});
test('a draft revert never refuses for the citation count: a writer holding a draft on a page another writer retired still reverts',()=>{
 const f=fixture(),{e,m,page}=f;try{
 const ordinary=worker(e,m.memoir);
 for(const target of [m.index,page]){prepare(e,ordinary.token,target);e.prepareEdit(ordinary.token,target);e.draft(ordinary.token,target,markdown(e.store.get(target)!.data.title,e.store.get(target)!.data.body+'\n\nAn earlier draft.'),key());}
 const w=start(f),st=stage(f,w);approve(e,st.r);e.publish(w.token,st.r.token,key());
 // While a draft stays on the retired page the count cannot be made; the
 // revert of the other draft says nothing of it and succeeds, as before.
 assert.deepEqual(e.revertDraft(ordinary.token,m.index,key()),{page:m.index,status:'reverted'});
 assert.deepEqual(e.revertDraft(ordinary.token,page,key()),{page,status:'reverted'});
 }finally{e.close();}
});
test('stale ordinary drafts cannot resurrect retired pages or silently retarget a bound old name',()=>{
 const f=fixture(),{e,m,page}=f;try{
 const ordinary=worker(e,m.memoir);prepare(e,ordinary.token,page);e.prepareEdit(ordinary.token,page);e.draft(ordinary.token,page,markdown('Delivery',e.store.get(page)!.data.body+'\n\nAn earlier draft.'),key());
 const w=start(f),st=stage(f,w);approve(e,st.r);e.publish(w.token,st.r.token,key());
 assert.throws(()=>e.review(ordinary.token,'Stale','Cannot resurrect.',[],key()),/retired/);e.revertDraft(ordinary.token,page,key());
 prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,e.store.unit.ordinary.root);const reused=e.draft(w.token,null,markdown('Delivery',namesake),key()).page;e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${reused}]] describes the new subject.`),key());for(const target of [m.index,reused])e.prepareEdit(w.token,target);const r=e.review(w.token,'Reuse name','Keep distinct identities.',[],key());approve(e,r);e.publish(w.token,r.token,key());
 assert.throws(()=>e.read(ordinary.token,page),(err:any)=>err.code==='page_retired');assert.notEqual(reused,page);
 }finally{e.close();}
});
test('review: a report\'s relevant page cannot disclose a private page revision',()=>{
 const f=fixture(),{e,m,s}=f;try{
 prepare(e,s.token,m.index);
 assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'A report with an inaccessible page.',pages:['private-project:index']},key()),(err:any)=>err.code==='relevant_page');
 e.unsent.add(s.token,m.memoir,{kind:'report',text:'An ordinary report.',pages:['delivery']},key());
 const sent=e.unsent.send(s.token,m.memoir,key());assert.equal(e.store.get(sent.batches[0].batch)!.data.items[0].pages[0].revision,f.snapshot);
 }finally{e.close();}
});
test('review: a relevant page must be a current page, not an arbitrary record',()=>{
 const f=fixture(),{e,m,s}=f;try{
 prepare(e,s.token,m.index);
 for(const page of ['p_unknown',f.snapshot])assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'A report with an unknown page.',pages:[page]},key()),(err:any)=>err.code==='relevant_page');
 }finally{e.close();}
});
test('review: retiring an automatic size target can finish through its historical preparation',()=>{
 const f=setup(),{e,m,s}=f;try{
 const narrative='Workshop observations preserve what volunteers reported about preparing shared sessions. An observation describes the experience of its witness; it does not establish a universal rule for every workshop or a promise about later events. Repeated copies of the same account add reading effort without adding independent evidence. Keeping the useful statement once, with its attribution and retained source, lets a later reader distinguish the reported experience from broader conclusions that it cannot support. This subject gives that experience a lasting home while leaving room for later qualifications or different testimony.';
 const quote='A volunteer reports that labeling the supply boxes helped during one fictional workshop.';
 const source=admit(e,s.token,'Fictional volunteer observation',quote,m.memoir);
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 const original=narrative+'\n\n'+quote+'[^1]\n\n[^1]: '+source;
 const page=e.draft(seed.token,null,markdown('Large',original),key()).page;
 e.draft(seed.token,m.index,markdown('Index',index+'\n\n[[large]] explains the retained observation.'),key());
 for(const target of [m.index,page])e.prepareEdit(seed.token,target);e.sourceRead(seed.token,source);
 const sr=e.review(seed.token,'Retain an observation','Keep the volunteer’s reported experience with its evidence.',[source],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Seeded the observation.',key());
 extendPage(e,m.memoir,page,markdown('Large',narrative+'\n\n'+(quote+' ').repeat(100)+'[^1]\n\n[^1]: '+source));
 assert.ok(e.page(page).body.length>8000);
 const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,run=e.tasks.start(task,key(),key());prepare(e,run.token,run.entry);for(const required of run.required)prepare(e,run.token,required);prepare(e,run.token,page);
 e.editor.attention(run.token);e.editor.consider(run.token,'Preserve the repeated volunteer observation once in a smaller subject.',key());
 e.tasks.scratchpad(run.token,'Preserve the exact attributed observation and source under Observations; retire the oversized redundant container and retain historical investigation.',key());
 e.reorganizationCheck(run.token,checks,key());e.reorganizationProtect(run.token,[m.index,page],false,key());e.sourceRead(run.token,source);
 e.prepareEdit(run.token,m.index);const replacement=e.draft(run.token,null,markdown('Observations',original),key()).page;
 e.draft(run.token,m.index,markdown('Index',index+'\n\n[[observations]] explains the retained volunteer experience.'),key());
 prepare(e,run.token,page);e.prepareEdit(run.token,page);e.retirePage(run.token,page,key());
 for(const target of [m.index,page,replacement])e.prepareEdit(run.token,target);
 const r=e.review(run.token,'Consolidate the observation','Retain the same reported experience once with its source and a discoverable current route.',[source],key());approve(e,r);
 const saved=e.publish(run.token,r.token,key());assert.equal(e.page(replacement).body,original);assert.ok(e.page(replacement).body.length<=4000);assert.equal(e.store.get(page)!.state,'retired');
 assert.deepEqual(saved.sizeTarget,{maximum:4000,conditionSatisfied:true,retired:true,reducedIn:saved.publication});
 const route=e.store.get(`retirement:${page}`)!.data,old=history(e,run.token,page,route.snapshot);assert.equal(old.currentReadingCredit,false);assert.ok(old.markdown.length>8000);
 prepare(e,run.token,replacement);assert.equal(e.read(run.token,replacement).status,'delivered');assert.equal(e.sourceReadReference(run.token,replacement,'1').source.content,quote);
 finishEditor(e,{token:run.token,task},'Preserved the supported observation and retired its oversized container.');assert.equal(e.tasks.status(task).state,'finished');
 assert.equal(e.store.get(`freeze:${page}`)!.state,'released');assert.equal(e.store.list('publication',{parent:task}).length,1);
 assert.equal(e.publicationRead(s.token,saved.publication).changes.find(p=>p.page===replacement)!.revision,e.latestRevision(replacement));
 assert.equal(e.editor.candidates(m.memoir).some(p=>p.page===page),false);
 }finally{e.close();}
});

test('failed retirement publication rolls back surviving writes, retirement, protection and receipt together',()=>{
 const f=fixture(),{e,m,page}=f;try{
 const w=start(f),st=stage(f,w);approve(e,st.r);const before=e.store.get(m.index)!.data,put=e.store.put.bind(e.store),op=key();
 e.store.put=(r:any)=>{if(r.kind==='retirement')throw new Error('injected storage failure');put(r);};
 assert.throws(()=>e.publish(w.token,st.r.token,op),/injected storage failure/);e.store.put=put;
 assert.deepEqual(e.store.get(m.index)!.data,before);assert.equal(e.store.get(page)!.state,'active');assert.equal(e.store.get(st.replacement),undefined);assert.equal(e.store.get(`freeze:${page}`)!.state,'active');assert.equal(e.store.get(st.r.token)!.state,'active');
 const result=e.publish(w.token,st.r.token,op);assert.equal(e.store.get(page)!.state,'retired');assert.deepEqual(e.publish(w.token,st.r.token,op),result);
 }finally{e.close();}
});
test('retirement cannot orphan children and citation loss still produces the original passage warning',()=>{
 const f=fixture(),{e,m,page,source}=f;try{
 const seed=worker(e,m.memoir);prepare(e,seed.token,page);e.prepareEdit(seed.token,page);e.prepareEdit(seed.token,e.store.unit.ordinary.root);const child=e.draft(seed.token,null,markdown('Child','Receiving details belong with the workshop’s practical planning context. This page provides a place for qualifications that become relevant when volunteers apply a supplier’s instruction to a particular delivery, without making those details part of the general orientation every reader needs. Its meaning depends on the workshop setting and the distinction between reported conditions and confirmed arrangements. Moving this subject should preserve that context and leave a discoverable route to it. A change in its parent does not establish a new delivery promise or replace the evidence for the supplier’s original instruction.'),key()).page;e.prepareEdit(seed.token,page);e.draft(seed.token,page,markdown('Delivery',e.store.get(page)!.data.body+`\n\n[[${child}]] explains details.`),key());for(const target of [m.index,page,child])e.prepareEdit(seed.token,target);const sr=e.review(seed.token,'Add child','Fictional child.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved child.',key());
 const w=start(f);prepare(e,w.token,child);e.prepareEdit(w.token,child);e.reorganizationProtect(w.token,[child],false,key());e.prepareEdit(w.token,page);e.retirePage(w.token,page,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',index),key());
 assert.throws(()=>e.review(w.token,'Retire','Must retain children.',[],key()),(error:any)=>{assert.equal(error.code,'unplaced_page');assert.equal(JSON.parse(error.message).page.id,child);return true;});
 assert.equal(e.store.get(page)!.state,'active');assert.equal(e.page(child).parent,page);assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[${child}]] explains receiving details.`),key());prepare(e,w.token,child);e.prepareEdit(w.token,child);
 e.prepareEdit(w.token,page);const r=e.review(w.token,'Review proposed retirement','Reviewer must assess whether the supplier meaning was lost.',[],key());assert.equal(r.warnings.length,1);assert.equal(r.warnings[0].source,source);assert.match(r.warnings[0].passages[0].passage,/17:00/);assert.ok(r.candidate.some(p=>p.id===child));assert.deepEqual((r.structure as any).pages.find((p:any)=>p.id===child).parent,{old:page,new:m.index});
 assert.equal(e.store.list('publication',{parent:w.task}).length,0);assert.equal(e.store.get(page)!.state,'active');
 // No semantic approval: the warning is evidence to examine, not a license to erase.
 const v=reviewer(e,r);e.tasks.finish(v.token,'unable','The proposed retirement does not preserve the supplier instruction.',key());
 e.reorganizationAbandon(w.token,'The proposed removal has not established preservation of the supplier instruction.',key());
 assert.equal(e.page(child).parent,page);assert.equal(e.store.get(page)!.state,'active');assert.equal(e.store.get(`freeze:${page}`)!.state,'released');
 }finally{e.close();}
});
test('a held named-link draft cannot follow a reused spelling after its bound target retires',()=>{
 const f=fixture(),{m,page}=f;let e=f.e;try{
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);e.prepareEdit(seed.token,e.store.unit.ordinary.root);const ref=e.draft(seed.token,null,markdown('Routes',routes+'\n\n→ [[delivery]] explains receiving instructions.'),key()).page;e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${ref}]] explains routes.`),key());for(const target of [m.index,ref])e.prepareEdit(seed.token,target);const sr=e.review(seed.token,'Add route','Fictional reference.',[],key());e.publish(seed.token,sr.token,key());e.tasks.finish(seed.token,'success','Saved route.',key());
 const ordinary=worker(e,m.memoir);prepare(e,ordinary.token,ref);e.prepareEdit(ordinary.token,ref);const old=e.store.get(ref)!.data.body;e.prepareEdit(ordinary.token,ref);e.draft(ordinary.token,ref,markdown('Routes',old+'\n\nAn unfinished addition.'),key());
 const w=start(f);prepare(e,w.token,ref);e.prepareEdit(w.token,ref);e.reorganizationProtect(w.token,[ref],false,key());e.prepareEdit(w.token,ref);e.draft(w.token,ref,markdown('Routes',routes+'\n\n→ [[operations]] explains receiving instructions.'),key());e.prepareEdit(w.token,e.store.unit.ordinary.root);const replacement=e.draft(w.token,null,markdown('Operations',`${operations}\n\n${f.quote}[^1]\n\n[^1]: ${f.source}`),key()).page;e.prepareEdit(w.token,page);e.retirePage(w.token,page,key());e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',`${index}\n\n[[${replacement}]] explains operations.\n[[${ref}]] explains routes.`),key());
 for(const target of [m.index,page,ref,replacement])e.prepareEdit(w.token,target);const r=e.review(w.token,'Consolidate','Repair the route and preserve instructions.',[f.source],key());approve(e,r);e.publish(w.token,r.token,key());
 e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());e.prepareEdit(w.token,e.store.unit.ordinary.root);const reused=e.draft(w.token,null,markdown('Delivery',namesake),key()).page;e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${reused}]] describes the new subject.`),key());for(const target of [m.index,reused])e.prepareEdit(w.token,target);const rr=e.review(w.token,'Reuse name','New identity.',[],key());approve(e,rr);e.publish(w.token,rr.token,key());
 prepare(e,ordinary.token,ref);e.prepareEdit(ordinary.token,ref);assert.throws(()=>e.draft(ordinary.token,ref,markdown('Routes',old+'\n\nAn updated addition.'),key()),/since retired\. Reread this page: that link now shows as \[\[delivery \(retired\)\]\]/);
 assert.equal(e.store.get(`${ordinary.session}:${ref}`)!.data.links[0].target,page);
 // Once shown as retired, the old link cannot be kept, and the plain name links the live page (#954).
 assert.equal(e.page(reused).body,namesake);assert.equal(e.store.list('publication',{parent:ordinary.task}).length,0);
 const shown=e.draftRead(ordinary.token,ref).markdown!;assert.match(shown,/→ \[\[delivery \(retired\)\]\] explains receiving instructions/);
 assert.throws(()=>e.draft(ordinary.token,ref,shown+'\n\nAn updated addition.',key()),{code:'retired_link'});
 e.prepareEdit(ordinary.token,ref);const finalBody=routes+'\n\n→ [[operations]] explains receiving instructions.\n\n→ [[delivery]] explains dispatching finished pieces.';
 e.draft(ordinary.token,ref,markdown('Routes',finalBody),key());assert.deepEqual(e.store.get(`${ordinary.session}:${ref}`)!.data.links.map((l:any)=>l.target),[replacement,reused]);
 const final=e.review(ordinary.token,'Distinguish the two delivery subjects','Retain the receiving route and explicitly link the unrelated outgoing subject after inspecting the retired marker.',[],key()),op=key(),saved=e.publish(ordinary.token,final.token,op);assert.deepEqual(e.publish(ordinary.token,final.token,op),saved);
 e.tasks.finish(ordinary.token,'success','Published explicit distinct routes.',key());finishEditor(e,w,'Preserved receiving instructions and created the separate outgoing subject.');
 assert.equal(e.page(ref).body,finalBody);assert.deepEqual(e.page(ref).links.map(l=>l.target),[replacement,reused]);assert.equal(e.store.get(page)!.state,'retired');
 assert.equal(e.store.list('publication',{parent:ordinary.task}).length,1);
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});const reader=e.contexts.open(f.a.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,ref);prepare(e,reader.token,replacement);
 assert.equal(e.page(ref).body,finalBody);assert.deepEqual(e.page(ref).links.map(l=>l.target),[replacement,reused]);assert.equal(e.store.get(page)!.state,'retired');
 assert.equal(e.sourceReadReference(reader.token,replacement,'1').source.content,f.quote);assert.equal(e.read(reader.token,'delivery').id,reused);
 assert.equal(e.store.list('publication',{parent:ordinary.task}).length,1);
 }finally{e.close();}
});


test('retired named references use their marker while old plain names use current lookup',()=>{
 const f=fixture(),{e,s,page}=f;try{
 prepare(e,s.token,f.m.index);assert.equal(e.read(s.token,'delivery').id,page);
 const w=start(f),st=stage(f,w);approve(e,st.r);e.publish(w.token,st.r.token,key());
 e.read(s.token,f.m.index);let route:any;
 assert.throws(()=>e.read(s.token,'[[delivery (retired)]]'),(err:any)=>{assert.equal(err.code,'page_retired');route=JSON.parse(err.message);return true;});
 assert.equal(route.page,page);assert.notEqual(route.page,st.replacement);
 const scribe=worker(e,f.m.memoir);assert.throws(()=>e.read(scribe.token,'delivery (retired)'),(err:any)=>err.code==='page_retired'&&JSON.parse(err.message).page===page);
 assert.throws(()=>e.preparationStatus(s.token,'delivery'),{code:'unavailable'});
 const old=history(e,s.token,route.nextRead.arguments.page,route.nextRead.arguments.snapshot);
 assert.match(old.markdown,/17:00/);assert.equal(old.currentReadingCredit,false);
 }finally{e.close();}
});
test('a link bound to a retired page reads as retired, and its plain name links the live page reusing it (#954)',()=>{
 const f=fixture(),{e,m,page}=f;try{
 const w=start(f);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.prepareEdit(w.token,page);e.retirePage(w.token,page,key());
 e.prepareEdit(w.token,e.store.unit.ordinary.root);const reused=e.draft(w.token,null,markdown('Delivery',namesake),key()).page;assert.notEqual(reused,page);
 const body=(text:string)=>markdown('Index',e.store.get(m.index)!.data.body.replace('[[delivery]] explains',`${text} explains`));
 // Copied from a view before the retirement, the old name is refused until reread.
 assert.throws(()=>e.draft(w.token,m.index,body('[[delivery]]'),key()),/Reread this page: that link now shows as \[\[delivery \(retired\)\]\]/);
 const shown=e.read(w.token,m.index) as any;assert.match(shown.markdown,/\[\[delivery \(retired\)\]\] explains/);
 assert.throws(()=>e.draft(w.token,m.index,body('[[delivery (retired)]]'),key()),{code:'retired_link'});
 e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,body('[[delivery]]'),key());assert.equal(e.store.get(`${w.task}:${m.index}`)!.data.links[0].target,reused);
 assert.equal(e.read(w.token,'[[delivery]]').id,reused);assert.equal(e.store.get(page)!.state,'active');assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 e.reorganizationAbandon(w.token,'This identity diagnostic deliberately leaves the published receiving instructions unchanged.',key());assert.equal(e.store.get(page)!.state,'active');
 }finally{e.close();}
});

// Use the named surface for recovery: raw page IDs bypass branch name lookup.
function namedWorker(e:Engine,token:string) {
 const tools=workerTools(e,token,'editor');
 return async(name:string,args:any,operation=key()):Promise<any>=>{
  const tool=tools.find(t=>t.name===name)!;
  const out=await tool.execute(operation,tool.prepareArguments!(args) as any);
  return JSON.parse((out.content[0] as any).text);
 };
}
async function taskRefusal(call:ReturnType<typeof namedWorker>,name:string,args:any) {
 let refusal:any;await assert.rejects(()=>call(name,args),(error:any)=>{
  assert.equal(error.code,'task_preparation');refusal=JSON.parse(error.message);return true;
 });return refusal;
}
async function namedHistory(call:ReturnType<typeof namedWorker>,args:any):Promise<any> {
 let out=await call('history_read',args);
 if(out.status==='withheld'){
  for(const missing of out.missing)await namedHistory(call,{page:missing.page,snapshot:args.snapshot});
  out=await call('history_read',args);
 }
 assert.equal(out.status,'delivered');assert.equal(out.currentReadingCredit,false);return out;
}

test('own staged required retirement recovers through emitted history, survives fresh continuation, and restores live preparation on revert',async()=>{
 const f=fixture(),{m,page,source}=f;let e=f.e;try{
 // Two real revisions distinguish the captured obligation from merely reading old evidence.
 const revise=worker(e,m.memoir);prepare(e,revise.token,page);e.sourceRead(revise.token,source);e.prepareEdit(revise.token,page);
 const annotation='The quoted sentence retains the supplier’s attribution.';
 const body=delivery+'\n\n'+f.quote+'[^1]\n\n'+annotation+'\n\n[^1]: '+source;
 e.draft(revise.token,page,markdown('Delivery',body),key());e.publish(revise.token,e.review(revise.token,'Clarify attribution','Explain the retained quotation without changing the instruction.',[source],key()).token,key());e.tasks.finish(revise.token,'success','Preserved attribution.',key());
 const snapshot=e.latestRevision(page);assert.notEqual(snapshot,f.snapshot);
 const task=e.editor.launch(m.memoir,{required:[page]},key()).task!,s=e.tasks.start(task,key(),key());
 prepare(e,s.token,s.entry);for(const required of s.required)prepare(e,s.token,required);
 let call=namedWorker(e,s.token);const before=await call('page_history',{page:'delivery'});
 const oldSnapshot=before.revisions.find((r:any)=>longIds(e.store,r.revision)===f.snapshot)!.revision;
 e.editor.attention(s.token);e.editor.consider(s.token,'Consolidate the receiving instruction and reduce the index.',key());
 await call('task_scratchpad',{text:'Preserve the supplier instruction and attribution in Operations, retire its former container, and reduce the index; success preserves exact sources and useful routes.'});
 e.reorganizationCheck(s.token,checks,key());e.reorganizationProtect(s.token,[m.index,page],false,key());e.sourceRead(s.token,source);e.prepareEdit(s.token,m.index);
 const replacementBody=operations+'\n\n'+f.quote+'[^1]\n\n'+annotation+'\n\n[^1]: '+source;
 const replacement=e.draft(s.token,null,markdown('Operations',replacementBody),key()).page;
 e.draft(s.token,m.index,markdown('Index',index+'\n\n[[operations]] explains the receiving instructions.'),key());prepare(e,s.token,page);e.prepareEdit(s.token,page);
 assert.equal((await call('page_retire',{page:'delivery'})).status,'retirement_drafted');
 const pending=await taskRefusal(call,'draft_revert',{page:'delivery'});
 assert.equal(pending.status,'retirement_drafted');assert.equal(pending.page,'delivery');assert.equal(pending.currentReadingCredit,false);assert.equal('publication' in pending,false);
 assert.deepEqual(longIds(e.store,pending.nextRead),{operation:'history_read',arguments:{page:'delivery',snapshot}});
 assert.equal(e.store.get(page)!.state,'active');
 await assert.rejects(()=>call('read',{page:'delivery'}),{code:'unavailable'});
 await assert.rejects(()=>call('base_read',{page:'delivery'}),{code:'unavailable'});
 await namedHistory(call,{page:'delivery',snapshot:oldSnapshot});
 assert.deepEqual((await taskRefusal(call,'source_read',{source})).nextRead,pending.nextRead);
 const withheld=await call(pending.nextRead.operation,pending.nextRead.arguments);
 assert.equal(withheld.status,'withheld');assert.deepEqual(withheld.missing.map((x:any)=>x.page),['index']);
 // Reading today's branch ancestor cannot stand in for the historical ancestor.
 await call('read',{page:'index'});assert.equal((await call(pending.nextRead.operation,pending.nextRead.arguments)).status,'withheld');
 const historical=await namedHistory(call,pending.nextRead.arguments);
 assert.equal(historical.markdown.replace(/s-[a-z0-9]{6}/g,(h:string)=>e.store.get(h)?.parent??h),markdown('Delivery',body)+'\n');
 assert.equal(e.credited(e.session(s.token),e.page(page)),false);
 await call('source_read',{source});
 // Another task's requirement remains current while this retirement is unpublished.
 const otherTask=fixtureEditor(e,m.memoir,'Inspect the current required receiving instruction.',[page],key());
 const other=e.tasks.start(otherTask.task,key(),key());prepare(e,other.token,other.entry);
 for(const required of other.required.filter(p=>p!==page))prepare(e,other.token,required);
 assert.equal(e.session(other.token).data.role,'editor');assert.notEqual(otherTask.task,task);
 const otherCall=namedWorker(e,other.token);await namedHistory(otherCall,pending.nextRead.arguments);
 const current=await taskRefusal(otherCall,'source_read',{source});
 assert.equal(current.status,undefined);assert.deepEqual(current.nextRead,{operation:'read',arguments:{page:'delivery'}});
 assert.equal((await otherCall('read',{page:'delivery'})).status,'delivered');await otherCall('source_read',{source});
 // This intact context can reuse its earlier read of the same restored branch.
 assert.equal((await call('draft_revert',{page:'delivery'})).status,'reverted');
 assert.equal((await call('read',{page:'delivery'})).status,'delivered');
 e.prepareEdit(s.token,page);assert.equal((await call('page_retire',{page:'delivery'})).status,'retirement_drafted');
 await call('session_handoff',{text:'Continue the retained retirement with fresh preparation and independent publication review.'});
 e.close();e=new Engine(f.path,undefined,{unit:f.unit});const next=e.tasks.start(task,key(),key());
 prepare(e,next.token,next.entry);for(const required of next.required.filter(p=>p!==page))prepare(e,next.token,required);
 call=namedWorker(e,next.token);const resumed=await taskRefusal(call,'source_read',{source});
 assert.deepEqual(resumed.nextRead,pending.nextRead);assert.equal(e.store.get(`freeze:${page}`)!.actor,task);assert.equal(e.store.get(`freeze:${page}`)!.state,'active');
 assert.equal(e.credited(e.session(next.token),e.page(page)),false);
 const reread=await namedHistory(call,resumed.nextRead.arguments);assert.equal(reread.markdown,historical.markdown);
 assert.equal(e.credited(e.session(next.token),e.page(page)),false);
 await call('source_read',{source});
 // The fresh context has historical credit only; reversion restores a live obligation.
 await call('draft_revert',{page:'delivery'});const restored=await taskRefusal(call,'source_read',{source});
 assert.deepEqual(restored.nextRead,{operation:'read',arguments:{page:'delivery'}});
 assert.equal((await call(restored.nextRead.operation,restored.nextRead.arguments)).status,'delivered');
 e.prepareEdit(next.token,page);await call('base_read',{page:'index'});await call('base_read',{page:'delivery'});await call('page_retire',{page:'delivery'});
 for(const target of ['index','delivery','operations'])await call('edit_prepare',{page:target});
 await call('read',{page:'operations'});assert.equal((await call('source_read',{source:historical.references['1']})).content,f.quote);
 const r=e.review(next.token,'Consolidate required receiving instructions','Preserve the instruction and attribution in Operations, retire Delivery, and reduce the index.',[source],key());approve(e,r);
 const op=key(),saved=await call('publication_commit',{token:r.token},op);assert.deepEqual(await call('publication_commit',{token:r.token},op),saved);
 assert.equal(e.store.get(page)!.state,'retired');assert.equal(e.page(replacement).body,replacementBody);assert.equal(e.store.list('publication',{parent:task}).length,1);assert.equal(e.store.get(`freeze:${page}`)!.state,'released');
 finishEditor(e,{token:next.token,task},'Preserved the instruction with exact evidence and retired its former container.');
 assert.equal(e.tasks.status(task).state,'finished');
 }finally{e.close();}
});

test('a staged namesake cannot satisfy the retired required identity or bypass other live requirements',async()=>{
 const f=fixture(),{e,m,page,source}=f;try{
 const task=e.editor.launch(m.memoir,{required:[page]},key()).task!,s=e.tasks.start(task,key(),key());
 prepare(e,s.token,s.entry);for(const required of s.required)prepare(e,s.token,required);
 let call=namedWorker(e,s.token);await call('task_scratchpad',{text:'Preserve receiving evidence in Operations and keep any outgoing Delivery subject distinct.'});
 e.editor.attention(s.token);e.editor.consider(s.token,'Consolidate the supplier instruction and shorten the index.',key());e.sourceRead(s.token,source);
 e.reorganizationCheck(s.token,checks,key());e.reorganizationProtect(s.token,[m.index,page],false,key());e.prepareEdit(s.token,m.index);
 const replacement=e.draft(s.token,null,markdown('Operations',operations+'\n\n'+f.quote+'[^1]\n\n[^1]: '+source),key()).page;
 e.draft(s.token,m.index,markdown('Index',index+'\n\n[[operations]] explains the supplier instruction.'),key());prepare(e,s.token,page);e.prepareEdit(s.token,page);
 await call('page_retire',{page:'delivery'});const pending=await taskRefusal(call,'source_read',{source});await namedHistory(call,pending.nextRead.arguments);
 await call('edit_prepare',{page:'index'});const reused=await call('draft_write',{page:null,markdown:markdown('Delivery',namesake)});
 await call('draft_write',{page:'index',markdown:markdown('Index',index+'\n\n[[operations]] explains receiving instructions.\n\n[[delivery]] explains outgoing pieces.')});
 await call('session_handoff',{text:'Keep the retired receiving identity distinct from the new outgoing Delivery draft.'});
 const next=e.tasks.start(task,key(),key());prepare(e,next.token,next.entry);call=namedWorker(e,next.token);
 const live=await taskRefusal(call,'source_read',{source});assert.ok(live.missing.some((p:any)=>p.page==='index'));assert.equal(live.status,undefined);
 for(const required of next.required.filter(p=>p!==page))prepare(e,next.token,required);
 const current=await call('read',{page:'delivery'});assert.equal(current.draft,true);assert.match(current.markdown,/distributing finished workshop pieces/);
 const old=await taskRefusal(call,'source_read',{source});assert.deepEqual(old.nextRead,pending.nextRead);
 const history=await namedHistory(call,old.nextRead.arguments);assert.match(history.markdown,/deliveries must end by 17:00/);assert.doesNotMatch(history.markdown,/distributing finished workshop pieces/);
 assert.equal((await call('source_read',{source:history.references['1']})).content,f.quote);
 assert.equal(e.credited(e.session(next.token),e.page(page)),false);
 assert.deepEqual(await call('reorganization_abandon',{reason:'This diagnostic has verified distinct identities without publishing the proposed arrangement.'}),{status:'unpublished_stage_abandoned',publishedPagesUnchanged:true});
 assert.equal(e.store.get(page)!.state,'active');assert.equal(e.page(page).body,delivery+'\n\n'+f.quote+'[^1]\n\n[^1]: '+source);assert.equal(e.store.list('publication',{parent:task}).length,0);
 assert.equal(e.store.get(`${task}:${replacement}`)!.state,'abandoned');assert.equal(reused.page,'delivery');
 }finally{e.close();}
});
