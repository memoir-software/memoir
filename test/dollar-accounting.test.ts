import test from 'node:test';
import assert from 'node:assert/strict';
import type {AssistantMessage,Model,Api} from '@earendil-works/pi-ai';
import {pendingCharge,dollarCharge,dollarReservation,validDollarAccounting,type DollarAccounting} from '../src/dollar-accounting.ts';
import {setup,fixtureScribe} from './helpers.ts';
import {settleLostRequests} from '../src/durable-runner.ts';
import {row} from '../src/store.ts';
const model={id:'fictional',provider:'fixture',api:'openai-responses'} as Model<Api>;
export const accounting:DollarAccounting={kind:'api-equivalent',unknownUsageMicrodollars:2400000,prices:[{provider:'fixture',api:'openai-responses',model:'fictional',source:'https://example.invalid/prices',asOf:'2026-10-18',rates:{input:2000000,cacheRead:100000,cacheWrite:2500000,output:10000000},longContext:{aboveInputTokens:272000,rates:{input:4000000,cacheRead:200000,cacheWrite:5000000,output:15000000}}}]};
const message=(input:number,output:number,cacheRead=0,cacheWrite=0)=>({stopReason:'stop',usage:{input,output,cacheRead,cacheWrite,totalTokens:input+output+cacheRead+cacheWrite}} as AssistantMessage);
const terminal=[{type:'terminal' as const,event:'response.completed' as const,usagePresent:true}];
const priced=(p:ReturnType<typeof pendingCharge>,m:AssistantMessage,f:import('../src/inference-attempt.ts').AttemptFact[])=>dollarCharge(p,m,f.map(t=>({...t,usage:{input:m.usage.input,output:m.usage.output,cacheRead:m.usage.cacheRead,cacheWrite:m.usage.cacheWrite}})));
test('disjoint cached input, reasoning-inclusive output, full-request long tier, integer rounding and tier provenance',()=>{
 const p=pendingCharge(accounting,model);
 assert.equal(priced(p,message(100000,10000,50000,10000),terminal).amount,330000);
 assert.equal(priced(p,message(272000,1000),terminal).amount,554000);
 assert.equal(priced(p,message(200000,1000,72001),terminal).amount,829401);
 assert.equal(priced(p,message(0,0,1),terminal).amount,1);
 const fast=priced(p,message(100,10),[{...terminal[0],serviceTier:'ultrafast'}]);
 assert.equal(fast.amount,300);assert.equal(fast.accounting.observedServiceTier,'ultrafast');
 assert.equal(dollarReservation(p,400000,16384),2400000);
});
test('missing rates/invalid categories/unknown success never invent zero or price; failed usage absence has explicit estimate',()=>{
 assert.throws(()=>pendingCharge(accounting,{...model,id:'different'}),{code:'accounting_price_missing'});
 assert.equal(validDollarAccounting(accounting),true);
 assert.equal(validDollarAccounting({...accounting,prices:[{...accounting.prices[0],rates:{...accounting.prices[0].rates,input:NaN}}]}),false);
 const p=pendingCharge(accounting,model);
 for(const value of [message(-1,2),message(NaN,2)])assert.equal(priced(p,value,terminal).amount,null);
 assert.equal(priced(p,message(5,2),[]).amount,null);
 assert.equal(priced(p,message(0,0),[]).amount,null);
 assert.equal(priced(p,message(0,0),terminal).amount,0);
 assert.equal(dollarReservation(p,400000,128000),3920000);
 assert.equal(priced(p,message(5,2),[{...terminal[0],model:'other'}]).amount,null);
 const failure=dollarCharge(p,{...message(0,0),stopReason:'error'},[]);
 assert.equal(failure.amount,2400000);assert.equal(failure.accounting.basis,'api-equivalent-unknown-estimate-v1');
});
test('shared concurrent reservations and crash use original policy; unresolved terminal usage stays unresolved',()=>{
 const {e,m}=setup();try{
  const first=fixtureScribe(e,m.memoir,{assignment:'A'},'a').task;
  const second=fixtureScribe(e,m.memoir,{assignment:'B'},'b').task;
  for(const task of [first,second]){const r=e.store.get(task)!;r.state='running';e.store.put(r);}
  const pending={...pendingCharge(accounting,model),unknownUsageMicrodollars:50};
  e.funding.beginBoundedCall(first,'run:1',60000,pending);
  assert.throws(()=>e.funding.beginBoundedCall(second,'run:1',60000,pending),{code:'resource_pause'});
  e.funding.recordUsage(first,'run:1',100,undefined,{...pending,basis:'api-equivalent-usage-v1'});
  e.funding.beginBoundedCall(second,'run:1',60000,pending);
  e.store.put(row('runner','run',m.memoir,{task:second,durable:{file:'fixture'}},'',second));
  settleLostRequests(e,'run',999);
  assert.equal(e.store.get(`usage:${second}:run:1`)!.data.amount,50);
  assert.equal(e.store.get(`usage:${second}:run:1`)!.data.accounting.basis,'api-equivalent-unknown-estimate-v1');
  e.funding.recordUsage(second,'run:2',null,undefined,{...pending,basis:'api-equivalent-unresolved-v1'});
  settleLostRequests(e,'run',999);
  assert.equal(e.store.get(`usage:${second}:run:2`)!.state,'unknown');
 }finally{e.close();}
});
test('trusted terminal response.failed prices raw usage even when Pi failure usage is zero; malformed payload is unknown',async()=>{
 const {observedTransport}=await import('../src/inference-attempt.ts');
 const p=pendingCharge(accounting,model);
 for(const [raw,amount] of [
  [{input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:500,cache_write_tokens:100}},2100],
  [{},null], [{input_tokens:5,output_tokens:1,input_tokens_details:{cached_tokens:6}},null],
  [{input_tokens:5,output_tokens:1,input_tokens_details:{cached_tokens:null}},null],
  [{input_tokens:0,output_tokens:0},0]
 ] as const){
  const facts:import('../src/inference-attempt.ts').AttemptFact[]=[];
  const observer=observedTransport(undefined,f=>facts.push(f));
  await observer.onProviderStreamEvent!({type:'response.failed',response:{model:'fictional',service_tier:'priority',usage:raw}} as any,model);
  const result=dollarCharge(p,{...message(0,0),stopReason:'error'},facts);
  assert.equal(result.amount,amount);assert.equal(result.accounting.observedServiceTier,'priority');
 }
});
test('actual priced overrun is retained, observable and pauses later spending',()=>{
 const {e,m}=setup();try{
  const task=fixtureScribe(e,m.memoir,{assignment:'A'},'a').task;
  const t=e.store.get(task)!;t.state='running';e.store.put(t);
  const pending={...pendingCharge(accounting,model),unknownUsageMicrodollars:50};
  e.funding.beginBoundedCall(task,'overrun',100,pending);
  e.funding.recordUsage(task,'overrun',100001,undefined,{...pending,basis:'api-equivalent-usage-v1'});
  assert.equal(e.store.get(`usage:${task}:overrun`)!.data.amount,100001);
  assert.equal(e.store.get(`budget:${m.memoir}`)!.data.balance,-1);
  const event=e.store.db.prepare("SELECT data FROM events WHERE type='allocation_overrun'").get();
  assert.equal(JSON.parse(String(event!.data)).overrun,99901);
  assert.throws(()=>e.funding.beforeCall(task),{code:'resource_pause'});
 }finally{e.close();}
});
test('durable runner settles actual token price and provenance before session handoff',async()=>{
 const {runWorker}=await import('./helpers.ts');
 const {createAssistantMessageEventStream}=await import('@earendil-works/pi-ai');
 const {e,m}=setup();try{
  e.fund(m.memoir,5000000,'dollars-fixture');
  const task=fixtureScribe(e,m.memoir,{assignment:'Hand off this fictional session.'},'a').task;
  const fullModel={...model,name:'Fictional',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000} as Model<Api>;
  const result=await runWorker(e,task,{model:fullModel,thinkingLevel:'medium',maxCalls:3,contextCeiling:24000,charge:()=>999,dollarAccounting:accounting,stream:(_model,_context,_options,observe)=>{
    observe?.({type:'terminal',event:'response.completed',usagePresent:true,model:'fictional',serviceTier:'priority',usage:{input:1000,output:100,cacheRead:0,cacheWrite:0}});
    const stream=createAssistantMessageEventStream();
    const answer:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'finish',name:'session_handoff',arguments:{text:'Continue the fictional accounting task.'}}],api:fullModel.api,provider:fullModel.provider,model:fullModel.id,usage:{input:1000,output:100,cacheRead:0,cacheWrite:0,totalTokens:1100,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    stream.push({type:'done',reason:'toolUse',message:answer});return stream;
  }});
  assert.equal(result.state,'pending');const usage=e.store.list('usage',{parent:task});assert.equal(usage.length,1);assert.equal(usage[0].data.amount,3000);assert.equal(usage[0].data.accounting.observedServiceTier,'priority');assert.equal(usage[0].data.accounting.basis,'api-equivalent-usage-v1');
 }finally{e.close();}
});
