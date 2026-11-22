import {modelInputEvent} from '../src/model-input.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { Model,Api,AssistantMessage } from '@earendil-works/pi-ai';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import { setup, runWorker, sendReport, source as sourceFixture ,fixtureScribe} from './helpers.ts';
import { workerTools } from '../src/runner.ts';
import {resolveJson} from '../src/content.ts';
export const simulatedModel:Model<Api>={id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
function scripted(actions:((context:any)=>{name:string;arguments:any}|null)[],totalTokens:number|number[]=110):StreamFn {
 let step=0;
 return (_model,context)=>{
  const action=actions[step++]?.(context)??null;const message:AssistantMessage={role:'assistant',content:action?[{type:'toolCall',id:`tool-${step}`,name:action.name,arguments:action.arguments}]:[{type:'text',text:'Done.'}],api:'openai-responses',provider:'simulation',model:'fictional-model',usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:action?'toolUse':'stop',timestamp:Date.now()};
  message.usage.totalTokens=Array.isArray(totalTokens)?totalTokens[step-1]!:totalTokens;
  const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:action?'toolUse':'stop',message});return stream;
 };
}
const call=(name:string,args:any)=>()=>({name,arguments:args});
// Leave startup room for the complete current tool schema; limit tests still use a deliberately small 16k ceiling.
const startupData=(context:any)=>{const content=context.messages.find((m:any)=>m.role==='user').content;return JSON.parse(typeof content==='string'?content:content[0].text);};
test('Pi agent loop performs an explicit safe close using only sealed tools and retained outputs',async()=>{
 const {e,m}=setup();try{
 const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
 const stream=scripted([
 call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
 call('task_scratchpad',{text:'No page change is needed.'}),
 call('draft_list',{}),
 call('task_finish',{outcome:'success',completion:'No changes were needed and a durable no-change finish was recorded.'})
 ]);
 const actualInputs:any[][]=[];
 let suppliedEffort:string|undefined;
 const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream:(m,c,o)=>{actualInputs.push(JSON.parse(JSON.stringify(c.messages)));suppliedEffort=o?.reasoning;return stream(m,c,o);},maxCalls:8,contextCeiling:20000,charge:()=>1});
 assert.equal(result.state,'finished');assert.equal(result.calls,5);
 assert.equal(suppliedEffort,'medium');assert.equal(e.store.get(result.run)!.data.thinkingLevel,'medium');
 const first=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq LIMIT 1").get(t.task)!;
 const delivered=modelInputEvent(e.store.db,{...first,data:JSON.parse(first.data as string)} as any);assert.deepEqual(JSON.parse(delivered.messages.find((m:any)=>m.role==='system').sections.memoir),{role:'report',writableMemoir:'workshop',requiredSystemEntry:'sys_report',toolUse:'Call at most one Memoir tool per response, including preparation reads. Wait for its result before choosing the next call.'});
 assert.equal(e.store.get(t.task)!.data.spent,5);
 const names=workerTools(undefined,'','report').map(t=>t.name);assert.ok(!names.some(n=>/shell|bash|browser|fetch|file|admin|source_admit/.test(n)));
 const events=e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='model_request'").get(t.task)!;assert.equal(events.n,5);
 const retained=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq").all(t.task);
 assert.deepEqual(retained.map(ev=>modelInputEvent(e.store.db,{...ev,data:JSON.parse(String(ev.data))} as any).messages),actualInputs);
 assert.ok(retained.every(ev=>!Object.hasOwn(JSON.parse(String(ev.data)),'messages')));
 }finally{e.close();}
});

test('a bounded report worker can select an exact passage from its restricted batch',async()=>{
 const {e,m,s}=setup();try{
  const passage='Only approved returns qualify.';
  const {batch}=sendReport(e,s.token,'Check the returns policy.',{sources:[{title:'Returns',content:passage+' Internal note.'}]});
  const {task}=e.tasks.launchBatch(batch,crypto.randomUUID());
  const last=(context:any)=>JSON.parse(context.messages.findLast((message:any)=>message.role==='toolResult').content[0].text);
  let selected:string|undefined;
  const stream=scripted([
   call('batch_read',{}),
   context=>{
    const packet=JSON.parse(last(context).text);
    assert.equal(packet.intake,'restricted');
    return {name:'source_excerpt',arguments:{source:packet.sources.find((source:any)=>source.title==='Returns').source,title:'Return conditions',excerpt:passage}};
   },
   context=>{
    const result=last(context);assert.equal(result.excerpt,passage);selected=result.source;
    return {name:'item_confirm',arguments:{item:1,result:'unchanged',reason:'Checked the supplied policy; no change was requested.'}};
   },
   call('task_finish',{outcome:'success',completion:'Checked the existing return conditions. No page change was needed.'}),
  ]);
  const result=await runWorker(e,task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:4,contextCeiling:20000,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify({result,admissions:e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission'").all(task)}));
  assert.equal(result.calls,4);assert.ok(selected);
 }finally{e.close();}
});

test('tool pressure delivers warning and mandatory closing before a safely admitted handoff',async()=>{
 const {e,m,s}=setup();try{
  const source={source:sourceFixture(e,s.token,'Fictional closing evidence','Complete fictional details. '.repeat(500))};
  const t=fixtureScribe(e,m.memoir,{assignment:'Inspect a fictional source during a no-change close, then hand off honestly.'},'worker');
  const notices:any[]=[];const lastResult=(c:any)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult').content[0].text);
  const stream=scripted([
    call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
    c=>{notices.push(...c.messages.filter((m:any)=>m.role==='user').map((m:any)=>JSON.parse(typeof m.content==='string'?m.content:m.content[0].text)).filter((m:any)=>m.event));return {name:'task_scratchpad',arguments:{text:'No page change is needed.'}};},
    call('draft_list',{}),
    call('source_read',{source:source.source}),
    c=>{const last=c.messages.at(-1).content;const notice=JSON.parse(typeof last==='string'?last:last[0].text);assert.equal(notice.event,'mandatory_closing');assert.ok(notice.usedTokens<60000);assert.ok(notice.inputAllowance>60000);return {name:'session_handoff',arguments:{text:'No changes were needed. The complete fictional source was inspected; resume remaining investigation.'}};}
  ],[40000,51000,52000,52000,55000,65000]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:100000,responseReserve:4096,charge:()=>1});
  assert.equal(result.state,'pending',JSON.stringify(e.store.list('incident')));assert.equal(result.calls,6);assert.ok(notices.some(n=>n.event==='context_warning'));
  const admissions=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission'").all(t.task).map(r=>JSON.parse(String(r.data)));
  assert.ok(admissions.every(a=>a.admitted));assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('invalid large tool arguments receive a small refusal without an echoed body, then safe close',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Exercise a malformed fictional draft, then close without changes.'},'worker');
  const body='Fictional invalid arguments. '.repeat(1200);
  const stream=scripted([
   call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('draft_write',{markdown:body}),
   c=>{const text=c.messages.at(-1).content[0].text;assert.equal(JSON.parse(text).error,'tool_arguments');assert.ok(text.length<500);assert.ok(!text.includes(body));return {name:'task_scratchpad',arguments:{text:'No page change is needed.'}};},
   call('draft_list',{}),
   call('task_finish',{outcome:'success',completion:'Closed without changes.'})
  ]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:100000,responseReserve:4096,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
  const answers=e.store.db.prepare("SELECT data,refs FROM events WHERE subject=? AND type='model_message'").all(t.task).map(r=>resolveJson(e.store.db,r));
  assert.ok(answers.some((m:any)=>m.role==='assistant'&&m.content.some((c:any)=>c.type==='toolCall'&&c.arguments.markdown===body)),'the original call stays in the evidence');
  assert.equal(e.store.list('draft').length,0);assert.equal(e.store.list('incident').length,0);
 }finally{e.close();}
});

test('an extra task ID at finish is diagnosed, corrected and closed without repeating writing',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Close a completed fictional writing task.'},'worker');
  const stream=scripted([
   call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
   call('task_scratchpad',{text:'No page change is needed.'}),
   call('draft_list',{}),
   call('task_finish',{task:t.task,outcome:'success',completion:'No changes were needed.'}),
   c=>{
    const r=JSON.parse(c.messages.at(-1).content[0].text);
    assert.equal(r.error,'tool_arguments');assert.equal(r.tool,'task_finish');
    assert.deepEqual(r.unexpectedFields,['task']);assert.deepEqual(r.allowedFields,['outcome','completion']);
    assert.deepEqual(r.missingFields,[]);assert.deepEqual(r.invalidFields,[]);
    assert.equal(e.tasks.status(t.task).state,'running');
    return {name:'task_finish',arguments:{outcome:'success',completion:'No changes were needed.'}};
   }
  ]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:20000,charge:()=>1});
  assert.equal(result.state,'finished');assert.equal(result.calls,6);
  assert.equal(e.store.list('incident').length,0);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='session_handoff'").get(t.task)!.n,0);
 }finally{e.close();}
});

test('schema diagnostics identify missing and mistyped fields while bounding unknown names',()=>{
 const tool=workerTools(undefined,'offline').find(t=>t.name==='task_finish')!;
 const error=(args:any)=>{try{tool.prepareArguments!(args);assert.fail('Expected refusal');}catch(e){return JSON.parse((e as Error).message);}};
 const wrong=error({outcome:123,completion:'secret value'});
 assert.deepEqual(wrong.invalidFields,['outcome']);assert.ok(!JSON.stringify(wrong).includes('secret value'));
 const missing=error({outcome:'success'});assert.deepEqual(missing.missingFields,['completion']);
 const many=error(Object.fromEntries(Array.from({length:100},(_,i)=>['x'.repeat(1000)+i,'secret value'])));
 assert.equal(many.unexpectedFields.length,8);assert.equal(many.moreUnexpectedFields,92);
 assert.ok(many.unexpectedFields.every((k:string)=>k.length<=65));assert.ok(JSON.stringify(many).length<1200);
 assert.equal(error(null).expected,'object');
 assert.deepEqual(tool.prepareArguments!({outcome:'success',completion:'Done.'}),{outcome:'success',completion:'Done.'});
});

test('draft edits identify the first malformed replacement without echoing content',()=>{
 const tool=workerTools(undefined,'offline').find(t=>t.name==='draft_edit')!;
 const error=(edits:unknown)=>{
  let refusal:any;
  assert.throws(()=>tool.prepareArguments!({page:'index',edits}),(e:Error)=>{
   refusal=JSON.parse(e.message);
   return refusal.error==='tool_arguments';
  });
  assert.deepEqual(refusal.invalidFields,['edits']);
  assert.doesNotMatch(JSON.stringify(refusal),/fictional private passage|unexpectedEditorKey/);
  return refusal.invalidPath;
 };
 const valid={old:'Earlier text',new:'Revised text'};
 assert.equal(error([valid,{old:'fictional private passage',new:{text:'fictional private passage'}}]),'edits[1].new');
 assert.equal(error([{old:'fictional private passage'}]),'edits[0].new');
 assert.equal(error([{...valid,unexpectedEditorKey:true}]),'edits[0]');
 assert.equal(error('fictional private passage'),undefined);
 assert.deepEqual(tool.prepareArguments!({page:'index',edits:[valid]}),{page:'index',edits:[valid]});
});

test('near-boundary refusal plus its closing notice leaves the next close request admissible',async()=>{
 const {e,m,s}=setup();try{
  const source={source:sourceFixture(e,s.token,'Fictional source','A complete fictional source. '.repeat(40))};
  const t=fixtureScribe(e,m.memoir,{assignment:'Close honestly if a final optional read cannot fit.'},'worker');
  const stream=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
    call('task_scratchpad',{text:'No page change is needed.'}),
    call('draft_list',{}),call('source_read',{source:source.source}),
    c=>{const r=c.messages.findLast((m:any)=>m.role==='toolResult');assert.equal(JSON.parse(r.content[0].text).error,'context_delivery_full');return {name:'task_finish',arguments:{outcome:'partial',completion:'Closed without changes; the optional final read was withheld for context headroom.'}};}
  ],[110,110,110,110,91000,92000]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:100000,responseReserve:4096,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));assert.equal(result.calls,6);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='source_read'").get(t.task)!.n,0);
 }finally{e.close();}
});

test('a malformed oversized tool name faults before Pi can echo it as a tool result',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Exercise an invalid provider response.'},'worker');
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream:scripted([call('invalid'.repeat(5000),{})]),maxCalls:2,contextCeiling:100000,responseReserve:4096,charge:()=>1});
  assert.equal(result.state,'fault');assert.equal(result.calls,1);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='tool_result'").get(t.task)!.n,0);
  assert.match(e.store.list('incident')[0].data.reason,/tool-call envelopes/);
 }finally{e.close();}
});

test('multiple-tool refusal envelopes are admitted as a batch before any effects',async()=>{
 for(const count of [2,100]){
  const {e,m}=setup();try{
   const t=fixtureScribe(e,m.memoir,{assignment:'Exercise the existing single-tool rule.'},'worker');
   let first=true;const continuation=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
    call('task_scratchpad',{text:'No page change is needed.'}),
    call('draft_list',{}),call('task_finish',{outcome:'success',completion:'Closed without changes.'})]);
   const stream:StreamFn=(model,context,options)=>{
    if(!first)return continuation(model,context,options);first=false;
    const message:AssistantMessage={role:'assistant',content:Array.from({length:count},(_,i)=>({type:'toolCall' as const,id:`blocked-${i}`,name:'read',arguments:{page:'sys_index'}})),api:'openai-responses',provider:'simulation',model:simulatedModel.id,
     usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:count===2?110:95000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const output=createAssistantMessageEventStream();output.push({type:'done',reason:'toolUse',message});return output;
   };
   const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:100000,responseReserve:4096,charge:()=>1});
   assert.equal(result.state,count===2?'finished':'fault');
   const blocked=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result'").all(t.task).map(r=>JSON.parse(String(r.data))).filter(r=>r.call.startsWith('blocked-'));
   // Every call receives the refusal and none runs. Envelopes that cannot fit
   // the context also raise the alarm, so the task faults.
   assert.equal(blocked.length,count);assert.equal(e.store.list('incident').length,count===2?0:1);
   for(const r of blocked){
    const refusal=JSON.parse(r.result.content[0].text);
    assert.equal(refusal.error,'multiple_memoir_tools');assert.equal(refusal.callsInResponse,count);
    assert.match(refusal.message,new RegExp(`None of the ${count} tool calls in this response ran: nothing changed and no page or source was read\\..*parallel wrapper.*first of them alone`));
   }
   // Only fixed startup and the later sequential reads earned credit.
   if(count===2)assert.deepEqual(e.store.db.prepare('SELECT page FROM credits WHERE session=? ORDER BY page').all(e.store.get(result.run)!.data.session).map(r=>r.page),['sys_index','sys_report']);
  }finally{e.close();}
 }
});
test('two unexplained model stops trigger a visible alarm rather than invented completion',async()=>{
 const {e,m}=setup();try{
 const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the supplied evidence.'},'worker');
 const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream:scripted([]),maxCalls:3,contextCeiling:20000,charge:()=>1});
 assert.equal(result.state,'fault');assert.equal(result.calls,2);assert.equal(e.store.get(t.task)!.data.completion,null);
 }finally{e.close();}
});
test('run limits and idle instances cause no unbounded model work',async()=>{
 const {e,m}=setup();try{
 assert.deepEqual(e.tasks.runnable(),[]);const writes=e.store.writes;e.tasks.runnable();assert.equal(e.store.writes,writes);
 const t=fixtureScribe(e,m.memoir,{assignment:'Inspect retained context.'},'worker');
 const stream=scripted(Array.from({length:5},()=>call('read',{page:'sys_index'})));
 const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:2,contextCeiling:20000,charge:()=>1});
 assert.equal(result.calls,2);assert.equal(result.state,'fault');
 }finally{e.close();}
});

test('an oversized source is withheld before delivery and the worker can still close honestly',async()=>{
 const {e,m,s}=setup();try{
  const content='Fictional evidence. '+ '漢字'.repeat(12000);
  const source={source:sourceFixture(e,s.token,'Large fictional source',content)};
  const t=fixtureScribe(e,m.memoir,{assignment:'Inspect fictional evidence.'},'worker');
  const stream=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('source_read',{source:source.source}),
    context=>{assert.equal(JSON.parse(context.messages.findLast((m:any)=>m.role==='toolResult').content[0].text).error,'delivery_too_large');return {name:'task_scratchpad',arguments:{text:'No page change is needed.'}};},
    call('draft_list',{}),
    call('task_finish',{outcome:'unable',completion:'The required source exceeded the complete-delivery allowance. No changes made.'})]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:6,contextCeiling:20000,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));assert.equal(result.calls,6);
  assert.equal(e.store.get(t.task)!.data.spent,6);
  assert.equal(e.store.list('usage').length,6);assert.equal(e.store.list('incident').length,0);
  assert.equal(e.store.get(source.source)!.data.content,content);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='source_read'").get(t.task)!.n,0);
  const results=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result'").all(t.task).map(r=>String(r.data));
  assert.ok(!results.some(r=>r.includes('Fictional evidence. 漢字')));
  const last=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission' ORDER BY seq DESC LIMIT 1").get(t.task)!;
  assert.equal(JSON.parse(last.data as string).admitted,true);
 }finally{e.close();}
});

test('oversized initial context makes no provider call; a reported overrun blocks tool effects',async()=>{
 for(const oversizedStartup of [true,false]){
  const {e,m}=setup();try{
   const t=fixtureScribe(e,m.memoir,{assignment:oversizedStartup?'x'.repeat(20000):'Inspect the fictional memory.'},'worker');
   let providerCalls=0;const stream=scripted([call('read',{page:'sys_index'})],20000);
   const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream:(...args)=>{providerCalls++;return stream(args[0],args[1],args[2]);},maxCalls:3,contextCeiling:20000,charge:()=>1});
   assert.equal(result.state,'fault');assert.equal(providerCalls,oversizedStartup?0:1);
   assert.equal(e.store.list('usage').length,providerCalls);
   assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='page_delivered' ORDER BY seq").all(t.task).map(r=>JSON.parse(String(r.data)).page),oversizedStartup?[]:['sys_index','sys_report'],'only admitted startup preparation precedes the overrun');
  }finally{e.close();}
 }
});

test('optional test mode retains exact feedback and requests reflection before closing',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude honestly.',required:['sys_testing']},'worker');
  const feedback='The error identified the missing preparation; I have no further suggestions.';
  const stream=scripted([
   context=>{
    const startup=startupData(context);
    assert.equal(startup.testMode.finalReflectionRequired,true);
    return {name:'read',arguments:{page:'sys_index'}};
   },
   call('read',{page:'sys_report'}),call('read',{page:'sys_testing'}),
   call('task_scratchpad',{text:'No page change is needed.'}),
   call('draft_list',{}),
   call('task_finish',{outcome:'success',completion:'No changes needed.'}),
   context=>{
    assert.equal(JSON.parse(context.messages.at(-1).content[0].text).error,'test_final_reflection_missing');
    return {name:'feedback',arguments:{text:feedback}};
   },
   call('task_finish',{outcome:'success',completion:'No changes needed.'})
  ]);
  const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:10,contextCeiling:100000,responseReserve:4096,testMode:true,charge:()=>1});
  assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
  const items=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='test_feedback' ORDER BY seq").all(t.task).map(r=>JSON.parse(r.data as string));
  assert.equal(items.length,1);assert.equal(items[0].text,feedback);assert.equal(items[0].session,e.store.get(result.run)!.data.session);
  assert.equal(e.store.list('message',{memoir:m.memoir}).length,0);
  assert.equal(e.store.get(t.task)!.data.completion,'No changes needed.');
 }finally{e.close();}
});

test('normal runs have no feedback request; exhausted test mode does not invent a reflection',async()=>{
 for(const testMode of [false,true]){
  const {e,m}=setup();try{
   const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional memory.',required:testMode?['sys_testing']:[]},'worker');
   let inspected=false;
   const stream=scripted([context=>{
    const startup=startupData(context);
    assert.equal(!!startup.testMode,testMode);
    inspected=true;
    return {name:'read',arguments:{page:'sys_index'}};
   }]);
   const result=await runWorker(e,t.task,{model:simulatedModel,thinkingLevel:'medium',stream,maxCalls:1,contextCeiling:100000,responseReserve:4096,testMode,charge:()=>1});
   assert.equal(inspected,true);assert.equal(result.state,'fault');assert.equal(result.calls,1);
   assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='test_feedback'").get(t.task)!.n,0);
  }finally{e.close();}
 }
});
