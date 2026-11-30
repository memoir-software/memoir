import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Api,type Model} from '@earendil-works/pi-ai';
import {setup,fixtureScribe,runWorker} from './helpers.ts';
import {Engine} from '../src/engine/core.ts';
import {row} from '../src/store.ts';
import {memoirAvailability} from '../src/availability.ts';
import {knownProviderFailure,temporaryProviderFailure} from '../src/provider-retry.ts';
import {beforeDeadline,ConnectionTimeout} from '../src/client-deadline.ts';
import type {InferenceStream,AttemptFact} from '../src/inference-attempt.ts';
import {join} from 'node:path';
import {listModels,writeProtected} from '../src/chatgpt-auth.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';

const model:Model<Api>={id:'classification-fixture',name:'Classification fixture',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const message:AssistantMessage={role:'assistant',api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:'Gateway timeout',content:[],usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},timestamp:1};

for(const status of [401,403])test(`trusted HTTP ${status} is a known processing pause regardless of generic response text`,async()=>{
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional classification test.'}).task;
  const facts:AttemptFact[]=[{type:'subscription_route'},{type:'http_response',status}];
  assert.equal(temporaryProviderFailure(message,facts),false);assert.equal(knownProviderFailure(message,facts),true);
  const stream:InferenceStream=(_m,_c,_o,observe)=>{
   for(const fact of facts)observe?.(fact);const output=createAssistantMessageEventStream();output.push({type:'error',reason:'error',error:message});return output;
  };
  const result=await runWorker(e,task,{model,thinkingLevel:'medium',maxCalls:5,contextCeiling:32000,charge:()=>null,stream});
  assert.equal(result.state,'paused');assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.equal(e.tasks.status(task).state,'running');assert.equal(e.store.get(result.run)!.data.providerRetry,undefined);
 }finally{e.close();}
});

for(const scenario of ['auth','http','billing','unknown','missing'] as const)test(`legacy ${scenario} administrator hold is classified from retained evidence once`,()=>{
 const {e,m,path,hostPath}=setup();let task:string;try{
  task=fixtureScribe(e,m.memoir,{assignment:'Fictional retained hold.'}).task;
  const session=e.tasks.start(task,'held-context','held-start'),run='retained-run';
  const t=e.store.get(task)!;t.data.processingPause={task,run,at:e.now(),reason:'inference_attention',next:'administrator_review'};e.store.put(t);
  if(scenario!=='missing')e.store.put(row('runner',run,m.memoir,{session:session.session,inferenceAttention:{call:'retained-call',notDispatched:scenario==='auth',code:scenario==='auth'?'connection_auth_failed':null,facts:scenario==='http'?[{type:'http_response',status:403}]:[]}},t.actor,task,'paused'));
  if(scenario!=='missing')e.store.event(m.memoir,t.actor,'private',task,'model_message',{...message,errorMessage:scenario==='billing'?'Billing quota exhausted.':'Unrecognized fixture response'},e.now());
 }finally{e.close();}
 const resumed=openUnitEngine(dirname(path));attachFixtureResources(resumed,hostPath);try{
  assert.equal(memoirAvailability(resumed.store,m.memoir)?.state,['unknown','missing'].includes(scenario)?'unavailable':'processing_paused');
  assert.equal(resumed.store.list('incident',{parent:task!}).length,1);
 }finally{resumed.close();}
 const again=openUnitEngine(dirname(path));attachFixtureResources(again,hostPath);try{assert.equal(again.store.list('incident',{parent:task!}).length,1);}finally{again.close();}
});

test('deadline producers throw a trusted type; matching arbitrary error text is not that type',async()=>{
 await assert.rejects(beforeDeadline(performance.now()-1,async()=>null),error=>error instanceof ConnectionTimeout&&error.message==='connection_timeout');
 assert.equal(new Error('connection_timeout') instanceof ConnectionTimeout,false);
});

test('explicit catalog quota or billing rejection pauses processing without exposing provider text',async t=>{
 for(const body of ['insufficient_quota','Billing account requires payment.']){
  const {e,m,dir}=setup();try{
   writeProtected(join(dir,'profile.json'),{scopes:['chatgpt.tokens.use.direct'],expires:Date.now()+3600000,accessToken:'fictional'});
   const mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status:429}));
   const config=parseRuntimeConfig({version:1,connections:{fictional:{adapter:'api-key',provider:'openai',credentialRef:'fictional'}},workloads:Object.fromEntries(['scribe','editor','system-test'].map(role=>[role,{connection:'fictional',model:'fixture',thinkingLevel:'medium'}]))});
   const task=fixtureScribe(e,m.memoir,{assignment:'Fictional catalog test.'}).task;
   const connections=new Map([['fictional',{resolve:async()=>{await listModels(dir);throw Error('catalog must reject');}}]]);
   await assert.rejects(runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');}),{code:'processing_paused'});
   mock.mock.restore();
   const incidents=e.store.list('incident');assert.equal(incidents[0].data.code,'connection_provider_rejected');
   assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');assert.equal(e.store.list('runner').length,0);
   assert.ok(!JSON.stringify(incidents).includes(body));
  }finally{e.close();}
 }
});

// Decided by Sébastien Martin on November 30, 2026 (docs/provider-recovery.md).
test('a catalog request the provider never answered schedules the shared retry whatever the network error; an answer Memoir does not understand still stops the memoir',async t=>{
 const config=parseRuntimeConfig({version:1,connections:{fictional:{adapter:'api-key',provider:'openai',credentialRef:'fictional'}},workloads:Object.fromEntries(['scribe','editor','system-test'].map(role=>[role,{connection:'fictional',model:'fixture',thinkingLevel:'medium'}]))});
 const start=(dir:string,e:Engine,memoir:string)=>{
  writeProtected(join(dir,'profile.json'),{scopes:['chatgpt.tokens.use.direct'],expires:Date.now()+3600000,accessToken:'fictional'});
  const task=fixtureScribe(e,memoir,{assignment:'Fictional catalog test.'}).task;
  const connections=new Map([['fictional',{resolve:async()=>{await listModels(dir);throw Error('catalog must reject');}}]]);
  return {task,run:()=>runConfiguredWorker(e,task,config,connections,()=>{throw Error('must not start');})};
 };
 for(const error of [new TypeError('fetch failed',{cause:{code:'EPIPE'}}),new TypeError('fetch failed',{cause:{code:'EHOSTDOWN'}}),new TypeError('fetch failed'),new Error('FICTIONAL-PROVIDER-TEXT')]){
  const {e,m,dir}=setup();try{
   const mock=t.mock.method(globalThis,'fetch',async()=>{throw error;});
   const {task,run}=start(dir,e,m.memoir);
   await assert.rejects(run(),{code:'resource_pause'});mock.mock.restore();
   assert.deepEqual(e.store.list('incident'),[]);assert.equal(memoirAvailability(e.store,m.memoir),null);
   assert.equal(e.resource('simulation')!.data.providerRetry.attempt,1);
   const scheduled=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='catalog_retry_scheduled'").all(task).map(r=>JSON.parse(String(r.data)));
   assert.equal(scheduled.length,1);assert.equal(scheduled[0].status,null);
   assert.equal(e.tasks.status(task).state,'pending');assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('usage').length,0);
   assert.ok(!JSON.stringify(e.store.db.prepare('SELECT data FROM events').all()).includes('FICTIONAL-PROVIDER-TEXT'));
  }finally{e.close();}
 }
 for(const answer of [()=>new Response('bad request',{status:400}),()=>new Response('not json'),()=>new Response('{}')]){
  const {e,m,dir}=setup();try{
   const mock=t.mock.method(globalThis,'fetch',async()=>answer());
   const {task,run}=start(dir,e,m.memoir);
   await assert.rejects(run(),{code:'memoir_unavailable'});mock.mock.restore();
   const incidents=e.store.list('incident');assert.equal(incidents.length,1);assert.equal(incidents[0].data.code,'connection_catalog_failed');
   assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');assert.equal(e.resource('simulation')!.data.providerRetry,undefined);
   assert.equal(e.tasks.status(task).state,'pending');assert.equal(e.store.list('runner').length,0);
  }finally{e.close();}
 }
});
