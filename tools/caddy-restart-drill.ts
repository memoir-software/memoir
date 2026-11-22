/** Fictional loopback drill: node tools/caddy-restart-drill.ts /path/to/caddy.
 * No live Memoir, TLS issuance, credentials, service or firewall changes. */
import assert from 'node:assert/strict';
import {createServer,type Server} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
const binary=process.argv[2]??'caddy',root=mkdtempSync(join(tmpdir(),'memoir-caddy-'));
const listen=async(server:Server,port=0)=>{server.listen(port,'127.0.0.1');await once(server,'listening');return (server.address() as any).port as number;};
const close=async(server:Server)=>{if(!server.listening)return;await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});};
let mode='answer',effects=0;const bodies:string[]=[],peers:unknown[]=[],paths:unknown[]=[];
const upstream=createServer(async(req,res)=>{
  let body='';try{for await(const part of req)body+=part;}catch{return;}
  effects++;bodies.push(body);peers.push(req.headers['x-memoir-peer']);paths.push(req.url);
  if(mode==='drop'){req.socket.destroy();return;}
  res.writeHead(mode==='unavailable'?503:200,{'content-type':'application/json'});res.end('{"ok":true}');
});
const upstreamPort=await listen(upstream);await close(upstream);
const reserve=createServer(),proxyPort=await listen(reserve);await close(reserve);
const source=readFileSync(new URL('../deploy/Caddyfile',import.meta.url),'utf8');
// One fixture upstream stands in for both the MCP client and the server.
const config=source.replace('{\n','{\n\tadmin off\n').replace('memoir.example {',`http://127.0.0.1:${proxyPort} {`)
  .replaceAll('127.0.0.1:41003',`127.0.0.1:${upstreamPort}`).replaceAll('127.0.0.1:4339',`127.0.0.1:${upstreamPort}`);
writeFileSync(join(root,'Caddyfile'),config);
const child=spawn(binary,['run','--config',join(root,'Caddyfile'),'--adapter','caddyfile'],
  {env:{...process.env,XDG_DATA_HOME:root,XDG_CONFIG_HOME:root},stdio:['ignore','pipe','pipe']});
let logs='',spawnError:Error|undefined;
child.on('error',e=>{spawnError=e;});
for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-16_000);});
const url=`http://127.0.0.1:${proxyPort}`;
const payload=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{fiction:'☃'.repeat(20_000)}});
const post=(body=payload)=>fetch(url+'/v1/mcp',{method:'POST',body,headers:{'content-type':'application/json','x-memoir-peer':'192.0.2.99','x-forwarded-for':'192.0.2.98','idempotency-key':'fictional-do-not-retry'},signal:AbortSignal.timeout(55_000)});
try{
  let ready=false;
  for(let i=0;i<100;i++){
    if(spawnError)throw spawnError;
    if(child.exitCode!==null)throw Error('Caddy exited: '+logs);
    try{if((await fetch(url+'/')).status===404){ready=true;break;}}catch{}
    await pause(50);
  }
  assert.ok(ready,'Caddy did not become ready: '+logs);
  for(const path of ['/','/v1/commands','/v1/memory','/v1/mcp/','/m/workshop/','/m/workshop/v1/commands/','/m/other/v1/commands','/admin','/public/README.md','/icon.svg/','/favicon.jpg'])assert.equal((await fetch(url+path,{method:'POST'})).status,404,path);
  const started=Date.now(),pending=post();await pause(1000);await listen(upstream,upstreamPort);
  assert.equal((await pending).status,200);assert.ok(Date.now()-started>=1000);
  assert.equal(effects,1);assert.equal(bodies[0],payload);assert.equal(peers[0],'127.0.0.1');
  // A server's command surface reaches its reader at /v1/commands, with the
  // same peer header; the counts below concern /v1/mcp.
  const commands=await fetch(url+'/m/workshop/v1/commands',{method:'POST',body:'{"operation":"contract"}',headers:{'content-type':'application/json','x-memoir-peer':'192.0.2.99'}});
  assert.equal(commands.status,200);assert.equal(bodies.at(-1),'{"operation":"contract"}');assert.equal(peers.at(-1),'127.0.0.1');assert.equal(paths.at(-1),'/v1/commands');
  effects--;bodies.pop();peers.pop();
  // Only the five public image paths reach the MCP client; image bytes and
  // method handling are covered by its own tests.
  for(const path of ['/icon.svg','/icon.png','/favicon.png','/apple-touch-icon.png','/favicon.ico']){
    for(const method of ['GET','HEAD']){
      assert.equal((await fetch(url+path,{method})).status,200,path);
      effects--;bodies.pop();peers.pop();
    }
  }
  const boundary='x'.repeat(4*1024*1024);assert.equal((await post(boundary)).status,200);
  assert.equal(bodies[1],boundary);assert.equal(effects,2);
  assert.equal((await post(boundary+'x')).status,413);assert.equal(effects,2,'oversized body dispatched');
  mode='drop';assert.equal((await post()).status,502);assert.equal(effects,3,'sent POST was replayed');
  mode='unavailable';assert.equal((await post()).status,503);assert.equal(effects,4,'upstream error was replayed');
  await close(upstream);
  const outage=Date.now();assert.equal((await post()).status,502);
  const elapsed=Date.now()-outage;assert.ok(elapsed>=44_000&&elapsed<50_000,`unexpected outage hold ${elapsed}ms`);
  assert.equal(effects,4);
  console.log(JSON.stringify({ok:true,bodyBytes:Buffer.byteLength(payload),effects,outageHoldMs:elapsed,
    checked:['4MiB exact body and oversized rejection','path isolation','five public icon GET/HEAD paths proxied','/m/NAME/v1/commands rewritten to /v1/commands','spoofed peer overwritten','failed dial preserves POST body','sent POST never replayed','503 never replayed','45s outage bound']}));
}catch(error){console.error(logs);throw error;}
finally{await close(upstream);if(!spawnError&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}rmSync(root,{recursive:true,force:true});}
