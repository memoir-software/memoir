import {attachFixtureResources} from './helpers.ts';
/** The scripted end-to-end fixture for Memoir 0.2 (#551): a fictional
 * instance served on port 0, outside AIs that reach it only through the
 * Memoir MCP client's `/v1/mcp` as a host would, and the processor's dispatcher running every
 * scribe on the real durable runner with a scripted model. No provider is
 * called; every model turn is counted. The engine clock is the test's. */
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {mcpClient} from './direct-client.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import type {Scheduler} from '../src/scheduler.ts';
import {dispatcher,runWorker,markdown} from './helpers.ts';
import {scriptedNames} from '../tools/scripted-names.ts';

const key=()=>crypto.randomUUID();
const bakeryLead='This bakery record brings together the information staff use when planning opening, ordering supplies and preparing daily work. Contributions describe what their authors observed or what a named notice establishes, so a later shift can distinguish current arrangements from earlier instructions. The index introduces the shared record and keeps its practical purpose visible as new information arrives. More detailed subjects can develop their own pages when staff need them. Changes retain their evidence and qualifications rather than treating a reported arrangement as a guarantee about every future shift.';
const editorLead='The editor keeps decisions about the harbor bakery memoir here so that the next session can recover the reasons behind earlier work. Opening routines, supplier guidance and other material for staff belong in the bakery memoir. This record holds the editor’s choices about that guidance, the evidence that supported them and the circumstances that would justify revisiting them. A reader’s question may reveal a gap without establishing a new procedure. The editor can use the retained context to check what the bakery already knows and decide whether new evidence calls for a change.';
export const model:Model<Api>={id:'fictional-e2e-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',
  input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};

/** One tool result as an outside AI reads it: the first text parsed when it
 * is JSON, the raw texts, and any once-only notices the endpoint appended. */
export interface Result {json:any;text:string;notices:string[];isError:boolean;}
type Connection={endpoint:string;token:string};
/** An outside AI on one Memoir MCP client connection: startup issues its context ID. */
export class Outside {
  context?:string;
  private readonly connection:()=>Promise<Connection>;private id=0;
  constructor(connection:()=>Promise<Connection>){this.connection=connection;}
  async rpc(method:string,params?:unknown){
    const {endpoint,token}=await this.connection();
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},
      body:JSON.stringify({jsonrpc:'2.0',id:++this.id,method,params})});
    if(response.status!==200)throw Error(`${method}: HTTP ${response.status}`);
    const body=await response.json() as any;if(body.error)throw Error(`${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  }
  /** A fresh startup: a new context, as after compaction or in a new chat. */
  async startup(args?:Record<string,unknown>){
    const result=await this.raw('startup',args,null);
    this.context=contextIdFromText(result.text);if(!this.context)throw Error('startup returned no context ID');
    return result;
  }
  /** One memoir command with this context's ID; context:null sends none. */
  async raw(command:string,args?:Record<string,unknown>,context:string|null|undefined=this.context):Promise<Result>{
    const result=await this.rpc('tools/call',{name:'memoir',arguments:{command,...(context?{context}:{}),...(args?{arguments:args}:{})}});
    const texts=(result.content as any[]).filter(c=>c.type==='text').map(c=>c.text as string);
    let json:any;try{json=JSON.parse(texts[0]);}catch{}
    return {json,text:texts[0],notices:texts.slice(1),isError:!!result.isError};
  }
  /** A command that must succeed; its parsed result. */
  async call(command:string,args?:Record<string,unknown>){
    const result=await this.raw(command,args);
    if(result.isError)throw Error(`${command} was refused: ${result.text}`);
    return result.json;
  }
}

/** What one scripted scribe does, decided step by step from its transcript. */
export type Step=(c:{startup:any;last:any;task:any})=>{name:string;arguments:any;expectError?:string}|undefined;
export interface ScribeChoices {
  /** Explicit fictional knowledge selection; this script is not a semantic judge. */
  saveItem?:(item:{item:number;text:string})=>boolean;
  /** Explicitly select which items describe a curation observation. */
  recordIssue?:(item:{item:number;text:string})=>boolean;
  /** Outcome text for a retained reader observation. */
  outcome?:(report:{item:number;text:string})=>string;
  /** The background editor's steps in its first session (1) or a successor's. */
  editor?:(e:Engine,task:string,session:number)=>Step[];
  /** Explicit fixture review policy, using the actual delivered review packet. */
  reviewer?:(e:Engine,task:string)=>Step[];
}
const lastResult=(messages:any[])=>{const r=messages.findLast(m=>m.role==='toolResult');if(!r)return undefined;
  const text=r.content?.[0]?.text;try{return JSON.parse(text);}catch{return text;}};
const firstInput=(messages:any[])=>{const body=messages.find(m=>m.role==='user').content;return JSON.parse(typeof body==='string'?body:body[0].text);};

/** A current ordinary-scribe lifecycle. Each fixture explicitly identifies
 * knowledge to save; other contributions remain reader observations. No role
 * split or contribution-kind heuristic stands in for editorial judgment. */
function plan(e:Engine,task:string,choices:ScribeChoices):Step[]{
  const t=e.store.get(task)!,role=t.data.role as string;let batch:any,index:string;
  if(role==='editor')return choices.editor?.(e,task,e.store.list('session',{parent:task}).length+1)??[];
  if(role==='reviewer'&&choices.reviewer)return choices.reviewer(e,task);
  if(!t.data.batch)return [()=>({name:'task_finish',arguments:{outcome:'success',completion:'Checked the fictional assignment; nothing needed changing.'}})];
  const selected=()=>batch.items.filter((i:any)=>choices.saveItem?.(i)??false);
  const each=(make:(item:{item:number;text:string})=>{name:string;arguments:any}|undefined):Step[]=>{let n=0;
    return Array.from({length:50},()=>()=>{const item=batch.items[n++];return item?make(item):undefined;});};
  return [
    ()=>(index=e.store.get(t.memoir)!.data.index,{name:'batch_read',arguments:{limit:16000}}),
    ({last})=>{if(!last.complete)throw Error('Fixture report exceeds its explicit full-batch delivery');batch=JSON.parse(last.text);return undefined;},
    ()=>selected().length?{name:'source_read',arguments:{source:batch.sources[0].source}}:undefined,
    ()=>({name:'read',arguments:{page:index}}),
    ()=>selected().length?{name:'edit_prepare',arguments:{page:index}}:undefined,
    ()=>{if(!selected().length)return undefined;const page=e.store.get(index)!.data;
      const body=page.body.replace('This memoir preserves useful knowledge learned through work. Its organization will grow as contributions arrive.',bakeryLead)
        .replace('This is my private memory of decisions, reasons and unresolved concerns as this memoir’s editor.',editorLead);
      return {name:'draft_write',arguments:{page:index,markdown:markdown(page.title,`${body}\n\n${selected().map((i:any)=>i.text).join(' ')}[^e2e-${task.slice(-6)}]\n\n[^e2e-${task.slice(-6)}]: ${batch.sources[0].source}`)}};},
    ()=>selected().length?{name:'publication_review',arguments:{summary:'Save fictional knowledge',explanation:'Integrate the fixture-selected knowledge with its supplied evidence.',sources:[batch.sources[0].source]}}:undefined,
    ({last})=>selected().length?{name:'publication_commit',arguments:{token:last.token}}:undefined,
    ...each(item=>({name:'item_confirm',arguments:choices.saveItem?.(item)?{item:item.item,result:'saved',pages:[index]}:{item:item.item,result:'unchanged',reason:'Retained this reader observation without a page change.'}})),
    ...(e.batches.sessionReport(task)?each(item=>choices.recordIssue?.(item)===false?undefined:{name:'curation_issue',arguments:{page:index,observation:item.text,outcome:choices.outcome?.(item)??'Fictional experience retained with this report.',items:[item.item]}}):[]),
    ()=>({name:'task_finish',arguments:{outcome:'success',completion:`Handled ${batch.items.length} fictional contributions in one report, with ${selected().length?'one publication':'no page change'}.`}})
  ];
}
/** The scripted model: steps that return undefined are skipped. */
export function scripted(e:Engine,task:string,choices:ScribeChoices,turns:{count:number},steps=plan(e,task,choices)):InferenceStream{
  let at=0,issued=0,expectedError:string|undefined;
  return (m,context)=>{
    turns.count++;
    const messages=context.messages as any[],last=messages.findLast(m=>m.role==='toolResult'),result=lastResult(messages);
    if(expectedError?result?.error!==expectedError:last?.isError||result?.error){
      const role=e.store.get(task)!.data.role;
      const received=result?.error??(last?.isError?'an unstructured error':'success');
      const detail=JSON.stringify(result)?.slice(0,400);
      const message=`${role} fixture tool call ${issued} (${last?.toolName??'unknown tool'}): expected ${expectedError??'success'}, received ${received}.${detail?' '+detail:''}`;
      console.error(message);throw Error(message);
    }
    const c={startup:firstInput(messages),last:result,task:e.store.get(task)};
    let action;while(at<steps.length&&!(action=steps[at++](c)));
    expectedError=action?.expectError;
    if(action)issued++;
    const message:AssistantMessage={role:'assistant',content:action?[{type:'toolCall',id:`call-${turns.count}`,name:action.name,arguments:scriptedNames(e,e.store.get(task)!.memoir,action.arguments)}]:[{type:'text',text:'Done.'}],
      api:'openai-responses',provider:'simulation',model:m.id,stopReason:action?'toolUse':'stop',timestamp:Date.now(),
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:1000+turns.count,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:action?'toolUse':'stop',message});return stream;
  };
}

export interface InstanceOptions {
  testMode?:boolean;
  /** Run the background editor for the first memoir. */
  editor?:boolean;
  capacity?:number;scheduler?:Scheduler;
  choices?:ScribeChoices;
  /** Hold every task the dispatcher starts until release() (scheduler capacity). */
  gate?:boolean;
}
/** A fictional instance: an owner of the first memoir, a contributor, the
 * served endpoint and the dispatcher over every memoir. */
export async function instance(options:InstanceOptions={}){
  const dir=mkdtempSync(join(tmpdir(),'memoir-e2e-'));let clock=Date.parse('2026-10-20T09:00:00.000Z');
  const {engine:e,unit}=createUnitInstallation(join(dir,'unit'),'Fictional harbor bakery',key(),null,{now:()=>new Date(clock).toISOString(),systemPages:loadSystem()});
  const resources=attachFixtureResources(e,join(dir,'host.sqlite'));e.attachFeedbackState(resources);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},owner=e.createAccount(m.memoir,'Fictional baker',true),contributor=e.createAccount(m.memoir,'Fictional apprentice');
  e.fund(m.memoir,1_000_000,key());
  const server=createMemoryService(e,{testMode:options.testMode});server.listen(0,'127.0.0.1');await once(server,'listening');
  const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  // One Memoir MCP client per credential, created when an outside AI first uses it.
  const clients=new Map<string,ReturnType<typeof mcpClient>>(),client=(token:string)=>{if(!clients.has(token))clients.set(token,mcpClient(commands,token));return clients.get(token)!;};
  const turns={count:0},started:string[]=[],errors:unknown[]=[];let executing=0,peak=0,release!:()=>void;
  let gate=options.gate?new Promise<void>(r=>{release=r;}):Promise.resolve();
  const run=async(task:string)=>{
    started.push(task);executing++;peak=Math.max(peak,executing);
    try{
      await gate;
      const result=await runWorker(e,task,{model,thinkingLevel:'medium',stream:scripted(e,task,options.choices??{},turns),maxCalls:64,contextCeiling:100000,charge:()=>1});
      // A handoff ends this run; the dispatcher starts the successor.
      const t=e.store.get(task)!;if(result.state!=='finished'&&!(t.state==='pending'&&t.data.handoff))throw Error(`task ${task} ended ${result.state}: ${result.reason??''} ${JSON.stringify(e.store.list('incident').map(i=>i.data))}`);
    }finally{executing--;}
  };
  const host=dispatcher(e,m.memoir,run,(id,error)=>errors.push({id,error}),
    {capacity:options.capacity??8,...(options.scheduler?{scheduler:options.scheduler}:{}),...(options.editor?{}:{ordinary:[]})});
  return {e,m,owner,contributor,commands,host,turns,started,errors,dir,
    get executing(){return executing;},get peak(){return peak;},
    release(){release?.();gate=Promise.resolve();},
    now:()=>new Date(clock).toISOString(),advance(ms:number){clock+=ms;},
    outside:(token=owner.token)=>new Outside(()=>client(token)),
    /** The server's context ID behind an outside AI's client context. */
    async serverContext(ai:Outside,token=owner.token){return (await client(token)).serverContext(ai.context!);},
    /** Let the dispatcher start and finish everything pending. */
    async settle(){await host.reconcile();await host.idle();},
    async close(){host.dispose();for(const c of clients.values())await (await c).close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});e.close();}};
}
export type Instance=Awaited<ReturnType<typeof instance>>;
