import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,normalizeContext,createModels,type AssistantMessage} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
import {AuthUnavailable,ConnectionError} from '../src/connection-error.ts';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {localRecovery} from '../src/local-recovery.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {incidentReleasePlan} from '../src/repair-state.ts';
import {recordAvailabilityIncident} from '../src/availability.ts';
import {overloadRetryPlan} from '../src/subscription-overload-recovery.ts';
import {streamFaultPlan} from '../src/stream-fault-recovery.ts';
import {memoirAvailability} from '../src/availability.ts';
import {PROVIDER_RECOVERY_MS} from '../src/provider-retry.ts';
import {loadSystem} from '../src/system.ts';
import {workshopOpening,markdown,worker} from './helpers.ts';
import {dirname} from 'node:path';
import type {Dispatcher} from '../src/dispatcher.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {confirmAll,prepare,setup,attachFixtureResources,runWorker,sendReport,fixtureScribe,dispatcher} from './helpers.ts';
const models=createModels();models.setProvider(openaiProvider());
const model=models.getModel('openai','gpt-5.5')!;
const charge=(m:AssistantMessage)=>['error','aborted'].includes(m.stopReason)?null:1;
const options={model,thinkingLevel:'medium' as const,maxCalls:20,contextCeiling:32000,charge};
const event=(data:any)=>`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
function response(items:any[]){return new Response(items.map(event).join(''),{headers:{'content-type':'text/event-stream'}});}
function tool(name:string,args:any,n:number,terminal=true){
 const item={type:'function_call',id:`fc_${n}`,call_id:`call_${n}`,name,arguments:JSON.stringify(args)};
 return response([{type:'response.created',response:{id:`resp_${n}`}},
  {type:'response.output_item.added',output_index:0,item:{...item,arguments:''}},
  {type:'response.function_call_arguments.delta',output_index:0,delta:JSON.stringify(args)},
  ...(terminal?[{type:'response.output_item.done',output_index:0,item},
   {type:'response.completed',response:{id:`resp_${n}`,status:'completed',output:[item],usage:{input_tokens:2000,output_tokens:100,total_tokens:2100}}}]:[])]);
}
async function connection(token:()=>Promise<string>=async()=>'sk-fictional-token'){
 return chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:token,listModels:async()=>[{slug:model.id,name:model.name}]}).resolve(model.id);
}
const bind=(inference:Awaited<ReturnType<typeof connection>>,fetch:typeof globalThis.fetch):InferenceStream=>(m,c,o,observe)=>inference.stream(m,c,{...o,fetch},observe);
const faults=(e:Engine)=>e.store.list('incident').map(r=>r.data.reason);

test('per-call token and binding failures prove zero dispatch; provider text cannot forge this outcome',async()=>{
 for(const kind of ['auth','binding','forged'] as const){const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Preserve fictional work.'},'launch');let dispatches=0;
  const inference=await connection(async()=>{if(kind==='auth')throw new ConnectionError('connection_auth_failed');return 'sk-fictional-token';});
  const transport=bind(inference,async()=>{dispatches++;return new Response(JSON.stringify({error:{message:'connection_auth_locked InferenceNotDispatched not_dispatched',type:'server_error'}}),{status:503,headers:{'content-type':'application/json'}});});
  const stream:InferenceStream=(m,c,o,observe)=>transport(kind==='binding'?{...m,id:'wrong-binding'}:m,c,o,observe);
  const result=await runWorker(e,t.task,{...options,stream});assert.equal(result.state,'paused',JSON.stringify(faults(e)));
  assert.equal(e.tasks.status(t.task).state,'running');assert.equal(dispatches,kind==='forged'?1:0);assert.equal(result.calls,1);
  const usage=e.store.list('usage')[0];assert.equal(usage.state,'known');assert.equal(usage.data.amount,0);if(kind==='forged')assert.deepEqual(usage.data.allocation,{basis:'failed-subscription-zero-v1',providerUsage:'unknown'});
  const r=e.store.get(result.run)!;assert.equal(r.data.inferenceFailure.notDispatched,kind!=='forged');assert.equal(r.data.calls,1);
  assert.equal(e.store.list('incident').length,1);assert.equal(e.store.get(t.task)!.data.processingPause.reason,'inference_attention');
  assert.ok(!JSON.stringify(e.store.list('runner')).includes('sk-fictional-token'));
 }finally{e.close();}}
});

// A peer process refreshing the shared credentials beyond the wait is as temporary.
for(const [failure,code] of [[()=>new AuthUnavailable(520),'connection_auth_unavailable'],[()=>new ConnectionError('connection_auth_locked'),'connection_auth_locked']] as const)
test(`a per-call ${code} schedules automatic retry without dispatch, never administrator review`,async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Preserve fictional work.'},'launch');let dispatches=0;
  const inference=await connection(async()=>{throw failure();});
  const stream=bind(inference,async()=>{dispatches++;return new Response('',{status:500});});
  const result=await runWorker(e,t.task,{...options,stream});assert.equal(result.state,'paused',JSON.stringify(faults(e)));
  assert.equal(dispatches,0);const r=e.store.get(result.run)!;assert.equal(r.data.inferenceAttention.code,code);
  const pause=e.store.get(t.task)!.data.processingPause;assert.equal(pause.next,'automatic_retry');
  // One such failure without a Retry-After delays only its own task.
  assert.equal(r.data.providerRetry.nextRetryAt,pause.nextRetryAt);assert.equal(e.resource(e.store.get(t.task)!.data.resource)!.data.providerRetry,undefined);
 }finally{e.close();}
});

test('a per-call refresh Retry-After lengthens the shared automatic retry delay',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Preserve fictional work.'},'launch');
  const inference=await connection(async()=>{throw new AuthUnavailable(503,120000);});
  const result=await runWorker(e,t.task,{...options,stream:bind(inference,async()=>new Response('',{status:500}))});assert.equal(result.state,'paused');
  const retry=e.resource(e.store.get(t.task)!.data.resource)!.data.providerRetry;
  assert.equal(Date.parse(retry.nextRetryAt)-Date.parse(retry.at),120000);
  assert.equal(e.store.get(t.task)!.data.processingPause.nextRetryAt,retry.nextRetryAt);
 }finally{e.close();}
});

for(const failureKind of ['socket-tool','body-terminated-tool','unterminated-tool','named-text','named-tool','structured-text','structured-tool','successful-tool-control'])
test(failureKind==='successful-tool-control'?'a completed recovery proposal actually changes the scratchpad and finishes the report':`pinned Pi preserves effects and context across ${failureKind} retry without executing failed proposals`,async tc=>{
 tc.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const fixture=setup();let e=fixture.e;const {m,path}=fixture;
 try{
  const request=sendReport(e,fixture.s.token,'Investigate and reply without a page change.',{sources:[{title:'Fictional no-change evidence',content:'The fixture requires no new page.'}],pages:['index']}).batch;
  const t=fixtureScribe(e,m.memoir,{assignment:'Inspect fictional memory and finish without changes.',batch:request},'launch');
  const replacement='The completed seventh call deliberately replaces the prior scratchpad.';
  assert.equal(e.store.get(request)!.data.kind,'report');assert.equal(e.store.get(t.task)!.data.role,'report');
  const inference=await connection();let dispatches=0;
  const stream=bind(inference,async(_url,init)=>{
   dispatches++;
   const actions:[string,any][]=[['read',{page:'sys_index'}],['read',{page:'sys_report'}],['task_scratchpad',{text:'Prior durable work must survive.'}],
    ['batch_read',{}],['batch_read',{}],
    ['item_confirm',{item:1,result:'not_saved',reason:'The fictional investigation concluded with no page change.'}],['task_scratchpad',{text:replacement}],['task_finish',{outcome:'success',completion:'Completed the same report after the seventh call.'}]];
   const [name,args]=actions[dispatches-1];
   if(dispatches===7 && failureKind==='body-terminated-tool'){
    const partial=new TextEncoder().encode(await tool(name,args,dispatches,false).text());
    let started=false;
    return new Response(new ReadableStream({pull(controller){
     if(started){controller.error(new TypeError('terminated'));return;}
     controller.enqueue(partial);started=true;
    }}));
   }
   if(dispatches===7 && failureKind==='socket-tool'){
    const partial=await tool(name,args,dispatches,false).text();
    const server=createServer((_req,res)=>{
     res.writeHead(200,{'content-type':'text/event-stream'});res.write(partial);
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    tc.after(()=>server.close());
    const opened=await fetch('http://127.0.0.1:'+ (server.address() as AddressInfo).port);
    // Headers and proposal bytes have arrived. No terminal event follows.
    setTimeout(()=>server.closeAllConnections(),30);
    return opened;
   }
   if(dispatches!==7||failureKind==='unterminated-tool'||failureKind==='successful-tool-control')return tool(name,args,dispatches,dispatches!==7||failureKind==='successful-tool-control');
   const text=failureKind.endsWith('text'),item=text
    ?{type:'message',id:'partial_message',role:'assistant',content:[]}
    :{type:'function_call',id:'fc_7',call_id:'call_7',name,arguments:JSON.stringify(args)};
   return response([{type:'response.created',response:{id:'resp_7'}},
    {type:'response.output_item.added',output_index:0,item},
    ...(text?[{type:'response.content_part.added',output_index:0,content_index:0,part:{type:'output_text',text:''}},
     {type:'response.output_text.delta',output_index:0,content_index:0,delta:'Fictional failed assistant text'}]:
     [{type:'response.output_item.done',output_index:0,item}]),
    failureKind.startsWith('named')?{type:'error',code:null,message:'An error occurred while processing your request. You can retry your request.',param:null,sequence_number:5}:
     {type:'response.failed',response:{id:'resp_7',status:'failed',error:{code:'server_error',message:'Fictional server failure.'},usage:null}}]);
  });
  const result=await runWorker(e,t.task,{...options,stream});
  const toolResults=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result' ORDER BY seq").all(t.task).map(r=>JSON.parse(String(r.data)));
  for(const [i,prior] of toolResults.entries())assert.equal(prior.isError,false,`Call ${i+1} must have succeeded: ${JSON.stringify(prior)}`);
  assert.deepEqual(toolResults.map(prior=>prior.name),['read','read','task_scratchpad','batch_read','batch_read','item_confirm',...(failureKind==='successful-tool-control'?['task_scratchpad','task_finish']:[])]);
  const results=toolResults.map(prior=>prior.result);
  if(failureKind==='successful-tool-control'){
   // Same actor, report and six preceding calls as each failed proposal. This
   // proves call seven can change state; an invalid draft would prove nothing.
   assert.equal(result.state,'finished',JSON.stringify(faults(e)));assert.equal(result.calls,8);assert.equal(dispatches,8);assert.equal(results.length,8);
   assert.equal(e.store.get(t.task)!.data.scratchpad,replacement);assert.equal(e.store.get(request)!.state,'replied');
   assert.equal(e.store.get(request)!.data.confirmations[1].result,'not_saved');
   assert.equal(e.store.list('draft').length,0);assert.equal(e.store.list('publication').length,0);
   assert.equal(e.store.list('usage').length,8);assert.equal(e.store.get(t.task)!.data.spent,8);
   assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='reply'").get(t.task)!.n,1);return;
  }
  assert.equal(result.state,'paused',JSON.stringify(e.store.get(result.run)!.data.inferenceFailure));assert.equal(results.length,6);
  const r=e.store.get(result.run)!,session=r.data.session;
  assert.equal(r.data.calls,7);
  assert.equal(e.store.get(t.task)!.data.scratchpad,'Prior durable work must survive.');assert.equal(e.store.list('draft').length,0);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='tool_result'").get(t.task)!.n,6);
  const confirmation=e.store.get(request)!.data.confirmations[1];assert.ok(confirmation);
  const priorResults=results.map(result=>result.content[0].text);
  assert.deepEqual(JSON.parse(priorResults[2]),{saved:true}); // The original scratchpad call actually succeeded.
  const links=e.store.list('read-links',{actor:session});assert.deepEqual(links.map(r=>r.parent).sort(),['sys_index','sys_report']);
  const reads=JSON.stringify(links),credits=e.store.db.prepare('SELECT * FROM credits WHERE session=? ORDER BY page').all(session);assert.deepEqual(credits.map(r=>r.page),['sys_index','sys_report']);
  const failed=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='model_message' ORDER BY seq DESC LIMIT 1").get(t.task)!,last=JSON.parse(String(failed.data));
  if(failureKind==='body-terminated-tool'){
   assert.ok(r.data.inferenceFailure.facts.some((f:any)=>f.type==='stream_interrupted'&&f.code==='body_terminated'));
  }
  if(failureKind==='socket-tool'){
   assert.equal(last.errorMessage,'terminated');
   assert.ok(r.data.inferenceFailure.facts.some((f:any)=>f.type==='stream_interrupted'&&f.code==='UND_ERR_SOCKET'));
  }
  assert.equal(last.stopReason,'error');assert.ok(last.content.some((x:any)=>x.type===(failureKind.endsWith('text')?'text':'toolCall')));
  if(!failureKind.endsWith('text')){const proposal=last.content.find((x:any)=>x.type==='toolCall');assert.equal(proposal.name,'task_scratchpad');assert.deepEqual(proposal.arguments,{text:replacement});}
  assert.equal(r.data.inferenceFailure.facts.some((x:any)=>x.type==='terminal'),failureKind.startsWith('structured'));
  assert.equal(e.store.get(t.task)!.data.processingPause.next,'automatic_retry');
  assert.ok(r.data.inferenceFailure.facts.some((x:any)=>x.type==='stream_open'));
  e.close();e=openUnitEngine(dirname(path));attachFixtureResources(e,fixture.hostPath);let auto=0;
  const supervisor=dispatcher(e,undefined,async()=>{auto++;},()=>{throw Error('Unexpected supervisor error');});
  try{
   for(let i=0;i<4;i++){e.notifyResourceChange();e.fund(m.memoir,1,`extra-${i}`);await supervisor.reconcile();await supervisor.idle();}
   assert.equal(auto,0);assert.equal(dispatches,7);
   // Policy charge is known zero; funding notifications cannot bypass backoff.
   assert.equal(e.store.get(`usage:${t.task}:${result.run}:7`)!.data.amount,0);await supervisor.reconcile();await supervisor.idle();assert.equal(auto,0);
  }finally{supervisor.dispose();}
  tc.mock.timers.tick(30000);
  let resumed=0;
  const continued=await runWorker(e,t.task,{...options,resumeRun:result.run,stream:bind(inference,async(_url,init)=>{
   const payload=JSON.parse(String(init?.body));resumed++;
   if(resumed===1){
    for(const text of priorResults)assert.ok(payload.input.some((x:any)=>x.type==='function_call_output'&&x.output===text),text);
    assert.ok(payload.input.some((x:any)=>x.role==='user'&&JSON.stringify(x).includes('inference_continuation')));
    assert.ok(!payload.input.some((x:any)=>x.call_id==='call_7'));assert.ok(!JSON.stringify(payload).includes('No result provided'));
    assert.ok(!JSON.stringify(payload).includes('Fictional failed assistant text'));
    assert.equal(e.store.get(t.task)!.data.processingPause,undefined);
   }
   return tool('task_finish',{outcome:'success',completion:'Completed the same task with prior work preserved.'},8);
  })});
  assert.equal(continued.state,'finished',JSON.stringify(faults(e)));assert.equal(continued.calls,8);assert.equal(resumed,1);
  assert.equal(e.store.get(result.run)!.data.session,session);assert.equal(e.store.get(t.task)!.data.scratchpad,'Prior durable work must survive.');
  assert.equal(JSON.stringify(e.store.list('read-links',{actor:session})),reads);
  assert.deepEqual(e.store.db.prepare('SELECT * FROM credits WHERE session=? ORDER BY page').all(session),credits);
  // With nothing drafted, the finish closed writing without a publication (#808).
  assert.equal(e.store.list('draft').length,0);assert.equal(e.store.list('publication').length,0);
  assert.deepEqual(e.store.get(request)!.data.confirmations[1],confirmation);assert.equal(e.store.get(request)!.state,'replied');
  assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='reply'").get(t.task)!.n,1);
  assert.equal(e.store.list('usage').length,8);assert.equal(e.store.get(t.task)!.data.spent,7);
  const history=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='model_message'").all(t.task).map(r=>JSON.parse(String(r.data)));
  assert.equal(history.filter(m=>m.role==='assistant'&&m.stopReason==='error').length,1);
 }finally{e.close();}
});

test('terminal usage presence is retained; partial and complete-looking failed calls never dispatch',async()=>{
 for(const scenario of ['partial','complete-looking','failed-usage','incomplete-usage','http','abort','unexplained-abort']){const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Read fictional memory.'},'launch');const inference=await connection();let dispatches=0;
  // `abort` is the session's own stop. An abort no signal explains is a
  // request the provider never answered, resent like any other since November 30, 2026.
  const session=new AbortController();
  const transport=bind(inference,async()=>{dispatches++;
   if(scenario==='http')return new Response('refused',{status:429});
   if(scenario==='abort')session.abort();
   if(scenario.endsWith('abort'))throw new DOMException('Aborted transport','AbortError');
   if(scenario==='partial')return tool('draft_write',{page:null,markdown:'partial'},1,false);
   const item={type:'function_call',id:'fc_failure',call_id:'failed',name:'draft_write',arguments:JSON.stringify({page:null,markdown:'complete-looking'})};
   const items:any[]=[{type:'response.output_item.added',output_index:0,item},{type:'response.output_item.done',output_index:0,item}];
   if(scenario==='failed-usage')items.push({type:'response.failed',response:{status:'failed',usage:{input_tokens:10,output_tokens:20,total_tokens:30},error:{code:'provider_failure',message:'not dispatched zero charge'}}});
   else if(scenario==='incomplete-usage')items.push({type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'content_filter'},output:[item],usage:{input_tokens:10,output_tokens:20,total_tokens:30}}});
   else items.push({type:'error',code:'provider_failure',message:'connection_auth_locked'});
   return response(items);
  });
  const stream:InferenceStream=(m,c,o,observe)=>transport(m,c,{...o,signal:session.signal},observe);
  const result=await runWorker(e,t.task,{...options,stream});assert.equal(result.state,['partial','http','complete-looking','unexplained-abort'].includes(scenario)?'paused':'fault',`${scenario}: ${JSON.stringify(faults(e))}`);
  assert.equal(dispatches,1);assert.equal(e.store.list('draft').length,0);assert.equal(e.store.list('usage')[0].state,scenario.endsWith('usage')?'unknown':'known');
  assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='tool_result'").get(t.task)!.n,0);
  const facts=e.store.get(result.run)!.data.inferenceFailure.facts;if(scenario.endsWith('usage'))assert.ok(facts.some((f:any)=>f.type==='terminal'&&f.usagePresent===true));
  if(!scenario.endsWith('usage'))assert.deepEqual(e.store.list('usage')[0].data.allocation,{basis:'failed-subscription-zero-v1',providerUsage:'unknown'});
  assert.equal(e.store.get(result.run)!.data.inferenceFailure.notDispatched,false);
  if(scenario.endsWith('abort')){
   assert.equal(facts.some((f:any)=>f.type==='transport_rejected'),scenario==='unexplained-abort');
   assert.equal(!!e.store.get(result.run)!.data.providerRetry,scenario==='unexplained-abort');
  }
 }finally{e.close();}}
});

test('a provider error event saying terminated does not establish a body read failure',async()=>{
 const {e,m}=setup();
 try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Inspect fictional notes.'},'launch').task;
  const inference=await connection();
  const stream=bind(inference,async()=>response([{type:'error',message:'terminated',code:null,param:null}]));
  const result=await runWorker(e,task,{...options,stream});
  assert.equal(result.state,'fault');
  const facts=e.store.get(result.run)!.data.inferenceFailure.facts;
  assert.ok(facts.some((fact:any)=>fact.type==='stream_open'));
  assert.ok(!facts.some((fact:any)=>fact.type==='stream_interrupted'));
 }finally{e.close();}
});

test('an aborted subscription request has zero allocation without inventing pre-dispatch proof',async()=>{
 for(const before of [true,false]){const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Fictional abort boundary.'},'launch'),inference=await connection(),controller=new AbortController();let dispatched=0;
  if(before)controller.abort();
  const stream:InferenceStream=(m,c,o,observe)=>inference.stream(m,c,{...o,signal:controller.signal,fetch:async()=>{dispatched++;controller.abort();throw new DOMException('Aborted','AbortError');}},observe);
  const result=await runWorker(e,t.task,{...options,stream});assert.equal(result.state,'fault');assert.equal(dispatched,before?0:1);
  const r=e.store.get(result.run)!;// Pi Models' lazy auth/setup wrapper flattens an already-aborted signal to
  // error; the opened provider path reports aborted. Neither spelling proves a charge.
  const last=JSON.parse(String(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='model_message' ORDER BY seq DESC LIMIT 1").get(t.task)!.data));
  assert.equal(last.stopReason,before?'error':'aborted');assert.equal(r.data.inferenceFailure.notDispatched,false);assert.equal(e.store.list('usage')[0].state,'known');assert.equal(e.store.list('usage')[0].data.allocation.providerUsage,'unknown');assert.equal(e.store.list('draft').length,0);
 }finally{e.close();}}
});


test('successful unknown charges and non-subscription failures do not inherit failure allocation',async()=>{
 for(const subscription of [false,true]){const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional allocation boundary.'},'launch').task;
  const inference=await connection();
  const stream=subscription?bind(inference,async()=>tool('read',{page:'sys_index'},1)):
    async()=>{throw new Error('subscription_route failed-subscription-zero-v1');};
  await runWorker(e,task,{...options,charge:()=>null,stream});
  const usage=e.store.list('usage')[0];assert.equal(usage.state,'unknown');assert.equal(usage.data.amount,null);assert.equal(usage.data.allocation,undefined);
 }finally{e.close();}}
});

// Decided on November 30, 2026: a request that got no
// answer is retried whatever its network error (docs/provider-recovery.md).
test('a fetch rejected before any response schedules recovery whatever its error; a session stop and an error that reached no fetch do not',async()=>{
 const listed=['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EAI_AGAIN'],unlisted=['UNCLASSIFIED','EPIPE','EHOSTDOWN','no code','unexplained abort'];
 for(const code of [...listed,...unlisted,'session abort','before fetch']){
  const {e,m}=setup();try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional provider connection failure.'},'launch').task;
   const inference=await connection(),session=new AbortController();let fetches=0;
   const transport=bind(inference,async()=>{
    fetches++;
    if(code==='session abort'){session.abort();throw new DOMException('Operator abort','AbortError');}
    if(code==='unexplained abort')throw new DOMException('This operation was aborted','AbortError');
    if(code==='no code')throw new TypeError('fetch failed');
    throw new TypeError('fetch failed',{cause:{code}});
   });
   // `before fetch`: the same error raised while the request is built. It
   // comes from no fetch, so no trusted fact says the provider was silent.
   const stream:InferenceStream=(selected,context,o,observe)=>transport(selected,context,{...o,signal:session.signal,
    ...(code==='before fetch'?{onPayload:()=>{throw new TypeError('fetch failed',{cause:{code:'EPIPE'}});}}:{})},observe);
   const result=await runWorker(e,task,{...options,stream});
   const r=e.store.get(result.run)!,facts:any[]=r.data.inferenceFailure.facts,types=facts.map(f=>f.type);
   const retried=listed.includes(code)||unlisted.includes(code);
   assert.equal(fetches,code==='before fetch'?0:1,code);
   assert.deepEqual(types,['subscription_route',...(code==='before fetch'?[]:['transport_invoked']),
    ...(listed.includes(code)?['transport_unavailable']:unlisted.includes(code)?['transport_rejected']:[])],code);
   if(unlisted.includes(code))assert.deepEqual(facts.at(-1),{type:'transport_rejected',name:code==='unexplained abort'?'AbortError':'TypeError',
    ...(['no code','unexplained abort'].includes(code)?{}:{code})},code);
   assert.equal(!!r.data.providerRetry,retried,code);
   assert.equal(result.state,retried?'paused':'fault',code);
   assert.equal(e.store.get(task)!.data.processingPause?.next,retried?'automatic_retry':undefined,code);
   assert.equal(e.store.list('usage')[0].state,'known');assert.equal(e.store.list('incident').length,retried?0:1,code);
   assert.equal(memoirAvailability(e.store,m.memoir)?.state??null,retried?null:'processing_paused',code);
  }finally{e.close();}
 }
});

test('an unlisted network error before any response is retried by the same session to a successful answer, with no incident or pause',async tc=>{
 tc.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00.000Z')});
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude without changes.'},'launch').task;
  const inference=await connection();let dispatches=0;const inputs:any[][]=[];
  const actions:[string,any][]=[['read',{page:'sys_index'}],['read',{page:'sys_report'}],['task_scratchpad',{text:'No new information supplied.'}],['draft_list',{}],
   ['task_finish',{outcome:'success',completion:'No changes needed after one retry.'}]];
  const stream=bind(inference,async(_url,init)=>{
   dispatches++;inputs.push(JSON.parse(String(init?.body)).input);
   // The shape of November 30, 2026: a stale socket, a code on no list.
   if(dispatches===1)throw new TypeError('fetch failed',{cause:{code:'EPIPE'}});
   const [name,args]=actions[dispatches-2];return tool(name,args,dispatches);
  });
  const first=await runWorker(e,task,{...options,stream});
  assert.equal(first.state,'paused',JSON.stringify(faults(e)));assert.equal(dispatches,1);
  const r=e.store.get(first.run)!,session=r.data.session;
  assert.deepEqual(r.data.inferenceFailure.facts,[{type:'subscription_route'},{type:'transport_invoked'},{type:'transport_rejected',name:'TypeError',code:'EPIPE'}]);
  assert.equal(r.data.inferenceFailure.recoveryExhausted,undefined);
  // One isolated failure delays its own task, thirty seconds, and nothing else.
  assert.deepEqual(r.data.providerRetry,{attempt:1,at:'2026-01-01T00:00:00.000Z',startedAt:'2026-01-01T00:00:00.000Z',nextRetryAt:'2026-01-01T00:00:30.000Z',scope:'task'});
  assert.equal(e.resource(e.store.get(task)!.data.resource)!.data.providerRetry,undefined);
  const pause=e.store.get(task)!.data.processingPause;assert.equal(pause.next,'automatic_retry');assert.equal(pause.nextRetryAt,'2026-01-01T00:00:30.000Z');
  assert.equal(e.tasks.status(task).state,'running');
  assert.deepEqual(e.store.list('incident'),[]);assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.deepEqual(e.store.list('message').filter(x=>x.data.kind==='execution-attention'),[]);
  assert.equal(e.store.list('usage').length,1);assert.equal(e.store.list('usage')[0].state,'known');assert.equal(e.store.list('usage')[0].data.amount,0);
  tc.mock.timers.tick(30000);
  const continued=await runWorker(e,task,{...options,resumeRun:first.run,stream});
  assert.equal(continued.state,'finished',JSON.stringify(faults(e)));assert.equal(continued.run,first.run);assert.equal(dispatches,6);
  const after=e.store.get(first.run)!;
  assert.equal(after.data.session,session);assert.equal(after.data.providerRetry,undefined);assert.equal(after.data.providerBackoff,undefined);
  assert.equal(e.store.get(task)!.data.processingPause,undefined);assert.equal(e.store.get(task)!.state,'finished');
  // The retry resent the request the provider never answered, in the same conversation.
  assert.deepEqual(inputs[1].slice(0,inputs[0].length),inputs[0]);assert.ok(JSON.stringify(inputs[1]).includes('inference_continuation'));
  assert.deepEqual(e.store.list('incident'),[]);assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='inference_failure'").get(task)!.n,1);
  assert.equal(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE subject=? AND type='tool_result'").get(task)!.n,5);
 }finally{e.close();}
});

test('the same unlisted network error failing on schedule for thirty minutes exhausts recovery and pauses processing visibly',async tc=>{
 const start=Date.parse('2026-01-01T00:00:00.000Z');
 tc.mock.timers.enable({apis:['Date'],now:start});
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional outage on an awake host.'},'launch').task;
  const inference=await connection();let dispatches=0;
  const stream=bind(inference,async()=>{dispatches++;throw new TypeError('fetch failed',{cause:{code:'EPIPE'}});});
  let result=await runWorker(e,task,{...options,stream});
  const run=result.run,session=e.store.get(run)!.data.session,waits:number[]=[];
  // Each retry is made at its recorded time, never earlier: a processor that is awake and failing on schedule.
  for(let retry=e.store.get(run)!.data.providerRetry;retry;retry=e.store.get(run)!.data.providerRetry){
   assert.equal(retry.attempt,waits.length+1);assert.equal(retry.startedAt,new Date(start).toISOString());
   assert.equal(result.state,'paused');assert.equal(e.store.get(task)!.data.processingPause.next,'automatic_retry');
   assert.deepEqual(e.store.list('incident'),[]);assert.equal(memoirAvailability(e.store,m.memoir),null);
   assert.ok(waits.length<20,'recovery must end');
   waits.push(Date.parse(retry.nextRetryAt)-Date.now());tc.mock.timers.tick(waits.at(-1)!);
   result=await runWorker(e,task,{...options,resumeRun:run,stream});
   assert.equal(result.run,run);
  }
  // 30 s, then 1, 2 and 4 minutes, then 5 minutes, the last cut at the end of the window.
  assert.deepEqual(waits.map(ms=>ms/1000),[30,60,120,240,300,300,300,300,150]);
  assert.equal(Date.now()-start,PROVIDER_RECOVERY_MS);assert.equal(dispatches,10);
  const r=e.store.get(run)!;
  assert.equal(r.data.inferenceFailure.recoveryExhausted,true);assert.equal(r.data.session,session);
  assert.deepEqual(r.data.inferenceFailure.facts.at(-1),{type:'transport_rejected',name:'TypeError',code:'EPIPE'});
  // A visible whole-memoir processing pause, not another retry and not an unavailable memoir.
  assert.equal(result.state,'paused');assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
  const incidents=e.store.list('incident');assert.equal(incidents.length,1);
  assert.equal(incidents[0].data.code,'inference_attention');assert.equal(incidents[0].data.availability,'processing_paused');assert.equal(incidents[0].state,'active');
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.equal(e.store.list('message').filter(x=>x.data.kind==='execution-attention').length,1);
  assert.ok(e.store.list('usage').every(u=>u.state==='known'&&u.data.amount===0));assert.equal(e.store.list('usage').length,10);
  // Time alone starts nothing more.
  tc.mock.timers.tick(PROVIDER_RECOVERY_MS);
  assert.equal((await runWorker(e,task,{...options,resumeRun:run,stream})).state,'paused');
  assert.equal(dispatches,10);assert.equal(e.store.list('incident').length,1);
 }finally{e.close();}
});

test('explicit exhausted quota, billing and identity failures override HTTP retry status',async()=>{
 for(const message of ['insufficient_quota: You exceeded your current quota.','Billing limit reached.','Invalid API key.','Permission denied.']){
  const {e,m}=setup();try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional unavailable entitlement.'},'launch').task;
   const inference=await connection();
   const result=await runWorker(e,task,{...options,stream:bind(inference,async()=>new Response(JSON.stringify({error:{message,code:'insufficient_quota'}}),{status:429,headers:{'content-type':'application/json'}}))});
   assert.equal(e.store.get(result.run)!.data.providerRetry,undefined,message);assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
  }finally{e.close();}
 }
});

for(const audience of ['ordinary','editor'] as const)
test(`an interrupted subscription report in ${audience} memory can be settled once while retaining its drafts`,async tc=>{
 const {e,m,s,directory,unit}=setup();
 const destination=audience==='editor'?unit.editor:unit.ordinary;
 prepare(e,s.token,destination.root);
 e.unsent.add(s.token,destination.scope,{kind:'report',text:'Retain fictional workshop notes.',pages:['index']},'report');
 const batch=e.unsent.send(s.token,destination.scope,'send').batches[0].batch;
 const task=e.tasks.launchBatch(batch,'launch').task;
 // Recreate the deployed predecessor's alarm transaction. Current reports
 // with this evidence are held locally, but previously recorded faults remain repairable.
 tc.mock.method(e.tasks,'pauseForInference',()=>{
  e.tasks.alarm(task,'Unrecognized provider failure; administrator investigation required.');
 });
 let calls=0;
 const inference=await connection();
 const result=await runWorker(e,task,{...options,stream:bind(inference,async()=>{
   calls++;
   if(calls===1)return tool('read',{page:destination.root},calls);
   if(calls<=5)return tool('draft_write',{page:null,markdown:markdown('Workshop '+calls,workshopOpening)},calls);
   // v0.4.0 retained the flat error and the opened response, without a
   // trusted socket code. A generic body error models that historical record.
   return new Response(new ReadableStream({pull(c){c.error(Error('terminated'));}}),{headers:{'content-type':'text/event-stream'}});
 })});
 try{
  assert.equal(result.state,'fault');
  const incident=e.store.list('incident')[0].id;
  const drafts=e.store.list('draft');assert.equal(drafts.length,4);
  const plan=streamFaultPlan(e.store.db,task,incident);
  assert.deepEqual(plan.blockers,[]);assert.equal(plan.retainedDrafts,4);
  const usage=e.store.get('usage:'+task+':'+result.run+':6')!;
  usage.state='unknown';e.store.put(usage);
  assert.ok(streamFaultPlan(e.store.db,task,incident).blockers.includes('stream_fault_unverified_attempt'));
  usage.state='known';e.store.put(usage);
  assert.throws(()=>e.store.transaction(()=>{
   const other=e.tasks.alarm(task,'Different fault.').incident;
   assert.ok(streamFaultPlan(e.store.db,task,incident).blockers.includes('stream_fault_other_incidents'));
   assert.ok(streamFaultPlan(e.store.db,task,other).blockers.includes('stream_fault_incident'));
   throw Error('rollback negative control');
  }),/rollback negative control/);
  const preview:any=await localRecovery(['stream-fault-preview','--unit',directory,task,incident]);
  assert.equal(preview.eligible,true);assert.equal(preview.retainedDrafts,4);
  const apply=['stream-fault-apply','--unit',directory,task,incident,preview.review,'Reviewed the four retained drafts and installed the transport repair.','settle-once',
   '--processes-stopped','--effects-reviewed','--cause-repaired'];
  await assert.rejects(()=>localRecovery(apply.slice(0,-1)),{code:'recovery_usage'});
  await assert.rejects(()=>localRecovery(apply.map(x=>x===preview.review?'outdated':x)),{code:'stale_release_review'});
  const receipt:any=await localRecovery(apply);
  assert.deepEqual(receipt.answered,[batch]);assert.equal(receipt.relaunched,false);
  assert.deepEqual(await localRecovery(apply),receipt);
  assert.equal(e.store.get(task)!.state,'failed');assert.equal(e.store.get(batch)!.data.reply.failed,true);
  assert.deepEqual(e.store.list('draft'),drafts);assert.equal(e.store.list('publication').length,0);
  assert.equal(e.store.get(incident)!.state,'resolved');assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.equal(e.store.list('runner').length,1);assert.equal(e.store.list('task').filter(t=>t.data.batch===batch).length,1);
  const next=sendReport(e,s.token,'A separate queued request.').batch;
  assert.ok(e.tasks.launchBatch(next,'fresh-report').task);
 }finally{e.close();}
});

test('a report faulted by the client request deadline before any response can be settled once while retaining its drafts',async()=>{
 const {e,m,s,directory,unit}=setup();
 prepare(e,s.token,unit.ordinary.root);
 e.unsent.add(s.token,unit.ordinary.scope,{kind:'report',text:'Retain fictional workshop notes.',pages:['index']},'report');
 const batch=e.unsent.send(s.token,unit.ordinary.scope,'send').batches[0].batch;
 const task=e.tasks.launchBatch(batch,'launch').task;
 let calls=0,deadline=true;
 const inference=await connection();
 // Releases up to 8803ac7 recorded no fact when the SDK's own request deadline
 // aborted the fetch (a call the host slept through), and raised the alarm.
 // Dropping the facts later releases record for a rejected fetch recreates
 // that stored record.
 const stream:InferenceStream=(model,context,o,observe)=>inference.stream(model,context,{...o,fetch:async()=>{
   calls++;
   if(calls===1)return tool('read',{page:unit.ordinary.root},calls);
   if(calls<=4)return tool('draft_write',{page:null,markdown:markdown('Workshop '+calls,workshopOpening)},calls);
   if(deadline)throw new DOMException('This operation was aborted','AbortError');
   throw new TypeError('fetch failed',{cause:{code:'UNCLASSIFIED'}});
  }},fact=>{if(!['transport_unavailable','transport_rejected'].includes(fact.type))observe?.(fact);});
 try{
  const result=await runWorker(e,task,{...options,stream});
  assert.equal(result.state,'fault');
  const incident=e.store.list('incident')[0].id;
  const failure=e.store.get(result.run)!.data.inferenceFailure;
  assert.deepEqual(failure.facts.map((fact:any)=>fact.type),['subscription_route','transport_invoked']);
  const message=JSON.parse(String(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='model_message' ORDER BY seq DESC LIMIT 1").get(task)!.data));
  assert.equal(message.errorMessage,'Request timed out.');
  const drafts=e.store.list('draft');assert.equal(drafts.length,3);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  const preview:any=await localRecovery(['stream-fault-preview','--unit',directory,task,incident]);
  assert.deepEqual(preview.blockers,[]);assert.equal(preview.eligible,true);assert.equal(preview.retainedDrafts,3);
  const apply=['stream-fault-apply','--unit',directory,task,incident,preview.review,'Fictional host asleep through the call; three drafts reviewed.','settle-deadline',
   '--processes-stopped','--effects-reviewed','--cause-repaired'];
  const receipt:any=await localRecovery(apply);
  assert.deepEqual(receipt.answered,[batch]);assert.equal(receipt.relaunched,false);assert.equal(receipt.retainedDrafts,3);
  assert.deepEqual(await localRecovery(apply),receipt);
  assert.equal(e.store.get(task)!.state,'failed');assert.equal(e.store.get(batch)!.data.reply.failed,true);
  assert.deepEqual(e.store.list('draft'),drafts);assert.equal(e.store.list('publication').length,0);
  assert.equal(e.store.get(incident)!.state,'resolved');assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.equal(e.store.list('task').filter(t=>t.data.batch===batch).length,1);
  // Any other failure with no response keeps its investigation: only the SDK's
  // exact deadline text with these two facts is admitted.
  deadline=false;
  const other=e.tasks.launchBatch(sendReport(e,s.token,'A second fictional request.').batch,'second-report').task;
  assert.equal((await runWorker(e,other,{...options,stream})).state,'fault');
  const unknown=e.store.list('incident').find(i=>i.state==='active')!.id;
  assert.deepEqual(streamFaultPlan(e.store.db,other,unknown).blockers,['stream_fault_unverified_attempt']);
 }finally{e.close();}
});

for(const audience of ['ordinary','editor'] as const)
test(`a held ${audience} report survives restart while the next report finishes with one processing slot`,async()=>{
 const f=setup();let e=f.e;
 try{
  const dest=f.unit[audience];
  prepare(e,f.s.token,dest.root);
  e.unsent.add(f.s.token,dest.scope,{kind:'report',text:'Fictional held report.'},'first-item');
  const first=e.unsent.send(f.s.token,dest.scope,'first-send').batches[0].batch;
  const second=sendReport(e,f.s.token,'Fictional independent report.').batch;
  const task=e.tasks.launchBatch(first,'launch-first').task;
  const inference=await connection();
  const unknown=bind(inference,async()=>response([{type:'error',message:'Unclassified upstream response',code:null}]));
  const held=await runWorker(e,task,{...options,stream:unknown});
  assert.equal(held.state,'paused');
  assert.equal(e.store.get(task)!.data.processingPause.scope,'report');
  assert.equal(e.store.get(first)!.state,'pending');
  e.close();e=openUnitEngine(dirname(f.path));attachFixtureResources(e,f.hostPath);
  assert.equal(memoirAvailability(e.store,f.m.memoir),null);
  assert.equal(e.store.get(held.run)!.data.inferenceAttention.toolDispatches,0);
  await assert.rejects(runWorker(e,task,{...options,stream:unknown,resumeRun:held.run}),{code:'resource_pause'});
  const ran:string[]=[],errors:unknown[]=[];
  const d=dispatcher(e,f.m.memoir,async id=>{
   ran.push(id);
   const w=e.tasks.start(id,'run-second','start-second');
   prepare(e,w.token,w.entry);
   for(const page of w.required)prepare(e,w.token,page);
   prepare(e,w.token,f.m.index);e.batches.read(w.token);
   confirmAll(e,w.token);
   e.tasks.finish(w.token,'success','Finished independent report.','finish-second');
  },(_id,error)=>errors.push(error),{capacity:1,perMemoir:1,ordinary:[]});
  try{await d.reconcile();await d.idle();}finally{d.dispose();}
  assert.deepEqual(errors,[]);assert.deepEqual(ran,[e.store.get(second)!.data.task]);
  assert.equal(e.store.get(second)!.state,'replied');assert.equal(e.store.get(first)!.state,'pending');
  assert.equal(e.store.get(held.run)!.data.calls,1);
  const preview=await localRecovery(['task-stop-preview','--unit',f.directory,task]);
  assert.equal((preview as any).eligible,true);
 }finally{e.close();}
});

for(const timing of ['before','during','interrupted'])test(`an editor waiting on its own held save yields to independent work across restart (${timing})`,{timeout:60000},async()=>{
 const f=setup(undefined,{systemPages:loadSystem()});let e=f.e;
 try{
  const task=fixtureEditor(e,f.m.memoir).task,memoir=e.memoirLabel(f.m.memoir,f.m.editor);
  const inference=await connection(),limits={...options,callAllocationBound:1,contextCeiling:100000};
  const actions:[string,object][]=[['read',{page:'sys_editor-work'}],['read',{page:'index'}],['read',{page:memoir+':index'}],
   ['task_scratchpad',{text:'Keep the workshop navigation decision.'}],
   ['contribute',{memoir,text:'I could reach the workshop instructions.',sources:'own account'}],['send',{memoir}]];
  let calls=0,batch='',scribe='',hold:Promise<unknown>|undefined,session='';
  const block=async()=>{
   scribe=e.tasks.launchBatch(batch,'private').task;
   const held=await runWorker(e,scribe,{...limits,stream:bind(inference,async()=>response([{type:'error',message:'Unclassified upstream response',code:null}]))});
   assert.equal(held.state,'paused');
   assert.equal(e.store.get(scribe)!.data.processingPause.scope,'report');
  };
  const stream=bind(inference,async()=>{
   ++calls;
   // An interrupted wait replays itself and delivers the stopped answer.
   const n=calls+(calls>7&&timing==='interrupted'?1:0);
   if(n===7){
    batch=e.store.list('batch',{memoir:f.m.editor})[0].id;
    session=e.store.get(task)!.data.activeSession;
    if(timing!=='during')await block();
    return tool('wait',{batch},n);
   }
   if(n===8)return tool('wait',{batch},n);
   if(n===9)return tool('session_handoff',{text:'Check the saved navigation decision.'},n);
   if(n===10||n===11)return tool(...actions[n-6],n);
   if(n===12){
    const [replacement]=e.store.list('batch',{memoir:f.m.editor,state:'pending'});
    const w=worker(e,f.m.editor,replacement.id);
    prepare(e,w.token,e.memoir(f.m.editor).data.index);e.batches.read(w.token);confirmAll(e,w.token);
    e.tasks.finish(w.token,'success','Already saved.','answer');
    return tool('wait',{batch:replacement.id},n);
   }
   if(n===13)return tool('session_handoff',{text:'Navigation decision saved.'},n);
   return tool(...actions[n-1],n);
  });
  const stop=new AbortController();
  const first=await runWorker(e,task,{...limits,stream,interrupt:stop.signal,
   afterOperation(name){if(timing==='interrupted'&&name==='wait')stop.abort();},
   beforeOperation(name){
    if(timing==='during'&&name==='wait'&&!hold)hold=new Promise<void>(resolve=>setImmediate(resolve)).then(block);
  }});
  await hold;
  assert.equal(first.state,timing==='interrupted'?'interrupted':'paused');assert.equal(calls,7);
  assert.equal(e.store.get(batch)!.data.received,undefined);
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
  const orphans=new Set(timing==='interrupted'?[first.run]:[]);
  const ready=()=>e.work.pending([f.m.memoir,f.m.editor],[],orphans).pending.map(w=>w.id);
  assert.deepEqual(ready(),[]);
  const editor=e.store.get(task)!;
  assert.equal(e.batches.editorSaveHeld(editor,batch),true);
  assert.equal(e.batches.editorSaveHeld({...editor,data:{...editor.data,activeSession:'another-session'}},batch),false);
  await assert.rejects(runWorker(e,task,{...limits,stream,resumeRun:first.run}),{code:'resource_pause'});
  const independent=sendReport(e,f.s.token,'Independent observation.').batch;
  const ran:string[]=[],errors:unknown[]=[];
  const d=dispatcher(e,f.m.memoir,async id=>{
   ran.push(id);
   const w=e.tasks.start(id,'independent','start');
   prepare(e,w.token,w.entry);for(const page of w.required)prepare(e,w.token,page);
   prepare(e,w.token,f.m.index);e.batches.read(w.token);confirmAll(e,w.token);
   e.tasks.finish(w.token,'success','Independent observation received.','finish');
  },(_id,error)=>errors.push(error),{capacity:1,perMemoir:1,ordinary:[],orphans});
  try{await d.reconcile();await d.idle();}finally{d.dispose();}
  assert.deepEqual(errors,[]);assert.deepEqual(ran,[e.store.get(independent)!.data.task]);
  assert.equal(e.store.get(independent)!.state,'replied');assert.equal(e.store.get(batch)!.state,'pending');
  e.close();
  const plan=await localRecovery(['task-stop-preview','--unit',f.directory,scribe]) as any;
  assert.equal(plan.eligible,true);
  await localRecovery(['task-stop-apply','--unit',f.directory,scribe,plan.review,'Reviewed fictional stop.','stop','--processes-stopped','--effects-reviewed','--stop-selected-task']);
  e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
  assert.deepEqual(ready(),[first.run]);assert.equal(e.store.get(task)!.data.activeSession,session);
  assert.equal(e.store.get(batch)!.data.received,undefined);
  let resumed:any;
  const observe:InferenceStream=(m,c,o,report)=>{resumed??=c.messages;return stream(m,c,o,report);};
  const next=await runWorker(e,task,{...limits,stream:observe,resumeRun:first.run});
  assert.equal(next.run,first.run);assert.equal(next.state,'pending');assert.equal(calls,timing==='interrupted'?12:13);
  const lastWait=resumed.findLast((msg:any)=>msg.role==='toolResult'&&msg.toolName==='wait');
  assert.equal(JSON.parse(lastWait.content[0].text).progress,timing==='interrupted'?'stopped':'paused');
  if(timing!=='interrupted'){
   const notice=JSON.parse(resumed.at(-1).content);
   assert.equal(notice.next.operation,'wait');assert.deepEqual(notice.next.arguments,{batch});
  }
  const results=e.store.db.prepare("SELECT data,refs FROM events WHERE subject=? AND type='tool_result' ORDER BY seq").all(task).map(row=>{
   const {result,name}=e.store.record(row).data,body=JSON.parse(result.content[0].text);return body.progress??body.error??name;
  });
  assert.deepEqual(results.slice(6),['paused','stopped','editor_saving_failed','contribute','send','completed','session_handoff']);
  const saved=e.store.list('batch',{memoir:f.m.editor});
  assert.equal(saved.length,2);assert.ok(saved.every(b=>b.data.received));
  assert.deepEqual(faults(e),[]);
 }finally{e.close();}
});

test('three independent reports with the same unknown provider failure escalate within one minute',async()=>{
 let now=Date.parse('2026-01-01T00:00:00Z');
 const {e,s,m}=setup(()=>new Date(now).toISOString());
 try{
  const inference=await connection();
  for(const [i,detail] of ['same','different','same','same','same'].entries()){
   if(i===2)now+=61000;
   const batch=sendReport(e,s.token,'Fictional request '+i).batch;
   const task=e.tasks.launchBatch(batch,'launch-'+i).task;
   const result=await runWorker(e,task,{...options,stream:bind(inference,async()=>response([{type:'error',message:detail,code:null}]))});
   assert.equal(result.state,'paused');
   assert.equal(memoirAvailability(e.store,m.memoir)?.state??null,i===4?'processing_paused':null);
  }
 }finally{e.close();}
});

test('a completed Responses tool call survives a later body reset without a second generation',async()=>{
 const inference=await connection();let requests=0;
 const output=await tool('read',{page:'index'},1).text();
 const facts:any[]=[];
 const stream=await inference.stream(model,normalizeContext({messages:[{role:'user',content:'Read the fictional index.',timestamp:0}]}),{
  fetch:async()=>{
   requests++;
   return new Response(new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode(output));
    const timer=setTimeout(()=>controller.error(new TypeError('terminated',{cause:{code:'ECONNRESET'}})),35);
    timer.unref();
   }}),{headers:{'content-type':'text/event-stream'}});
  }
 },fact=>facts.push(fact));
 const result=await stream.result();
 assert.equal(result.stopReason,'toolUse');assert.equal(requests,1);
 assert.deepEqual(result.content.filter(item=>item.type==='toolCall').map(item=>[item.name,item.arguments]),[['read',{page:'index'}]]);
 assert.equal(facts.filter(f=>f.type==='terminal'&&f.event==='response.completed'&&f.usagePresent).length,1);
});

test('reviewed settlement of an editor fault after completion preserves usage and returns editorial responsibility',async()=>{
 const {e,m,directory}=setup();
 try{
  const task=fixtureEditor(e,m.memoir).task;
  // Replay the old adapter's observations into the normal runner. The new
  // adapter no longer produces this error on a completed response.
  const stream:InferenceStream=(selected,_context,_options,observe)=>{
   observe?.({type:'subscription_route'});observe?.({type:'transport_invoked'});
   observe?.({type:'http_response',status:200});observe?.({type:'stream_open'});
   observe?.({type:'terminal',event:'response.completed',usagePresent:true,usage:{input:30,output:8,cacheRead:0,cacheWrite:0}});
   observe?.({type:'stream_interrupted',code:'ECONNRESET'});
   const error:AssistantMessage={role:'assistant',api:'openai-responses',provider:selected.provider,model:selected.id,
    content:[{type:'toolCall',id:'fictional',name:'task_scratchpad',arguments:{text:'Undispatched proposal.'}}],
    usage:{input:30,output:8,cacheRead:0,cacheWrite:0,totalTokens:38,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
    stopReason:'error',errorMessage:'terminated',timestamp:0};
   const out=createAssistantMessageEventStream();out.push({type:'error',reason:'error',error});return out;
  };
  const failed=await runWorker(e,task,{...options,charge:()=>1,stream});
  assert.equal(failed.state,'fault');
  const incident=e.store.list('incident')[0].id;
  const usage=e.store.list('usage')[0];assert.equal(usage.data.amount,1);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='tool_call'").get(task)!.n,0);
  usage.state='unknown';e.store.put(usage);
  assert.equal(streamFaultPlan(e.store.db,task,incident).eligible,false);
  usage.state='known';e.store.put(usage);
  const plan=streamFaultPlan(e.store.db,task,incident);assert.deepEqual(plan.blockers,[]);
  const cmd=['stream-fault-apply','--unit',directory,task,incident,plan.review,'Fictional editor transport and effects reviewed.',
   'editor-stream-settlement','--processes-stopped','--effects-reviewed','--cause-repaired'];
  const receipt:any=await localRecovery(cmd);
  assert.equal(receipt.status,'failed');assert.deepEqual(receipt.answered,[]);assert.equal(receipt.relaunched,false);
  assert.deepEqual(await localRecovery(cmd),receipt);
  assert.equal(e.store.get(usage.id)!.data.amount,1);
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.equal(e.store.get('editor-recovery:'+task)!.state,'pending');
  assert.equal(e.store.list('publication').length,0);
 }finally{e.close();}
});

test('reviewed legacy overload resumes the original report at its failed generation',async tc=>{
 tc.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const f=setup(),e=f.e;
 try{
  const batch=sendReport(e,f.s.token,'Fictional concurrency recovery.').batch;
  const {task}=fixtureScribe(e,f.m.memoir,{assignment:'Fictional report.',batch},'launch');
  const error={code:null,message:'authentication failed (status=503): '+JSON.stringify({error:'Too many concurrent requests'}),param:null,type:'authentication_error'};
  const inference=await connection();
  const stream=bind(inference,async()=>new Response(JSON.stringify({error}),{status:401,headers:{'content-type':'application/json'}}));
  const first=await runWorker(e,task,{...options,stream});
  const run=e.store.get(first.run)!,session=run.data.session;
  assert.ok(run.data.providerRetry,JSON.stringify(e.store.db.prepare("SELECT data FROM events WHERE type='model_message' ORDER BY seq DESC LIMIT 1").get()));
  // Reproduce the old release's administrator hold on these exact call facts.
  delete run.data.providerRetry;delete run.data.providerBackoff;delete run.data.inferenceAttention.retryScope;
  delete run.data.inferenceFailure.retryScope;e.store.put(run);
  const oldFailure=run.data.inferenceFailure;
  e.store.db.prepare("UPDATE events SET data=? WHERE subject=? AND type='inference_failure'").run(JSON.stringify(oldFailure),task);
  e.tasks.pauseForInference(task,run.id,oldFailure.call);
  const incident=e.store.list('incident',{parent:task})[0].id;
  const directory=dirname(f.path);
  const plan=overloadRetryPlan(e.store.db,directory,incident);
  assert.deepEqual(plan.blockers,[]);
  const evidence='Checked original pending report and credential route.';
  assert.throws(()=>e.tasks.retrySubscriptionOverload(directory,incident,'stale',evidence,'stale'));
  const receipt=e.tasks.retrySubscriptionOverload(directory,incident,plan.review,evidence,'retry');
  assert.equal(receipt.batch,batch);
  assert.deepEqual(e.tasks.retrySubscriptionOverload(directory,incident,plan.review,evidence,'retry'),receipt);
  assert.equal(memoirAvailability(e.store,f.m.memoir),null);
  tc.mock.timers.tick(30001);
  const next=await runWorker(e,task,{...options,stream,resumeRun:run.id});
  assert.equal(next.run,run.id);assert.equal(e.store.get(run.id)!.data.session,session);
  assert.equal(e.store.get(run.id)!.data.calls,2);
  assert.equal(e.store.get(batch)!.state,'pending');
 }finally{e.close();}
});

test('catalog incident release preserves a report already scheduled to retry',async tc=>{
 tc.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const f=setup(),e=f.e;
 try{
  const batch=sendReport(e,f.s.token,'Fictional interrupted report.').batch;
  const {task}=fixtureScribe(e,f.m.memoir,{assignment:'Fictional report.',batch},'launch');
  const inference=await connection();
  const stream=bind(inference,async()=>new Response('Service unavailable',{status:503}));
  const first=await runWorker(e,task,{...options,stream});
  const run=e.store.get(first.run)!,session=run.data.session;
  assert.equal(e.store.get(task)!.data.processingPause.next,'automatic_retry');
  const id=recordAvailabilityIncident(e.store,{memoir:f.m.memoir,state:'processing_paused',origin:'connection',code:'provider_recovery_exhausted',task,at:e.now()});
  assert.equal(incidentReleasePlan(e.store.db,id).eligible,false);
  e.store.event(f.m.memoir,'runner',f.m.memoir,task,'catalog_retry_scheduled',{resource:e.store.get(task)!.data.resource},e.now());
  const plan=incidentReleasePlan(e.store.db,id);assert.deepEqual(plan.blockers,[]);
  const t=e.store.get(task)!;t.data.processingPause.next='administrator_review';e.store.put(t);
  assert.equal(incidentReleasePlan(e.store.db,id).eligible,false);
  t.data.processingPause.next='automatic_retry';e.store.put(t);
  const current=incidentReleasePlan(e.store.db,id);
  e.tasks.releaseIncident(id,current.review,{processesStopped:true,causeRepaired:true,evidence:'Verified catalog access.'},'release-catalog');
  assert.deepEqual(e.store.get(first.run)!.data,run.data);
  tc.mock.timers.tick(30001);
  const next=await runWorker(e,task,{...options,stream,resumeRun:first.run});
  assert.equal(next.run,run.id);assert.equal(e.store.get(run.id)!.data.session,session);
  assert.equal(e.store.get(run.id)!.data.calls,2);assert.equal(e.store.get(batch)!.state,'pending');
 }finally{e.close();}
});

test('legacy catalog incidents on an editor and its private report share a wait, but need separate current reviews',async tc=>{
 tc.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const {e,m}=setup(),key=()=>crypto.randomUUID();
 try{
  const writer=fixtureEditor(e,m.memoir).task,session=e.tasks.start(fixtureEditor(e,m.editor).task,key(),key());
  prepare(e,session.token,session.entry);for(const p of session.required)prepare(e,session.token,p);
  e.unsent.add(session.token,m.editor,{kind:'report',text:'Keep the fixture decision.'},key());
  const batch=(e.unsent.sendNow(session.token,key()) as any).batches[0].batch;
  const report=e.tasks.launchBatch(batch,key()).task;
  const stream=bind(await connection(),async()=>new Response('Service unavailable',{status:503}));
  const a=await runWorker(e,writer,{...options,stream});
  tc.mock.timers.tick(31000);
  const b=await runWorker(e,report,{...options,stream});
  const runs=[a.run,b.run].map(id=>e.store.get(id)!);
  const at=e.now(),nextRetryAt=new Date(Date.now()+300000).toISOString();
  e.store.event(m.memoir,'runner',m.memoir,writer,'catalog_retry_scheduled',
    {resource:'simulation',at,nextRetryAt,catalogWaitMs:PROVIDER_RECOVERY_MS-300000},at);
  tc.mock.timers.tick(300000);
  const incident=(task:string)=>recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'processing_paused',origin:'connection',code:'provider_recovery_exhausted',task,at:e.now()});
  const first=incident(writer),second=incident(report),plan=(id:string)=>incidentReleasePlan(e.store.db,id);
  const original=plan(first),old=plan(second);
  assert.deepEqual(original.blockers,[]);assert.deepEqual(old.blockers,[]);
  const t=e.store.get(report)!;
  for(const change of [{resource:'other'},{processingPause:{...t.data.processingPause,next:'administrator_review'}}]){
   e.store.put({...t,data:{...t.data,...change}});
   assert.equal(plan(first).eligible,false);assert.equal(plan(second).eligible,false);e.store.put(t);
  }
  const ack={processesStopped:true,causeRepaired:true,evidence:'Both configured catalogs verified.'};
  const receipt=e.tasks.releaseIncident(first,original.review,ack,key());
  assert.deepEqual(receipt.remainingActiveIncidents,[second]);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.throws(()=>e.tasks.releaseIncident(second,old.review,ack,key()),/stale_release_review/);
  e.tasks.releaseIncident(second,plan(second).review,ack,key());
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.deepEqual(runs.map(r=>e.store.get(r.id)),runs);
  assert.equal(e.store.get(batch)!.state,'pending');
  assert.equal(e.store.get('cycle:'+writer)!.state,'active');
 }finally{e.close();}
});
