/** Private, operation-keyed installation of the canonical Memoir MCP client file (hosted or stdio).
 * This owns no backend database, login service, OAuth grants or context store. */
import {existsSync,readdirSync,readFileSync,renameSync,unlinkSync} from 'node:fs';
import {basename,dirname,isAbsolute,join,resolve,sep} from 'node:path';
import {checkedPath,privateDirectory,privateFile,syncDirectory} from './private-files.ts';
import {parsePrivateConfiguration,readPrivateConfiguration} from './private-configuration.ts';
import {validateClientConfiguration,resolveClientSettings} from './client-config.ts';
import {deliveryBytes,deliveryDirectory,deliveryKey,publishDelivery} from './local-delivery.ts';
import {ownLocalInstance,removeStaleOwner} from './local-ownership.ts';
import {digest,fail} from './store.ts';

export interface ClientConfigurationRequest {
  mode:'hosted'|'stdio';
  expectedHash:string|null;
  configuration:unknown|null;
}
interface Receipt {
  format:'memoir-client-configuration-1';path:string;mode:'hosted'|'stdio';
  requestHash:string;before:string|null;after:string|null;complete:boolean;
}
export interface ClientConfigurationHooks {
  requestPath?:string;
  at?:(stage:'bound'|'staged'|'renamed'|'published'|'complete'|'cleaned')=>void;
}
const hash=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const names=['receipt.json','receipt.json.new','configuration.json','configuration.json.new'];
const activation='Configuration only. A running MCP client process, hosted or stdio, still uses its loaded configuration. Restart it to activate a replacement; stop it when retiring its configuration. Verify access afterwards. Backend credentials, OAuth and context state are unchanged.';

function validateSettings(config:any,hosted:boolean,path:string){
  // Inline legacy installation can stage a route store before it is available.
  // Split settings always bind to an already-existing, operator-selected accounts file.
  if(hosted?config?.bundles?.some?.((b:any)=>b && Object.hasOwn(b,'accountsFile')):config && Object.hasOwn(config,'accountsFile'))
    resolveClientSettings(config,hosted,path);
  else validateClientConfiguration(config,hosted);
}
function request(input:any,path:string):ClientConfigurationRequest {
  if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).sort().join()!=='configuration,expectedHash,mode'||
    !['hosted','stdio'].includes(input.mode)||input.expectedHash!==null&&!hash(input.expectedHash))fail('client_configuration_request');
  // Validate the serialized form too: exactly the JSON runtime loading will see.
  const normalized=parsePrivateConfiguration(deliveryBytes(input));
  if(normalized.configuration!==null)validateSettings(normalized.configuration,normalized.mode==='hosted',path);
  return {mode:normalized.mode,expectedHash:normalized.expectedHash,configuration:normalized.configuration};
}
function outsideBackendAndState(parent:string,code:string){
  // Installed client configuration is independent client-host state. Never edit
  // a backend instance's immutable credential deliveries or private evidence.
  for(let p=parent;;p=dirname(p)){
    if(basename(p).endsWith('.state')||basename(p).endsWith('.admin')||
      ['instance.sqlite','initialization.json','unit.sqlite','unit.json','installation.json'].some(name=>existsSync(join(p,name))))fail(code);
    if(dirname(p)===p)break;
  }
}
function location(path:string){
  const target=checkedPath(path,true),parent=privateDirectory(dirname(target));
  if(!basename(target).endsWith('.json'))fail('client_configuration_path');
  outsideBackendAndState(parent,'client_configuration_path');
  return target;
}
function bytes(path:string):string|null {
  if(!existsSync(path))return null;
  privateFile(path);
  // Bounded read, unambiguous JSON and private-file checks precede the raw digest.
  readPrivateConfiguration(path);return readFileSync(path,'utf8');
}
const currentHash=(path:string)=>{const raw=bytes(path);return raw===null?null:digest(raw);};
function readReceipt(directory:string):Receipt|undefined {
  if(readdirSync(directory).some(n=>!names.includes(n)))fail('client_configuration_unknown_file');
  for(const name of readdirSync(directory))privateFile(join(directory,name));
  const path=join(directory,'receipt.json');if(!existsSync(path))return undefined;
  const r=readPrivateConfiguration(path);
  if(!r||Object.keys(r).sort().join()!=='after,before,complete,format,mode,path,requestHash'||
    r.format!=='memoir-client-configuration-1'||typeof r.path!=='string'||
    !['hosted','stdio'].includes(r.mode)||!hash(r.requestHash)||
    r.before!==null&&!hash(r.before)||r.after!==null&&!hash(r.after)||typeof r.complete!=='boolean')fail('client_configuration_receipt');
  return r;
}
function preflight(target:string,r:ClientConfigurationRequest){
  const raw=bytes(target),before=raw===null?null:digest(raw);
  if(before!==r.expectedHash)fail('client_configuration_changed');
  // A correct digest is not authority to overwrite some other private artifact.
  if(raw!==null)validateSettings(parsePrivateConfiguration(raw),r.mode==='hosted',target);
  return before;
}
function auxiliaryPaths(target:string,r:ClientConfigurationRequest,requestPath?:string){
  const oauth=(r.configuration as any)?.oauthDatabase;if(oauth===undefined)return;
  if(!isAbsolute(oauth))fail('client_configuration_oauth_path');
  const path=resolve(oauth),forbidden=[target,target+'.admin',target+'.state'];
  if(forbidden.some(p=>path===p||path.startsWith(p+sep))||requestPath!==undefined&&path===resolve(requestPath))fail('client_configuration_oauth_path');
  outsideBackendAndState(dirname(path),'client_configuration_oauth_path');
  privateDirectory(dirname(path));checkedPath(path,true);if(existsSync(path))privateFile(path);
}
function requestLocation(target:string,path?:string){
  if(path===undefined)return;
  const request=checkedPath(path),root=target+'.admin';
  if(request===target||request===root||request.startsWith(root+sep))fail('client_configuration_request_path');
}
function recoverOwner(root:string){
  const path=join(root,'processing-owner.json');if(!existsSync(path))return;
  const owner=readPrivateConfiguration(path);
  if(!owner||Object.keys(owner).sort().join()!=='host,operation,pid,started,token'||
    typeof owner.token!=='string'||! /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(owner.token)||
    !Number.isSafeInteger(owner.pid)||owner.pid<=0||typeof owner.host!=='string'||!owner.host||
    typeof owner.started!=='string'||!Number.isFinite(Date.parse(owner.started))||owner.operation!=='recovery')fail('client_configuration_owned');
  removeStaleOwner(root);
}
function result(target:string,key:string,after:string|null,current:string|null){
  return {state:'complete',operation:key,path:target,configuration:current===after?(after===null?'retired':'installed'):'superseded',activation};
}
/** Inspection neither reserves a key nor creates state or contacts a backend. */
export function previewClientConfiguration(path:string,input:ClientConfigurationRequest,options:{requestPath?:string}={}){
  const target=location(path),r=request(input,target);requestLocation(target,options.requestPath);auxiliaryPaths(target,r,options.requestPath);const before=preflight(target,r);
  return {applied:false,path:target,mode:r.mode,before,after:r.configuration===null?null:digest(deliveryBytes(r.configuration)),activation};
}
export function changeClientConfiguration(path:string,key:string,input:ClientConfigurationRequest,hooks:ClientConfigurationHooks={}){
  if(!deliveryKey(key))fail('invalid_client_configuration_key');
  const target=location(path),r=request(input,target),root=target+'.admin',requestHash=digest(deliveryBytes(r)),
    after=r.configuration===null?null:digest(deliveryBytes(r.configuration));
  requestLocation(target,hooks.requestPath);
  // Correctable input/current-state failures do not spend a new operation key.
  const existing=existsSync(root)?privateDirectory(root):undefined;
  const existingOperation=existing&&existsSync(join(root,key))?privateDirectory(join(root,key)):undefined;
  if(!existingOperation||!existsSync(join(existingOperation,'receipt.json'))){auxiliaryPaths(target,r,hooks.requestPath);preflight(target,r);}
  deliveryDirectory(root);recoverOwner(root);
  const release=ownLocalInstance(root,'recovery');
  try{
    // A later request cannot overtake an interrupted file publication.
    for(const name of readdirSync(root)){
      if(name==='processing-owner.json'||name===key)continue;
      if(!deliveryKey(name))fail('client_configuration_unknown_file');
      const prior=readReceipt(privateDirectory(join(root,name)));
      if(!prior?.complete)fail('client_configuration_pending');
    }
    const directory=deliveryDirectory(join(root,key)),receiptPath=join(directory,'receipt.json'),stage=join(directory,'configuration.json');
    let saved=readReceipt(directory);
    const bound:Receipt={format:'memoir-client-configuration-1',path:target,mode:r.mode,requestHash,before:r.expectedHash,after,complete:false};
    if(saved){if(!same({...saved,complete:false},bound))fail('operation_key_reused');}
    else{auxiliaryPaths(target,r,hooks.requestPath);preflight(target,r);publishDelivery(receiptPath,bound);saved=bound;}
    hooks.at?.('bound');
    if(existsSync(stage)&&(after===null||currentHash(stage)!==after))fail('client_configuration_stage_changed');
    const clean=()=>{
      for(const name of names.filter(n=>n!=='receipt.json')){
        const p=join(directory,name);if(existsSync(p)){privateFile(p);unlinkSync(p);}
      }
      syncDirectory(directory);
    };
    if(saved.complete){clean();return result(target,key,after,currentHash(target));}
    auxiliaryPaths(target,r,hooks.requestPath);
    let current=currentHash(target);
    if(current!==saved.before&&current!==after)fail('client_configuration_changed');
    if(current!==after){
      if(r.configuration!==null){
        if(existsSync(stage)){if(currentHash(stage)!==after)fail('client_configuration_stage_changed');}
        else publishDelivery(stage,r.configuration);
      }
      hooks.at?.('staged');
      // Explicit compare immediately before publication. The private directory
      // and operator lock are the concurrency boundary, not a hostile-user CAS.
      current=currentHash(target);if(current!==saved.before)fail('client_configuration_changed');
      if(r.configuration===null)unlinkSync(target);else renameSync(stage,target);
    }
    hooks.at?.('renamed');
    // Also sync on retry after a rename/unlink whose directory fsync failed.
    syncDirectory(dirname(target));hooks.at?.('published');
    publishDelivery(receiptPath,{...saved,complete:true});hooks.at?.('complete');
    clean();hooks.at?.('cleaned');
    return result(target,key,after,currentHash(target));
  }finally{release();syncDirectory(root);}
}
