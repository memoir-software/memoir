import {lifecycleEndpoint,validateLifecycleState,type UnitLifecycleState} from './unit-lifecycle-contract.ts';
/** Private, directional worker connections. No credentials enter model tools. */
import {remoteHandles} from './handles.ts';
import {present,tableNames,refuseIdArguments} from './presentation.ts';
import {reservedReadingNames} from './reading-access.ts';
import {doorSpelling,optionalDoor,retainForeignReference,validDeliveredDoors} from './foreign-references.ts';
import {randomUUID} from 'node:crypto';
import type {Engine} from './engine/core.ts';
import {digest,fail,row,MemoirError} from './store.ts';
import {HttpCommandBackend} from './memoir-client.ts';
import {loadPrivateReadingConfiguration} from './delegated-config.ts';
import type {RemoteReadRequest,RemoteReadPacket} from './remote-worker-api.ts';
import {remoteReadCommands} from './shared-commands.ts';
import {validateRemotePreparation} from './remote-preparation.ts';
import {beforeDeadline,deadlineAfter,clientTimeouts,ConnectionTimeout} from './client-deadline.ts';
import type {DelegatedConfiguration} from './delegated-read-auth.ts';
import {WorkerReadHolders} from './worker-read-holder.ts';
import {WorkerReadingRoutes,type WorkerReadingRoute} from './worker-reading-routes.ts';
import type {WorkerReadingOperation} from './worker-reading-authority.ts';
import {deliveredPacketDoors} from './remote-worker-doors.ts';
import {frameDelegatedPacket} from './delegated-read-client.ts';

export interface RemoteWorkerConnection {from:string;name:string;target:string;endpoint:string;token?:string;grant?:string;maxBytes?:number;placement?:UnitLifecycleState;}
export interface DelegatedWorkerOptions {configuration:()=>DelegatedConfiguration;privateStateRoot:string;}
const verbatim=new Set(['text','content','markdown','quote','preceding','following','message','query','page','name','title','description']);
/** A remote short handle must never accidentally name a local source when
 * copied into a writing operation. Exact evidence text remains untouched. */
function scopedHandles(value:any,name:string,unwrap=false):any {
  if(Array.isArray(value))return value.map(v=>scopedHandles(v,name,unwrap));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,verbatim.has(k)?v:scopedHandles(v,name,unwrap)]));
  if(typeof value!=='string')return value;
  const short=unwrap&&value.startsWith(name+'/')?value.slice(name.length+1):value;
  return /^[a-z]-[a-z0-9]{6}$/.test(short)?unwrap?short:`${name}/${short}`:value;
}
export class RemoteWorkerReads {
  private busy=new Set<string>();
  private engine:Engine;private config:()=>RemoteWorkerConnection[];
  private holders?:WorkerReadHolders;
  private delegated?:DelegatedWorkerOptions;
  private readingRoutes?:WorkerReadingRoutes;
  constructor(engine:Engine,config:()=>RemoteWorkerConnection[],delegated?:DelegatedWorkerOptions){
    this.engine=engine;this.config=config;this.delegated=delegated;if(delegated){this.holders=new WorkerReadHolders(delegated.privateStateRoot);this.readingRoutes=new WorkerReadingRoutes(engine,t=>this.connections(t),delegated.configuration,this.holders);}
  }
  private connections(token:string){
    const s=this.engine.session(token);if(s.data.role==='external'||!s.data.task)fail('remote_worker_required');
    const all=this.config();if(!Array.isArray(all)||all.length>128)fail('remote_read_configuration');
    const seen=new Set<string>();
    for(const c of all){
      if(!c||Object.keys(c).some(k=>!['from','name','target','endpoint','token','grant','maxBytes','placement'].includes(k))||
        ![c.from,c.name,c.target,c.endpoint].every(x=>typeof x==='string'&&!!x)||
        (c.grant===undefined?typeof c.token!=='string'||!c.token:typeof c.grant!=='string'||!c.grant||c.token!==undefined||!this.delegated)||
        !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(c.name)||c.name==='system'||
        c.maxBytes!==undefined&&(!Number.isInteger(c.maxBytes)||c.maxBytes<1024||c.maxBytes>1024*1024)||
        seen.has(`${c.from}:${c.name}`)||this.engine.memoirNames(c.from).has(c.name))fail('remote_read_configuration');
      if(c.placement!==undefined){const p=validateLifecycleState(c.placement);if(p.memoir!==c.target||lifecycleEndpoint(p)!==c.endpoint)fail('remote_read_configuration');}
      const reserved=reservedReadingNames(this.engine.store,c.from).get(c.name);if(reserved&&reserved!==c.target)fail('remote_read_configuration');
      seen.add(`${c.from}:${c.name}`);
    }
    return all.filter(c=>c.from===s.memoir);
  }
  async validatePublication(token:string,call:string,check:(value:any)=>void){
    const deadline=deadlineAfter(clientTimeouts.ordinaryMs),e=this.engine,plan=e.foreignPlan(token),routes=new Map<string,{name:string;route:WorkerReadingRoute}>(),observations:Record<string,string>={};
    for(const id of plan.references){
      const ref=optionalDoor(e.store,e.session(token).memoir,id)!;
      const read=e.store.get(`${e.session(token).id}:foreign-read:${ref.canonical}`);
      const name=read?.data.route??ref.data.route;
      const args={memoir:name,page:ref.data.name};
      // Use this context's selected authority, including a pinned chain. A
      // retained unopened occurrence may discover its route only on demand.
      const result=await this.call(token,'preparation',args,`${call}:foreign:${id}`,value=>{if(value.recovered)check(value);},deadline,{memoir:ref.data.memoir,page:ref.data.page});
      if(result.recovered)return {recovered:result};
      const observed=e.store.get(`${e.session(token).id}:foreign-validation:${ref.canonical}`)?.data;
      if(result.result?.error||!observed||observed.call!==`${call}:foreign:${id}`||observed.pages.some((p:any)=>p.deliveredRevision!==p.revision))
        fail('foreign_source_changed','Open the foreign target and its current preparation before reviewing or publishing. Your local drafts remain.');
      const route=this.readingRoutes?.selected(token,name,ref.data.memoir);
      if(!route)fail('foreign_door_unavailable');routes.set(id,{name,route});
      observations[id]=digest(JSON.stringify([observed.graphRevision,route]));
    }
    const current=()=>{
      if(performance.now()>=deadline)fail('remote_read_unavailable','Foreign validation exceeded this operation’s deadline. Your local drafts remain.');
      for(const [id,{name,route}] of routes){
        const ref=optionalDoor(e.store,e.session(token).memoir,id);
        if(!ref||JSON.stringify(this.readingRoutes?.selected(token,name,ref.data.memoir))!==JSON.stringify(route))fail('foreign_route_changed');
      }
    };
    current();return {plan,current,observations};
  }
  names(token:string){return this.connections(token).map(c=>c.name);}
  canRoute(token:string,args:any,command?:string){
    if(typeof args?.memoir!=='string')return false;
    if(this.route(token,args,command))return true;
    return !!(this.readingRoutes&&['read','preparation'].includes(command??'')&&this.engine.foreignMemoir(token,args.memoir));
  }
  private connection(route:WorkerReadingRoute):RemoteWorkerConnection {
    return {...route.root,name:route.name,target:route.target,endpoint:route.path.at(-1)!.endpoint,grant:route.path.at(-1)!.grant,placement:route.path.at(-1)!.placement};
  }
  route(token:string,args:any,command?:string,target?:string){
    const name=args?.memoir;
    if(typeof name!=='string')return undefined;
    const connections=this.connections(token),named=connections.find(c=>c.name===name);
    if(!['read','preparation'].includes(command??'')||typeof args.page!=='string'){
      if(this.engine.memoirNames(this.engine.session(token).memoir).has(name))return named;
      const selected=this.readingRoutes?.selected(token,name);return named??(selected?this.connection(selected):undefined);
    }
    target??=this.engine.foreignMemoir(token,name);
    if(!target&&this.engine.memoirNames(this.engine.session(token).memoir).has(name))return named;
    if(!target)return named??(this.readingRoutes?.selected(token,name)?this.connection(this.readingRoutes.selected(token,name)!):undefined);
    if(named){if(named.target!==target)fail('foreign_route_changed');return named;}
    // The displayed origin alias is identity, never borrowed route authority.
    const local=this.engine.memoirNames(this.engine.session(token).memoir).get(name);
    if(local&&local!==target)fail('foreign_route_changed');
    const selected=this.readingRoutes?.selected(token,name,target);return selected?this.connection(selected):undefined;
  }
  async call(token:string,command:string,args:any,call:string,check:(value:any)=>void,deadline=deadlineAfter(clientTimeouts.ordinaryMs),exactTarget?:{memoir:string;page:string}) {
    if(!remoteReadCommands.has(command))fail('remote_read_only');
    const e=this.engine,s=e.session(token);e.ready(s,false);
    refuseIdArguments(args,{page:()=>undefined,memoir:()=>undefined});
    // Serialize the session's remote work: sibling readers can share one holder.
    const busy=s.id;if(this.busy.has(busy))fail('remote_read_busy');this.busy.add(busy);
    try{
      const op:WorkerReadingOperation={deadline,renewed:new Set()};
      const target=exactTarget?.memoir??(['read','preparation'].includes(command)?e.foreignMemoir(token,args.memoir):undefined);
      let route=this.route(token,args,command,target),lineage:WorkerReadingRoute|undefined;
      if(!route&&target&&this.readingRoutes){lineage=await this.readingRoutes.resolve(token,args.memoir,target,op,e.localForeignDoor(token,args.memoir,target));route=this.connection(lineage);}
      if(!route)fail('unavailable');const c=structuredClone(route);
      if(exactTarget&&(command!=='preparation'||exactTarget.memoir!==c.target))fail('foreign_route_changed');
      if(c.grant&&!lineage){
        lineage=this.readingRoutes!.selected(token,args.memoir,target??c.target);
        if(!lineage)fail('foreign_door_unavailable');
      }
      if(lineage){if(JSON.stringify(this.connection(lineage))!==JSON.stringify(c))fail('foreign_route_changed');this.readingRoutes!.pin(token,args.memoir,lineage.target,lineage);}
      const identity=lineage?lineage.key.split(':').at(-1)!:digest(JSON.stringify([c.from,c.name,c.target,c.endpoint,digest(c.token!),...(c.placement?[c.placement]:[])]));
      const key=lineage?.key??`worker-remote:${s.id}:${identity}`,scope=`${lineage?.root.name??c.name}/${identity.slice(0,16)}`;
      const current=()=>{
        const session=e.session(token);if(session.id!==s.id||session.data.task!==s.data.task||session.data.role!==s.data.role)fail('unavailable');
        const currentTarget=exactTarget?.memoir??(['read','preparation'].includes(command)?e.foreignMemoir(token,args.memoir):undefined);
        if(currentTarget!==target||JSON.stringify(this.route(token,args,command,target))!==JSON.stringify(c))fail('unavailable');
        if(lineage)this.readingRoutes!.current(token,lineage);
      };
      let state=e.store.get(key);
      const authority=lineage?this.readingRoutes!.authority(token,lineage,op,current):undefined;
      const auth=await authority?.permission();current();
      if(state&&auth&&(state.data.context!==auth.context||state.data.holder!==await authority!.thumbprint()))fail('remote_worker_context_lost');
      if(!state){state=row('worker-remote',key,s.memoir,{context:auth?.context??randomUUID(),...(authority?{holder:await authority.thumbprint()}:{})},s.id,s.data.task!);current();e.store.put(state);}
      const {memoir,...given}=args,remoteArgs=scopedHandles(given,scope,true);
      const named=typeof given.page==='string'?doorSpelling(memoir,given.page):undefined;
      if(named)remoteArgs.page=named.slice(memoir.length+1);
      const pending=state.data.pending as RemoteReadRequest|undefined;
      const request:RemoteReadRequest=pending??{contract:{api:'0.4',teaching:e.store.get('system')!.data.fingerprint},target:c.target,displayName:c.name,
        context:state.data.context,role:s.data.role,handleScope:scope,...(exactTarget?{pageIdentity:exactTarget}:{}),command,arguments:remoteArgs,requestId:randomUUID(),
        received:e.systemReceipts(token),maxBytes:c.maxBytes??65536};
      if(!pending){state.data.pending=request;e.store.put(state);}
      let packet:RemoteReadPacket|undefined;
      {
        // Signed exchange classifies only its HTTP failures. Its local
        // authority renewal and holder persistence must retain integrity errors.
        if(authority)packet=await authority.exchange('delegated_read',request as unknown as Record<string,unknown>);
        else try{
          packet=await beforeDeadline(deadline,signal=>new HttpCommandBackend(c.endpoint,c.token!,c.placement).request({operation:'worker_read',...request},signal));
        }
        catch(error){
          // Only locally verified terminal placement is a deletion. Remote
          // backend strings retain their ordinary availability treatment.
          if(error instanceof MemoirError&&error.code==='lifecycle_deleted')throw error;
          const code=(error as Error).message;
          fail(code==='contract_mismatch'?'contract_mismatch':'remote_read_unavailable',
            `Remote memoir ${c.name} could not return a complete result (${['contract_mismatch','remote_delivery_too_large','unavailable_preparation','system_preparation'].includes(code)?code:'connection unavailable'}). No other destination was tried. Retry to recover the pending read, or hand off for a fresh reading context.`);
        }
        current();
        if(authority){try{frameDelegatedPacket(packet!,request,c.name);}catch{fail('remote_read_response');}}
        if(!packet||packet.target!==c.target||packet.requestId!==request.requestId||!Object.hasOwn(packet,'result')||Buffer.byteLength(JSON.stringify(packet))>request.maxBytes)fail('remote_read_response');
        if(request.command==='read'&&packet.result?.status==='delivered'&&
          (typeof packet.result.id!=='string'||typeof packet.result.markdown!=='string'||typeof packet.result.revision!=='string'||! /^[a-f0-9]{64}$/.test(packet.result.revision)||packet.result.deliveredPreparation!==undefined))fail('remote_read_response');
        if(request.command==='preparation'&&!packet.result?.error){
          validateRemotePreparation(packet.preparation,request,packet.result);
          if(Buffer.byteLength(JSON.stringify(packet))>request.maxBytes)fail('remote_read_response');
        }else if(packet.preparation!==undefined)fail('remote_read_response');
        if(packet.reference!==undefined){const r=packet.reference;
          if(request.command!=='read'||packet.result.status!=='delivered'||r.memoir!==c.target||r.page!==packet.result.id||typeof r.name!=='string'||!r.name||Object.keys(r).sort().join()!=='memoir,name,page')fail('remote_read_response');}
        if(packet.result.doorBindings!==undefined&&!validDeliveredDoors(packet.result.doorBindings))fail('remote_read_response');
        if(c.grant)deliveredPacketDoors(packet,request);
      }
      const recovered=!!pending;
      const result={memoir:c.name,remote:true,...(recovered?{recovered:'The earlier remote request was retried against the current source. The newly requested operation did not run.'}:{}),
        ...(packet.preparation?{observedAt:packet.preparation.observedAt}:{}),result:present(remoteHandles(packet.result,packet.handles,scope,true,request.command.startsWith('source_')),tableNames(packet.names),'',request.command.startsWith('source_'))};
      // Only admitted output supplies local observations and durable runner receipts.
      current();if(Buffer.byteLength(JSON.stringify(result))>request.maxBytes)fail('remote_delivery_too_large');check(result);
      e.store.transaction(()=>{
        current();
        if(lineage)this.readingRoutes!.observed(token,lineage,deliveredPacketDoors(packet!,request));
        if(c.grant)for(const door of deliveredPacketDoors(packet!,request))
          e.store.put(row('foreign-door-observed',`${s.id}:foreign-door:${digest(JSON.stringify([door.spelling,door.memoir,door.page]))}`,s.memoir,door,s.id));
        if(packet!.reference&&c.grant){
          const ref=retainForeignReference(e.store,s.memoir,{...packet!.reference,route:c.name});
          for(const spelling of new Set([`${c.name}:${packet!.reference.name}`,`${recovered?c.name:args.memoir}:${packet!.reference.name}`]))
            e.store.put(row('foreign-observed',`${s.id}:foreign:${digest(spelling)}`,s.memoir,{spelling,reference:ref.id},s.id));
          e.store.put(row('foreign-read',`${s.id}:foreign-read:${ref.id}`,s.memoir,{reference:ref.id,route:c.name},s.id));
        }
        if(packet!.preparation&&c.grant&&packet!.preparation.target.memoir===c.target){const m=packet!.preparation,id=retainForeignReference(e.store,s.memoir,{memoir:m.target.memoir,page:m.target.page,name:m.pages.at(-1)!.name,route:c.name}).id;
          e.store.put(row('foreign-validation',`${s.id}:foreign-validation:${id}`,s.memoir,{call,pages:m.pages,graphRevision:m.graphRevision},s.id));}
        if(packet!.preparation)e.store.put(row('worker-remote-preparation',`${key}:preparation:${packet!.requestId}`,s.memoir,
          {connection:identity,source:c.target,observation:packet!.preparation},s.id,s.data.task!));
        delete state!.data.pending;e.store.put(state!);
        // Use the runner's normal receipt namespace so Pi crash recovery knows
        // this call already committed, including after teaching changes.
        e.store.effect('instruction-delivery:'+digest(token),call,[command,args],()=>result);
      });
      return result;
    }catch(error){
      if(error instanceof ConnectionTimeout)fail('remote_read_unavailable','connection_timeout: The remote reading operation reached its deadline. Local work is preserved; retry the read when the connection is available.');
      if(error instanceof MemoirError&&error.code==='delegated_expired')fail('remote_read_unavailable','Remote reading connection unavailable after the bounded authorization retry. Local work is preserved; retry when the connection is available.');
      throw error;
    }finally{this.busy.delete(busy);}
  }
}
export function loadRemoteWorkerReads(e:Engine,path:string,privateStateRoot?:string){
  // Runtime parsing stays structural: live reach is checked only for the chosen
  // remote operation, so revocation cannot disable unrelated local tools.
  const load=(initial=false)=>{const value=loadPrivateReadingConfiguration(path,initial?e:undefined,initial);if(!value.connections)fail('remote_read_configuration');return value;};
  load(true);
  e.remoteReads=new RemoteWorkerReads(e,()=>load().connections!,privateStateRoot?{privateStateRoot,configuration:()=>{const config=load().delegated;if(!config)fail('remote_read_configuration');return config;}}:undefined);
}
