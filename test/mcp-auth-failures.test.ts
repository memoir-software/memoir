import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {authPeer,createAuthFailures} from '../src/mcp-auth-failures.ts';
import {setup} from './helpers.ts';

test('failed tokens are limited per peer in a fixed window with bounded audit',()=>{
  let now=1;const events:object[]=[];
  const fail=createAuthFailures({now:()=>now,audit:e=>events.push(e)});
  for(let i=0;i<10;i++)assert.deepEqual(fail('192.0.2.1'),{status:401,retryAfter:0});
  assert.deepEqual(fail('192.0.2.1'),{status:429,retryAfter:60});
  assert.equal(fail('192.0.2.2').status,401);
  for(let i=0;i<5000;i++)fail(`peer-${i}`);
  assert.deepEqual(events,[{event:'mcp_auth_failure',peer:'192.0.2.1',limited:false}]);
  // Oldest peer was evicted; attacker-controlled memory does not grow forever.
  assert.equal(fail('192.0.2.1').status,401);
  now+=60_000;
  assert.deepEqual(fail('192.0.2.2'),{status:401,retryAfter:0});
  assert.equal(events.length,2);
});
test('expiry is fixed, not extended by failures, and retry seconds round up',()=>{
  let now=0;const fail=createAuthFailures({now:()=>now,audit:()=>{}});
  for(let i=0;i<11;i++)fail('peer');
  now=59_001;assert.deepEqual(fail('peer'),{status:429,retryAfter:1});
  now=60_000;assert.equal(fail('peer').status,401);
});
test('only a loopback peer can supply the sanitized Caddy header; XFF is ignored',()=>{
  const request=(remote:string,headers:Record<string,any>)=>({socket:{remoteAddress:remote},headers}) as any;
  assert.equal(authPeer(request('127.0.0.1',{'x-memoir-peer':'192.0.2.1','x-forwarded-for':'evil'})),'192.0.2.1');
  assert.equal(authPeer(request('::1',{'x-memoir-peer':'2001:db8::1'})),'2001:db8::1');
  for(const forwarded of ['evil','192.0.2.1, 192.0.2.2',['192.0.2.1']])
    assert.equal(authPeer(request('127.0.0.1',{'x-memoir-peer':forwarded})),'127.0.0.1');
  assert.equal(authPeer(request('192.0.2.2',{'x-memoir-peer':'192.0.2.1'})),'192.0.2.2');
  assert.equal(authPeer(request('127.0.0.1',{'x-forwarded-for':'192.0.2.1'})),'127.0.0.1');
});

test('/v1/commands throttles invalid tokens while a valid token on the same peer remains usable',async()=>{
  const {createMemoryService}=await import('../src/memory-service.ts');
  const {loadSystem}=await import('../src/system.ts');
  const {e,a}=setup(undefined,{systemPages:loadSystem()});
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const url=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const post=(credential:string)=>fetch(url,{method:'POST',signal:AbortSignal.timeout(60_000),headers:{authorization:`Bearer ${credential}`,'content-type':'application/json'},body:'{"operation":"contract"}'});
  try{
    for(let i=0;i<10;i++)assert.equal((await post('fictional-invalid')).status,401);
    const limited=await post('fictional-invalid');assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
    assert.equal((await post(a.token)).status,200);
  }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});e.close();}
});
