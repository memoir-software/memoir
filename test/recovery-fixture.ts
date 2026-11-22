import {attachFixtureResources} from './helpers.ts';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {runWorker} from './helpers.ts';
import assert from 'node:assert/strict';
export const foundingText='This workshop memoir preserves useful knowledge learned through shared work, so later participants can understand what was observed and why a decision was made. Equipment notes retain the conditions of a check alongside its result, while planning notes distinguish settled arrangements from proposals that still need a decision. Sources remain attached to the claims they support, allowing a future reader to investigate uncertainty without treating a recollection as a verified fact. The index introduces those purposes and will gain routes to more detailed subjects as contributions arrive; it does not replace the records that explain a particular observation or choice.';
export const model:Model<Api>={id:'recovery-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
export const limits={model,thinkingLevel:'medium' as const,maxCalls:10,contextCeiling:32000,charge:()=>1};
export function recoveryStream():StreamFn {
 return (_model,context)=>{
  const results=context.messages.filter(m=>m.role==='toolResult');
  for(const result of results)assert.equal(result.isError,false,`Recovery fixture refused ${result.toolName}: ${JSON.stringify(result.content)}`);
  const step=results.length;
  const result=(name:string)=>JSON.parse((results.find(m=>m.toolName===name)!.content[0] as any).text);
  const source=()=>JSON.parse(result('batch_read').text).sources[0].source;
  const prompt=context.messages.find(m=>m.role==='user')!;
  const start=JSON.parse(typeof prompt.content==='string'?prompt.content:(prompt.content[0] as any).text);
  const action=step===0?['batch_read',{}]:step===1?['source_read',{source:source()}]:
   step===2?['read',{page:start.index}]:step===3?['edit_prepare',{page:start.index}]:step===4?['draft_write',{page:start.index,markdown:`---\nrequires: []\n---\n# Index\n\n${result('source_read').content}[^founding]\n\n[^founding]: ${source()}`}]:
   step===5?['publication_review',{summary:'Clarify purpose',explanation:'Keep the supplied founding meaning.',sources:[source()]}]:
   step===6?['publication_commit',{token:result('publication_review').token}]:
   step===7?['item_confirm',{item:1,result:'saved',pages:[start.index]}]:
   ['task_finish',{outcome:'success',completion:'The introduction was clarified.'}];
  const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step+1}`,name:action[0] as string,arguments:action[1] as any}],api:'openai-responses',provider:'simulation',model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
  const output=createAssistantMessageEventStream();output.push({type:'done',reason:'toolUse',message});return output;
 };
}
if(process.argv[1]?.endsWith('/recovery-fixture.ts')){
 // The tool effect commits at the outer delivery boundary. Kill after that
 // commit but before Pi Durable can record its result.
 const [path,task,hostPath,mode]=process.argv.slice(2);assert.ok(hostPath,'Supply this fixture’s explicit host resource state.');
 assert.ok(mode===undefined||mode==='resume','Expected crash (default) or resume mode.');
 const e=openUnitEngine(dirname(path));attachFixtureResources(e,hostPath);
 if(mode!=='resume'){const delivery=e.store.delivery.bind(e.store);e.store.delivery=(...args)=>{const result=delivery(...args);if((result as any)?.publication)process.kill(process.pid,'SIGKILL');return result as any;};}
 try{console.log(JSON.stringify(await runWorker(e,task,{...limits,stream:recoveryStream()})));}finally{e.close();}
}
