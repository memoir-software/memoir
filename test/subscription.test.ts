import test from 'node:test';
import assert from 'node:assert/strict';
import { createModels,type Context } from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { subscriptionPayload } from '../src/chatgpt-connection.ts';

// Exercise the installed Pi serializer and stream parser with a mock transport.
// No credentials, provider requests, or subscription usage are involved.
test('Pi subscription requests retain history, namespace tools, and parse completed tool calls',async()=>{
 const models=createModels();models.setProvider(openaiProvider());
 const model=models.getModel('openai','gpt-5.5');assert.ok(model);
 const context:Context={systemPrompt:'{"role":"memory","requiredSystemEntry":"sys_memory"}',messages:[{role:'user',content:'fictional assignment',timestamp:1}],tools:[{name:'read',description:'Read a page.',parameters:{type:'object',properties:{page:{type:'string'}},required:['page']}}]};
 let requestCount=0;
 const stream=models.streamSimple(model,context,{
  apiKey:'fictional-oauth-token',reasoning:'medium',maxRetries:0,onPayload:subscriptionPayload,
  fetch:async(input,init)=>{
   requestCount++;assert.equal(String(input),'https://api.openai.com/v1/responses');
   const p=JSON.parse(String(init?.body));
   assert.equal(p.store,false);assert.equal(p.stream,true);
   assert.equal(p.reasoning.effort,'medium');
   for(const key of ['truncation','max_output_tokens','temperature','previous_response_id','prompt_cache_retention'])assert.equal(key in p,false);
   assert.equal(p.input[0].role,'developer');assert.ok(JSON.stringify(p.input).includes('fictional assignment'));
   assert.equal(p.tools[0].type,'namespace');assert.equal(p.tools[0].name,'memoir');assert.equal(p.tools[0].tools[0].name,'read');
   const item={type:'function_call',id:'fc_fixture',call_id:'call_fixture',name:'read',namespace:'memoir',arguments:'{"page":"sys_memory"}',status:'completed'};
   const events=[
    {type:'response.output_item.added',output_index:0,item:{...item,arguments:'',status:'in_progress'}},
    {type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:item.arguments},
    {type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response:{id:'resp_fixture',status:'completed',output:[item],usage:{input_tokens:120,output_tokens:20,total_tokens:140}}}
   ];
   return new Response(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}});
  }
 });
 const result=await stream.result();assert.equal(requestCount,1);assert.equal(result.stopReason,'toolUse');
 const call=result.content.find(c=>c.type==='toolCall');assert.ok(call);assert.equal(call.name,'read');assert.equal(call.namespace,'memoir');assert.deepEqual(call.arguments,{page:'sys_memory'});assert.equal(result.usage.totalTokens,140);
 context.messages.push(result,{role:'toolResult',toolCallId:call.id,toolName:call.name,content:[{type:'text',text:'complete fictional page body'}],isError:false,timestamp:2});
 const next=models.streamSimple(model,context,{apiKey:'fictional-oauth-token',maxRetries:0,onPayload:subscriptionPayload,fetch:async(_input,init)=>{
  requestCount++;const p=JSON.parse(String(init?.body));
  assert.ok(JSON.stringify(p.input).includes('fictional assignment'));
  assert.equal(p.input.find((i:any)=>i.type==='function_call').namespace,'memoir');
  assert.equal(p.input.find((i:any)=>i.type==='function_call_output').output,'complete fictional page body');
  return new Response('event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response:{id:'resp_second',status:'completed',output:[],usage:{input_tokens:180,output_tokens:1,total_tokens:181}}})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
 assert.equal((await next.result()).stopReason,'stop');assert.equal(requestCount,2);
});

test('subscription adapter rejects unsupported tools and missing full history',()=>{
 assert.throws(()=>subscriptionPayload({input:'a shortcut'}),/complete input history/);
 assert.throws(()=>subscriptionPayload({input:[],tools:[{type:'tool_search'}]}),/Only Memoir function tools/);
});

test('Pi does not report success for a subscription rejection or an interrupted stream',async()=>{
 const models=createModels();models.setProvider(openaiProvider());const model=models.getModel('openai','gpt-5.5');assert.ok(model);
 for(const body of ['', 'event: response.failed\ndata: '+JSON.stringify({type:'response.failed',response:{status:'failed',error:{code:'subscription_sharing_usage_unavailable',message:'Fictional unavailable subscription'}}})+'\n\n']) {
  let calls=0;
  const result=await models.streamSimple(model,{messages:[{role:'user',content:'fictional',timestamp:1}]},{apiKey:'fictional-oauth-token',maxRetries:0,onPayload:subscriptionPayload,fetch:async()=>{calls++;return new Response(body,{headers:{'content-type':'text/event-stream'}});}}).result();
  assert.equal(calls,1);assert.equal(result.stopReason,'error');assert.ok(result.errorMessage);
 }
});
