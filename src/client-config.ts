import {configuredUnitLifecycleRoute} from './unit-lifecycle.ts';
import {lifecycleEndpoint,validateLifecycleState} from './unit-lifecycle-contract.ts';
/** One private configuration for a Memoir MCP client, stdio or hosted, cohosted with a server or not. */
import {join,dirname,basename,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {ClientStateStore} from './client-state.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {MemoirClient,HttpCommandBackend} from './memoir-client.ts';
import type {ClientBundle} from './client-mcp.ts';
import {commandEndpoint} from './command-http.ts';
import {validStartupPages,type StartupPage} from './startup-pages.ts';
import {publicOrigin} from './public-origin.ts';
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const bad=()=>{throw Error('invalid_mcp_client_configuration');};
/** Complete, side-effect-free validation shared by installation and loading.
 * In particular, reject an invalid later bundle before opening any context store. */
export function validateClientConfiguration(config:any,hosted:boolean):void {
  const connections=(value:any,pages:unknown)=>{
    if(!Array.isArray(value)||!value.length||value.length>32)bad();
    const names=new Set<string>();
    for(const c of value){
      // A lifecycle route store supplies the address; a file never also names one.
      if(!fields(c,['name','token'],['endpoint','startup','identity','lifecycle','placement'])||typeof c.name!=='string'||
        !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(c.name)||c.name==='system'||names.has(c.name)||
        (c.lifecycle===undefined?typeof c.endpoint!=='string':c.endpoint!==undefined)||typeof c.token!=='string'||!c.token||c.token.length>8192||
        c.startup!==undefined&&typeof c.startup!=='boolean'||
        c.identity!==undefined&&(typeof c.identity!=='string'||!c.identity||c.identity.length>256))bad();
      if(c.lifecycle!==undefined&&(typeof c.lifecycle!=='string'||!c.lifecycle||!c.identity||c.placement!==undefined))bad();
      if(c.placement!==undefined){const p=validateLifecycleState(c.placement);if(p.memoir!==c.identity||lifecycleEndpoint(p)!==c.endpoint)bad();}
      if(c.endpoint!==undefined)try{commandEndpoint(c.endpoint);}catch{bad();}names.add(c.name);
    }
    if(pages!==undefined&&(!validStartupPages(pages)||pages.some(p=>!names.has(p.memoir))))bad();
  };
  if(!hosted){if(!fields(config,['connections'],['startupPages']))bad();connections(config.connections,config.startupPages);return;}
  if(!fields(config,['bundles'],['publicUrl','oauthDatabase'])||!Array.isArray(config.bundles)||
    !config.bundles.length||config.bundles.length>128||
    (config.publicUrl===undefined)!==(config.oauthDatabase===undefined)||
    config.publicUrl!==undefined&&(typeof config.publicUrl!=='string'||!publicOrigin(config.publicUrl)||
      typeof config.oauthDatabase!=='string'||!config.oauthDatabase))bad();
  const tokens=new Set<string>();
  for(const b of config.bundles){
    if(!fields(b,['token','connections'],['startupPages'])||typeof b.token!=='string'||
      !/^[A-Za-z0-9_-]{32,256}$/.test(b.token)||tokens.has(b.token))bad();
    tokens.add(b.token);connections(b.connections,b.startupPages);
  }
}
export function configuredClient(connections:unknown,store?:ClientStateStore,startupPages?:StartupPage[]):MemoirClient {
  validateClientConfiguration({connections,startupPages},false);
  if((connections as any[]).some(c=>c.lifecycle!==undefined))bad();
  return new MemoirClient((connections as any[]).map(c=>
    ({name:c.name,startup:c.startup,identity:c.identity,backend:new HttpCommandBackend(c.endpoint,c.token,c.placement)})),{store,startupPages});
}
export function loadClientConfiguration(path:string,hosted:boolean):{client?:MemoirClient;bundles?:ClientBundle[];publicUrl?:string;oauthDatabase?:string} {
  const config=readPrivateConfiguration(path);
  validateClientConfiguration(config,hosted);
  const resolveConnections=(connections:any[])=>connections.map(c=>{if(!c.lifecycle)return c;
    const placement=configuredUnitLifecycleRoute(resolve(dirname(path),c.lifecycle),c.identity);if(!placement)bad();
    const {lifecycle,...rest}=c;return {...rest,endpoint:lifecycleEndpoint(placement!),placement};});
  if(hosted)for(const b of config.bundles)b.connections=resolveConnections(b.connections);else config.connections=resolveConnections(config.connections);
  validateClientConfiguration(config,hosted);
  const statePath=join(dirname(path),basename(path)+'.state','contexts.sqlite');
  const store=(connections:any[],token='stdio')=>new ClientStateStore(statePath,createHash('sha256').update(JSON.stringify([token,
    connections.map(c=>[c.name,c.endpoint,c.token,c.identity??null,...(c.placement?[c.placement]:[])]).sort((a,b)=>a[0].localeCompare(b[0]))])).digest('hex'));
  if(!hosted)return {client:configuredClient(config.connections,store(config.connections),config.startupPages)};
  return {bundles:config.bundles.map((b:any)=>({token:b.token,client:configuredClient(b.connections,store(b.connections,b.token),b.startupPages)})),
    publicUrl:config.publicUrl,oauthDatabase:config.oauthDatabase};
}
