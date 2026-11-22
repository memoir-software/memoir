import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {Engine,type Task} from '../../src/engine/core.ts';
import {citations} from '../../src/pages.ts';
import {scriptedNames} from '../../tools/scripted-names.ts';
import {runConfiguredWorker} from '../../src/configured-runner.ts';
import {runDurableWorker} from '../../src/durable-runner.ts';
import {selectionForWorkload,workloadForRole,type RuntimeConfig} from '../../src/runtime-config.ts';
import type {ResolvedInference} from '../../src/inference.ts';
import type {AttemptFact} from '../../src/inference-attempt.ts';
import type {ExecuteWorker,ProcessingConfig} from '../../src/local-processing.ts';

/** The duration limit is only a hang guard: a full suite on a loaded machine
 * takes many times longer than one file alone, and a tight guard stops correct
 * work with `duration_limit`. Tests of the limit itself set their own. One
 * turn at a time keeps scripted orderings exact; tests of parallel turns set
 * more, up to the default of eight. */
export const fixtureConfig={version:1,parallelTurns:1,runtime:'unused.json',privateStateRoot:'unused-private',resource:'fixture-resource',accounting:{kind:'configured-per-call',microdollars:1},
  limits:{maxRuns:40,maxCalls:1000,maxCallsPerRun:100,contextCeiling:100000,responseReserve:4096,durationMs:300_000,recoveryIntervalMs:500}} satisfies ProcessingConfig;
const defaultModel:Model<Api>={id:'local-script',name:'Scripted local mechanics',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
export type Action={name:string;arguments:any};
export type ScriptAction=(context:any)=>Action;
const call=(name:string,args:any)=>()=>({name,arguments:args});
const result=(context:any,name:string)=>JSON.parse(context.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
const markdown=(body:string)=>`---\nrequires: []\n---\n# Index\n\n${body}`;
export function preparation(e:Engine,pages:string[]){
  const all:string[]=[],seen=new Set<string>();
  const visit=(id:string)=>{if(seen.has(id))return;seen.add(id);const p=e.store.get(id)!.data;if(p.parent)visit(p.parent);for(const r of p.memoir==='system'?p.requires??[]:[])visit(r);all.push(id);};
  for(const p of pages)visit(p);return all;
}
/** This is a deterministic provider fixture, not a semantic-quality test. Every
 * write, reply, wait and verdict still goes through the released sealed tools. */
export function scriptedExecutor(options:{
  /** Parsed private runtime, resolved by a fictional connection. No catalog, credential or network access. */
  runtime?:RuntimeConfig;
  delayMs?:number;confirmScriptedCitationRemovals?:boolean;resolve?:(engine:Engine,task:string)=>Promise<void>;memoryBody?:(engine:Engine,task:string)=>string;buildActions?:(engine:Engine,task:string)=>ScriptAction[]|undefined;
  /** Awaited before each scripted answer, with that answer's step; crash drills hang or kill here. */
  beforeAnswer?:(engine:Engine,task:string,step:number)=>Promise<void>|void;
  /** A provider failure instead of this scripted answer: the adapter facts it observed and its error text. */
  failAnswer?:(engine:Engine,task:string,step:number)=>{facts:AttemptFact[];errorMessage:string}|undefined}={}):ExecuteWorker{
  const scripts=new Map<string,((c:any)=>Action)[]>();
  return async(e,task,limits)=>{
    const t=e.store.get<Task>(task)!,home=e.store.get(t.memoir)!.data,index=home.index;
    const selected=options.runtime?selectionForWorkload(options.runtime,workloadForRole(t.data.role)):undefined;
    const model:Model<Api>=selected?{...defaultModel,id:selected.model,provider:options.runtime!.connections[selected.connection].provider,reasoning:true}:defaultModel;
    let actions=scripts.get(task)??options.buildActions?.(e,task);
    if(!actions){
      actions=preparation(e,[`sys_${t.data.role}`,...t.data.required,index,...(t.data.role==='editor'?['sys_editor-work',e.store.get(home.editor)!.data.index]:[])]).map(page=>call('read',{page}));
      const batch=t.data.batch?e.store.get(t.data.batch)!:undefined,items:{item:number;text:string;kind?:string}[]=batch?.data.items??[];
      if(t.data.role==='editor'){
        throw new Error('A direct editor fixture needs explicit buildActions for its claimed condition.');
      }else if(t.data.role==='reviewer'){
        actions.push(call('review_stage',{}),call('review_page',{version:'old',page:index}),call('review_page',{version:'proposed',page:index}),
          c=>({name:'review_verdict',arguments:{review:result(c,'review_stage').review,approved:true,findings:{original:'Compared retained old index.',preservation:'Prior text remains.',connections:'Preparation and links remain.'}}}));
      }else{
        const sources=[...(batch?.data.sources??[])];
        if(options.memoryBody)for(const source of citations(e.store.get(index)!.data.body).values())if(!sources.includes(source))sources.push(source);
        if(t.data.assignmentSource)sources.push(t.data.assignmentSource);
        if(batch)actions.push(call('batch_read',{}));
        for(const source of sources)actions.push(call('source_read',{source}));
        // One ordinary report may carry both new memories and reader observations.
        const drafts=t.data.role==='report'&&(!!options.memoryBody||items.some(i=>i.text==='Remember the fictional delivery deadline.'));
        if(drafts){
          if(e.store.unit&&home.kind==='ordinary')actions.push(call('edit_prepare',{page:index}));
          actions.push(call('draft_write',{page:index,markdown:markdown(options.memoryBody?options.memoryBody(e,task):e.store.get(index)!.data.body.replace('This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.','The workshop record describes the arrangements people use when planning deliveries and other shared activities. It keeps each reported instruction with its source so staff can distinguish what was actually requested from assumptions made during a busy shift. Current guidance should explain the relevant conditions before someone relies on a deadline, while earlier information remains available as history. This index introduces that practical purpose and provides a common starting point for later contributions. More detailed subjects can develop as the workshop supplies knowledge that future readers will need.')+'\n\n'+
            (batch?'The fictional workshop accepts deliveries until 17:00.':'The fictional report was investigated; no further change is currently required.')+
            sources.map((s,i)=>`[^${task}-${i}]`).join('')+'\n\n'+sources.map((s,i)=>`[^${task}-${i}]: ${s}`).join('\n'))}));
        }
        // With nothing drafted, task_finish closes writing.
        if(drafts){
          actions.push(call('publication_review',{summary:'Fictional local processing check',explanation:'Retain supported information and preserve existing text.',sources}));
          actions.push(c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token,
            ...(options.confirmScriptedCitationRemovals?{intentionalCitationRemovals:result(c,'publication_review').warnings.map((w:any)=>w.id)}:{})}}));
        }
        for(const i of items)actions.push(call('item_confirm',drafts?{item:i.item,result:'saved',pages:[index]}:{item:i.item,result:'unchanged',reason:'Investigated the fictional reader observation.'}));
      }
      if(limits.testMode)actions.push(call('feedback',{text:'Scripted mechanics only; no independent model judgment or suggestions.'}));
      actions.push(call('task_finish',{outcome:'success',completion:'Completed the scripted local mechanics check.'}));scripts.set(task,actions);
    }
    scripts.set(task,actions);
    const inference:ResolvedInference={model,stream:async(_model,context,_options,observe)=>{
      if(options.delayMs)await new Promise(resolve=>setTimeout(resolve,options.delayMs));
      const results=context.messages.filter(m=>m.role==='toolResult');
      const last=results.findLast(m=>/^script-/.test(m.toolCallId));
      // A host pause can release either wait before its work finishes. On a
      // later intact-context resume, observe that same result before advancing.
      const waiting=['task_wait','wait'].includes(last?.toolName??'')&&!last?.isError&&last?.content.some(c=>c.type==='text'&&JSON.parse(c.text).processing==='attention_or_resource_pause');
      const n=last?Number(/^script-(\d+)/.exec(last.toolCallId)![1])+(last.isError||waiting?0:1):0;
      let action=actions![n]?.(context),toolId=`script-${n}-${results.length}`;
      if(last?.isError){
        const text=last.content.find(c=>c.type==='text')?.text;
        if(last.toolName==='publication_commit'&&text?.startsWith('{"error":"stale_review"')){
          if(results.at(-1)===last){
            for(const candidate of actions!){const command=candidate(context);if(command.name==='publication_review'){action=command;break;}}toolId=`repair-${n}-${results.length}`;
          }
        }else throw new Error(`Unexpected scripted tool refusal: ${last.toolName}: ${text}`);
      }
      if(!action)throw new Error(`Script exhausted: ${t.data.role} ${n}`);
      await options.beforeAnswer?.(e,task,n);
      const failure=options.failAnswer?.(e,task,n);
      if(failure){
        for(const fact of failure.facts)observe?.(fact);
        const error:AssistantMessage={role:'assistant',content:[],api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:failure.errorMessage,timestamp:Date.now(),
          usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
        const stream=createAssistantMessageEventStream();stream.push({type:'error',reason:'error',error});return stream;
      }
      // These facts come from the fixture's provider adapter, never model prose or Pi's default zeros.
      if(options.runtime)observe?.({type:'terminal',event:'response.completed',usagePresent:true,model:model.id,serviceTier:'scripted',usage:{input:100,output:10,cacheRead:0,cacheWrite:0}});
      const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:toolId,...action,arguments:scriptedNames(e,t.memoir,action.arguments)}],api:model.api,provider:model.provider,model:model.id,
        usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
      const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
    }};
    // Optional delayed fake connection exercises real configured startup without
    // credentials, HTTP or inference. The direct durable fixture uses the same native actor.
    if(options.runtime||options.resolve){
      const runtime:RuntimeConfig=options.runtime??{version:1,connections:{scripted:{adapter:'scripted',provider:'simulation',credentialRef:'unused'}},
        workloads:{scribe:{connection:'scripted',model:model.id,thinkingLevel:'off'},editor:{connection:'scripted',model:model.id,thinkingLevel:'off'},'system-test':{connection:'scripted',model:model.id,thinkingLevel:'off'}}};
      return runConfiguredWorker(e,task,runtime,new Map(Object.keys(runtime.connections).map(name=>[name,{resolve:async()=>{await options.resolve?.(e,task);return inference;}}])),limits);
    }
    return runDurableWorker(e,task,{...limits,...inference,thinkingLevel:'medium'});
  };
}
