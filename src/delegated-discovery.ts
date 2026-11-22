import {lifecycleEndpoint,validateLifecycleState} from './unit-lifecycle-contract.ts';
import {compatible} from './command-contract.ts';
/** Bounded source-local route metadata. Discovery supplies no reading credit. */
import type {Engine} from './engine/core.ts';
import type {CommandContract} from './command-api.ts';
import type {DelegatedConfiguration,DelegatedRouteDescriptor} from './delegated-read-auth.ts';
import {readingReach,reservedReadingNames} from './reading-access.ts';
import {commandEndpoint} from './command-http.ts';
import {fail} from './store.ts';
export interface ReadingDiscoveryRequest {contract:CommandContract;context:string;target:string;}
export interface ReadingDiscovery extends CommandContract {root:string;target:string;context:string;memoirs:{name:string;memoir:string}[];routes:DelegatedRouteDescriptor[];}
const name=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(s)&&s!=='system';
const id=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=256;
const exact=(o:any,keys:string[])=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function ordinaryReach(e:Engine,root:string,target:string){
  const m=e.store.get(target);return m?.kind==='memoir'&&m.state==='active'&&m.data.kind==='ordinary'&&readingReach(e.store,root).memoirs.has(target);
}
/** Shared by account contracts, delegated readers and sealed assignments. */
export function readingRoutes(e:Engine,root:string,config:DelegatedConfiguration|undefined,allowed:(memoir:string)=>boolean=()=>true){
  const routes:DelegatedRouteDescriptor[]=[],seen=new Set<string>();
  for(const issuer of config?.issuers??[])if(ordinaryReach(e,root,issuer.memoir)&&allowed(issuer.memoir))for(const route of issuer.routes){
    if(!route.name||!allowed(route.target))continue;
    if(!name(route.name)||![issuer.memoir,route.target,route.grant].every(id))fail('delegated_configuration');
    try{if(!id(route.endpoint))fail('delegated_configuration');commandEndpoint(route.endpoint);}catch{fail('delegated_configuration');}
    for(const origin of new Set([issuer.memoir,root])){const reserved=reservedReadingNames(e.store,origin).get(route.name);if(reserved&&reserved!==route.target)fail('delegated_configuration');}
    const descriptor={issuer:issuer.memoir,target:route.target,endpoint:route.endpoint,grant:route.grant,name:route.name,...(route.placement?{placement:route.placement}:{})},key=JSON.stringify(descriptor);
    if(seen.has(key))continue;seen.add(key);routes.push(descriptor);if(routes.length>128)fail('delegated_discovery_limit');
  }
  return routes;
}
export function readingDiscovery(e:Engine,root:string,r:ReadingDiscoveryRequest,config:DelegatedConfiguration,allowed:(memoir:string)=>boolean=()=>true):ReadingDiscovery {
  const contract={api:'0.4' as const,teaching:e.store.get('system')!.data.fingerprint};
  if(!exact(r,['contract','context','target'])||!id(r.context)||!id(r.target))fail('invalid_arguments');
  if(!compatible(r.contract,contract))fail('contract_mismatch');
  if(!ordinaryReach(e,root,r.target)||!allowed(r.target))fail('delegated_denied');
  const memoirs:{name:string;memoir:string}[]=[];
  for(const [name,memoir] of e.memoirNames(root))if(ordinaryReach(e,root,memoir)&&allowed(memoir)){
    memoirs.push({name,memoir});if(memoirs.length>128)fail('delegated_discovery_limit');
  }
  const result={...contract,root,target:r.target,context:r.context,memoirs,routes:readingRoutes(e,root,config,allowed)};
  validateReadingDiscovery(result,r,root);return result;
}
/** Consumers validate the whole envelope before admitting any name or route. */
export function validateReadingDiscovery(value:unknown,r:ReadingDiscoveryRequest,root:string):ReadingDiscovery {
  const v=value as ReadingDiscovery,bad=()=>fail('delegated_discovery_response');
  if(!exact(v,['api','teaching','root','target','context','memoirs','routes'])||!compatible(v,r.contract)||v.root!==root||v.target!==r.target||v.context!==r.context||
    !Array.isArray(v.memoirs)||!Array.isArray(v.routes)||v.memoirs.length>128||v.routes.length>128||Buffer.byteLength(JSON.stringify(v))>65536)bad();
  const names=new Map<string,string>(),seen=new Set<string>();
  // Local catalog spellings come from memoirNames, not configured route aliases.
  // Numeric, long and empty title slugs retain their exact spelling; the
  // complete envelope byte bound applies, and identity remains explicit.
  const bind=(n:string,m:string)=>{if(typeof n!=='string'||!/^[a-zA-Z0-9_-]*$/.test(n)||!id(m)||names.has(n)&&names.get(n)!==m)bad();names.set(n,m);};
  for(const m of v.memoirs){if(!exact(m,['name','memoir']))bad();bind(m.name,m.memoir);const key=JSON.stringify(m);if(seen.has(key))bad();seen.add(key);}
  if(!v.memoirs.some(m=>m.memoir===root)||!v.memoirs.some(m=>m.memoir===r.target))bad();
  for(const route of v.routes){
    if(!exact(route,['issuer','target','endpoint','grant','name',...(route.placement!==undefined?['placement']:[])])||![route.issuer,route.target,route.endpoint,route.grant].every(id)||!v.memoirs.some(m=>m.memoir===route.issuer))bad();
    try{commandEndpoint(route.endpoint);if(route.placement!==undefined){const p=validateLifecycleState(route.placement);if(p.memoir!==route.target||lifecycleEndpoint(p)!==route.endpoint)bad();}}catch{bad();}if(!name(route.name))bad();
    // Routes are candidates, not selected bindings: conflicting candidates
    // remain explicit for the consumer's ambiguity refusal, never fallback.
    const key=JSON.stringify(route);if(seen.has(key))bad();seen.add(key);
  }
  return v;
}
