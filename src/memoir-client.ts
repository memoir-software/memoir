import {lifecycleEndpoint,validateLifecycleState} from './unit-lifecycle-contract.ts';
import {unavailableMessage} from './availability.ts';
/** One intact external AI context across independently authenticated servers.
 * Only whole, returned command packets enter the context's teaching ledger. */
import {doorSpelling,validDeliveredDoors,type DeliveredDoor} from './foreign-references.ts';
import {ClientStateError,type ClientStateStore,type ClientStateLease} from './client-state.ts';
import {newContextId} from './context-id.ts';
import {randomUUID} from 'node:crypto';
import {beforeDeadline,clientTimeouts,deadlineAfter,ConnectionTimeout} from './client-deadline.ts';
import {refuseIdArguments} from './presentation.ts';
import {compatible,validContract,releaseRank} from './command-contract.ts';
import {repeatableRead,heldObservation} from './command-contract.ts';
import type {CommandContract,CommandDiscovery,CommandInput,CommandPacket,CommandRequest} from './command-api.ts';
import type {JWK} from 'jose';
import type {AuthorizationRequest,DelegatedAuthorization} from './delegated-read-auth.ts';
import {readingOperation} from './delegated-read-client.ts';
import {ClientReadingRoutes} from './client-reading-routes.ts';
import type {ReadingDiscoveryRequest,ReadingDiscovery} from './delegated-discovery.ts';
import {commandEndpoint} from './command-http.ts';
export {HttpCommandBackend} from './command-http.ts';
import {validSystemDelivery,validSharedTeaching,type SharedTeaching,type TeachingView,type SystemDelivery} from './system-delivery.ts';
import {validStartupPages,type StartupPage} from './startup-pages.ts';
import {pageHeadroom} from './command-contract.ts';
import {validStartupPresentation,collectStartup,composeStartup,type StartupSummary} from './startup-presentation.ts';
export interface CommandBackend {
  /** Optional synchronous local disposition check, never a network health probe. */
  assertAvailable?():void;
  contract(signal?:AbortSignal):Promise<CommandDiscovery>;
  discover?(request:ReadingDiscoveryRequest,key:JWK,at:number,signal?:AbortSignal):Promise<ReadingDiscovery>;
  authorize?(request:AuthorizationRequest,key:JWK,at:number,signal?:AbortSignal):Promise<DelegatedAuthorization>;
  command(request:CommandRequest,signal?:AbortSignal):Promise<CommandPacket>;
}
export interface ClientConnection {name:string;backend:CommandBackend;startup?:boolean;identity?:string;}
interface ClientContext {metadata:Map<string,CommandDiscovery>;source?:string;sharedTeaching:SharedTeaching[];bindings:Map<string,Map<string,Set<string>>>;receivedAcks:Map<string,string>;contract?:CommandContract;contexts:Map<string,string>;teaching:Map<string,SystemDelivery>;
  targets:Map<string,Set<string>>;chains:ClientReadingRoutes;inflight:Map<string,CommandRequest>;acknowledged:Map<string,string>;routes:Map<string,Set<string>>;progress?:{input:CommandInput;content:any[];isError?:boolean;startup?:StartupSummary};}
const text=(value:string)=>({type:'text' as const,text:value});
const refusal=(error:string,message:string)=>({isError:true,content:[text(JSON.stringify({error,message}))]});
const matches=compatible;
/** A wait that missed its deadline. Nothing is retained for it. */
class WaitTimeout extends Error {constructor(){super('connection_timeout');}}
/** A timed-out replay of this connection's earlier request; the new one never ran. */
class EarlierRequestTimeout extends Error {
  readonly earlier:CommandInput;readonly requested:CommandInput;
  constructor(earlier:CommandInput,requested:CommandInput){super('connection_timeout');this.earlier=earlier;this.requested=requested;}
}
/** Names a request by its command and the target the AI chose; never contribution text. */
function described(input:CommandInput){
  const a=input.arguments??{},target=typeof a.query==='string'?`query "${a.query}"`:typeof a.page==='string'?`page ${a.page}`:undefined;
  return `${input.command}${target?` (${target.length>80?target.slice(0,79)+'…':target})`:''}`;
}
/** The first text of every startup this client returns: the context ID and the outside role. */
export function startupHeading(context:string){
  return `Context ID: ${context}. Use this client context on later calls. Each fresh helper or replacement context calls startup again. With multiple connections, name the destination memoir even for commands with a batch or task handle.\n\nRole: outside assistant. Follow your current assignment and → [[system:external]]. Memoir's scribes and editor perform memory changes in their own tasks.`;
}
export class MemoirClient {
  private contexts=new Map<string,ClientContext>();
  private readonly startupPages?:StartupPage[];
  private preparing=new Set<string>();
  private outputs=new Map<string,{delivery:string;result:any;acknowledgments:[string,string][]}>();
  private identities=new Map<string,string>();
  private identityFailures=new Set<string>();
  readonly connections:readonly ClientConnection[];
  private now:()=>number;
  private store?:ClientStateStore;
  private leases=new Map<string,ClientStateLease>();
  private stateIds=new WeakMap<ClientContext,string>();
  constructor(connections:ClientConnection[],options:{now?:()=>number;store?:ClientStateStore;startupPages?:StartupPage[]}={}) {
    if(options.startupPages!==undefined){
      if(!validStartupPages(options.startupPages)||options.startupPages.some(p=>!connections.some(c=>c.name===p.memoir)))throw Error('invalid_client_configuration');
      this.startupPages=options.startupPages.map(ref=>({...ref}));
    }
    this.store=options.store;
    this.now=options.now??(()=>Math.floor(Date.now()/1000));
    if(!connections.length||connections.length>32||new Set(connections.map(c=>c.name)).size!==connections.length||connections.some(c=>! /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(c.name)||c.name==='system'))throw Error('invalid_client_configuration');
    this.connections=connections.map(c=>({...c}));
    for(const c of connections)if(c.identity!==undefined){if(typeof c.identity!=='string'||!c.identity||c.identity.length>256)throw Error('invalid_client_configuration');this.identities.set(c.name,c.identity);}
  }
  private snapshot(context:string,state:ClientContext){
    const {metadata,bindings,receivedAcks,contexts,teaching,targets,chains,inflight,acknowledged,routes,...plain}=state;
    const sets=(m:Map<string,Set<string>>)=>[...m].map(([key,value])=>[key,[...value]]);
    return {version:1,state:{...plain,metadata:[...metadata],bindings:[...bindings].map(([key,value])=>[key,sets(value)]),
      receivedAcks:[...receivedAcks],contexts:[...contexts],teaching:[...teaching],targets:sets(targets),chains:chains.snapshot(),
      inflight:[...inflight],acknowledged:[...acknowledged],routes:sets(routes)},
      identities:[...this.identities],identityFailures:[...this.identityFailures],output:this.outputs.get(context)};
  }
  private restore(context:string,value:any){
    try{
      if(value?.version!==1||!value.state)throw Error();
      const s=value.state;
      for(const key of ['metadata','bindings','receivedAcks','contexts','teaching','targets','inflight','acknowledged','routes'])if(!Array.isArray(s[key])||s[key].some((p:any)=>!Array.isArray(p)||p.length!==2||typeof p[0]!=='string'))throw Error();
      if(s.chains?.version!==1||!Array.isArray(s.sharedTeaching)||!Array.isArray(value.identities)||!Array.isArray(value.identityFailures)||s.progress&&(!s.progress.input||!Array.isArray(s.progress.content))||value.output&&(!Array.isArray(value.output.result?.content)||typeof value.output.delivery!=='string'||!Array.isArray(value.output.acknowledgments)))throw Error();
      const sets=(entries:[string,string[]][])=>new Map(entries.map(([k,v])=>[k,new Set(v)]));
      const state:ClientContext={...s,metadata:new Map(s.metadata),bindings:new Map(s.bindings.map(([k,v]:[string,[string,string[]][]])=>[k,sets(v)])),
        receivedAcks:new Map(s.receivedAcks),contexts:new Map(s.contexts),teaching:new Map(s.teaching),targets:sets(s.targets),
        inflight:new Map(s.inflight),acknowledged:new Map(s.acknowledged),routes:sets(s.routes),
        chains:new ClientReadingRoutes(this.now,s.chains,()=>this.checkpoint(state))};
      for(const [name,id] of value.identities){if(this.identities.has(name)&&this.identities.get(name)!==id)throw Error();this.identities.set(name,id);}
      for(const name of value.identityFailures)this.identityFailures.add(name);
      this.contexts.set(context,state);this.stateIds.set(state,context);
      if(value.output)this.outputs.set(context,value.output);
      return state;
    }catch{throw new ClientStateError('context_state_unavailable');}
  }
  private checkpoint(state:ClientContext){
    if(!this.store)return;
    const id=this.stateIds.get(state)!,lease=this.leases.get(id);
    if(!lease)throw new ClientStateError('context_state_unavailable');
    lease.save(this.snapshot(id,state));
  }
  close(){this.store?.close();}
  private discovery(state:ClientContext,connection:ClientConnection,metadata:CommandDiscovery,admit=true){
    if(!validContract(metadata))throw Error('contract_mismatch');
    if(metadata.view!==undefined&&metadata.view!=='external'&&metadata.view!=='owner'||metadata.testMode!==undefined&&typeof metadata.testMode!=='boolean')throw Error('invalid_backend_response');
    if(metadata.identity===undefined&&metadata.routes===undefined){if(admit)state.metadata.set(connection.name,metadata);return;}
    if(typeof metadata.identity!=='string'||!metadata.identity||metadata.identity.length>256||!Array.isArray(metadata.routes)||metadata.routes.length>128||
      this.identities.has(connection.name)&&this.identities.get(connection.name)!==metadata.identity){this.identityFailures.add(connection.name);throw Error('connection_identity');}
    for(const r of metadata.routes){
      if(!r||Object.keys(r).some(k=>!['issuer','target','endpoint','grant','name','placement'].includes(k))||![r.issuer,r.target,r.grant].every(v=>typeof v==='string'&&v.length>0&&v.length<=256)||
        typeof r.name!=='string'||! /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(r.name)||r.name==='system'||typeof r.endpoint!=='string')throw Error('invalid_backend_response');
      if(r.placement!==undefined){const p=validateLifecycleState(r.placement);if(p.memoir!==r.target||lifecycleEndpoint(p)!==r.endpoint)throw Error('invalid_backend_response');}
      commandEndpoint(r.endpoint);
    }
    if(metadata.participant!==undefined&&(typeof metadata.participant!=='string'||!metadata.participant))throw Error('invalid_backend_response');
    for(const [name,other] of state.metadata)if(name!==connection.name&&other.identity===metadata.identity&&other.participant&&metadata.participant&&other.participant!==metadata.participant)throw Error('participant_conflict');
    if(!admit)return;
    state.metadata.set(connection.name,metadata);
    this.identities.set(connection.name,metadata.identity);this.target(state,connection.name,metadata.identity);
    for(const route of metadata.routes){
      this.target(state,route.name,route.target);state.chains.addRoot(connection.name,route);
    }
  }
  private doors(state:ClientContext,doors:DeliveredDoor[],origin:string){
    for(const d of doors){state.chains.doors(d.spelling.split(':')[0],d.memoir,origin);
      this.target(state,d.spelling.split(':')[0],d.memoir);
    }
  }
  private target(state:ClientContext,name:string,identity:string){const ids=state.targets.get(name)??new Set<string>();ids.add(identity);state.targets.set(name,ids);}
  private async exchange(state:ClientContext,connection:ClientConnection,input:CommandInput,
    deadline=deadlineAfter(input.command==='wait'?clientTimeouts.waitMs:clientTimeouts.ordinaryMs),knownContract?:CommandDiscovery,teaching?:{view:TeachingView;testing?:boolean;page?:string;reuse?:boolean},startupBudget?:number) {
    const metadata=knownContract??state.metadata.get(connection.name)??await beforeDeadline(deadline,signal=>connection.backend.contract(signal));
    const contract:CommandContract={api:metadata.api,teaching:metadata.teaching,...(metadata.version!==undefined?{version:metadata.version}:{})};
    if(!validContract(contract)||state.contract&&!matches(state.contract,contract))throw Error('contract_mismatch');
    this.discovery(state,connection,metadata);
    // A failed wait is never retained, and one an earlier client release
    // retained is dropped: it would be retried first under this call's
    // deadline, which its held observation cannot meet.
    let interrupted=state.inflight.get(connection.name);
    if(interrupted&&heldObservation(interrupted.input)){state.inflight.delete(connection.name);interrupted=undefined;}
    const request=interrupted??{contract,alias:connection.name,input,received:[...state.teaching.values()],...(state.sharedTeaching.length?{sharedTeaching:state.sharedTeaching}:{}),...(teaching?{teachingView:teaching.view,teachingTest:!!teaching.testing,...(teaching.reuse?{reuseTeaching:true}:{}),...(teaching.page?{teachingPage:teaching.page}:{})}:{}),...(startupBudget!==undefined?{startupBudget}:{}),requestId:randomUUID(),acknowledge:state.receivedAcks.get(connection.name)??state.acknowledged.get(connection.name)};
    const observation=heldObservation(request.input);
    if(!observation)state.inflight.set(connection.name,request);
    this.checkpoint(state);
    let sent=false;
    const packet=await beforeDeadline(deadline,signal=>{sent=true;return connection.backend.command(request,signal);}).catch(error=>{
      if(observation&&error instanceof ConnectionTimeout)throw new WaitTimeout();
      if(sent&&interrupted&&error instanceof ConnectionTimeout&&JSON.stringify(interrupted.input)!==JSON.stringify(input))throw new EarlierRequestTimeout(interrupted.input,input);
      throw error;
    });
    if(!packet||!packet.contract||!matches(contract,packet.contract)||!Array.isArray(packet.result?.content)||!Array.isArray(packet.teaching)||packet.teaching.length>1024||!packet.teaching.every(validSystemDelivery)||
      !Array.isArray(packet.memoirs)||packet.memoirs.some(name=>typeof name!=='string')||typeof packet.requestId!=='string'||! /^[a-zA-Z0-9-]{1,128}$/.test(packet.requestId)||
      packet.context!==undefined&&(typeof packet.context!=='string'||! /^c-[a-z0-9]+$/.test(packet.context))||request.input.context!==undefined&&packet.context!==request.input.context||
      packet.identities!==undefined&&(!Array.isArray(packet.identities)||packet.identities.some(b=>!b||typeof b.name!=='string'||!b.name||typeof b.memoir!=='string'||!b.memoir||b.memoir.length>256)))throw Error('invalid_backend_response');
    if(packet.requiredTeaching!==undefined&&(!Array.isArray(packet.requiredTeaching)||packet.requiredTeaching.length>512||packet.requiredTeaching.some(p=>typeof p!=='string'||!p.startsWith('sys_'))))throw Error('invalid_backend_response');
    if(packet.sharedTeaching!==undefined&&!validSharedTeaching(packet.sharedTeaching))throw Error('invalid_backend_response');
    if(packet.startup!==undefined&&!validStartupPresentation(packet.startup,packet.result.content))throw Error('invalid_backend_response');
    if(packet.doors!==undefined&&!validDeliveredDoors(packet.doors))throw Error('invalid_backend_response');
    if(packet.discovery){if(!compatible(packet.discovery,packet.contract)||packet.discovery.teaching!==packet.contract.teaching)throw Error('invalid_backend_response');this.discovery(state,connection,packet.discovery,false);}
    const home=packet.identities?.find(binding=>binding.name===connection.name);
    if(home&&this.identities.has(connection.name)&&this.identities.get(connection.name)!==home.memoir){this.identityFailures.add(connection.name);throw Error('connection_identity');}

    // System pages remain whole: the server skipped only pages acknowledged
    // from an earlier complete result in this same context. Startup assembles
    // those results and their separate announcements into one host output.
    state.contract??=contract;
    const replayed=!!interrupted||packet.requestId!==request.requestId;
    if(!replayed)state.metadata.set(connection.name,{...metadata,...packet.contract});
    let updateNotice:string|undefined;
    const currentSource=state.source&&state.metadata.get(state.source);
    if(state.source&&!teaching&&!replayed&&(connection.name===state.source&&state.contract?.teaching!==packet.contract.teaching||currentSource&&releaseRank(packet.contract)>releaseRank(currentSource))){
      state.source=connection.name;state.contract=packet.contract;
      updateNotice="Memoir was updated since this context read its instructions; some may be out of date. Continue your work, and tell the user if something seems wrong. If something doesn't work, consider rereading the relevant system pages from the latest accessible server.";
    }
    if(request.teachingView&&packet.sharedTeaching){
      if(packet.sharedTeaching.view!==request.teachingView||packet.sharedTeaching.source.teaching!==packet.contract.teaching)throw Error('invalid_backend_response');
      state.sharedTeaching=[...state.sharedTeaching.filter(t=>t.view!==request.teachingView),packet.sharedTeaching];
    }
    if(!packet.result.isError){
      if(packet.context)state.contexts.set(connection.name,packet.context);
    }
    for(const receipt of packet.teaching)state.teaching.set(`${receipt.page}:${receipt.presentation}`,receipt);
    if(packet.discovery&&!replayed)this.discovery(state,connection,packet.discovery);
    else if(home)this.discovery(state,connection,{...metadata,identity:home.memoir,routes:metadata.routes??[]});
    const bindings=state.bindings.get(connection.name)??new Map<string,Set<string>>();
    for(const binding of packet.identities??[]){this.target(state,binding.name,binding.memoir);
      const identities=bindings.get(binding.name)??new Set<string>();identities.add(binding.memoir);bindings.set(binding.name,identities);}
    state.bindings.set(connection.name,bindings);
    for(const name of packet.memoirs){if(typeof name!=='string'||name==='system')continue;
      const origins=state.routes.get(name)??new Set<string>();origins.add(connection.name);state.routes.set(name,origins);}
    this.doors(state,packet.doors??[],`account:${connection.name}`);
    state.inflight.delete(connection.name);
    if(!repeatableRead(request.input)||packet.requestId!==request.requestId)state.receivedAcks.set(connection.name,packet.requestId);
    const earlierProtected=packet.requestId!==request.requestId;
    const recovered=!!interrupted||earlierProtected;
    // Announcements belong to the caller's aggregate startup. Pages and every
    // appended account/update/recovery notice retain their exact full blocks.
    let displayed=packet.result;
    if(state.progress?.input.command==='startup'&&packet.startup){
      collectStartup(state.progress.startup??={selections:[],testing:false,partial:false},packet.startup,!!request.teachingView);
      displayed={...packet.result,content:packet.result.content.filter((_:unknown,i:number)=>i!==packet.startup!.announcement)};
    }
    const result=recovered?{...displayed,content:[...displayed.content,
      text(`${earlierProtected?'Recovered an earlier protected result':`${repeatableRead(request.input)?'Retried':'Recovered'} the earlier ${request.input.command} result`} from ${connection.name}. The newly requested operation has not run; read this result before deciding what to do next.`)]}:displayed;
    const shown=updateNotice?{...result,content:[...result.content,text(updateNotice)]}:result;
    if(state.progress){state.progress.content.push(...shown.content);state.progress.isError ||= !!shown.isError;}
    return {result:shown,packet,recovered};
  }
  private async invoke(...args:Parameters<MemoirClient['exchange']>){return (await this.exchange(...args)).result;}
  private failure(connection:string,error:unknown) {
    if(error instanceof ClientStateError)throw error;
    if(error instanceof PreparedAccount)return error.result;
    if(error instanceof Error&&error.message==='memoir_unavailable')return refusal('memoir_unavailable',`${connection}: ${unavailableMessage} Other prepared memoirs remain usable.`);
    if(error instanceof Error&&((error as any).code==='lifecycle_deleted'||error.message==='lifecycle_deleted'))return refusal('lifecycle_deleted',`${connection} was permanently deleted according to authenticated lifecycle evidence. Its old route cannot be used. Other prepared memoirs remain usable.`);
    if(error instanceof Error&&['invalid_arguments','invalid_request','unknown_command','unknown_tool'].includes(error.message))return refusal(error.message,`${connection} rejected this request as ${error.message}. Its installed API may not support this command or MCP client request. Check its release and update guidance; no alternative destination was tried.`);
    if(error instanceof Error&&['command_result_removed','effect_result_removed'].includes(error.message))return refusal(error.message,`${connection}'s acknowledged result was retired by a private lifecycle operation. The operation will not run again. Start a fresh context and inspect retained effects before any new contribution.`);
    if(error instanceof Error&&error.message==='command_incomplete')return refusal('command_incomplete',`${connection} has no complete result for the previous request yet. It may still be running or may have been interrupted. A later call to this connection can recover its result before new work. If it remains unavailable, inspect retained effects from a fresh context; do not repeat the contribution blindly.`);
    if(error instanceof WaitTimeout)return refusal('connection_timeout',
      `${connection} did not answer this wait within the call's deadline. A wait only observes a batch: nothing was changed or lost, and the batch's work continues either way. Call wait again with the same batch to keep waiting, or sent to check it without waiting. Your next call to ${connection} runs as asked. Other prepared destinations remain usable.`);
    if(error instanceof EarlierRequestTimeout)return refusal('connection_timeout',
      `${connection} is still finishing this context's earlier ${described(error.earlier)}, which was retried first and again missed this call's deadline. The requested ${described(error.requested)} has not run. Other prepared destinations remain usable. A later call to this connection retries the earlier request before new work; do not resubmit an uncertain contribution in a fresh context.`);
    if(error instanceof Error&&error.message==='connection_timeout')return refusal('connection_timeout',
      `${connection} did not return a complete result within this call's deadline. It may still have completed on the server. Other prepared destinations remain usable. A later call to this connection recovers any pending result before new work; do not resubmit an uncertain contribution in a fresh context.`);
    if(error instanceof Error&&['delegated_expired','delegated_denied','remote_read_only','connection_identity','remote_context_scope','invalid_backend_response','memoir_ambiguous','reading_discovery_limit','reading_route_unavailable','delegated_discovery_response','delegated_discovery_limit'].includes(error.message))return refusal(error.message,`${connection} could not complete this page operation. No other account or route was tried. Other prepared destinations remain usable.`);
    const mismatch=error instanceof Error&&error.message==='contract_mismatch';
    return refusal(mismatch?'contract_mismatch':'connection_unavailable',mismatch
      ?`${connection} has an unsupported API series. Other compatible memoirs remain usable.`
      :`${connection} could not complete the request. No other destination was tried. Inspect sent/unsent before repeating a contribution.`);
  }
  private readingHost(state:ClientContext){return {
    loaded:(identity:string)=>{
      const accounts=this.connections.filter(c=>this.identities.get(c.name)===identity);
      if(accounts.length>1)throw Error('memoir_ambiguous');
      if(this.identityFailures.size||this.connections.some(c=>!this.identities.has(c.name)))throw Error('connection_identity');
      return accounts[0]?.name;
    },
    account:async(name:string,deadline:number)=>{
      const connection=this.connections.find(c=>c.name===name);if(!connection)throw Error('connection_unavailable');
      connection.backend.assertAvailable?.();
      const context=state.contexts.get(name);
      if(!context)throw new PreparedAccount(refusal('startup_required',`${name} has no backend context. Call startup with this same client context, then choose your next operation.`));
      return {name,backend:connection.backend,context,identity:this.identities.get(name)!};
    },
    participant:(account:{name:string;identity:string},name:string,target:string)=>{
      // Discovery may have used a loaded participant instead of the route that
      // led here. Keep that provenance for selected cohost reads and refusals.
      const alias=target===account.identity?account.name:name;
      const bindings=state.bindings.get(account.name)??new Map<string,Set<string>>();
      const ids=bindings.get(alias)??new Set<string>();ids.add(target);bindings.set(alias,ids);state.bindings.set(account.name,bindings);
      const origins=state.routes.get(alias)??new Set<string>();origins.add(account.name);state.routes.set(alias,origins);
      this.target(state,alias,target);
    },
    bind:(name:string,target:string)=>this.target(state,name,target)
  };}
  /** Durable checkpoints precede network effects and host delivery. The lock is
   * per context; independent contexts and other stdio processes keep working. */
  async prepare(input:CommandInput):Promise<{result:any;delivery:string}> {
    const requested=typeof input?.context==='string'?input.context:undefined;
    if(requested&&this.preparing.has(requested))return {delivery:randomUUID(),result:refusal('context_busy','Wait for this context’s outstanding call before making the next one. Nothing was done.')};
    let context=requested,lease:ClientStateLease|undefined;
    try{
      if(this.store){
        if(requested){lease=this.store.claim(requested);if(lease)this.restore(requested,lease.value);}
        else if(input?.command==='startup'){
          do{context=newContextId();lease=this.store.claim(context,true);}while(!lease);
        }
        if(lease)this.leases.set(context!,lease);
      }
      if(context)this.preparing.add(context);
      const pending=context&&this.outputs.get(context);
      if(pending)return {delivery:pending.delivery,result:{...pending.result,content:[...pending.result.content,text('The previous complete result is being delivered again. The newly requested operation has not run.')]}};
      const state=context?this.contexts.get(context):undefined,interrupted=state?.progress;
      let result:any;
      if(interrupted?.content.length){
        result={...(interrupted.isError?{isError:true}:{}),content:[...(interrupted.input.command==='startup'?composeStartup(interrupted.content,interrupted.startup,false):interrupted.content),text(`Recovered the completed parts of the interrupted ${interrupted.input.command}. The newly requested operation has not run. ${interrupted.input.command==='startup'?'Startup is incomplete; call startup with this same context to continue.':'Read these results before choosing your next operation.'}`)]};
      }else{
        result=await this.execute(interrupted?{...interrupted.input,context}:input,context);
        if(interrupted)result={...result,content:[...result.content,text(`Recovered the interrupted ${interrupted.input.command}. The newly requested operation has not run.`)]};
      }
      context??=/^Context ID: (c-[a-z0-9]+)/.exec(result.content?.[0]?.text??'')?.[1];
      const delivery=context?`${context}/${randomUUID()}`:randomUUID();
      if(context&&this.contexts.has(context)){
        const state=this.contexts.get(context)!;
        this.outputs.set(context,{result,delivery,acknowledgments:[...state.receivedAcks]});state.receivedAcks.clear();delete state.progress;
        this.checkpoint(state);
      }
      return {result,delivery};
    }catch(error){
      if(!(error instanceof ClientStateError))throw error;
      return {delivery:randomUUID(),result:refusal(error.message,error.message==='context_busy'
        ?'Wait for this context’s outstanding call before making the next one. Nothing was done.'
        :'The Memoir MCP client could not retain or recover this context safely. Its administrator must check the private context store. Earlier effects may exist; do not repeat contributions in a fresh context.')};
    }finally{
      if(context){this.preparing.delete(context);this.leases.delete(context);if(this.store){this.contexts.delete(context);this.outputs.delete(context);}}
      lease?.release();
    }
  }
  delivered(delivery:string) {
    if(!/^c-[a-z0-9]+\/[a-z0-9-]+$/.test(delivery))return;
    const context=delivery.split('/')[0];if(this.preparing.has(context))return;
    let lease:ClientStateLease|undefined;
    try{
      if(this.store){lease=this.store.claim(context);if(!lease)return;this.leases.set(context,lease);this.restore(context,lease.value);}
      const pending=this.outputs.get(context);
      if(pending?.delivery!==delivery)return;
      const state=this.contexts.get(context)!;for(const [name,id] of pending.acknowledgments)state.acknowledged.set(name,id);
      this.outputs.delete(context);this.checkpoint(state);
    }catch(error){
      // An unrecorded transport acceptance must replay output, never its effect.
      if(!(error instanceof ClientStateError))throw error;
      if(error.message!=='context_busy')process.stderr.write('Memoir MCP client could not record output acceptance; retained output will need recovery.\n');
    }finally{if(lease){this.contexts.delete(context);this.outputs.delete(context);this.leases.delete(context);lease.release();}}
  }
  /** Programmatic host: resolving call transfers the complete output to caller.
   * Adapters use prepare/delivered so interrupted writes retain the packet. */
  async call(input:CommandInput):Promise<any>{const p=await this.prepare(input);this.delivered(p.delivery);return p.result;}
  private async execute(input:CommandInput,reservedContext?:string):Promise<any> {
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['command','context','arguments'].includes(k))||
      typeof input.command!=='string'||!input.command||input.context!==undefined&&typeof input.context!=='string'||
      input.arguments!==undefined&&(!input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)))return refusal('invalid_arguments','Use command, context and arguments.');
    const fresh=input.command==='startup'&&input.context===undefined;
    let context=input.context??reservedContext;
    if(fresh&&!context){do{context=newContextId();}while(this.contexts.has(context));}
    if(!context)return refusal('context_required','Call startup first, then use its context ID.');
    let state=this.contexts.get(context);
    if(fresh){
      if(!this.store&&this.contexts.size>=1024)return refusal('context_capacity','This client has reached its context capacity. Start a fresh client and fresh AI contexts; existing server effects remain retained.');
      state={metadata:new Map(),sharedTeaching:[],bindings:new Map(),receivedAcks:new Map(),contexts:new Map(),teaching:new Map(),inflight:new Map(),acknowledged:new Map(),targets:new Map([...this.identities].map(([name,id])=>[name,new Set([id])])),chains:new ClientReadingRoutes(this.now,undefined,()=>this.checkpoint(state!)),routes:new Map(this.connections.map(c=>[c.name,new Set([c.name])]))};this.contexts.set(context,state);this.stateIds.set(state,context);
    }
    if(!state)return refusal('context_unknown','This client does not hold that context. Call startup for a fresh AI context, or ask the MCP client administrator to check its configuration and retained state. Inspect prior effects before repeating contributions.');

    state.progress={input:{...input,context},content:[]};
    if(input.command==='startup'){
      const args=input.arguments??{};
      if(Object.keys(args).some(k=>k!=='indexes'&&k!=='pages')||
        args.indexes!==undefined&&typeof args.indexes!=='boolean'||
        args.pages!==undefined&&(args.indexes!==undefined||!validStartupPages(args.pages)))return refusal('invalid_arguments','Use pages with an ordered list of {memoir,page} selections, or indexes:false to defer them.');
      const selected:StartupPage[]|undefined=args.pages??(args.indexes===false?undefined:this.startupPages);
      try{refuseIdArguments(selected,{page:()=>undefined,memoir:()=>undefined});}catch(error){return refusal((error as any).code,(error as Error).message);}
      const content:any[]=[text(startupHeading(context))];
      state.progress.content.push(content[0]);
      const recoveredOutput=(out:{recovered:boolean;result:any})=>{
        if(!out.recovered)return;
        content.push(...out.result.content);
        return {content:[...composeStartup(content,state.progress?.startup,false),text('The earlier result was recovered; the requested startup has not completed. Read this result, then call startup with this same context to continue.')]};
      };
      let failed=0;
      const deadline=deadlineAfter(clientTimeouts.startupMs);
      // A retry reaches previously deferred connections before replaying stalled
      // startup requests, within the same aggregate budget.
      const connections=[...this.connections].sort((a,b)=>Number(state!.inflight.has(a.name))-Number(state!.inflight.has(b.name)));
      // Contract probes have no reading effects. Bound and parallelize them so
      // an offline list cannot multiply the startup delay. Commands stay in
      // order: their exact teaching is reused within the assembled output.
      const probes=await Promise.allSettled(this.connections.map(connection=>
        beforeDeadline(Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),
          signal=>connection.backend.contract(signal))));
      const contracts=new Map<string,PromiseSettledResult<CommandDiscovery>>();
      for(const [i,connection] of this.connections.entries()){
        let probe=probes[i];
        if(probe.status==='fulfilled')try{this.discovery(state,connection,probe.value);}catch(reason){probe={status:'rejected',reason};}
        contracts.set(connection.name,probe);
      }
      if([...contracts.values()].some(p=>p.status==='rejected'&&p.reason instanceof Error&&p.reason.message==='participant_conflict'))return refusal('participant_conflict','One configured login may use at most one authenticated participant per memoir. Remove the conflicting participant connection and start a fresh context.');
      const available=connections.filter(c=>contracts.get(c.name)?.status==='fulfilled');
      available.sort((a,b)=>releaseRank((contracts.get(b.name) as PromiseFulfilledResult<CommandDiscovery>).value)-releaseRank((contracts.get(a.name) as PromiseFulfilledResult<CommandDiscovery>).value));
      const views=[...new Set(['external',...available.map(c=>state!.metadata.get(c.name)?.view??'external')])] as TeachingView[];
      const testing=available.some(c=>state!.metadata.get(c.name)?.testMode);
      const failedSources=new Set<string>();
      let source:ClientConnection|undefined;
      {
        for(const candidate of available){
          if(performance.now()>=deadline)break;
          try{
            const out=await this.exchange(state,candidate,{command:'startup',context:state.contexts.get(candidate.name),arguments:{indexes:false}},
              Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),state.metadata.get(candidate.name),{view:views[0]??'external',testing});
            if(out.recovered&&out.packet.sharedTeaching?.pages.some(p=>p.page==='sys_external')){state.source=candidate.name;state.contract=out.packet.contract;}
            const recovery=recoveredOutput(out);if(recovery)return recovery;
            if(!out.packet.sharedTeaching?.pages.some(p=>p.page==='sys_external')){failedSources.add(candidate.name);content.push(...refusal('teaching_unavailable',`${candidate.name} did not supply complete common instructions.`).content);continue;}
            content.push(...out.result.content);
            source=candidate;state.source=candidate.name;state.contract=out.packet.contract;break;
          }catch(error){failedSources.add(candidate.name);content.push(...this.failure(candidate.name,error).content);}
        }
      }
      if(source){
        for(const view of views)if(!state.sharedTeaching.some(t=>t.view===view&&t.source.teaching===state!.metadata.get(source!.name)!.teaching&&t.pages.some(p=>p.page==='sys_external')&&(!testing||t.pages.some(p=>p.page==='sys_testing')))){
          try{const out=await this.exchange(state,source,{command:'startup',context:state.contexts.get(source.name),arguments:{indexes:false}},
            Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),undefined,{view,testing});const recovery=recoveredOutput(out);if(recovery)return recovery;content.push(...out.result.content);}
          catch(error){failed++;content.push(...this.failure(source.name,error).content);}
        }
      }
      // Interleaved selections keep caller order. Other configured accounts still
      // establish contexts so the next explicit read can address them directly.
      const plan:{connection?:ClientConnection;target?:StartupPage}[]=selected===undefined
        ?connections.map(connection=>({connection}))
        :[...selected.map(target=>({connection:this.connections.find(c=>c.name===target.memoir),target})),
          ...connections.filter(c=>!selected.some(ref=>ref.memoir===c.name)).map(connection=>({connection}))];
      // Once notices also consume the reserved space, finish with one recovery
      // instruction. Sending more selections could credit pages the host cuts off.
      const remaining=()=>pageHeadroom-JSON.stringify(composeStartup(content,state!.progress?.startup,false)).length-8192;
      for(const {connection,target} of plan){
        if(selected!==undefined&&remaining()<=0){
          failed++;content.push(text('Remaining startup selections were deferred at the output limit.'));break;
        }
        if(!connection){failed++;content.push(...refusal('memoir_unavailable',`No configured connection named ${target!.memoir}. Other selections remain usable.`).content);continue;}
        const contract=contracts.get(connection.name)!;
        if(contract.status==='rejected'){failed++;content.push(...this.failure(connection.name,contract.reason).content);continue;}
        if(target&&contract.value.startupPages!==true){
          failed++;content.push(...refusal('startup_pages_unsupported',`${connection.name} does not support startup page selections. Use ordinary startup and read the requested page explicitly.`).content);continue;
        }
        if(failedSources.has(connection.name)){failed++;continue;}
        if(!source){failed++;content.push(...refusal('startup_deferred',`${connection.name} was not attempted because startup could not obtain complete common instructions. Call startup with this same client context to recover.`).content);continue;}
        if(performance.now()>=deadline){failed++;content.push(...refusal('startup_deferred',`${connection.name} was not attempted because startup reached its time budget. Call startup with this same client context to prepare it; any earlier pending request still needs recovery.`).content);continue;}
        try{
          const request=()=>({...input,context:state!.contexts.get(connection.name),
            arguments:target?{pages:[target]}:selected!==undefined||connection.startup===false?{indexes:false}:args});
          // Leave room for notices from every remaining selection. The server
          // checks the actual serialized result before committing its reading credit.
          const budget=()=>target?Math.max(0,remaining()):undefined;
          let out=await this.exchange(state,connection,request(),Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),contract.value,undefined,budget());
          const recovery=recoveredOutput(out);if(recovery)return recovery;
          // Startup alone may automatically read missing system requirements.
          // Every source read still checks its own graph; ordinary reads remain progressive.
          content.push(...out.result.content);
          const todo=[...(out.packet.requiredTeaching??[])],attempted=new Set<string>();
          const view=contract.value.view??'external';
          while(todo.length&&performance.now()<deadline){
            const page=todo.shift()!;
            if(state.sharedTeaching.some(t=>t.view===view&&t.source.teaching===state!.metadata.get(source!.name)?.teaching&&t.pages.some(r=>r.page===page)))continue;
            if(attempted.has(page))break;attempted.add(page);
            const taught=await this.exchange(state,source,{command:'read',context:state.contexts.get(source.name),arguments:{memoir:'system',page:page.slice(4)}},
              Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),undefined,{view,page});
            const recovery=recoveredOutput(taught);if(recovery)return recovery;
            content.push(...taught.result.content);
            if(taught.packet.requiredTeaching?.length){attempted.delete(page);todo.unshift(...taught.packet.requiredTeaching.filter(required=>required!==page),page);}
          }
          if(out.packet.requiredTeaching?.length&&!todo.length){
            out=await this.exchange(state,connection,request(),Math.min(deadline,deadlineAfter(clientTimeouts.startupConnectionMs)),contract.value,undefined,budget());
            const retriedRecovery=recoveredOutput(out);if(retriedRecovery)return retriedRecovery;
            content.push(...out.result.content);
          }
          if(target&&(out.result.isError||out.packet.startup?.partial||out.packet.requiredTeaching?.length))content.push(text(`Could not finish startup for ${target.memoir} / ${target.page}. Inspect the reported failure before using that page.`));
          if(out.result.isError||out.packet.requiredTeaching?.length||out.packet.startup?.partial)failed++;
        }catch(error){failed++;content.push(...this.failure(connection.name,error).content);}
      }
      if(failed&&selected!==undefined)content.push(text('To retry this selection, use the same context and ordered pages, or read the missing prerequisites and pages individually.'));
      return {content:composeStartup(content,state.progress?.startup,!failed)};
    }
    let args=input.arguments??{};
    try{refuseIdArguments(args,{page:()=>undefined,memoir:()=>undefined});}catch(error){return refusal((error as any).code,(error as Error).message);}
    // Discovery can retain routes before startup delivers a common contract.
    // No route can use that metadata as evidence of completed preparation.
    if(!state.contract)return refusal('startup_required','This client context has not completed common startup preparation. Call startup with this same client context, then choose your next operation.');
    if(typeof args.memoir==='string'&&typeof args.page==='string'){
      const spelling=doorSpelling(args.memoir,args.page);
      if(spelling){args={...args,page:spelling.slice(args.memoir.length+1)};input={...input,arguments:args};}
    }
    const memoir=args.memoir,deadline=deadlineAfter(input.command==='wait'?clientTimeouts.waitMs:clientTimeouts.ordinaryMs);
    const operation=readingOperation(deadline);
    // Authenticated doors identify memoir routes; page names resolve at the source.
    const known=typeof memoir==='string'?state.targets.get(memoir):undefined;
    const discoveryTarget=(known?.size===1?[...known][0]:undefined);
    if(typeof memoir==='string'&&discoveryTarget&&!this.connections.some(c=>c.name===memoir||this.identities.get(c.name)===discoveryTarget)&&!state.chains.candidates(memoir,discoveryTarget).length&&
      ![...state.bindings.values()].some(bindings=>[...bindings.values()].some(ids=>ids.size===1&&ids.has(discoveryTarget)))){
      try{await state.chains.continue(memoir,discoveryTarget,state.contract,this.readingHost(state),operation);}
      catch(error){return this.failure(memoir,error);}
    }
    const origins=typeof memoir==='string'?state.routes.get(memoir):undefined;
    const targets=typeof memoir==='string'?state.targets.get(memoir):undefined;
    const explicit=typeof memoir==='string'?this.connections.find(c=>c.name===memoir):undefined;
    if(!explicit&&(targets&&targets.size>1||(!targets?.size&&origins&&origins.size>1)))return refusal('memoir_ambiguous','That memoir name identifies several destinations. Configure distinct connection or link names before using it; nothing was done.');
    const identity=targets?.values().next().value;
    const loaded=identity?this.connections.filter(c=>this.identities.get(c.name)===identity):[];
    if(!explicit&&loaded.length>1)return refusal('memoir_ambiguous','Several loaded accounts address this memoir. Name the desired account connection; nothing was done.');
    let connection=memoir==='system'||input.command==='help'&&memoir===undefined
      ?this.connections.find(c=>c.name===state!.source&&state!.contexts.has(c.name))
      :explicit??loaded[0]??(typeof memoir==='string'?this.connections.find(c=>origins?.has(c.name)):this.connections.length===1?this.connections[0]:undefined);
    if(identity&&!explicit&&!loaded.length){
      // A containing page's alias can differ from this participant backend's
      // cohost alias. Only authenticated, retained backend bindings route it.
      const candidates=this.connections.flatMap(c=>{
        const names=[...(state!.bindings.get(c.name)??[])].filter(([,ids])=>ids.size===1&&ids.has(identity!)).map(([name])=>name);
        return names.length?[{connection:c,name:names.includes(memoir as string)?memoir as string:names[0]}]:[];
      });
      if(candidates.length>1)return refusal('memoir_ambiguous','Several participant connections address this memoir. Nothing was done.');
      connection=candidates[0]?.connection;
      if(connection)input={...input,arguments:{...args,memoir:candidates[0].name}};
    }
    const delegated=typeof memoir==='string'?state.chains.candidates(memoir,identity):[];
    if(!explicit&&identity&&connection&&this.identities.get(connection.name)!==identity&&(this.identityFailures.size||this.connections.some(c=>!this.identities.has(c.name))))return refusal('connection_identity','A loaded account has no verified memoir identity. Restore its connection or configure its previously verified identity before using inherited access.');
    if(!connection&&delegated.length&&input.command==='read'&&typeof args.page==='string'){
      const system=/^(?:sys_([a-z][a-z0-9-]*)|(?:\[\[)?system:([a-z][a-z0-9-]*)(?:\]\])?)$/.exec(args.page);
      if(system)return this.execute({...input,arguments:{...args,memoir:'system',page:system[1]??system[2]}});
    }
    if(!connection&&delegated.length){
      if(this.identityFailures.size||this.connections.some(c=>!this.identities.has(c.name)))return refusal('connection_identity','A loaded account has no verified memoir identity. Restore its connection or configure its previously verified identity before using inherited access.');
      const pinned=state.chains.selected(memoir as string,identity);
      if(!pinned&&delegated.length!==1)return refusal('memoir_ambiguous','Several reading routes address this name. Configure one unambiguous route; nothing was done.');
      const selected=pinned??delegated[0];
      state.chains.pin(memoir as string,selected.target,selected);
      try{
        const reader=await state.chains.reader(selected,this.readingHost(state),operation);
        const output=await reader.command(input,state.contract,[...state.teaching.values()],operation,state.sharedTeaching);
        this.doors(state,output.packet.doors??[],selected.key);
        for(const receipt of output.teaching)state.teaching.set(`${receipt.page}:${receipt.presentation}`,receipt);

        return output.result;
      }catch(error){
        // Outside teaching names this command, and a reading route carries only
        // remote reads: say which command reads here instead.
        if(input.command==='read_with_preparation'&&error instanceof Error&&error.message==='remote_read_only')
          return refusal('remote_read_only',`read_with_preparation is not available for ${memoir}, a memoir on another server. Read its pages one at a time with read. Nothing was done.`);
        return this.failure(memoir as string,error);
      }
    }
    if(!connection)return refusal('memoir_required',`Name the destination memoir: ${[...new Set([...this.connections.map(c=>c.name),...state.chains.names.keys()])].join(', ')}. Handles do not select a server.`);
    // A route alias for Company uses the loaded Company's own local alias.
    if(loaded.includes(connection)&&memoir!==connection.name)input={...input,arguments:{...args,memoir:connection.name}};
    try{connection.backend.assertAvailable?.();}catch(error){return this.failure(connection.name,error);}
    const backendContext=state.contexts.get(connection.name);
    if(!backendContext)return refusal('startup_required',`${connection.name} has no backend context. Call startup with this same client context, then choose your next operation.`);
    try{
      if(memoir==='system'&&input.command==='read'){
        const views=[...new Set(['external',...[...state.metadata.values()].map(m=>m.view??'external')])] as TeachingView[],content:any[]=[];let isError=false,targetPage:string|undefined;
        for(const [i,view] of views.entries()){
          try{
            const out=await this.exchange(state,connection,{...input,context:backendContext},deadline,undefined,{view,...(i&&targetPage?{page:targetPage,reuse:true}:{})});
            targetPage=out.packet.teaching.at(-1)?.page??targetPage;
            content.push(...out.result.content);isError||=!!out.result.isError;
            if(out.recovered)break;
          }catch(error){
            // Earlier view receipts refer to these complete bodies. A later
            // view failing must not discard them from the assembled response.
            content.push(...this.failure(connection.name,error).content);isError=true;break;
          }
        }
        return {...(isError?{isError:true}:{}),content};
      }
      return await this.invoke(state,connection,{...input,context:backendContext},deadline);
    }
    catch(error){return this.failure(connection.name,error);}
  }
}

class PreparedAccount extends Error {readonly result:any;constructor(result:any){super('account_prepared');this.result=result;}}
