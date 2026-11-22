import {publicSigningKey,validateSigningKey,readPrivateConfiguration} from './private-configuration.ts';
import {configuredUnitLifecycleRoute} from './unit-lifecycle.ts';
import {lifecycleEndpoint,validateLifecycleState} from './unit-lifecycle-contract.ts';
/** Private operator configuration shared by reader and processor entry points. */
import type {JWK} from 'jose';
import type {Engine} from './engine/core.ts';
import type {DelegatedConfiguration} from './delegated-read-auth.ts';
import type {RemoteWorkerConnection} from './remote-worker-client.ts';
import {ordinaryReach,readingRoutes} from './delegated-discovery.ts';
import {commandEndpoint} from './command-http.ts';
import {commandsPath} from './command-url.ts';
import {digest,fail,type RecordRow} from './store.ts';
import {dirname,resolve} from 'node:path';

const bad=()=>fail('delegated_configuration');
/** Retired shapes refuse by name; there is no compatibility reading. */
const retired=(v:any)=>{if(object(v)&&Object.hasOwn(v,'audience'))fail('delegated_configuration_retired','Route "audience" is retired: a signed reading pass names its target memoir, not an address. Give the route its "endpoint" address.');};
const retiredField=(v:any,field:string,guidance:string)=>{if(object(v)&&Object.hasOwn(v,field))fail('delegated_configuration_retired',guidance);};
/** A route store supplies identity and its newest accepted signed address. */
function lifecycleRoute(path:string,store:unknown,memoir:string){
  if(!text(store))bad();const placement=configuredUnitLifecycleRoute(resolve(dirname(path),store as string),memoir);
  if(!placement)fail('delegated_configuration','The lifecycle route store has no accepted address for this target. Pin its identity and reconcile its signed address or movement first.');
  return {endpoint:lifecycleEndpoint(placement)!,placement};
}
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const text=(v:any)=>typeof v==='string'&&v.length>0&&v.length<=256;
const name=(v:any)=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(v)&&v!=='system';
/** A public command address names `/v1/commands`, possibly under a proxy prefix. */
const endpoint=(v:any)=>{if(!text(v))bad();try{commandEndpoint(v);if(!commandsPath(v))bad();}catch{bad();}};
export function validateDelegatedConfiguration(value:any,e?:Engine):DelegatedConfiguration {
  if(!fields(value,['endpoint','issuers'])||!Array.isArray(value.issuers)||value.issuers.length>128)bad();endpoint(value.endpoint);
  const issuers=new Set<string>();let count=0;
  for(const issuer of value.issuers){
    if(!fields(issuer,['memoir','kid','privateJwk','routes'])||![issuer.memoir,issuer.kid].every(text)||issuers.has(issuer.memoir)||!Array.isArray(issuer.routes))bad();
    issuers.add(issuer.memoir);validateSigningKey(issuer.privateJwk,true);
    if(e){const m=e.store.get(issuer.memoir);if(m?.kind!=='memoir'||m.state!=='active'||m.data.kind!=='ordinary')bad();}
    const grants=new Set<string>(),names=new Set<string>();
    for(const route of issuer.routes){
      retired(route);
      if(++count>128||!fields(route,['target','endpoint','grant'],['name','placement'])||![route.target,route.grant].every(text)||
        route.name!==undefined&&(!name(route.name)||names.has(route.name))||grants.has(route.grant))bad();
      if(route.placement!==undefined){const p=validateLifecycleState(route.placement);if(p.memoir!==route.target||lifecycleEndpoint(p)!==route.endpoint)bad();}
      endpoint(route.endpoint);grants.add(route.grant);if(route.name)names.add(route.name);
    }
  }
  if(e)for(const issuer of value.issuers)readingRoutes(e,issuer.memoir,value);
  return value;
}
/** Portable memoir authority. Endpoints and runtime holder state never belong here. */
export interface MemoirAuthority {format:'memoir-authority-1';memoir:string;kid:string;privateJwk:JWK;routes:{target:string;grant:string;name?:string}[];}
export function validateMemoirAuthority(value:any,memoir?:string):MemoirAuthority {
  if(!fields(value,['format','memoir','kid','privateJwk','routes'])||value.format!=='memoir-authority-1'||
    ![value.memoir,value.kid].every(text)||memoir!==undefined&&value.memoir!==memoir||!Array.isArray(value.routes)||value.routes.length>128)bad();
  validateSigningKey(value.privateJwk,true);const grants=new Set<string>(),names=new Set<string>();
  for(const route of value.routes){
    if(!fields(route,['target','grant'],['name'])||![route.target,route.grant].every(text)||grants.has(route.grant)||
      route.name!==undefined&&(!name(route.name)||names.has(route.name)))bad();
    grants.add(route.grant);if(route.name)names.add(route.name);
  }
  return value;
}
export function loadMemoirAuthority(path:string,memoir?:string){return validateMemoirAuthority(readPrivateConfiguration(path),memoir);}
export function validatePortableGrant(r:RecordRow,memoir:string){
  const d=r.data;
  if(r.kind!=='delegated-read-grant'||r.memoir!==memoir||!text(r.id)||r.actor!=='admin'||r.parent!==''||!['active','revoked'].includes(r.state)||
    !fields(d,['issuer','kid','publicJwk','keyFingerprint'])||![d.issuer,d.kid].every(text))bad();
  validateSigningKey(d.publicJwk);
  if(d.keyFingerprint!==digest(JSON.stringify(publicSigningKey(d.publicJwk))))bad();
}
export interface PrivateReadingConfiguration {connections?:RemoteWorkerConnection[];delegated?:DelegatedConfiguration;}
/** The one place a reading configuration says where other memoirs answer:
 * memoir ID to its public address, or to a lifecycle route store that supplies
 * its newest accepted signed address. Issuer routes and worker connections name
 * only identities and grants, and take their address from here. */
function readingAddresses(path:string,value:unknown){
  const result=new Map<string,{endpoint:string;placement?:ReturnType<typeof lifecycleRoute>['placement']}>();
  if(value===undefined)return result;
  if(!object(value)||Object.keys(value as object).length>128)bad();
  for(const [memoir,address] of Object.entries(value as Record<string,unknown>)){
    if(!text(memoir))bad();
    if(typeof address==='string'){endpoint(address);result.set(memoir,{endpoint:address});}
    else if(fields(address,['lifecycle']))result.set(memoir,lifecycleRoute(path,(address as any).lifecycle,memoir));
    else bad();
  }
  return result;
}
/** Initial admission selects worker issuers. Runtime reloads may defer that live
 * choice to the selected operation while still validating all private syntax. */
export function loadPrivateReadingConfiguration(path:string,e?:Engine,selectWorkers=true):PrivateReadingConfiguration {
  const value=readPrivateConfiguration(path);
  if(!fields(value,[],['connections','delegated','addresses'])||value.connections===undefined&&value.delegated===undefined)bad();
  const addresses=readingAddresses(path,value.addresses);delete value.addresses;
  if(value.delegated!==undefined){
    const d=value.delegated;
    if(!fields(d,['endpoint','issuers'])||!Array.isArray(d.issuers)||d.issuers.length>128)bad();
    value.delegated={endpoint:d.endpoint,issuers:d.issuers.map((i:any)=>{
      retiredField(i,'routes','Issuer "routes" are retired: an issuer names only its "authority" file, whose routes give each target and grant. Give each target\'s address once, in the top-level "addresses".');
      if(!fields(i,['authority'])||!text(i.authority))bad();
      // A route is enabled once its target has an address; it needs nothing else.
      const a=loadMemoirAuthority(resolve(dirname(path),i.authority));
      const routes=a.routes.filter(r=>addresses.has(r.target)).map(r=>({...r,...addresses.get(r.target)!}));
      return {memoir:a.memoir,kid:a.kid,privateJwk:a.privateJwk,routes};
    })};
    validateDelegatedConfiguration(value.delegated,e);
  }
  if(value.connections!==undefined){
    if(!Array.isArray(value.connections)||value.connections.length>128)bad();
    const names=new Set<string>();
    for(const c of value.connections){
      for(const field of ['endpoint','lifecycle'])retiredField(c,field,`Connection "${field}" is retired: a connection names its target memoir and grant or token. Give the target's address once, in the top-level "addresses".`);
      if(!fields(c,['from','name','target'],['token','grant','maxBytes'])||![c.from,c.target].every(text)||!name(c.name)||names.has(`${c.from}:${c.name}`)||
        (c.grant===undefined?typeof c.token!=='string'||!c.token||c.token.length>8192:!text(c.grant)||c.token!==undefined)||
        c.maxBytes!==undefined&&(!Number.isInteger(c.maxBytes)||c.maxBytes<1024||c.maxBytes>1024*1024))bad();
      const address=addresses.get(c.target);if(!address)fail('delegated_configuration','A connection target has no address. Give it once, in the top-level "addresses".');
      Object.assign(c,structuredClone(address));names.add(`${c.from}:${c.name}`);
      if(c.grant&&selectWorkers)selectWorkerIssuer(c,value.delegated,e);
    }
  }
  return value;
}

/** A writable assignment and its signing memoir are separate identities. Match
 * explicit routes, including unnamed ones, before selecting one current issuer. */
export function selectWorkerIssuer(c:RemoteWorkerConnection,config:DelegatedConfiguration|undefined,e?:Engine,error='delegated_configuration') {
  const candidates=(config?.issuers??[]).flatMap(issuer=>
    (!e||ordinaryReach(e,c.from,issuer.memoir))?issuer.routes.filter(route=>
      route.target===c.target&&route.grant===c.grant&&route.endpoint===c.endpoint&&
      JSON.stringify(route.placement?validateLifecycleState(route.placement):null)===JSON.stringify(c.placement?validateLifecycleState(c.placement):null)).map(route=>({issuer,route})):[]);
  if(candidates.length!==1)fail(error);
  return candidates[0];
}
