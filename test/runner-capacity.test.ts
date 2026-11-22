import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {setup,runWorker,fixtureScribe} from './helpers.ts';
const model:Model<Api>={id:'capacity-fixture',name:'Capacity fixture',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
for(const reason of ['context-admission','usage-recorder'] as const)test(`turn capacity releases after ${reason} failure`,async()=>{
  const {e,m}=setup();let acquired=0,released=0,providerCalls=0,recorderFailures=0;
  try{
    const task=fixtureScribe(e,m.memoir,{assignment:reason==='context-admission'?'x'.repeat(20000):'Exercise recorder failure.'},'launch').task;
    if(reason==='usage-recorder'){const record=e.funding.recordUsage.bind(e.funding);e.funding.recordUsage=(task,call,amount)=>{if(amount!==null){recorderFailures++;throw new Error('Injected usage recorder failure');}return record(task,call,amount);};}
    // The recorder case must admit the current tool startup before injecting
    // its failure. Keep the separate admission case intentionally too small.
    const result=await runWorker(e,task,{model,thinkingLevel:'medium',maxCalls:3,contextCeiling:reason==='usage-recorder'?24000:12000,charge:()=>1,acquireCall:async()=>{acquired++;return ()=>{released++;};},stream:()=>{
      providerCalls++;const stream=createAssistantMessageEventStream();const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'fixture-read',name:'read',arguments:{page:'sys_index'}}],api:model.api,provider:model.provider,model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};stream.push({type:'done',reason:'toolUse',message});return stream;
    }});
    assert.equal(result.state,'fault');assert.equal(acquired,reason==='context-admission'?0:1);assert.equal(released,acquired);assert.equal(providerCalls,reason==='context-admission'?0:1);
    if(reason==='usage-recorder'){assert.ok(recorderFailures>0);assert.equal(e.store.list('usage',{state:'unknown'}).length,1);}
  }finally{e.close();}
});
