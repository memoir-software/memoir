import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker,prepare,markdown,pendingBatch,fixtureScribe,extendPage} from './helpers.ts';
import {createCommandApi,type CommandRequest} from '../src/command-api.ts';
import {editor} from './helpers.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
import {batchLimit} from '../src/engine/unsent.ts';
import {sourceLimit} from '../src/refusals.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {loadSystem} from '../src/system.ts';
import {longIds} from '../src/handles.ts';
import {createHash} from 'node:crypto';
const key=()=>crypto.randomUUID();
const workshopOpening='These workshop notes explain how volunteers prepare shared sessions and interpret the records left by earlier participants. Equipment, terminology and plans are recorded together with the conditions that make each detail useful, so a later reader can tell an observation from a general operating rule. The current guidance leads, while dated results and unsettled questions remain identifiable. People use these notes to coordinate practical work without assuming that a past arrangement still applies. The sections below organize the particular details and point to their supporting evidence where an original statement is available.';
const notes=(detail:string)=>workshopOpening+'\n\n'+detail;

/** Local workshop pages. Connected-memoir intake needs a separate remote fixture. */
function fixture(){
  const f=setup(),{e,m}=f;
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.prepareEdit(w.token,m.index);
  e.prepareEdit(w.token,e.store.unit.ordinary.root);const tools=e.draft(w.token,null,markdown('Tools',notes('The workshop tools are sharpened weekly.')),key()).page;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',notes('Workshop methods.\n\n[[tools]] lists the tools.')),key());
  for(const page of [m.index,tools])e.prepareEdit(w.token,page);e.publish(w.token,e.review(w.token,'Add tools','Native local fixture.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
  prepare(e,f.s.token,m.index);
  return {...f,tools};
}

test('each sent report item becomes restricted evidence, its sender\'s testimony, so a batch of own-work items needs no other source',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    // No warning on add and no refusal at send: the items are their own evidence.
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'I merged PR #12 and the suite passed 40/0.'},key()),{item:1});
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'Doors open at nine.'},key()),{item:2});
    const sent=e.unsent.send(s.token,m.memoir,key());
    assert.deepEqual(Object.keys(sent).sort(),['batches','delivered']);
    assert.equal(sent.batches.length,1);assert.match(sent.batches[0].batch,/^b-[a-z0-9]{6}$/);
    assert.deepEqual({...sent.batches[0],batch:undefined},{batch:undefined,kind:'report',items:[1,2]});
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items,[]);
    // One frozen source per item, of the same kind and integrity as source(), titled with its sender and time.
    const p=e.store.get(sent.batches[0].batch)!;assert.equal(p.data.sources.length,2);
    const context=e.session(s.token).data.context,scribe=worker(e,m.memoir,p.id);
    p.data.sources.forEach((id:string,i:number)=>{
      const r=e.store.get(id)!;assert.equal(r.kind,'report-source');assert.equal(r.parent,p.id);assert.equal(r.memoir,m.memoir);
      assert.equal(r.data.content,p.data.items[i].text);
      assert.match(r.data.description,new RegExp(`^AI testimony: report item ${i+1} from the AI of account Owner, context ${context}, written \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ$`));
      assert.throws(()=>e.sourceRead(s.token,id),{code:'unavailable'});
      const read=e.sourceRead(scribe.token,id);assert.equal(read.contentSha256,createHash('sha256').update(p.data.items[i].text).digest('hex'));
    });
    // Reader experience is retained as testimony too, without an outside original.
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.'},key());
    const experience=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!;
    assert.equal(experience.data.sources.length,1);assert.equal(e.store.get(experience.data.sources[0])!.data.content,'The hours page seems stale.');
  }finally{e.close();}
});
test('outside sources travel beside the item sources, and a scripted scribe cites an item as its sender\'s testimony',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional owner message, 2026-10-19',content:'Yes, close at five.'},key()),{source:1});
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'I asked the owner whether the workshop should close at five; they said yes.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,p=e.store.get(batch)!;
    const [owner,item]=p.data.sources as string[];
    assert.equal(e.store.get(owner)!.data.content,'Yes, close at five.');assert.match(e.store.get(item)!.data.description,/^AI testimony: report item 1 /);
    const w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    const view=longIds(e.store,JSON.parse(e.batches.read(w.token).text));
    assert.deepEqual(view.sources.map((x:any)=>x.source),[owner,item]);
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',workshopOpening+'\n\nThe owner\'s AI reports asking whether to close at five; the owner said yes.[^1][^2]\n\n[^1]: '+item+' The AI\'s question.\n[^2]: '+owner+' The owner\'s answer.'),key());
    e.publish(w.token,e.review(w.token,'Closing time','Fictional.',[owner,item],key()).token,key());
    e.batches.confirm(w.token,{item:1,result:'saved',pages:['index']},key());e.tasks.finish(w.token,'success','Saved.',key());
    assert.match(e.store.get<any>(m.index)!.data.body,new RegExp(`\\[\\^1\\]: ${item}`));
  }finally{e.close();}
});
test('relevant pages: local pages are accepted; an unlinkable memoir is refused with its reason',()=>{
  const {e,m,s}=fixture();try{
    
    const added=e.unsent.add(s.token,m.memoir,{kind:'report',text:'The tool schedule seems out of date.',pages:['index','[[tools]]']},key());
    assert.deepEqual(added,{item:1});
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items[0].pages,['index','tools']);
    const refused=(pages:string[],reason:RegExp)=>assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'x',pages},key()),
      (error:any)=>error.code==='relevant_page'&&reason.test(JSON.parse(error.message).reason)&&/memoir-name:page-name/.test(JSON.parse(error.message).message));
    refused(['private-notes:index'],/cannot link to a memoir named private-notes/);
    refused(['missing-page'],/no current page by that name/);
    refused(['missing'],/no current page by that name/);

    assert.equal(e.unsent.list(s.token,m.memoir).items.length,1);
  }finally{e.close();}
});

test('one canonical send keeps knowledge and reader experience together and delivers owner messages',async()=>{
  const {e,m,a}=setup();try{
    const api=createCommandApi(e,{testMode:true});let context:string|undefined,acknowledge:string|undefined,lastRequest:CommandRequest,lastPacket:any;
    const call=async(command:string,args:any={})=>{
      lastRequest={contract:api.contract(),alias:'memoir',requestId:key(),acknowledge,input:{command,context,arguments:command==='startup'?args:{memoir:'memoir',...args}}};
      lastPacket=await api.command(a.token,lastRequest);context=lastPacket.context??context;acknowledge=lastPacket.requestId;
      return ['startup','read'].includes(command)?lastPacket.result:JSON.parse(lastPacket.result.content[0].text);
    };
    assert.equal((await call('startup')).isError,undefined);
    await call('read',{page:'index'});
    assert.deepEqual(await call('source',{title:'Fictional notice, 2026-10-19',excerpt:'Deliveries end at 17:00.'}),{source:1});
    assert.deepEqual(await call('contribute',{text:'Deliveries end at 17:00.',sources:[1]}),{item:1,sources:[1]});
    assert.deepEqual(await call('contribute',{text:'The delivery page contradicts the notice.',sources:'own account'}),{item:2,sources:'own account'});
    assert.deepEqual(await call('message',{text:'Could the editor review delivery guidance?'}),{item:3});
    assert.deepEqual(await call('contribute',{text:'The notice applies on weekdays.',sources:'own account'}),{item:4,sources:'own account'});
    assert.deepEqual(await call('unsent',{remove:{item:4}}),{removed:{item:4}});
    assert.equal((await call('unsent',{remove:{item:4}})).error,'unsent_entry');
    assert.deepEqual(await call('feedback',{text:'The canonical contribution receipt was clear.'}),{item:5});
    const sent=await call('send');
    assert.deepEqual(await createCommandApi(e).command(a.token,lastRequest!),JSON.parse(JSON.stringify(lastPacket)),'a lost send response replays the original complete packet');
    assert.deepEqual(sent.batches.map((p:any)=>[p.kind,p.items]),[['report',[1,2]]]);assert.deepEqual(sent.delivered,[3,5]);
    const report=e.store.get(sent.batches[0].batch)!;
    assert.deepEqual(e.feedbackStore.list('developer-feedback').map(r=>r.data.text),['The canonical contribution receipt was clear.']);
    assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('report-source',{parent:report.id}).length,3);assert.equal(e.store.list('source').length,0);
    assert.deepEqual(report.data.sources.map((id:string)=>e.store.get(id)!.data.content),['Deliveries end at 17:00.','Deliveries end at 17:00.','The delivery page contradicts the notice.']);
    assert.deepEqual([report.data.kind,report.state],['report','pending']);
    assert.equal(report.data.context,e.contexts.open(a.token,context!).session);
    const delivered=e.store.list('message',{memoir:m.memoir,state:'pending'}).filter(r=>r.data.kind==='message');
    assert.equal(delivered.length,1);assert.equal(delivered[0].data.recipient,`editor:${m.memoir}`);assert.equal(delivered[0].data.information,'Could the editor review delivery guidance?');
    assert.equal(delivered[0].data.replyRequired,false);assert.deepEqual(e.editor.eligibility(m.memoir),{eligible:true,reason:'activity'});
    assert.deepEqual((await call('unsent')).items,[]);
    assert.equal((await call('send')).error,'nothing_unsent');
    assert.deepEqual(await call('contribute',{text:'Another concern.',sources:'own account'}),{item:6,sources:'own account'});
  }finally{e.close();}
});

test('a batch never spans contexts: each context sends its own unsent items',()=>{
  const {e,m,a,s}=setup();try{
    prepare(e,s.token,m.index);
    const other=e.contexts.open(a.token,'second-context');prepare(e,other.token,other.entry);prepare(e,other.token,m.index);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'First context concern.'},key());
    e.unsent.add(other.token,m.memoir,{kind:'report',text:'Second context concern.'},key());
    const first=e.unsent.send(s.token,m.memoir,key()).batches[0],second=e.unsent.send(other.token,m.memoir,key()).batches[0];
    assert.deepEqual([first.items,second.items],[[1],[1]]);
    const [p,q]=[first,second].map(x=>e.store.get(x.batch)!);
    assert.equal(p.data.context,s.session);assert.equal(q.data.context,other.session);
    assert.deepEqual(p.data.items.map((i:any)=>i.text),['First context concern.']);
    // Both belong to the account: either context lists and waits on them.
    assert.deepEqual(e.batches.list(other.token).batches.map(x=>x.batch),[second.batch,first.batch]);
    assert.equal(e.batches.wait(other.token,first.batch).progress,'queued');
  }finally{e.close();}
});

test('the reading trail names pages, revisions and times without content, filtered to the scribes\' audience',()=>{
  const {e,m,s,tools}=fixture();try{
    prepare(e,s.token,m.index);prepare(e,s.token,tools);
    // The owner reads private editor memory, which the memoir's scribes cannot see.
    const editorIndex=e.store.get(m.editor)!.data.index;prepare(e,s.token,editorIndex);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'A concern.'},key());
    const p=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!;
    const pages=p.data.trail.map((t:any)=>t.page);
    assert.ok(pages.includes(m.index));assert.ok(pages.includes(tools));
    assert.equal(pages.includes(editorIndex),false);assert.equal(pages.some((page:string)=>page.startsWith('sys_')),false);
    for(const entry of p.data.trail)assert.deepEqual(Object.keys(entry).sort(),['at','page','revision']);
  }finally{e.close();}
});

test('a sent report becomes one scribe task whose reply wait returns',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'Deliveries end at 17:00.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Deliveries end at 17:00.',pages:['index']},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch,p=e.store.get(batch)!;
    assert.equal(e.batches.wait(s.token,batch).progress,'queued');
    const launched=e.tasks.launchBatch(pendingBatch(e,m.memoir,'report')!,key());
    assert.equal(e.store.get(launched.task!)!.data.batch,batch);assert.equal(e.store.get(batch)!.data.task,launched.task);
    assert.equal(pendingBatch(e,m.memoir,'report'),undefined);
    const w=e.tasks.start(launched.task!,key(),key());prepare(e,w.token,w.entry);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.batches.confirm(w.token,{item:1,result:'already_saved',pages:['index']},key());
    e.tasks.finish(w.token,'success','The deadline was already represented.',key());
    const waited=e.batches.wait(s.token,batch);
    assert.equal(waited.progress,'completed');assert.equal(waited.reply,'The deadline was already represented.\n\nItem 1: already saved in “Index” (index).');
    assert.throws(()=>e.batches.wait(e.contexts.open(e.createAccount(m.memoir,'Other').token,'x').token,batch),/unavailable/);
  }finally{e.close();}
});

test('feedback is an unsent-item kind in test mode, and a send without any reminds once',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'Not in test mode.'},key()),/message_kind/);
    enrollDogfood(e,s.session,'reader');
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'A concern.'},key());
    assert.match(e.unsent.send(s.token,m.memoir,key()).reminder!,/^Development test mode: add your reflection/);
    e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'The unsent items page was clear.'},key());
    assert.deepEqual(e.unsent.send(s.token,m.memoir,key()),{batches:[],delivered:[2]});
    assert.equal(e.feedbackStore.list('developer-feedback')[0].data.text,'The unsent items page was clear.');
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Later concern.'},key());
    assert.equal(e.unsent.send(s.token,m.memoir,key()).reminder,undefined);
  }finally{e.close();}
});

test('the unsent items hold its sources and pages within one scribe\'s size bound',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    // Sources within their own limit can still fill one scribe's batch.
    const sources=Math.floor((batchLimit-10)/sourceLimit);
    for(let n=0;n<sources;n++)e.unsent.source(s.token,m.memoir,{title:`Excerpt ${n+1} of a fictional archive`,content:'x'.repeat(sourceLimit)},key());
    e.unsent.source(s.token,m.memoir,{title:'Last excerpt of a fictional archive',content:'x'.repeat(batchLimit-10-sources*sourceLimit)},key());
    assert.throws(()=>e.unsent.source(s.token,m.memoir,{title:'More',content:'y'.repeat(20)},key()),/batch_size/);
    assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep it.',pages:['index']},key()),/batch_size/);
    assert.equal(e.unsent.list(s.token,m.memoir).sources.length,sources+1);
  }finally{e.close();}
});

test('a source above its limit is refused as it is added, for outside contexts and the editor alike (#501)',()=>{
  const {e,m,a,s}=setup();try{
    const b=new MemoryBridge(e,a.token),call=(name:string,args:any)=>JSON.parse(b.call(name,{memoir:'memoir',...args},'bridge',key()).content[0].text);
    b.call('startup',{},'bridge',key());b.call('read',{memoir:'memoir',page:'index'},'bridge',key());
    assert.deepEqual(call('source',{title:'Excerpt of the fictional workshop handbook, section 2',excerpt:'w'.repeat(sourceLimit)}),{source:1});
    const refused=call('source',{title:'Fictional workshop handbook',excerpt:'w'.repeat(sourceLimit+1)});
    assert.equal(refused.error,'source_too_large');
    assert.equal(refused.characters,sourceLimit+1);assert.equal(refused.limit,sourceLimit);
    assert.match(refused.message,/^Nothing was added\. A source holds at most 5,000 characters/);
    assert.match(refused.message,/several sources/);assert.match(refused.message,/excerpt/);
    // Nothing was added: the next source keeps the next number.
    assert.deepEqual(call('unsent',{}).sources.map((x:any)=>x.source),[1]);
    assert.deepEqual(call('source',{title:'Excerpt of the fictional workshop handbook, section 3',excerpt:'Tools return to the wall.'}),{source:2});
    // The editor's own account for its memory is limited too.
    const mgr=editor(e,m.memoir,a.token);
    const memory=e.memoir(e.session(mgr.token).memoir).data.editor;
    assert.throws(()=>e.unsent.source(mgr.token,memory,{title:'Editor reasoning, fictional',content:'r'.repeat(sourceLimit+1)},key()),/source_too_large/);
    assert.deepEqual(e.unsent.source(mgr.token,memory,{title:'Editor reasoning, fictional',content:'Navigation questions recur.'},key()),{source:1});
  }finally{e.close();}
});

test('the teaching states the same source limit the refusal enforces (#501)',()=>{
  const limit=`at most ${sourceLimit.toLocaleString('en-US')} characters`;
  for(const page of ['save','source-help','commands-contribute'])
    assert.ok(loadSystem().find(p=>p.name===page)!.body.includes(limit),page);
});

test('relevant pages accept the spellings read and item_confirm accept and store the canonical name (#623)',()=>{
  const {e,m,s,tools}=fixture();try{
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const plans=e.draft(w.token,null,markdown('Plans: spring',notes('The spring plans are fictional.')),key()).page;
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',notes('Fictional index.\n\n[[plans-spring]] holds the spring plans.\n[[tools]] lists the tools.')),key());
    for(const page of [m.index,plans])e.prepareEdit(w.token,page);e.publish(w.token,e.review(w.token,'Add plans','Fictional fixture.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
    prepare(e,s.token,m.index);
    // Local IDs, wrapped or bare, and a local name from a title with a colon.
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The plans need a date.',pages:[m.index,`[[${plans}]]`,'plans-spring',tools,'[[index]]']},key());
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items[0].pages,['index','plans-spring','tools']);
    assert.deepEqual(e.store.get(`unsent:${e.session(s.token).id}:${m.memoir}`)!.data.items[0].pages.map((p:any)=>p.page),[m.index,plans,tools]);
    // A colon whose prefix names no linked memoir is not a memoir door; the refusal says both.
    const refused=(pages:string[],reason:RegExp)=>assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'x',pages},key()),
      (error:any)=>error.code==='relevant_page'&&reason.test(JSON.parse(error.message).reason));
    refused(['Plans: autumn'],/no current page by that name or ID, and it cannot link to a memoir named Plans/);
    // A page of a memoir the destination cannot link to, by ID.
    const independent=setup(),other=independent.m;independent.e.close();
    refused([other.index],/no current page by that name or ID/i);


  }finally{e.close();}
});

test('relevant pages use current local names, independent of delivered links (#623)',()=>{
  const {e,m,s,tools}=fixture();try{
    const add=(pages:string[])=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'The tools list may be stale.',pages},key());
    // Page suggestions resolve current names without depending on earlier link delivery.

    prepare(e,s.token,m.index);

    add(['tools']);
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items[0].pages,['tools']);
    assert.equal(e.store.get(`unsent:${e.session(s.token).id}:${m.memoir}`)!.data.items[0].pages[0].page,tools);
  }finally{e.close();}
});

test('a report scribe names a page by ID in item_confirm, and the final reply names it too (#623)',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The index is confusing.'},key());
    const batch=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
    const w=worker(e,m.memoir,batch,'report');prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.batches.confirm(w.token,{item:1,result:'unchanged',reason:'The index already answers this.',pages:[m.index]},key());
    e.tasks.finish(w.token,'success','The index already answers this.',key());
    assert.deepEqual(e.store.get(batch)!.data.confirmations[1].pages,[m.index]);
    assert.equal(e.batches.wait(s.token,batch).reply,'The index already answers this.\n\nItem 1: no page change (investigated “Index” (index)): The index already answers this.');
    assert.equal(e.store.list('message',{memoir:m.memoir}).some(r=>r.data.kind==='outcome'),false);
  }finally{e.close();}
});

test('an internal worker names its own unpublished draft: resolved at finish once published, else dropped and said (#707)',()=>{
  const {e,m,s}=setup();try{
    prepare(e,s.token,m.index);
    const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const glossary=e.draft(w.token,null,markdown('Glossary',notes('Fictional terms.')),key()).page;
    e.prepareEdit(w.token,e.store.unit.ordinary.root);const extra=e.draft(w.token,null,markdown('Extra',notes('A page this task abandons.')),key()).page;
    for(const page of [glossary,'glossary',`[[${glossary}]]`])e.unsent.add(w.token,m.memoir,{kind:'report',text:'The glossary needs an owner.',pages:[page]},key());
    e.unsent.add(w.token,m.memoir,{kind:'report',text:'Extra was abandoned.',pages:['extra',m.index]},key());
    assert.deepEqual(e.unsent.list(w.token,m.memoir).items.map(i=>i.pages),[['glossary'],['glossary'],['glossary'],['extra','index']]);
    e.revertDraft(w.token,extra,key());
    e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',workshopOpening+'\n\n[[glossary]] defines the terms.'),key());
    for(const page of [m.index,glossary])e.prepareEdit(w.token,page);e.publish(w.token,e.review(w.token,'Glossary','Fictional.',[],key()).token,key());
    const sent=e.tasks.finish(w.token,'success','Added a glossary.',key()).sent!;
    assert.deepEqual(sent.unpublishedPagesDropped,[{item:4,page:'extra'}]);
    const items=e.store.get(sent.batches[0].batch)!.data.items;
    assert.deepEqual(items.map((i:any)=>i.pages.map((p:any)=>p.page)),[[glossary],[glossary],[glossary],[m.index]]);
    assert.deepEqual(items[0].pages[0],{page:glossary,revision:e.latestRevision(glossary),name:'glossary'});
    // An outside context still cannot name an unpublished page.
    assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'x',pages:['extra']},key()),(error:any)=>error.code==='relevant_page');
  }finally{e.close();}
});

test('the unsent items are private to its context and memoir',()=>{
  const {e,m,a,s}=setup();try{
    prepare(e,s.token,m.index);
    const other={memoir:'absent-memoir'};
    assert.throws(()=>e.unsent.add(s.token,other.memoir,{kind:'report',text:'x'},key()),/unavailable/);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Mine.'},key());
    const second=e.contexts.open(a.token,'second');prepare(e,second.token,second.entry);
    assert.deepEqual(e.unsent.list(second.token,m.memoir).items,[]);
  }finally{e.close();}
});

test('the bridge accepts relevant pages in the names reading displays and stores the destination\'s spelling',()=>{
  const {e,m,a,tools}=fixture();try{
    const b=new MemoryBridge(e,a.token),call=(name:string,args:any)=>JSON.parse(b.call(name,{memoir:'memoir',...args},'bridge',key()).content[0].text);
    b.call('startup',{},'bridge',key());b.call('read',{memoir:'memoir',page:'index'},'bridge',key());
    assert.deepEqual(call('contribute',{text:'The schedule may be stale.',pages:['[[memoir:index]]','tools'],sources:'own account'}),{item:1,sources:'own account'});
    assert.deepEqual(call('unsent',{}).items[0].pages,['index','tools']);
    const refused=call('contribute',{text:'x',pages:['elsewhere:index'],sources:'own account'});
    assert.equal(refused.error,'relevant_page');assert.match(refused.reason,/cannot link to a memoir named elsewhere/);
    const proposal='A new page on blade care could explain how to store the workshop tools.';
    const missing=call('contribute',{text:proposal,pages:['blade-care'],sources:'own account'});
    assert.equal(missing.error,'relevant_page');
    assert.match(missing.message,/To propose a new page, describe it in your report and suggest a likely existing parent/);
    assert.equal(call('unsent',{}).items.length,1);
    assert.equal(e.store.get(`unsent:${b.hostReader('bridge').session}:${m.memoir}`)!.data.items[0].pages[1].page,tools);
    // Outside contributions refuse page IDs, naming the name to use instead.
    call('source',{title:'Fictional note',excerpt:'The schedule changed.'});
    for(const page of [m.index,`[[${tools}]]`])assert.equal(call('contribute',{text:'The schedule changed.',pages:[page],sources:[1]}).error,'page_name_required');
    assert.match(call('contribute',{text:'The schedule changed.',pages:[`[[${tools}]]`],sources:[1]}).message,/"tools"/);
    assert.deepEqual(call('contribute',{text:proposal,pages:['[[tools]]'],sources:[1]}),{item:2,sources:[1]});
    assert.deepEqual(call('unsent',{}).items[1].pages,['tools']);
  }finally{e.close();}
});

test('test-mode feedback, and only feedback, is accepted when the task preparation went stale (#762)',()=>{
  const {e,m}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Integrate fictional evidence.',required:[m.index]});
    const w=e.tasks.start(t.task,key(),key());prepare(e,w.token,w.entry);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);enrollDogfood(e,w.session);
    extendPage(e,m.memoir,m.index,markdown('Index',notes('The workshop opens at nine.\n\nA changed fictional detail.')));
    assert.throws(()=>e.unsent.add(w.token,m.memoir,{kind:'report',text:'A concern.'},key()),/task_preparation/);
    assert.equal(e.unsent.add(w.token,m.memoir,{kind:'feedback',text:'Preparation went stale mid-task.'},key()).item,1);
  }finally{e.close();}
});
