import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import assert from 'node:assert/strict';
import {createModels,type AssistantMessage} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
import {HostSuspension,SUSPENSION_SETTLE_MS,SUSPENSION_THRESHOLD_MS} from '../src/host-suspension.ts';
import {observedTransport,type AttemptFact,type InferenceStream} from '../src/inference-attempt.ts';
import {nextProviderRetry,retryExhausted,recoveryEnds,temporaryProviderFailure,PROVIDER_RECOVERY_MS,type ProviderRetry} from '../src/provider-retry.ts';
import {setup,runWorker,fixtureScribe,dispatcher,sendReport} from './helpers.ts';

// A suspended host (system sleep, a frozen process) is observed and named, so
// what it interrupts is resent instead of pausing the memoir
// (docs/provider-recovery.md, "A suspended host").
const models=createModels();models.setProvider(openaiProvider());
const model=models.getModel('openai','gpt-5.5')!;
const charge=(m:AssistantMessage)=>['error','aborted'].includes(m.stopReason)?null:1;
const options={model,thinkingLevel:'medium' as const,maxCalls:20,contextCeiling:32000,charge};
async function connection(){
 return chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:model.id,name:model.name}]}).resolve(model.id);
}
const bind=(inference:Awaited<ReturnType<typeof connection>>,fetch:typeof globalThis.fetch,extra:Record<string,unknown>={}):InferenceStream=>(m,c,o,observe)=>inference.stream(m,c,{...o,...extra,fetch},observe);
const minutes=(n:number)=>n*60000;
/** One clock for the engine and the monitor, moved by the test. */
function clock(settleMs?:number){
 let at=Date.parse('2026-01-01T00:00:00.000Z');
 const monitor=new HostSuspension({now:()=>at,tickMs:0,settleMs});
 return {now:()=>new Date(at).toISOString(),ms:()=>at,monitor,
  /** The process runs for `ms`, its heartbeat observing every second. */
  awake(ms:number){for(let left=ms;left>0;left-=1000){at+=Math.min(left,1000);monitor.check();}},
  /** The process does not run for `ms`: nothing observes the time in between. */
  suspend(ms:number){monitor.check();at+=ms;}};
}
const failureFacts=(e:ReturnType<typeof setup>['e'])=>e.store.db.prepare("SELECT json_extract(data,'$.facts') AS facts FROM events WHERE type='inference_failure' ORDER BY seq").all().map(r=>JSON.parse(String(r.facts)).map((f:AttemptFact)=>f.type+('code' in f&&f.code?`:${f.code}`:'')));

test('the monitor records a gap far above one tick, and nothing shorter',()=>{
 const c=clock();
 c.awake(1000);c.suspend(SUSPENSION_THRESHOLD_MS);assert.deepEqual(c.monitor.recorded(),[]);
 assert.equal(c.monitor.settlingUntil(),null);assert.equal(c.monitor.settleRemainingMs(),0);
 const from=c.ms();c.suspend(minutes(16));
 // Asked at wake, before any heartbeat tick: the check is synchronous.
 assert.equal(c.monitor.overlapped(from-5000),true);
 assert.deepEqual(c.monitor.recorded(),[{from,to:from+minutes(16)}]);
 assert.equal(c.monitor.suspendedMs(from-minutes(1),c.ms()),minutes(16));
 assert.equal(c.monitor.suspendedMs(from+minutes(10),c.ms()),minutes(6));
 assert.equal(c.monitor.suspendedMs(0,from),0);
 // Work that began just after the wake is still attributed to it; later work is not.
 const woke=c.ms();
 assert.equal(c.monitor.settlingUntil(),woke+SUSPENSION_SETTLE_MS);
 c.awake(SUSPENSION_SETTLE_MS-1);assert.equal(c.monitor.settleRemainingMs(),1);
 c.awake(1);assert.equal(c.monitor.settleRemainingMs(),0);
 assert.equal(c.monitor.overlapped(woke+SUSPENSION_SETTLE_MS,c.ms()),true);
 assert.equal(c.monitor.overlapped(woke+SUSPENSION_SETTLE_MS+1,c.ms()),false);
 // A two-second wake between two sleeps never settles.
 c.suspend(minutes(16));c.awake(2000);assert.ok(c.monitor.settleRemainingMs()>0);
 c.suspend(minutes(16));assert.equal(c.monitor.settleRemainingMs(),SUSPENSION_SETTLE_MS);
 assert.equal(c.monitor.recorded().length,3);
});

test('the real heartbeat sees no suspension on a running process and stops with its owner',async()=>{
 const seen:unknown[]=[],monitor=new HostSuspension({tickMs:20,thresholdMs:5000,onSuspension:i=>seen.push(i)});
 await new Promise(resolve=>setTimeout(resolve,120));
 assert.deepEqual(monitor.recorded(),[]);assert.deepEqual(seen,[]);monitor.stop();
});

test('the default clock records whole milliseconds, as retained records require',()=>{
 const seen:unknown[]=[],monitor=new HostSuspension({tickMs:0,thresholdMs:50,onSuspension:i=>seen.push(i)});
 const from=monitor.clock(),until=performance.now()+150;
 // The event loop is blocked: to the monitor, the process did not run.
 while(performance.now()<until);
 const ms=monitor.suspendedMs(from,monitor.clock());
 assert.ok(Number.isSafeInteger(ms)&&ms>=140&&ms<5000,String(ms));
 assert.equal(seen.length,1);assert.deepEqual(seen,monitor.recorded());
 // Asked from a recorded wall-clock time, however far the two clocks stand apart.
 assert.equal(monitor.suspendedSince(Date.now()-60000,Date.now()),ms);
 assert.equal(monitor.suspendedSince(Date.now()-60000+86400000,Date.now()+86400000),ms);
 assert.equal(monitor.suspendedSince(Date.now(),Date.now()),0);
 const retry=nextProviderRetry(new Date().toISOString(),nextProviderRetry(new Date(Date.now()-1000).toISOString()),ms);
 assert.ok(Number.isSafeInteger(retry.suspendedMs));
});

test('suspended time does not count against the thirty-minute recovery window; awake time does',()=>{
 const start='2026-01-01T00:00:00.000Z',at=(ms:number)=>new Date(Date.parse(start)+ms).toISOString();
 // A night with the lid closed: every sixteen minutes a short wake, a failed
 // attempt, and sleep again, for eight hours.
 let retry:ProviderRetry=nextProviderRetry(start),time=0;
 assert.equal(retry.suspendedMs,undefined);
 for(let cycle=0;cycle<30;cycle++){
  time+=minutes(16)+3000;
  assert.equal(retryExhausted(retry,at(time),minutes(16)),false,`cycle ${cycle}`);
  retry=nextProviderRetry(at(time),retry,minutes(16));
  assert.ok(Date.parse(retry.nextRetryAt)>Date.parse(retry.at));
 }
 assert.equal(retry.startedAt,start);assert.equal(retry.suspendedMs,30*minutes(16));
 // Awake time spent so far: thirty wakes of three seconds. The window still
 // ends after thirty minutes of it.
 assert.equal(recoveryEnds(retry),Date.parse(start)+PROVIDER_RECOVERY_MS+30*minutes(16));
 assert.equal(retryExhausted(retry,at(time+PROVIDER_RECOVERY_MS-90001)),false);
 assert.equal(retryExhausted(retry,at(time+PROVIDER_RECOVERY_MS-90000)),true);
 // One failure, an eight-hour sleep, one more failure.
 const first=nextProviderRetry(start);
 assert.equal(retryExhausted(first,at(minutes(480)),minutes(479)),false);
 assert.equal(retryExhausted(first,at(minutes(480))),true);
 // The same eight hours with the host awake and nothing observed: exhausted, as before.
 const awake=nextProviderRetry(at(minutes(1)),first);
 assert.deepEqual(awake,{attempt:2,at:at(minutes(1)),startedAt:start,nextRetryAt:at(minutes(2))});
 // The retry time is capped at the end of the extended window, never beyond.
 const late=nextProviderRetry(at(minutes(44)),{...first,attempt:5},minutes(15));
 assert.equal(late.nextRetryAt,at(minutes(45)));
});

test('a suspension makes a failure temporary only after an identity verdict or explicit diagnosis is excluded',()=>{
 const message=(errorMessage:string)=>({stopReason:'error',errorMessage,api:'openai-responses'}) as AssistantMessage;
 const suspended:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'},{type:'host_suspended'}];
 assert.equal(temporaryProviderFailure(message('Connection error.'),suspended),true);
 assert.equal(temporaryProviderFailure(message('terminated'),[...suspended,{type:'http_response',status:200},{type:'stream_open'}]),true);
 assert.equal(temporaryProviderFailure(message('Connection error.'),suspended.slice(0,2)),false);
 assert.equal(temporaryProviderFailure(message('Forbidden'),[...suspended,{type:'http_response',status:403}]),false);
 // Whatever the provider did answer is still its answer, classified as on an awake host.
 assert.equal(temporaryProviderFailure(message('Invalid request.'),[...suspended,{type:'http_response',status:400}]),false);
 assert.equal(temporaryProviderFailure(message('Service unavailable'),[...suspended,{type:'http_response',status:503}]),true);
 assert.equal(temporaryProviderFailure(message('The prompt was refused.'),[...suspended,{type:'http_response',status:200},{type:'stream_open'},{type:'terminal',event:'response.failed',usagePresent:false,errorCode:'invalid_prompt'}]),false);
 // A stopped session is not a failed request.
 assert.equal(temporaryProviderFailure({...message('Request was aborted.'),stopReason:'aborted'},suspended),false);
 assert.equal(temporaryProviderFailure(message('You exceeded your current quota.'),[...suspended,{type:'http_response',status:429}]),false);
 // Since November 30, 2026 a request the provider never answered is temporary
 // on an awake host too: the rejection of fetch decides, without a suspension.
 assert.equal(temporaryProviderFailure(message('Connection error.'),[{type:'transport_invoked'},{type:'transport_rejected',name:'TypeError',code:'EPIPE'}]),true);
 // The suspension still decides for a failure that stays unknown when awake:
 // a response cut after HTTP 200 with an unlisted error, and a failure that
 // left no transport fact at all.
 const answered:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'},{type:'http_response',status:200},{type:'stream_open'}];
 assert.equal(temporaryProviderFailure(message('fetch failed'),answered),false);
 assert.equal(temporaryProviderFailure(message('fetch failed'),[...answered,{type:'host_suspended'}]),true);
 assert.equal(temporaryProviderFailure(message('Connection error.'),[{type:'subscription_route'}]),false);
 assert.equal(temporaryProviderFailure(message('Connection error.'),[{type:'subscription_route'},{type:'host_suspended'}]),true);
});

test('the fetch boundary tells the client deadline from an operator stop and keeps evidence of unlisted rejections',async()=>{
 const observed=async(caller:AbortSignal|undefined,fail:(init:RequestInit|undefined)=>unknown)=>{
  const facts:AttemptFact[]=[];
  const transport=observedTransport({signal:caller,fetch:(async(_input:unknown,init?:RequestInit)=>{throw fail(init);}) as typeof fetch},fact=>facts.push(fact));
  const request=new AbortController();
  await assert.rejects(transport.fetch!('https://provider.invalid/v1/responses',{signal:request.signal,...({abort:()=>request.abort()} as object)} as RequestInit));
  return facts.slice(1);
 };
 const abortError=()=>new DOMException('This operation was aborted','AbortError');
 const aborting=(init:RequestInit|undefined)=>{(init as unknown as {abort:()=>void}).abort();return abortError();};
 // The SDK's deadline aborts the request's own controller; the session did not stop.
 assert.deepEqual(await observed(new AbortController().signal,aborting),[{type:'transport_unavailable',code:'client_deadline'}]);
 assert.deepEqual(await observed(undefined,aborting),[{type:'transport_unavailable',code:'client_deadline'}]);
 // A stopping processor aborts the session's signal: no fact, as before.
 const stopped=new AbortController();stopped.abort();
 assert.deepEqual(await observed(stopped.signal,aborting),[]);
 // An abort nobody's signal explains, and unlisted errors, are evidence only.
 assert.deepEqual(await observed(undefined,abortError),[{type:'transport_rejected',name:'AbortError'}]);
 assert.deepEqual(await observed(undefined,()=>new TypeError('fetch failed',{cause:{code:'EPIPE'}})),[{type:'transport_rejected',name:'TypeError',code:'EPIPE'}]);
 assert.deepEqual(await observed(undefined,()=>Object.assign(new Error('x'),{name:'not an identifier!',code:'also not one'})),[{type:'transport_rejected'}]);
 // A listed code keeps its own fact.
 assert.deepEqual(await observed(undefined,()=>new TypeError('fetch failed',{cause:{code:'ECONNRESET'}})),[{type:'transport_unavailable',code:'ECONNRESET'}]);
});

test('the pinned SDK request deadline schedules recovery and creates no incident',async()=>{
 // A provider that accepts the connection and never answers, reached through
 // the real adapter and SDK with a short deadline: the shape of November 30.
 const sockets=new Set<import('node:net').Socket>();
 const server=createServer(()=>{});server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/responses`;
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional request the provider never answers.'},'launch').task;
  const inference=await connection();
  const result=await runWorker(e,task,{...options,stream:bind(inference,(_input,init)=>fetch(url,init),{timeoutMs:300})});
  assert.equal(result.state,'paused');
  const r=e.store.get(result.run)!;
  assert.deepEqual(failureFacts(e),[['subscription_route','transport_invoked','transport_unavailable:client_deadline']]);
  assert.equal(r.data.inferenceFailure.facts.length,3);
  assert.ok(r.data.providerRetry);assert.equal(e.store.get(task)!.data.processingPause.next,'automatic_retry');
  assert.equal(e.store.list('usage')[0].state,'known');assert.equal(e.store.list('incident').length,0);
  assert.equal(e.tasks.status(task).state,'running');
 }finally{e.close();for(const s of sockets)s.destroy();server.close();}
});

// Since November 30, 2026 a request that got no response at all is resent on an
// awake host too (first shape). The suspension still decides for the shapes
// that stay unknown when awake: a response cut after HTTP 200 with an unlisted
// error, and a failure that reached no fetch and so left no transport fact.
for(const shape of ['EPIPE before any response','EPIPE after HTTP 200','Connection error. after HTTP 200','no transport fact'] as const)
test(`a request in flight across a suspension is resent whatever its failure looked like (${shape})`,async()=>{
 const unanswered=shape==='EPIPE before any response';
 for(const suspended of [true,false]){
  const c=clock(),{e,m}=setup(c.now);try{
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional request cut by sleep.'},'launch').task;
   const inference=await connection();
   const pass=()=>{if(suspended)c.suspend(minutes(16));else c.awake(2000);};
   const cut=(error:Error)=>new Response(new ReadableStream({pull(controller){controller.error(error);}}),{headers:{'content-type':'text/event-stream'}});
   const transport=bind(inference,async()=>{
    pass();
    if(unanswered)throw new TypeError('fetch failed',{cause:{code:'EPIPE'}});
    return cut(shape==='EPIPE after HTTP 200'?new TypeError('fetch failed',{cause:{code:'EPIPE'}}):new Error('Connection error.'));
   });
   // The request is refused while it is built: the adapter reaches no fetch.
   const stream:InferenceStream=shape!=='no transport fact'?transport:(selected,context,o,observe)=>
    transport(selected,context,{...o,onPayload:()=>{pass();throw new Error('Connection error.');}},observe);
   const result=await runWorker(e,task,{...options,suspension:c.monitor,stream});
   const r=e.store.get(result.run)!,facts=failureFacts(e)[0];
   assert.equal(facts.includes('host_suspended'),suspended);
   assert.equal(facts.some((f:string)=>f.startsWith('transport_rejected')),unanswered);
   assert.equal(facts.includes('http_response'),shape.endsWith('after HTTP 200'));
   assert.equal(facts.includes('transport_invoked'),shape!=='no transport fact');
   // Without a suspension only the unanswered request is resent; a failure
   // that is still unknown keeps its alarm.
   assert.equal(!!r.data.providerRetry,suspended||unanswered);assert.equal(e.store.list('incident').length,suspended||unanswered?0:1);
   assert.equal(e.store.list('usage')[0].state,'known');
   if(suspended||unanswered){
    assert.equal(e.store.get(task)!.data.processingPause.next,'automatic_retry');
    assert.equal(r.data.providerRetry.suspendedMs,undefined);assert.equal(r.data.providerRetry.startedAt,c.now());
   }else assert.equal(e.store.get(task)!.state,'fault');
  }finally{e.close();}
 }
});

test('a recovery that spans a night of sleep is not exhausted, and an identity verdict at wake still stops',async()=>{
 const c=clock(),{e,m}=setup(c.now);try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional request retried across sleep.'},'launch').task;
  const inference=await connection();
  const cut:typeof fetch=async()=>{c.suspend(minutes(16));throw new TypeError('fetch failed',{cause:{code:'ENETDOWN'}});};
  let result=await runWorker(e,task,{...options,suspension:c.monitor,stream:bind(inference,cut)});
  const started=c.now();
  // Each retry starts in a wake long enough to settle and is cut by the next sleep.
  for(let cycle=1;cycle<=4;cycle++){
   c.awake(SUSPENSION_SETTLE_MS+1000);
   result=await runWorker(e,task,{...options,suspension:c.monitor,resumeRun:result.run,stream:bind(inference,cut)});
   const retry=e.store.get(result.run)!.data.providerRetry;
   assert.equal(retry.startedAt,started,`cycle ${cycle}`);assert.equal(retry.attempt,cycle+1);assert.equal(retry.suspendedMs,cycle*minutes(16));
   assert.equal(e.store.list('incident').length,0);
  }
  assert.ok(Date.parse(c.now())-Date.parse(started)>PROVIDER_RECOVERY_MS);
  assert.equal(failureFacts(e).every((f:string[])=>f.includes('host_suspended')),true);
  // What the provider does answer is a verdict, suspended or not.
  c.awake(SUSPENSION_SETTLE_MS+1000);
  result=await runWorker(e,task,{...options,suspension:c.monitor,resumeRun:result.run,stream:bind(inference,async()=>{
   c.suspend(minutes(16));return new Response(JSON.stringify({error:{message:'Unsupported parameter.'}}),{status:400,headers:{'content-type':'application/json'}});})});
  assert.equal(failureFacts(e).at(-1).join(),'subscription_route,transport_invoked,http_response,host_suspended');
  assert.equal(e.store.get(result.run)!.data.providerRetry,undefined);assert.equal(e.store.list('incident').length,1);
 }finally{e.close();}
});

test('awake failures still exhaust recovery after thirty minutes with a monitor present',async()=>{
 const c=clock(),{e,m}=setup(c.now);try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional outage on an awake host.'},'launch').task;
  const inference=await connection();
  const reset:typeof fetch=async()=>{throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});};
  let result=await runWorker(e,task,{...options,suspension:c.monitor,stream:bind(inference,reset)});
  // Awake time passes in steps the heartbeat observes: no suspension is recorded.
  c.awake(PROVIDER_RECOVERY_MS);
  assert.deepEqual(c.monitor.recorded(),[]);
  result=await runWorker(e,task,{...options,suspension:c.monitor,resumeRun:result.run,stream:bind(inference,reset)});
  const r=e.store.get(result.run)!;
  assert.equal(r.data.providerRetry,undefined);assert.equal(r.data.inferenceFailure.recoveryExhausted,true);
  assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
 }finally{e.close();}
});

test('the dispatcher starts nothing until the process has run for the settle period since a suspension',async()=>{
 const c=clock(),{e,s,m}=setup(c.now);
 const started:string[]=[],errors:unknown[]=[];
 const d=dispatcher(e,m.memoir,async task=>{started.push(task);e.tasks.start(task,crypto.randomUUID(),crypto.randomUUID());},(_id,error)=>errors.push(error),{suspension:c.monitor});
 try{
  c.suspend(minutes(16));
  sendReport(e,s.token,'Remember the fictional kiln schedule.');
  await d.reconcile();await d.idle();assert.deepEqual(started,[]);
  // A two-second wake, then sleep again: still nothing, and no run was consumed.
  c.awake(2000);await d.reconcile();c.suspend(minutes(16));await d.reconcile();await d.idle();assert.deepEqual(started,[]);
  c.awake(SUSPENSION_SETTLE_MS-1);await d.reconcile();await d.idle();assert.deepEqual(started,[]);
  c.awake(1);await d.reconcile();await d.idle();
  assert.equal(started.length,1);assert.deepEqual(errors,[]);
 }finally{d.dispose();e.close();}
});

test('held work starts by itself when the settle period ends',async()=>{
 const c=clock(40),{e,s,m}=setup(c.now);
 const started:string[]=[];
 const d=dispatcher(e,m.memoir,async task=>{started.push(task);e.tasks.start(task,crypto.randomUUID(),crypto.randomUUID());},()=>{},{suspension:c.monitor});
 try{
  c.suspend(minutes(16));
  sendReport(e,s.token,'Remember the fictional glaze order.');
  await d.reconcile();await d.idle();assert.deepEqual(started,[]);
  // No further call to the dispatcher: its own timer picks the work up.
  c.awake(1000);
  for(let waited=0;waited<5000&&!started.length;waited+=20)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(started.length,1);
 }finally{d.dispose();e.close();}
});
