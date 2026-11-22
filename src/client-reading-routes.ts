import {lifecycleEndpoint,lifecycleIdentity,isUnitDeletedRoute,validateLifecycleState,type UnitLifecycleState} from './unit-lifecycle-contract.ts';
/** Outside-client route continuation. Metadata is acquired only for a known authenticated memoir. */
import {generateKeyPair,exportJWK,type JWK} from 'jose';
import {beforeDeadline} from './client-deadline.ts';
import {DelegatedReadAuthority,DelegatedReadClient,delegatedReaderScope,validateAuthoritySnapshot,validateReaderSnapshot,validReadingKey,type DelegatedAuthoritySnapshot,type DelegatedReaderSnapshot,type ReadingOperation} from './delegated-read-client.ts';
import {commandEndpoint} from './command-http.ts';
import {validateReadingDiscovery,type ReadingDiscovery} from './delegated-discovery.ts';
import type {CommandContract} from './command-api.ts';
import type {DelegatedRouteDescriptor} from './delegated-read-auth.ts';
import type {CommandBackend} from './memoir-client.ts';
export const clientReadingLimits=Object.freeze({hops:8,frontier:32,descriptors:1024});
export interface ReadingRoute {key:string;authorityKey:string;connection:string;route:DelegatedRouteDescriptor;target:string;name:string;parent?:ReadingRoute;depth:number;ancestors:string[];}
interface AccountSource {name:string;backend:CommandBackend;context:string;identity:string;}
interface RouteHost {
  loaded(identity:string):string|undefined;
  account(name:string,deadline:number):Promise<AccountSource>;
  bind(name:string,target:string):void;
  participant(account:AccountSource,name:string,target:string):void;
}
export interface ClientReadingSnapshot {
  version:1;routes:(Omit<ReadingRoute,'parent'>&{parent?:string})[];
  names:[string,string[]][];origins:[string,string[]][];pins:[string,string][];
  authorities:[string,{source:string;state:DelegatedAuthoritySnapshot}][];
  readers:[string,DelegatedReaderSnapshot][];accountKey?:JWK;
}
const invalid=()=>{throw Error('invalid_client_reading_state');};
/** A route's authority is who signs and who answers, never where it answers:
 * one memoir reached at a changed address keeps its key and saved authority. */
const placementIdentity=(p?:UnitLifecycleState)=>p===undefined?[]:[isUnitDeletedRoute(p)?{memoir:p.memoir,generation:p.generation,lifecycle:'deleted'}:lifecycleIdentity(p)];
const authorityKeyOf=(base:string,d:DelegatedRouteDescriptor)=>JSON.stringify([base,d.issuer,d.target,d.grant,...placementIdentity(d.placement)]);
const sameIdentity=(a:DelegatedRouteDescriptor,b:DelegatedRouteDescriptor)=>a.issuer===b.issuer&&a.target===b.target&&a.grant===b.grant&&a.name===b.name&&
  JSON.stringify(placementIdentity(a.placement))===JSON.stringify(placementIdentity(b.placement));
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,keys:string[])=>object(v)&&Object.keys(v).every(k=>keys.includes(k));
const strings=(v:any):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&!!x)&&new Set(v).size===v.length;
const pairs=(v:any)=>Array.isArray(v)&&v.every(p=>Array.isArray(p)&&p.length===2&&typeof p[0]==='string')&&new Set(v.map(p=>p[0])).size===v.length;
export class ClientReadingRoutes {
  readonly names=new Map<string,ReadingRoute[]>();
  private routes=new Map<string,ReadingRoute>();
  private authorities=new Map<string,DelegatedReadAuthority>();
  private readers=new Map<string,DelegatedReadClient>();
  private origins=new Map<string,Set<string>>();
  private pins=new Map<string,ReadingRoute>();
  private accountKey?:JWK;
  private savedAuthorities=new Map<string,{source:string;state:DelegatedAuthoritySnapshot}>();
  private savedReaders=new Map<string,DelegatedReaderSnapshot>();
  private authoritySources=new Map<string,string>();
  private checkpoint:()=>void;
  private now:()=>number;
  constructor(now:()=>number,snapshot?:ClientReadingSnapshot,checkpoint:()=>void=()=>{}){
    this.now=now;this.checkpoint=checkpoint;
    if(snapshot!==undefined)this.restore(snapshot);
  }
  snapshot():ClientReadingSnapshot {
    const authorities=new Map(this.savedAuthorities),readers=new Map(this.savedReaders);
    for(const [key,authority] of this.authorities)authorities.set(key,{source:this.authoritySources.get(key)!,state:authority.snapshot()});
    for(const [key,reader] of this.readers)readers.set(key,reader.snapshot());
    return structuredClone({version:1,routes:[...this.routes.values()].map(({parent,...route})=>({...route,...(parent?{parent:parent.key}:{})})),
      names:[...this.names].map(([name,routes])=>[name,routes.map(r=>r.key)]),origins:[...this.origins].map(([name,origins])=>[name,[...origins]]),
      pins:[...this.pins].map(([name,route])=>[name,route.key]),authorities:[...authorities],readers:[...readers],...(this.accountKey?{accountKey:this.accountKey}:{})});
  }
  private restore(s:ClientReadingSnapshot){
    if(!fields(s,['version','routes','names','origins','pins','authorities','readers','accountKey'])||s.version!==1||!Array.isArray(s.routes)||
      ![s.names,s.origins,s.pins,s.authorities,s.readers].every(pairs)||s.accountKey!==undefined&&!validReadingKey(s.accountKey))invalid();
    const raw=new Map<string,ClientReadingSnapshot['routes'][number]>();
    for(const r of s.routes){
      if(!fields(r,['key','authorityKey','connection','route','target','name','parent','depth','ancestors'])||!['key','authorityKey','connection','target'].every(k=>typeof (r as any)[k]==='string'&&!!(r as any)[k])||typeof r.name!=='string'||
        !fields(r.route,['issuer','target','endpoint','grant','name','placement'])||!['issuer','target','endpoint','grant','name'].every(k=>typeof (r.route as any)[k]==='string'&&!!(r.route as any)[k])||
        !Number.isInteger(r.depth)||r.depth<1||r.depth>clientReadingLimits.hops||!strings(r.ancestors)||r.ancestors.length!==r.depth||
        r.parent!==undefined&&typeof r.parent!=='string'||raw.has(r.key)||r.key!==JSON.stringify([r.authorityKey,r.target]))invalid();
      if(r.route.placement!==undefined){const p=validateLifecycleState(r.route.placement);if(p.memoir!==r.route.target||lifecycleEndpoint(p)!==r.route.endpoint)invalid();}
      commandEndpoint(r.route.endpoint);raw.set(r.key,structuredClone(r));
    }
    const restoreRoute=(key:string):ReadingRoute=>{
      const existing=this.routes.get(key);if(existing)return existing;
      const r=raw.get(key);if(!r)invalid();
      const parent=r!.parent===undefined?undefined:raw.get(r!.parent);
      if(r!.depth===1?r!.parent!==undefined:!parent||parent.depth!==r!.depth-1)invalid();
      const descriptor=r!.route,authorityKey=authorityKeyOf(parent?.authorityKey??r!.connection,descriptor);
      if(r!.authorityKey!==authorityKey)invalid();
      const {parent:parentKey,...rest}=r!;
      const route={...rest,...(parentKey?{parent:restoreRoute(parentKey)}:{})};this.routes.set(key,route);return route;
    };
    for(const key of raw.keys())restoreRoute(key);
    for(const [name,keys] of s.names){if(!strings(keys))invalid();this.names.set(name,keys.map(restoreRoute));}
    for(const [name,origins] of s.origins){if(!strings(origins))invalid();this.origins.set(name,new Set(origins));}
    for(const [name,key] of s.pins){if(typeof key!=='string')invalid();this.pins.set(name,restoreRoute(key));}
    const authorityKeys=new Set([...this.routes.values()].map(r=>r.authorityKey));
    for(const [key,value] of s.authorities){
      if(!authorityKeys.has(key)||!fields(value,['source','state'])||typeof value.source!=='string'||!value.source||
        (!value.source.startsWith('account:')&&!authorityKeys.has(value.source)))invalid();
      this.savedAuthorities.set(key,{source:value.source,state:validateAuthoritySnapshot(value.state)});
    }
    for(const [key,value] of this.savedAuthorities){
      const route=[...this.routes.values()].find(r=>r.authorityKey===key)!;
      if(value.state.authorization&&value.state.authorization.target!==route.route.target)invalid();
      if(!value.source.startsWith('account:')){
        const parent=this.savedAuthorities.get(value.source);
        if(!parent||JSON.stringify(value.state.key)!==JSON.stringify(parent.state.key))invalid();
      }
    }
    for(const [key,value] of s.readers){
      const route=this.routes.get(key),authority=route&&this.savedAuthorities.get(route.authorityKey);if(!route||!authority)invalid();
      const saved=validateReaderSnapshot(value),p=saved.pending;
      if(p&&(p.target!==route!.target||p.displayName!==route!.name||p.handleScope!==delegatedReaderScope(route!.route.name,route!.authorityKey,route!.target)||
        p.context!==undefined&&p.context!==authority!.state.authorization?.context))invalid();
      this.savedReaders.set(key,saved);
    }
    this.accountKey=s.accountKey&&structuredClone(s.accountKey);
  }
  private add(route:ReadingRoute){
    const existing=this.routes.get(route.key);
    // The newest authenticated descriptor of the same identity changes only
    // where to call; every route sharing that authority follows it.
    if(existing&&sameIdentity(existing.route,route.route)&&JSON.stringify(existing.route)!==JSON.stringify(route.route)){
      for(const r of this.routes.values())if(r.authorityKey===existing.authorityKey)r.route=structuredClone(route.route);
      this.authorities.get(existing.authorityKey)?.readdress(route.route);this.checkpoint();
    }
    const admitted=existing??route;
    this.routes.set(admitted.key,admitted);
    const named=this.names.get(route.name)??[];
    if(!named.some(r=>r.key===admitted.key))named.push(admitted);
    this.names.set(route.name,named);return admitted;
  }
  addRoot(connection:string,route:DelegatedRouteDescriptor){
    const authorityKey=authorityKeyOf(connection,route);
    return this.add({key:JSON.stringify([authorityKey,route.target]),authorityKey,connection,route:structuredClone(route),target:route.target,name:route.name,depth:1,ancestors:[route.target]});
  }
  doors(name:string,target:string,origin:string){const key=JSON.stringify([name,target]),origins=this.origins.get(key)??new Set<string>();origins.add(origin);this.origins.set(key,origins);}
  private async authority(route:ReadingRoute,host:RouteHost,op:ReadingOperation):Promise<DelegatedReadAuthority>{
    const existing=this.authorities.get(route.authorityKey);if(existing)return existing;
    // Access to an intermediate issuer uses its loaded account as well. The
    // selected lineage stays pinned after it acquires authority.
    const loaded=host.loaded(route.route.issuer);
    let issuer:CommandBackend|DelegatedReadAuthority,context:string;
    const source=loaded||!route.parent?`account:${loaded??route.connection}`:route.parent.authorityKey;
    const saved=this.savedAuthorities.get(route.authorityKey);if(saved&&saved.source!==source)throw Error('connection_identity');
    if(loaded||!route.parent){const account=await host.account(loaded??route.connection,op.deadline);issuer=account.backend;context=account.context;}
    else {issuer=await this.authority(route.parent,host,op);context='';}
    const authority=new DelegatedReadAuthority(route.route,issuer,context,this.now,saved?.state,this.checkpoint);
    this.authorities.set(route.authorityKey,authority);this.authoritySources.set(route.authorityKey,source);this.savedAuthorities.delete(route.authorityKey);return authority;
  }
  async reader(route:ReadingRoute,host:RouteHost,op:ReadingOperation){
    let reader=this.readers.get(route.key);
    if(!reader){reader=new DelegatedReadClient(await this.authority(route,host,op),route.target,route.name,route.authorityKey,this.savedReaders.get(route.key),this.checkpoint);this.readers.set(route.key,reader);this.savedReaders.delete(route.key);}
    return reader;
  }
  pin(name:string,target:string,route:ReadingRoute){this.pins.set(JSON.stringify([name,target]),route);}
  selected(name:string,target:string|undefined){return target?this.pins.get(JSON.stringify([name,target])):undefined;}
  candidates(name:string,target:string|undefined){
    const named=(this.names.get(name)??[]).filter(r=>!target||r.target===target);
    // A unique authenticated name selects its path. Identity is only the
    // fallback for a door whose spelling differs from advertised route names.
    return named.length?named:target?[...this.routes.values()].filter(r=>r.target===target):[];
  }
  private async discover(origin:string,contract:CommandContract,host:RouteHost,op:ReadingOperation){
    const route=this.routes.get(origin),loaded=route&&host.loaded(route.target);
    let metadata:ReadingDiscovery,account:AccountSource|undefined;
    if(!route||loaded){
      account=await host.account(loaded??origin.slice('account:'.length),op.deadline);
      if(!account.backend.discover)throw Error('connection_unavailable');
      if(!this.accountKey){this.accountKey=await beforeDeadline(op.deadline,async()=>exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey));this.checkpoint();}
      const request={contract,context:account.context,target:route?.target??account.identity};
      this.checkpoint();
      const result=await beforeDeadline(op.deadline,signal=>account!.backend.discover!(request,this.accountKey!,this.now(),signal));
      metadata=validateReadingDiscovery(result,request,account.identity);
    }else metadata=await (await this.authority(route,host,op)).discover(route.target,contract,op);
    // Catalog absence is not durable: a later delivered door may name a new
    // configured target. Retain route identity, but rediscover this bounded
    // frontier for each unresolved door operation. Known routes never enter it.
    return {metadata,account,parent:account?undefined:route};
  }
  /** Only a known authenticated target enables frontier traversal. Unknown bare
   * names never call this method. Distinct successful paths remain candidates. */
  async continue(name:string,target:string,contract:CommandContract,host:RouteHost,op:ReadingOperation){
    let frontier=[...(this.origins.get(JSON.stringify([name,target]))??[])],descriptors=0;
    const visited=new Set<string>();
    while(frontier.length){
      if(frontier.length+visited.size>clientReadingLimits.frontier)throw Error('reading_discovery_limit');
      const next:string[]=[];let limited=false,found=false;
      for(const origin of frontier){
        if(visited.has(origin))continue;visited.add(origin);
        const {parent,account,metadata}=await this.discover(origin,contract,host,op);
        descriptors+=metadata.memoirs.length+metadata.routes.length;
        if(descriptors>clientReadingLimits.descriptors)throw Error('reading_discovery_limit');
        // Validate the entire envelope before any binding. A local catalog name
        // is not a configured alias: retain numeric, long and empty spellings.
        for(const m of metadata.memoirs){
          host.bind(m.name,m.memoir);
          if(account)host.participant(account,m.name,m.memoir);
          else if(parent)this.add({...parent,key:JSON.stringify([parent.authorityKey,m.memoir]),target:m.memoir,name:m.name});
          if(m.memoir===target)found=true;
        }
        for(const descriptor of metadata.routes){
          host.bind(descriptor.name,descriptor.target);
          let child:ReadingRoute;
          if(account)child=this.addRoot(account.name,descriptor);
          else if(parent){
            // A path revisits a memoir, whatever address advertises it.
            const state=descriptor.target;
            if(parent.ancestors.includes(state))continue;
            if(parent.depth>=clientReadingLimits.hops){limited=true;continue;}
            const authorityKey=authorityKeyOf(parent.authorityKey,descriptor);
            child=this.add({key:JSON.stringify([authorityKey,descriptor.target]),authorityKey,connection:parent.connection,route:structuredClone(descriptor),target:descriptor.target,name:descriptor.name,parent,depth:parent.depth+1,ancestors:[...parent.ancestors,state]});
          }
          else throw Error('reading_route_unavailable');
          if(child.target!==target)next.push(child.key);
        }
      }
      if(found||[...this.routes.values()].some(r=>r.target===target))return;
      if(limited)throw Error('reading_discovery_limit');
      frontier=[...new Set(next)].filter(key=>!visited.has(key));
    }
    throw Error('reading_route_unavailable');
  }
}
