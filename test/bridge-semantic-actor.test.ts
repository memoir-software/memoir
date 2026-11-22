import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {setup} from './helpers.ts';
import {runBridgeActor} from '../tools/bridge-semantic-actor.ts';
import {requireTrialConnection,seedTrial} from '../tools/trial-scenario.ts';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
const model:Model<Api>={id:'simulation',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
function stream(actions:[string,any][]):StreamFn {
 let step=0;return(_model,context)=>{
  const action=actions[step++];assert.ok(action,'Unexpected extra model request');
  let args=typeof action[1]==='function'?action[1](context):action[1];
  if(!['test_feedback','trial_finish'].includes(action[0])){args={memoir:typeof args.page==='string'&&args.page.startsWith('sys_')?'system':'memoir',...args};if(typeof args.page==='string'){if(args.page.startsWith('sys_'))args.page=args.page.slice(4);else if(/^[a-z]+_/.test(args.page))args.page='index';}}
  const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step}`,name:action[0],arguments:args}],api:'openai-responses',provider:'simulation',model:'simulation',usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
  const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
 };
}
test('test host uses production preparation refusals and retains feedback without exposing binding secrets',async()=>{
 const {e,m,a}=setup();try{
  const result=await runBridgeActor(e,a.token,{assignment:'Read memory.'},{model,thinkingLevel:'medium',stream:stream([
   ['read',{page:m.index}],['read',{page:'sys_index'}],['read',{page:'sys_external'}],['read',{page:m.index}],
   ['trial_finish',{result:'Before test preparation.'}],['read',{page:'sys_testing'}],['trial_finish',{result:'Too early.'}],['test_feedback',{text:'Clear.',final:true}],['trial_finish',{result:'Done.'}]
  ]),maxCalls:9,contextCeiling:32000});
  assert.equal(result.complete,true,result.fault??'');assert.equal(result.calls,9);
  assert.ok(result.messages.some(m=>m.role==='toolResult'&&m.isError));
  assert.ok(result.messages.some(m=>m.role==='toolResult'&&m.isError&&JSON.stringify(m).includes('test_final_reflection_missing')));
  assert.ok(result.messages.some(m=>m.role==='toolResult'&&m.isError&&JSON.stringify(m).includes('testing')));
  const receipt=result.messages.find(m=>m.role==='toolResult'&&m.toolName==='test_feedback');assert.match(JSON.stringify(receipt),/feedback_/);
  assert.equal(JSON.stringify(result).includes(a.token),false);
  assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE subject=? AND type='test_feedback'").get(result.session)!.n,1);
 }finally{e.close();}
});
test('test request cap fails visibly without replay and keeps effects',async()=>{
 const {e,m,a}=setup();try{
  const result=await runBridgeActor(e,a.token,{assignment:'Bounded test.'},{model,thinkingLevel:'medium',stream:stream([
   ['read',{page:'sys_index'}],['read',{page:'sys_external'}],['read',{page:m.index}],['source',{title:'Fictional retained source',excerpt:'Keep this.'}]
  ]),maxCalls:4,contextCeiling:32000});
  assert.equal(result.complete,false);assert.equal(result.calls,4);assert.match(result.fault??'',/run_limit/);
  assert.ok(e.store.list('unsent_items',{memoir:m.memoir}).some(o=>JSON.stringify(o.data.sources).includes('Keep this.')));
 }finally{e.close();}
});

test('fixture refuses metered routes or a changed representative model before inference',()=>{
 const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));runtime.workloads.scribe.model='gpt-5.6-terra';requireTrialConnection(runtime);const changed=structuredClone(runtime);changed.connections[changed.workloads.scribe.connection].adapter='api-key';assert.throws(()=>requireTrialConnection(changed),/subscription/);const modelChanged=structuredClone(runtime);modelChanged.workloads.scribe.model='gpt-5.6-sol';assert.throws(()=>requireTrialConnection(modelChanged),/Terra/);
});

test('optional varied fixture publishes a source-backed starting branch',()=>{
 const scenario=JSON.parse(readFileSync(fileURLToPath(new URL('../tools/fixtures/transcription-cooperative.json',import.meta.url)),'utf8'));
 const {e,m,a}=nativeSetup(undefined,{systemPages:loadSystem(),title:scenario.memoirName});
 try{
  const seed=seedTrial(e,a.token,m.memoir,m.index,scenario.seed)!;
  assert.equal(seed.kind,'scripted-setup');assert.equal(e.tasks.status(seed.task).state,'finished');
  const memory=e.exportMemoir(e.contexts.open(a.token,'inspect-seed').token,m.memoir);
  const index=memory.pages.find(p=>p.id===m.index)!,child=memory.pages.find(p=>p.id===seed.pages[0].page)!;
  assert.ok(index.markdown.includes(scenario.seed!.indexBody));assert.ok(index.markdown.includes(`[[${e.store.get(seed.pages[0].page)!.data.name}]]`));
  assert.ok(child.markdown.includes(scenario.seed!.pages[0].body));assert.equal(e.store.get(child.id)!.data.parent,m.index);
  assert.equal(memory.publications.length,1);assert.equal(e.store.get(seed.source)!.data.content,JSON.stringify(scenario.seed,null,2));
  assert.equal(e.store.list('runner').length,0);assert.equal(e.store.list('message',{state:'pending'}).length,0);
  assert.ok(!JSON.stringify(memory).includes('W-04'));assert.ok(!index.markdown.includes('speaker labels may'));
 }finally{e.close();}
});

