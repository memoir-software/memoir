/** No AI sees or types an internal page or memoir ID (decided 2026-10-26):
 * every result, refusal and delivered text names pages and memoirs as a
 * person does, and every other record by a short handle, through one
 * presentation boundary (src/presentation.ts). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {workerTools} from '../src/runner.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {resolveHandle} from '../src/handles.ts';
import {runAccountCommand,accountCommandNames} from '../src/account-commands.ts';
import type {Engine,Role} from '../src/engine/core.ts';
import {setup,worker,prepare,workshopMarkdown,seedRequires,sendMemory,source as admit,runWorker,fixtureScribe} from './helpers.ts';

const key=()=>crypto.randomUUID();
const longId=/\b[mp]_[0-9a-f]{32}\b/;
/** Any long internal ID or bare content digest. An outside source's
 * contentSha256 is a checksum an outside AI compares locally, not an ID. */
const anyLongId=/\b[a-z]+_(?:[0-9a-f]{64}|[0-9a-f]{32})\b|(?<!"contentSha256\\?":\\?")\b[0-9a-f]{64}\b/;
const parse=(text:string)=>{try{return JSON.parse(text);}catch{return text;}};

/** A fictional workshop: Shipping requires Labels and cites a source. */
function workshop() {
  const f=setup(),{e,m,s}=f;
  const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);
  const source=admit(e,s.token,'Fictional carrier note','The carrier collects on Fridays.');
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const labels=e.draft(seed.token,null,workshopMarkdown('Labels','Labels name each crate.'),key()).page;
  e.prepareEdit(seed.token,e.store.unit.ordinary.root);const shipping=e.draft(seed.token,null,workshopMarkdown('Shipping','Shipping leaves on Fridays.[^1]\n\n[^1]: '+source),key()).page;
  e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,workshopMarkdown('Index',`Workshop knowledge.\n\n[[${labels}]] explains labels.\n\n[[${shipping}]] explains shipping.`),key());
  e.prepareEdit(seed.token,labels);e.prepareEdit(seed.token,shipping);
  e.publish(seed.token,e.review(seed.token,'Seed','Fictional seed.',[source],key()).token,key());e.tasks.finish(seed.token,'success','Seeded.',key());seedRequires(e,shipping,[labels]);
  prepare(e,s.token,m.index);
  return {...f,labels,shipping,source,seedTask:seed.task};
}
/** Calls a worker's tools as Pi does, keeping every text it returns. */
function driver(e:Engine,token:string,role:Role,seen:{who:string;tool:string;text:string}[]) {
  const tools=workerTools(e,token,role,undefined,undefined,true),called=new Set<string>();
  const call=async(name:string,args:any={})=>{
    const tool=tools.find(t=>t.name===name);assert.ok(tool,`${role} has no ${name}`);called.add(name);
    let text:string;
    try{text=((await tool.execute(key(),tool.prepareArguments!(args) as any)).content[0] as any).text;}catch(error){text=(error as Error).message;}
    seen.push({who:role,tool:name,text});return parse(text);
  };
  return {call,missing:()=>tools.map(t=>t.name).filter(n=>!called.has(n))};
}

test('every result an AI receives names pages and memoirs, never by internal ID, across every tool',async()=>{
  const {e,m,a,s,labels,shipping,seedTask}=workshop();try{
    const seen:{who:string;tool:string;text:string}[]=[];
    // A memory scribe answers a batch naming Shipping.
    const batch=sendMemory(e,s.token,'Shipping now leaves on Thursdays.',{source:{title:'Fictional carrier update',content:'From now on the carrier collects on Thursdays.'},pages:['shipping']}).batch;
    const w=worker(e,m.memoir,batch),scribe=driver(e,w.token,'report',seen);
    // Bound local workers have no archive capability here. The offline catalogue
    // remains maximal; real sealed archive paths run in unit-archives-acceptance.
    assert.ok(!workerTools(e,w.token,'report',undefined,undefined,true).some(t=>t.name==='archives'));
    for(const name of ['read','edit_prepare','draft_write','draft_read','draft_revert'])await scribe.call(name,{page:'shipping',document:'editorial-rules',...(name==='draft_write'?{markdown:'# This page\n\n# Everything below\n\nFictional policy.'}:{})});
    const packet=parse((await scribe.call('batch_read')).text);const sent=packet.sources[0].source;
    const excerpt=await scribe.call('source_excerpt',{source:sent,title:'Carrier schedule',excerpt:'the carrier collects on Thursdays.'});
    assert.equal(excerpt.excerpt,'the carrier collects on Thursdays.');
    // A page ID is refused; the scripted reader chooses each prerequisite separately.
    assert.match((await scribe.call('read',{page:shipping})).message,/"shipping"/);
    const withheld=await scribe.call('read',{page:'shipping'});assert.equal(withheld.status,'withheld');
    for(const p of withheld.missing)await scribe.call('read',{page:p.page});
    const read=await scribe.call('read',{page:'shipping'});assert.equal(read.page,'shipping');assert.match(read.markdown,/requires:\n  - labels\n/);
    await scribe.call('preparation',{page:'shipping'});await scribe.call('find',{query:'Fridays'});
    const history=await scribe.call('page_history',{page:'shipping'});
    await scribe.call('history_read',{page:'shipping',snapshot:history.revisions[0].revision});
    await scribe.call('passage_history',{page:'shipping',quote:'leaves on Fridays'});
    await scribe.call('publication_read',{publication:history.revisions[0].publication});
    await scribe.call('source_reference',{page:'shipping',reference:'1',locate:true});
    const located=await scribe.call('source_locate',{source:sent,quote:'Thursdays'});
    await scribe.call('source_passage',{source:sent,version:located.version});
    await scribe.call('source_read',{source:sent});await scribe.call('source_read_part',{source:sent});
    // Draft text naming a page by ID, linked or bare, is refused with the names to write.
    const refused=await scribe.call('draft_write',{page:'shipping',markdown:workshopMarkdown('Shipping',`Shipping leaves on Thursdays; see [[${labels}]] and ${labels}.`,['labels'])});
    assert.equal(refused.error,'page_name_required');assert.match(refused.message,/replace each with \[\[labels\]\], in order/);
    await scribe.call('edit_prepare',{page:'shipping'});
    const drafted=await scribe.call('draft_write',{page:'shipping',markdown:workshopMarkdown('Shipping','Shipping leaves on Thursdays.[^1]\n\n[^1]: '+sent,['labels'])});
    assert.equal(drafted.page,'shipping');
    assert.match(drafted.revision,/^v-/);
    // An edit applies to the version this context last received; no revision is needed.
    const edited=await scribe.call('draft_edit',{page:'shipping',edits:[{old:'on Thursdays.',new:'on Thursdays at noon.'}]});
    assert.match(edited.revision,/^v-/);assert.notEqual(edited.revision,drafted.revision);
    await scribe.call('draft_list');await scribe.call('draft_read',{page:'shipping',diff:true});
    await scribe.call('task_inspect',{task:w.task});await scribe.call('task_history',{task:w.task});
    for(let event=1;event<=6;event++)await scribe.call('task_history_event',{task:w.task,event});
    const observed=await scribe.call('curation_issue',{page:'labels',observation:`The Labels page ${labels} may need a carrier note.`,outcome:'Retained the related observation.',items:[1]});
    assert.match(observed.issue,/^i-/);
    await scribe.call('curation_issues',{page:'labels'});
    assert.equal((await scribe.call('curation_issue_read',{issue:observed.issue})).complete,true);
    await scribe.call('task_wait',{task:'t-none00'});
    assert.ok(!workerTools(e,w.token,'report').some(t=>t.name==='dated_review'));
    await scribe.call('page_rename',{page:shipping,title:'Dispatch'});
    await scribe.call('feedback',{text:'Fictional feedback.'});await scribe.call('unsent');
    await scribe.call('task_scratchpad',{text:`Edited ${shipping} for the new day.`});
    const review=await scribe.call('publication_review',{summary:'Thursdays',explanation:'The carrier changed its day.',sources:[sent],bounded:true});
    assert.match(review.token,/^w-/);
    await scribe.call('publication_review_part',{token:review.token});
    await scribe.call('publication_commit',{token:review.token});
    await scribe.call('item_confirm',{item:1,result:'saved',pages:['shipping']});
    await scribe.call('draft_revert',{page:'shipping'});assert.ok(edited.revision);
    for(const name of ['session_alarm','session_handoff','task_finish'])await scribe.call(name,{});
    assert.deepEqual(scribe.missing(),[]);

    // A scribe without submitted intake cannot select a submitted excerpt.
    const r=worker(e,m.memoir,undefined,'report'),reporter=driver(e,r.token,'report',seen);
    assert.ok(!workerTools(e,r.token,'report').some(t=>t.name==='source_excerpt'));
    await reporter.call('read',{page:'shipping'});await reporter.call('task_inspect',{task:w.task,full:true});
    for(const name of workerTools(e,r.token,'report',undefined,undefined,true).map(t=>t.name))if(!['read','task_inspect'].includes(name))await reporter.call(name,{});
    assert.deepEqual(reporter.missing(),[]);

    // The direct editor claims a real owner message and writes its own stage.
    e.unsent.add(s.token,m.memoir,{kind:'message',text:'Clarify the shipping instructions.',pages:['shipping']},key());
    e.unsent.send(s.token,m.memoir,key());
    const editorTask=e.editor.launch(m.memoir,{},key()).task;assert.ok(editorTask);
    const editorSession=e.tasks.start(editorTask,key(),key());prepare(e,editorSession.token,editorSession.entry);
    for(const page of editorSession.required)prepare(e,editorSession.token,page);
    const writer=driver(e,editorSession.token,'editor',seen);
    await writer.call('read',{page:'shipping',document:'editorial-rules'});
    const status=await writer.call('editor_status');
    const listed=(await writer.call('editor_inbox')).messages[0];
    const message=await writer.call('editor_message_read',{message:listed.id});
    assert.match(message.id,/^m-/);assert.ok(!('session' in message));
    assert.equal(message.id,listed.id);assert.deepEqual(message.pages.map((p:any)=>p.page),['shipping']);
    assert.equal((await writer.call('editor_attention')).work.kind,'message');
    assert.equal((await writer.call('editor_consider',{text:'Considered the clarification request.'})).considered,true);
    await writer.call('editor_conclude',{message:'none',text:'Fictional.'});
    const explored=await writer.call('editor_explore');assert.ok(explored.pages.some((p:any)=>p.page==='shipping'));
    await writer.call('editor_explore',{page:'shipping'});await writer.call('editor_page_usage',{page:'shipping'});await writer.call('editor_activity');
    await writer.call('curation_issues',{page:'labels'});await writer.call('curation_issue_read',{issue:observed.issue});

    // Working text copied with long IDs and a revision digest reads with handles.
    const long=resolveHandle(e.store,message.id) as string;assert.match(long,/^msg_/);
    await writer.call('read',{page:'index'});await writer.call('read',{page:'labels'});const current=await writer.call('read',{page:'shipping'});
    assert.equal(current.status,'delivered');
    await writer.call('base_read',{page:'shipping'});
    const digest=e.store.get(shipping)!.data.revision as string;assert.match(digest,/^[0-9a-f]{64}$/);
    await writer.call('task_scratchpad',{text:`Clarify ${shipping} at ${digest} for ${long}; keep ${labels}.`});
    const task=status.task;assert.match(task,/^t-/);
    const pad=(await writer.call('task_inspect',{task,full:true})).scratchpad;
    assert.equal(pad,`Clarify [[shipping]] at ${current.revision} for ${message.id}; keep [[labels]].`);
    await writer.call('reorganization_check',{checks:{original:'Read the carrier note.',preservation:'Keep every fact.',connections:'Keep Labels required.'}});
    assert.match((await writer.call('reorganization_protect',{pages:[shipping],subtree:false})).message,/"shipping"/);
    assert.deepEqual((await writer.call('reorganization_protect',{pages:['shipping'],subtree:false})).pages,['shipping']);
    await writer.call('page_rename',{page:'labels',title:'Crate labels'});await writer.call('page_retire',{page:'labels'});
    await writer.call('draft_revert',{page:'labels'});
    for(const name of ['read','edit_prepare','draft_write','draft_read','draft_revert'])await writer.call(name,{page:'shipping',document:'editorial-rules',...(name==='draft_write'?{markdown:'# This page\n\n# Everything below\n\nFictional policy.'}:{})});
    await writer.call('edit_prepare',{page:'shipping'});
    const draft=await writer.call('draft_write',{page:'shipping',markdown:current.markdown+'\n\nThe dispatch note records the handoff.'});
    assert.match(draft.revision,/^v-/);
    await writer.call('draft_edit',{page:'shipping',edits:[{old:'records the handoff',new:'describes the handoff'}]});
    await writer.call('draft_read',{page:'shipping'});await writer.call('draft_list');
    const stage=await writer.call('publication_review',{summary:'Clarify',explanation:'Clarify Shipping for volunteers who already read Labels.',sources:[]});
    await writer.call('publication_review_part',{token:stage.token??'none'});await writer.call('publication_commit',{token:stage.token??'none'});
    for(const name of ['find','preparation','page_history','history_read','passage_history','publication_read','task_history','task_history_event','source_locate','source_passage','source_read','source_read_part','source_reference'])
      await writer.call(name,name==='preparation'?{page:'shipping'}:name.startsWith('task_')?{task,event:1}:{});
    const memory=status.editorMemory.memoir;
    await writer.call('contribute',{text:`Shipping ${shipping} changed days.`,memoir:memory});
    await writer.call('source',{title:'Fictional note',excerpt:'Shipping changed days.',memoir:memory});
    await writer.call('contribute',{text:'Fictional report.'});await writer.call('message',{text:'Fictional message.',to:message.sender});
    await writer.call('feedback',{text:'Fictional feedback.'});await writer.call('unsent');await writer.call('send');
    await writer.call('wait',{batch:'b-none00'});await writer.call('omissions_accept',{batch:'b-none00',reason:'Fictional.'});

    // The reviewer reads the stage by name.
    const reviewerTask=stage.reviewers?.[0]&&resolveHandle(e.store,stage.reviewers[0]) as string;assert.ok(reviewerTask,JSON.stringify(stage));
    const v=e.tasks.start(reviewerTask,key(),key());prepare(e,v.token,v.entry);
    const reviewer=driver(e,v.token,'reviewer',seen);
    const packetStage=await reviewer.call('review_stage');assert.match(packetStage.review,/^w-/);await reviewer.call('review_stage_part',{});
    await reviewer.call('review_page',{version:'old',page:'shipping'});await reviewer.call('review_page',{version:'proposed',page:'shipping'});
    for(const name of ['read','preparation','find','page_history','history_read','passage_history','publication_read','task_history','task_history_event','source_locate','source_passage','source_read','source_read_part','source_reference','contribute','feedback','task_scratchpad'])
      await reviewer.call(name,name==='read'||name==='preparation'?{page:'shipping'}:name.startsWith('task_')?{task,event:2}:name==='contribute'?{text:'Fictional.',pages:['shipping']}:name==='feedback'||name==='task_scratchpad'?{text:'Fictional.'}:{});
    await reviewer.call('review_verdict',{review:packetStage.review??'none',approved:false,findings:{original:'Checked.',preservation:'Kept.',connections:'Kept.'}});
    for(const name of ['session_alarm','session_handoff','task_finish'])await reviewer.call(name,{});
    assert.deepEqual(reviewer.missing(),[]);
    for(const name of ['task_wait','reorganization_abandon','session_alarm','session_handoff','task_finish'])await writer.call(name,{});
    assert.deepEqual(writer.missing(),[]);

    // The owner's outside AI calls every tool its bridge lists.
    const b=new MemoryBridge(e,a.token,true),context='owner',called=new Set<string>();
    const outside=async(name:string,args:any={})=>{called.add(name);
      const out=await b.callAsync(name,{...(name==='startup'?{}:{memoir:'memoir'}),...args},context,key());const text=out.content.map((c:any)=>c.text).join('\n');
      seen.push({who:'outside',tool:name,text});return parse(text.split('\n\n')[0]);};
    await outside('startup');await outside('status');await outside('failure_notices');
    assert.deepEqual((await outside('archives')).archives,[]);
    assert.equal((await outside('read',{page:shipping})).error,'page_name_required');
    const readOutside=async(page:string):Promise<any>=>{let r=await outside('read',{page});if(r.missing){for(const p of r.missing)await readOutside(p.page);r=await outside('read',{page});}return r;};
    await readOutside('shipping');await outside('read',{page:'shipping',document:'editorial-rules'});await outside('preparation',{page:'shipping'});await outside('read_with_preparation',{page:'shipping'});await outside('find',{query:'Fridays'});
    const revisions=(await outside('page_history',{page:'shipping'})).revisions;
    await outside('history_read',{page:'shipping',snapshot:revisions[0].revision});await outside('passage_history',{page:'shipping',quote:'Shipping'});
    await outside('publication_read',{publication:revisions[0].publication});
    await outside('task_inspect',{task});await outside('task_history',{task});
    for(let event=1;event<=8;event++)await outside('task_history_event',{task,event});
    for(const name of ['source_locate','source_passage','source_read','source_read_part'])await outside(name,{source:'none'});
    await outside('source_reference',{page:'shipping',reference:'1'});
    for(const kind of ['contribute','message','feedback'])await outside(kind,{text:'Fictional contribution.',pages:['shipping']});
    await outside('source',{title:'Fictional',excerpt:'Fictional excerpt.'});await outside('unsent');await outside('send');await outside('sent');await outside('wait',{batch:'b-none00'});
    for(const name of ['editor_status','editor_activity','editor_explore'])await outside(name);
    // An account is named by its handle, and a message reaches it by that handle.
    const sender=(await outside('editor_inbox')).find((m:any)=>/^a-/.test(m.sender))?.sender;assert.ok(sender);
    const {item}=await outside('message',{text:'Fictional reply.',to:sender});
    assert.equal((await outside('unsent')).items.find((i:any)=>i.item===item).to,sender);
    await outside('editor_page_usage',{page:'shipping'});
    await outside('onboarding',{offers:'off'});
    await outside('help',{command:'read'});
    assert.deepEqual(b.list().map(t=>t.name).filter(n=>!called.has(n)),[]);

    // It calls every account command too, as the endpoint lists them beside
    // the bridge's tools; a UI's ids:true keeps stable IDs.
    const access={name:'memoir',credential:a.token},accountCalled=new Set<string>();
    const account=(name:string,args:any={})=>{accountCalled.add(name);
      const text=(runAccountCommand(e,access,name,args).content[0] as any).text;seen.push({who:'account',tool:name,text});return parse(text);};
    const catalog=account('memoirs',{limit:1});assert.equal(catalog.next,catalog.items[0].name);
    assert.notEqual(account('memoirs',{after:catalog.next}).items[0].name,catalog.next,'next pages by name');
    const sample=account('reading_sample',{scope:'mine',page:'index'});
    assert.equal(sample.scope,'mine');assert.ok(sample.nodes.some((n:any)=>n.page==='index'&&n.delivered));
    account('structure');account('page_view',{page:'shipping'});
    const delivered=account('inbox').messages.items[0];assert.match(delivered.id,/^m-/);assert.match(delivered.task,/^t-/);
    assert.equal(account('message_read',{message:delivered.id}).message,delivered.id);
    assert.deepEqual(account('message_done',{message:delivered.id}),{message:delivered.id,status:'done'});
    // An app that stored the long ID still marks it.
    const stored=resolveHandle(e.store,delivered.id) as string;assert.match(stored,/^msg_/);
    assert.deepEqual(account('message_done',{message:stored}),{message:delivered.id,status:'done'});
    assert.equal(JSON.parse((runAccountCommand(e,access,'message_done',{message:stored,ids:true}).content[0] as any).text).message,stored);
    account('held');account('idle_time',{minutes:15,scope:'account'});
    assert.ok(Array.isArray(account('editorial_view',{view:'rules',page:'shipping'}).rules));
    for(const view of ['open','done'])account('monitor',{view});
    account('monitor',{view:'request',id:batch});account('monitor',{view:'task',id:w.task});
    const timeline=account('monitor',{view:'events',id:w.task});
    assert.equal(timeline.statusEvents,true);assert.ok(timeline.events.length);
    for(const event of timeline.events)assert.deepEqual(Object.keys(event).sort(),['at','seq','type']);
    const events=account('monitor',{view:'events',id:seedTask}).events;assert.ok(events.length);
    account('monitor',{view:'event',id:seedTask,event:events[0].seq});
    assert.deepEqual(accountCommandNames.filter(n=>!accountCalled.has(n)),[]);

    const dateWriter=worker(e,m.memoir);prepare(e,dateWriter.token,m.index);
    e.prepareEdit(dateWriter.token,m.index);
    e.draftEdit(dateWriter.token,m.index,undefined,[{old:'Workshop knowledge.',new:'Workshop knowledge. Review the index. #remind/2020-01-01'}],key());
    e.publish(dateWriter.token,e.review(dateWriter.token,'Schedule index review','Check the workshop index.',[],key()).token,key());
    const dated=e.tasks.launchDatedReview(m.memoir,key());assert.ok(dated.task);
    const datedSession=e.tasks.start(dated.task,key(),key());prepare(e,datedSession.token,datedSession.entry);
    for(const page of datedSession.required)prepare(e,datedSession.token,page);
    const location=await driver(e,datedSession.token,'report',seen).call('dated_review');
    assert.equal(location.current.page,'index');

    // Nothing any of them received carries a long internal ID or digest.
    const leaks=seen.filter(x=>anyLongId.test(x.text)).map(x=>`${x.who} ${x.tool}: ${x.text.match(anyLongId)![0]} in ${x.text.slice(0,200)}`);
    assert.deepEqual(leaks,[]);
  }finally{e.close();}
});

test('a scribe started after a rename reads its assignment and required pages by the new name',async()=>{
  const {e,m,shipping}=workshop();try{
    const {task}=fixtureScribe(e,m.memoir,{assignment:`Check Shipping ${shipping}.`,required:[shipping]});
    // The page is renamed before the child starts.
    const p=e.store.get(shipping)!;p.data.title='Dispatch';p.data.name='dispatch';e.store.put(p);
    const model:Model<Api>={id:'fictional',name:'Fictional',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
    let first:any;
    const stream=(_model:any,context:any)=>{first??=JSON.parse(context.messages.find((x:any)=>x.role==='user').content);
      const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:key(),name:'task_finish',arguments:{outcome:'unable',completion:'Fixture.'}}],api:'openai-responses',provider:'simulation',model:'fictional',stopReason:'toolUse',timestamp:Date.now(),
        usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;};
    await runWorker(e,task,{model,stream,thinkingLevel:'medium',maxCalls:2,contextCeiling:100000,charge:()=>1});
    assert.equal(first.assignment,'Check Shipping [[dispatch]].');assert.ok(first.required.includes('dispatch'));
    assert.doesNotMatch(JSON.stringify(first),longId);
  }finally{e.close();}
});
