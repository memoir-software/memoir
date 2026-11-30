import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {workerTools} from '../src/runner.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {resolveArguments,longIds} from '../src/handles.ts';
import {loadSystem} from '../src/system.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';

const key=()=>crypto.randomUUID();
const plain=(x:unknown)=>JSON.parse(JSON.stringify(x));
const decode=(x:any)=>JSON.parse(x.content[0].text);
function start(e:any,task:string){const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const page of w.required)prepare(e,w.token,page);return {...w,task};}
function workerCall(e:any,w:any){
 const tools=workerTools(e,w.token,e.session(w.token).data.role);
 return async(name:string,args:Record<string,unknown>={})=>{
  const tool=tools.find(t=>t.name===name);assert.ok(tool,`available ${name}`);
  const valid=await tool.prepareArguments!(args);return longIds(e.store,decode(await tool.execute(key(),valid)));
 };
}
function finishBatch(e:any,batch:string){
 const w=start(e,e.tasks.launchBatch(batch,key()).task);prepare(e,w.token,e.memoir(e.store.get(batch).memoir).data.index);
 for(const item of e.store.get(batch).data.items)e.batches.confirm(w.token,{item:item.item,result:'unchanged',reason:'The fictional observation needs no prose change.'},key());
 e.tasks.finish(w.token,'success','Retained the observation without a page change.',key());
}

test('outside and editor contribution commands share names, fields and teachings without aliases',()=>{
 const {e,owner}=setupUnit();try{
  const outside=new MemoryBridge(e,owner.token).list(),editor=workerTools(undefined,'','editor');
  for(const name of ['contribute','source','unsent','send','wait']){
   const a=outside.find(t=>t.name===name)!,b=editor.find(t=>t.name===name)!;assert.ok(a&&b);
   const props=(schema:any)=>Object.fromEntries(Object.entries(plain(schema.properties)).filter(([k])=>k!=='memoir'));
   assert.deepEqual(props(a.inputSchema),props(b.parameters),name);
   assert.ok(b.description.startsWith(a.description),name);
  }
  for(const tools of [outside,editor,workerTools(undefined,'','report'),workerTools(undefined,'','reviewer')]){
   assert.equal(tools.some(t=>['report','memory','editor_report','memory_report'].includes(t.name)),false);
  }
 }finally{e.close();}
});

test('outside contribution uses the same operation in ordinary and owner-private memory without opening private access',()=>{
 const {e,m,owner}=setupUnit();try{
  const bridge=new MemoryBridge(e,owner.token),context=key(),call=(name:string,args:any)=>bridge.call(name,args,context,key());assert.equal(call('startup',{}).isError,undefined);
  const reader=bridge.hostReader(context);prepare(e,reader.token,m.index);prepare(e,reader.token,e.memoir(m.editor).data.index);
  const privateName=e.contexts.hostEditorMemoryNames(reader.token,'memoir')[0].name;
  for(const memoir of ['memoir',privateName]){
   const added=decode(call('contribute',{memoir,text:'I found the equipment comparison useful.',pages:['index'],sources:'own account'}));assert.ok(added.item);
   const source=decode(call('source',{memoir,title:'Fictional testimony',excerpt:'The comparison preserves dates and measured conditions.'}));assert.ok(source.source);
   assert.equal(decode(call('unsent',{memoir,remove:{source:source.source}})).removed.source,source.source);
   const sent=decode(call('send',{memoir}));assert.equal(sent.batches.length,1);assert.equal(sent.batches[0].kind,'report');
   finishBatch(e,resolveArguments(e.store,sent.batches[0]).batch);
   assert.equal(decode(call('wait',{batch:sent.batches[0].batch})).progress,'completed');
  }
  assert.equal(call('report',{memoir:'memoir',text:'Old alias'}).isError,true);
  const member=e.createCredential(m.memoir,'Member'),other=new MemoryBridge(e,member.token),c=key();other.call('startup',{},c,key());
  assert.equal(other.call('contribute',{memoir:privateName,text:'No private authority.'},c,key()).isError,true);
  assert.equal(other.list().some(t=>t.name==='draft_write'),false);
 }finally{e.close();}
});

test('editor sends chosen destinations and waits with the shared batch command; recovery teaches that command',async()=>{
 const {e,m}=setupUnit(undefined,{systemPages:loadSystem()});try{
  const w=start(e,fixtureEditor(e,m.memoir).task),call=workerCall(e,w),privateName=e.memoirLabel(m.memoir,m.editor);
  await call('editor_attention');await call('editor_consider',{text:'No current rule change needed.'});
  // Private memory owes the statement; an ordinary contribution names nothing.
  await assert.rejects(call('contribute',{memoir:privateName,text:'The route and comparison worked.',pages:['index']}),{code:'item_support'});
  await call('contribute',{memoir:'workshop',text:'The route and comparison worked.',pages:['index']});
  await call('contribute',{memoir:privateName,text:'The route and comparison worked.',pages:['index'],sources:'own account'});
  const source=await call('source',{memoir:privateName,title:'Observed review',excerpt:'I inspected the route and found the comparison useful.'});
  await call('unsent',{memoir:privateName,remove:{source:source.source}});
  await assert.rejects(call('source',{memoir:'workshop',title:'Not permitted',excerpt:'External evidence is unavailable to an editor.'}),{code:'unavailable'});
  await assert.rejects(call('source',{memoir:privateName,title:'Old argument',content:'No content alias.'}),{code:'tool_arguments'});
  const sent=await call('send',{memoir:privateName}),batch=sent.batches[0].batch;
  assert.equal(sent.batches.length,1);assert.equal(e.unsent.list(w.token,m.memoir).items.length,1);
  assert.throws(()=>e.tasks.finish(w.token,'success','Before save.',key()),(error:any)=>error.code==='editor_saving_unfinished'&&JSON.parse(error.message).operation==='wait');
  assert.ok(e.tasks.closingSteps(e.session(w.token))!.some((s:any)=>s.operation==='contribute'));
  await assert.rejects(call('task_wait',{task:batch}),/Use wait/);
  finishBatch(e,batch);
  assert.throws(()=>e.tasks.finish(w.token,'success','Before reading reply.',key()),(error:any)=>error.code==='editor_saving_result_unread'&&JSON.parse(error.message).operation==='wait');
  assert.equal((await call('wait',{batch})).progress,'completed');
  prepare(e,w.token,e.memoir(m.editor).data.index);const ordinary=await call('send',{memoir:'workshop'});finishBatch(e,ordinary.batches[0].batch);
  await call('wait',{batch:ordinary.batches[0].batch});
  e.tasks.finish(w.token,'success','Both destinations received their reports.',key());
  assert.equal(e.store.list('batch').length,2);
 }finally{e.close();}
});

const lead='The workshop preserves equipment checks so volunteers can prepare each shared session from the same record. Dates remain attached to measurements because a changed observation may reflect changed conditions rather than an error in the previous check. The practical guidance distinguishes what was observed from what a volunteer may safely do, and keeps the reasons for that distinction available to later readers. This page introduces the equipment record before the sections describe particular checks, conditions and the sources that support them.';
const checks={original:'Read the fictional record.',preservation:'Preserved the dated observations.',connections:'Kept the index purpose clear.'};
test('ordinary and private editor prose and rules use the same protected document and review operations',async()=>{
 for(const target of ['ordinary','private']){
  const {e,m,s}=setupUnit();try{
   const scope=target==='ordinary'?m.memoir:m.editor,index=e.memoir(scope).data.index,w=start(e,fixtureEditor(e,scope).task),call=workerCall(e,w);
   await call('editor_attention');await call('editor_consider',{text:'Clarify the index and preserve its purpose.'});
   await call('reorganization_check',{checks});await call('reorganization_protect',{pages:['index'],subtree:false});
   await call('edit_prepare',{page:'index'});
   await call('draft_write',{page:'index',markdown:`---\nrequires: []\n---\n# Index\n\n${lead}`});
   await call('draft_write',{page:'index',document:'editorial-rules',markdown:ruleDocument({thisPage:'Keep observations dated. Reopen when equipment changes.',everythingBelow:''})});
   await call('draft_edit',{page:'index',document:'editorial-rules',edits:[{old:'equipment changes',new:'equipment or conditions change'}]});
   assert.match((await call('draft_read',{page:'index',document:'editorial-rules'})).markdown,/conditions change/);
   const review=await call('publication_review',{summary:'Clarify index',explanation:'Make the equipment purpose clear and preserve dated observations.',sources:[]});
   await assert.rejects(call('publication_commit',{token:review.token}),{code:'independent_review_required'});
   const v=start(e,review.reviewers[0]),packet=e.reviewStage(v.token);
   const read=(version:'old'|'proposed',page:string)=>{const r=e.reviewPage(v.token,version,page);if(r.status==='withheld'){for(const d of r.missing!)read(version,d.id);e.reviewPage(v.token,version,page);}};
   for(const version of ['old','proposed'] as const)for(const page of packet[version])read(version,page.id);
   e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Checked prose and rules.',key());
   await call('publication_commit',{token:review.token});await call('task_inspect',{task:review.reviewers[0]});e.tasks.finish(w.token,'success','Published one verified change.',key());
   assert.match(e.readDocument(s.token,index,'editorial-rules').markdown!,/conditions change/);
   assert.equal(e.store.list('publication',{parent:w.task}).length,1);
   assert.equal(e.store.list('publication',{parent:w.task})[0].memoir,scope);
  }finally{e.close();}
 }
});
