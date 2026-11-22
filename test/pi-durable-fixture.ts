import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {markdown} from './helpers.ts';
import assert from 'node:assert/strict';

/** Two fictional models of one provider, so a resumed session can switch. */
export const fictionalModel=(id:string):Model<Api>=>({id,name:id,api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',
  input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000});
export const durableBody='A fictional lighthouse keeper logs the evening fog at Harrow Point. The station keeps these observations so that a later watch can understand what the previous keeper saw, rather than treating an isolated note as a forecast. Each entry describes conditions at the point during that watch; it does not establish conditions along the rest of the coast or promise how the weather will change. The evening observation belongs in this local record beside the station’s purpose and the limits of its evidence. Future keepers can compare later observations with it while preserving the distinction between a recorded sighting and an explanation of its cause.';
const results=(messages:any[])=>messages.filter(m=>m.role==='toolResult'&&!m.isError&&!m.toolCallId?.startsWith('guidance-'));
const last=(messages:any[])=>JSON.parse(results(messages).at(-1).content[0].text);
/** Count scenario operations independently of explicitly requested guidance.
 * Both the actor and the subprocess crash hook use these same boundaries. */
export const durableStep=(messages:any[])=>results(messages).length;
/** A standalone ordinary scribe that edits the index once and finishes. This
 * recovery fixture does not exercise batch intake, confirmations or replies.
 * Each step is chosen
 * from the transcript alone, so a resumed process continues the same work.
 * Tool call IDs are unique per process, as a provider's would be. `index` is
 * the page's name, as the scribe's tools name it. */
export function durableScript(index:string,title:string,observe?:{step?:(step:number,model:string)=>void;midRequest?:(step:number)=>boolean;instructionUpdate?:boolean}):InferenceStream {
  return (model,context)=>{
    const messages=context.messages as any[];
    let completed=0,deferredCount=0;
    for(const message of messages.filter(m=>m.role==='toolResult')){
      const value=JSON.parse(message.content[0].text);
      // Only the instruction-update drill expects a refused proposal. It must
      // retry that draft after reading the changed teaching, not advance it.
      const deferred=observe?.instructionUpdate&&completed===4&&deferredCount===0&&message.isError&&message.toolName==='draft_write'&&value.error==='instructions_updated';
      assert.ok(deferred||!message.isError&&!value.error&&value.status!=='withheld',
        `Unexpected durable fixture result for ${message.toolName}: ${message.content[0].text}`);
      if(deferred)deferredCount++;
      else if(!message.toolCallId?.startsWith('guidance-'))completed++;
    }
    const step=durableStep(messages);
    observe?.step?.(step,model.id);
    const actions=[
      ()=>({name:'read',arguments:{page:'sys_index'}}),
      ()=>({name:'read',arguments:{page:'sys_report'}}),
      ()=>({name:'read',arguments:{page:index}}),
      ()=>({name:'edit_prepare',arguments:{page:index}}),
      ()=>({name:'draft_write',arguments:{page:index,markdown:markdown(title,durableBody)}}),
      ()=>({name:'publication_review',arguments:{summary:'Fog log',explanation:'Adds the fictional fog observation to the index.',sources:[]}}),
      ()=>({name:'publication_commit',arguments:{token:last(messages).token}}),
      ()=>({name:'task_finish',arguments:{outcome:'success',completion:'The fictional fog observation is published.'}})
    ];
    // This scripted actor chooses later instruction reads explicitly. They
    // do not advance the underlying edit/publication scenario's crash steps.
    const pending=new Map<string,any>();
    for(const message of messages)try{
      const value=JSON.parse(message.role==='user'?message.content:message.role==='toolResult'?message.content[0].text:'null');
      for(const read of value?.requiredReads??[])pending.set(read.arguments.page,read);
      if(message.role==='toolResult'&&message.toolName==='read'&&!message.isError&&value?.status==='delivered')pending.delete(value.page);
    }catch{}
    const guidance=pending.values().next().value;
    const action=guidance?{name:'read',arguments:guidance.arguments}:actions[step]?.();
    const message:AssistantMessage={role:'assistant',content:action?[{type:'toolCall',id:guidance?`guidance-${messages.length}-${process.pid}`:`call-${step}-${process.pid}`,name:action.name,arguments:action.arguments}]:[{type:'text',text:'Done.'}],
      api:'openai-responses',provider:'simulation',model:model.id,stopReason:action?'toolUse':'stop',timestamp:Date.now(),
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:1000+step*500,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    const stream=createAssistantMessageEventStream();
    if(observe?.midRequest?.(step)){
      // Stream a partial answer and never finish it: the process dies mid-request.
      const partial={...message,content:[{type:'text' as const,text:'Checking the draft'}]};
      stream.push({type:'start',partial});stream.push({type:'text_start',contentIndex:0,partial});
      stream.push({type:'text_delta',contentIndex:0,delta:'Checking the draft',partial});
      return stream;
    }
    stream.push({type:'done',reason:action?'toolUse':'stop',message});return stream;
  };
}
