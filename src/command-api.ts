import {pageHeadroom,repeatableRead} from './command-contract.ts';
import {validStartupPages} from './startup-pages.ts';
import {refuseIdArguments} from './presentation.ts';
import type {UpdateAvailability} from './update-availability.ts';
/** Canonical authenticated command dispatch, independent of MCP framing. */
import {randomUUID} from 'node:crypto';
import {contextIdShape} from './context-id.ts';
import type {Engine} from './engine/core.ts';
import {digest,fail,row} from './store.ts';
import {ConnectionBridge} from './connection-bridge.ts';
import {recordDogfoodHost} from './test-feedback.ts';
import {MemoirTool,contextTool,faultSentences,commandResult,localCommand} from './memoir-tool.ts';
import {argumentFaults} from './argument-names.ts';
import {systemDeliveries,doorDeliveries,validSharedTeaching,type SharedTeaching,type TeachingView,type SystemDelivery} from './system-delivery.ts';
import {clientCallKey,clientPendingKey,acknowledgeCommandOutput} from './command-delivery.ts';
import {accountCommands,accountCommandNames,runAccountCommand} from './account-commands.ts';
import {updatingNotice} from './development-pause.ts';
import {recordAvailabilityIncident,recordUnexpectedFailure} from './availability.ts';
import {readingRoutes} from './delegated-discovery.ts';
import type {DelegatedConfiguration,DelegatedRouteDescriptor} from './delegated-read-auth.ts';
export const issuedContext=Symbol('issuedContext');
export type {CommandContract} from './command-contract.ts';
import {compatible,type CommandContract} from './command-contract.ts';
import {version} from './release.ts';
import {startupPresentation,type StartupPresentation} from './startup-presentation.ts';
export interface CommandDiscovery extends CommandContract {startupPages?:boolean;participant?:string;identity?:string;routes?:DelegatedRouteDescriptor[];view?:TeachingView;testMode?:boolean;}
import type {CommandInput} from './command-contract.ts';
export type {CommandInput} from './command-contract.ts';
export {repeatableRead} from './command-contract.ts';
export interface CommandRequest {startupBudget?:number;contract:CommandContract;alias:string;input:CommandInput;received?:SystemDelivery[];sharedTeaching?:SharedTeaching[];teachingView?:TeachingView;teachingTest?:boolean;teachingPage?:string;reuseTeaching?:boolean;requestId?:string;acknowledge?:string;}
export interface CommandPacket {contract:CommandContract;context?:string;result:any;teaching:SystemDelivery[];memoirs:string[];identities?:{name:string;memoir:string}[];doors?:import('./foreign-references.ts').DeliveredDoor[];requestId:string;requiredTeaching?:string[];sharedTeaching?:SharedTeaching;discovery?:CommandDiscovery;startup?:StartupPresentation;}
const refusal=(error:string,message:string)=>({isError:true,content:[{type:'text' as const,text:JSON.stringify({error,message})}]});
/** One client connection: the client's name for the memoir and its account credential. */
export interface Connection {name:string;credential:string;}
interface Entry {bridge:ConnectionBridge;tool:MemoirTool;contexts:Set<string>;lastUsed:number;}
export function createCommandApi(engine:Engine,options:{updates?:UpdateAvailability;testMode?:boolean;version?:string|null;delegated?:DelegatedConfiguration}={}) {
  // A small cache, not state: a bridge rebuilt after eviction or a restart
  // finds every context's session again from the engine.
  const entries=new Map<string,Entry>(),maxEntries=64,maxContexts=1024;
  const contract=():CommandContract=>({api:'0.4',teaching:engine.store.get('system')!.data.fingerprint,version:options.version??(/^v?0\.4\.\d+$/.test(version??'')?version:null)});
  function discover(token:string,config?:DelegatedConfiguration):CommandDiscovery {
    const account=engine.accountCredential(token),credential=engine.store.get(digest(token))!;
    const routes=readingRoutes(engine,account.memoir,config,m=>credential.data.memoirs===undefined||credential.data.memoirs.includes(m));
    return {...contract(),startupPages:true,identity:account.memoir,participant:account.id,routes,view:account.data.owner?'owner':'external',testMode:!!options.testMode};
  }
  const entryKey=(connection:Connection)=>digest(JSON.stringify([connection.name,connection.credential]));
  function entry(connection:Connection){
    const key=entryKey(connection);let found=entries.get(key);
    if(!found||found.contexts.size>=maxContexts){
      const bridge=new ConnectionBridge(engine,{...connection,testMode:options.testMode},Infinity);
      const tool=new MemoirTool({list:async()=>({tools:[...bridge.list(),...accountCommands]}),call:(name,args,context,key)=>bridge.callAsync(name,args,context,key)});
      if(entries.size>=maxEntries)entries.delete([...entries].sort(([,a],[,b])=>a.lastUsed-b.lastUsed)[0][0]);
      found={bridge,tool,contexts:new Set(),lastUsed:0};entries.set(key,found);
    }
    found.lastUsed=Date.now();return found;
  }
  function dispatch(connection:Connection,input:any,userAgent?:string,received?:SystemDelivery[],sharedTeaching?:SharedTeaching[],teachingView?:TeachingView,teachingTest=false,teachingPage?:string,reuseTeaching=false,onReader?:(session:string)=>void,synchronous=false):any{
    // The administrator's update pause answers every call alike (#553).
    const updating=updatingNotice(engine.store);if(updating)return refusal('memoir_updating',updating);
    const {bridge,tool,contexts}=entry(connection);
    if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.command!=='string'||!input.command||
      (input.context!==undefined&&typeof input.context!=='string')||
      (input.arguments!==undefined&&(!input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)))||
      Object.keys(input).some(key=>!['command','context','arguments'].includes(key)))
      return refusal('invalid_arguments','Call memoir with a command, the context ID startup returned and an arguments object, for example {"command":"read","context":"c-…","arguments":{"memoir":"system","page":"commands"}}. Nothing was done.'+faultSentences(argumentFaults(contextTool.inputSchema,input)));
    let {context,arguments:args={}}=input;
    const credentials=[connection.credential];
    const known=(id:string)=>credentials.some(c=>engine.contexts.knows(c,id));
    // Every call with a context ID marks that context active for idle sending
    // and carries, once, what idle sending did with its unsent items.
    const sessions=typeof context==='string'&&contextIdShape.test(context)?engine.contexts.sessionsOf(credentials,context):[];
    const told=(result:any)=>{const notices=engine.unsent.activity(sessions);
      return notices.length&&Array.isArray(result?.content)?{...result,content:[...result.content,...notices.map(text=>({type:'text' as const,text}))]}:result;};
    // Account commands act on the account, not a reading context: a UI calls
    // them without a context ID; an AI's context ID changes nothing else.
    if(accountCommandNames.includes(input.command)){
      if(context!==undefined&&!sessions.length)return refusal('context_unknown','This is not a context ID Memoir issued to you. Account commands need none: omit it, or pass the exact one startup returned. Nothing was done.');
      return told(runAccountCommand(engine,connection,input.command,args));
    }
    const fresh=input.command==='startup'&&context===undefined;
    if(!fresh&&context===undefined)return refusal('context_required','You left out your context ID. Retry with the context ID your startup returned earlier in this context; only if you never called startup, call it now. Nothing was done.');
    if(!fresh&&!sessions.length)return refusal('context_unknown','This is not a context ID Memoir issued to you; you probably mistyped or misremembered it. Find the exact context ID your startup returned earlier in this context and retry. Only if you never called startup, call it now. Nothing was done.');
    if(fresh)context=engine.contexts.newId(credentials);
    if(received||sharedTeaching||teachingView!==undefined||teachingTest)for(const credential of credentials){
      const reader=engine.contexts.open(credential,context);
      onReader?.(reader.session);
      engine.setTeachingView(reader.token,teachingView,teachingTest);
      if(received)engine.acknowledgeSystem(reader.token,received);
      if(sharedTeaching)engine.admitSharedTeaching(reader.token,sharedTeaching);
    }
    if(teachingPage){const page=engine.store.get(teachingPage);if(page?.kind!=='page'||page.memoir!=='system')fail('unavailable');args={...args,memoir:'system',page:page.data.name};}
    contexts.add(context);
    const reused=teachingPage&&reuseTeaching&&credentials.every(c=>engine.sourceTeachingReceipts(engine.contexts.open(c,context).token).some(r=>r.page===teachingPage));
    const result=reused?{content:[]}:synchronous
      ?input.command==='startup'?commandResult('startup',bridge.list().find(t=>t.name==='startup'),args,bridge.callStartup(args,context,randomUUID()))
        :localCommand([...bridge.list(),...accountCommands],input.command,args,()=>bridge.callSync(input.command,args,context,randomUUID()))
      :tool.call(input.command,args,context,randomUUID());
    const finish=(result:any)=>{
      if(options.updates&&!result?.isError&&Array.isArray(result?.content)){
        const owners=credentials.flatMap(credential=>{
          try{const account=engine.accountCredential(credential);
            return engine.memoir(account.memoir).data.kind==='ordinary'&&engine.designatedOwner(account.memoir).id===account.id?[account.id]:[];
          }catch{return [];}
        });
        const notice=options.updates.interaction(owners);
        if(notice)result={...result,content:[...result.content,{type:'text',text:notice}]};
      }
      // Developer metadata only: which host app a test context's feedback came from.
      if(options.testMode&&input.command==='startup')recordDogfoodHost(engine,context,userAgent);
      if(!fresh)return told(result);
      if(result?.isError||!known(context)||result?.content?.[0]?.type!=='text')return result;
      return {...result,[issuedContext]:context};
    };
    return result instanceof Promise?result.then(finish):finish(result);
  }
  /** One transaction for a command and its response. Reader, namespace and
   * startup caches are disposable, unlike the database: after a rollback they
   * may hold sessions whose creation was undone. A safety stop recorded while
   * the command ran is not undone with it: the rollback removed the command's
   * effects, never the reason service stopped. */
  function atomic<T>(connection:Connection,body:()=>T):T {
    let raised:{memoir:string;data:unknown}[]=[];
    try{return engine.store.transaction(()=>{
      const before=new Set(engine.store.list('incident').map(r=>r.id));
      try{return body();}finally{raised=engine.store.list('incident').filter(r=>!before.has(r.id));}
    });}catch(error){
      entries.delete(entryKey(connection));
      for(const incident of raised){
        const {kind,evidence,availability:state,scope,code,origin,at,task,run}=incident.data as any;
        // A published-integrity halt is recorded again as itself, with its
        // evidence and owner notice; it is no availability incident.
        try{if(kind==='published-integrity')engine.haltPublishedIntegrity({memoir:incident.memoir,evidence});
          else recordAvailabilityIncident(engine.store,{...(scope==='memoir'?{memoir:incident.memoir}:{}),state,code,origin,at,...(task?{task}:{}),...(run?{run}:{})});}
        catch{recordUnexpectedFailure(engine.store,origin,at);}
      }
      throw error;
    }
  }
  /** Host API: metadata is never exposed as model command arguments. */
  async function command(token:string,request:CommandRequest,userAgent?:string):Promise<CommandPacket> {
    const account=engine.accountCredential(token);
    if(!request||typeof request!=='object'||Object.keys(request).some(k=>!['contract','alias','input','received','sharedTeaching','teachingView','teachingTest','teachingPage','reuseTeaching','startupBudget','requestId','acknowledge'].includes(k))||
      typeof request.alias!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(request.alias)||request.alias==='system')fail('invalid_arguments');
    if(!request.input||typeof request.input!=='object'||Array.isArray(request.input)||typeof request.input.command!=='string'||
      request.input.context!==undefined&&typeof request.input.context!=='string'||
      [request.requestId,request.acknowledge].some(id=>id!==undefined&&(typeof id!=='string'||! /^[a-zA-Z0-9-]{1,128}$/.test(id))))fail('invalid_arguments');
    // The host envelope has one context location. Direct MCP's legacy nested
    // spelling must not bypass this protocol's pending-response boundary.
    if(request.startupBudget!==undefined&&(request.input.command!=='startup'||!Number.isSafeInteger(request.startupBudget)||
      request.startupBudget<0||request.startupBudget>pageHeadroom))fail('invalid_arguments');
    if(request.input.arguments?.context!==undefined)fail('invalid_arguments','Put context beside command, not inside arguments.');
    let current=contract();
    if(!compatible(request.contract,current))fail('contract_mismatch','The client and server need the same supported API series. Nothing was done.');
    if(request.sharedTeaching!==undefined&&(!Array.isArray(request.sharedTeaching)||request.sharedTeaching.length>2||!request.sharedTeaching.every(validSharedTeaching)))fail('invalid_teaching_receipt');
    if(request.teachingView!==undefined&&request.teachingView!=='external'&&request.teachingView!=='owner')fail('invalid_arguments');
    if(request.reuseTeaching!==undefined&&typeof request.reuseTeaching!=='boolean')fail('invalid_arguments');
    if(request.teachingTest!==undefined&&typeof request.teachingTest!=='boolean'||request.teachingPage!==undefined&&(typeof request.teachingPage!=='string'||!request.teachingPage.startsWith('sys_')||request.input.command!=='read'))fail('invalid_arguments');
    const requestId=request.requestId??randomUUID(),key=clientCallKey(token,request.alias,requestId);
    const signature=digest(JSON.stringify(request));
    const protectedCall=!repeatableRead(request.input);
    const pendingKey=(context:string)=>clientPendingKey(token,request.alias,context);
    const previousPacket=()=>{
      const previous=engine.store.get(key);
      if(previous){
        if(previous.data.signature!==signature)fail('request_conflict');
        if(previous.data.resultRemoved===true)fail('command_result_removed','This acknowledged result was retired by a private lifecycle operation. Its effect will not be repeated; inspect retained effects from a fresh context.');
        if(!previous.data.packet)fail('command_incomplete','No complete result is retained for this request yet. It may still be running or may have been interrupted. Recover using the same request ID; if no result becomes available, inspect retained effects from a fresh context before deciding what to do.');
        return previous.data.packet;
      }
      if(request.input.context){
        const pending=engine.store.get(pendingKey(request.input.context));
        if(pending&&pending.data.requestId!==request.acknowledge){
          const reply=engine.store.get(pending.data.key)?.data.packet;
          if(!reply)fail('command_incomplete','Recover the previous request before continuing.');
          return reply;
        }
      }
    };
    const prior=previousPacket();if(prior)return prior;
    const connection:Connection={name:request.alias,credential:token};
    const reserve=()=>{
      if(request.input.context&&engine.store.get(pendingKey(request.input.context)))
        acknowledgeCommandOutput(engine,token,request.alias,request.input.context,request.acknowledge!);
      if(protectedCall)engine.store.put(row('client-call',key,account.memoir,{signature,command:request.input.command,context:request.input.context??null,contentMemoirs:[account.memoir]},account.id));
      if(protectedCall&&request.input.context)engine.store.put(row('client-pending',pendingKey(request.input.context),account.memoir,{requestId,key},account.id));
    };
    const renderSessions=new Set<string>();
    const complete=(result:any)=>{
      const context=result[issuedContext]??request.input.context;
      const packet:CommandPacket={contract:current,discovery:discover(token,options.delegated),context,result,teaching:result[systemDeliveries]??[],
        doors:result[doorDeliveries]??[],memoirs:context?entry(connection).bridge.hostMemoirNames(context):[request.alias],
        identities:context?entry(connection).bridge.hostMemoirIdentities(context):[{name:request.alias,memoir:account.memoir}],requestId,
        ...(result[startupPresentation]?{startup:result[startupPresentation]}:{})};
      if(context&&!result.isError&&(request.input.command==='startup'||request.teachingPage||request.teachingView&&request.input.command==='read')){
        const reader=engine.contexts.open(token,context),session=engine.session(reader.token);
        const target=request.teachingPage??(request.teachingView&&request.input.command==='read'?engine.contexts.hostScopedSpelling(reader.token,'system',new Map([['system','system']]),String(request.input.arguments?.page)):undefined);
        const ordinary:string[]=[];
        const selected=request.input.arguments?.pages;
        if(validStartupPages(selected)){
          for(const ref of selected)if(ref.memoir===request.alias){
            try{ordinary.push(entry(connection).bridge.hostStartupPage(context,ref));}catch{/* The selection reports unavailable itself. */}
          }
        }else if(request.input.arguments?.indexes!==false)ordinary.push(engine.memoir(account.memoir).data.index);
        const targets=target?[target]:[session.data.entry,...(options.testMode||request.teachingTest?['sys_testing']:[]),...ordinary];
        if(request.teachingView)packet.sharedTeaching={source:current,view:request.teachingView,pages:engine.sourceTeachingReceipts(reader.token)};
        try{packet.requiredTeaching=[...new Set(targets.flatMap(target=>engine.preparationStatus(reader.token,target).filter(p=>!p.delivered&&p.id.startsWith('sys_')).map(p=>p.id)))];}catch{packet.requiredTeaching=[];}
      }
      if(protectedCall)engine.store.transaction(()=>{
        engine.store.put(row('client-call',key,account.memoir,{signature,packet,command:request.input.command,context:context??null,contentMemoirs:[...new Set([account.memoir,...(packet.identities??[]).map(i=>i.memoir)])],acknowledged:false},account.id));
        if(context)engine.store.put(row('client-pending',pendingKey(context),account.memoir,{requestId,key},account.id));
      });
      return packet;
    };
    const run=(synchronous=false)=>dispatch(connection,request.input,userAgent,request.received,request.sharedTeaching,request.teachingView,request.teachingTest,request.teachingPage,request.reuseTeaching,session=>renderSessions.add(session),synchronous);
    try{
      // Startup and every command whose effects need recovery: the
      // reservation, the local effect and the exact whole packet commit
      // together. A failure at any point leaves no effect and no reservation,
      // so the same request ID then runs for the first time and a context is
      // never left waiting for a result that cannot arrive. No Promise is
      // awaited inside the transaction.
      if(protectedCall)return atomic(connection,()=>{
        // Another process may have completed while BEGIN waited. Recheck
        // credentials, response identity and pending output under this lock.
        engine.accountCredential(token);
        current=contract();if(!compatible(request.contract,current))fail('contract_mismatch','The client and server need the same supported API series. Nothing was done.');
        const prior=previousPacket();if(prior)return prior;
        reserve();
        const local=()=>{const result=run(true);if(result instanceof Promise)throw Error('A protected local command must remain synchronous');return result;};
        if(request.input.command!=='startup')return complete(local());
        try{
          const limit=request.startupBudget??(request.input.arguments?.pages!==undefined?pageHeadroom:undefined);
          const result=limit===undefined?local():engine.store.delivery(local,result=>{
            if(JSON.stringify(result.content).length>limit)throw new RangeError('startup_output_budget');
          });
          return complete(result);
        }catch(error){
          if(!(error instanceof RangeError)||error.message!=='startup_output_budget')throw error;
          entries.delete(entryKey(connection));
          return complete(refusal('startup_output_budget','This selection exceeded the remaining startup output budget. Call startup with indexes:false in this same client context, then read the prerequisites and page individually.'));
        }
      });
      // An ordinary read retains no response. Its transaction only commits
      // the acknowledgment of the output this context received before it.
      engine.store.transaction(reserve);
      return complete(await run());
    }finally{for(const session of renderSessions)engine.clearTeachingView(session);}
  }
  return {command,contract,discover};
}
