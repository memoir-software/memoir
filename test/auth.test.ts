import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,statSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attempt,validateCallback,writeProtected } from '../src/chatgpt-auth.ts';
test('OAuth uses fresh state, nonce and S256 and saves an issued client, not the registration placeholder',()=>{
 const a=attempt({host:'urn:uuid:fixture',client:'dynamic_agent_client'},'http://127.0.0.1:1234/auth/callback');
 const b=attempt(a.registration,a.redirect);assert.notEqual(a.state,b.state);assert.notEqual(a.nonce,b.nonce);
 const url=new URL(a.url);assert.equal(url.origin,'https://auth.openai.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('agent_name_hint'),'Memoir');
 const callback=new URL(a.redirect);callback.searchParams.set('state',a.state);callback.searchParams.set('code','fictional-code');
 assert.throws(()=>validateCallback(a,callback),/issued client/);callback.searchParams.set('client_id','oaiapp_fixture');assert.equal(validateCallback(a,callback).client,'oaiapp_fixture');
 callback.searchParams.set('state',b.state);assert.throws(()=>validateCallback(a,callback),/state mismatch/);
});
test('returning registration cannot be silently replaced and declined consent is not exchanged',()=>{
 const a=attempt({host:'urn:uuid:fixture',client:'oaiapp_saved'},'http://127.0.0.1:1234/auth/callback');const url=new URL(a.redirect);url.searchParams.set('state',a.state);url.searchParams.set('code','fictional');url.searchParams.set('client_id','oaiapp_other');
 assert.throws(()=>validateCallback(a,url),/registration mismatch/);url.searchParams.delete('client_id');url.searchParams.set('error','access_denied');assert.throws(()=>validateCallback(a,url),/declined/);
});
test('credential writes are atomic replacement with owner-only permissions',()=>{
 const directory=mkdtempSync(join(tmpdir(),'memoir-auth-test-'));const path=join(directory,'profile.json');writeProtected(path,{token:'fictional-first'});writeProtected(path,{token:'fictional-second'});
 assert.equal(statSync(path).mode&0o777,0o600);assert.equal(JSON.parse(readFileSync(path,'utf8')).token,'fictional-second');
});

import {listModels} from '../src/chatgpt-auth.ts';
import {CatalogUnavailable,ConnectionError} from '../src/connection-error.ts';
import {rmSync} from 'node:fs';
function catalogFixture(t:any){
 const directory=mkdtempSync(join(tmpdir(),'memoir-catalog-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeProtected(join(directory,'profile.json'),{scopes:['chatgpt.tokens.use.direct'],expires:Date.now()+3600000,accessToken:'fictional'});
 return directory;
}
test('catalog coalesces four failed requests and preserves safe Retry-After without retaining response or credentials',async t=>{
 const directory=catalogFixture(t);let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;await new Promise(r=>setImmediate(r));return new Response('<html>Cloudflare temporary error</html>',{status:520,headers:{'retry-after':'60'}});});
 const results=await Promise.allSettled(Array.from({length:4},()=>listModels(directory)));
 assert.equal(calls,1);
 for(const result of results){assert.equal(result.status,'rejected');if(result.status==='rejected'){
  assert.ok(result.reason instanceof CatalogUnavailable);assert.equal(result.reason.status,520);assert.equal(result.reason.retryAfterMs,60000);assert.doesNotMatch(JSON.stringify(result.reason),/fictional|Cloudflare/);
 }}
 await assert.rejects(listModels(directory),CatalogUnavailable);assert.equal(calls,2,'settled catalogs are not cached');
});
test('catalog classification keeps identity, quota, malformed success and unknown transport fatal',async t=>{
 const directory=catalogFixture(t);
 for(const [status,body] of [[401,'expired'],[403,'denied'],[429,'insufficient_quota'],[503,'Invalid authentication credentials'],[400,'bad request'],[200,'not json'],[200,'{}']] as const){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status}));
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof ConnectionError&&!(e instanceof CatalogUnavailable));mock.mock.restore();
 }
 for(const error of [new Error('unknown'),Object.assign(new Error('stop'),{name:'AbortError'})]){
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw error;});await assert.rejects(listModels(directory),(e:unknown)=>e instanceof ConnectionError&&!(e instanceof CatalogUnavailable));mock.mock.restore();
 }
 const mock=t.mock.method(globalThis,'fetch',async()=>{throw Object.assign(new Error('fictional'),{cause:{code:'ECONNRESET'}});});
 await assert.rejects(listModels(directory),CatalogUnavailable);mock.mock.restore();
 for(const header of ['nonsense','9999999999999999999999999999999999999999999']){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:503,headers:{'retry-after':header}}));
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof CatalogUnavailable&&e.retryAfterMs>=0&&e.retryAfterMs<=300000);mock.mock.restore();
 }
});
test('catalog body disconnect retries only a successful or transient status, explicit authorization refusal remains fatal',async t=>{
 const directory=catalogFixture(t);
 for(const status of [200,503,401]){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({start(c){c.error(Object.assign(new Error('fictional body reset'),{cause:{code:'ECONNRESET'}}));}}),{status}));
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof ConnectionError&&((e instanceof CatalogUnavailable)===(status!==401)));mock.mock.restore();
 }
 for(const body of ['You are not authorized to access this model','You are not permitted to access this resource']){
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(body,{status:503}));
  await assert.rejects(listModels(directory),(e:unknown)=>e instanceof ConnectionError&&!(e instanceof CatalogUnavailable));mock.mock.restore();
 }
});

test('authenticated catalog retains only valid ordinary capacity, never the experimental maximum',async t=>{
 const directory=catalogFixture(t);
 const values=[500000,272000,100000,undefined,null,0,-1,1.5,'500000',Number.MAX_SAFE_INTEGER+1];
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({models:[
  ...values.map((context_window,i)=>({slug:`fixture-${i}`,display_name:'Fictional model',visibility:'list',context_window,max_context_window:872000})),
  {slug:'hidden',display_name:'Hidden',visibility:'hide',context_window:500000},null,
 ]})));
 const catalog=await listModels(directory);
 assert.equal(catalog.length,values.length);
 assert.deepEqual(catalog.map(m=>m.contextWindow),[500000,272000,100000,...Array(7).fill(undefined)]);
 assert.ok(catalog.every(m=>!('max_context_window' in m)));
});
