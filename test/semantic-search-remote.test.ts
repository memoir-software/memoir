import {setup as nativeSetup} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {hostedClient,directClient} from './direct-client.ts';
import type {Embedding} from '../src/embeddings.ts';

test('slow search returns lexical fallback before remote timeout and leaves connection usable',async t=>{
 const {e,m}=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional deadline workshop'}),a=e.createAccount(m.memoir,'Alice');
 let release:(result:Embedding)=>void=()=>{};let entered:()=>void=()=>{};const started=new Promise<void>(r=>entered=r);let calls=0;
 e.configureSearch({identity:'deliberately-stalled',maxTokens:2048,dimensions:512,close(){},async embed(){calls++;entered();return new Promise(r=>release=r);}},':memory:');
 const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
 const remote=await hostedClient(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,a.token);
 // A second context of the same client: one context runs one call at a time.
 const other=directClient(remote.mcp.endpoint,remote.mcp.token);
 const call=async(name:string,args:any,client:{call:typeof remote.call}=remote)=>{args={memoir:'memoir',...args};const result=await client.call(name,args);return name==='read'&&!result.isError?{status:'delivered'}:JSON.parse(result.content[0].text.split('\n')[0]);};
 try{
  await remote.startup();await other.startup();for(const page of ['index','external'])await call('read',{memoir:'system',page});
  // The 3 s query deadline runs on a mocked clock; it must stay under the MCP client's 5 s call deadline.
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});let answered=false;
  const search=call('find',{query:'knowledge'}).finally(()=>answered=true);await started;
  const during=await call('status',{},other);assert.equal(during.memoir,'memoir');
  t.mock.timers.tick(2_999);assert.equal((await call('status',{},other)).memoir,'memoir');assert.equal(answered,false);
  t.mock.timers.tick(1);
  const result=await search;assert.equal(result.semantic.status,'unavailable');assert.equal(result.matches[0].page,'index');
  assert.equal(calls,1);
  assert.equal((await call('status',{})).memoir,'memoir');
 }finally{
  const vector=Array(512).fill(0);vector[0]=1;release({tokens:10,vector});await new Promise(r=>setImmediate(r));
  await remote.close();await new Promise<void>(r=>{server.close(()=>r());server.closeIdleConnections();});e.close();
 }
});
