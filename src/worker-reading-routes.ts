/** Session-scoped authenticated paths. Discovery is demand-driven and grants no page credit. */
import type {Engine} from './engine/core.ts';
import type {RemoteWorkerConnection} from './remote-worker-client.ts';
import type {DelegatedConfiguration,DelegatedRouteDescriptor} from './delegated-read-auth.ts';
import {selectWorkerIssuer} from './delegated-config.ts';
import {publicSigningKey} from './delegated-read-auth.ts';
import {validateReadingDiscovery} from './delegated-discovery.ts';
import {WorkerReadingAuthority,type WorkerReadingOperation} from './worker-reading-authority.ts';
import {WorkerReadHolders} from './worker-read-holder.ts';
import {digest,fail,row} from './store.ts';
import type {DeliveredDoor} from './foreign-references.ts';
import {reservedReadingNames} from './reading-access.ts';
import {ConnectionTimeout} from './client-deadline.ts';
import {lifecycleIdentity,isUnitDeletedRoute,type UnitLifecycleState} from './unit-lifecycle-contract.ts';
/** Route keys name who signs and who answers, never where it answers. */
const placementIdentity=(p?:UnitLifecycleState)=>p===undefined?null:isUnitDeletedRoute(p)?{memoir:p.memoir,generation:p.generation,lifecycle:'deleted'}:lifecycleIdentity(p);
const routeIdentity=(d:{issuer?:string;target:string;grant?:string;name?:string;placement?:UnitLifecycleState})=>({issuer:d.issuer,target:d.target,grant:d.grant,name:d.name,placement:placementIdentity(d.placement)});
export const workerReadingLimits=Object.freeze({hops:8,frontier:32,descriptors:1024});
export interface WorkerReadingRoute {
  key:string;holderKey:string;root:RemoteWorkerConnection;fingerprint:string;
  path:DelegatedRouteDescriptor[];target:string;name:string;
}
export class WorkerReadingRoutes {
  private e:Engine;private connections:(token:string)=>RemoteWorkerConnection[];private configuration:()=>DelegatedConfiguration;private holders:WorkerReadHolders;
  constructor(e:Engine,connections:(token:string)=>RemoteWorkerConnection[],configuration:()=>DelegatedConfiguration,holders:WorkerReadHolders){
    this.e=e;this.connections=connections;this.configuration=configuration;this.holders=holders;
  }
  private issuer(c:RemoteWorkerConnection){
    const {issuer,route}=selectWorkerIssuer(c,this.configuration(),this.e,'remote_read_configuration');
    return {memoir:issuer.memoir,fingerprint:digest(JSON.stringify([issuer.memoir,issuer.kid,publicSigningKey(issuer.privateJwk),routeIdentity(route)]))};
  }
  root(token:string,c:RemoteWorkerConnection):WorkerReadingRoute{
    const s=this.e.session(token),selected=this.issuer(c),fingerprint=selected.fingerprint,identity=digest(JSON.stringify([c.from,c.name,c.target,placementIdentity(c.placement),{grant:c.grant,issuer:fingerprint}]));
    const holderKey=`worker-remote:${s.id}:${identity}`;
    return {key:holderKey,holderKey,root:structuredClone(c),fingerprint,path:[{issuer:selected.memoir,target:c.target,endpoint:c.endpoint,grant:c.grant!,name:c.name,...(c.placement?{placement:c.placement}:{})}],target:c.target,name:c.name};
  }
  private derive(parent:WorkerReadingRoute,path:DelegatedRouteDescriptor[],target:string,name:string):WorkerReadingRoute{
    const key=path.length===1&&target===parent.root.target?parent.holderKey:`${parent.holderKey}:route:${digest(JSON.stringify([path.map(routeIdentity),target]))}`;
    return {...parent,key,path:structuredClone(path),target,name};
  }
  current(token:string,route:WorkerReadingRoute){
    const s=this.e.session(token);this.e.ready(s,false);
    if(!this.connections(token).some(c=>JSON.stringify(c)===JSON.stringify(route.root))||this.issuer(route.root).fingerprint!==route.fingerprint)fail('foreign_route_changed');
    if(route.holderKey!==this.root(token,route.root).holderKey)fail('foreign_route_changed');
    this.validateNames(token,[{name:route.name,target:route.target}]);
  }
  private validateNames(token:string,candidates:{name:string;target:string}[]){
    const s=this.e.session(token),names=new Map(this.e.memoirNames(s.memoir));
    const bind=(name:string,target:string)=>{if(names.has(name)&&names.get(name)!==target)fail('foreign_route_changed');names.set(name,target);};
    for(const [name,target] of reservedReadingNames(this.e.store,s.memoir))bind(name,target);
    for(const c of this.connections(token))bind(c.name,c.target);
    for(const r of this.e.store.list('worker-reading-route',{actor:s.id}))bind(r.data.name,r.data.target);
    for(const c of candidates)bind(c.name,c.target);
  }
  authority(token:string,route:WorkerReadingRoute,op:WorkerReadingOperation,extra:()=>void=()=>{}){
    const original=this.e.session(token),identity=JSON.stringify([original.id,original.memoir,original.data.task,original.data.role]);
    const current=()=>{this.current(token,route);const s=this.e.session(token);if(JSON.stringify([s.id,s.memoir,s.data.task,s.data.role])!==identity)fail('unavailable');extra();};
    return new WorkerReadingAuthority(this.e,token,route,this.holders,this.configuration,current,op);
  }
  private recordKey(token:string,key:string){return `${this.e.session(token).id}:reading-route:${digest(key)}`;}
  remember(token:string,route:WorkerReadingRoute){
    this.current(token,route);const s=this.e.session(token),id=this.recordKey(token,JSON.stringify([route.key,route.name])),existing=this.e.store.get(id);
    if(existing&&JSON.stringify(existing.data)!==JSON.stringify(route))fail('foreign_route_changed');
    if(!existing)this.e.store.put(row('worker-reading-route',id,s.memoir,route,s.id,s.data.task!));
  }
  observed(token:string,route:WorkerReadingRoute,doors:DeliveredDoor[]){
    this.remember(token,route);const s=this.e.session(token);
    for(const door of doors)this.e.store.put(row('worker-reading-origin',`${s.id}:reading-origin:${digest(JSON.stringify([door,route.key]))}`,s.memoir,{...door,route:route.key},s.id));
  }
  private routes(token:string){
    const roots=this.connections(token).filter(c=>c.grant).map(c=>this.root(token,c)),s=this.e.session(token);
    const retained=this.e.store.list('worker-reading-route',{actor:s.id}).map(r=>r.data as WorkerReadingRoute);
    return [...new Map([...roots,...retained].map(r=>[JSON.stringify([r.key,r.name]),r])).values()];
  }
  private pinKey(token:string,name:string,target:string){return `${this.e.session(token).id}:reading-pin:${digest(JSON.stringify([name,target]))}`;}
  selected(token:string,name:string,target?:string){
    const all=this.routes(token);
    if(target){const pin=this.e.store.get(this.pinKey(token,name,target));if(pin){const route=all.find(r=>r.key===pin.data.route&&r.name===name)??all.find(r=>r.key===pin.data.route);if(!route)fail('foreign_route_changed');this.current(token,route);return route;}}
    const named=all.filter(r=>r.name===name),matching=named.length?named.filter(r=>!target||r.target===target):target?all.filter(r=>r.target===target):[];
    if(named.length&&target&&!matching.length)fail('foreign_route_changed');
    // Aliases for one selected reader are one path, not competing authorities.
    const unique=[...new Map(matching.map(r=>[JSON.stringify([r.holderKey,r.path.map(routeIdentity),r.target]),r])).values()];
    if(unique.length>1)fail('foreign_door_unavailable');
    const route=unique[0];if(route)this.current(token,route);return route;
  }
  pin(token:string,name:string,target:string,route:WorkerReadingRoute){
    this.remember(token,route);const s=this.e.session(token),id=this.pinKey(token,name,target),old=this.e.store.get(id);
    if(old&&old.data.route!==route.key)fail('foreign_route_changed');
    if(!old)this.e.store.put(row('worker-reading-pin',id,s.memoir,{route:route.key},s.id));
  }
  async resolve(token:string,name:string,target:string,op:WorkerReadingOperation,localDoor=false){
    let selected=this.selected(token,name,target);if(selected){this.pin(token,name,target,selected);return selected;}
    const s=this.e.session(token);
    let frontier=[...new Set(this.e.store.list('worker-reading-origin',{actor:s.id}).filter(r=>r.data.spelling.startsWith(name+':')&&r.data.memoir===target).map(r=>r.data.route as string))];
    if(localDoor)frontier=[...new Set([...frontier,...this.connections(token).filter(c=>c.grant).map(c=>this.root(token,c).key)])];
    const visited=new Set<string>();let descriptors=0;
    while(frontier.length){
      if(frontier.length+visited.size>workerReadingLimits.frontier)fail('reading_discovery_limit');
      const next:string[]=[];let limited=false;
      for(const key of frontier){
        if(visited.has(key))continue;visited.add(key);
        const parent=this.routes(token).find(r=>r.key===key);if(!parent)fail('foreign_route_changed');
        const authority=this.authority(token,parent,op),auth=await authority.permission();
        const request={contract:{api:'0.4' as const,teaching:this.e.store.get('system')!.data.fingerprint},context:auth.context,target:parent.target};
        const response=await authority.exchange('delegated_discover',request),metadata=validateReadingDiscovery(response,request,parent.path.at(-1)!.target);
        this.current(token,parent);if(performance.now()>=op.deadline)throw new ConnectionTimeout();
        descriptors+=metadata.memoirs.length+metadata.routes.length;if(descriptors>workerReadingLimits.descriptors)fail('reading_discovery_limit');
        // Source authenticity grants no ownership of the receiver's namespace.
        // Validate the complete catalog of paths before retaining any of it.
        this.validateNames(token,[...metadata.memoirs.map(m=>({name:m.name,target:m.memoir})),...metadata.routes]);
        for(const m of metadata.memoirs)this.remember(token,this.derive(parent,parent.path,m.memoir,m.name));
        for(const descriptor of metadata.routes){
          // A path revisits a memoir, whatever address advertises it.
          if(parent.path.some(r=>r.target===descriptor.target))continue;
          if(parent.path.length>=workerReadingLimits.hops){limited=true;continue;}
          const child=this.derive(parent,[...parent.path,descriptor],descriptor.target,descriptor.name);this.remember(token,child);
          if(child.target!==target)next.push(child.key);
        }
      }
      selected=this.selected(token,name,target);if(selected){this.pin(token,name,target,selected);return selected;}
      if(limited)fail('reading_discovery_limit');frontier=[...new Set(next)].filter(key=>!visited.has(key));
    }
    fail('foreign_door_unavailable');
  }
}
