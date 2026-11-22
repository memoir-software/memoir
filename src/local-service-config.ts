/** Shared file-only service target checks and native argv; no service supervision. */
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
import {parseProcessingConfig,requireCallCeilings} from './local-processing.ts';
import {apiKeyFileName,parseRuntimeConfig} from './runtime-config.ts';
import {validateUnit} from './unit-descriptor.ts';

export const roles=['reader','processor'] as const;
export type Role=typeof roles[number];
const fileKeys=['delegated','updates','remoteWorkers','feedback'] as const;
interface ServiceOptions {processing:string;port:number;files:Partial<Record<typeof fileKeys[number],string>>;node:string;release:string;testMode?:boolean;}
export type ServiceConfig=ServiceOptions&{unit:string;hostState:string;instance?:never};
export const serviceRoot=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
export const badService=()=>{throw Error('local_service_configuration');};
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
export function exactService(v:any,keys:readonly string[]){if(!object(v)||Object.keys(v).some(k=>!keys.includes(k)))badService();}
function canonical(v:any){if(typeof v!=='string'||!isAbsolute(v)||resolve(v)!==v||/[\x00-\x1f\x7f]/.test(v))badService();return v as string;}
function absolute(v:any){return checkedPath(canonical(v));}
export function ownedServicePath(path:string,directory=false){absolute(path);(directory?privateDirectory:privateFile)(path);if(lstatSync(path).uid!==process.getuid?.())badService();}
export const serviceTarget=(config:ServiceConfig)=>config.unit;
export function validateService(value:any,role:'prepare'|'status'|Role='prepare'):ServiceConfig {
  exactService(value,['unit','hostState','processing','port','files','node','release','testMode']);
  if(value.testMode!==undefined&&typeof value.testMode!=='boolean')badService();
  const directory=value.unit;
  ownedServicePath(directory,true);ownedServicePath(join(directory,'unit.sqlite'));
  ownedServicePath(join(directory,'unit.json'));validateUnit(readPrivateConfiguration(join(directory,'unit.json')));
  canonical(value.hostState);
  if(role==='prepare'||role==='processor'||role==='reader'&&value.testMode!==undefined){
    ownedServicePath(value.hostState);ownedServicePath(dirname(value.hostState),true);
    for(let parent=dirname(value.hostState);;parent=dirname(parent)){
      if(existsSync(join(parent,'unit.json')))badService();
      if(parent===dirname(parent))break;
    }
  }
  canonical(value.processing);
  if(!Number.isInteger(value.port)||value.port<1||value.port>65535)badService();
  exactService(value.files,fileKeys);
  if(Object.hasOwn(value.files,'feedback'))badService();
  for(const [key,path] of Object.entries(value.files)){
    if(typeof path!=='string'||!isAbsolute(path)||resolve(path)!==path||/[\x00-\x1f\x7f]/.test(path))badService();
    if(role==='prepare'||role==='reader'&&['delegated','updates'].includes(key)||role==='processor'&&['remoteWorkers','feedback'].includes(key))ownedServicePath(path as string);
  }
  absolute(value.node);absolute(value.release);
  if(value.node!==realpathSync(process.execPath)||value.release!==serviceRoot||!lstatSync(value.node).isFile()||(lstatSync(value.node).mode&0o111)===0)badService();
  if(role==='prepare'||role==='processor'){
    ownedServicePath(value.processing);
    const processing=parseProcessingConfig(readPrivateConfiguration(value.processing));
    if(processing.ordinaryMemoirs?.length===0)badService();
    requireCallCeilings(processing.limits);
    const runtimePath=resolve(dirname(value.processing),processing.runtime);ownedServicePath(runtimePath);
    const runtime=parseRuntimeConfig(readPrivateConfiguration(runtimePath));
    for(const profile of Object.values(runtime.connections)){
      if(profile.adapter==='chatgpt-subscription')continue;
      if(profile.adapter!=='api-key'||!apiKeyFileName(profile.credentialRef))badService();
    }
  }
  return value;
}

export function readServiceSpec(input:string){
  ownedServicePath(input);const spec=readPrivateConfiguration(input);exactService(spec,['unit','hostState','processing','port','files','testMode']);
  return validateService({...spec,files:spec.files??{},node:realpathSync(process.execPath),release:serviceRoot});
}
export function checkServiceDirectory(config:ServiceConfig,directory:string){
  const selected=serviceTarget(config);
  if(!isAbsolute(directory)||resolve(directory)!==directory||/[\x00-\x1f\x7f]/.test(directory)||directory===selected||directory.startsWith(selected+sep)||selected.startsWith(directory+sep))badService();
  ownedServicePath(dirname(directory),true);checkedPath(directory,true);
}
export function serviceArguments(config:ServiceConfig,role:Role){
  if(role==='reader')return [join(config.release,'src/memory-service.ts'),'--unit',config.unit,String(config.port),...(config.testMode!==undefined?['--host-state',config.hostState]:[]),...(config.testMode?['--test-mode']:[])];
  return [join(config.release,'src/local-process.ts'),'watch','--unit',config.unit,config.processing,'--host-state',config.hostState,...(config.testMode?['--test-mode']:[])];
}
export const serviceEnvironmentNames={delegated:'MEMOIR_DELEGATED_CONFIGURATION',updates:'MEMOIR_UPDATE_CONFIGURATION',remoteWorkers:'MEMOIR_REMOTE_WORKER_CONNECTIONS',feedback:'MEMOIR_FEEDBACK_CONFIGURATION'} as const;
export function serviceFileEnvironment(config:ServiceConfig,role?:Role){
  return Object.fromEntries(Object.entries(config.files).filter(([key])=>!role||(role==='reader'?['delegated','updates']:['remoteWorkers','feedback']).includes(key)).map(([key,value])=>[serviceEnvironmentNames[key as keyof typeof serviceEnvironmentNames],value]));
}
