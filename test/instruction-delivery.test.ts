import {setup as nativeSetup} from './helpers.ts';
import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {Engine} from '../src/engine/core.ts';
import {loadSystem,systemBody} from '../src/system.ts';
import {deliverInstructions,instructionReads} from '../src/instruction-delivery.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirError} from '../src/store.ts';
import {resolveHandle} from '../src/handles.ts';
import {contentRevision} from '../src/pages.ts';
import {encodeJson,refsCell} from '../src/content.ts';
import {runWorker,fixtureScribe,workshopMarkdown} from './helpers.ts';
const model:Model<Api>={id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
function setup(){
 const {e,m}=nativeSetup(undefined,{title:'Fictional instruction trial',funds:1000,systemPages:[
 {name:'index',title:'Purpose',parent:null,body:'Purpose supplied whole.'},
 {name:'reading',title:'Reading',parent:null,requires:['index'],body:'Reading supplied whole.'},
 {name:'craft',title:'Craft',parent:null,requires:['reading'],body:'Craft supplied whole.'},
 {name:'report',title:'Memory',parent:null,requires:['craft','reading'],body:'Memory supplied whole.'},
 {name:'publish',title:'Publication',parent:null,requires:['craft'],body:'Publication teaching supplied whole.'},
 {name:'closing',title:'Closing',parent:null,requires:['reading'],body:'Closing teaching supplied whole.'},
 {name:'external',title:'External',parent:null,requires:['reading'],body:'External supplied whole.'}
 ]});

 const t=fixtureScribe(e,m.memoir,{assignment:'No new information. Close without changes.'},'task');
 return {e,m,t};
}
/** Draft a change to the index, so the session has a candidate to review. */
function draftIndex(e:Engine,m:{memoir:string},token:string){
 const index=e.memoir(m.memoir).data.index;e.read(token,index);
 e.prepareEdit(token,index);e.draft(token,index,workshopMarkdown(e.store.get(index)!.data.title,'A fictional retained note.'),'draft');
}
test('whole DAG startup arrives once; the worker explicitly reads later guidance',async()=>{
 const {e,m,t}=setup();let step=0;let reviewToken:string;const inputs:any[]=[];
 try{
 const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',contextCeiling:64000,maxCalls:9,charge:()=>1,
 instructionDelivery:{afterTool:{publication_review:['sys_publish'],publication_commit:['sys_closing']}},
 stream:(_model,context)=>{
  inputs.push(structuredClone(context));const startup=JSON.parse(context.messages.find(m=>m.role==='user')!.content as string);
  let action:any;
  if(step===0){
   assert.deepEqual(startup.deliveredInstructions.map((p:any)=>p.page),['sys_index','sys_reading','sys_craft','sys_report']);
   assert.ok(!JSON.stringify(startup).includes('Publication teaching supplied whole.'));
   action={name:'read',arguments:{page:'index'}};
  }else if(step===1){action={name:'edit_prepare',arguments:{page:'index'}};
  }else if(step===2){
   action={name:'draft_write',arguments:{page:'index',markdown:workshopMarkdown(e.store.get(e.memoir(m.memoir).data.index)!.data.title,'A fictional retained note.')}};
  }else if(step===3){
   action={name:'publication_review',arguments:{summary:'Retain a note',explanation:'A fictional note.',sources:[]}};
  }else if(step===4){
   const review=JSON.parse((context.messages.at(-1)!.content[0] as any).text);
   assert.deepEqual(review.requiredReads,[{operation:'read',arguments:{page:'sys_publish'}}]);
   assert.equal(review.deliveredInstructions,undefined);reviewToken=review.token;
   action={name:'read',arguments:{page:'sys_publish'}};
  }else if(step===5){
   const page=JSON.parse((context.messages.at(-1)!.content[0] as any).text);assert.match(page.markdown,/Publication teaching supplied whole/);
   action={name:'publication_commit',arguments:{token:reviewToken}};
  }else if(step===6){
   const commit=JSON.parse((context.messages.at(-1)!.content[0] as any).text);
   assert.deepEqual(commit.requiredReads,[{operation:'read',arguments:{page:'sys_closing'}}]);
   action={name:'read',arguments:{page:'sys_closing'}};
  }else action={name:'task_finish',arguments:{outcome:'success',completion:'Saved the fictional note.'}};

  step++;const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'call'+step,...action}],api:model.api,provider:model.provider,model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
  const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
 }});
 assert.equal(result.state,'finished');assert.equal(inputs.length,8);
 const pages=e.store.db.prepare("SELECT json_extract(data,'$.page') AS page FROM events WHERE subject=? AND type='page_delivered'").all(t.task).map(x=>x.page);
 assert.deepEqual(pages,['sys_index','sys_reading','sys_craft','sys_report',e.memoir(m.memoir).data.index,'sys_publish','sys_closing']);
 }finally{e.close();}
});
test('phase refusal rolls back review and read credit; already delivered preparation is not repeated',async()=>{
 const {e,m,t}=setup();try{
 const s=e.tasks.start(t.task,'test','start');deliverInstructions(e,s.token,[s.entry,...s.required]);
 assert.deepEqual(deliverInstructions(e,s.token,[s.entry]),[]);draftIndex(e,m,s.token);
 const tool=workerTools(e,s.token,'report',()=>{throw new MemoirError('context_delivery_full','simulated delivery refusal');},{afterTool:{publication_review:['sys_publish']}}).find(t=>t.name==='publication_review')!;
 await assert.rejects(tool.execute('review',{summary:'Retain a note',explanation:'A fictional note.',sources:[]}),/simulated delivery refusal/);
 assert.equal(e.preparationStatus(s.token,'sys_publish').find(p=>p.id==='sys_publish')!.delivered,false);
 assert.equal(e.store.list('review').length,0);
 }finally{e.close();}
});

// #357: a resumed context refreshes teaching after a release. A changed
// prerequisite arrives alone, not the unchanged pages it already holds that
// require it; a page it never held still arrives whole.
test('refresh delivers changed preparation without the unchanged pages that require it',()=>{
 const {e,t}=setup();try{
 const s=e.tasks.start(t.task,'test','start');deliverInstructions(e,s.token,[s.entry]);
 // Synthetic release data isolates delivery refresh, using the existing
 // administrative corpus scope; full update acceptance has its own owner.
 const revise=(page:string,body:string)=>{const p=e.store.get(page)!;p.data.body=body;p.data.revision=contentRevision(p.data);e.store.updateCorpus(()=>{const encoded=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET data=?,refs=? WHERE id=?').run(encoded.json,refsCell(encoded.refs),p.id);});};
 revise('sys_reading','Reading supplied whole, revised.');
 const refreshed=deliverInstructions(e,s.token,[s.entry,'sys_publish']) as any[];
 assert.deepEqual(refreshed.map(r=>[...(r.deliveredPreparation??[]),r].map((p:any)=>p.id)),[['sys_reading'],['sys_publish']]);
 assert.match(refreshed[0].markdown,/revised/);
 assert.deepEqual(deliverInstructions(e,s.token,[s.entry,'sys_publish']),[]);
 // A changed page itself is still delivered whole after its changed preparation.
 revise('sys_reading','Reading supplied whole, revised again.');revise('sys_report','Memory supplied whole, revised.');
 assert.deepEqual((deliverInstructions(e,s.token,[s.entry]) as any[]).map(r=>[...(r.deliveredPreparation??[]),r].map((p:any)=>p.id)),[['sys_reading'],['sys_report']]);
 }finally{e.close();}
});

test('replayed phase operation returns reading choices without recording reading credit',async()=>{
 const {e,m,t}=setup();try{
 const s=e.tasks.start(t.task,'test','start');deliverInstructions(e,s.token,[s.entry,...s.required]);draftIndex(e,m,s.token);
 const tool=workerTools(e,s.token,'report',undefined,{afterTool:{publication_review:['sys_publish']}}).find(t=>t.name==='publication_review')!;
 const args={summary:'Retain a note',explanation:'A fictional note.',sources:[]};
 const first=await tool.execute('same-phase-call',args);
 const repeated=await tool.execute('same-phase-call',args);
 assert.deepEqual(repeated,first);
 assert.equal(JSON.parse((first.content[0] as any).text as string).requiredReads[0].arguments.page,'sys_publish');
 const events=e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='page_delivered' AND json_extract(data,'$.page')='sys_publish'").get(t.task)!;
 assert.equal(events.n,0);
 }finally{e.close();}
});

test('adaptive review rolls back the full attempt and retains reading choices with the result',async()=>{
 const {e,m,t}=setup();try{
  const s=e.tasks.start(t.task,'adaptive','start');deliverInstructions(e,s.token,[s.entry,...s.required]);draftIndex(e,m,s.token);let attempts=0;
  const tool=workerTools(e,s.token,'report',(_name,_call,result)=>{
    attempts++;if('candidate' in JSON.parse(result.content[0].text))throw new MemoirError('delivery_too_large','Fictional encoded allowance.');
  }).find(t=>t.name==='publication_review')!;
  const args={summary:'Retain a note',explanation:'A fictional note.',sources:[]},first=await tool.execute('adaptive-call',args);
  assert.equal(attempts,2);assert.equal(e.store.list('review').length,1);
  const result=JSON.parse((first.content[0] as any).text);
  assert.equal(result.inspectionRequired,true);assert.equal(result.requiredReads[0].arguments.page,'sys_publish');
  assert.equal(e.store.list('inspection-credit').length,0);
  assert.deepEqual(await tool.execute('adaptive-call',args),first);
  assert.equal(e.store.list('review').length,1);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='page_delivered' AND json_extract(data,'$.page')='sys_publish'").get(t.task)!.n,0);
  assert.throws(()=>e.publish(s.token,resolveHandle(e.store,result.token) as string,'premature'),{code:'publication_unread'});
  attempts=0;
  const blocked=workerTools(e,s.token,'report',()=>{attempts++;throw new MemoirError('delivery_too_large','Even the receipt cannot fit.');}).find(t=>t.name==='publication_review')!;
  await assert.rejects(blocked.execute('too-small',args),{code:'delivery_too_large'});
  assert.equal(attempts,2);assert.equal(e.store.list('review').length,1);
 }finally{e.close();}
});

test('startup too large for the context makes no provider call and grants no reading credit',async()=>{
 const {e,t}=setup();try{
  let calls=0;
  const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',contextCeiling:1000,responseReserve:100,maxCalls:2,charge:()=>1,
   stream:()=>{calls++;throw new Error('provider must not run');}});
  assert.equal(result.state,'fault');assert.equal(calls,0);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='page_delivered'").get(t.task)!.n,0);
  assert.equal(e.store.list('incident').length,1);
 }finally{e.close();}
});

test('workers have an authenticated serious-failure route with one retained incident on replay',async()=>{
 const {e,m,t}=setup();try{
  const a=e.createAccount(m.memoir,'Outside',false),external=e.contexts.open(a.token,'outside');
  assert.throws(()=>e.tasks.sessionAlarm(external.token,'Cannot halt someone else.','outside-alarm'));
  assert.equal(e.store.list('incident').length,0);
  const s=e.tasks.start(t.task,'alarm-context','start');deliverInstructions(e,s.token,[s.entry]);
  const alarm=workerTools(e,s.token).find(tool=>tool.name==='session_alarm')!;
  const result=await alarm.execute('alarm-once',{reason:'Required context was lost.'});
  assert.deepEqual(await alarm.execute('alarm-once',{reason:'Required context was lost.'}),result);
  assert.equal(e.tasks.status(t.task).state,'fault');assert.equal(e.store.list('incident').length,1);
  // The alarm holds processing; another account still opens a context.
  assert.ok(e.contexts.open(a.token,'another-outside'));assert.throws(()=>e.funding.checkTaskResources(t.task));
  assert.equal(e.store.list('incident').length,1);
 }finally{e.close();}
});

/** A provider reply that calls one tool and reports `input` tokens of context. */
function pressureReply(step:number,action:any,input:number){
 const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'pressure-'+step,...action}],api:model.api,provider:model.provider,model:model.id,
  usage:{input,output:100,cacheRead:0,cacheWrite:0,totalTokens:input+100,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
 const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
}
const lastNotice=(context:any)=>context.messages.filter((m:any)=>m.role==='user'&&typeof m.content==='string').map((m:any)=>{try{return JSON.parse(m.content);}catch{return undefined;}})
 .findLast((n:any)=>['context_usage','context_warning','mandatory_closing'].includes(n?.event));
const deliveries=(e:Engine,task:string,page:string)=>e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='page_delivered' AND json_extract(data,'$.page')=?").get(task,page)!.n;

test('routine notices name no reading; the context warning names continuation guidance before handoff',async()=>{
 const {e,t}=setup();try{
  let step=0;
  const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',contextCeiling:20000,responseReserve:1000,maxCalls:5,charge:()=>1,
   instructionDelivery:{continuation:['sys_closing']},
   stream:(_model,context)=>{
    let action:any,input:number;
    if(step===0){action={name:'task_scratchpad',arguments:{text:'Continue with the original assignment.'}};input=2900;}
    else if(step===1){
     // About 15%: telemetry only.
     const notice=lastNotice(context);assert.equal(notice.event,'context_usage');assert.equal(notice.requiredReads,undefined);assert.equal(notice.help,undefined);
     action={name:'task_scratchpad',arguments:{text:'Continue with the original assignment; half the context is used.'}};input=10000;
    }else if(step===2){
     const notice=lastNotice(context);assert.equal(notice.event,'context_warning');
     assert.deepEqual(notice.requiredReads,[{operation:'read',arguments:{page:'sys_closing'}}]);
     assert.equal(notice.deliveredInstructions,undefined);
     action={name:'read',arguments:{page:'sys_closing'}};input=10100;
    }else{action={name:'session_handoff',arguments:{text:'Continue the original assignment with fresh reading.'}};input=10200;}
    return pressureReply(++step,action,input);
   }});
  assert.equal(result.state,'pending');assert.equal(step,4);
  assert.equal(deliveries(e,t.task,'sys_closing'),1);
 }finally{e.close();}
});

test('mandatory closing names continuation guidance when pressure skips the warning',async()=>{
 const {e,t}=setup();try{
  let step=0;
  const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',contextCeiling:20000,responseReserve:1000,maxCalls:4,charge:()=>1,
   instructionDelivery:{continuation:['sys_closing']},
   stream:(_model,context)=>{
    let action:any;
    if(step===0)action={name:'task_scratchpad',arguments:{text:'Continue with the original assignment.'}};
    else if(step===1){
     const notice=lastNotice(context);assert.equal(notice.event,'mandatory_closing');
     assert.deepEqual(notice.requiredReads,[{operation:'read',arguments:{page:'sys_closing'}}]);
     action={name:'read',arguments:{page:'sys_closing'}};
    }else action={name:'session_handoff',arguments:{text:'Continue the original assignment with fresh reading.'}};
    return pressureReply(++step,action,12500+step*100);
   }});
  assert.equal(result.state,'pending');assert.equal(step,3);
  assert.equal(deliveries(e,t.task,'sys_closing'),1);
 }finally{e.close();}
});

test('a released scribe\'s context warning names the task lifecycle page it never received, with continuation guidance (#992)',async()=>{
 const {e,m}=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional workshop',funds:1000});
 const t=fixtureScribe(e,m.memoir,{assignment:'No new information. Hand off when the context warning arrives.'},'launch');
 try{
  let step=0;
  const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',contextCeiling:100000,maxCalls:4,charge:()=>1,
   stream:(_model,context)=>{
    let action:any;
    if(step===0)action={name:'task_scratchpad',arguments:{text:'Continue with the original assignment.'}};
    else if(step===1){
     const notice=lastNotice(context);assert.equal(notice.event,'context_warning');assert.equal(notice.help,undefined);
     assert.deepEqual(notice.requiredReads,['sys_task-work','sys_continuation','sys_resource-state'].map(page=>({operation:'read',arguments:{page}})));
     action={name:'read',arguments:{page:'sys_task-work'}};
    }else action={name:'session_handoff',arguments:{text:'Continue the original assignment with fresh reading.'}};
    return pressureReply(++step,action,51000+step*100);
   }});
  assert.equal(result.state,'pending',JSON.stringify(e.store.list('incident')));assert.equal(step,3);
  assert.equal(deliveries(e,t.task,'sys_task-work'),1);
 }finally{e.close();}
});

for(const role of ['memory','report'] as const)test(`released ${role} teaching reaches startup, review and close without repeated procedure or routine-notice reads`,async()=>{
 const {e,m}=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional workshop',funds:1000});
 const task=fixtureScribe(e,m.memoir,{assignment:'Determine that no changes are needed and close honestly.',required:['sys_testing']},'launch');
 let step=0;let failure:unknown;const received=new Set<string>();
 const inspect=(result:any)=>{for(const page of result.deliveredInstructions??[]){for(const p of [...(page.deliveredPreparation??[]),page]){
  // Explicit task requirements may name ordinary pages as well as fixed teaching.
  const id=p.page.startsWith('sys_')?p.page:e.memoir(e.memoirNames(m.memoir).get(p.page.split(':')[0])!).data.index;
  assert.ok(!received.has(id),`repeated page ${id}`);received.add(id);
  const authored=e.store.get(id)!;
  // Internal workers receive only their own feedback call form (#701).
  if(id==='sys_testing'){assert.match(p.markdown,/ Use `feedback\(\{text\}\)` before handoff or finish\. Handoff and finish send your reflection\./);assert.doesNotMatch(p.markdown,/send\(|\{memoir|\bwait\b/);}
  // Other pages arrive as authored, with the passages this role reads differently (#701).
  else assert.ok(p.markdown.includes(systemBody(authored.data.body,e.store.get('system')!.data.views?.[id],role)),id);
 }}};
 try{
  const result=await runWorker(e,task.task,{model,thinkingLevel:'medium',contextCeiling:64000,maxCalls:6,charge:()=>1,testMode:true,
   stream:(_model,context)=>{try{
    let action:any;
    if(step===0){
     const startup=JSON.parse(context.messages.find(m=>m.role==='user')!.content as string);inspect(startup);
     assert.equal(startup.unfinishedWriting,'No retained drafts.');
     assert.ok(received.has('sys_ordinary-editing'));assert.ok(received.has('sys_testing'));assert.ok(!received.has('sys_publish'));
     // Nothing to draft: the reflection, then task_finish closes writing (#808).
     action={name:'feedback',arguments:{text:'Fictional delivery check: startup supplied the teaching a no-change close needs.'}};
    }else{
     const latest=JSON.parse((context.messages.findLast(m=>m.role==='toolResult')!.content[0] as any).text);inspect(latest);
     // The first round crossed one band: telemetry, with no continuation or resource reading for a short task.
     const notice=lastNotice(context);assert.equal(notice.event,'context_usage');assert.equal(notice.requiredReads,undefined);
     action={name:'task_finish',arguments:{outcome:'success',completion:'No changes were needed.'}};
    }
    step++;const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'released-'+step,...action}],api:model.api,provider:model.provider,model:model.id,
     usage:{input:4000,output:10,cacheRead:0,cacheWrite:0,totalTokens:4010,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
   }catch(error){failure=error;throw error;}}});
  for(const page of ['sys_task-work','sys_continuation','sys_resource-state'])assert.equal(deliveries(e,task.task,page),0,page);
  if(failure)throw failure;assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));assert.equal(step,2);assert.equal(e.store.list('publication').length,0);assert.ok(!received.has('sys_publish'));
 }finally{e.close();}
});
