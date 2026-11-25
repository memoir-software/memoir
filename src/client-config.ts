/** One private configuration for a Memoir MCP client, stdio or hosted, cohosted with a server or not. */
import {join,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {ClientStateStore} from './client-state.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {MemoirClient,HttpCommandBackend} from './memoir-client.ts';
import type {ClientBundle} from './client-mcp.ts';
import {validateAccounts,resolveAccounts,selectedAccounts} from './client-accounts.ts';
import {validStartupPages,type StartupPage} from './startup-pages.ts';
import {publicOrigin} from './public-origin.ts';
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const bad=()=>{throw Error('invalid_mcp_client_configuration');};
/** Complete, side-effect-free validation shared by installation and loading.
 * In particular, reject an invalid later bundle before opening any context store. */
export function validateClientConfiguration(config:any,hosted:boolean):void {
  const connections=(value:any,pages:unknown)=>{
    validateAccounts(value);
    const names=new Set(value.map((c:any)=>c.name));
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
/** Resolve a client settings file for validation or activation. Opens no context
 * store, contacts no server and never writes resolved secrets back to settings. */
export function resolveClientSettings(input:any,hosted:boolean,path:string) {
  const expand=(settings:any)=>{
    if(!settings || !Object.hasOwn(settings,'accountsFile'))return settings;
    const {accountsFile,accounts,startup,...rest}=settings;
    if(Object.hasOwn(rest,'connections'))bad();
    const selected=selectedAccounts({accountsFile,accounts},path);
    if(startup!==undefined && (!Array.isArray(startup)||new Set(startup).size!==startup.length||
      startup.some((name:unknown)=>!accounts.includes(name))))bad();
    return {...rest,connections:selected.map(c=>startup===undefined?c:{...c,startup:startup.includes(c.name)})};
  };
  const config=hosted && Array.isArray(input?.bundles)?{...input,bundles:input.bundles.map(expand)}:
    hosted?input:expand(input);
  validateClientConfiguration(config,hosted);
  const resolved=hosted?{...config,bundles:config.bundles.map((b:any)=>({...b,connections:resolveAccounts(b.connections,path)}))}:
    {...config,connections:resolveAccounts(config.connections,path)};
  validateClientConfiguration(resolved,hosted);
  return resolved;
}
export function loadClientConfiguration(path:string,hosted:boolean,stateConfiguration=path):{client?:MemoirClient;bundles?:ClientBundle[];publicUrl?:string;oauthDatabase?:string} {
  const config=resolveClientSettings(readPrivateConfiguration(path),hosted,path);
  const statePath=join(dirname(stateConfiguration),basename(stateConfiguration)+'.state','contexts.sqlite');
  const store=(connections:any[],token='stdio')=>new ClientStateStore(statePath,createHash('sha256').update(JSON.stringify([token,
    connections.map(c=>[c.name,c.endpoint,c.token,c.identity??null,...(c.placement?[c.placement]:[])]).sort((a,b)=>a[0].localeCompare(b[0]))])).digest('hex'));
  if(!hosted)return {client:configuredClient(config.connections,store(config.connections),config.startupPages)};
  return {bundles:config.bundles.map((b:any)=>({token:b.token,client:configuredClient(b.connections,store(b.connections,b.token),b.startupPages)})),
    publicUrl:config.publicUrl,oauthDatabase:config.oauthDatabase};
}
