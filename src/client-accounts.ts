import { dirname, resolve } from 'node:path';
import {validStartupPages} from './startup-pages.ts';
import { configuredUnitLifecycleRoute } from './client-route-store.ts';
import { lifecycleEndpoint, validateLifecycleState } from './unit-lifecycle-contract.ts';
import { commandEndpoint, commandsPath } from './command-url.ts';
import { readPrivateConfiguration } from './private-configuration.ts';
const object=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:any,required:string[],optional:string[]=[])=>object(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>[...required,...optional].includes(k));
const bad=()=>{throw Error('invalid_mcp_client_configuration');};
/** Legacy MCP endpoints also support deployments behind custom proxy paths. */
export function validateAccounts(value:any, standard=false):void {
  if(!Array.isArray(value)||!value.length||value.length>32)bad();
  const names=new Set<string>();
  for(const account of value){
    if(!fields(account,['name','token'],['endpoint','startup','identity','lifecycle','placement']))bad();
    const {name,token,identity,endpoint,placement,lifecycle,startup}=account;
    if(typeof name!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(name)||name==='system'||names.has(name))bad();
    if(typeof token!=='string'||!token||token.length>8192)bad();
    if(identity!==undefined&&(typeof identity!=='string'||!identity||identity.length>256))bad();
    if(startup!==undefined&&(typeof startup!=='boolean'))bad();
    if(lifecycle!==undefined){
      if(typeof lifecycle!=='string'||!lifecycle||!identity||placement!==undefined||endpoint!==undefined)bad();
    } else {
      if(typeof endpoint!=='string')bad();
      try{commandEndpoint(endpoint);}catch{bad();}
      // An identity without a placement is a pin, as in inline MCP settings: the clients compare
      // it with the memoir that answers before asking anything else (account-http.ts), the MCP
      // client whenever the contract reports an identity or routes (memoir-client.ts). A new memoir has
      // no placement signing key, so its account cannot carry a placement.
      if(standard&&!commandsPath(endpoint))bad();
      if(placement!==undefined){
        const state=validateLifecycleState(placement);
        if(state.memoir!==identity||lifecycleEndpoint(state)!==endpoint)bad();
      }
    }
    names.add(name);
  }
}

export function resolveAccounts(connections:any[],path:string):any[] {
  return connections.map(account=>{
    if(!account.lifecycle)return account;
    const {lifecycle,...rest}=account;
    const placement=configuredUnitLifecycleRoute(resolve(dirname(path),lifecycle),account.identity);
    if(!placement)return bad();
    return {...rest,endpoint:lifecycleEndpoint(placement),placement};
  });
}

/** A client's ordered selection is explicit. Route references belong to the account file. */
export function selectedAccounts(settings:any,settingsPath:string):any[] {
  if(typeof settings.accountsFile!=='string'||!settings.accountsFile||
    !Array.isArray(settings.accounts)||!settings.accounts.length||settings.accounts.length>32||
    new Set(settings.accounts).size!==settings.accounts.length)bad();
  const file=resolve(dirname(settingsPath),settings.accountsFile);
  if(file===resolve(settingsPath))bad();
  const input=readPrivateConfiguration(file);
  if(!fields(input,['connections'],['startupPages'])||input.startupPages!==undefined&&!validStartupPages(input.startupPages))bad();
  validateAccounts(input.connections,true);
  const available=new Map<string,any>(input.connections.map((account:any)=>[account.name,account]));
  const selection=settings.accounts.map((name:unknown)=>{
    if(typeof name!=='string'||!available.has(name))return bad();
    const {startup:_legacyStartup,...account}=available.get(name);
    return account;
  });
  return resolveAccounts(selection,file);
}
