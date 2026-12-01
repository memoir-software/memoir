import {attachFixtureResources} from './helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {ContextAdmission} from '../src/context.ts';
import {workerTools,checkDelivery} from '../src/runner.ts';
import {digest,MemoirError} from '../src/store.ts';
import {shortHandles,resolveHandle,longIds} from '../src/handles.ts';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {setup,worker,prepare,markdown,runWorker,source as admit,pendingBatch} from './helpers.ts';
const key=()=>crypto.randomUUID();
const overview='Fictional knowledge in this workshop consists of recorded observations and the conditions under which they were made. A result describes one check, rather than promising the same behavior in every setting. The record keeps observations separate from later interpretations so that another reader can compare them without losing their qualifications. Topics below organize the retained material while leaving its original evidence available for investigation. A changed account must identify what changed and preserve the earlier record; an incomplete inspection cannot establish what the unread material says.';
const note=(claim:string)=>overview+'\n\n'+claim;

function guarded(e:Engine,token:string,role:'report'|'editor'='report',ceiling=100000){
  const admission=new ContextAdmission(ceiling,4096);admission.observe([],1000);
  return workerTools(e,token,role,(name,call,value)=>{
    checkDelivery(admission,role,name,[],{role:'toolResult',toolName:name,toolCallId:call,...value,isError:false,timestamp:1},[],false);
  });
}
async function invoke(tools:ReturnType<typeof workerTools>,name:string,args:any,call=key()){
  // Pi prepares arguments before executing, resolving short handles.
  const tool=tools.find(t=>t.name===name)!,result=await tool.execute(call,tool.prepareArguments!(args) as any);
  return JSON.parse((result.content[0] as any).text);
}

async function openCandidatePage(tools:ReturnType<typeof workerTools>,token:string,page:string){
  let next:any={token,page},markdown='';
  while(next){
    const part=await invoke(tools,'publication_review_part',next);
    assert.equal(part.format,'Markdown');assert.equal(part.offset,markdown.length);
    markdown+=part.text;next=part.next?.arguments;
  }
  return markdown;
}

test('oversized source is delivered losslessly with bounded Unicode/escaping; only complete coverage earns credit',async()=>{
 const {e,m,s}=setup();try{
  const content='Fictional evidence: 漢字 😀 "\\\n\u0000'.repeat(1200);
  const source=admit(e,s.token,'Fictional source',content);
  const w=worker(e,m.memoir),tools=guarded(e,w.token),credit=`${w.session}:source:${source}`;
  await assert.rejects(invoke(tools,'source_read',{source}),(error:any)=>error.code==='delivery_too_large'&&JSON.stringify(JSON.parse(error.message).nextRead)===JSON.stringify({operation:'source_read_part',arguments:{source:shortHandles(e.store,source),offset:0}}));
  assert.equal(e.store.get(credit),undefined);
  let offset=0,version:string|undefined,text='';
  for(;;){const part=await invoke(tools,'source_read_part',{source,offset,limit:2000,...(version?{version}:{})});
   assert.ok(part.text.length<=2000);text+=part.text;version=part.version;
   assert.equal(!!e.store.get(credit),part.complete);
   if(part.nextOffset===null){assert.equal(part.complete,true);break;}offset=part.nextOffset;
  }
  // The part text names the source by its handle, as source_read does (#867).
  assert.equal(JSON.parse(text).id,shortHandles(e.store,source));
  assert.deepEqual(longIds(e.store,JSON.parse(text)),e.sourceRead(s.token,source));assert.equal(JSON.parse(text).content,content);
 }finally{e.close();}
});

test('infeasible unread evidence can close with inability, retaining sources without halting other work',async()=>{
 const {e,m,s}=setup();try{
  const archives=[0,1].map(i=>{
   const content=JSON.stringify({notes:[{text:`Fictional archive ${i}: 漢字 \"\\\n`.repeat(20000)}]});
   // Each archive exceeds one batch's size bound, so it is retained directly.
   const source=admit(e,s.token,`Fictional workshop archive ${i}`,content);
   e.unsent.add(s.token,m.memoir,{kind:'report',text:`Retain the workshop archive findings in source ${source}.`},key());
   return {source,content};
  });
  e.unsent.source(s.token,m.memoir,{title:'Fictional archive pointer',content:'Both archives are retained in this memoir.'},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  const w=worker(e,m.memoir,batch),other=worker(e,m.memoir,undefined,'report'),tools=guarded(e,w.token);
  const publishedBefore=e.store.get(m.index)!.data;
  await invoke(tools,'read',{page:'index'});
  await invoke(tools,'batch_read',{});
  for(const {source} of archives){
   await assert.rejects(invoke(tools,'source_read',{source}),/delivery_too_large/);
   const part=await invoke(tools,'source_read_part',{source,limit:2000});
   assert.ok(part.totalCharacters>200000);assert.equal(part.complete,false);
   assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  }
  const limitation='The supplied archives exceed complete inspection capacity. Only initial parts were read; no findings were integrated.';
  // Inability belongs in this report's confirmations and reply, not another repair task.
  for(const {item} of e.store.get(batch)!.data.items)await invoke(tools,'item_confirm',{item,result:'not_saved',reason:limitation});
  await invoke(tools,'task_finish',{outcome:'unable',completion:limitation});
  assert.equal(e.tasks.status(w.task).state,'finished');assert.equal(e.store.get(w.task)!.data.outcome,'unable');
  assert.deepEqual(e.store.get(m.index)!.data,publishedBefore);
  assert.equal(e.store.list('incident').length,0);assert.equal(e.store.list('draft').length,0);
  for(const {source,content} of archives){
   assert.equal(e.store.get(source)!.data.content,content);
   assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  }
  assert.equal(e.store.get(batch)!.state,'replied');assert.match(e.store.get(batch)!.data.reply.text,/^The supplied archives exceed/);
  assert.equal(pendingBatch(e,m.memoir,'report'),undefined);
  assert.equal(e.store.list('publication').length,0);
  assert.equal(e.store.list('curation-issue').length,0);
  assert.equal(e.store.get(batch)!.data.reply.outcome,'unable');
  for(const confirmation of Object.values(e.store.get(batch)!.data.confirmations) as any[]){
   assert.equal(confirmation.result,'not_saved');assert.equal(confirmation.reason,limitation);
  }
  e.funding.checkTaskResources(other.task);e.tasks.scratchpad(other.token,'Unrelated report work can continue.',key());
  assert.equal(e.tasks.status(other.task).state,'running');
 }finally{e.close();}
});

test('late, repeated and out-of-order parts cannot conceal a gap; wrong version and invalid windows add no coverage',()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional','x'.repeat(4000)),w=worker(e,m.memoir);
  const first=e.sourceReadPart(w.token,source,0,100),v=first.version;
  assert.throws(()=>e.sourceReadPart(w.token,source,100,100),{code:'inspection_changed'});
  assert.throws(()=>e.sourceReadPart(w.token,source,100,100,'wrong'),{code:'inspection_changed'});
  for(const offset of [-1,NaN,first.totalCharacters])assert.throws(()=>e.sourceReadPart(w.token,source,offset),/inspection_window/);
  const last=e.sourceReadPart(w.token,source,first.totalCharacters-100,100,v);assert.equal(last.nextOffset,null);assert.equal(last.complete,false);
  assert.equal(e.sourceReadPart(w.token,source,0,100,v).firstUnreadOffset,100);
  for(let offset=100;offset<first.totalCharacters-100;offset+=100)e.sourceReadPart(w.token,source,offset,100,v);
  assert.equal(e.sourceReadPart(w.token,source,0,100,v).complete,true);
 }finally{e.close();}
});

test('withheld last part rolls back coverage and source credit; restart keeps intact-context credit, fresh context does not',async()=>{
 const f=setup();let e=f.e;try{
  const source=admit(e,f.s.token,'Fictional','x'.repeat(2400)),w=worker(e,f.m.memoir);
  const first=e.sourceReadPart(w.token,source,0,2000),before=e.store.list('inspection-credit');
  const blocked=workerTools(e,w.token,'report',()=>{throw new MemoirError('context_delivery_full','context_delivery_full');});
  await assert.rejects(invoke(blocked,'source_read_part',{source,offset:first.nextOffset,version:first.version}),/context_delivery_full/);
  assert.deepEqual(e.store.list('inspection-credit'),before);assert.equal(e.store.get(`${w.session}:source:${source}`),undefined);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,e.databasePath+'.host.sqlite');
  assert.equal(e.sourceReadPart(w.token,source,first.nextOffset!,2000,first.version).complete,true);
  e.tasks.handoff(w.token,'Continue with fresh required reading.',key());const n=e.tasks.start(w.task,'new-context',key());prepare(e,n.token,n.entry);
  assert.equal(e.sourceReadPart(n.token,source,first.nextOffset!,2000,first.version).complete,false);
  assert.equal(e.store.get(`${n.session}:source:${source}`),undefined);
  const independent=setup();try{const stranger=worker(independent.e,independent.m.memoir);
  assert.throws(()=>independent.e.sourceReadPart(stranger.token,source),/unavailable/);
  assert.throws(()=>independent.e.sourceReadPart(stranger.token,'unknown'),/unavailable/);
  }finally{independent.e.close();}
 }finally{e.close();}
});

test('writer confirms a localized edit with the complete change against its exact normal read',async()=>{
 const {e,m}=setup();
 try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  const original=markdown('Index',note('The label is copper.\n\n'+'Unrelated detail remains here. '.repeat(120)));
  e.draft(seed.token,m.index,original,key());e.publish(seed.token,e.review(seed.token,'Labels','Fictional inventory.',[],key()).token,key());
  const w=worker(e,m.memoir),tools=guarded(e,w.token);
  const read=await invoke(tools,'read',{page:'index'});
  await invoke(tools,'edit_prepare',{page:'index'});
  await invoke(tools,'draft_edit',{page:'index',revision:read.revision,edits:[{old:'label is copper',new:'label is silver'}]});
  const review=await invoke(tools,'publication_review',{summary:'Correct the label',explanation:'Use the recorded material.',sources:[]});
  const p=review.candidate[0];assert.equal(p.baseline,read.revision);assert.equal(p.markdown,undefined);
  assert.equal(p.changes.length,1);
  const change=p.changes[0];
  assert.match(change.preceding,/The label is $/);
  const replay=read.markdown.slice(0,change.offset)+change.afterMarkdown+read.markdown.slice(change.offset+change.beforeMarkdown.length);
  assert.equal(replay,read.markdown.replace('label is copper','label is silver'));
  assert.equal(JSON.stringify(review).includes('Unrelated detail remains here. '.repeat(4)),false);
  assert.match(e.store.get(m.index)!.data.body,/copper/);
  const result=await invoke(tools,'publication_commit',{token:review.token});assert.equal(result.status,'published');
  assert.match(e.store.get(m.index)!.data.body,/silver/);
 }finally{e.close();}
});

test('a stale writer checks the concurrent change and then its own rebased change before publishing',async()=>{
 const {e,m}=setup();
 try{
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
  e.draft(seed.token,m.index,markdown('Index',note('The workshop opens Monday.\n\nThe label is copper.')),key());
  e.publish(seed.token,e.review(seed.token,'Workshop','Fictional setup.',[],key()).token,key());
  const request={summary:'Workshop notes',explanation:'Retain the current details.',sources:[]};
  const stage=async(old:string,replacement:string)=>{
    const w=worker(e,m.memoir),tools=guarded(e,w.token);
    const base=await invoke(tools,'read',{page:'index'});
    await invoke(tools,'edit_prepare',{page:'index'});
    await invoke(tools,'draft_edit',{page:'index',revision:base.revision,edits:[{old,new:replacement}]});
    return {tools,base,review:await invoke(tools,'publication_review',request)};
  };
  const own=await stage('label is copper','label is silver');
  const overlap=await stage('opens Monday','opens Friday');
  const rival=await stage('opens Monday','opens Tuesday');
  await invoke(rival.tools,'publication_commit',{token:rival.review.token});
  let recovery:any;
  await assert.rejects(invoke(own.tools,'publication_commit',{token:own.review.token}),(err:any)=>{
    assert.equal(err.code,'stale_review');recovery=JSON.parse(err.message).nextRead;return true;
  });
  assert.equal(recovery.arguments.changesSince,own.base.revision);
  const concurrent=await invoke(own.tools,recovery.operation,recovery.arguments);
  assert.equal(concurrent.markdown,undefined);
  assert.equal(concurrent.openingCharacters,undefined);
  assert.deepEqual(concurrent.changes.map((c:any)=>[c.beforeMarkdown,c.afterMarkdown]),[['Monday','Tuesday']]);
  const fresh=worker(e,m.memoir),other=guarded(e,fresh.token);
  const independent=await invoke(other,'read',recovery.arguments);
  assert.equal(independent.changes,undefined);assert.match(independent.markdown,/opens Tuesday/);
  assert.ok(independent.openingCharacters>=independent.openingMinimumCharacters);
  await invoke(own.tools,'edit_prepare',{page:'index'});
  await assert.rejects(invoke(overlap.tools,'publication_commit',{token:overlap.review.token}),(err:any)=>{
    const refusal=JSON.parse(err.message);assert.deepEqual(refusal.conflicts,['index']);return err.code==='stale_review';
  });
  await invoke(overlap.tools,'read',recovery.arguments);
  await invoke(overlap.tools,'edit_prepare',{page:'index'});
  await assert.rejects(invoke(overlap.tools,'publication_review',request),{code:'draft_base_changed'});
  const merged=await invoke(own.tools,'publication_review',request);
  assert.equal(merged.rebased.pages[0].page,'index');
  assert.equal(merged.candidate[0].baseline,concurrent.revision);
  assert.deepEqual(merged.candidate[0].changes.map((c:any)=>[c.beforeMarkdown,c.afterMarkdown]),[['copper','silver']]);
  await invoke(own.tools,'publication_commit',{token:merged.token});
  assert.match(e.store.get(m.index)!.data.body,/opens Tuesday[\s\S]*label is silver/);
 }finally{e.close();}
});

test('bounded exact aggregate review publishes only after full delivery, preserving original candidate and warnings',async()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const children=[];
  for(let i=0;i<8;i++)children.push(e.draft(w.token,null,markdown(`Fictional ${i}`,`Knowledge ${i}. `+'Facts remain. '.repeat(260)),key()).page);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',overview+'\n\n'+children.map(id=>`[[${id}]] describes that topic.`).join('\n')),key());
  for(const page of [m.index,...children])e.prepareEdit(w.token,page);const tools=guarded(e,w.token);
  const prepared=await invoke(tools,'publication_review',{summary:'Organized facts',explanation:'Complete fictional candidate.',sources:[]});
  assert.equal(e.store.list('review').length,1);
  assert.equal(prepared.reviewers,undefined);assert.equal(prepared.candidate.length,9);assert.deepEqual(prepared.warnings,[]);
  const required=prepared.candidate.filter((p:any)=>p.inspectionRequired).reverse();
  assert.equal(required.length,8);assert.equal(prepared.requiredFullPages,8);
  assert.match(prepared.inspection.message,/Open every page marked inspectionRequired/);
  for(const page of required){
    await assert.rejects(invoke(tools,'publication_commit',{token:prepared.token}),{code:'publication_unread'});
    const text=await openCandidatePage(tools,prepared.token,page.page);
    assert.match(text,/Facts remain/);
  }
  await invoke(tools,'publication_commit',{token:prepared.token});
  assert.equal(e.store.list('publication').length,1);
 }finally{e.close();}
});

test('automatic bounded delivery keeps one comparison budget across all changed pages',async()=>{
 const {e,m,s}=setup();
 try{
  const w=worker(e,m.memoir),tools=guarded(e,w.token);
  const pages:string[]=[];
  const body=(version:string,i:number)=>markdown('Room '+i,note('Each workshop room has a printed inventory. '.repeat(38)+'\n\n'+(version+' ').repeat(220)+'room '+i+'\n\nThe label reads '+version+'.'));
  prepare(e,w.token,m.index);
  for(let i=0;i<8;i++)pages.push(e.draft(w.token,null,body('Amber',i),key()).page);
  e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,markdown('Index',note(pages.map(p=>'[['+p+']] records a workshop room.').join('\n'))),key());
  for(const p of pages)e.prepareEdit(w.token,p);
  const source=admit(e,s.token,'Workshop labels','The inventory uses printed labels.');
  const located=await invoke(tools,'source_locate',{source,quote:'printed labels'});
  const passage=await invoke(tools,'source_passage',{source:located.source,version:located.version,offset:0,limit:40});
  const request={summary:'Update room notes',explanation:'Inspect each room description.',sources:[located.source],evidencePassages:[passage.receipt],comparePrevious:true};
  const inspect=async(prepared:any)=>{
    let result=prepared;
    if(prepared.inspectionRequired){
      let next=prepared.next,text='';
      while(next){const part=await invoke(tools,next.operation,next.arguments);text+=part.text;next=part.next;}
      result=JSON.parse(text);
    }
    for(const page of result.candidate.filter((p:any)=>p.inspectionRequired)){
      const full=await openCandidatePage(tools,prepared.token,page.page);
      assert.match(full,/Amber Amber|Indigo Indigo/);
    }
    return result;
  };
  const before=await invoke(tools,'publication_review',request);
  assert.equal((await inspect(before)).comparedWithReview,undefined);
  for(const [i,p] of pages.entries()){
    e.prepareEdit(w.token,p);
    e.draft(w.token,p,body('Indigo',i),key());
  }
  const call=key();
  const after=await invoke(tools,'publication_review',request,call);
  assert.deepEqual(await invoke(tools,'publication_review',request,call),after);
  assert.equal(e.store.list('review').length,2);
  const corrected=await inspect(after);
  assert.equal(corrected.comparedWithReview,before.token);
  assert.deepEqual(corrected.evidencePassages.map((p:any)=>p.receipt),[passage.receipt]);
  const changes=corrected.candidate.filter((p:any)=>p.sincePreviousReview);
  assert.equal(changes.length,pages.length);
  let shown=0,omitted=0;
  for(const p of changes){
    assert.ok(p.inspectionRequired||p.changes);
    for(const edit of p.sincePreviousReview.changes)shown+=Object.values<string>(edit).join('').length;
    omitted+=p.sincePreviousReview.omitted??0;
  }
  assert.ok(shown>0 && shown<=8000);
  assert.ok(omitted>0);
  assert.ok(corrected.candidate.some((p:any)=>p.unchangedSince===before.token));
  assert.equal(e.publish(w.token,resolveHandle(e.store,after.token) as string,key()).status,'published');
 }finally{e.close();}
});

test('a writer can compare a correction with the last fully inspected candidate',async()=>{
 const {e,m}=setup();
 try{
  const w=worker(e,m.memoir),tools=guarded(e,w.token);
  const review={summary:'Workshop booking',explanation:'Keep the printed time accurate.',sources:[],comparePrevious:true};
  prepare(e,w.token,m.index);
  const draft=(time:string)=>{
    e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,markdown('Index',note('The workshop opens at '+time+'.')),key());
  };
  draft('nine');
  const first=await invoke(tools,'publication_review',review);
  assert.equal(first.comparedWithReview,undefined);
  draft('ten');
  const partial=await invoke(tools,'publication_review',{...review,bounded:true});
  const prefix=await invoke(tools,'publication_review_part',{...partial.next.arguments,limit:20});
  assert.equal(prefix.complete,false);
  draft('eleven');
  const corrected=await invoke(tools,'publication_review',{...review,bounded:true});
  assert.throws(()=>e.publish(w.token,resolveHandle(e.store,corrected.token) as string,key()),{code:'publication_unread'});
  const whole=await invoke(tools,'publication_review_part',corrected.next.arguments);
  assert.equal(whole.complete,true);
  const packet=JSON.parse(whole.text);
  assert.equal(packet.comparedWithReview,first.token);
  assert.deepEqual(packet.candidate[0].sincePreviousReview.changes,[{old:'The workshop opens at nine.',new:'The workshop opens at eleven.'}]);
  assert.match(await openCandidatePage(tools,corrected.token,'index'),/Fictional knowledge[\s\S]*The workshop opens at eleven/);
  draft('noon');
  const second=await invoke(tools,'publication_review',review);
  assert.equal(second.comparedWithReview,corrected.token);
  assert.equal(second.candidate[0].sincePreviousReview.changes[0].old,'The workshop opens at eleven.');
  draft('one');
  const ordinary=await invoke(tools,'publication_review',{summary:review.summary,explanation:review.explanation,sources:[]});
  assert.equal(ordinary.comparedWithReview,undefined);
  assert.equal(ordinary.candidate[0].sincePreviousReview,undefined);
  assert.match(await openCandidatePage(tools,ordinary.token,'index'),/opens at one/);
  assert.equal(ordinary.candidate[0].changes[0].afterMarkdown,'one');
 }finally{e.close();}
});

test('an in-flight whole-package review resumes its original parts and token after restart',async()=>{
 const f=setup();let e=f.e;
 try{
  const w=worker(e,f.m.memoir);prepare(e,w.token,f.m.index);e.prepareEdit(w.token,f.m.index);
  e.draft(w.token,f.m.index,markdown('Index',note('Keep the workshop admission date.')),key());
  const call=key(),args={summary:'Admission',explanation:'Retain the date.',sources:[],bounded:true};
  // The programmatic whole-delivery producer writes the pre-redesign record
  // and effect input. The restarted writer uses its current normal tools.
  const old=e.publicationPrepare(w.token,args.summary,args.explanation,[],call);
  assert.equal(e.store.get(old.token)!.data.writerPages,undefined);
  const first=e.publicationReviewPart(w.token,old.token,0,20,old.version);
  assert.equal(first.complete,false);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});attachFixtureResources(e,e.databasePath+'.host.sqlite');
  const tools=guarded(e,w.token),replayed=await invoke(tools,'publication_review',args,call);
  assert.equal(resolveHandle(e.store,replayed.token),old.token);
  assert.equal(e.store.list('review').length,1);
  await assert.rejects(invoke(tools,'publication_commit',{token:replayed.token}),{code:'publication_unread'});
  let text=first.text,next:any={token:replayed.token,offset:first.nextOffset,version:replayed.version};
  while(next){
    const part=await invoke(tools,'publication_review_part',next);text+=part.text;next=part.next?.arguments;
  }
  assert.match(JSON.parse(text).candidate[0].markdown,/admission date/);
  const result=await invoke(tools,'publication_commit',{token:replayed.token});assert.equal(result.status,'published');
 }finally{e.close();}
});

test('complete candidate delivery does not waive edits, other contexts or stale published bases',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',note('Fictional proposed fact.')),key());
  const review=e.publicationPrepare(w.token,'Proposal','Fictional review.',[],key());
  const other=worker(e,m.memoir);assert.throws(()=>e.publicationReviewPart(other.token,review.token),/unavailable/);
  assert.equal(e.publicationReviewPart(w.token,review.token).complete,true);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',note('A changed fictional proposal.')),key());assert.throws(()=>e.publish(w.token,review.token,key()),/stale_review/);
  const fresh=e.publicationPrepare(w.token,'Changed proposal','New exact review.',[],key());assert.throws(()=>e.publish(w.token,fresh.token,key()),{code:'publication_unread'});
  // An unrelated new memoir does not stale the review (#109); a changed published base does.
  e.publicationReviewPart(w.token,fresh.token);const independent=setup();independent.e.close();
  const rival=worker(e,m.memoir);prepare(e,rival.token,m.index);e.prepareEdit(rival.token,m.index);e.draft(rival.token,m.index,markdown('Index',note('A rival fictional fact.')),key());
  e.publish(rival.token,e.review(rival.token,'Rival','Fictional edit.',[],key()).token,key());
  assert.throws(()=>e.publish(w.token,fresh.token,key()),/stale_review.*"change":"edited"/);
 }finally{e.close();}
});

test('bounded writer overviews from both previous formats retain their continuation bytes',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  e.draft(w.token,m.index,markdown('Index',note('A fictional retained note.')),key());
  const prepared=e.publicationPrepare(w.token,'Retain','Check the exact candidate.',[],key(),[],false,'pages');
  assert.equal(prepared.overviewReadRequired,true);assert.equal(prepared.requiredFullPages,0);
  const overview=e.publicationReviewPart(w.token,prepared.token);
  assert.ok(overview.complete);
  const earlier=JSON.parse(overview.text);
  assert.equal(earlier.requiredFullPages,0);
  assert.match(earlier.inspection.message,/No additional full-page reads are required/);
  earlier.inspection.message='Check each change against its baseline. Open a full page with this token and its page name (openAs after a rename). Open every page marked inspectionRequired in any order before committing.';
  const retained=e.store.get(prepared.token)!;
  for(const format of [2,1]){
    if(format===2)retained.data.writerOverviewVersion=2;
    else{delete retained.data.writerOverviewVersion;delete earlier.requiredFullPages;}
    e.store.put(retained);
    const text=JSON.stringify(earlier);
    const resumed=e.publicationReviewPart(w.token,prepared.token,19,8000,digest(text));
    assert.equal(resumed.text,text.slice(19));
  }
 }finally{e.close();}
});

test('adaptive review preserves full results, refusal gates and zero-effect context exhaustion',async()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',note('A fictional retained note.')),key());
  const args={summary:'Retain',explanation:'Fictional exact review.',sources:[]};
  const tools=guarded(e,w.token),full=await invoke(tools,'publication_review',args);
  assert.equal(full.candidate.length,1);assert.equal(full.inspectionRequired,undefined);
  const reviews=e.store.list('review').length;
  await assert.rejects(invoke(tools,'publication_review',{...args,sources:['unknown']}),{code:'source_audience'});
  assert.equal(e.store.list('review').length,reviews);
  let attempts=0;
  const blocked=workerTools(e,w.token,'report',()=>{attempts++;throw new MemoirError('context_delivery_full','Closing room exhausted.');});
  await assert.rejects(invoke(blocked,'publication_review',args),{code:'context_delivery_full'});
  assert.equal(attempts,1);assert.equal(e.store.list('review').length,reviews);
  const prepared=e.publicationPrepare(w.token,'Retain','Fictional.',[],key());attempts=0;
  await assert.rejects(invoke(blocked,'publication_review_part',prepared.next.arguments),{code:'context_delivery_full'});
  assert.equal(attempts,1);assert.equal(e.store.list('inspection-credit',{actor:w.session}).length,0);
 }finally{e.close();}
});

test('adaptive review parts fit encoded Unicode and escapes, replay exactly and point back to gaps',async()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const body='Fictional. 漢字 😀 "\\\n'.repeat(1800);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),key());
  const tools=guarded(e,w.token),review=await invoke(tools,'publication_review',{summary:'Retain',explanation:'Unicode fixture.',sources:[]});
  assert.equal(review.candidate[0].inspectionRequired,true);
  const reader=tools.find(t=>t.name==='publication_review_part')!,call=key(),args=reader.prepareArguments!({token:review.token,page:'index',limit:16000}) as any;
  const firstResult=await reader.execute(call,args),first=JSON.parse((firstResult.content[0] as any).text);
  assert.ok(first.text.length<16000);assert.ok(first.text.length>0);
  assert.deepEqual(await reader.execute(call,args),firstResult);
  const end=await invoke(tools,'publication_review_part',{token:review.token,page:'index',offset:first.totalCharacters-1,version:first.version,limit:1});
  assert.equal(end.nextOffset,null);assert.equal(end.complete,false);assert.equal(end.next.arguments.offset,first.nextOffset);
  assert.throws(()=>e.publish(w.token,resolveHandle(e.store,review.token) as string,key()),{code:'publication_unread'});
  let next=first.next,text=first.text,parts=1;
  while(next){const part=await invoke(tools,next.operation,next.arguments);text+=part.text;next=part.next;assert.ok(++parts<100);}
  assert.equal(text.length,first.totalCharacters);assert.ok(text.includes(body.trim()));
  assert.equal(e.store.list('inspection-credit',{actor:w.session}).length,1);
  e.publish(w.token,resolveHandle(e.store,review.token) as string,key());
 }finally{e.close();}
});

test('even an undeliverable one-character review part terminates without coverage or effects',async()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',note('A fictional retained note.')),key());
  const review=e.publicationPrepare(w.token,'Retain','Fictional.',[],key());let attempts=0;
  const blocked=workerTools(e,w.token,'report',()=>{attempts++;throw new MemoirError('delivery_too_large','No result fits.');});
  await assert.rejects(invoke(blocked,'publication_review_part',{...review.next.arguments,limit:16000}),{code:'delivery_too_large'});
  assert.equal(attempts,14);assert.equal(e.store.list('inspection-credit',{actor:w.session}).length,0);
  assert.throws(()=>e.publish(w.token,review.token,key()),{code:'publication_unread'});
 }finally{e.close();}
});

test('structural adaptive review creates one reviewer and retains independent approval and fresh-context inspection',async()=>{
 const {e,m}=setup();
 const reproduce="node tools/run-tests.ts --test-name-pattern='structural adaptive review' test/bounded-inspection.test.ts";
 let step='prepare the editorial draft';
 try{
  const original=worker(e,m.memoir);prepare(e,original.token,m.index);
  const subject=e.draft(original.token,null,markdown('Facts','Fictional numbered facts. '.repeat(90)),key()).page;
  e.prepareEdit(original.token,m.index);e.draft(original.token,m.index,markdown('Index',note('[[facts]] records the fictional observations.')),key());
  e.prepareEdit(original.token,subject);e.publish(original.token,e.review(original.token,'Facts','Fixture.',[],key()).token,key());e.tasks.finish(original.token,'success','Saved.',key());
  const task=fixtureEditor(e,m.memoir).task,w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
  const checks={original:'Checked fictional original.',preservation:'Retained fictional facts.',connections:'Checked fictional links.'};
  e.tasks.scratchpad(w.token,'Compare and retain the fictional facts.',key());e.reorganizationCheck(w.token,checks,key());prepare(e,w.token,subject);e.reorganizationProtect(w.token,[subject],false,key());
  e.prepareEdit(w.token,subject);e.draft(w.token,subject,markdown('Facts','Fictional facts remain discoverable. '.repeat(800)),key());
  step='deliver the exact candidate to the original writer';
  const writerTools=guarded(e,w.token,'editor');
  const prepared=await invoke(writerTools,'publication_review',{summary:'Reorganize',explanation:'Fictional review protocol check.',sources:[],bounded:true});
  assert.equal(prepared.reviewers.length,1);assert.equal(prepared.overviewReadRequired,true);assert.equal(prepared.requiredFullPages,1);
  assert.deepEqual(prepared.reviewerWaits,[{operation:'task_wait',arguments:{task:prepared.reviewers[0]}}]);
  const overview=await invoke(writerTools,'publication_review_part',prepared.next.arguments);
  assert.equal(overview.complete,true);
  const r=JSON.parse(overview.text),token=resolveHandle(e.store,r.token) as string;
  assert.equal(r.structure.unchanged,true);
  const fields=Object.keys(r);
  for(const field of ['warnings','incomingLinks'])assert.ok(fields.indexOf(field)>=0&&fields.indexOf(field)<fields.indexOf('structure'));
  // Active v3 tokens keep structure immediately after retired, including across a partial read.
  const {structure,...other}=r;
  const legacy=Object.fromEntries(Object.entries(other).flatMap(([key,value])=>
    key==='retired'?[[key,value],['structure',structure]]:[[key,value]]));
  const oldText=JSON.stringify(legacy),record=e.store.get(token)!;
  record.data.writerOverviewVersion=3;e.store.put(record);
  const retained=e.publicationReviewPart(w.token,token,19,100,digest(oldText));
  assert.equal(retained.text,oldText.slice(19,119));
  record.data.writerOverviewVersion=4;e.store.put(record);
  assert.equal(e.publicationReviewPart(w.token,token).complete,true);
  let map=await invoke(writerTools,'publication_review_part',{token:prepared.token,structure:true,limit:50}),mapText=map.text;
  while(map.next){map=await invoke(writerTools,map.next.operation,map.next.arguments);mapText+=map.text;}
  assert.equal(JSON.parse(mapText).structure.pages[0].body,'changed');
  assert.deepEqual(r.reviewers,prepared.reviewers);
  assert.deepEqual(r.reviewerWaits,prepared.reviewerWaits);assert.equal(r.requiredFullPages,prepared.requiredFullPages);
  r.token=token;
  assert.equal(r.candidate[0].inspectionRequired,true);assert.equal(e.store.list('task').filter(t=>t.data.role==='reviewer').length,1);
  await openCandidatePage(guarded(e,w.token,'editor'),r.token,'facts');
  step='require independent approval before publication';
  assert.throws(()=>e.publish(w.token,r.token,key()),/independent_review_required/);
  const reviewer=resolveHandle(e.store,prepared.reviewers[0]) as string,v=e.tasks.start(reviewer,key(),key());prepare(e,v.token,v.entry);for(const p of v.required)prepare(e,v.token,p);
  const stage=e.reviewStage(v.token);
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),(error:any)=>{
   // The refusal lists the calls still owed, as review_stage does: every stage page, each version, in reading order.
   const detail=JSON.parse(error.message);assert.equal(error.code,'review_pages_unread');assert.deepEqual(detail.reads,stage.reads);
   assert.deepEqual(detail.reads.filter((p:any)=>p.because.relation==='comparison').map((p:any)=>`${p.version} ${p.page}`).sort(),(['old','proposed'] as const).flatMap(version=>stage[version].map((p:any)=>`${version} ${p.id}`)).sort());
   assert.deepEqual(detail.nextRead,{operation:'review_page',arguments:{version:detail.reads[0].version,page:detail.reads[0].page}});return true;});
  const read=(version:'old'|'proposed',page:string)=>{let out=e.reviewPage(v.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));};
  for(const version of ['old','proposed'] as const)for(const p of stage[version])read(version,p.id);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Inspected exact stage.',key());
  step='require the successor to inspect the candidate after handoff';
  e.tasks.handoff(w.token,'Continue this exact reviewed stage.',key());const first=e.tasks.start(task,key(),key());
  prepare(e,first.token,first.entry);for(const p of first.required)prepare(e,first.token,p);
  assert.throws(()=>e.prepareEdit(first.token,subject),{code:'read_before_write'});
  const firstView=e.publicationReviewPart(first.token,r.token);
  assert.equal(firstView.complete,true);
  assert.equal(JSON.parse(firstView.text).candidate[0].inspectionRequired,true);
  assert.throws(()=>e.prepareEdit(first.token,subject),{code:'read_before_write'});
  await openCandidatePage(guarded(e,first.token,'editor'),r.token,'facts');
  e.prepareEdit(first.token,subject);
  e.tasks.handoff(first.token,'The candidate was checked here. Confirm it in your own context.',key());
  const n=e.tasks.start(task,key(),key());prepare(e,n.token,n.entry);for(const p of n.required)prepare(e,n.token,p);
  assert.throws(()=>e.prepareEdit(n.token,subject),{code:'read_before_write'});
  step='deliver the retained candidate to the successor';
  await assert.rejects(invoke(guarded(e,n.token,'editor'),'read',{page:'facts'}),{code:'delivery_too_large'});
  const ownRead=await invoke(guarded(e,n.token,'editor',200000),'read',{page:'facts'});
  assert.match(ownRead.markdown,/Fictional facts remain discoverable/);
  e.prepareEdit(n.token,subject);assert.throws(()=>e.publish(n.token,r.token,key()),{code:'publication_unread'});
  let part=e.publicationReviewPart(n.token,r.token,0,200),text=part.text;
  assert.equal(part.complete,false);assert.throws(()=>e.publish(n.token,r.token,key()),{code:'publication_unread'});
  while(part.next){part=e.publicationReviewPart(n.token,r.token,part.next.arguments.offset,2000,part.version);text+=part.text;}
  const resumed=JSON.parse(text);
  assert.equal(resumed.summary,'Reorganize');assert.deepEqual(resumed.sources,[]);
  assert.equal(resumed.candidate[0].baseline,ownRead.revision);assert.deepEqual(resumed.candidate[0].changes,[]);
  assert.equal(resumed.candidate[0].inspectionRequired,undefined);assert.equal(resumed.requiredFullPages,0);
  assert.match(resumed.inspection.message,/No additional full-page reads are required/);
  assert.equal(e.store.list('task').filter(t=>t.data.role==='reviewer').length,1);
  step='publish the exact approved candidate';
  e.publish(n.token,r.token,key());assert.equal(e.store.get(r.token)!.state,'published');
 }catch(error){
  const actual=error instanceof Error?error.message:String(error);
  const code=error instanceof Error&&'code' in error&&typeof error.code==='string'?` (${error.code})`:'';
  throw new Error(`Interrupted reviewed publication: ${step}${code}.
${actual}
Reproduce: ${reproduce}`,{cause:error});
 }finally{e.close();}
});


test('real runner uses adaptive aggregate review without duplicate inputs, then publishes and finishes',async()=>{
 const {e,m,s}=setup();try{
  const bodies=Array.from({length:7},(_,i)=>overview+'\n\n'+Array.from({length:24},(_,j)=>`Group ${i}, check ${j}: the fictional bench record retains this observation with its original test conditions; no wider conclusion was measured.`).join('\n\n'));
  const content=bodies.join('\n\n'),source=admit(e,s.token,'Fictional log',content);
  e.unsent.add(s.token,m.memoir,{kind:'report',text:`Retain all seven groups of observations from source ${source}, keeping their qualifications.`},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  const task=e.tasks.launchBatch(batch,key()).task;
  const model:Model<Api>={id:'fictional',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:4096};
  let sourceParts=0,reviewParts=0,calls=0,sourceText='';
  const expected=new Map<string,string>(),called:string[]=[];
  type Action={name:string;args:any};
  function* journey():Generator<Action,void,any>{
   const read=yield {name:'read',args:{page:'index'}};assert.equal(read.status,'delivered');
   const packet=yield {name:'batch_read',args:{}};assert.equal(packet.complete,true);
   const refused=yield {name:'source_read',args:{source}};assert.equal(refused.error,'delivery_too_large');
   const session=e.store.list<any>('session').find(c=>c.data.task===task)!.id;
   assert.equal(e.store.get(`${session}:source:${source}`),undefined);
   let part=yield {name:'source_read_part',args:{source,limit:16000}};
   for(;;){
    sourceParts++;assert.equal(part.offset,sourceText.length);sourceText+=part.text;
    assert.equal(!!e.store.get(`${session}:source:${source}`),part.complete);
    if(part.complete)break;
    part=yield {name:'source_read_part',args:{source,offset:part.nextOffset,version:part.version,limit:16000}};
   }
   assert.equal(JSON.parse(sourceText).content,content);
   const sourceHandle=JSON.parse(sourceText).id;assert.equal(resolveHandle(e.store,sourceHandle),source);
   yield {name:'edit_prepare',args:{page:'index'}};
   const children:string[]=[];
   for(let i=0;i<bodies.length;i++){
    const text=markdown(`Group ${i}`,bodies[i]+`[^log]\n\n[^log]: ${sourceHandle}`);
    const draft=yield {name:'draft_write',args:{page:null,markdown:text}};
    assert.equal(draft.status,'draft');children.push(draft.page);expected.set(draft.page,text);
   }
   const indexText=markdown('Index',overview+'\n\n'+children.map(id=>`[[${id}]] retains one group of qualified observations.`).join('\n'));
   const indexDraft=yield {name:'draft_write',args:{page:'index',markdown:indexText}};
   assert.equal(indexDraft.status,'draft');expected.set('index',indexText);
   for(const page of ['index',...children])yield {name:'edit_prepare',args:{page}};
   const review=yield {name:'publication_review',args:{summary:'Preserve facts',explanation:'Keep the complete supplied observations and their qualifications.',sources:[sourceHandle]}};
   assert.equal(e.store.list('review').length,1);
   assert.equal(review.candidate.length,8);assert.deepEqual(review.warnings,[]);
   for(const page of review.candidate.toReversed()){
    let text='',args:any={token:review.token,page:page.page};
    while(args){
      const part=yield {name:'publication_review_part',args};
      assert.equal(part.offset,text.length);text+=part.text;reviewParts++;
      assert.equal(e.store.list('publication').length,0);args=part.next?.arguments;
    }
    assert.equal(text.trim(),expected.get(page.page)!.trim());
   }
   const publication=yield {name:'publication_commit',args:{token:review.token}};assert.equal(publication.status,'published');
   yield {name:'item_confirm',args:{item:1,result:'saved',pages:['index',...children]}};
   yield {name:'task_finish',args:{outcome:'success',completion:'Completed the fictional bounded inspection journey.'}};
  }
  const script=journey();
  const stream=(_model:any,context:any)=>{
   const last=context.messages.findLast((m:any)=>m.role==='toolResult'),out=last?JSON.parse(last.content[0].text):undefined;
   assert.ok(!out?.error||(last.toolName==='source_read'&&out.error==='delivery_too_large'),JSON.stringify(out));
   const step=script.next(out);assert.equal(step.done,false);const {name,args}=step.value as Action;
   called.push(name);calls++;assert.ok(calls<45);
   const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${calls}`,name,arguments:args}],api:model.api,provider:model.provider,model:model.id,
    usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:Math.ceil(JSON.stringify(context).length/4),cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
   const output=createAssistantMessageEventStream();output.push({type:'done',reason:'toolUse',message});return output;
  };
  const result=await runWorker(e,task,{model,stream,thinkingLevel:'medium',maxCalls:45,contextCeiling:100000,responseReserve:4096,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));assert.equal(sourceParts,2);assert.equal(reviewParts,8);
  assert.equal(called.filter(name=>name==='publication_review').length,1);
  assert.equal(e.store.list('publication',{parent:task}).length,1);assert.equal(e.store.list('page',{memoir:m.memoir,state:'active'}).length,8);
  assert.deepEqual(e.store.list('publication',{parent:task})[0].data.sources,[source]);
  assert.equal(e.store.get(source)!.data.content,content);assert.equal(e.store.list('incident').length,0);
  const reader=worker(e,m.memoir);
  for(const page of e.store.list<any>('page',{memoir:m.memoir,state:'active'})){
   prepare(e,reader.token,page.id);
   assert.equal(shortHandles(e.store,e.read(reader.token,page.id).markdown).trim(),expected.get(page.data.name)!.trim());
  }
  assert.equal(e.store.get(batch)!.state,'replied');assert.equal(e.store.get(batch)!.data.reply.outcome,'success');
  assert.equal(e.store.get(batch)!.data.confirmations[1].result,'saved');
  assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(task)!.n,1);
 }finally{e.close();}
});

test('withheld final aggregate part preserves coverage, then fresh ordinary continuation rereads and publishes once',async()=>{
 const {e,m,s}=setup();try{
  const body=note('The fictional retained observation keeps its original qualification. '.repeat(400));
  const source=admit(e,s.token,'Fictional complete record',body);
  e.unsent.add(s.token,m.memoir,{kind:'report',text:`Retain the qualified observations in ${source}.`},key());
  const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,w=worker(e,m.memoir,batch);
  const readSource=(token:string)=>{let p=e.sourceReadPart(token,source);while(!p.complete)p=e.sourceReadPart(token,source,p.nextOffset!,8000,p.version);};
  readSource(w.token);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const authored=markdown('Index',body+`[^record]\n\n[^record]: ${source}`);
  e.draft(w.token,m.index,authored,key());
  const publishedBefore=e.store.get(m.index)!.data,draftsBefore=e.store.list('draft');
  const tools=guarded(e,w.token),review=await invoke(tools,'publication_review',{summary:'Qualified observations',explanation:'Retain the complete fictional record.',sources:[source]});
  assert.equal(review.candidate[0].inspectionRequired,true);
  let partRead=await invoke(tools,'publication_review_part',{token:review.token,page:'index',limit:8000});
  let next=partRead.next,delivered=partRead.text;
  while(next.arguments.offset+8000<partRead.totalCharacters){
   partRead=await invoke(tools,next.operation,{...next.arguments,limit:8000});
   assert.equal(partRead.complete,false);assert.equal(partRead.offset,delivered.length);delivered+=partRead.text;next=partRead.next;
  }
  assert.ok(delivered.length>0);
  const coverage=e.store.list('inspection-credit',{actor:w.session}),draftCredit=e.store.list('draft-credit',{actor:w.session});
  let attempts=0;
  const blocked=workerTools(e,w.token,'report',()=>{attempts++;throw new MemoirError('context_delivery_full','Keep closing room.');});
  await assert.rejects(invoke(blocked,'publication_review_part',{...next.arguments,limit:8000}),{code:'context_delivery_full'});
  assert.equal(attempts,1);assert.deepEqual(e.store.list('inspection-credit',{actor:w.session}),coverage);
  assert.deepEqual(e.store.list('draft-credit',{actor:w.session}),draftCredit);
  assert.deepEqual(e.store.list('draft'),draftsBefore);assert.deepEqual(e.store.get(m.index)!.data,publishedBefore);
  assert.equal(e.store.list('publication').length,0);
  await assert.rejects(invoke(tools,'publication_commit',{token:review.token}),{code:'publication_unread'});
  e.tasks.handoff(w.token,'Inspect the complete retained draft and its source in a fresh context before publication.',key());
  const n=e.tasks.start(w.task,key(),key());prepare(e,n.token,n.entry);for(const page of n.required)prepare(e,n.token,page);
  assert.equal(e.store.get(`${n.session}:source:${source}`),undefined);
  assert.equal(e.store.list('inspection-credit',{actor:n.session}).length,0);
  assert.throws(()=>e.publicationReviewPart(n.token,resolveHandle(e.store,review.token) as string),{code:'unavailable'});
  prepare(e,n.token,m.index);assert.equal(e.draftRead(n.token,m.index).markdown!.trim(),shortHandles(e.store,authored).trim());e.prepareEdit(n.token,m.index);
  assert.throws(()=>e.publicationPrepare(n.token,'Qualified observations','Retain the complete fictional record.',[source],key()),{code:'source_unread'});
  readSource(n.token);
  const fresh=e.publicationPrepare(n.token,'Qualified observations','Retain the complete fictional record.',[source],key());
  assert.notEqual(fresh.token,resolveHandle(e.store,review.token));
  let part=e.publicationReviewPart(n.token,fresh.token),text=part.text;
  while(!part.complete){part=e.publicationReviewPart(n.token,fresh.token,part.nextOffset!,8000,part.version);text+=part.text;}
  assert.equal(JSON.parse(text).candidate[0].markdown.trim(),shortHandles(e.store,authored).trim());
  e.publish(n.token,fresh.token,key());e.batches.read(n.token);
  e.batches.confirm(n.token,{item:1,result:'saved',pages:[m.index]},key());e.tasks.finish(n.token,'success','Retained the complete qualified record.',key());
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(e.store.get(m.index)!.data.body,body+`[^record]\n\n[^record]: ${source}`);
  assert.equal(e.store.get(source)!.data.content,body);assert.equal(e.store.get(batch)!.state,'replied');
  assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(w.task)!.n,1);
  assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('oversized escaped part rolls back; a smaller explicit limit then succeeds',async()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional Unicode','漢'.repeat(20000)),w=worker(e,m.memoir),tools=guarded(e,w.token);
  await assert.rejects(invoke(tools,'source_read_part',{source,limit:16000}),/delivery_too_large/);
  assert.equal(e.store.list('inspection-credit',{actor:w.session}).length,0);
  const part=await invoke(tools,'source_read_part',{source,limit:2000});assert.equal(part.complete,false);assert.equal(part.text.length,2000);
 }finally{e.close();}
});

test('ordinary bridge exposes bounded source reading with explicit memoir scope and private refusal equivalence',()=>{
 const {e,m,a,s}=setup();try{
  const source=admit(e,s.token,'Fictional','Text. '.repeat(500)),b=new MemoryBridge(e,a.token);
  const call=(name:string,args:any)=>{const text=(b.call(name,args,'main',key()).content[0] as any).text;return name==='read'?text:JSON.parse(text.split('\n')[0]);};
  call('read',{memoir:'system',page:'index'});call('read',{memoir:'system',page:'external'});
  const first=call('source_read_part',{memoir:'memoir',source,limit:1000});assert.equal(first.complete,false);
  assert.equal(call('source_read_part',{memoir:'system',source}).error,'unavailable');
  const independent=setup(),privateSource=admit(independent.e,independent.s.token,'Private description','Secret fictional content.',independent.m.memoir);independent.e.close();
  assert.deepEqual(call('source_read_part',{memoir:'memoir',source:privateSource}),call('source_read_part',{memoir:'memoir',source:'unknown'}));
 }finally{e.close();}
});

test('continued ordinary publication rejects partial source consultation and accepts the complete exact source',()=>{
 const {e,m,s}=setup();try{
  const source=admit(e,s.token,'Fictional source','A retained fictional fact. '.repeat(200));
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',note('A retained fictional fact.')),key());e.tasks.handoff(w.token,'Read the source and finish the draft.',key());
  const n=e.tasks.start(w.task,key(),key());prepare(e,n.token,n.entry);prepare(e,n.token,m.index);e.draftRead(n.token,m.index);e.prepareEdit(n.token,m.index);
  let part=e.sourceReadPart(n.token,source,0,1000);
  assert.throws(()=>e.publicationPrepare(n.token,'Retain fact','Compared with source.',[source],key()),{code:'source_unread'});
  while(part.nextOffset!==null)part=e.sourceReadPart(n.token,source,part.nextOffset,1000,part.version);
  const review=e.publicationPrepare(n.token,'Retain fact','Compared with complete source.',[source],key());e.publicationReviewPart(n.token,review.token);e.publish(n.token,review.token,key());
 }finally{e.close();}
});

test('oversized reviewer warnings use complete stage parts, with rollback and version reset when page reading changes metadata',async()=>{
 const {e,m,s}=setup();try{
  // One source per observation: a warning's own excerpts are bounded (#527).
  const sources=Array.from({length:150},(_,i)=>admit(e,s.token,`Fictional record ${i}`,`Fictional dated observation ${i}.`));
  const writer=worker(e,m.memoir);prepare(e,writer.token,m.index);e.prepareEdit(writer.token,m.index);
  const observations=sources.map((_,i)=>`Fictional observation ${i} has an unknown date and remains uncertain.`);
  const body=overview+'\n\n'+observations.map((o,i)=>`${o}[^r${i}]`).join('\n\n')+'\n\n'+sources.map((x,i)=>`[^r${i}]: ${x}`).join('\n');
  e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',body),key());e.publish(writer.token,e.review(writer.token,'Records','Fictional fixture.',sources,key()).token,key());e.tasks.finish(writer.token,'success','Fixture saved.',key());
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);
  const checks={original:'Fictional fixture.',preservation:'Check all original qualifications.',connections:'Keep the index.'};
  e.tasks.scratchpad(w.token,'Compare exact fictional citation removals.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index],false,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',overview+'\n\n'+observations.join('\n\n')),key());
  const r=e.publicationPrepare(w.token,'Review removals','Fictional warning delivery fixture.',[],key());
  const reviewer=e.store.get(r.token)!.data.reviewers[0],v=e.tasks.start(reviewer,key(),key());prepare(e,v.token,v.entry);for(const p of v.required)prepare(e,v.token,p);
  const admission=new ContextAdmission(100000,4096);admission.observe([],1000);
  const tools=workerTools(e,v.token,'reviewer',(name,call,value)=>{const decision=admission.delivery([],{role:'toolResult',toolName:name,toolCallId:call,...value,isError:false,timestamp:1});if(decision.reason)throw new MemoirError(decision.reason,decision.reason);});
  await assert.rejects(invoke(tools,'review_stage',{}),/delivery_too_large/);
  const credit=`stage-delivery:${reviewer}:${v.session}:${r.token}`;assert.equal(e.store.get(credit),undefined);
  let part=await invoke(tools,'review_stage_part',{limit:1000});assert.equal(part.complete,false);
  const read=(version:'old'|'proposed',page:string)=>{let out=e.reviewPage(v.token,version,page);if(out.status==='withheld'){for(const p of out.missing!)read(version,p.id);out=e.reviewPage(v.token,version,page);}assert.ok(['delivered','already_delivered'].includes(out.status));};
  read('old',m.index);
  assert.throws(()=>e.reviewStagePart(v.token,part.nextOffset,1000,part.version),{code:'inspection_changed'});
  assert.equal(e.store.get(credit),undefined);
  part=await invoke(tools,'review_stage_part',{limit:8000});let text=part.text;
  while(part.nextOffset!==null){
   if(part.nextOffset+8000>=part.totalCharacters){
    const before=e.store.list('inspection-credit',{actor:v.session});
    const blocked=workerTools(e,v.token,'reviewer',()=>{throw new MemoirError('context_delivery_full','context_delivery_full');});
    await assert.rejects(invoke(blocked,'review_stage_part',{offset:part.nextOffset,version:part.version,limit:8000}),/context_delivery_full/);
    assert.equal(e.store.get(credit),undefined);assert.deepEqual(e.store.list('inspection-credit',{actor:v.session}),before);
   }
   part=await invoke(tools,'review_stage_part',{offset:part.nextOffset,version:part.version,limit:8000});text+=part.text;
  }
  assert.equal(part.complete,true);assert.ok(e.store.get(credit));
  const warnings=JSON.parse(text).warnings;assert.equal(warnings.length,150);
  assert.deepEqual(new Set(warnings.map((warning:any)=>resolveHandle(e.store,warning.source))),new Set(sources));
  for(const warning of warnings){
   const i=sources.indexOf(resolveHandle(e.store,warning.source) as string);
   assert.equal(warning.before,1);assert.equal(warning.after,0);assert.equal(warning.passages.length,1);
   assert.equal(warning.passages[0].passage,observations[i]+`[^r${i}]`);
  }
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),/review_pages_unread/);
  read('proposed',m.index);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Compared exact fictional candidate.',key());
  const changed=e.publicationPrepare(w.token,'New review','New review identity.',[],key());
  // The identical candidate returns to the same reviewer (#528), which must still receive the new stage.
  assert.equal(e.store.get(changed.token)!.data.reviewers[0],reviewer);
  assert.throws(()=>e.reviewVerdict(v.token,changed.token,true,checks,key()),/stage_not_delivered/);
 }finally{e.close();}
});
