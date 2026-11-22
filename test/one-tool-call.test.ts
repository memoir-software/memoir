import test from 'node:test';
import assert from 'node:assert/strict';
import {createModels,type AssistantMessage,type Models} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
import {apiKeyConnection} from '../src/api-key-connection.ts';
import {oneToolCallPayload} from '../src/runner.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {setup,runWorker,fixtureScribe} from './helpers.ts';

// Installed Pi serializer and stream parser with a mock transport: no
// credentials, provider requests or usage. The wire body is what OpenAI sees.
const models=createModels();models.setProvider(openaiProvider());
const model=models.getModel('openai','gpt-5.5')!;
const charge=(m:AssistantMessage)=>['error','aborted'].includes(m.stopReason)?null:1;
const event=(data:any)=>`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
function tool(name:string,args:any,n:number,namespace?:string){
 const item={type:'function_call',id:`fc_${n}`,call_id:`call_${n}`,name,arguments:JSON.stringify(args),...(namespace?{namespace}:{}),status:'completed'};
 return new Response([{type:'response.output_item.added',output_index:0,item:{...item,arguments:'',status:'in_progress'}},
  {type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:item.arguments},
  {type:'response.output_item.done',output_index:0,item},
  {type:'response.completed',response:{id:`resp_${n}`,status:'completed',output:[item],usage:{input_tokens:2000,output_tokens:100,total_tokens:2100}}}].map(event).join(''),
  {headers:{'content-type':'text/event-stream'}});
}
// A no-change memory task: two preparation reads, a note, a draft check and finish.
function transport(bodies:any[],namespace?:string):typeof globalThis.fetch{
 return async(_url,init)=>{
  const body=JSON.parse(String(init?.body));bodies.push(body);const n=bodies.length;
  const actions:([string,any]|[])[]=[['read',{page:'sys_index'}],['read',{page:'sys_memory'}],
   ['task_scratchpad',{text:'The fictional task needs no page changes.'}],['draft_list',{}],
   ['task_finish',{outcome:'success',completion:'Closed without changes.'}]];
  const [name,args]=actions[n-1] as [string,any];return tool(name,args,n,namespace);
 };
}
async function run(stream:InferenceStream){
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'launch');
  return await runWorker(e,t.task,{model,thinkingLevel:'medium',maxCalls:8,contextCeiling:32000,charge,stream});
 }finally{e.close();}
}

test('worker requests on the subscription route ask OpenAI for one tool call per response',async()=>{
 const inference=await chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:model.id,name:model.name}]}).resolve(model.id);
 const bodies:any[]=[],fetch=transport(bodies,'memoir');
 const result=await run((m,c,o,observe)=>inference.stream(m,c,{...o,fetch},observe));
 assert.equal(result.state,'finished');assert.equal(bodies.length,5);
 for(const body of bodies){
  assert.equal(body.parallel_tool_calls,false);
  // The subscription contract still applies after the one-call setting.
  assert.equal(body.tools[0].type,'namespace');assert.equal(body.store,false);assert.equal('max_output_tokens' in body,false);
 }
});

test('worker requests on the API-key route ask OpenAI for one tool call per response',async()=>{
 const bodies:any[]=[],fetch=transport(bodies);
 const inference=await apiKeyConnection(models as Models,'openai',async()=>'sk-fictional-key').resolve(model.id);
 const result=await run((m,c,o,observe)=>inference.stream(m,c,{...o,fetch},observe));
 assert.equal(result.state,'finished');assert.equal(bodies.length,5);
 for(const body of bodies){assert.equal(body.parallel_tool_calls,false);assert.equal(body.tools[0].type,'function');}
});

test('the one-call setting matches each provider request shape and leaves tool-free requests alone',()=>{
 const tools=[{type:'function',name:'read'}];
 for(const api of ['openai-responses','openai-completions','azure-openai-responses','openai-codex-responses'])
  assert.deepEqual(oneToolCallPayload({model:'m',tools,parallel_tool_calls:true},api),{model:'m',tools,parallel_tool_calls:false});
 assert.deepEqual(oneToolCallPayload({tools},'anthropic-messages'),{tools,tool_choice:{type:'auto',disable_parallel_tool_use:true}});
 assert.deepEqual(oneToolCallPayload({tools,tool_choice:{type:'any'}},'anthropic-messages'),{tools,tool_choice:{type:'any',disable_parallel_tool_use:true}});
 // OpenAI rejects parallel_tool_calls without tools; unknown shapes keep the runner refusal as their check.
 for(const payload of [{model:'m'},{model:'m',tools:[]},undefined])assert.deepEqual(oneToolCallPayload(payload,'openai-responses'),payload);
 assert.deepEqual(oneToolCallPayload({tools},'google-generative-ai'),{tools});
});
