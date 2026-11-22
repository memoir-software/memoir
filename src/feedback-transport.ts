/** Private operator GitHub access, under the processor's actual HOME/PATH.
 * Submitted text travels only on stdin. Errors never expose remote output. */
import {execFile} from 'node:child_process';
import {readPrivateConfiguration} from './private-configuration.ts';
import type {FeedbackPayload} from './feedback-delivery.ts';
export interface FeedbackConfiguration {repository:string;}
export interface FeedbackTransport {
 privateRepository(repository:string,signal:AbortSignal):Promise<boolean>;
 create(repository:string,payload:FeedbackPayload,signal:AbortSignal):Promise<unknown>;
 lookup(repository:string,feedback:string,signal:AbortSignal):Promise<unknown[]>;
}
export const feedbackTransportLimits={timeoutMs:5000,maxBytes:1024*1024,candidates:3};
export function feedbackConfiguration(value:any):FeedbackConfiguration {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||
  typeof value.repository!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(value.repository))throw Error('feedback_configuration');
 return {repository:value.repository.toLowerCase()};
}
export function configuredFeedback(path:string|undefined):{configuration?:FeedbackConfiguration;status:'disabled'|'configured'|'configuration_unavailable'} {
 if(!path)return {status:'disabled'};
 try{return {status:'configured',configuration:feedbackConfiguration(readPrivateConfiguration(path))};}
 catch{return {status:'configuration_unavailable'};}
}
/** A POST rejection is always uncertain, including timeout/abort/invalid JSON:
 * gh can fail after GitHub has already committed the issue. */
function api(method:'GET'|'POST',endpoint:string,signal:AbortSignal,body?:unknown):Promise<any> {
 return new Promise((accept,reject)=>{
  const child=execFile('gh',['api','--hostname','github.com','--method',method,endpoint,
   '--header','Accept: application/vnd.github+json',...(body?['--input','-']:[])],
   {timeout:feedbackTransportLimits.timeoutMs,killSignal:'SIGKILL',maxBuffer:feedbackTransportLimits.maxBytes,encoding:'utf8',signal,
    env:{...process.env,GH_PROMPT_DISABLED:'1',GH_PAGER:'cat'}},(error,stdout)=>{
    if(error){reject(Error('feedback_transport_unavailable'));return;}
    try{accept(JSON.parse(stdout));}catch{reject(Error('feedback_transport_unavailable'));}
   });
  child.stdin?.on('error',()=>{});child.stdin?.end(body?JSON.stringify(body):undefined);
 });
}
export function githubFeedbackTransport():FeedbackTransport {
 return {
  async privateRepository(repository,signal){
   feedbackConfiguration({repository});const r=await api('GET',`repos/${repository}`,signal);
   return r?.private===true&&typeof r.full_name==='string'&&r.full_name.toLowerCase()===repository;
  },
  create(repository,payload,signal){return api('POST',`repos/${repository}/issues`,signal,{title:payload.title,body:payload.body});},
  async lookup(repository,feedback,signal){
   feedbackConfiguration({repository});
   const q=encodeURIComponent(`repo:${repository} is:issue in:title ${feedback}`);
   const found=await api('GET',`search/issues?q=${q}&per_page=${feedbackTransportLimits.candidates}`,signal);
   if(found?.incomplete_results!==false||!Number.isSafeInteger(found.total_count)||found.total_count<0||
    !Array.isArray(found.items)||found.total_count!==found.items.length||found.items.length>feedbackTransportLimits.candidates)throw Error('feedback_lookup_incomplete');
   const results=[];
   for(const item of found.items){
    if(!Number.isSafeInteger(item.number)||item.number<1||item.pull_request||typeof item.repository_url!=='string'||item.repository_url.toLowerCase()!==`https://api.github.com/repos/${repository}`)throw Error('feedback_lookup_invalid');
    results.push(await api('GET',`repos/${repository}/issues/${item.number}`,signal));
   }
   return results;
  }
 };
}
