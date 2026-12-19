import { randomBytes,randomUUID,createHash,timingSafeEqual } from 'node:crypto';
import { mkdirSync,readFileSync,writeFileSync,renameSync,existsSync,openSync,closeSync,unlinkSync,fsyncSync,realpathSync } from 'node:fs';
import { join } from 'node:path';
import { hostname } from 'node:os';
import { createServer } from 'node:http';
import { createLocalJWKSet,jwtVerify } from 'jose';
import { ConnectionError,CatalogUnavailable,CatalogOffline,AuthUnavailable } from './connection-error.ts';
import {temporaryTransportCode,TEMPORARY_HTTP_STATUSES,explicitProviderDiagnosis} from './provider-retry.ts';
const issuer='https://auth.openai.com';
const resource='https://api.openai.com/v1';
const scope='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const random=()=>randomBytes(32).toString('base64url');
class RequestStatus extends Error {readonly status:number;readonly retryAfterMs:number;constructor(status:number,retryAfterMs:number){super(`ChatGPT request failed (HTTP ${status}); no credentials were logged.`);this.status=status;this.retryAfterMs=retryAfterMs;}}
/** Provider Retry-After (seconds or HTTP date), bounded to five minutes. */
function retryAfter(response:Response) {
 const header=response.headers.get('retry-after')??'';
 const delay=/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
 return Number.isFinite(delay)?Math.max(0,Math.min(delay,300000)):0;
}
export interface Registration {host:string;client:string;}
export interface Profile extends Registration {subject:string;email?:string;idToken:string;accessToken:string;refreshToken:string;scopes:string[];expires:number;}
export interface Attempt {registration:Registration;state:string;nonce:string;verifier:string;redirect:string;url:string;}
export function attempt(registration:Registration,redirect:string,profile?:Profile):Attempt {
 const state=random(),nonce=random(),verifier=random();const url=new URL(`${issuer}/api/accounts/authorize`);
 const values:Record<string,string>={client_id:registration.client,ext_agent_host_id:registration.host,response_type:'code',redirect_uri:redirect,scope,resource,state,nonce,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')};
 if(registration.client==='dynamic_agent_client')values.agent_name_hint='Memoir';
 if(profile){values.id_token_hint=profile.idToken;if(profile.email)values.login_hint=profile.email;}
 for(const [key,value]of Object.entries(values))url.searchParams.set(key,value);
 return {registration,state,nonce,verifier,redirect,url:url.href};
}
export function validateCallback(a:Attempt,callback:URL) {
 const state=callback.searchParams.get('state')??'';const expected=Buffer.from(a.state),received=Buffer.from(state);
 if(expected.length!==received.length||!timingSafeEqual(expected,received))throw new Error('Sign-in state mismatch.');
 if(callback.searchParams.has('error'))throw new Error('ChatGPT sign-in was declined or did not complete.');
 const returned=callback.searchParams.get('client_id');const client=returned??a.registration.client;
 if(!client||client==='dynamic_agent_client')throw new Error('ChatGPT did not supply an issued client ID.');
 if(a.registration.client!=='dynamic_agent_client'&&returned&&returned!==a.registration.client)throw new Error('Returning registration mismatch.');
 const code=callback.searchParams.get('code');if(!code)throw new Error('Missing authorization code.');
 return {client,code};
}
export function writeProtected(path:string,value:unknown) {
 const temporary=`${path}.${randomUUID()}.tmp`;const fd=openSync(temporary,'wx',0o600);
 try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(temporary,path);
}
/** Rejections of `fetch` itself, before any response: the origin said nothing.
 * Only `unansweredFetch` adds to it, so membership is a trusted fact about the
 * request, never a reading of an error's text. */
const unanswered=new WeakSet<object>();
// A failed connection to the token endpoint sent no refresh. Do not extend
// recovery for an ambiguous POST, an interrupted body or later identity checks.
class TokenConnectFailure extends AuthUnavailable {}
async function unansweredFetch(url:string,init?:RequestInit):Promise<Response> {
 try{return await fetch(url,{...init,signal:AbortSignal.timeout(30000)});}
 catch(error){if(error&&typeof error==='object')unanswered.add(error);throw error;}
}
async function jsonRequest(url:string,init?:RequestInit) {
 const response=await unansweredFetch(url,init);
 if(!response.ok)throw new RequestStatus(response.status,retryAfter(response));
 return await response.json() as any;
}
async function verifyIdentity(token:string,client:string,nonce?:string) {
 const config=await jsonRequest(`${issuer}/.well-known/openid-configuration`);
 if(config.issuer!==issuer||new URL(config.jwks_uri).origin!==issuer)throw new Error('Unexpected identity configuration.');
 // Fetched like the other identity requests, so an unanswered key fetch is
 // temporary while a signature or claim mismatch stays an auth failure.
 const keys=createLocalJWKSet(await jsonRequest(config.jwks_uri));const {payload}=await jwtVerify(token,keys,{issuer,audience:client});
 if(!payload.sub||(nonce!==undefined&&payload.nonce!==nonce))throw new Error('Invalid sign-in identity.');return payload;
}
/** Several processes may share one credential profile (one sign-in). Writers
 * of profile.json exclude each other with `auth.lock`, held only for a refresh
 * or a sign-in's final write; readers need no lock, since writeProtected
 * replaces the file by rename. One sign-in at a time holds `signin.lock`
 * through its interactive wait. Tests shorten these limits. */
export const authLockLimits={
 /** Longer than the worst refresh: three identity requests of 30 s each. */
 waitMs:100_000,pollMs:200
};
type LockPurpose='refresh'|'write'|'sign-in';
// Never reclaim a lock by age or PID: inspection followed by rename/unlink
// cannot atomically prove the same holder still owns the path. A crashed
// holder needs operator cleanup after every user of the profile is stopped.
/** Takes the lock, waiting up to `waitMs` for a live holder; returns its release. */
async function takeLock(path:string,purpose:LockPurpose,waitMs:number):Promise<()=>void> {
 const deadline=Date.now()+waitMs;
 for(;;){
  try{
   const fd=openSync(path,'wx',0o600),mine=JSON.stringify({pid:process.pid,host:hostname(),purpose,at:new Date().toISOString(),id:randomUUID()});
   try{writeFileSync(fd,mine);}finally{closeSync(fd);}
   // Release only this writer's lock; operators must stop all profile users
   // before removing abandoned locks.
   return ()=>{try{if(readFileSync(path,'utf8')===mine)unlinkSync(path);}catch{}};
  }catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  if(Date.now()>=deadline)throw new ConnectionError('connection_auth_locked');
  await new Promise(resolve=>setTimeout(resolve,authLockLimits.pollMs));
 }
}
export async function connectChatGPT(directory:string,onURL:(url:string,loopbackPort:number)=>void,timeoutMs=15*60*1000) {
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<=0)throw new Error('Sign-in timeout must be a positive number of milliseconds.');
 mkdirSync(directory,{recursive:true,mode:0o700});
 // A sign-in in progress refuses another at once; refreshes go on meanwhile.
 const release=await takeLock(join(directory,'signin.lock'),'sign-in',0).catch(error=>{
  if(error instanceof ConnectionError)throw new Error('Another ChatGPT sign-in is in progress for this credential directory.');throw error;});
 const registrationPath=join(directory,'registration.json'),profilePath=join(directory,'profile.json');
 let server:ReturnType<typeof createServer>|undefined;
 let timeout:ReturnType<typeof setTimeout>|undefined;
 try{
 const prior:Profile|undefined=existsSync(profilePath)?JSON.parse(readFileSync(profilePath,'utf8')):undefined;
 const registration:Registration=existsSync(registrationPath)?JSON.parse(readFileSync(registrationPath,'utf8')):{host:`urn:uuid:${randomUUID()}`,client:'dynamic_agent_client'};
 writeProtected(registrationPath,registration);
 let active:Attempt;
 const result=new Promise<{client:string;code:string}>((resolve,reject)=>{
  server=createServer((request,response)=>{
   const callback=new URL(request.url??'/',active.redirect);
   response.setHeader('Cache-Control','no-store');response.setHeader('Content-Security-Policy',"default-src 'none'");
   if(callback.pathname!=='/auth/callback'){response.writeHead(404);response.end();return;}
   try{const value=validateCallback(active,callback);response.end('Memoir received the sign-in response. Return to your terminal.');resolve(value);}catch(error){response.writeHead(400);response.end('Sign-in was not accepted. Return to Memoir.');reject(error);}
  });
  server.on('error',reject);server.listen(0,'127.0.0.1',()=>{
   const address=server!.address();if(!address||typeof address==='string'){reject(new Error('No loopback port.'));return;}
   active=attempt(registration,`http://127.0.0.1:${address.port}/auth/callback`,prior);onURL(active.url,address.port);
  });
 });
 const callback=await Promise.race([result,new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Sign-in timed out. Start a new sign-in; the old callback page cannot complete this attempt.')),timeoutMs);timeout.unref();})]);
 clearTimeout(timeout);server?.close();
 // Retain issued registration even if code exchange subsequently expires.
 registration.client=callback.client;writeProtected(registrationPath,registration);
 const tokens=await jsonRequest(`${issuer}/api/accounts/oauth/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:callback.client,code:callback.code,code_verifier:active!.verifier,redirect_uri:active!.redirect,resource})});
 if(typeof tokens.id_token!=='string'||typeof tokens.access_token!=='string'||typeof tokens.refresh_token!=='string'||!Number.isFinite(tokens.expires_in))throw new Error('Incomplete ChatGPT credentials.');
 const identity=await verifyIdentity(tokens.id_token,callback.client,active!.nonce);
 if(prior&&prior.subject!==identity.sub)throw new Error('Sign-in returned a different account. The saved account was not replaced.');
 const scopes=String(tokens.scope??'').split(' ').filter(Boolean);
 const profile:Profile={...registration,subject:identity.sub!,email:typeof identity.email==='string'?identity.email:undefined,idToken:tokens.id_token,accessToken:tokens.access_token,refreshToken:tokens.refresh_token,scopes,expires:Date.now()+tokens.expires_in*1000};
 const write=await takeLock(join(directory,'auth.lock'),'write',authLockLimits.waitMs).catch(error=>{
  if(error instanceof ConnectionError)throw new Error('Another process held the saved credentials too long; the sign-in was not saved. Start a new sign-in.');throw error;});
 try{writeProtected(profilePath,profile);}finally{write();}
 return {connected:true,email:profile.email,planUsage:scopes.includes('chatgpt.tokens.use.direct')};
 }finally{clearTimeout(timeout);server?.close();release();}
}
// Only active token operations are shared, never completed credentials/catalogs.
// Canonical paths make relative and symlink aliases use the same operation.
const tokenOperations=new Map<string,Promise<string>>();
export async function accessToken(directory:string):Promise<string> {
 try{
  const canonical=realpathSync(directory),existing=tokenOperations.get(canonical);
  if(existing)return await existing;
  const operation=readOrRefreshToken(canonical);tokenOperations.set(canonical,operation);
  try{return await operation;}finally{tokenOperations.delete(canonical);}
 }catch(error){
  if(error instanceof ConnectionError)throw error;
  // Refresh (token POST, identity configuration or signing keys) never reached a
  // verdict: a temporary status, a listed network failure, or a request the
  // identity origin did not answer at all, whatever the network error was.
  if(error instanceof RequestStatus?TEMPORARY_HTTP_STATUSES.includes(error.status):temporaryTransportCode(error)||error&&typeof error==='object'&&unanswered.has(error))
   throw error instanceof RequestStatus?new AuthUnavailable(error.status,error.retryAfterMs):new AuthUnavailable(null);
  throw new ConnectionError('connection_auth_failed');
 }
}
async function readOrRefreshToken(directory:string):Promise<string> {
 const path=join(directory,'profile.json');
 const read=()=>{const p:Profile=JSON.parse(readFileSync(path,'utf8'));if(!p.scopes.includes('chatgpt.tokens.use.direct'))throw new ConnectionError('connection_permission_missing');return p;};
 let p=read();if(p.expires>Date.now()+60000)return p.accessToken;
 const release=await takeLock(join(directory,'auth.lock'),'refresh',authLockLimits.waitMs);
 try{
 // A peer sharing this profile may have refreshed while this one waited.
 p=read();if(p.expires>Date.now()+60000)return p.accessToken;
 const tokens=await jsonRequest(`${issuer}/api/accounts/oauth/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:p.client,refresh_token:p.refreshToken,resource})}).catch(error=>{
  if(unanswered.has(error)&&['ENOTFOUND','EAI_AGAIN','EHOSTUNREACH','ENETUNREACH','ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT'].includes(temporaryTransportCode(error)??''))throw new TokenConnectFailure(null);
  throw error;
 });
 if(typeof tokens.access_token!=='string'||!Number.isFinite(tokens.expires_in))throw new Error('Incomplete refreshed credentials.');
 if(tokens.id_token){const identity=await verifyIdentity(tokens.id_token,p.client);if(identity.sub!==p.subject)throw new Error('Refreshed identity changed.');p.idToken=tokens.id_token;}
 p.accessToken=tokens.access_token;p.refreshToken=tokens.refresh_token??p.refreshToken;p.expires=Date.now()+tokens.expires_in*1000;
 if(tokens.scope!==undefined)p.scopes=String(tokens.scope).split(' ');writeProtected(path,p);
 if(!p.scopes.includes('chatgpt.tokens.use.direct'))throw new ConnectionError('connection_permission_missing');return p.accessToken;
 }finally{release();}
}
export type SubscriptionModel={slug:string;name:string;contextWindow?:number};
const catalogOperations=new Map<string,Promise<SubscriptionModel[]>>();
export async function listModels(directory:string):Promise<SubscriptionModel[]> {
 let canonical:string;
 try{canonical=realpathSync(directory);}catch{throw new ConnectionError('connection_auth_failed');}
 const existing=catalogOperations.get(canonical);if(existing)return existing;
 const operation=requestModels(canonical);catalogOperations.set(canonical,operation);
 try{return await operation;}finally{catalogOperations.delete(canonical);}
}
async function requestModels(directory:string):Promise<SubscriptionModel[]> {
 let token:string;
 try{token=await accessToken(directory);}catch(error){
  if(error instanceof TokenConnectFailure)throw new CatalogOffline('token_connect');
  if(error instanceof AuthUnavailable)throw new CatalogUnavailable(error.status,error.retryAfterMs);
  // A peer's refresh outlasted the wait: temporary, like an unanswered refresh.
  if(error instanceof ConnectionError&&error.code==='connection_auth_locked')throw new CatalogUnavailable(null);
  throw error;
 }
 try{
  let response:Response;
  // A catalog request that got no response at all is unavailable for now,
  // whatever the network error: the provider gave no verdict to act on.
  try{response=await unansweredFetch(`${resource}/models`,{headers:{Authorization:`Bearer ${token}`}});}
  catch{throw new CatalogOffline('models');}
  const transient=TEMPORARY_HTTP_STATUSES.includes(response.status);
  let body:string;
  try{body=await response.text();}
  catch(error){if((response.ok||transient)&&temporaryTransportCode(error))throw new CatalogUnavailable(response.status);throw error;}
  if(!response.ok){
   // Read-only gateway failure: never infer retryability from arbitrary text.
   if(!explicitProviderDiagnosis(body)&&transient)throw new CatalogUnavailable(response.status,retryAfter(response));
   if(response.status===401)throw new ConnectionError('connection_auth_failed');
   if(response.status===403)throw new ConnectionError('connection_permission_missing');
   if(explicitProviderDiagnosis(body))throw new ConnectionError('connection_provider_rejected');
   throw new ConnectionError('connection_catalog_failed');
  }
  const data=JSON.parse(body) as any;
  if(!Array.isArray(data.models))throw new Error('Unexpected account model catalog.');
  return data.models.filter((m:any)=>m?.visibility==='list'&&typeof m.slug==='string'&&typeof m.display_name==='string')
   .map((m:any):SubscriptionModel=>({slug:m.slug,name:m.display_name,
    ...(Number.isSafeInteger(m.context_window)&&m.context_window>0?{contextWindow:m.context_window}:{})}));
 }catch(error){if(error instanceof ConnectionError)throw error;throw new ConnectionError('connection_catalog_failed');}
}
