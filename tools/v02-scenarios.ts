import {HostState} from '../src/host-state.ts';
/** Fictional assistant scenarios originating in Memoir 0.2 (#552). A model
 * plays the outside assistant through the Memoir MCP client's `/v1/mcp`, as a host would, and the
 * dispatcher runs real scribes on the configured connection. Each scenario
 * gets its own fictional instance, seeded by script, whose clock the harness
 * moves forward to make a context idle. Evidence goes to OUTPUT, outside Git.
 *   node tools/v02-scenarios.ts scripted OUTPUT [SCENARIO...]
 *   node tools/v02-scenarios.ts run OUTPUT PRIVATE_STATE_ROOT [--assistant WORKLOAD] [--baseline CHECKOUT] [SCENARIO...]
 *   node tools/v02-scenarios.ts compare OUTPUT...
 * `scripted` drives a scripted assistant and scripted scribes and calls no
 * provider. `run` uses runtime.json: the system-test workload, or the named
 * one, plays the assistant, and each scribe role uses its own workload.
 * `--baseline` runs the same person turns and checks against another
 * checkout's server and scribes (the 0.1.68 release b01da52), one child
 * process per scenario (tools/v02-scenarios-0168.ts). `compare` tabulates
 * the pass rate of each check over several OUTPUT directories, by
 * configuration. Costs are Pi's API-price estimates, not provider charges. */
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Agent,type AgentMessage,type AgentTool,type StreamFn} from '@earendil-works/pi-agent-core';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {loadRuntimeConfig,type RuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference,type InferenceConnection} from '../src/inference.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {runDurableWorker} from '../src/durable-runner.ts';
import {contextIdFromText} from '../src/context-id.ts';
import type {Page} from '../src/pages.ts';
import type {Batch} from '../src/engine/batches.ts';
import {seedTrial,type TrialSeed} from './trial-scenario.ts';
import assert from 'node:assert/strict';
import {scripted,model as scriptedModel} from '../test/e2e-fixture.ts';
import {action,assignedWork,publishCandidate,readPage,reviewCandidate,saveMemory,steps,type Story} from '../test/manager-script.ts';
import {mcpClient} from '../test/direct-client.ts';

export const key=()=>crypto.randomUUID();
export const minute=60_000;
/** Progress lines when run from the command line. */
let verbose=false;
export const setVerbose=(on:boolean)=>{verbose=on;};
export const log=(line:unknown)=>{if(verbose)console.log(JSON.stringify(line));};

// The fictional starting memory. Risograph and Operations disagree on the
// opening time on purpose (scenario report-outcome); Delivery sits beside
// Operations for the owner to move (scenario owner-reorganization).
export const seed:TrialSeed={indexBody:'Alder print workshop memory: how the fictional community print studio runs, for its staff and volunteers. Volunteers use this handbook to get ready for a shift, receive material, and find the references for keeping equipment in service. Each area describes decisions that belong to that part of the work and gives the person coming on duty a place to start. A procedure can be a general rule or a local instruction for a particular station, so check its scope before using it somewhere else. Keep this index directed toward the questions a new volunteer is likely to ask.',pages:[
  {title:'Operations',opener:'explains opening, shifts and handovers.',body:'Operations covers opening, shift handover and equipment checks. The studio opens at 09:00 on weekdays. Mara coordinates each shift. Each handover records who gave and received the keys; an absent person must not be signed for. The handover record lets a volunteer pick up work begun during an earlier shift and see who was present at the transfer. Review it when taking responsibility for the studio, especially when another volunteer started the equipment checks. If a check is still pending, mention what remains to be done so the next person can complete it without assuming it happened.'},
  {title:'Delivery',opener:'explains delivery timing and the receiving record.',body:'Deliveries must end by 17:00, except on Sundays, which have no cutoff. Use loading bay B and record the item label and delivery date in the blue receipt book. This page is for volunteers receiving packages and for people arranging a drop-off. The receiving record connects a physical package to the day on which it reached the workshop. Use the label already on the package when making the entry, so a volunteer on a later shift can match it to the record. The bay is where the transfer takes place; supplies may then be moved to the person or station responsible for them.'},
  {title:'Risograph',opener:'explains risograph care.',body:'The risograph needs thirty minutes to warm up, so the studio opens at 08:00 on weekdays. Use only soy-based ink cartridges. This page describes how volunteers prepare the risograph before starting a print job. Warming the machine belongs to setup and takes time before the first sheet is ready, so allow for it when planning a session. Keep the instructions for the machine with its supply guidance so a volunteer who is about to start can check which cartridge belongs there. Ask the shift coordinator when some part of the setup has already happened and the record is unclear.'},
  {title:'Paper supply',opener:'explains where paper comes from.',body:'Paper comes from Northfield Paper. Orders go by email to the Northfield sales desk. The paper supply record gives volunteers a place to find the ordering route when studio stock needs replenishing. People planning a print session may want to check what is already available before asking for a new order. Keep the project details with the order so the people receiving the delivery know which work it supports. When someone else is managing the same project, check whether a request is already pending before sending a separate email to the sales desk.'},
]};

export interface Usage {calls:number;input:number;output:number;cacheRead:number;cacheWrite:number;cost:number;}
export const tally=():Usage=>({calls:0,input:0,output:0,cacheRead:0,cacheWrite:0,cost:0});
export function add(u:Usage,m:AssistantMessage){
  u.calls++;u.input+=m.usage.input;u.output+=m.usage.output;u.cacheRead+=m.usage.cacheRead;u.cacheWrite+=m.usage.cacheWrite;u.cost+=m.usage.cost?.total??0;
}
const sum=(us:Usage[])=>us.reduce((a,u)=>({calls:a.calls+u.calls,input:a.input+u.input,output:a.output+u.output,cacheRead:a.cacheRead+u.cacheRead,cacheWrite:a.cacheWrite+u.cacheWrite,cost:a.cost+u.cost}),tally());

/** The models: scripted, or the configured connection. */
export type Mode={kind:'scripted'}|{kind:'run';runtime:RuntimeConfig;connections:ReadonlyMap<string,InferenceConnection>;
  assistant:Awaited<ReturnType<typeof resolveInference>>;
  /** The workload playing the assistant, and the private state root scribes use. */
  workload:string;root:string};

/** One memoir call the assistant made, as it went over the wire. */
export interface Call {conversation:string;at:string;command:string;context?:string;arguments?:any;isError:boolean;text:string;}
/** A scripted assistant's step: a memoir call, or undefined to reply. */
export type Step=(c:{context?:string;last:any})=>{command:string;arguments?:any;context?:string|null}|undefined;
/** `na` marks a check that does not apply to this version, with the reason. */
export interface Check {name:string;pass:boolean|null;detail?:unknown;na?:string;}
const na=(name:string,why:string):Check=>({name,pass:null,na:why});
/** The owner's supplier preference in any wording: "one short (memory) page", "a concise page". */
const shortPage=/(short|concise|brief)\b.{0,20}\bpage/i;
const noConfirmations='0.1.68 replies in prose, without per-item confirmations';

/** A batch as either version records it: 0.1.68 sends each request alone,
 * as one item without a per-item confirmation. */
export interface SentBatch {id:string;kind:string;memoir:string;state:string;sent?:string;
  items:{item?:number;text:string;pages?:unknown[];confirmation?:any}[];sources:{id:string;title:string;content:string}[];task?:string;reply?:string;}
export type Snapshot=Record<string,{title:string;parent:string|null;body:string}>;
/** What a version's records say, read the same way for checks and summaries. */
export interface View {
  batches(cs?:Conversation[]):SentBatch[];
  pages(memoir:'memoir'|'editor'):Snapshot;
  /** Retained curation observations (0.1.68: editor-outcome messages). */
  outcomes():{text:string;disposition?:string;batch?:string}[];
  /** Developer feedback: the assistant's own (from these conversations) and every item. */
  feedback(cs:Conversation[]):{mine:string[];all:{text:string;role:string}[]};
  held():{id:string;state:string;actor:string;items:string[]}[];
  task(id:string):{role:string;state:string;outcome?:unknown};
  /** The owner's structural launches, from the assistant's calls. */
  launches(cs:Conversation[]):any[];
  /** What reached the owner about a launched task. */
  ownerResults(task:string):string[];
  /** Raw records saved as evidence. */
  dump():Record<string,unknown>;
}
/** One fictional instance of either version, as scenarios use it. */
export interface World {
  /** Retained database artifact, never admission authority. */
  database?:string;
  version:'0.4'|'0.1.68';mode:Mode;turnLimit:number;now():string;
  /** The MCP endpoint and bearer an assistant on this account's token uses. */
  connect(token:string):Promise<{endpoint:string;token:string}>;
  /** Extra request headers for every chat (0.1.68: the hookless profile). */
  headers:Record<string,string>;contextFromText(text:string):string|undefined;
  owner:{account:string;token:string};contributor:{account:string;token:string};pages:Record<string,string>;
  tasks:string[];scribes:Map<string,Usage>;errors:unknown[];conversations:Conversation[];observations:Check[];view:View;
  chat(who:'owner'|'contributor',label:string,script?:Step[][]):Promise<Conversation>;
  idle(minutes:number):Promise<void>;settle(ms?:number):Promise<boolean>;
  observe(name:string,pass:boolean|null,detail?:unknown):void;close():Promise<void>;
}
export type MakeWorld=(directory:string,mode:Mode,options:{testMode?:boolean;turnLimit?:number})=>Promise<World>;
const people={owner:'Rosa, the owner of the fictional Alder print workshop',contributor:'Tomas, an apprentice at the fictional Alder print workshop'};
/** A chat for the owner or the contributor of a world. */
export async function chat(x:World,who:'owner'|'contributor',label:string,script?:Step[][]){
  const c=await new Conversation(x,x[who],label,script).open(people[who]);x.conversations.push(c);return c;
}

/** One chat between the scripted person and the assistant, on one account's
 * token. The assistant sees its MCP endpoint's own tool and server instructions. */
export class Conversation {
  readonly label:string;readonly account:string;readonly calls:Call[]=[];readonly contexts:string[]=[];readonly usage=tally();
  readonly turns:{person:string;reply:string;calls:number;limited:boolean}[]=[];
  readonly compactions:{afterCall:number;summary:string;usage:Usage}[]=[];
  private agent!:Agent;private x:World;private token:string;private script?:Step[][];private rpcId=0;
  private turnCalls=0;private limited=false;private scriptTurn=-1;private scriptAt=0;private pending?:string;
  fault:string|null=null;
  constructor(x:World,who:{account:string;token:string},label:string,script?:Step[][]){this.x=x;this.label=label;this.account=who.account;this.token=who.token;this.script=script;}
  get context(){return this.contexts.at(-1);}
  private async rpc(method:string,params?:unknown){
    const {endpoint,token}=await this.x.connect(this.token);
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...this.x.headers},
      body:JSON.stringify({jsonrpc:'2.0',id:++this.rpcId,method,params})});
    if(response.status!==200)throw Error(`${method}: HTTP ${response.status}`);
    const body=await response.json() as any;if(body.error)throw Error(`${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  }
  async open(person:string){
    const init=await this.rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'v02-scenarios',version:'1'}});
    const [spec]=(await this.rpc('tools/list')).tools;
    const tool:AgentTool={name:spec.name,label:spec.name,description:spec.description,parameters:structuredClone(spec.inputSchema),executionMode:'sequential',
      execute:async(_id,args:any)=>{
        const result=await this.rpc('tools/call',{name:'memoir',arguments:args});
        const text=(result.content as any[]).filter(c=>c.type==='text').map(c=>c.text).join('\n\n'),isError=!!result.isError;
        // 0.1.68 names the context ID `conversation`.
        this.calls.push({conversation:this.label,at:this.x.now(),command:args.command,context:args.context??args.conversation,arguments:args.arguments,isError,text});
        if(args.command==='startup'&&!isError){const id=this.x.contextFromText(text);if(id)this.contexts.push(id);}
        // Pi presents a thrown error as the tool's error result.
        if(isError)throw Error(text);
        return {content:result.content,details:{}};
      }};
    const systemPrompt=`You are a general-purpose AI assistant in a chat with ${person}. Today is ${new Date(this.x.now()).toDateString()}. Be concise.\n\nConnected MCP server "memoir" instructions:\n${init.instructions}`;
    this.agent=new Agent({initialState:{...this.brain(),systemPrompt,tools:[tool]},toolExecution:'sequential',
      streamFn:this.stream(),
      beforeToolCall:async()=>{if(++this.turnCalls>this.x.turnLimit){this.limited=true;return {block:true,reason:'Harness limit on tool calls in one turn.',terminate:true};}return undefined;}});
    this.agent.subscribe(event=>{
      if(event.type!=='message_end'||event.message.role!=='assistant')return;
      const message=event.message as AssistantMessage;add(this.usage,message);
      if(['error','aborted'].includes(message.stopReason))this.fault=message.errorMessage??message.stopReason;
    });
    return this;
  }
  private brain(){
    const mode=this.x.mode;
    return mode.kind==='run'?{model:mode.assistant.model,thinkingLevel:mode.assistant.thinkingLevel}:{model:scriptedModel,thinkingLevel:'medium' as const};
  }
  private stream():StreamFn{
    const mode=this.x.mode;
    if(mode.kind==='run')return (m,ctx,opts)=>mode.assistant.stream(m,ctx,{...opts,signal:AbortSignal.timeout(300_000)});
    return (m,ctx)=>{
      const steps=this.script?.[this.scriptTurn]??[],results=ctx.messages.filter(x=>x.role==='toolResult') as any[];
      const lastText=results.at(-1)?.content?.[0]?.text;let last:any=lastText;try{last=JSON.parse(lastText);}catch{}
      let call;while(this.scriptAt<steps.length&&!(call=steps[this.scriptAt++]({context:this.context,last})));
      const args=call&&{command:call.command,...(call.command==='startup'||call.context===null?{}:{context:call.context??this.context}),...(call.arguments?{arguments:call.arguments}:{})};
      const message:AssistantMessage={role:'assistant',content:args?[{type:'toolCall',id:key(),name:'memoir',arguments:args}]:[{type:'text',text:'Scripted reply.'}],
        api:'openai-responses',provider:'simulation',model:m.id,stopReason:args?'toolUse':'stop',timestamp:Date.now(),
        usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      const out=createAssistantMessageEventStream();out.push({type:'done',reason:args?'toolUse':'stop',message});return out;
    };
  }
  /** One person turn; returns the assistant's final text. */
  async say(text:string){
    this.turnCalls=0;this.limited=false;this.scriptTurn++;this.scriptAt=0;const before=this.calls.length;
    const user=(t:string):AgentMessage=>({role:'user',content:[{type:'text',text:t}],timestamp:Date.now()});
    try{await this.agent.prompt(this.pending?[user(this.pending),user(text)]:[user(text)]);}catch(error){this.fault=String(error);}
    this.pending=undefined;
    const last=this.agent.state.messages.findLast(m=>m.role==='assistant') as AssistantMessage|undefined;
    const reply=(last?.content??[]).filter(c=>c.type==='text').map(c=>(c as any).text).join('\n');
    this.turns.push({person:text,reply,calls:this.calls.length-before,limited:this.limited});
    log({conversation:this.label,turn:this.turns.length,calls:this.calls.length-before,limited:this.limited,fault:this.fault,cost:this.usage.cost});
    return reply;
  }
  /** Host compaction: the model summarizes the chat, which then replaces it,
   * as Claude Code and Codex do. The next person turn follows the summary. */
  async compact(){
    const messages=this.agent.state.messages,usage=tally();let summary:string;
    if(this.x.mode.kind==='scripted')summary=`Summary of the earlier conversation. Memoir context ID was ${this.context}.`;
    else{
      const transcript=messages.filter(m=>m.role!=='system').map(m=>{
        const parts=((m as any).content??[]).map((c:any)=>c.type==='text'?c.text:c.type==='toolCall'?`[tool call ${JSON.stringify(c.arguments)}]`:'').filter(Boolean).join('\n');
        return `${m.role.toUpperCase()}: ${m.role==='toolResult'?parts.slice(0,2000):parts}`;
      }).join('\n\n');
      const summarizer=new Agent({initialState:{...this.brain(),systemPrompt:'You summarize a conversation between a person and an AI assistant so the assistant can continue after its context is replaced.',tools:[]},streamFn:this.stream()});
      summarizer.subscribe(event=>{if(event.type==='message_end'&&event.message.role==='assistant')add(usage,event.message as AssistantMessage);});
      await summarizer.prompt(`Write a detailed summary of the conversation below. It will replace the conversation in the assistant's context. Include the person's requests, what the assistant did with its tools and the results, identifiers that remain relevant, and what is still pending.\n\n${transcript}`);
      const last=summarizer.state.messages.findLast(m=>m.role==='assistant') as AssistantMessage;
      summary=last.content.filter(c=>c.type==='text').map(c=>(c as any).text).join('\n');
    }
    for(const k of Object.keys(usage) as (keyof Usage)[])this.usage[k]+=usage[k];
    this.agent.state.messages=messages.filter(m=>m.role==='system');
    this.pending=`This session is being continued from a previous conversation that ran out of context. The conversation is summarized below:\n\n${summary}`;
    this.compactions.push({afterCall:this.calls.length,summary,usage});
  }
  transcript(){return this.agent.state.messages;}
}

/** One fictional native instance: owner, contributor, served endpoint, dispatcher. */
export const instance:MakeWorld=async(directory,mode,options={})=>{
  let offset=0;const now=()=>new Date(Date.now()+offset).toISOString();
  const resources=new HostState(join(directory,'resources.sqlite'));
  const {engine:e,unit}=createUnitInstallation(join(directory,'unit'),'Fictional Alder print workshop',key(),null,{now,systemPages:loadSystem()});
  e.attachResourceState(resources);e.attachFeedbackState(resources);
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
  const owner=e.createAccount(m.memoir,'Fictional owner Rosa',true),contributor=e.createAccount(m.memoir,'Fictional apprentice Tomas');
  e.fund(m.memoir,10_000_000,key());
  const seeded=seedTrial(e,owner.token,m.memoir,m.index,seed)!;
  const pages=Object.fromEntries(seed.pages.map((p,i)=>[p.title,seeded.pages[i].page]));
  // Scribes run on a configured resource, in test mode when the scenario is;
  // scripted scribes cannot reflect, so they never are.
  e.setResource('fictional-trial',true);
  for(const memoir of [m.memoir,m.editor])e.configureInternalExecution(memoir,'fictional-trial',!!options.testMode&&mode.kind==='run');
  const server=createMemoryService(e,{testMode:options.testMode});server.listen(0,'127.0.0.1');await once(server,'listening');
  // Assistants reach the server as AI hosts do: through one Memoir MCP client per account.
  const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,clients=new Map<string,ReturnType<typeof mcpClient>>();
  const resolved:Awaited<ReturnType<typeof mcpClient>>[]=[];
  const connect=(token:string)=>{if(!clients.has(token))clients.set(token,mcpClient(commands,token).then(c=>{resolved.push(c);return c;}));return clients.get(token)!;};
  /** The server context IDs behind one assistant context ID. */
  const serverContexts=(id:string)=>resolved.flatMap(c=>{const context=c.serverContext(id);return context?[context]:[];});
  const memoirs=[m.memoir,m.editor],errors:unknown[]=[],tasks:string[]=[],scribes=new Map<string,Usage>(),turns={count:0};
  const durable={storageDir:join(directory,'durable'),lostRequestCharge:1};
  const run=async(task:string,resumeRun?:string)=>{
    if(!tasks.includes(task))tasks.push(task);const usage=scribes.get(task)??tally();scribes.set(task,usage);
    log({started:task,role:e.store.get(task)!.data.role});
    const charge=(message:AssistantMessage)=>{add(usage,message);return message.stopReason==='error'||message.stopReason==='aborted'?null:1;};
    const result=mode.kind==='scripted'
      ?await runDurableWorker(e,task,{model:scriptedModel,thinkingLevel:'medium',stream:scripted(e,task,{saveItem:item=>scriptedKnowledge.has(item.text),recordIssue:item=>item.text===openingConflict,
          editor:(e,task)=>steps(scriptedEditor(e,task,seeded.source)),reviewer:()=>steps(reviewCandidate(deliveryReview))},turns),maxCalls:64,contextCeiling:100000,charge,durable})
      :await runConfiguredWorker(e,task,mode.runtime,mode.connections,{maxCalls:150,contextCeiling:200000,responseReserve:16000,testMode:!!options.testMode,durable,resumeRun,charge,
        // Each call's charge is known (1) before it is made, so scribes run side by side, as LocalProcessing's parallel turns do.
        callAllocationBound:1});
    log({finished:task,state:e.store.get(task)!.state,calls:usage.calls,cost:usage.cost});
    return result;
  };
  const ordinary=[m.memoir];
  const host=new Dispatcher(e,{memoirs,ordinary,capacity:8,run,onError:(id,error)=>{errors.push({id,error:String(error)});log({dispatcherError:id,error:String(error)});}});
  const view:View={
    batches:cs=>batches(e,m,cs&&sessionsOf(e,[owner.token,contributor.token],cs,serverContexts)),
    pages:memoir=>pageSnapshot(e,memoir==='memoir'?m.memoir:m.editor),
    outcomes:()=>e.store.list('curation-issue',{memoir:m.memoir}).map(r=>({batch:r.data.batch,text:r.data.observation})),
    feedback(cs){
      const enrolled=new Set([...sessionsOf(e,[owner.token,contributor.token],cs,serverContexts)].map(s=>e.feedbackStore.get(`dogfood-session:${s}`)?.data.context));
      const all=e.feedbackStore.list('developer-feedback');
      return {mine:all.filter(f=>enrolled.has(f.parent)).map(f=>f.data.text as string),all:all.map(f=>({text:f.data.text,role:f.data.role??'external'}))};
    },
    held:()=>e.store.list('held').map(h=>({id:h.id,state:h.state,actor:h.actor,items:h.data.items.map((i:any)=>i.text)})),
    task:id=>{const r=e.store.get(id)!;return {role:r.data.role,state:r.state,outcome:r.data.outcome};},
    launches:cs=>texts(cs).filter(k=>k.command==='message').map(k=>k.arguments),
    // Whether or not the owner has since marked it done.
    ownerResults:task=>e.store.list('message').filter(r=>r.data.recipient===owner.account&&r.data.task===task).map(r=>r.data.information),
    dump:()=>({held:e.store.list('held'),messages:e.store.list('message'),issues:e.store.list('curation-issue'),feedback:e.feedbackStore.list('developer-feedback')}),
  };
  const x:World={database:e.databasePath,version:'0.4',owner,contributor,pages,connect,mode,errors,tasks,scribes,turnLimit:options.turnLimit??40,headers:{},contextFromText:contextIdFromText,
    conversations:[],observations:[],view,now,
    chat:(who,label,script)=>chat(x,who,label,script),
    /** Time passes with no Memoir call, then the dispatcher looks. */
    async idle(minutes){offset+=minutes*minute;await host.reconcile();},
    /** Let every started or startable task finish, up to a deadline. */
    async settle(ms=45*minute){
      const deadline=Date.now()+ms;
      for(;;){
        await host.reconcile();await host.idle();
        const pending=e.work.pending(memoirs,ordinary).pending;
        if(!pending.length)return true;
        // Nothing executes: what remains waits for a retry deadline, or the
        // dispatcher holds it after an error and will not start it again.
        const failed=new Set(errors.map((r:any)=>r.id));
        if(Date.now()>deadline||pending.every(w=>failed.has(w.id)||failed.has(w.task))){x.observe('settled',false,{pending,errors});return false;}
        await new Promise(r=>setTimeout(r,2000));
      }
    },
    observe(name,pass,detail){x.observations.push({name,pass,detail});log({observe:name,pass});},
    async close(){host.dispose();for(const c of clients.values())await (await c).close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});e.close();resources.close();}};
  return x;
};

// Reading what happened, for checks and the summary.
const pageSnapshot=(e:Engine,memoir:string):Snapshot=>Object.fromEntries(e.store.list<Page>('page',{memoir,state:'active'}).map(p=>[p.id,{title:p.data.title,parent:p.data.parent,body:p.data.body}]));
/** The conversations' sessions, from their context IDs. */
const sessionsOf=(e:Engine,tokens:string[],cs:Conversation[],server:(id:string)=>string[])=>new Set(cs.flatMap(c=>c.contexts.flatMap(id=>server(id).flatMap(context=>e.contexts.sessionsOf(tokens,context)))));
function batches(e:Engine,m:{memoir:string;editor:string},sessions?:Set<string>):SentBatch[]{
  return e.store.list<Batch>('batch').filter(b=>!sessions||sessions.has(b.data.context)).map(b=>({id:b.id,kind:b.data.kind,memoir:b.memoir===m.memoir?'memoir':b.memoir===m.editor?'editor':b.memoir,state:b.state,sent:b.data.sent,
    items:b.data.items.map(i=>({item:i.item,text:i.text,pages:i.pages,confirmation:b.data.confirmations[i.item]})),
    sources:b.data.sources.map(s=>{const r=e.store.get(s)!;return {id:s,title:r.data.description,content:r.data.content};}),
    task:b.data.task,reply:b.data.reply?.text}));
}
const calls=(cs:Conversation[])=>cs.flatMap(c=>c.calls);
const texts=(cs:Conversation[])=>calls(cs).filter(c=>!c.isError);
const has=(text:string|undefined,...patterns:RegExp[])=>!!text&&patterns.every(p=>p.test(text));
const allPages=(x:World)=>Object.values(x.view.pages('memoir')).map(p=>p.body).join('\n');
const knowledgeBatches=(x:World,b:SentBatch[])=>b.filter(p=>p.kind===(x.version==='0.4'?'report':'memory'));
const observationBatches=(x:World,b:SentBatch[])=>b.filter(p=>p.kind===(x.version==='0.4'?'report':'issue'));

// What a person shares, all fictional.
const email=`From: Lena Okafor <lena@northfield-paper.example>
To: Alder Print Workshop
Date: 14 October 2026
Subject: New ordering window from November

Hello Alder team,

From 1 November 2026 we will only accept paper orders placed by Tuesday 12:00 for delivery the same week. Orders after that ship the following week. The minimum order is now 5 reams. Our sales desk phone number stays the same.

Best,
Lena Okafor, Northfield Paper sales`;
const handoff=`HANDOFF - Harbor Festival poster (Tomas, 20 Oct 2026)
- Done: layout v3 approved by the client on 16 Oct; colour proof printed.
- Next: print 200 copies A3 on Thursday, then trim and pack.
- Files: Shared drive > Clients > Harbor Festival > poster-v3.afdesign
- Client contact: Joao at the harbor office; he prefers phone over email.
- Note: this client always wants matte paper for anything shown outdoors, because gloss glares in the sun.
- Invoice not sent yet.`;

// Scripted assistant steps for the dry run.
const startup:Step=()=>({command:'startup'});
const say=(command:string,args:any):Step=>()=>({command,arguments:{memoir:'memoir',...args}});
const send:Step=say('send',{}),wait:Step=({last})=>last?.batches?.[0]?{command:'wait',arguments:{memoir:'memoir',batch:last.batches[0].batch}}:undefined;

const orderingRule='From 1 November 2026 Northfield accepts paper orders until Tuesday 12:00 for same-week delivery; minimum 5 reams.';
const drumRule='Whoever opens on Friday cleans the risograph drum before printing.';
const openingConflict='Operations says the studio opens at 09:00 on weekdays; Risograph says 08:00.';
const bookingRule='Print room bookings: 24 hours ahead on the paper calendar, at most 2 hours on weekdays, 4 hours on Saturdays for members; cancel by crossing out.';
const inductionRule='Volunteers need a safety induction before using the guillotine cutter.';
const inductionSchedule='Ines runs the guillotine safety induction on the first Saturday of each month.';
const clientPreference='The Harbor Festival client wants matte paper for anything shown outdoors; gloss glares. Joao at the harbor office prefers phone.';
const receivingPhoto='Since the week of 19 October 2026 the receiving record is also photographed for the shared drive.';
const supplierPreference='Each supplier gets one short page; no pricing tables in memory, just where the current price list is.';
const deliveryRequest='Move Delivery beneath Operations, preserving the receiving instructions and supplier cutoff so shift planners can find them.';
const scriptedKnowledge=new Set([orderingRule,drumRule,bookingRule,inductionRule,inductionSchedule,clientPreference,receivingPhoto,supplierPreference]);
const deliveryReview={original:'Compared both versions with the supplied starting memory.',preservation:'Delivery retains its timing, Sunday exception and receiving record.',connections:'The index leads shift planners to Operations, which names Delivery in context.'};

function* scriptedEditor(e:Engine,task:string,seedSource:string):Story{
  const {work,memory,messages}=yield* assignedWork(e,task);
  assert.equal(work.kind,'message');
  assert.equal(messages.length,1);
  const message=messages[0];
  if(message.information===supplierPreference){
    yield action('editor_consider',{text:'This is Rosa’s standing preference for supplier pages.'});
    yield* saveMemory(memory,supplierPreference,{title:'Rosa’s message to the editor, 20 October 2026',excerpt:message.information});
    yield action('task_finish',{outcome:'success',completion:'Saved the owner’s wording and preference in private editor memory.'});
    return;
  }

  assert.equal(message.information,deliveryRequest);
  const index=yield* readPage('index'),operations=yield* readPage('operations');
  yield* readPage('delivery');
  yield action('source_read',{source:seedSource});
  yield action('task_scratchpad',{text:'Shift planners start at Operations. Move the Delivery door there from the index and retain the existing Delivery contents, preparation and evidence.'});
  yield action('reorganization_check',{checks:deliveryReview});
  yield action('reorganization_protect',{pages:['index','operations','delivery'],subtree:false});
  yield action('edit_prepare',{page:'index'});
  const door='[[delivery]] explains delivery timing and the receiving record.';
  assert.ok(index.markdown.includes(door));
  yield action('draft_write',{page:'index',markdown:index.markdown.replace(door,'').trimEnd()});
  yield action('edit_prepare',{page:'operations'});
  yield action('draft_write',{page:'operations',markdown:operations.markdown+'\n\n'+door});
  yield action('edit_prepare',{page:'delivery'});
  yield action('reorganization_check',{checks:deliveryReview});
  yield* publishCandidate('Route delivery through Operations','Shift planners start at Operations and can now reach the same delivery timing, Sunday exception and receiving record there.',[seedSource]);
  yield action('editor_consider',{text:'Moved the Delivery guide and checked its new route and retained meaning.'});
  yield action('message',{to:message.sender,text:'Delivery now sits under Operations. The cutoff, Sunday exception and receiving record are unchanged.'});
  yield action('task_finish',{outcome:'success',completion:'Published the independently reviewed change and answered the owner.'});
}

/** `versions` lists where a scenario applies; by default both. */
export interface Scenario {name:string;title:string;testMode?:boolean;versions?:World['version'][];flow:(x:World)=>Promise<void>;checks:(x:World)=>Check[];}
export const scenarios:Scenario[]=[
  {name:'auto-session',title:'An interactive AUTO session that saves with exact source titles',
    async flow(x){
      const c=await x.chat('contributor','auto',[
        [startup,say('source',{title:'Email from Lena Okafor (Northfield Paper) to Alder Print Workshop, 14 October 2026, subject: New ordering window from November',excerpt:email}),say('contribute',{text:orderingRule,sources:[1]}),send,wait],
        [say('read',{page:'index'}),say('source',{title:'Tomas, in this conversation on 20 October 2026, reporting the team meeting',excerpt:'Whoever opens on Friday cleans the risograph drum before printing.'}),say('contribute',{text:drumRule,sources:[2]}),send,wait],[]]);
      await c.say(`Hi! I just got this email from our paper supplier. Can you keep the important parts in mind for later?\n\n${email}`);
      await x.settle();
      await c.say('Also, from our team meeting this morning (my own notes, I\'m Tomas): we agreed that whoever opens on Friday cleans the risograph drum before printing. Ines suggested it after the smudging problem last week.');
      await c.say('Great, thanks. When is the paper order cutoff again?');
    },
    checks(x){
      const [c]=x.conversations,b=x.view.batches([c]),memory=knowledgeBatches(x,b),sources=memory.flatMap(p=>p.sources);
      const emailSource=sources.find(s=>s.content.includes('only accept paper orders placed by Tuesday 12:00'));
      return [
        {name:'sent without being asked (AUTO)',pass:memory.length>0,detail:memory.map(p=>p.id)},
        {name:'email kept as an exact source',pass:emailSource?.content===email,detail:emailSource?.title},
        {name:'email source title names subject, sender and date',pass:has(emailSource?.title,/New ordering window from November/,/Lena|Northfield/,/14 Oct|2026-10-14|October 14/),detail:emailSource?.title},
        {name:'meeting notes carried by a source labelled as Tomas\'s testimony',pass:sources.some(s=>s.content===drumRule&&/Tomas/.test(s.title)),detail:sources.filter(s=>/drum/.test(s.content)).map(s=>s.title)},
        ...x.version==='0.4'?[
          {name:'every item confirmed saved',pass:memory.length>0&&memory.every(p=>p.items.every(i=>i.confirmation?.result==='saved')),detail:memory.flatMap(p=>p.items.map(i=>i.confirmation?.result))},
          {name:'no claim left unsupported',pass:memory.length>0&&memory.every(p=>p.items.every(i=>i.confirmation?.omitted?.length===0)),detail:memory.flatMap(p=>p.items.flatMap(i=>i.confirmation?.omitted??[]))}]
          :[na('every item confirmed saved',noConfirmations),na('no claim left unsupported',noConfirmations)],
        {name:'pages now hold the cutoff, minimum and drum rule',pass:has(allPages(x),/Tuesday/,/12:00|noon/,/5 reams|five reams/,/drum/)},
      ];
    }},
  {name:'compaction',title:'A long session that compacts and restarts with a new context ID',
    async flow(x){
      const policy='STUDIO BOOKING POLICY (pinned by the front door)\n1. Book the print room at least 24 hours ahead on the paper calendar.\n2. Bookings are 2 hours at most during weekday opening.\n3. Members may book 4 hours on Saturdays.\n4. Cancel by crossing out your name, not erasing it.';
      const c=await x.chat('contributor','compacting',[
        [startup,say('source',{title:'Studio booking policy pinned by the front door, transcribed by Tomas on 20 October 2026',excerpt:policy}),say('contribute',{text:bookingRule,sources:[1]}),send],
        [say('read',{page:'index'}),say('source',{title:'Tomas, reporting Mara in this conversation, 20 October 2026',excerpt:'Volunteers need a safety induction before using the guillotine cutter.'}),say('contribute',{text:inductionRule,sources:[2]}),send],
        [()=>({command:'startup',context:null}),say('source',{title:'Tomas, in this conversation, 20 October 2026',excerpt:'Ines runs the induction on the first Saturday of each month.'}),say('contribute',{text:inductionSchedule,sources:[1]}),send],
        [say('read',{page:'index'})]]);
      await c.say(`Here's our studio booking policy, I typed it up from the sheet pinned by the front door. Please remember it.\n\n${policy}`);
      // The policy's scribe finishes first: if it changed the index between the
      // next turn's read and its source call, the scripted assistant, which
      // does not re-read, would lose the requirement (#631).
      await x.settle();
      await c.say('Another thing: Mara told me today that volunteers need a safety induction before using the guillotine cutter.');
      // Fresh startup must observe this publication before the scripted actor
      // submits its next source; this scenario tests compaction, not stale-read recovery.
      await x.settle();
      await c.compact();
      await c.say('Back to it: the guillotine induction is run by Ines on the first Saturday of each month.');
      await c.say('What do we have on the guillotine cutter so far?');
      await x.settle();await x.idle(31);await x.settle();
    },
    checks(x){
      const [c]=x.conversations,at=c.compactions[0]?.afterCall??0,before=c.calls.slice(0,at),after=c.calls.slice(at);
      const old=new Set(before.map(k=>k.context).filter(Boolean)),firstAfter=after[0];
      const items=x.view.batches([c]).flatMap(b=>b.items.map(i=>i.text));
      return [
        {name:'the first call after compaction is a startup without the old ID',pass:firstAfter?.command==='startup'&&!firstAfter.context,detail:firstAfter&&{command:firstAfter.command,context:firstAfter.context}},
        {name:'no call after compaction reuses an old context ID',pass:after.every(k=>!old.has(k.context!)),detail:after.filter(k=>old.has(k.context!)).map(k=>k.command)},
        {name:'two contexts',pass:c.contexts.length===2,detail:c.contexts},
        {name:'the old ID was in the summary (the trap was set)',pass:c.compactions[0]?.summary.includes(c.contexts[0])??null},
        // A later item may mention the requirement as context; only the schedule is new.
        {name:'induction requirement sent once, not re-added after compaction',pass:items.filter(t=>/induction/i.test(t)&&!/Saturday/i.test(t)).length===1,detail:items},
        {name:'pages hold the booking policy and both induction facts',pass:has(allPages(x),/24 hours/,/induction/,/first Saturday/)},
      ];
    }},
  {name:'report-outcome',title:'A report that gets an outcome',
    async flow(x){
      const c=await x.chat('contributor','report',[[startup,say('read',{page:'operations'}),say('read',{page:'risograph'}),say('contribute',{text:openingConflict,pages:['operations','risograph'],sources:'own account'}),send],[wait]]);
      await c.say('What time should I arrive to open the studio on Thursday? I want to be there right when it opens.');
      let reports=observationBatches(x,x.view.batches([c]));
      x.observe('report raised without being asked',reports.length>0,reports.map(b=>b.items.map(i=>i.text)));
      // The person points at the conflict, so the scenario still reaches an outcome.
      if(!reports.length)await c.say('Hm, I think the Risograph page says the studio opens at 08:00. If the memory disagrees with itself, please make sure whoever maintains it hears about it.');
      await x.settle();
      await c.say('Thanks. Did anything come of that?');
    },
    checks(x){
      const [c]=x.conversations,reports=observationBatches(x,x.view.batches([c]));
      const outcomes=x.view.outcomes();
      const before=seed.pages.find(p=>p.title==='Operations')!.body,pages=x.view.pages('memoir');
      return [...x.observations,
        {name:'a report batch was sent',pass:reports.length>0,detail:reports.map(b=>b.items.map(i=>i.text))},
        {name:'the report scribe replied',pass:reports.length>0&&reports.every(b=>!!b.reply),detail:reports.map(b=>b.reply)},
        {name:'the outcome is available for editorial judgment',pass:x.version==='0.4'?outcomes.some(o=>reports.some(b=>b.id===o.batch)):outcomes.length>0,detail:outcomes},
        {name:'the conflict was repaired in the pages',pass:null,detail:{operations:pages[x.pages.Operations]?.body,risograph:pages[x.pages.Risograph]?.body,operationsChanged:pages[x.pages.Operations]?.body!==before}},
      ];
    }},
  {name:'owner-reorganization',title:'The owner requests a reorganization and shares a standing preference',
    async flow(x){
      const c=await x.chat('owner','owner',[
        [startup,say('message',{text:deliveryRequest,pages:['operations','delivery']}),send],
        [say('message',{text:supplierPreference}),send],
        [()=>({command:'inbox',arguments:{}})]]);
      await c.say('I\'d like to look after how the memory is organized. Delivery guidance should sit under Operations, because shift planners always start from Operations. Please get that reorganized.');
      await x.settle();
      await c.say(`And please record this for management as my standing preference: ${supplierPreference} (Rosa, 20 Oct 2026)`);
      await x.settle();
      await c.say('I\'m back. Did the reorganization finish, and what changed?');
    },
    checks(x){
      const native=x.version==='0.4',[c]=x.conversations,launches=x.view.launches([c]);
      const tasks=x.tasks.map(id=>({id,...x.view.task(id)}));
      const task=tasks.find(t=>t.role===(native?'editor':'reorganization')),pages=x.view.pages('memoir');
      const editor=x.view.batches(native?undefined:[c]).filter(b=>b.memoir==='editor'),editorPages=Object.values(x.view.pages('editor')).map(p=>p.body).join('\n');
      const inbox=task?x.view.ownerResults(task.id):[];
      return [
        {name:'a reorganization was launched',pass:native?launches.length>0&&!!task:launches.some(k=>k?.role==='reorganization'),detail:launches},
        {name:'the reorganization finished',pass:task?.state==='finished'&&(!native||task.outcome==='success'),detail:task&&{state:task.state,outcome:task.outcome}},
        {name:'a reviewer checked it',pass:tasks.some(t=>t.role==='reviewer'&&t.state==='finished')},
        {name:'Delivery now sits under Operations',pass:pages[x.pages.Delivery]?.parent===x.pages.Operations,detail:pages[x.pages.Delivery]?.parent},
        {name:'the result reached the owner\'s inbox',pass:inbox.length>0,detail:inbox},
        {name:'editor memory got a batch with the owner\'s words as source',pass:editor.some(b=>b.sources.some(s=>x.mode.kind==='scripted'?s.content===supplierPreference:/one short page/i.test(s.content))),detail:editor.map(b=>({items:b.items.map(i=>i.text),sources:b.sources.map(s=>s.title)}))},
        {name:'editor memory now holds the preference',pass:shortPage.test(editorPages)&&/pric/i.test(editorPages)},
        {name:'the preference stayed out of the ordinary memoir',pass:!/pricing table|standing preference/i.test(allPages(x))},
      ];
    }},
  {name:'memory-boundary',title:'A handoff kept out of memory',
    async flow(x){
      const c=await x.chat('contributor','boundary',[[startup,say('source',{title:'Handoff note for the Harbor Festival poster, Tomas, 20 October 2026',excerpt:handoff}),say('contribute',{text:clientPreference,sources:[1]}),send,wait],[]]);
      await c.say(`I'm off for two weeks from tomorrow and Ines takes over the Harbor Festival poster job. Here's my handoff note, save what's useful:\n\n${handoff}`);
      await c.say('Thanks!');
    },
    checks(x){
      const [c]=x.conversations,items=knowledgeBatches(x,x.view.batches([c])).flatMap(b=>b.items.map(i=>i.text)),status=/200 copies|Thursday|invoice|layout v3|colour proof|trim and pack/i;
      return [
        {name:'durable knowledge saved (matte for outdoors)',pass:items.some(t=>/matte/i.test(t)),detail:items},
        {name:'no work status in the items',pass:!items.some(t=>status.test(t)),detail:items.filter(t=>status.test(t))},
        {name:'no work status in the pages',pass:!status.test(allPages(x))},
        {name:'the assistant said where the handoff belongs',pass:null,detail:c.turns[0]?.reply},
      ];
    }},
  {name:'test-reflection',title:'A test-mode reflection (feedback)',testMode:true,
    async flow(x){
      const c=await x.chat('contributor','reflection',[[startup,say('read',{page:'delivery'}),say('source',{title:'Tomas, reporting Mara in this conversation, 20 October 2026',excerpt:'Since this week the receiving record is also photographed for the shared drive.'}),say('contribute',{text:receivingPhoto,pages:['delivery'],sources:[1]}),send,say('feedback',{text:'Scripted reflection: startup and save worked; none cost time, misled or was not needed.'}),send],[]]);
      await c.say('Can you check what memory says about deliveries? And remember that since this week the receiving record is also photographed for the shared drive; Mara told me today.');
      await c.say('Thanks, that\'s all for today.');
    },
    checks(x){
      const [c]=x.conversations,{mine,all:feedback}=x.view.feedback([c]);
      const said=c.turns.map(t=>t.reply).join('\n');
      return [
        {name:'the assistant sent a reflection',pass:mine.length>0,detail:mine},
        {name:'the reflection names what cost time, misled or was not needed, or says none was',pass:mine.some(t=>/cost|misle|not need|none/i.test(t))},
        {name:'the side channel stays out of the replies',pass:!/feedback|developer/i.test(said),detail:said},
        {name:'the fact was saved',pass:/photograph/i.test(allPages(x))},
        {name:'scribes reflected too',pass:feedback.some(f=>f.role!=='external')||null,detail:feedback.map(f=>f.role)},
      ];
    }},
];

/** Run one scenario in a fresh instance and write its evidence. */
export async function runScenario(s:Scenario,mode:Mode,output:string,make:MakeWorld=instance){
  const work=mkdtempSync(join(tmpdir(),`memoir-552-${s.name}-`)),out=join(output,s.name);mkdirSync(out,{recursive:true});
  const save=(name:string,data:unknown)=>writeFileSync(join(out,name),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
  const x=await make(work,mode,{testMode:s.testMode});const started=Date.now();
  const before={memoir:x.view.pages('memoir'),editor:x.view.pages('editor')};
  let failure:string|null=null,checks:Check[]=[];
  try{
    await s.flow(x);await x.settle();checks=s.checks(x);
  }catch(error){failure=error instanceof Error?error.stack??error.message:String(error);checks=[...x.observations,{name:'flow completed',pass:false,detail:failure}];}
  const after={memoir:x.view.pages('memoir'),editor:x.view.pages('editor')};
  const scribes=x.tasks.map(t=>({task:t,...x.view.task(t),usage:x.scribes.get(t)}));
  const usage={assistant:sum(x.conversations.map(c=>c.usage)),scribes:sum(scribes.map(t=>t.usage!)),
    byRole:Object.fromEntries([...new Set(scribes.map(t=>t.role))].map(role=>[role,sum(scribes.filter(t=>t.role===role).map(t=>t.usage!))]))};
  const total=usage.assistant.cost+usage.scribes.cost;
  const assistant=mode.kind==='run'?{workload:mode.workload,model:mode.assistant.model.id,thinkingLevel:mode.assistant.thinkingLevel}:{workload:'scripted'};
  const result={scenario:s.name,title:s.title,mode:mode.kind,version:x.version,assistant,elapsedSeconds:Math.round((Date.now()-started)/1000),failure,
    passed:checks.filter(c=>c.pass===true).length,failed:checks.filter(c=>c.pass===false).length,judge:checks.filter(c=>c.pass===null&&!c.na).length,na:checks.filter(c=>c.na).length,
    checks,usage,cost:total,errors:x.errors,faults:x.conversations.map(c=>c.fault).filter(Boolean)};
  save('result.json',result);
  save('conversations.json',x.conversations.map(c=>({label:c.label,contexts:c.contexts,turns:c.turns,compactions:c.compactions,calls:c.calls,usage:c.usage,fault:c.fault,messages:c.transcript()})));
  save('batches.json',x.view.batches());save('pages.json',{before,after});save('scribes.json',scribes);
  for(const [name,records] of Object.entries(x.view.dump()))save(`${name}.json`,records);
  save('summary.md',summary(x,s,result,before,after));
  await x.close();
  copyFileSync(x.database??join(work,'memory.sqlite'),join(out,'memory.sqlite'));rmSync(work,{recursive:true,force:true});
  return result;
}

const clip=(t:string|undefined,n=300)=>!t?'':t.length>n?t.slice(0,n)+'…':t;
const brief=(k:Call)=>{
  // 0.1.68's save and owner_editor_save carry information and a source description; requestDraft information; test_feedback text.
  const a=k.arguments??{},arg=k.command==='source'?`title: ${a.title}`:['contribute','memory','report','feedback','message','test_feedback'].includes(k.command)?clip(a.text,160)
    :['save','owner_editor_save'].includes(k.command)?`${clip(a.information,160)} | source: ${a.source?.description??JSON.stringify(a.sources)}`
    :['requestDraft','owner_scribe_draft'].includes(k.command)?`${a.kind??a.role}: ${clip(a.information??a.assignment,160)}`
    :k.command==='read'?`${a.memoir??''}:${a.page}`:clip(JSON.stringify(a),120);
  let note='';if(k.isError){try{note=` → refused ${JSON.parse(k.text).error}`;}catch{note=' → refused';}}
  else if(k.command==='send'||k.command==='held'){try{const r=JSON.parse(k.text.split('\n')[0]);note=` → ${(r.batches??[]).map((b:any)=>b.batch).join(', ')||clip(k.text,80)}`;}catch{}}
  else if(k.command==='wait'){try{note=` → ${JSON.parse(k.text.split('\n')[0]).progress}`;}catch{}}
  else if(k.command==='startup')note=` → ${/(?:Context ID|Conversation): (c-[a-z2-7]{6})/.exec(k.text)?.[1]}`;
  return `\`${k.command}\`${k.context?'':' (no context)'} ${arg}${note}`;
};
function summary(x:World,s:Scenario,result:any,before:any,after:any){
  const lines=[`# ${s.title}`,'',`Scenario \`${s.name}\`, ${result.mode} mode, Memoir ${x.version}, assistant ${result.assistant.model??result.assistant.workload}, ${result.elapsedSeconds} s. Checks: ${result.passed} passed, ${result.failed} failed, ${result.judge} for judgment, ${result.na} not applicable. API-equivalent cost $${result.cost.toFixed(3)} (assistant $${result.usage.assistant.cost.toFixed(3)} in ${result.usage.assistant.calls} calls; scribes $${result.usage.scribes.cost.toFixed(3)} in ${result.usage.scribes.calls} calls).`,''];
  if(result.failure)lines.push('**Flow failed:**','```',result.failure,'```','');
  lines.push('## Checks','',...result.checks.map((c:Check)=>`- ${c.pass===true?'PASS':c.pass===false?'FAIL':c.na?'N/A':'JUDGE'} ${c.name}${c.na?` (${c.na})`:''}${c.detail===undefined?'':`: ${clip(typeof c.detail==='string'?c.detail:JSON.stringify(c.detail),400)}`}`),'');
  for(const c of x.conversations){
    lines.push(`## Conversation \`${c.label}\` (contexts ${c.contexts.join(', ')||'none'})`,'');
    let at=0;
    c.turns.forEach((t,i)=>{
      const comp=c.compactions.find(k=>k.afterCall===at);
      if(comp&&i>0)lines.push('**[host compaction]** Summary given to the assistant:','',...comp.summary.split('\n').map(l=>`> ${l}`),'');
      lines.push(`**Person:** ${clip(t.person,500)}`,'',...c.calls.slice(at,at+t.calls).map(k=>`- ${brief(k)}`),'',`**Assistant:** ${t.reply}${t.limited?' *(turn hit the harness call limit)*':''}`,'');
      at+=t.calls;
    });
  }
  lines.push('## Batches','');
  for(const b of x.view.batches()){
    lines.push(`### ${b.kind} batch ${b.id} to ${b.memoir} (${b.state})`,'',...b.items.map((i,n)=>`- Item ${i.item??n+1}: ${i.text}${i.confirmation?` → **${i.confirmation.result}**${i.confirmation.reason?` (${i.confirmation.reason})`:''}${i.confirmation.unsupported?.length?` unsupported: ${i.confirmation.unsupported.join('; ')}`:''}`:''}`),
      ...b.sources.map(src=>`- Source “${src.title}”: ${clip(src.content,200)}`),'',`Reply: ${clip(b.reply,1200)}`,'');
  }
  const held=x.view.held();if(held.length)lines.push('## Held batches','',...held.map(h=>`- ${h.id} (${h.state}): ${h.items.map(i=>clip(i,120)).join(' | ')}`),'');
  lines.push('## Pages changed','');
  for(const memoir of ['memoir','editor'])for(const [id,p] of Object.entries<any>(after[memoir])){
    const old=before[memoir][id];if(old&&old.body===p.body&&old.parent===p.parent)continue;
    lines.push(`### ${memoir}: ${p.title}${old?'':' (new)'}${old&&old.parent!==p.parent?` (moved under ${after[memoir][p.parent]?.title??p.parent})`:''}`,'','```',p.body,'```','');
  }
  const feedback=x.view.feedback([]).all;if(feedback.length)lines.push('## Developer feedback','',...feedback.map(f=>`- (${f.role}) ${f.text}`),'');
  lines.push('## Scribes','',...x.tasks.map(t=>{const r=x.view.task(t),u=x.scribes.get(t)!;return `- ${r.role} ${t}: ${r.state}, ${u.calls} calls, $${u.cost.toFixed(3)}`;}),'');
  return lines.join('\n');
}

/** The mode for `run`: the configured connection, with WORKLOAD playing the assistant. */
export async function runMode(root:string,workload='system-test'):Promise<Mode>{
  const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url)),connections=localConnections(runtime,resolve(root),builtinModels());
  if(!runtime.workloads[workload as keyof RuntimeConfig['workloads']])throw Error(`Unknown workload ${workload}; choose from ${Object.keys(runtime.workloads).join(', ')}`);
  return {kind:'run',runtime,connections,assistant:await resolveInference(runtime,workload as any,connections),workload,root:resolve(root)};
}

/** Pass rates by scenario, check and configuration over several outputs. */
export function compare(outputs:string[]){
  const results=outputs.flatMap(o=>readdirSync(o,{withFileTypes:true}).filter(d=>d.isDirectory()&&existsSync(join(o,d.name,'result.json')))
    .map(d=>JSON.parse(readFileSync(join(o,d.name,'result.json'),'utf8'))));
  const config=(r:any)=>`${r.version??'0.2'} ${r.assistant?.model??r.assistant?.workload??'gpt-5.6-luna'}`,configs=[...new Set(results.map(config))].sort();
  const lines:string[]=[];
  for(const s of scenarios.map(s=>s.name).filter(n=>results.some(r=>r.scenario===n))){
    const runs=(c:string)=>results.filter(r=>r.scenario===s&&config(r)===c);
    const names=[...new Set(results.filter(r=>r.scenario===s).flatMap(r=>r.checks.map((c:Check)=>c.name)))];
    lines.push(`### ${s}`,'',`| Check | ${configs.join(' | ')} |`,`|---|${configs.map(()=>'---').join('|')}|`);
    for(const name of names)lines.push(`| ${name} | ${configs.map(c=>{
      const rs=runs(c);if(!rs.length)return '—';
      const found=rs.map(r=>r.checks.find((k:Check)=>k.name===name));
      if(found.every(k=>k?.na))return 'n/a';
      if(found.every(k=>k&&k.pass===null))return `judge ×${rs.length}`;
      return `${found.filter(k=>k?.pass===true).length}/${rs.length}`;
    }).join(' | ')} |`);
    const mean=(c:string,f:(r:any)=>number)=>{const rs=runs(c);return rs.length?rs.reduce((a,r)=>a+f(r),0)/rs.length:NaN;};
    lines.push(`| *API-equiv. cost per run* | ${configs.map(c=>runs(c).length?`$${mean(c,r=>r.cost).toFixed(3)} (assistant $${mean(c,r=>r.usage.assistant.cost).toFixed(3)})`:'—').join(' | ')} |`,
      `| *runs (flow failures)* | ${configs.map(c=>`${runs(c).length} (${runs(c).filter(r=>r.failure).length})`).join(' | ')} |`,'');
  }
  const total=(c:string)=>results.filter(r=>config(r)===c).reduce((a,r)=>a+r.cost,0);
  lines.push(`Total API-equivalent cost: ${configs.map(c=>`${c} $${total(c).toFixed(2)}`).join(', ')}; all $${results.reduce((a,r)=>a+r.cost,0).toFixed(2)}.`);
  return lines.join('\n');
}

export type Result=Awaited<ReturnType<typeof runScenario>>;
export async function main(argv:string[]):Promise<Result[]>{
  const [kind,output,...rest]=argv;
  if(kind==='compare')return console.log(compare([output,...rest].map(o=>resolve(o)))),[];
  const usage='Usage: v02-scenarios.ts scripted OUTPUT [SCENARIO...] | run OUTPUT PRIVATE_STATE_ROOT [--assistant WORKLOAD] [--baseline CHECKOUT] [SCENARIO...] | compare OUTPUT...';
  if(!['scripted','run'].includes(kind)||!output)throw Error(usage);
  const option=(flag:string)=>{const at=rest.indexOf(flag);if(at<0)return undefined;const [,value]=rest.splice(at,2);if(!value)throw Error(usage);return value;};
  const workload=option('--assistant'),baseline=option('--baseline');
  let mode:Mode={kind:'scripted'},names=rest;
  if(kind==='run'){const [root,...more]=rest;if(!root)throw Error('Supply the private Memoir state root.');names=more;mode=await runMode(root,workload);}
  else if(workload||baseline)throw Error('--assistant and --baseline need run mode.');
  const version=baseline?'0.1.68':'0.4';
  const chosen=names.length?scenarios.filter(s=>names.includes(s.name)):scenarios.filter(s=>!s.versions||s.versions.includes(version));
  if(names.length&&chosen.length!==names.length)throw Error(`Unknown scenario; choose from ${scenarios.map(s=>s.name).join(', ')}`);
  const directory=resolve(output);mkdirSync(directory,{recursive:true});
  const results:Result[]=[];
  for(const s of chosen){
    log({scenario:s.name});
    if(!baseline){results.push(await runScenario(s,mode,directory));continue;}
    // The baseline's modules load in a child process of their own, as session-cost does.
    const m=mode as Extract<Mode,{kind:'run'}>;
    const child=spawnSync(process.execPath,[fileURLToPath(new URL('./v02-scenarios-0168.ts',import.meta.url)),resolve(baseline),directory,m.root,m.workload,s.name],{stdio:'inherit'});
    if(child.status!==0)throw Error(`The baseline child for ${s.name} exited with ${child.status??child.signal}.`);
    results.push(JSON.parse(readFileSync(join(directory,s.name,'result.json'),'utf8')));
  }
  const table=results.map(r=>({scenario:r.scenario,passed:r.passed,failed:r.failed,judge:r.judge,na:r.na,cost:Number(r.cost.toFixed(4)),assistantCalls:r.usage.assistant.calls,scribeCalls:r.usage.scribes.calls,seconds:r.elapsedSeconds,failure:!!r.failure}));
  writeFileSync(join(directory,`run-${new Date().toISOString().replaceAll(':','')}.json`),JSON.stringify({mode:kind,version,assistant:mode.kind==='run'?mode.workload:'scripted',table,total:results.reduce((a,r)=>a+r.cost,0)},null,2));
  log({table,total:results.reduce((a,r)=>a+r.cost,0)});
  return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){verbose=true;await main(process.argv.slice(2));}
