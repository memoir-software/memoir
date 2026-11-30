import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {setup} from './helpers.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
const model:Model<Api>={id:'simulation',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
test('a reader can use the memoir name supplied with its question',async()=>{
 const {e,m,a}=setup();try{
  let step=0;
  const stream:StreamFn=(_model,context)=>{
   const prompt=context.messages.find(message=>message.role==='user')!;
   const question=JSON.parse(typeof prompt.content==='string'?prompt.content:prompt.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
   assert.equal(typeof question.memoir,'string');
   const actions=[['read',{page:'sys_index'}],['read',{page:'sys_external'}],['read',{page:'sys_testing'}],['read',{memoir:question.memoir,page:'index'}],['read',{memoir:'Unbound name',page:'index'}]] as const;
   const action=actions[step++];
   const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`name-${step}`,name:action[0],arguments:action[1]}],api:'openai-responses',provider:'simulation',model:'simulation',usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
   const result=createAssistantMessageEventStream();result.push({type:'done',reason:'toolUse',message});return result;
  };
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['Read the supplied index.'],{model,stream,thinkingLevel:'medium',maxCalls:5,contextCeiling:32000});
  const results=result.messages.filter(message=>message.role==='toolResult') as any[];
  assert.equal(results.length,5);
  assert.equal(results[3].isError,false,JSON.stringify(results[3].content));
  assert.equal(results[4].isError,true);
  assert.match(JSON.stringify(results[4].content),/memoir_unavailable/);
 }finally{e.close();}
});
test('a fresh reader uses actual preparation and retains two answers, whole context and a separate reflection',async()=>{
 const {e,m,a}=setup();try{
  const missing='p_'+'0'.repeat(32);
  assert.match(m.index,/^p_[0-9a-f]{32}$/);
  const actions=[['read',{page:m.index}],['read',{page:'sys_index'}],['read',{page:'sys_external'}],['read',{page:'sys_testing'}],['read',{page:'index'}],
   ['trial_answer',{answer:'First answer.'}],['trial_answer',{answer:'Refused without reflection.'}],
   ['contribute',{text:'Refused known report.',pages:[m.index],sources:'own account'}],['feedback',{text:'Refused known feedback.',pages:[m.index]}],
   ['contribute',{text:'Refused unknown report.',pages:[missing],sources:'own account'}],['feedback',{text:'Refused unknown feedback.',pages:[missing]}],
   ['contribute',{text:'Named report.',pages:['index'],sources:'own account'}],['feedback',{text:'No suggestions.',pages:['index']}],['send',{}],['trial_answer',{answer:'Second answer.'}]] as const;
  let step=0;
  const stream:StreamFn=(_model,context)=>{
   assert.doesNotMatch(JSON.stringify(context.messages.filter(m=>m.role!=='assistant')),/\b[pm]_[0-9a-f]{32}\b/);
   if(step===1){assert.match(JSON.stringify(context.messages.at(-1)),/page_name_required/);assert.equal((context.messages.at(-1) as any).isError,true);}
   if(step>=8&&step<=11){
    const refusal=context.messages.at(-1) as any;
    assert.equal(refusal.isError,true);assert.match(JSON.stringify(refusal),/page_name_required/);
    assert.equal(e.store.list('unsent_items').flatMap(box=>box.data.items).length,0,'refused ID hints add nothing');
   }
   if(step===13){
    const items=e.store.list('unsent_items').flatMap(box=>box.data.items);
    assert.deepEqual(items.map(item=>({kind:item.kind,text:item.text,pages:item.pages.map((p:any)=>p.page)})),[
     {kind:'report',text:'Named report.',pages:[m.index]},{kind:'feedback',text:'No suggestions.',pages:[m.index]}]);
   }
   if(step===0){assert.doesNotMatch(JSON.stringify(context.messages),/\b[pm]_[0-9a-f]{32}\b/);}
   if(step===6){assert.ok(context.messages.some(m=>m.role==='toolResult'&&JSON.stringify(m).includes('First answer.'))===false);assert.ok(JSON.stringify(context.messages).includes('First answer.'));assert.ok(JSON.stringify(context.messages).includes('Second question?'));}
   const action=actions[step++];assert.ok(action);
   const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step}`,name:action[0],arguments:action[1]}],api:'openai-responses',provider:'simulation',model:'simulation',usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
   const result=createAssistantMessageEventStream();result.push({type:'done',reason:'toolUse',message});return result;
  };
  const observed:unknown[]=[];
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['First question?','Second question?'],{model,stream,thinkingLevel:'medium',maxCalls:15,contextCeiling:32000,onEvent:event=>observed.push(event)});
  assert.equal(result.complete,true,JSON.stringify(result.fault));assert.equal(result.calls,15);
  assert.deepEqual(result.answers,['First answer.','Second answer.']);assert.equal(result.feedback[0].text,'No suggestions.');
  assert.ok(result.messages.some(m=>m.role==='toolResult'&&JSON.stringify(m).includes('test_final_reflection_missing')));
  assert.notEqual(result.session,e.store.list('session')[0].id);
  assert.deepEqual(observed,result.events);
  assert.equal((observed[0] as any).type,'trial_setup');
  const binding=(observed[0] as any).systemPrompt;
  assert.equal(binding.host,'Memoir isolated reader trial (Pi)');assert.deepEqual(binding.model,{id:model.id,provider:model.provider});
  assert.deepEqual(binding.startup,{operation:'startup'});
  assert.equal(e.feedbackStore.list('developer-feedback')[0].data.host,binding.host);
  assert.equal(e.feedbackStore.list('dogfood-context').length,1,'one external test context, with no internal remapping');
  assert.ok((observed[0] as any).tools.some((t:any)=>t.name==='contribute'));
  const supplied=(observed[0] as any).tools.filter((t:any)=>t.name!=='trial_answer');
  const canonical=new MemoryBridge(e,a.token,true).list();
  assert.deepEqual(supplied.map((t:any)=>t.name).sort(),['startup','read','preparation','find','source_read','source_reference','unsent','task_inspect','contribute','feedback','send'].sort());
  for(const tool of supplied){
   const definition=canonical.find(t=>t.name===tool.name)!;
   assert.equal(tool.description,definition.description,tool.name+' uses outside teaching');
   const expected=JSON.parse(JSON.stringify(definition.inputSchema));
   expected.required=(expected.required??[]).filter((field:string)=>field!=='memoir');
   if(!expected.required.length)delete expected.required;
   assert.deepEqual(JSON.parse(JSON.stringify(tool.parameters)),expected,tool.name+' only defaults memoir');
  }
 }finally{e.close();}
});

function scriptedReader(actions:any[]):StreamFn{
 let step=0;
 return ()=>{
  const action=actions[step++];assert.ok(action,'Unexpected reader request');
  const message:AssistantMessage={role:'assistant',content:action.content??[{type:'toolCall',id:`script-${step}`,name:action[0],arguments:action[1]}],api:'openai-responses',provider:'simulation',model:'simulation',usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:action.stopReason??'toolUse',timestamp:Date.now()};
  const result=createAssistantMessageEventStream();
  if(message.stopReason==='error'||message.stopReason==='aborted')result.push({type:'error',reason:message.stopReason,error:message});
  else{assert.notEqual(message.stopReason,'pending');result.push({type:'done',reason:message.stopReason as 'stop'|'toolUse'|'length'|'deferred',message});}
  return result;
 };
}
const readyReader=[['read',{page:'sys_index'}],['read',{page:'sys_external'}],['read',{page:'sys_testing'}],['read',{page:'index'}]];
const reflectedReader=[['feedback',{text:'Scripted final reflection.'}],['send',{}]];
const finalText=(text:string)=>({content:[{type:'thinking',thinking:'Private reasoning is not an answer.'},{type:'text',text}],stopReason:'stop'});
for(const nativeFirst of [false,true])test(`native final text and answer tools share admission (${nativeFirst?'native first':'native last'})`,async()=>{
 const {e,m,a}=setup();try{
  const first=nativeFirst?finalText('First native answer.'):['trial_answer',{answer:'First tool answer.'}];
  const last=nativeFirst?['trial_answer',{answer:'Second tool answer.'}]:finalText('Second native answer.');
  const actions=[...readyReader,first,...reflectedReader,last];
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['First?','Second?'],{model,stream:scriptedReader(actions),thinkingLevel:'medium',maxCalls:actions.length,contextCeiling:32000});
  assert.equal(result.complete,true,result.fault??'Incomplete');assert.equal(result.fault,null);
  assert.deepEqual(result.answers,nativeFirst?['First native answer.','Second tool answer.']:['First tool answer.','Second native answer.']);
  assert.equal(result.calls,actions.length);assert.equal(result.feedback.length,1);
  assert.ok(result.messages.some(message=>message.role==='assistant'&&message.content.some(part=>part.type==='thinking')));
 }finally{e.close();}
});
for(const prepared of [false,true])test(`native final text cannot bypass ${prepared?'reflection':'preparation'}`,async()=>{
 const {e,m,a}=setup();try{
  const actions=[...(prepared?readyReader:[]),finalText('Unadmitted answer.')];
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['Question?'],{model,stream:scriptedReader(actions),thinkingLevel:'medium',maxCalls:actions.length,contextCeiling:32000});
  assert.equal(result.complete,false);assert.deepEqual(result.answers,[]);
  assert.match(result.fault??'',prepared?/test_final_reflection_missing/:/reader_preparation/);
  assert.ok(JSON.stringify(result.messages).includes('Unadmitted answer.'),'Retain rejected text');
 }finally{e.close();}
});
for(const terminal of [
 {content:[{type:'text',text:'Cut off answer.'}],stopReason:'length'},
 {content:[{type:'text',text:'Failed answer.'}],stopReason:'error'},
 {content:[{type:'text',text:'Aborted answer.'}],stopReason:'aborted'},
 {content:[{type:'thinking',thinking:'No final answer.'}],stopReason:'stop'},
])test(`only complete nonempty final text is admitted (${terminal.stopReason}, ${terminal.content[0].type})`,async()=>{
 const {e,m,a}=setup();try{
  const actions=[...readyReader,...reflectedReader,terminal];
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['Question?'],{model,stream:scriptedReader(actions),thinkingLevel:'medium',maxCalls:actions.length,contextCeiling:32000});
  assert.equal(result.complete,false);assert.deepEqual(result.answers,[]);
 }finally{e.close();}
});

for(const deferred of [false,true])test(`canonical startup prepares the reader (${deferred?'deferred index':'whole startup'})`,async()=>{
 const {e,m,a}=setup();try{
  const actions=[['startup',deferred?{indexes:false}:{}],
   ...(deferred?[['trial_answer',{answer:'Refused before index.'}],['read',{page:'index'}]]:[]),
   ...reflectedReader,['trial_answer',{answer:'Prepared answer.'}]];
  const result=await runReaderTrial(e,a.token,m.memoir,m.index,['Question?'],{model,stream:scriptedReader(actions),thinkingLevel:'medium',maxCalls:actions.length,contextCeiling:32000});
  assert.equal(result.complete,true,result.fault??'Incomplete');assert.deepEqual(result.answers,['Prepared answer.']);
  const results=result.messages.filter(message=>message.role==='toolResult') as any[];
  assert.equal(results[0].toolName,'startup');assert.equal(results[0].isError,false);
  assert.match(JSON.stringify(results[0].content),/Startup complete/);
  assert.match(JSON.stringify(results[0].content),/system \/ testing/);
  if(deferred){assert.equal(results[1].isError,true);assert.match(JSON.stringify(results[1].content),/reader_preparation/);}
  else assert.match(JSON.stringify(results[0].content),/# memoir \/ index/);
  assert.equal(result.calls,actions.length);
 }finally{e.close();}
});
