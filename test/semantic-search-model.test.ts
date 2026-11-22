import {setup as nativeSetup} from './helpers.ts';
/** Real local-model acceptance. Explicit model directory prevents network/download surprises. */
import test from 'node:test';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import {warmSearch} from '../src/search-warm.ts';
import {spawnSync} from 'node:child_process';
import {LocalEmbeddings} from '../src/local-embeddings.ts';
import type {Embedding} from '../src/embeddings.ts';
import {row,digest} from '../src/store.ts';
import {setup,prepare} from './helpers.ts';
const directory=process.env.MEMOIR_TEST_MODEL;
test('actual quantized local model: paraphrases, whole long input, revisions, privacy, caching and idle unload',{skip:!directory},async()=>{
 const f=setup();const local=new LocalEmbeddings({provider:'local-jina-v2-small-en',modelDirectory:resolve(directory!)},250);
 const calls:{text:string;tokens:number;ms:number}[]=[];
 const provider={identity:local.identity,maxTokens:local.maxTokens,dimensions:local.dimensions,close:()=>local.close(),async embed(text:string){const at=performance.now();const result=await local.embed(text);calls.push({text,tokens:result.tokens,ms:performance.now()-at});return result;}};
 const page=(id:string,title:string,body:string,memoir=f.m.memoir,parent=f.m.index)=>f.e.store.put(row('page',id,memoir,{id,memoir,parent,title,name:title.toLowerCase(),body,requires:[],links:[],revision:digest(title+body),updated:new Date().toISOString()}));
 try{
  f.e.configureSearch(provider);const indexer=f.e.enableSearchIndexing({delayMs:0});
  page('p_lend','Equipment library','Members may check out drills, saws and sanders for use at home. Return each item clean within seven days.');
  page('p_food','Hospitality','Visitors who cannot digest milk sugar can choose oat drinks. Keep those drinks away from regular dairy products.');
  page('p_travel','Travel disruption','When an airline cancels a departure, ask the carrier to rebook you on its next available service. Retain the cancellation notice.');
  const foreign={memoir:f.m.editor,index:f.e.memoir(f.m.editor).data.index};page('p_private','SECRET','SECRET borrowing tools is private.',foreign.memoir,foreign.index);
  await indexer.settled();
  const checks:[string,string][]=[['borrow power tools','p_lend'],['lactose intolerance alternatives','p_food'],['flight called off replacement booking','p_travel']];
  for(const [query,id] of checks){const result=await f.e.findSemantic(f.s.token,f.m.memoir,query);console.log(JSON.stringify({query,top:result.matches.slice(0,3),coverage:result.semantic}));assert.equal(result.matches[0].id,id);assert.equal(result.semantic.status,'complete');}
  writeFileSync(f.path+'.search.json',JSON.stringify({provider:'local-jina-v2-small-en',modelDirectory:resolve(directory!)}));
  const durableBefore=f.e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n;
  const warmed=await warmSearch(f.path,f.m.memoir);assert.equal(warmed.indexed,4);
  assert.equal(f.e.store.db.prepare('SELECT count(*) AS n FROM events').get()!.n,durableBefore);
  const before=calls.length;await f.e.findSemantic(f.s.token,f.m.memoir,checks[0][0]);assert.equal(calls.length,before);
  // Host indexing covers every memoir the local provider serves; a reader's find still refuses another memoir before any model work.
  await assert.rejects(f.e.findSemantic(f.s.token,foreign.memoir,'borrow tools'),{code:'unavailable'});assert.equal(calls.length,before);
  assert.equal(f.e.read(f.s.token,'p_lend').status,'withheld');prepare(f.e,f.s.token,f.m.index);assert.equal(f.e.read(f.s.token,'p_lend').status,'delivered');
  page('p_lend','Astronomy','The telescope tracks distant galaxies. Stars form in clouds of gas and dust.');await indexer.settled();
  let changed=await f.e.findSemantic(f.s.token,f.m.memoir,'galactic observation');assert.equal(changed.matches[0].id,'p_lend');assert.equal(calls.length,before+2);
  // Put the distinguishing material beyond the 512-token window of common small models.
  const prefix='This workshop records maintenance activities and practical observations about daily work. '.repeat(70);
  page('p_long','Workshop handbook',prefix+'\n\nFor people unable to hear the alarm, install flashing warning lights and provide written emergency instructions.');await indexer.settled();
  changed=await f.e.findSemantic(f.s.token,f.m.memoir,'visual fire alerts for deaf visitors');
  const longCall=calls.find(x=>x.text.startsWith('Workshop handbook'))!;assert.ok(longCall.tokens>512&&longCall.tokens<2048);assert.equal(changed.matches[0].id,'p_long');
  const whole=await provider.embed('garden '.repeat(2046));assert.equal(whole.tokens,2048);assert.equal(whole.vector!.length,512);
  const tooLarge=await provider.embed('garden '.repeat(2047));assert.equal(tooLarge.tokens,2049);assert.equal(tooLarge.oversized,true);assert.equal(tooLarge.vector,undefined);
  const pid=(local as any).child.pid;const active=spawnSync('ps',['-p',String(pid),'-o','pid=,rss=,time='],{encoding:'utf8'}).stdout.trim();
  console.log(JSON.stringify({activeChild:active,driver:process.memoryUsage(),calls:calls.map(({text,...rest})=>({...rest,characters:text.length}))}));
  await new Promise(r=>setTimeout(r,400));assert.equal((local as any).child,undefined);
  const reload=await provider.embed('A new query after idle unload.');assert.equal(reload.vector!.length,512);
 }finally{f.e.close();}
});

test('actual local model through authenticated HTTP and automatic database-side configuration',{skip:!directory},async()=>{
 const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {Engine}=await import('../src/engine/core.ts');const {loadSystem}=await import('../src/system.ts');
 const {createMemoryService}=await import('../src/memory-service.ts');const {hostedClient}=await import('./direct-client.ts');
 
 const native=nativeSetup(undefined,{systemPages:loadSystem(),title:'Fictional equipment club'}),{e,m}=native,database=native.path,a=e.createAccount(m.memoir,'Alice');
 const body='Members may check out drills and sanders for use at home and return them within seven days.';
 e.store.put(row('page','p_equipment',m.memoir,{id:'p_equipment',memoir:m.memoir,parent:m.index,title:'Equipment library',name:'equipment-library',body,requires:[],links:[],revision:digest(body),updated:new Date().toISOString()}));
 writeFileSync(database+'.search.json',JSON.stringify({provider:'local-jina-v2-small-en',modelDirectory:resolve(directory!)}));
 const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
 const remote=await hostedClient(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,a.token);
 const call=async(name:string,args:any)=>{args={memoir:'memoir',...args};const result=await remote.call(name,args);return name==='read'&&!result.isError?{status:'delivered'}:JSON.parse(result.content[0].text.split('\n')[0]);};
 try{
  await remote.startup();for(const page of ['index','external'])await call('read',{memoir:'system',page});
  const found=await call('find',{query:'borrow power tools'});assert.equal(found.matches[0].page,'equipment-library');assert.equal(found.semantic.status,'complete');
  assert.equal((await call('read',{page:'equipment-library'})).status,'withheld');
  assert.equal((await call('find',{memoir:'unknown',query:'borrow tools'})).error,'memoir_unavailable');
  assert.equal((await call('status',{})).memoir,'memoir');
 }finally{await remote.close();await new Promise<void>(r=>{server.close(()=>r());server.closeIdleConnections();});e.close();}
});
