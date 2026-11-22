/** Development-only Pi host for actual MemoryBridge tools. Not native-Claude evidence. */
import {Agent,type AgentTool} from '@earendil-works/pi-agent-core';
import {Type} from 'typebox';
import {randomUUID} from 'node:crypto';
import type {Engine} from '../src/engine/core.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {ContextAdmission} from '../src/context.ts';
import type {RunnerOptions} from '../src/runner.ts';
import {fail,id} from '../src/store.ts';

export async function runBridgeActor(e:Engine,credential:string,prompt:unknown,
 options:Omit<RunnerOptions,'charge'|'testMode'|'maxCalls'|'durable'> & {maxCalls:number} & {record?:(event:unknown)=>void}) {
 if(!Number.isSafeInteger(options.maxCalls)||options.maxCalls<1||options.model.contextWindow<options.contextCeiling)fail('run_limits');
 const context=JSON.stringify([randomUUID(),null]);
 let closed=false,reflected=false,calls=0,fault:string|null=null;
 const events:unknown[]=[],feedback:{text:string;final:boolean}[]=[];
 const record=(event:unknown)=>{const copy=structuredClone(event);events.push(copy);options.record?.(copy);};
 const bridge=new MemoryBridge(e,credential);
 const call=(name:string,args:unknown,key:string=randomUUID())=>bridge.call(name,args,context,key);
 const status=JSON.parse(call('status',{memoir:'memoir'}).content[0].text),reader=bridge.hostReader(context);
 status.session=reader.session;status.entry='external';
 if(status.error)throw Error(status.error);
 const requireTestPreparation=()=>{
  const result=JSON.parse(call('preparation',{memoir:'system',page:'testing'}).content[0].text);
  if(!Array.isArray(result)||result.some(page=>!page.delivered))fail('test_preparation_required','Read {memoir:"system",page:"testing"} and its preparation before closing the test.');
 };
 const tools:AgentTool[]=bridge.list().map(spec=>{
  return {name:spec.name,label:spec.name,description:spec.description,parameters:structuredClone(spec.inputSchema),executionMode:'sequential',
   execute:async(key,args)=>{
    const result=call(spec.name,args,key);
    record({type:'bridge_call',name:spec.name,arguments:args,result});
    // AgentTool errors must be thrown so Pi presents them as tool errors.
    if(result.isError)throw Error(result.content[0].text);
    return {...result,details:{}};
   }};
 });
 tools.push({name:'test_feedback',label:'test_feedback',description:'Retain observations about confusing guidance, difficult tools or missing capabilities. Give a final reflection before closing that names at least one system instruction, tool field, command or step that cost you time, misled you or was not needed for the task, or says none was.',
  parameters:Type.Object({text:Type.String({minLength:1}),final:Type.Boolean()},{additionalProperties:false}),executionMode:'sequential',execute:async(key,args:any)=>{
   if(!args.text.trim())fail('text_required');
   const entry={text:args.text,final:args.final};
   const receipt=e.store.effect(status.session,key,['test_feedback',entry],()=>{const feedback=id('feedback');e.store.event(reader.memoir,e.store.get(status.session)!.actor,'private',status.session,'test_feedback',{id:feedback,...entry,session:status.session,role:'external',run:'bridge-semantic-trial'},e.now());return {feedback,status:'retained',final:args.final};});
   feedback.push(entry);if(args.final)reflected=true;
   record({type:'test_feedback',...entry,...receipt});return {content:[{type:'text',text:JSON.stringify(receipt)}],details:{}};
  }});
 tools.push({name:'trial_finish',label:'trial_finish',description:'End this development test with an honest result after final test feedback.',parameters:Type.Object({result:Type.String({minLength:1})},{additionalProperties:false}),execute:async(_key,args)=>{
  requireTestPreparation();if(!reflected)fail('test_final_reflection_missing');closed=true;record({type:'trial_finish',...args as any});return {content:[{type:'text',text:'{"complete":true}'}],details:{}};
 }});
 const admission=new ContextAdmission(options.contextCeiling,options.responseReserve??3200);
 // This host exposes the bridge commands directly and supplies the context itself.
 const systemPrompt='Memoir: before anything else in this context, call startup and follow the pages it returns.';
 record({type:'startup',systemPrompt,prompt,status,tools:tools.map(({execute,...spec})=>spec),limits:{maxCalls:options.maxCalls,contextCeiling:options.contextCeiling}});
 const agent=new Agent({initialState:{model:options.model,thinkingLevel:options.thinkingLevel,systemPrompt,tools},toolExecution:'sequential',
  streamFn:async(model,ctx,opts)=>{
   if(fault)fail('trial_fault',fault);if(calls>=options.maxCalls)fail('run_limit');
   const decision=admission.inspect(ctx.messages);record({type:'context_admission',decision});if(!decision.admitted)fail('context_admission');
   calls++;record({type:'model_request',call:calls,model:model.id,provider:model.provider,thinkingLevel:options.thinkingLevel,messages:ctx.messages});
   return options.stream(model,ctx,{...opts,maxTokens:Math.min(model.maxTokens,decision.responseReserve)});
  },beforeToolCall:async()=>closed||fault?{block:true,reason:fault??'trial_closed',terminate:true}:undefined,
  afterToolCall:async()=>closed?{terminate:true}:undefined,
  finishTurn:async()=>closed||fault?{action:'end'}:undefined});
 agent.subscribe(event=>{
  // Completed messages retain reasoning, tool calls and results without every streaming delta.
  if(event.type==='message_end')record(event);
  if(event.type==='message_end'&&event.message.role==='assistant'){
   const message=event.message;
   if(['error','aborted'].includes(message.stopReason)){fault=message.errorMessage??message.stopReason;return;}
   try{admission.observe(agent.state.messages,message.usage.totalTokens);if(message.usage.totalTokens>=options.contextCeiling)fault='context_boundary';}catch(error){fault=String(error);}
  }
 });
 try{await agent.prompt(JSON.stringify({status,...prompt as any,required:[{memoir:'system',page:status.entry},{memoir:'system',page:'testing'}],testMode:{enabled:true,help:{memoir:'system',page:'testing'},feedback:'test_feedback',ongoingFeedback:true,finalReflectionRequired:true,finish:'trial_finish'}}));}catch(error){fault=String(error);}
 return {session:status.session,calls,complete:closed&&!fault,closed,fault,feedback,events,messages:agent.state.messages};
}
