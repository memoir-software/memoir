import {Agent,type AgentTool} from '@earendil-works/pi-agent-core';
import {Type} from 'typebox';
import type {Engine} from './engine/core.ts';
import type {RunnerOptions} from './runner.ts';
import {ContextAdmission} from './context.ts';
import {fail} from './store.ts';
import {recordDogfoodHost,dogfoodStatus} from './test-feedback.ts';
import {resolveJson} from './content.ts';
import {MemoryBridge} from './memory-bridge.ts';

/** Isolated external-reader test adapter, not the production external host.
 * It gives each actor its own session, real role preparation and sealed tools.
 * The supervisor retains events and judges answers against source material.
 */
export async function runReaderTrial(e:Engine,accountToken:string,memoir:string,index:string,
 questions:string[],options:Omit<RunnerOptions,'charge'|'testMode'|'maxCalls'|'durable'> & {maxCalls:number;onEvent?:(event:unknown)=>void}) {
 if(!questions.length||!Number.isSafeInteger(options.maxCalls)||options.maxCalls<1)fail('run_limits');
 if(options.model.contextWindow<options.contextCeiling)fail('model_context_capacity');
 const context=crypto.randomUUID(),bridge=new MemoryBridge(e,accountToken,true),session=bridge.hostReader(context);
 // Use the connection's issued name, not the memoir's display title, for every
 // actionable identity presented to the reader.
 const memoirName=bridge.hostMemoirBindings(context).find(binding=>binding.memoir===memoir)?.name;
 if(!memoirName)fail('memoir_unavailable');
 const admission=new ContextAdmission(options.contextCeiling,options.responseReserve??3200);
 const events:unknown[]=[];const answers:string[]=[];
 const record=(event:unknown)=>{events.push(event);options.onEvent?.(event);};
 let calls=0,complete=false,fault:string|null=null;
 let turnAnswered=false;
 const answer=(text:string)=>{
  if(!text.trim())fail('text_required');
  if(turnAnswered)fail('reader_question_already_answered');
  if([session.entry,'sys_testing',index].some(page=>e.preparationStatus(session.token,page).some(p=>!p.delivered)))fail('reader_preparation');
  if(answers.length===questions.length-1&&!dogfoodStatus(e,session.session).reflected)fail('test_final_reflection_missing');
  answers.push(text);turnAnswered=true;if(answers.length===questions.length)complete=true;
  return {recorded:true,question:answers.length,complete};
 };
 const host='Memoir isolated reader trial (Pi)';
 recordDogfoodHost(e,context,host);
 const tool=(name:string,description:string,properties:any,execute:(a:any)=>unknown):AgentTool=>({
  name,label:name,description,parameters:Type.Object(properties,{additionalProperties:false}),executionMode:'sequential',
  execute:async(call,a)=>({content:[{type:'text',text:JSON.stringify(execute({...a as object,call}))}],details:{}})
 });
 // Every model-facing command shares the outside names and error boundary.
 const outside=(name:string):AgentTool['execute']=>async(call,a:any)=>{
  const args=name==='startup'?a:{memoir:memoirName,...a,...(typeof a?.page==='string'&&a.page.startsWith('sys_')?{memoir:'system',page:a.page.slice(4)}:{})};
  const result=await bridge.callAsync(name,args,context,call);
  if('isError' in result&&result.isError)throw Error(result.content.map(c=>c.text).join('\n'));
  return {...result,details:{}};
 };
 // The trial selects capabilities, but the outside bridge owns their teaching
 // and schemas. Only memoir selection differs: this single-memoir adapter can
 // supply its issued default, as outside() does for execution. Startup has
 // no memoir argument and keeps its canonical schema.
 const capabilities=new Set(['startup','read','preparation','find','source_read','source_reference','unsent','task_inspect','contribute','feedback','send']);
 const tools:AgentTool[]=bridge.list().filter(t=>capabilities.has(t.name)).map(t=>({
  name:t.name,label:t.name,description:t.description,
  parameters:Type.Object({...t.inputSchema.properties,...(t.inputSchema.properties.memoir?{memoir:Type.Optional(t.inputSchema.properties.memoir)}:{})},{additionalProperties:false}),
  executionMode:'sequential',execute:outside(t.name)
 }));
 tools.push(tool('trial_answer','Return the answer to the current question. The last answer requires a retained final test reflection.',{answer:Type.String()},a=>answer(a.answer)));
 const systemPrompt={role:'external',host,model:{id:options.model.id,provider:options.model.provider},memoir:memoirName,requiredSystemEntry:session.entry,startup:{operation:'startup'}};
 record({type:'trial_setup',systemPrompt,
  tools:tools.map(t=>({name:t.name,description:t.description,parameters:t.parameters}))});
 const agent=new Agent({
  initialState:{model:options.model,thinkingLevel:options.thinkingLevel,
   systemPrompt:JSON.stringify(systemPrompt),tools},
  toolExecution:'sequential',
  streamFn:async(model,context,opts)=>{
   if(fault)fail('reader_trial_fault',fault);
   if(calls>=options.maxCalls)fail('run_limit');
   const decision=admission.inspect(context.messages);record({type:'context_admission',decision});
   if(!decision.admitted)fail('context_admission');
   calls++;record({type:'model_request',call:calls,model:model.id,provider:model.provider,thinkingLevel:options.thinkingLevel,messages:context.messages});
   return options.stream(model,context,{...opts,maxTokens:Math.min(model.maxTokens,decision.responseReserve)});
  },
  beforeToolCall:async()=>fault||complete?{block:true,reason:fault??'trial_complete',terminate:true}:undefined,
  afterToolCall:async({toolCall,isError})=>{if(toolCall.name==='trial_answer'&&!isError){turnAnswered=true;return {terminate:true};}return undefined;},
  finishTurn:async({message})=>{
   if(turnAnswered||fault)return {action:'end'};
   // A native final reply is also an answer. Do not harvest thinking, partial
   // responses or prose accompanying tool calls; apply the same gates as the tool.
   if(message.stopReason==='stop'&&!message.content.some(part=>part.type==='toolCall')){
    try{answer(message.content.filter(part=>part.type==='text').map(part=>part.text).join('\n'));}
    catch(error){fault=String(error);}
    return {action:'end'};
   }
   return undefined;
  }
 });
 agent.subscribe(event=>{
  record(structuredClone(event));
  if(event.type==='message_end'&&event.message.role==='assistant'){
   const message=event.message;
   if(message.stopReason==='error'||message.stopReason==='aborted'){fault=message.errorMessage??message.stopReason;return;}
   try{admission.observe(agent.state.messages,message.usage.totalTokens);
    if(message.usage.totalTokens>=options.contextCeiling)fault='context_boundary';
   }catch(error){fault=String(error);}
  }
 });
 try{
  for(let question=0;question<questions.length;question++){
   turnAnswered=false;
   await agent.prompt(question===0?JSON.stringify({memoir:memoirName,index:e.store.get(index)!.data.name,required:[session.entry,'sys_testing'],question:questions[question],testMode:{enabled:true,feedback:{operation:'feedback'},finalReflectionRequired:true,answer:'trial_answer'}}):questions[question]);
   if(fault||answers.length!==question+1)break;
  }
 }catch(error){fault=String(error);}
 const feedback=e.store.db.prepare("SELECT data,refs FROM events WHERE subject=? AND type='test_feedback' ORDER BY seq").all(session.session).map(event=>resolveJson(e.store.db,event));
 return {session:session.session,calls,complete:complete&&!fault,fault,answers,feedback,events,messages:agent.state.messages};
}
