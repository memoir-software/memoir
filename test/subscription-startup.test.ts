import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,statSync,symlinkSync,unlinkSync,rmSync,utimesSync} from 'node:fs';
import {hostname,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {accessToken,authLockLimits,connectChatGPT,listModels,writeProtected} from '../src/chatgpt-auth.ts';
import {AuthUnavailable,CatalogUnavailable,CatalogOffline,ConnectionError} from '../src/connection-error.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference} from '../src/inference.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';

const runtime=()=>parseRuntimeConfig(JSON.parse(readFileSync(new URL('../runtime.json',import.meta.url),'utf8')));
const profile=(expires=0)=>({host:'urn:uuid:fake',client:'fake-client',subject:'fake-person',idToken:'FAKE-ID-SECRET',accessToken:'FAKE-ACCESS-SECRET',refreshToken:'FAKE-REFRESH-SECRET',scopes:['chatgpt.tokens.use.direct'],expires});
function fixture(t:any){const root=mkdtempSync(join(tmpdir(),'memoir-fake-auth-')),directory=join(root,'chatgpt');mkdirSync(directory);writeProtected(join(directory,'profile.json'),profile());t.after(()=>rmSync(root,{recursive:true,force:true}));return {root,directory};}
function gate(){let release!:()=>void;const promise=new Promise<void>(r=>{release=r;});return {promise,release};}
function catalog(){return Response.json({models:[{slug:'gpt-6-luna',display_name:'Fictional Luna',visibility:'list'},{slug:'gpt-6.2-sol',display_name:'Fictional Sol',visibility:'list'}]});}
function refresh(){return Response.json({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600});}
function safeFailure(error:unknown,code:string,privateDirectory:string){
 assert.ok(error instanceof Error);assert.equal((error as any).code,code);assert.equal(error.message,code);
 const rendered=String(error)+JSON.stringify(error);for(const secret of ['FAKE-',privateDirectory,'sensitive-provider-body'])assert.ok(!rendered.includes(secret));
 return true;
}

test('configured scribe and editor share one delayed refresh, including canonical directory aliases',async t=>{
 const {root,directory}=fixture(t),alias=join(root,'alias');symlinkSync(directory,alias,'dir');
 // Keep distinct configured models in this concurrency fixture independently of sample defaults.
 const c=runtime();c.workloads.scribe.model='gpt-6-luna';const connections=localConnections(c,root,createModels());
 const aliasConfig=structuredClone(c);aliasConfig.connections[aliasConfig.workloads.editor.connection].credentialRef='alias';
 const aliasConnections=localConnections(aliasConfig,root,createModels());
 const entered=gate(),release=gate();let refreshes=0,catalogs=0;
 t.mock.method(globalThis,'fetch',async(input:any)=>{const url=String(input);if(url.endsWith('/oauth/token')){refreshes++;entered.release();await release.promise;return refresh();}assert.ok(url.endsWith('/models'));catalogs++;return catalog();});
 const first=resolveInference(c,'scribe',connections);await entered.promise;
 const second=resolveInference(aliasConfig,'editor',aliasConnections);
 // Attach rejection handling before yielding: the pre-repair race is deliberate.
 const results=Promise.allSettled([first,second]);await new Promise(r=>setImmediate(r));release.release();
 const settled=await results;assert.deepEqual(settled.map(r=>r.status),['fulfilled','fulfilled']);
 assert.equal(refreshes,1);assert.equal(catalogs,1,'Concurrent catalog requests share their in-flight operation.');
 assert.equal(existsSync(join(directory,'auth.lock')),false);
 const saved=JSON.parse(readFileSync(join(directory,'profile.json'),'utf8'));assert.equal(saved.accessToken,'FAKE-NEW-ACCESS');assert.equal(saved.refreshToken,'FAKE-NEW-REFRESH');assert.equal(saved.subject,'fake-person');assert.equal(statSync(join(directory,'profile.json')).mode&0o777,0o600);
 // A later fresh-token call still checks the saved profile; completed entries are gone.
 writeProtected(join(directory,'profile.json'),{...saved,accessToken:'FAKE-LATER-ACCESS'});
 assert.deepEqual(await Promise.all([accessToken(directory),accessToken(alias)]),['FAKE-LATER-ACCESS','FAKE-LATER-ACCESS']);assert.equal(refreshes,1);
 const fresh=await Promise.all([resolveInference(c,'scribe',connections),resolveInference(aliasConfig,'editor',aliasConnections)]);
 assert.deepEqual(fresh.map(r=>r.model.id),['gpt-6-luna','gpt-6.2-sol']);assert.equal(refreshes,1);assert.equal(catalogs,2);
 await resolveInference(c,'scribe',connections);assert.equal(catalogs,3,'Completed catalogs are not cached.');
});

test('different credential directories refresh independently while one is held',async t=>{
 const one=fixture(t),two=fixture(t),entered=gate(),release=gate();let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;if(calls===1){entered.release();await release.promise;}return refresh();});
 const pending=accessToken(one.directory);await entered.promise;
 try{assert.equal(await accessToken(two.directory),'FAKE-NEW-ACCESS');assert.equal(calls,2);}finally{release.release();await pending;}
});

// An unanswered token request is temporary whatever its error (decided
// November 30, 2026); a refusal the identity origin did send still needs sign-in.
for(const [failure,code] of [['unanswered','connection_auth_unavailable'],['refused','connection_auth_failed']] as const)
test(`shared ${failure} refresh preserves credentials, sanitizes errors and permits a later explicit caller`,async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path),entered=gate(),release=gate();let calls=0;
 const secret='sensitive-provider-body FAKE-REFRESH-SECRET '+directory;
 t.mock.method(globalThis,'fetch',async()=>{calls++;if(calls===1){entered.release();await release.promise;if(failure==='refused')return new Response(secret,{status:400});throw new Error(secret);}return refresh();});
 const first=accessToken(directory);await entered.promise;const second=accessToken(directory);const results=Promise.allSettled([first,second]);release.release();
 for(const result of await results){assert.equal(result.status,'rejected');if(result.status==='rejected'){
  safeFailure(result.reason,code,directory);assert.equal(result.reason instanceof AuthUnavailable,failure==='unanswered');
  if(result.reason instanceof AuthUnavailable){assert.equal(result.reason.status,null);assert.equal(result.reason.retryAfterMs,0);}
 }}
 assert.equal(calls,1);assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
 assert.equal(await accessToken(directory),'FAKE-NEW-ACCESS');assert.equal(calls,2);
});

test('refresh the identity origin never answered is temporary and keeps credentials; refusals still need sign-in',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path);
 for(const fail of [()=>new Response('<html>Cloudflare sensitive-provider-body</html>',{status:520}),()=>new Response('',{status:502}),()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});}]){
  const mock=t.mock.method(globalThis,'fetch',async()=>fail());
  await assert.rejects(accessToken(directory),error=>error instanceof AuthUnavailable&&safeFailure(error,'connection_auth_unavailable',directory));
  // The catalog route reports it as the existing temporary catalog failure.
  await assert.rejects(listModels(directory),(error:unknown)=>error instanceof CatalogUnavailable);mock.mock.restore();
  assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
 }
 for(const status of [400,401]){
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({error:'invalid_grant'},{status}));
  await assert.rejects(accessToken(directory),error=>!(error instanceof AuthUnavailable)&&safeFailure(error,'connection_auth_failed',directory));
  await assert.rejects(listModels(directory),(error:unknown)=>error instanceof ConnectionError&&error.code==='connection_auth_failed');mock.mock.restore();
 }
 t.mock.method(globalThis,'fetch',async()=>refresh());assert.equal(await accessToken(directory),'FAKE-NEW-ACCESS');
});

test('signing-key fetch the identity origin never answered is temporary; a bad signature still needs sign-in',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path);
 const {publicKey}=await generateKeyPair('RS256'),{privateKey:otherKey}=await generateKeyPair('RS256'),jwk={...await exportJWK(publicKey),kid:'fake-key'};
 const idToken=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'fake-key'}).setIssuer('https://auth.openai.com').setAudience('fake-client').setSubject('fake-person').setExpirationTime('5m').sign(otherKey);
 const identity=(keys:()=>Response)=>async(input:any)=>{
  const url=String(input);
  if(url.endsWith('/oauth/token'))return Response.json({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600,id_token:idToken});
  if(url.endsWith('/.well-known/openid-configuration'))return Response.json({issuer:'https://auth.openai.com',jwks_uri:'https://auth.openai.com/fake-jwks'});
  assert.equal(url,'https://auth.openai.com/fake-jwks');return keys();
 };
 for(const keys of [()=>new Response('<html>sensitive-provider-body</html>',{status:502}),()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});}]){
  const mock=t.mock.method(globalThis,'fetch',identity(keys));
  await assert.rejects(accessToken(directory),error=>error instanceof AuthUnavailable&&safeFailure(error,'connection_auth_unavailable',directory));
  await assert.rejects(listModels(directory),(error:unknown)=>error instanceof CatalogUnavailable);mock.mock.restore();
  assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
 }
 // Published keys that do not verify the token are a verdict, not an outage.
 t.mock.method(globalThis,'fetch',identity(()=>Response.json({keys:[jwk]})));
 await assert.rejects(accessToken(directory),error=>!(error instanceof AuthUnavailable)&&safeFailure(error,'connection_auth_failed',directory));
 assert.deepEqual(readFileSync(path),before);
});

// Decided on November 30, 2026: a request that got no
// answer is no verdict, whatever the network error was.
test('a refresh whose token, identity-configuration or signing-key request got no response is temporary whatever the error; every answer keeps its verdict',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path);
 const {publicKey,privateKey}=await generateKeyPair('RS256'),jwk={...await exportJWK(publicKey),kid:'fake-key'};
 const idToken=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'fake-key'}).setIssuer('https://auth.openai.com').setAudience('fake-client').setSubject('fake-person').setExpirationTime('5m').sign(privateKey);
 const stages=['token','configuration','keys'] as const;
 /** A whole valid refresh, except that `stage` answers with `at()`. */
 const identity=(stage:typeof stages[number]|null,at:()=>Response)=>async(input:any)=>{
  const url=String(input),here=url.endsWith('/oauth/token')?'token':url.endsWith('/.well-known/openid-configuration')?'configuration':'keys';
  if(here===stage)return at();
  if(here==='token')return Response.json({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600,id_token:idToken});
  if(here==='configuration')return Response.json({issuer:'https://auth.openai.com',jwks_uri:'https://auth.openai.com/fake-jwks'});
  assert.equal(url,'https://auth.openai.com/fake-jwks');return Response.json({keys:[jwk]});
 };
 const unanswered=[()=>new TypeError('fetch failed',{cause:{code:'EPIPE'}}),()=>new TypeError('fetch failed',{cause:{code:'EHOSTDOWN'}}),()=>new TypeError('fetch failed'),
  ()=>Object.assign(new Error('stop'),{name:'AbortError'}),()=>new Error('sensitive-provider-body invalid_grant unauthorized '+directory)];
 for(const stage of stages)for(const error of unanswered){
  const mock=t.mock.method(globalThis,'fetch',identity(stage,()=>{throw error();}));
  await assert.rejects(accessToken(directory),e=>e instanceof AuthUnavailable&&e.status===null&&e.retryAfterMs===0&&safeFailure(e,'connection_auth_unavailable',directory),`${stage} ${error()}`);
  // The catalog route reports it as its temporary failure, never a sign-in problem.
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof CatalogUnavailable&&e.status===null,`${stage} ${error()}`);mock.mock.restore();
  assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
 }
 // Only a failed connection to the token endpoint can safely keep probing
 // after the ordinary window. A later GET may follow a completed token POST.
 for(const stage of stages)for(const code of ['UND_ERR_CONNECT_TIMEOUT','ECONNRESET','ETIMEDOUT']){
  const mock=t.mock.method(globalThis,'fetch',identity(stage,()=>{throw new TypeError('fetch failed',{cause:{code}});}));
  await assert.rejects(listModels(directory),e=>e instanceof CatalogUnavailable&&
   (e instanceof CatalogOffline)===(stage==='token'&&code==='UND_ERR_CONNECT_TIMEOUT'));
  mock.mock.restore();
 }
 // What the identity origin did answer keeps its old handling at every stage:
 // a refusal, a success that is not JSON, and a body cut after the headers
 // with an error on no list.
 const cut=()=>new Response(new ReadableStream({start(c){c.error(new TypeError('fetch failed',{cause:{code:'EPIPE'}}));}}));
 for(const stage of stages)for(const answer of [()=>new Response('sensitive-provider-body',{status:401}),()=>new Response('sensitive-provider-body',{status:403}),()=>new Response('sensitive-provider-body not json'),cut]){
  const mock=t.mock.method(globalThis,'fetch',identity(stage,answer));
  await assert.rejects(accessToken(directory),e=>!(e instanceof AuthUnavailable)&&safeFailure(e,'connection_auth_failed',directory),stage);
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof ConnectionError&&!(e instanceof CatalogUnavailable)&&e.code==='connection_auth_failed',stage);mock.mock.restore();
  assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
 }
 // An identity configuration that names another issuer is a verdict too.
 const mock=t.mock.method(globalThis,'fetch',identity('configuration',()=>Response.json({issuer:'https://fictional.invalid',jwks_uri:'https://auth.openai.com/fake-jwks'})));
 await assert.rejects(accessToken(directory),e=>!(e instanceof AuthUnavailable)&&safeFailure(e,'connection_auth_failed',directory));mock.mock.restore();
 assert.deepEqual(readFileSync(path),before);
 // The same fixture with every request answered refreshes: the stages above were reached.
 t.mock.method(globalThis,'fetch',identity(null,()=>assert.fail('unused')));
 assert.equal(await accessToken(directory),'FAKE-NEW-ACCESS');
});

test('identity origin Retry-After in seconds or as an HTTP date travels with the temporary refresh failure',async t=>{
 const {directory}=fixture(t);
 for(const [header,low,high] of [['30',30000,30000],[new Date(Date.now()+90000).toUTCString(),88000,90000]] as const){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:503,headers:{'retry-after':header}}));
  await assert.rejects(accessToken(directory),(error:unknown)=>error instanceof AuthUnavailable&&error.status===503&&error.retryAfterMs>=low&&error.retryAfterMs<=high);
  await assert.rejects(listModels(directory),(error:unknown)=>error instanceof CatalogUnavailable&&error.retryAfterMs>=low&&error.retryAfterMs<=high);mock.mock.restore();
 }
});

// A lock another live process holds: this test process on this host. A pid
// above every system's process ID limit names a holder that is surely gone.
const deadPid=2**31-1;
const liveHolder=(purpose:string)=>JSON.stringify({pid:process.pid,host:hostname(),purpose,at:new Date().toISOString()});

test('a fresh token is read without auth.lock while a peer sharing the profile holds it',async t=>{
 const {directory}=fixture(t),lock=join(directory,'auth.lock'),holder=liveHolder('refresh');writeProtected(join(directory,'profile.json'),profile(Date.now()+3600000));writeFileSync(lock,holder);
 t.mock.method(globalThis,'fetch',async()=>{assert.fail('No fetch for a fresh token.');});
 assert.equal(await accessToken(directory),'FAKE-ACCESS-SECRET');assert.equal(readFileSync(lock,'utf8'),holder);
});

test('a token near expiry waits for a peer refreshing the shared profile and uses its result',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),lock=join(directory,'auth.lock');writeFileSync(lock,liveHolder('refresh'));
 t.mock.method(globalThis,'fetch',async()=>{assert.fail('The peer already refreshed.');});
 const pending=accessToken(directory);await new Promise(r=>setTimeout(r,50));
 writeProtected(path,{...profile(Date.now()+3600000),accessToken:'FAKE-PEER-ACCESS'});unlinkSync(lock);
 assert.equal(await pending,'FAKE-PEER-ACCESS');assert.equal(existsSync(lock),false);
});

test('a live holder that outlasts the wait is a temporary refusal that keeps its lock and the profile',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path),lock=join(directory,'auth.lock');
 const wait=authLockLimits.waitMs;authLockLimits.waitMs=300;t.after(()=>{authLockLimits.waitMs=wait;});
 // Another host's young lock: its process cannot be checked from here.
 const holder=JSON.stringify({pid:1,host:'fictional-other-host',purpose:'refresh'});writeFileSync(lock,holder);
 t.mock.method(globalThis,'fetch',async()=>{assert.fail('No fetch while a peer refreshes.');});
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_auth_locked',directory));
 // The catalog treats it as its temporary failure, retried after the shared delay.
 await assert.rejects(listModels(directory),(error:unknown)=>error instanceof CatalogUnavailable);
 assert.equal(readFileSync(lock,'utf8'),holder);assert.deepEqual(readFileSync(path),before);
});

test('old live, dead, foreign and legacy locks are retained until reviewed operator cleanup',async t=>{
 const wait=authLockLimits.waitMs;authLockLimits.waitMs=20;t.after(()=>{authLockLimits.waitMs=wait;});
 for(const holder of [liveHolder('refresh'),JSON.stringify({pid:deadPid,host:hostname(),purpose:'refresh'}),JSON.stringify({pid:1,host:'fictional-other-host',purpose:'refresh'}),'']){
  const {directory}=fixture(t),lock=join(directory,'auth.lock'),path=join(directory,'profile.json'),before=readFileSync(path);writeFileSync(lock,holder);
  const then=(Date.now()-3600000)/1000;utimesSync(lock,then,then);
  const mock=t.mock.method(globalThis,'fetch',async()=>{assert.fail('No refresh can steal an existing lock.');});
  await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_auth_locked',directory));mock.mock.restore();
  assert.equal(readFileSync(lock,'utf8'),holder);assert.deepEqual(readFileSync(path),before);
 }
});

test('a sign-in in progress refuses another sign-in but not a refresh; abandoned sign-ins need operator cleanup',async t=>{
 const {directory}=fixture(t),lock=join(directory,'signin.lock'),holder=liveHolder('sign-in');writeFileSync(lock,holder);
 await assert.rejects(connectChatGPT(directory,()=>assert.fail('No second sign-in page.'),60000),/Another ChatGPT sign-in is in progress/);
 assert.equal(readFileSync(lock,'utf8'),holder);
 t.mock.method(globalThis,'fetch',async()=>refresh());assert.equal(await accessToken(directory),'FAKE-NEW-ACCESS');
 const abandoned=JSON.stringify({pid:deadPid,host:hostname(),purpose:'sign-in'});writeFileSync(lock,abandoned);
 await assert.rejects(connectChatGPT(directory,()=>assert.fail('No sign-in may steal an abandoned lock.'),30),/Another ChatGPT sign-in is in progress/);
 assert.equal(readFileSync(lock,'utf8'),abandoned);
 // This fictional holder is known absent and no users remain: an operator
 // deliberately removes its lock, then a normal sign-in can own it.
 unlinkSync(lock);let opened=false;
 await assert.rejects(connectChatGPT(directory,()=>{opened=true;},30),/Sign-in timed out/);assert.ok(opened);assert.equal(existsSync(lock),false);
});

test('missing plan permission and malformed refreshed credentials refuse safely',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json');writeProtected(path,{...profile(),scopes:[]});let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({access_token:'FAKE-INCOMPLETE'});});
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_permission_missing',directory));assert.equal(calls,0);
 writeProtected(path,profile());const before=readFileSync(path);
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_auth_failed',directory));assert.equal(calls,1);assert.deepEqual(readFileSync(path),before);
});

test('catalog transport and selected-model capabilities have safe distinct codes',async t=>{
 const {root,directory}=fixture(t);writeProtected(join(directory,'profile.json'),profile(Date.now()+3600000));const c=runtime(),connections=localConnections(c,root,createModels());
 let mode='transport';
 t.mock.method(globalThis,'fetch',async()=>{if(mode==='transport')throw new Error('sensitive-provider-body FAKE-ACCESS-SECRET '+directory);return Response.json({models:mode==='unavailable'?[]:[{slug:'fictional-unsupported',display_name:'Fictional unsupported',visibility:'list'}]});});
 // An unanswered catalog request carries the catalog code as its temporary kind.
 await assert.rejects(resolveInference(c,'scribe',connections),error=>error instanceof CatalogUnavailable&&safeFailure(error,'connection_catalog_failed',directory));
 mode='unavailable';await assert.rejects(resolveInference(c,'scribe',connections),error=>safeFailure(error,'connection_model_unavailable',directory));
 mode='unsupported';c.workloads.scribe.model='fictional-unsupported';await assert.rejects(resolveInference(c,'scribe',connections),error=>safeFailure(error,'connection_model_unsupported',directory));
});

test('a valid refreshed identity for a different account cannot replace saved credentials',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json'),before=readFileSync(path);
 const {publicKey,privateKey}=await generateKeyPair('RS256'),jwk={...await exportJWK(publicKey),kid:'fake-key'};
 const idToken=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'fake-key'}).setIssuer('https://auth.openai.com').setAudience('fake-client').setSubject('different-fake-person').setExpirationTime('5m').sign(privateKey);
 const urls:string[]=[];t.mock.method(globalThis,'fetch',async(input:any)=>{
  const url=String(input);urls.push(url);
  if(url.endsWith('/oauth/token'))return Response.json({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600,id_token:idToken});
  if(url.endsWith('/.well-known/openid-configuration'))return Response.json({issuer:'https://auth.openai.com',jwks_uri:'https://auth.openai.com/fake-jwks'});
  assert.equal(url,'https://auth.openai.com/fake-jwks');return Response.json({keys:[jwk]});
 });
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_auth_failed',directory));
 assert.equal(urls.length,3);assert.deepEqual(readFileSync(path),before);assert.equal(existsSync(join(directory,'auth.lock')),false);
});

test('refreshed permission loss retains rotated credentials but refuses their use and later access',async t=>{
 const {directory}=fixture(t),path=join(directory,'profile.json');let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({access_token:'FAKE-NEW-ACCESS',refresh_token:'FAKE-NEW-REFRESH',expires_in:3600,scope:'openid'});});
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_permission_missing',directory));
 const saved=JSON.parse(readFileSync(path,'utf8'));assert.equal(saved.refreshToken,'FAKE-NEW-REFRESH');assert.equal(saved.subject,'fake-person');assert.deepEqual(saved.scopes,['openid']);
 await assert.rejects(accessToken(directory),error=>safeFailure(error,'connection_permission_missing',directory));assert.equal(calls,1);assert.equal(existsSync(join(directory,'auth.lock')),false);
});
