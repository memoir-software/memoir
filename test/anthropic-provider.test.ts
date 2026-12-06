import test from 'node:test';
import assert from 'node:assert/strict';
import {createModels,getSupportedThinkingLevels,normalizeContext,type AssistantMessage} from '@earendil-works/pi-ai';
import {anthropicProvider} from '@earendil-works/pi-ai/providers/anthropic';
import {apiKeyConnection} from '../src/api-key-connection.ts';
import {pendingCharge,dollarCharge,validDollarAccounting,type DollarAccounting} from '../src/dollar-accounting.ts';
import {temporaryProviderFailure,overloadSignal} from '../src/provider-retry.ts';
import {oneToolCallPayload} from '../src/runner.ts';
import type {AttemptFact} from '../src/inference-attempt.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';

// Every request goes to a mocked fetch: no network and no real credential.
const models=createModels();models.setProvider(anthropicProvider());
const fictionalKey='fixture-not-a-key';
// Fictional rates, in microdollars per million tokens; reviewed prices belong in configuration.
const accounting:DollarAccounting={kind:'api-equivalent',unknownUsageMicrodollars:1000000,prices:[
 {provider:'anthropic',api:'anthropic-messages',model:'claude-sonnet-5-5',source:'https://example.invalid/prices',asOf:'2026-12-06',rates:{input:2000000,cacheWrite:2500000,cacheRead:100000,output:10000000}},
 {provider:'anthropic',api:'anthropic-messages',model:'claude-haiku-5-5',source:'https://example.invalid/prices',asOf:'2026-12-06',rates:{input:100000,cacheWrite:125000,cacheRead:10000,output:500000},
  longContext:{aboveInputTokens:100000,rates:{input:500000,cacheWrite:625000,cacheRead:50000,output:2500000}}}]};
const sse=(events:[string,unknown][])=>events.map(([event,data])=>`event: ${event}\ndata: ${typeof data==='string'?data:JSON.stringify(data)}\n\n`).join('');
const start=(model:string,usage:Record<string,unknown>)=>['message_start',{type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',model,content:[],stop_reason:null,usage}}] as [string,unknown];
const text=[
 ['content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}}],
 ['content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'Fictional reply.'}}],
 ['content_block_stop',{type:'content_block_stop',index:0}]] as [string,unknown][];
const stop=(usage:Record<string,unknown>)=>[
 ['message_delta',{type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage}],
 ['message_stop',{type:'message_stop'}]] as [string,unknown][];
async function call(modelId:string,respond:()=>Response){
 const requests:any[]=[],facts:AttemptFact[]=[];
 const fetch=async(_url:unknown,init?:RequestInit)=>{requests.push(JSON.parse(String(init?.body)));return respond();};
 const {model,stream}=await apiKeyConnection(models,'anthropic',async()=>fictionalKey).resolve(modelId);
 const opened=await stream(model,normalizeContext({systemPrompt:'Fictional system.',messages:[{role:'user',content:'Fictional question.',timestamp:1}]}),{fetch:fetch as typeof globalThis.fetch,reasoning:'low'},f=>facts.push(f));
 const message=await opened.result() as AssistantMessage;
 return {model,message,facts,requests};
}
const ok=(body:string)=>()=>new Response(body,{status:200,headers:{'content-type':'text/event-stream'}});

test('Pi catalog offers the current Claude models and refuses thinking off',()=>{
 for(const id of ['claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5']){
  const model=models.getModel('anthropic',id)!;
  assert.equal(model.api,'anthropic-messages');
  // Memoir refuses an unsupported level before any call (thinking_level_unavailable).
  assert.ok(!getSupportedThinkingLevels(model).includes('off'));
 }
 assert.equal(validDollarAccounting(accounting),true);
 const example=loadRuntimeConfig(new URL('../runtime.anthropic.example.json',import.meta.url));
 assert.deepEqual(example.connections['anthropic-key'],{adapter:'api-key',provider:'anthropic',credentialRef:'file:anthropic.json'});
 for(const selection of Object.values(example.workloads)){
  const model=models.getModel('anthropic',selection.model);
  assert.ok(model&&getSupportedThinkingLevels(model).includes(selection.thinkingLevel),selection.model);
 }
});

test('a mocked Anthropic stream is priced from message_start and message_delta usage at message_stop',async()=>{
 const before=process.env.PI_CACHE_RETENTION;process.env.PI_CACHE_RETENTION='long';
 try{
  const {model,message,facts,requests}=await call('claude-sonnet-5-5',ok(sse([
   start('claude-sonnet-5-5',{input_tokens:1000,cache_creation_input_tokens:200,cache_read_input_tokens:5000,cache_creation:{ephemeral_5m_input_tokens:200,ephemeral_1h_input_tokens:0},output_tokens:1,service_tier:'standard'}),
   ...text,...stop({output_tokens:300})])));
  assert.equal(message.stopReason,'stop');
  // Five-minute cache writes even when the environment asks Pi for one hour.
  assert.ok(JSON.stringify(requests[0]).includes('"cache_control":{"type":"ephemeral"}'));
  assert.ok(!JSON.stringify(requests[0]).includes('"ttl"'));
  assert.deepEqual(facts.filter(f=>f.type==='terminal'),[{type:'terminal',event:'message_stop',usagePresent:true,usage:{input:1000,output:300,cacheRead:5000,cacheWrite:200},model:'claude-sonnet-5-5',serviceTier:'standard'}]);
  assert.deepEqual(facts.map(f=>f.type),['api_key_route','transport_invoked','http_response','stream_open','terminal']);
  const charge=dollarCharge(pendingCharge(accounting,model),message,facts);
  // 1000×2 + 200×2.5 + 5000×0.1 + 300×10 = 6000 microdollars.
  assert.equal(charge.amount,6000);assert.equal(charge.accounting.basis,'api-equivalent-usage-v1');
  assert.equal(charge.accounting.observedServiceTier,'standard');
 }finally{if(before===undefined)delete process.env.PI_CACHE_RETENTION;else process.env.PI_CACHE_RETENTION=before;}
});

test('Anthropic long input uses the whole prompt; one-hour writes, missing stops and other models stay unpriced',async()=>{
 const haiku=await call('claude-haiku-5-5',ok(sse([start('claude-haiku-5-5',{input_tokens:60000,cache_read_input_tokens:40001,cache_creation_input_tokens:0,output_tokens:1}),...text,...stop({output_tokens:1000})])));
 const long=dollarCharge(pendingCharge(accounting,haiku.model),haiku.message,haiku.facts);
 // 60000×0.5 + 40001×0.05 + 1000×2.5 = 34500.05, rounded up.
 assert.equal(long.amount,34501);assert.equal(long.accounting.longContext,true);
 const unpriced=async(events:[string,unknown][],modelId='claude-sonnet-5-5')=>{
  const r=await call(modelId,ok(sse(events)));
  return dollarCharge(pendingCharge(accounting,r.model),r.message,r.facts);
 };
 const hour=await unpriced([start('claude-sonnet-5-5',{input_tokens:10,cache_creation_input_tokens:500,cache_read_input_tokens:0,cache_creation:{ephemeral_5m_input_tokens:0,ephemeral_1h_input_tokens:500},output_tokens:1}),...text,...stop({output_tokens:5})]);
 assert.deepEqual([hour.amount,hour.accounting.basis],[null,'api-equivalent-unresolved-v1']);
 const other=await unpriced([start('claude-other-fixture',{input_tokens:10,output_tokens:1}),...text,...stop({output_tokens:5})]);
 assert.deepEqual([other.amount,other.accounting.observedModel],[null,'claude-other-fixture']);
 const malformed=await unpriced([start('claude-sonnet-5-5',{input_tokens:-1,output_tokens:1}),...text,...stop({output_tokens:5})]);
 assert.equal(malformed.amount,null);
 // A stream cut before message_stop records no terminal fact: the failure is charged at the explicit estimate.
 const cut=await unpriced([start('claude-sonnet-5-5',{input_tokens:10,output_tokens:1}),...text]);
 assert.deepEqual([cut.amount,cut.accounting.basis],[1000000,'api-equivalent-unknown-estimate-v1']);
});

test('Anthropic overload is temporary: HTTP 529, or the stream error event Pi raises before any terminal fact',async()=>{
 const overloaded={type:'error',error:{type:'overloaded_error',message:'Overloaded'}};
 const status=await call('claude-sonnet-5-5',()=>new Response(JSON.stringify(overloaded),{status:529,headers:{'content-type':'application/json','retry-after':'10'}}));
 assert.equal(status.message.stopReason,'error');
 assert.deepEqual(status.facts.find(f=>f.type==='http_response'),{type:'http_response',status:529,retryAfter:true});
 assert.equal(temporaryProviderFailure(status.message,status.facts),true);assert.equal(overloadSignal(status.message,status.facts),true);
 const midstream=await call('claude-sonnet-5-5',ok(sse([start('claude-sonnet-5-5',{input_tokens:10,output_tokens:1}),...text,['error',overloaded]])));
 assert.equal(midstream.message.stopReason,'error');
 assert.ok(!midstream.facts.some(f=>f.type==='terminal'));
 assert.equal(temporaryProviderFailure(midstream.message,midstream.facts),true);assert.equal(overloadSignal(midstream.message,midstream.facts),true);
 // Only the exact temporary event shapes; any other error stays held.
 for(const error of [{type:'error',error:{type:'invalid_request_error',message:'Fictional.'}},{type:'error',error:{type:'overloaded_error',message:'Overloaded',extra:1}}]){
  const r=await call('claude-sonnet-5-5',ok(sse([start('claude-sonnet-5-5',{input_tokens:10,output_tokens:1}),['error',error]])));
  assert.equal(temporaryProviderFailure(r.message,r.facts),false);
 }
});

test('Memoir never forces a tool on Anthropic, which thinking would refuse',()=>{
 const tools=[{name:'read'}];
 assert.deepEqual(oneToolCallPayload({tools},'anthropic-messages'),{tools,tool_choice:{type:'auto',disable_parallel_tool_use:true}});
});
