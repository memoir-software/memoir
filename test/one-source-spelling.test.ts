import test from 'node:test';
import assert from 'node:assert/strict';
import {workerTools} from '../src/runner.ts';
import {resolveHandle} from '../src/handles.ts';
import {setup,worker,prepare,markdown,source as admit,sendMemory} from './helpers.ts';
const key=()=>crypto.randomUUID();
const long=/\b(s|task)_[0-9a-f]{32}\b/;
const deliveryNarrative='Workshop deliveries depend on the venue’s instructions as well as the organizers’ plans. A stated delivery condition describes what the venue permits; it does not confirm when a particular supplier will arrive or establish that the workshop itself has been booked. Volunteers use this record to distinguish those responsibilities before arranging transport and setup. The practical account below keeps the venue’s own instruction separate from scheduling assumptions, so a later reader can check the retained wording when deciding whether a proposed delivery fits the condition.';
const observationsNarrative='Workshop observations record what volunteers have reported about preparations and what remains uncertain. An observation can be useful for planning even when its date or wider significance has not been established, provided those limits remain visible. Readers should distinguish a reported condition from a confirmed arrangement and follow the supporting testimony when a practical decision depends on the distinction. The accounts below concern separate preparation questions; keeping their attribution clear lets later volunteers compare them without turning repetition into certainty.';
async function invoke(tools:ReturnType<typeof workerTools>,name:string,args:any){
  // Pi prepares arguments before executing, resolving short handles.
  const tool=tools.find(t=>t.name===name)!,result=await tool.execute(key(),tool.prepareArguments!(args) as any);
  return JSON.parse((result.content[0] as any).text);
}
/** Every part of a bounded result, from offset 0 until complete. */
async function parts(tools:ReturnType<typeof workerTools>,name:string,args:any){
  let part=await invoke(tools,name,args),text=part.text;
  while(part.nextOffset!==null){part=await invoke(tools,name,{...args,offset:part.nextOffset,version:part.version});text+=part.text;}
  return {part,text};
}

test('a scribe reads, cites and edits one source in one spelling (#867)',async()=>{
  const {e,m,s}=setup();try{
    const {batch,sources:[id]}=sendMemory(e,s.token,'The venue says deliveries must end by 17:00.',{source:{title:'Venue instructions',content:'The venue says deliveries must end by 17:00.'}});
    const w=worker(e,m.memoir,batch),tools=workerTools(e,w.token);
    // The batch packet, whole and part source reads all name the source by one handle.
    const packet=await parts(tools,'batch_read',{});
    assert.doesNotMatch(packet.text,long);
    const handle=JSON.parse(packet.text).sources[0].source;assert.match(handle,/^s-[a-z0-9]{6}$/);
    assert.equal((await invoke(tools,'source_read',{source:handle})).id,handle);
    const whole=await parts(tools,'source_read_part',{source:handle});
    assert.equal(whole.part.source,handle);assert.equal(JSON.parse(whole.text).id,handle);assert.doesNotMatch(whole.text,long);
    const short=await invoke(tools,'source_read_part',{source:id,limit:20});
    assert.equal(short.source,handle);assert.doesNotMatch(short.text,long);
    prepare(e,w.token,m.index);e.read(w.token,m.index);
    const body=deliveryNarrative+'\n\nDeliveries end by 17:00.[^venue]';
    await invoke(tools,'edit_prepare',{page:'index'});
    const saved=await invoke(tools,'draft_write',{page:'index',markdown:markdown('Index',`${body}\n\n[^venue]: ${handle} Venue instructions.`)});
    const stored=()=>e.store.get(`${e.draftOwner(e.session(w.token))}:${m.index}`)!.data.body as string;
    assert.ok(stored().endsWith(`[^venue]: ${id} Venue instructions.`));
    // The draft reads back with the handle; a line copied from it edits the draft.
    const preview=await invoke(tools,'draft_read',{page:'index'});
    const line=preview.markdown.trim().split('\n').at(-1);assert.equal(line,`[^venue]: ${handle} Venue instructions.`);
    assert.doesNotMatch(JSON.stringify(preview),long);
    let edited=await invoke(tools,'draft_edit',{page:'index',revision:saved.revision,edits:[{old:line,new:`[^venue]: ${handle} The venue's instructions.`}]});
    assert.ok(stored().endsWith(`[^venue]: ${id} The venue's instructions.`));
    // A source ID copied from an earlier read is still accepted.
    edited=await invoke(tools,'draft_edit',{page:'index',revision:edited.revision,edits:[{old:`[^venue]: ${id} The venue's`,new:`[^venue]: ${id} The venue's written`}]});
    assert.ok(stored().endsWith(`[^venue]: ${id} The venue's written instructions.`));assert.doesNotMatch(stored(),/\bs-[a-z0-9]{6}\b/);
    const wholeReview=await invoke(tools,'publication_review',{summary:'Delivery rule',explanation:'Record the venue delivery deadline.',sources:[handle]});
    assert.doesNotMatch(JSON.stringify(wholeReview),long);
    const reviewed=await parts(tools,'publication_review_part',{token:wholeReview.token,page:'index'});
    assert.doesNotMatch(reviewed.text,long);assert.ok(reviewed.text.includes(`[^venue]: ${handle} The venue's written instructions.`));
    const bounded=await invoke(tools,'publication_review',{summary:'Delivery rule',explanation:'Record the venue delivery deadline.',sources:[handle],bounded:true});
    assert.throws(()=>e.publish(w.token,resolveHandle(e.store,bounded.token) as string,key()),{code:'publication_unread'});
    assert.equal(e.store.list('publication',{parent:w.task}).length,0);
    const review=await parts(tools,'publication_review_part',bounded.next.arguments);
    assert.equal(review.part.complete,true);assert.doesNotMatch(review.text,long);
    assert.equal(e.publish(w.token,resolveHandle(e.store,bounded.token) as string,key()).status,'published');
    assert.equal(e.store.list('publication',{parent:w.task}).length,1);
    assert.ok(e.store.get(m.index)!.data.body.endsWith(`[^venue]: ${id} The venue's written instructions.`));
    // A later reader sees the published page and its history in the same spelling.
    const r=worker(e,m.memoir),reader=workerTools(e,r.token);
    const page=await invoke(reader,'read',{page:'index'});
    assert.ok(page.markdown.includes(`[^venue]: ${handle} The venue's written instructions.`));assert.doesNotMatch(page.markdown,long);
    const revisions=(await invoke(reader,'page_history',{page:'index'})).revisions;
    const old=await invoke(reader,'history_read',{page:'index',snapshot:revisions[0].revision});
    assert.ok(old.markdown.includes(`[^venue]: ${handle} The venue's written`));assert.doesNotMatch(old.markdown,long);
    // A quote copied from the read locates the line, as the stored ID does.
    const located=await Promise.all([handle,id].map(source=>invoke(reader,'passage_history',{page:'index',quote:`[^venue]: ${source} The venue's written`})));
    assert.equal(located[0].status,'text_changed');assert.equal(located[0].quote,`[^venue]: ${handle} The venue's written`);
    assert.deepEqual({...located[0],quote:null},{...located[1],quote:null});
    const publication=await invoke(reader,'publication_read',{publication:revisions[0].publication});
    assert.deepEqual(publication.sources,[handle]);
    assert.equal(publication.explanation,'Record the venue delivery deadline.');
    assert.equal(e.store.get(`${r.session}:source:${id}`),undefined,'A fresh reader inherits no source consultation.');
    const discovery=await invoke(reader,'source_locate',{source:handle,quote:'17:00'});
    assert.equal(discovery.readingCredit,false);
    const passage=await invoke(reader,'source_passage',{source:handle,version:discovery.version,offset:0,limit:200});
    assert.equal(passage.text,'The venue says deliveries must end by 17:00.');
    assert.equal(passage.fullSourceCredit,false);
    assert.equal(e.store.get(resolveHandle(e.store,passage.receipt) as string)!.actor,r.session);
  }finally{e.close();}
});

test('bounded reorganization reviews name reviewers and sources by handle (#867)',async()=>{
  const {e,m,s}=setup();try{
    const observations=['A volunteer reports that the workshop loading area was clear; the observation date is unknown.','A volunteer reports that setup equipment was available; the observation date is unknown.'];
    const ids=observations.map((text,i)=>admit(e,s.token,`Fictional volunteer observation ${i}`,text));
    const writer=worker(e,m.memoir);prepare(e,writer.token,m.index);
    for(const source of ids)e.sourceRead(writer.token,source);
    const originalBody=observationsNarrative+'\n\n'+observations.map((o,i)=>`${o}[^r${i}]`).join('\n\n')+'\n\n'+ids.map((x,i)=>`[^r${i}]: ${x}`).join('\n');
    e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',originalBody),key());
    const original=e.publish(writer.token,e.review(writer.token,'Records','Preserve both uncertain volunteer observations.',ids,key()).token,key());e.tasks.finish(writer.token,'success','Fixture saved.',key());
    prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Review how the workshop observations present their attribution.'},key());e.unsent.send(s.token,m.memoir,key());
    const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
    const work=e.editor.attention(w.token).work!;assert.equal(work.kind,'message');e.editor.read(w.token,work.id);e.editor.consider(w.token,'Investigate the requested attribution review.',key());
    const checks={original:'Fictional fixture.',preservation:'Check all original qualifications.',connections:'Keep the index.'};
    e.tasks.scratchpad(w.token,'Compare exact fictional citation removals.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
    const proposedBody=observationsNarrative+'\n\n'+observations.join('\n\n');
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',proposedBody),key());
    const tools=workerTools(e,w.token,'editor');
    const bounded=await invoke(tools,'publication_review',{summary:'Review removals',explanation:'Fictional warning delivery fixture.',sources:[],bounded:true});
    const review=await parts(tools,'publication_review_part',{...bounded.next.arguments,limit:500});
    assert.doesNotMatch(review.text,long);
    const packet=JSON.parse(review.text),reviewers=packet.reviewers;assert.equal(reviewers.length,1);assert.match(reviewers[0],/^t-[a-z0-9]{6}$/);
    const rawReview=resolveHandle(e.store,bounded.token) as string;
    assert.throws(()=>e.publish(w.token,rawReview,key()),{code:'independent_review_required'});
    const reviewer=e.store.get(resolveHandle(e.store,bounded.token) as string)!.data.reviewers[0],v=e.tasks.start(reviewer,key(),key());prepare(e,v.token,v.entry);for(const p of v.required)prepare(e,v.token,p);
    const stage=await parts(workerTools(e,v.token,'reviewer'),'review_stage_part',{limit:500});
    assert.equal(stage.part.complete,true);assert.doesNotMatch(stage.text,long);
    assert.match(JSON.stringify(JSON.parse(stage.text).warnings),/"s-[a-z0-9]{6}"/);
    const old=await invoke(workerTools(e,v.token,'reviewer'),'review_page',{version:'old',page:'index'});
    assert.match(old.markdown,/\[\^r0\]: s-[a-z0-9]{6}/);assert.doesNotMatch(old.markdown,long);
    const stagePacket=JSON.parse(stage.text);
    assert.equal(stagePacket.reviewScope,'structural');
    assert.deepEqual(stagePacket.warnings.map((warning:any)=>({source:resolveHandle(e.store,warning.source),before:warning.before,after:warning.after})),ids.map(source=>({source,before:1,after:0})));
    assert.deepEqual(stagePacket.warnings.map((warning:any)=>warning.passages),observations.map((text,i)=>[{page:'index',references:[`r${i}`],passage:`${text}[^r${i}]`}]));
    assert.deepEqual(e.store.get(rawReview)!.data.warnings.map((warning:any)=>warning.source),ids);
    const reviewerTools=workerTools(e,v.token,'reviewer');
    const proposed=await invoke(reviewerTools,'review_page',{version:'proposed',page:'index'});
    assert.equal(proposed.markdown,markdown('Index',proposedBody)+'\n');
    for(const [i,source] of ids.entries())assert.equal((await invoke(reviewerTools,'source_read',{source})).content,observations[i]);
    await invoke(reviewerTools,'review_verdict',{review:bounded.token,approved:true,findings:checks});
    e.tasks.finish(v.token,'success','Compared exact fictional observations and intentional citation removals.',key());
    assert.throws(()=>e.publish(w.token,rawReview,key()),{code:'citation_removal_confirmation'});
    const warnings=e.store.get(rawReview)!.data.warnings;
    for(const confirmation of [[warnings[0].id],[warnings[0].id,warnings[0].id]]){
      assert.throws(()=>e.publish(w.token,rawReview,key(),confirmation),{code:'citation_removal_confirmation'});
      assert.equal(e.store.list('publication',{parent:task}).length,0);
      assert.equal(e.store.get(m.index)!.data.body,originalBody);
    }
    assert.equal(e.store.get(m.index)!.data.body,originalBody,'Refused publication leaves the original exact text.');
    const published=await invoke(tools,'publication_commit',{token:bounded.token,intentionalCitationRemovals:packet.warnings.map((warning:any)=>warning.id)});
    assert.equal(published.status,'published');assert.equal(e.store.get(m.index)!.data.body,proposedBody);
    assert.equal(e.store.list('publication',{parent:task}).length,1);
    const fresh=worker(e,m.memoir),reader=workerTools(e,fresh.token);
    await invoke(reader,'read',{page:'index'});
    const history=(await invoke(reader,'page_history',{page:'index'})).revisions;
    assert.equal(resolveHandle(e.store,history[0].publication),resolveHandle(e.store,published.publication));
    assert.equal(resolveHandle(e.store,history[1].publication),original.publication);
    const retained=await invoke(reader,'history_read',{page:'index',snapshot:history[1].revision});
    assert.equal(retained.markdown,old.markdown,'Fresh historical reading retains the exact source spelling.');
    const origin=await invoke(reader,'passage_history',{page:'index',snapshot:history[1].revision,quote:observations[0]});
    assert.equal(resolveHandle(e.store,origin.publication),original.publication);
    assert.equal((await invoke(reader,'source_read',{source:stagePacket.warnings[0].source})).content,observations[0]);
  }finally{e.close();}
});
