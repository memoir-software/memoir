/** Exclusive local processor/update ownership. A file left by a process that is
 * gone from this host (a crash or reboot) is stale and can be removed (dogfood
 * mode, D-512); any other existing file refuses ownership. */
import {closeSync,fsyncSync,openSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hostname,uptime} from 'node:os';
import {fail} from './store.ts';
export function ownLocalInstance(directory:string,operation:'processing'|'teaching-update'|'recovery'='processing'){
  const path=join(directory,'processing-owner.json'),token=crypto.randomUUID();
  let fd:number;
  try{fd=openSync(path,'wx',0o600);}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')fail('processing_owned','Processing ownership already exists. Inspect the owner and retained work; no automatic takeover.');throw error;}
  try{writeFileSync(fd,JSON.stringify({token,pid:process.pid,host:hostname(),operation,started:new Date().toISOString()})+'\n');fsyncSync(fd);}finally{closeSync(fd);}
  return ()=>{if(JSON.parse(readFileSync(path,'utf8')).token!==token)fail('processing_ownership_changed');unlinkSync(path);};
}
/** Whether the process named by an ownership file from this host may still run.
 * A reboot reuses PIDs, so an owner that started before this boot is gone. */
export function ownerMayRun(owner:{pid?:unknown;started?:unknown}){
  if(Date.parse(String(owner.started))<Date.now()-uptime()*1000-60_000)return false;
  const pid=owner.pid;
  if(!Number.isSafeInteger(pid)||(pid as number)<=0)return false;
  try{process.kill(pid as number,0);return true;}catch(error){return (error as NodeJS.ErrnoException).code!=='ESRCH';}
}
/** Whether the processor is running, read from the ownership file only when the
 * human monitor asks: no heartbeat or polling of its own (D-425). A missing file
 * or a gone owner means stopped; another host or an unreadable file cannot be
 * checked. Only the start time leaves this function, never the PID. */
export function processorLiveness(directory:string):{processor:'running'|'stopped'|'unobserved';processorStarted?:string}{
  let owner:any;
  try{owner=JSON.parse(readFileSync(join(directory,'processing-owner.json'),'utf8'));}
  catch(error){return {processor:(error as NodeJS.ErrnoException).code==='ENOENT'?'stopped':'unobserved'};}
  if(!owner||typeof owner!=='object'||owner.host!==hostname()||typeof owner.started!=='string')return {processor:'unobserved'};
  // An update or recovery holding the instance also means processing is stopped.
  if(![undefined,'processing'].includes(owner.operation)||!ownerMayRun(owner))return {processor:'stopped'};
  return {processor:'running',processorStarted:owner.started};
}
/** Processor start: removes a well-formed ownership file from this host whose
 * process is gone, and returns it. Leaves any other file for ownLocalInstance
 * to refuse. */
export function removeStaleOwner(directory:string){
  const path=join(directory,'processing-owner.json'),read=()=>{try{return JSON.parse(readFileSync(path,'utf8'));}catch{return null;}};
  const owner=read();
  if(!owner||typeof owner!=='object'||typeof owner.token!=='string'||owner.host!==hostname()||ownerMayRun(owner))return null;
  if(read()?.token!==owner.token)return null;
  unlinkSync(path);return owner;
}
