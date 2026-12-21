import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Api,type Model} from '@earendil-works/pi-ai';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit.ts';
import {setupUnit} from './native-helpers.ts';
import type {Dispatcher} from '../src/dispatcher.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {overloadSignal,temporaryProviderFailure,knownProviderFailure,nextProviderRetry,retryExhausted,visibleRecovery,TEMPORARY_HTTP_STATUSES,PROVIDER_RECOVERY_MS,VISIBLE_RECOVERY_ATTEMPT,VISIBLE_RECOVERY_GRACE_MS,type ProviderRetry} from '../src/provider-retry.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {accessToken,listModels,writeProtected} from '../src/chatgpt-auth.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {AuthUnavailable,CatalogUnavailable} from '../src/connection-error.ts';
import {attachFixtureResources,runWorker,fixtureScribe,dispatcher,holding} from './helpers.ts';
import type {AttemptFact,InferenceStream} from '../src/inference-attempt.ts';
import {modelInputEvent} from '../src/model-input.ts';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
// Retry cases use the same native unit and external host authority on reopen.
function setup(){
 const f=setupUnit(),hostPath=join(f.root,'host.sqlite');attachFixtureResources(f.e,hostPath);
 f.e.setResource('simulation',true);for(const memoir of [f.m.memoir,f.m.editor])f.e.configureInternalExecution(memoir,'simulation');
 return {...f,hostPath};
}
const model:Model<Api>={id:'retry-fixture',name:'Retry fixture',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const failure=():AssistantMessage=>({role:'assistant',api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:'Our servers are currently overloaded. Please try again later.',content:[],usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},timestamp:1});
/** The classification spec: every route treats exactly these statuses as temporary. */
const temporaryStatuses=[408,429,500,502,503,504,520,521,522,523,524,529];
const options={model,thinkingLevel:'medium' as const,maxCalls:30,contextCeiling:32000,charge:(m:AssistantMessage)=>m.stopReason==='error'?null:1};
/** Event-loop turns until the condition holds: opening a session's Pi Durable
 * file takes a few before its first request. */
const turns=async(done:()=>boolean)=>{for(let i=0;i<1000&&!done();i++)await new Promise<void>(resolve=>setImmediate(resolve));};
const overloaded:InferenceStream=(_m,_c,_o,observe)=>{
 observe?.({type:'subscription_route'});observe?.({type:'http_response',status:200});observe?.({type:'stream_open'});
 const s=createAssistantMessageEventStream();s.push({type:'error',reason:'error',error:failure()});return s;
};

test('classification separates ordinary overload from abort, auth and ambiguous stream',()=>{
 const m=failure();assert.equal(temporaryProviderFailure(m,[{type:'stream_open'}]),true);
 for(const message of [{...m,stopReason:'aborted'}, {...m,errorMessage:'Invalid API key'}, {...m,errorMessage:'Unexpected EOF'}])assert.equal(temporaryProviderFailure(message as AssistantMessage,[{type:'stream_open'}]),false);
 assert.equal(temporaryProviderFailure(m,[]),false);
 let previous;const at='2026-01-01T00:00:00.000Z';
 for(const delay of [30000,60000,120000,240000,300000,300000]){previous=nextProviderRetry(at,previous);assert.equal(Date.parse(previous.nextRetryAt)-Date.parse(at),delay);}
});

// Decided on November 30, 2026: a request that got no
// answer from the provider is retried whatever its network error, within the
// ordinary thirty-minute window (docs/provider-recovery.md).
test('a request the provider never answered is temporary whatever the network error; an answer, a verdict or a diagnosis is classified as before',()=>{
 const m={...failure(),errorMessage:'Connection error.'};
 const route:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'}];
 const terminal:AttemptFact={type:'terminal',event:'error',usagePresent:false,errorCode:null};
 for(const rejected of [{type:'transport_rejected',name:'TypeError',code:'EPIPE'},{type:'transport_rejected',name:'TypeError',code:'EHOSTDOWN'},
  {type:'transport_rejected',name:'TypeError'},{type:'transport_rejected',name:'AbortError'},{type:'transport_rejected'}] as AttemptFact[]){
  const name=JSON.stringify(rejected);
  for(const facts of [[...route,rejected],[rejected]]){
   assert.equal(temporaryProviderFailure(m,facts),true,name);assert.equal(knownProviderFailure(m,facts),true,name);
   // Migration of a retained hold reads the facts without the response.
   assert.equal(knownProviderFailure(undefined,facts),true,name);
   // The error's own text decides nothing here; only an explicit diagnosis does (below).
   assert.equal(temporaryProviderFailure({...m,errorMessage:'Unexpected EOF'},facts),true,name);
  }
  // Anything the provider did say is its answer: this rule adds nothing to
  // a response of any status or to a terminal stream event.
  for(const status of [200,400,404,409])for(const facts of [[...route,rejected,{type:'http_response',status}],[...route,{type:'http_response',status},{type:'stream_open'},rejected]] as AttemptFact[][]){
   assert.equal(temporaryProviderFailure(m,facts),false,`${name} ${status}`);
   assert.equal(knownProviderFailure(undefined,facts),false,`${name} ${status}`);
  }
  assert.equal(temporaryProviderFailure(m,[...route,rejected,terminal]),false,name);assert.equal(knownProviderFailure(undefined,[...route,rejected,terminal]),false,name);
  // A temporary status stays temporary by its own rule, and an identity verdict stays a known lasting failure.
  assert.equal(temporaryProviderFailure(m,[...route,rejected,{type:'http_response',status:503}]),true,name);
  for(const status of [401,403]){
   const facts:AttemptFact[]=[...route,rejected,{type:'http_response',status}];
   assert.equal(temporaryProviderFailure(m,facts),false,`${name} ${status}`);assert.equal(knownProviderFailure(m,facts),true,`${name} ${status}`);
  }
  // An explicit quota, billing, identity or permission diagnosis wins: held, and known.
  for(const errorMessage of ['insufficient_quota','You exceeded your current quota.','Billing hard limit reached.','Invalid API key','Permission denied','connection_auth_failed']){
   assert.equal(temporaryProviderFailure({...m,errorMessage},[...route,rejected]),false,`${name} ${errorMessage}`);
   assert.equal(knownProviderFailure({...m,errorMessage},[...route,rejected]),true,`${name} ${errorMessage}`);
  }
  // A stopped session is not a failed request.
  assert.equal(temporaryProviderFailure({...m,stopReason:'aborted'},[...route,rejected]),false,name);
 }
 // No fact from the fetch boundary: an error's text alone never makes a network failure.
 for(const errorMessage of ['Connection error.','fetch failed','EPIPE','TypeError: fetch failed (cause: EPIPE)'])for(const facts of [[],route,[{type:'subscription_route'}]] as AttemptFact[][]){
  assert.equal(temporaryProviderFailure({...m,errorMessage},facts),false,errorMessage);
  assert.equal(knownProviderFailure({...m,errorMessage},facts),false,errorMessage);assert.equal(knownProviderFailure(undefined,facts),false,errorMessage);
 }
});

test('a recovery is shown from its second failure as one aggregate, until ten minutes after its last retry time',()=>{
 const start=Date.parse('2026-01-01T00:00:00.000Z'),at=(ms:number)=>new Date(start+ms).toISOString(),minutes=(n:number)=>n*60000;
 const independent=(retries:(ProviderRetry|undefined)[],now:string)=>visibleRecovery(retries.map(r=>r?[r]:[]),now);
 assert.equal(VISIBLE_RECOVERY_ATTEMPT,2);assert.equal(VISIBLE_RECOVERY_GRACE_MS,minutes(10));
 assert.equal(independent([],at(0)),null);assert.equal(independent([undefined,undefined],at(0)),null);
 // The first failure and the wait for its first retry stay quiet, and so does that retry while it is made.
 const first=nextProviderRetry(at(0));
 for(const now of [0,29999,30000,minutes(5)])assert.equal(independent([first],at(now)),null,String(now));
 // The first retry failed too: shown with the start of the recovery, the attempt and the pending retry time.
 const second=nextProviderRetry(at(30000),first);
 assert.deepEqual(second,{attempt:2,at:at(30000),startedAt:at(0),nextRetryAt:at(90000)});
 assert.deepEqual(independent([second],at(30000)),{since:at(0),attempt:2,nextRetryAt:at(90000)});
 assert.deepEqual(independent([second],at(89999)),{since:at(0),attempt:2,nextRetryAt:at(90000)});
 // Its time has passed: the retry is being made or waits for a slot. Still
 // shown, without a time, for as long as one request can stay in flight.
 assert.deepEqual(independent([second],at(90000)),{since:at(0),attempt:2});
 assert.deepEqual(independent([second],at(90000+VISIBLE_RECOVERY_GRACE_MS-1)),{since:at(0),attempt:2});
 // After that nothing has tried or succeeded since: an idle memoir shows no old recovery.
 assert.equal(independent([second],at(90000+VISIBLE_RECOVERY_GRACE_MS)),null);
 assert.equal(independent([second],at(90000+minutes(11))),null);assert.equal(independent([second],at(minutes(600))),null);
 // The last retry of a window is scheduled at the window's end. It is still
 // shown while it is in flight there, though the window is over.
 const last=nextProviderRetry(at(minutes(27.5)),{...second,attempt:8,at:at(minutes(22.5)),nextRetryAt:at(minutes(27.5))});
 assert.equal(last.nextRetryAt,at(PROVIDER_RECOVERY_MS));assert.equal(retryExhausted(last,at(PROVIDER_RECOVERY_MS)),true);
 assert.deepEqual(independent([last],at(PROVIDER_RECOVERY_MS-1)),{since:at(0),attempt:9,nextRetryAt:at(PROVIDER_RECOVERY_MS)});
 assert.deepEqual(independent([last],at(PROVIDER_RECOVERY_MS)),{since:at(0),attempt:9});
 assert.deepEqual(independent([last],at(PROVIDER_RECOVERY_MS+minutes(9))),{since:at(0),attempt:9});
 assert.equal(independent([last],at(PROVIDER_RECOVERY_MS+VISIBLE_RECOVERY_GRACE_MS)),null);
 // A catalog recovery counts scheduled waits only, so it can be under way long
 // after thirty elapsed minutes: forty minutes after its start, a retry time one minute ago.
 const catalog:ProviderRetry={attempt:4,at:at(minutes(35)),startedAt:at(0),nextRetryAt:at(minutes(39)),catalogWaitMs:minutes(3.5)};
 assert.deepEqual(independent([catalog],at(minutes(38))),{since:at(0),attempt:4,nextRetryAt:at(minutes(39))});
 assert.deepEqual(independent([catalog],at(minutes(40))),{since:at(0),attempt:4});
 assert.equal(independent([catalog],at(minutes(50))),null);
 // So can a recovery that slept: the window plays no part, only the last retry time.
 const slept:ProviderRetry={...second,at:at(minutes(480)),nextRetryAt:at(minutes(481)),suspendedMs:minutes(479)};
 assert.deepEqual(independent([slept],at(minutes(482))),{since:at(0),attempt:2});
 // A record without `startedAt` began at its own failure.
 assert.deepEqual(independent([{attempt:2,at:at(5000),nextRetryAt:at(65000)}],at(6000)),{since:at(5000),attempt:2,nextRetryAt:at(65000)});
 // Several recoveries are one entry: the earliest start, the highest attempt
 // and the earliest retry time still ahead. Quiet and stale records add nothing.
 const o1=nextProviderRetry(at(10000)),o2=nextProviderRetry(at(40000),o1),o3=nextProviderRetry(at(100000),o2);
 assert.deepEqual(o3,{attempt:3,at:at(100000),startedAt:at(10000),nextRetryAt:at(220000)});
 const earlier:ProviderRetry={attempt:1,at:at(-minutes(1)),startedAt:at(-minutes(1)),nextRetryAt:at(-30000)};
 const stale:ProviderRetry={attempt:7,at:at(-minutes(60)),startedAt:at(-minutes(80)),nextRetryAt:at(-minutes(11))};
 assert.deepEqual(independent([undefined,o2,earlier,second,stale,o1],at(50000)),{since:at(0),attempt:2,nextRetryAt:at(90000)});
 assert.deepEqual(independent([o3,second],at(110000)),{since:at(0),attempt:3,nextRetryAt:at(220000)});
 assert.deepEqual(independent([second,o3],at(220000)),{since:at(0),attempt:3});
 // The older recovery has gone stale; the younger one is still under way.
 assert.deepEqual(independent([second,o3],at(90000+VISIBLE_RECOVERY_GRACE_MS)),{since:at(10000),attempt:3});
 assert.equal(independent([second,o3],at(220000+VISIBLE_RECOVERY_GRACE_MS)),null);
});

test('an observed socket interruption retries only an open nonterminal Responses call',()=>{
 const message={...failure(),errorMessage:'terminated'};
 const open=[{type:'http_response' as const,status:200},{type:'stream_open' as const}];
 const interrupted=[...open,{type:'stream_interrupted' as const,code:'UND_ERR_SOCKET'}];
 assert.equal(temporaryProviderFailure(message,open),false);
 assert.equal(temporaryProviderFailure(message,interrupted),true);
 assert.equal(temporaryProviderFailure({...message,stopReason:'aborted'},interrupted),false);
 assert.equal(temporaryProviderFailure({...message,errorMessage:'Permission denied'},interrupted),false);
 assert.equal(temporaryProviderFailure(message,[...interrupted,{type:'terminal',event:'error',usagePresent:false}]),false);
});

test('transient classification depends on failure evidence rather than generated content',()=>{
 const facts=[{type:'http_response' as const,status:200},{type:'stream_open' as const}];
 for(const content of [[],[{type:'text' as const,text:'Partial output'}],[{type:'toolCall' as const,id:'partial',name:'draft_write',arguments:{markdown:'Unexecuted'}}]]){
  for(const errorMessage of ['Our servers are currently overloaded. Please try again later.','Service unavailable.',generic])
   assert.equal(temporaryProviderFailure({...failure(),content,errorMessage},facts),true);
  for(const status of temporaryStatuses){
   const transport=[{type:'http_response' as const,status}];
   assert.equal(temporaryProviderFailure({...failure(),content,errorMessage:'Fictional transient failure'},transport),true);
   for(const errorMessage of ['Billing hard limit reached.','Invalid API key','insufficient_quota','Permission denied'])
    assert.equal(temporaryProviderFailure({...failure(),content,errorMessage},transport),false);
  }
 }
});

test('prematurely ended Responses streams retry only without terminal events and with settled allocation',async()=>{
 for(const content of [[],[{type:'text' as const,text:'Partial output'}],[{type:'toolCall' as const,id:'partial',name:'read',arguments:{}}]]){
 const message={...failure(),content,errorMessage:'OpenAI Responses stream ended before a terminal response event'};
 const facts=[{type:'http_response' as const,status:200},{type:'stream_open' as const}];
 assert.equal(temporaryProviderFailure(message,facts),true);
 for(const absent of [[],facts.slice(0,1),facts.slice(1)])assert.equal(temporaryProviderFailure(message,absent),false);
 for(const event of ['response.completed','response.incomplete','response.failed','error'] as const)
  assert.equal(temporaryProviderFailure(message,[...facts,{type:'terminal',event,usagePresent:false,errorCode:null}]),false);
 for(const changed of [{...message,stopReason:'aborted'}, {...message,api:'anthropic-messages'},
  {...message,errorMessage:'Unexpected EOF'}, {...message,errorMessage:message.errorMessage+' insufficient_quota'},
  {...message,errorMessage:'Invalid API key'}, {...message,errorMessage:'Permission denied'}])
  assert.equal(temporaryProviderFailure(changed as AssistantMessage,facts),false);
 for(const subscription of [true,false]){
  const {e,m}=setup();try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional interrupted stream.'},'launch').task;
   const stream:InferenceStream=(_m,_c,_o,observe)=>{
    if(subscription)observe?.({type:'subscription_route'});
    for(const fact of facts)observe?.(fact);
    const s=createAssistantMessageEventStream();s.push({type:'error',reason:'error',error:message});return s;
   };
   const result=await runWorker(e,task,{...options,stream});const retained=e.store.get(result.run)!;
   assert.equal(result.state,'paused');
   assert.equal(!!retained.data.providerRetry,subscription);
   assert.equal(e.store.get(task)!.data.processingPause.next,subscription?'automatic_retry':'administrator_review');
   assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='tool_result'").get(task)!.n,0);
  }finally{e.close();}
 }
 }
});

test('durable same-run retry waits across restart, backs off shared resource, retains context and reports recovery',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const f=setup();let e=f.e,supervisor:Dispatcher|undefined;
 try{
  const task=fixtureScribe(e,f.m.memoir,{assignment:'Fictional temporary failure.'},'launch').task;
  let calls=0;
  const stream:InferenceStream=(...args)=>{calls++;return overloaded(...args);};
  const first=await runWorker(e,task,{...options,stream});const run=first.run,session=e.store.get(run)!.data.session;
  assert.equal(first.state,'paused');assert.equal(calls,1);assert.equal(e.store.get(run)!.data.providerRetry.attempt,1);
  assert.equal(e.store.list('usage',{state:'unknown'}).length,0);
  assert.throws(()=>e.funding.beforeCall(task),{code:'resource_pause'});
  const other=fixtureScribe(e,f.m.memoir,{assignment:'Another fictional worker.'},'other').task;
  assert.throws(()=>e.funding.checkTaskResources(other),{code:'resource_pause'});
  const monitor=accountMonitor(e,f.a.token,{view:'open'}) as any;
  assert.equal(monitor.processingHealth.state,'no_recorded_problem');assert.equal(monitor.processingHealth.processor,'unobserved');assert.equal(monitor.processingHealth.recovery,undefined);
  assert.equal(monitor.workers.find((w:any)=>w.id===task).processing,null);
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);for(const memoir of [f.m.memoir,f.m.editor])e.configureInternalExecution(memoir,'simulation');
  // The other pending scribe exists only to show the shared resource back-off;
  // this test follows the paused run, so launched tasks wait.
  supervisor=dispatcher(e,undefined,(task,run)=>runWorker(e,task,{...options,stream,resumeRun:run}),(_r,error)=>{throw error;},{scheduler:holding('task')});
  await supervisor.reconcile();await supervisor.idle();
  for(let i=0;i<5;i++){e.notifyResourceChange();await supervisor.idle();}
  t.mock.timers.tick(29999);await supervisor.idle();assert.equal(calls,1);
  t.mock.timers.tick(1);await supervisor.idle();assert.equal(calls,2);
  assert.equal(e.store.get(run)!.data.providerRetry.attempt,2);
  assert.equal(e.store.get(run)!.data.providerRetry.nextRetryAt,'2026-01-01T00:01:30.000Z');
  // The first retry failed too: from now on the monitor reports the recovery, once, for the run and its
  // shared resource, beside a state and problems that stay as they were. An overload the provider did
  // answer is reported like an unanswered request.
  const recovering=(accountMonitor(e,f.a.token,{view:'open'}) as any).processingHealth;
  assert.equal(recovering.state,'no_recorded_problem');assert.deepEqual(recovering.problems,[]);
  assert.deepEqual(recovering.recovery,{since:'2026-01-01T00:00:00.000Z',attempt:2,nextRetryAt:'2026-01-01T00:01:30.000Z'});
  const sent=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq").all(task).map(ev=>modelInputEvent(e.store.db,{...ev,data:JSON.parse(String(ev.data))} as any).messages);
  assert.equal(sent.length,2);assert.deepEqual(sent[1]!.slice(0,sent[0]!.length),sent[0],'the retry continues the same conversation');
  supervisor.dispose();supervisor=undefined;
  t.mock.timers.tick(60000);assert.equal(calls,2);
  let seen=0;
  const success:InferenceStream=(_m,context)=>{
   seen++;assert.ok(context.messages.some(m=>m.role==='user'&&JSON.stringify(m).includes('inference_continuation')));
   // Preserve the settled success turn, then pause without a second inference.
   e.pauseProcessing();const message={...failure(),stopReason:'toolUse' as const,errorMessage:undefined,content:[{type:'toolCall' as const,id:'read-once',name:'read',arguments:{page:'sys_index'}}]};
   const s=createAssistantMessageEventStream();s.push({type:'done',reason:'toolUse',message});return s;
  };
  supervisor=dispatcher(e,undefined,(task,run)=>runWorker(e,task,{...options,stream:success,resumeRun:run}),(_r,error)=>{throw error;},{scheduler:holding('task')});
  await supervisor.reconcile();await supervisor.idle();assert.equal(seen,1);
  assert.equal(e.store.get(run)!.data.session,session);assert.equal(e.store.get(run)!.data.providerRetry,undefined);
  assert.equal(e.store.get(task)!.data.processingPause,undefined);assert.equal(e.resource('simulation')!.data.providerRetry,undefined);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='tool_result'").get(task)!.n,1);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='inference_failure'").get(task)!.n,2);
 }finally{supervisor?.dispose();e.close();}
});

test('unknown allocation and non-temporary errors remain manual attention',async()=>{
 for(const unknown of [false,true]){
  const {e,m}=setup();try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional refusal.'},'launch').task;
   const stream:InferenceStream=(_m,_c,_o,observe)=>{
    observe?.({type:'stream_open'});if(!unknown)observe?.({type:'subscription_route'});
    const message=failure();if(!unknown)message.errorMessage='Invalid API key';
    const s=createAssistantMessageEventStream();s.push({type:'error',reason:'error',error:message});return s;
   };
   const result=await runWorker(e,task,{...options,stream});assert.equal(e.store.get(result.run)!.data.providerRetry,undefined);
   assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
   let resumed=0;const supervisor=dispatcher(e,undefined,async()=>{resumed++;},()=>{});
   await supervisor.reconcile();await supervisor.idle();supervisor.dispose();assert.equal(resumed,0);
  }finally{e.close();}
 }
});

test('a slow retry occupies one attempt and schedules its next delay only after failure settles',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const {e,m}=setup();let supervisor:Dispatcher|undefined,release!:()=>void;
 try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional slow provider.'},'launch').task;
  await runWorker(e,task,{...options,stream:overloaded});let calls=0;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const stream:InferenceStream=async(...args)=>{calls++;await held;return overloaded(...args);};
  supervisor=dispatcher(e,undefined,(task,run)=>runWorker(e,task,{...options,stream,resumeRun:run}),(_r,error)=>{throw error;});
  await supervisor.reconcile();t.mock.timers.tick(30000);
  await turns(()=>calls>0);assert.equal(calls,1);
  for(let i=0;i<5;i++){t.mock.timers.tick(300000);e.notifyResourceChange();await supervisor.reconcile();}
  assert.equal(calls,1);release();await supervisor.idle();
  const retry=e.resource('simulation')!.data.providerRetry;
  assert.equal(retry.attempt,2);assert.equal(Date.parse(retry.nextRetryAt)-Date.now(),60000);
  e.setResource('simulation',true);assert.deepEqual(e.resource('simulation')!.data.providerRetry,retry);
  assert.throws(()=>e.funding.beforeCall(task),{code:'resource_pause'});
  e.setResource('simulation',false);await supervisor.reconcile();
  t.mock.timers.tick(60000);await supervisor.idle();assert.equal(calls,1);
  const reads=e.store.reads;t.mock.timers.tick(3000000);await supervisor.idle();
  assert.equal(e.store.reads,reads);assert.equal(calls,1);
 }finally{release?.();supervisor?.dispose();await supervisor?.idle();e.close();}
});

test('retained run deadline wakes even if another successful worker cleared shared backoff',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const {e,m}=setup();let supervisor:Dispatcher|undefined;
 try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional concurrent recovery.'},'launch').task;
  const result=await runWorker(e,task,{...options,stream:overloaded});
  const resource=e.resource('simulation')!;delete resource.data.providerRetry;e.resources.put(resource);
  let resumes=0;
  supervisor=dispatcher(e,undefined,async(task,run)=>{resumes++;e.pauseProcessing();return runWorker(e,task,{...options,stream:overloaded,resumeRun:run});},(_r,error)=>{throw error;});
  await supervisor.reconcile();await supervisor.idle();assert.equal(resumes,0);
  t.mock.timers.tick(30000);await supervisor.idle();assert.equal(resumes,1);assert.equal(e.store.get(result.run)!.data.session,e.store.get(task)!.data.activeSession);
 }finally{supervisor?.dispose();e.close();}
});

for(const first of ['older','fresh','catalog'])test(`overlapping overloads keep the longer shared wait across restart (${first} fails first)`,async t=>{
 const start=Date.parse('2026-01-01T00:00:00Z');
 t.mock.timers.enable({apis:['Date'],now:start});
 const f=setup();let e=f.e;
 let release!:()=>void,slow:ReturnType<typeof runWorker>|undefined;
 const held=new Promise<void>(resolve=>{release=resolve;});
 try{
  const launch=(name:string)=>fixtureScribe(e,f.m.memoir,{assignment:'Fictional '+name},name).task;
  const older=launch('older'),fresh=launch('fresh');
  const catalog=()=>{
   const config=parseRuntimeConfig({version:1,connections:{fictional:{adapter:'api-key',provider:'simulation',credentialRef:'fictional'}},
    workloads:Object.fromEntries(['scribe','editor','system-test'].map(role=>[role,{connection:'fictional',model:model.id,thinkingLevel:'medium'}]))});
   const connections=new Map([['fictional',{resolve:async()=>{throw new CatalogUnavailable(503);}}]]);
   return assert.rejects(runConfiguredWorker(e,older,config,connections,()=>{throw Error('unexpected admission');}),{code:'resource_pause'});
  };
  const fail=(task:string,resumeRun?:string,stream=overloaded)=>runWorker(e,task,{...options,callAllocationBound:1,stream,resumeRun});
  let oldRun:string|undefined;
  if(first==='catalog')await catalog();else oldRun=(await fail(older)).run;
  t.mock.timers.tick(30000);
  // Admit both before either fails. The older request backs off for a minute,
  // the fresh one for thirty seconds, regardless of the order of arrival.
  const last=first==='fresh'?older:fresh;
  let admitted=false;
  slow=fail(last,last===older?oldRun:undefined,async(...args)=>{admitted=true;await held;return overloaded(...args);});
  await turns(()=>admitted);assert.ok(admitted);
  if(first==='catalog')await catalog();else await fail(first==='fresh'?fresh:older,first==='fresh'?undefined:oldRun);
  t.mock.timers.tick(500);release();assert.equal((await slow).state,'paused');
  const longer=start+(first==='fresh'?90500:90000),shorter=start+(first==='fresh'?60000:60500);
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);
  for(const memoir of [f.m.memoir,f.m.editor])e.configureInternalExecution(memoir,'simulation');
  const shared=e.resource('simulation')!.data.providerRetry;
  assert.equal(Date.parse(shared.nextRetryAt),longer);assert.equal(shared.attempt,2);
  assert.equal(Date.parse(shared.startedAt),start);
  const freshRun=e.store.list('runner',{parent:fresh})[0]!;
  assert.equal(Date.parse(freshRun.data.providerRetry.nextRetryAt),shorter);
  assert.equal(freshRun.data.providerBackoff.attempt,1);
  assert.equal(e.store.list('usage',{state:'unknown'}).length,0);
  assert.equal(e.store.list('usage').length,first==='catalog'?1:3);
  t.mock.timers.tick(shorter-Date.now());
  assert.throws(()=>e.funding.checkProviderResource(fresh),{code:'resource_pause'});
  assert.equal(e.work.pending([f.m.memoir],[]).wake,shared.nextRetryAt);
  t.mock.timers.tick(longer-Date.now());
  assert.doesNotThrow(()=>e.funding.checkProviderResource(fresh));
  const behind=e.work.pending([f.m.memoir],[]).pending.filter(w=>w.order===Number.MAX_SAFE_INTEGER);
  assert.deepEqual(behind.map(w=>w.task),[last],'the last failed inference still yields to other work');
  if(first==='catalog'){
   assert.equal(shared.catalogWaitMs,30000);
   await catalog();
   assert.equal(e.resource('simulation')!.data.providerRetry.catalogWaitMs,90000);
  }
 }finally{release();try{await slow;}finally{e.close();}}
});

test('late concurrent success cannot clear a newer resource backoff or dispatch another call',async()=>{
 const {e,m}=setup();let release!:()=>void;
 try{
  const a=fixtureScribe(e,m.memoir,{assignment:'Fictional slow success.'},'a').task;
  const b=fixtureScribe(e,m.memoir,{assignment:'Fictional overload.'},'b').task;
  const held=new Promise<void>(resolve=>{release=resolve;});let calls=0;
  const success:InferenceStream=async()=>{
   calls++;await held;
   const message={...failure(),stopReason:'toolUse' as const,errorMessage:undefined,content:[{type:'toolCall' as const,id:'read-late',name:'read',arguments:{page:'sys_index'}}],usage:{...failure().usage,input:100,totalTokens:100}};
   const s=createAssistantMessageEventStream();s.push({type:'done',reason:'toolUse',message});return s;
  };
  const slow=runWorker(e,a,{...options,callAllocationBound:1,stream:success});
  await turns(()=>calls>0);assert.equal(calls,1);
  const failed=await runWorker(e,b,{...options,callAllocationBound:1,stream:overloaded});
  const retry=structuredClone(e.resource('simulation')!.data.providerRetry);assert.equal(failed.state,'paused');
  release();const late=await slow;
  assert.equal(late.state,'paused',JSON.stringify(e.store.list('incident')));assert.equal(calls,1);assert.deepEqual(e.resource('simulation')!.data.providerRetry,retry);
  assert.equal(e.store.list('usage',{state:'unknown'}).length,0);assert.throws(()=>e.funding.beforeCall(a),{code:'resource_pause'});
 }finally{release?.();e.close();}
});

// Fictional reconstruction of OpenAI's generic mid-stream server error (#374)
// through the pinned Pi/OpenAI adapter: HTTP 200, opened stream, then a failure.
const generic='An error occurred while processing your request. You can retry your request, or contact us through our help center at help.openai.com if the error persists. Please include the request ID req_fictional in your message.';
// Subscription-side transient access check observed on the hosted server (#656).
const accessCheck='Unable to verify model access right now. Please retry.';
const sse=(data:any)=>`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
const created={type:'response.created',response:{id:'resp_fictional'}};
const delta={type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_1',role:'assistant',content:[]}};
const textDelta=[delta,{type:'response.content_part.added',output_index:0,content_index:0,part:{type:'output_text',text:''}},{type:'response.output_text.delta',output_index:0,content_index:0,delta:'Partial'}];
const streams:Record<string,{events:any[];retry:boolean}>={
 namedErrorEvent:{events:[created,{type:'error',code:null,message:generic,param:null,sequence_number:1}],retry:true},
 nestedErrorEvent:{events:[created,{type:'error',error:{type:'server_error',code:null,message:generic,param:null},sequence_number:1}],retry:true},
 failedServerError:{events:[created,{type:'response.failed',response:{id:'resp_fictional',status:'failed',error:{code:'server_error',message:'Fictional failure text.'},usage:null}}],retry:true},
 failedQuota:{events:[created,{type:'response.failed',response:{id:'resp_fictional',status:'failed',error:{code:'insufficient_quota',message:'You exceeded your current quota.'},usage:null}}],retry:false},
 failedServerErrorReportedUsage:{events:[created,{type:'response.failed',response:{id:'resp_fictional',status:'failed',error:{code:'server_error',message:'Fictional failure text.'},usage:{input_tokens:10,output_tokens:5,total_tokens:15}}}],retry:false},
 failedServerErrorQuotaText:{events:[created,{type:'response.failed',response:{id:'resp_fictional',status:'failed',error:{code:'server_error',message:'Billing hard limit reached.'},usage:null}}],retry:false},
 failedOtherCode:{events:[created,{type:'response.failed',response:{id:'resp_fictional',status:'failed',error:{code:'invalid_prompt',message:generic},usage:null}}],retry:false},
 errorEventPermission:{events:[created,{type:'error',code:null,message:'You do not have permission to use this model.',param:null,sequence_number:1}],retry:false},
 genericAfterPartialText:{events:[created,...textDelta,{type:'error',code:null,message:generic,param:null,sequence_number:5}],retry:true},
 accessCheckErrorEvent:{events:[created,{type:'error',code:null,message:accessCheck,param:null,sequence_number:1}],retry:true},
 accessCheckDenied:{events:[created,{type:'error',code:null,message:'Unable to verify model access. You do not have access to this model.',param:null,sequence_number:1}],retry:false},
};
test('generic Responses server error retries through the pinned adapter; quota and permission stay held',async()=>{
 const models=createModels();models.setProvider(openaiProvider());const real=models.getModel('openai','gpt-5.5')!;
 const inference=await chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:real.id,name:real.name}]}).resolve(real.id);
 for(const [scenarioName,scenario] of Object.entries(streams))for(const [contentName,partial] of Object.entries({empty:[],text:textDelta,tool:[{type:'response.output_item.added',output_index:0,item:{type:'function_call',id:'fc_partial',call_id:'partial',name:'draft_write',arguments:'{"markdown":"Unexecuted"}'}}]})){
  const name=`${scenarioName}/${contentName}`,events=[scenario.events[0],...partial,...scenario.events.slice(1)];
  const {e,m}=setup();try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional generic provider failure.'},'launch').task;
   const stream:InferenceStream=(sm,c,o,observe)=>inference.stream(sm,c,{...o,fetch:async()=>new Response(events.map(sse).join(''),{headers:{'content-type':'text/event-stream'}})},observe);
   const result=await runWorker(e,task,{...options,model:real,stream});const run=e.store.get(result.run)!;
   const unknown=['failedOtherCode','accessCheckDenied'].includes(scenarioName);
   assert.equal(result.state,unknown?'fault':'paused',name);
   assert.equal(!!run.data.providerRetry,scenario.retry,name);
   assert.equal(e.store.get(task)!.data.processingPause?.next,unknown?undefined:scenario.retry?'automatic_retry':'administrator_review',name);
   assert.equal(e.store.get(`usage:${task}:${result.run}:1`)!.data.amount,scenarioName==='failedServerErrorReportedUsage'?null:0,name);
   assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='tool_result'").get(task)!.n,0,name);
   // Retained facts carry a short code at most, never the provider's message.
   assert.ok(!JSON.stringify(run.data.inferenceFailure.facts).includes('occurred'),name);
  }finally{e.close();}
 }
});

test('generic server-error classification needs its structured or adapter-specific evidence',()=>{
 const message={...failure(),errorMessage:generic};
 const facts=[{type:'http_response' as const,status:200},{type:'stream_open' as const}];
 assert.equal(temporaryProviderFailure(message,facts),true);
 for(const absent of [[],facts.slice(0,1),facts.slice(1),[...facts,{type:'terminal' as const,event:'error' as const,usagePresent:false,errorCode:null}]])
  assert.equal(temporaryProviderFailure(message,absent),false);
 for(const changed of [{...message,api:'anthropic-messages'},{...message,errorMessage:`Prefix ${generic}`},{...message,errorMessage:'An error occurred while processing your request.'},
  {...message,errorMessage:`${generic} insufficient_quota`}])
  assert.equal(temporaryProviderFailure(changed as AssistantMessage,facts),false);
 const failed={...failure(),errorMessage:'server_error: Fictional failure text.'};
 const terminal=(errorCode:string|null)=>[...facts,{type:'terminal' as const,event:'response.failed' as const,usagePresent:false,errorCode}];
 assert.equal(temporaryProviderFailure(failed,terminal('server_error')),true);
 assert.equal(temporaryProviderFailure({...failed,content:[{type:'toolCall',id:'partial',name:'read',arguments:{}}]},terminal('server_error')),true);
 for(const code of [null,'invalid_prompt','rate_limit_exceeded'])assert.equal(temporaryProviderFailure(failed,terminal(code)),false);
 assert.equal(temporaryProviderFailure(failed,terminal('server_error').slice(1)),false);
});


test('subscription access-check retry needs its exact message after an opened stream without a terminal event',()=>{
 const message={...failure(),errorMessage:accessCheck};
 const facts=[{type:'subscription_route' as const},{type:'transport_invoked' as const},{type:'http_response' as const,status:200},{type:'stream_open' as const}];
 assert.equal(temporaryProviderFailure(message,facts),true);
 assert.equal(temporaryProviderFailure({...message,content:[{type:'text',text:'Partial output'}]},facts),true);
 for(const absent of [[],facts.slice(0,3),facts.filter(f=>f.type!=='http_response'),[...facts,{type:'terminal' as const,event:'error' as const,usagePresent:false,errorCode:null}]])
  assert.equal(temporaryProviderFailure(message,absent),false);
 for(const changed of [{...message,stopReason:'aborted'},{...message,api:'anthropic-messages'},{...message,errorMessage:'Unable to verify model access.'},
  {...message,errorMessage:`${accessCheck} Invalid authentication credentials.`},{...message,errorMessage:`${accessCheck} insufficient_quota`},
  {...message,errorMessage:`Prefix ${accessCheck}`},{...message,errorMessage:'Unable to verify model access right now. Model not found.'}])
  assert.equal(temporaryProviderFailure(changed as AssistantMessage,facts),false);
});

// The real pinned parser can retain a proposed call even though its response
// never finished. Exercise Durable and the provider payload, not just a mock
// AssistantMessage, so incomplete calls cannot turn into effects on restart.
test('unterminated Responses tool call retries intact without dispatch or orphaned provider output',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const models=createModels();models.setProvider(openaiProvider());const real=models.getModel('openai','gpt-5.5')!;
 const inference=await chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:real.id,name:real.name}]}).resolve(real.id);
 const f=setup();let e=f.e;
 try{
  const task=fixtureScribe(e,f.m.memoir,{assignment:'Retain fictional reading across an interrupted proposal.'},'launch').task;
  const item=(id:string,page:string)=>({type:'function_call',id:`fc_${id}`,call_id:id,name:'read',arguments:JSON.stringify({page}),status:'completed'});
  const complete=(id:string,page:string)=>[created,{type:'response.output_item.added',output_index:0,item:item(id,page)},
   {type:'response.output_item.done',output_index:0,item:item(id,page)},
   {type:'response.completed',response:{id:'resp_fictional',status:'completed',output:[item(id,page)],usage:{input_tokens:100,output_tokens:20,total_tokens:120}}}];
  const partial=[created,{type:'response.output_item.added',output_index:0,item:{...item('partial','sys_testing'),arguments:'',status:'in_progress'}},
   {type:'response.function_call_arguments.delta',output_index:0,delta:'{"page":"sys_testing"'}];
  let calls=0;const payloads:any[]=[];
  const stream:InferenceStream=(sm,c,o,observe)=>inference.stream(sm,c,{...o,fetch:async(_url,init)=>{
   payloads.push(JSON.parse(String(init?.body)));calls++;
   if(calls===3)e.pauseProcessing();
   return new Response((calls===1?complete('prior','sys_index'):calls===2?partial:complete('after','sys_memory')).map(sse).join(''),{headers:{'content-type':'text/event-stream'}});
  }},observe);
  const first=await runWorker(e,task,{...options,model:real,stream});
  assert.equal(first.state,'paused');assert.equal(calls,2);
  const run=e.store.get(first.run)!,session=run.data.session;
  const events=(type:string)=>e.store.db.prepare('SELECT data FROM events WHERE subject=? AND type=? ORDER BY seq').all(task,type).map(ev=>JSON.parse(String(ev.data)));
  const priorResults=events('tool_result');assert.equal(priorResults.length,1);
  const failed=events('model_message').at(-1);
  assert.equal(failed.errorMessage,'OpenAI Responses stream ended before a terminal response event');
  assert.equal(failed.stopReason,'error');assert.equal(failed.content[0].type,'toolCall');
  assert.equal(failed.content[0].id,'partial|fc_partial');
  assert.equal(run.data.inferenceAttention.toolDispatches,0);
  assert.ok(run.data.providerRetry,'partial proposals must qualify for delayed retry');
  assert.equal(e.store.get(`usage:${task}:${first.run}:2`)!.data.amount,0);
  e.close();e=openUnitEngine(f.directory);attachFixtureResources(e,f.hostPath);for(const memoir of [f.m.memoir,f.m.editor])e.configureInternalExecution(memoir,'simulation');
  t.mock.timers.tick(30000);
  const resumed=await runWorker(e,task,{...options,model:real,stream,resumeRun:first.run});
  assert.equal(resumed.state,'paused');assert.equal(calls,3);
  assert.equal(e.store.get(first.run)!.data.session,session);
  assert.equal(events('tool_result').length,2,'only prior and new complete calls execute');
  assert.deepEqual(events('tool_result')[0],priorResults[0],'prior effect is preserved, not replayed');
  assert.equal(events('inference_failure').length,1,'failure evidence remains');
  assert.deepEqual(events('model_message')[1],failed,'partial proposal stays in raw evidence');
  assert.deepEqual(payloads[2].input.slice(0,payloads[1].input.length),payloads[1].input,'prior complete input survives restart');
  assert.ok(JSON.stringify(payloads[2].input).includes('inference_continuation'));
  assert.ok(!JSON.stringify(payloads[2].input).includes('partial'),'failed call and synthesized missing result must not reach provider');
 }finally{e.close();}
});

test('a Cloudflare 520 in front of the provider retries like any gateway failure',()=>{
 // Shape of the failure that held a reorganization on October 25, 2026.
 const errorMessage='OpenAI API error (520): 520 {"title":"Error 520: Web server is returning an unknown error","error_name":"unknown_origin_error","retryable":true,"retry_after":60,"owner_action_required":true,"what_you_should_do":"**Wait and retry.** If the error persists, the website operator should check the origin server error logs and submit them to Cloudflare support.","zone":"api.openai.com","cloudflare_error":true}';
 const facts=[{type:'subscription_route' as const},{type:'transport_invoked' as const},{type:'http_response' as const,status:520,retryAfter:true as const}];
 assert.equal(temporaryProviderFailure({...failure(),errorMessage},facts),true);
 assert.equal(temporaryProviderFailure({...failure(),errorMessage:errorMessage+' insufficient_quota'},facts),false);
});

/** A fictional per-minute rate limit that mentions quota without saying it is exhausted. */
const rateLimit='Rate limit reached for requests per min. Please try again in 2s. Your quota and limits are listed in account settings.';
test('a rate limit mentioning quota in passing retries on model calls and catalog reads; an exhausted quota holds',async t=>{
 const facts=[{type:'http_response' as const,status:429}];
 assert.equal(temporaryProviderFailure({...failure(),errorMessage:rateLimit},facts),true);
 for(const errorMessage of ['insufficient_quota','You exceeded your current quota.','Quota exceeded.'])
  assert.equal(temporaryProviderFailure({...failure(),errorMessage},facts),false,errorMessage);
 const directory=mkdtempSync(join(tmpdir(),'memoir-rate-limit-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeProtected(join(directory,'profile.json'),{scopes:['chatgpt.tokens.use.direct'],expires:Date.now()+3600000,accessToken:'fictional'});
 for(const [body,temporary] of [[rateLimit,true],['insufficient_quota',false]] as const){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status:429}));
  assert.equal(await listModels(directory).then(()=>false,(e:unknown)=>e instanceof CatalogUnavailable),temporary,body);mock.mock.restore();
 }
});

test('model calls, catalog reads and token refresh classify every status and diagnosis alike',async t=>{
 assert.deepEqual([...TEMPORARY_HTTP_STATUSES].sort((a,b)=>a-b),temporaryStatuses);
 const directory=mkdtempSync(join(tmpdir(),'memoir-classification-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const profile=(expires:number)=>writeProtected(join(directory,'profile.json'),{client:'fixture',subject:'fixture',scopes:['chatgpt.tokens.use.direct'],expires,accessToken:'fictional',refreshToken:'fictional'});
 const bodies=['Fictional transient failure','Cloudflare origin error','quota','authentication failed',rateLimit,'insufficient_quota','Invalid API key','Permission denied'];
 for(const status of [...temporaryStatuses,400,401,403,404,409,501,505,525,526,530]){
  for(const body of bodies){
   const model=temporaryProviderFailure({...failure(),errorMessage:body},[{type:'http_response',status}]);
   assert.equal(model,temporaryStatuses.includes(status)&&!/insufficient_quota|invalid api key|permission/i.test(body),`${status} ${body}`);
   profile(Date.now()+3600000);
   let mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status}));
   const catalog=await listModels(directory).then(()=>false,(e:unknown)=>e instanceof CatalogUnavailable);mock.mock.restore();
   assert.equal(catalog,model,`catalog ${status} ${body}`);
   // Refresh reads only the status: an identity origin's error body is never classified.
   profile(0);mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status}));
   const refresh=await accessToken(directory).then(()=>false,(e:unknown)=>e instanceof AuthUnavailable);mock.mock.restore();
   assert.equal(refresh,temporaryStatuses.includes(status),`refresh ${status} ${body}`);
  }
 }
});

test('the identity service concurrency limit uses bounded shared backoff; ordinary access failures still hold',()=>{
 const facts:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'},{type:'http_response',status:401}];
 const envelope={type:'authentication_error',code:null,param:null,message:'authentication failed (status=503): '+JSON.stringify({error:'Too many concurrent requests'})};
 const msg={...failure(),errorMessage:'OpenAI API error (401): '+JSON.stringify(envelope)};
 assert.equal(temporaryProviderFailure(msg,facts),true);
 assert.equal(overloadSignal(msg,facts),true);
 for(const error of [{...envelope,code:'invalid_token'},{...envelope,message:'authentication failed'},
   {...envelope,message:envelope.message.replace('503','403')},{...envelope,message:envelope.message.replace('Too many concurrent requests','Permission denied')}])
   assert.equal(temporaryProviderFailure({...msg,errorMessage:'OpenAI API error (401): '+JSON.stringify(error)},facts),false);
 assert.equal(temporaryProviderFailure(msg,facts.slice(1)),false);
 assert.equal(temporaryProviderFailure(msg,[...facts,{type:'http_response',status:403}]),false);
});
