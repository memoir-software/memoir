import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {row,digest} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {SemanticSearch} from '../src/semantic-search.ts';
import type {EmbeddingProvider,Embedding} from '../src/embeddings.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {setup,prepare,worker} from './helpers.ts';
import {workerTools} from '../src/runner.ts';
export function putPage(e:Engine,memoir:string,parent:string,id:string,title:string,body:string){
 e.store.put(row('page',id,memoir,{id,memoir,parent,title,name:title.toLowerCase().replaceAll(' ','-'),body,requires:[],links:[],revision:digest(title+body),updated:new Date().toISOString()}));
 return id;
}
/** Background indexing as the services run it, without its quiet delay. */
export async function index(e:Engine,memoir:string){const indexer=e.enableSearchIndexing({delayMs:0});indexer.changed(memoir,'all');await indexer.settled();}
function fake(e:Engine):EmbeddingProvider&{calls:string[]}{
 const calls:string[]=[];return {identity:'scripted-512',maxTokens:2048,dimensions:512,calls,close(){},async embed(text){
  assert.equal(e.store.inTransaction,false);calls.push(text);
  if(text.includes('OVERSIZE'))return {tokens:3000,oversized:true};
  const vector=Array(512).fill(0);vector[/borrow|lend/i.test(text)?0:1]=1;return {tokens:20,vector};
 }};
}
test('permission filtering precedes all model work; previews grant no reading or requirement credit',async()=>{
 const f=setup();try{
  const ordinary=f.e.createAccount(f.m.memoir,'Search participant'),s=f.e.contexts.open(ordinary.token,'search-participant');prepare(f.e,s.token,s.entry);
  const provider=fake(f.e);f.e.configureSearch(provider,':memory:');
  const page=putPage(f.e,f.m.memoir,f.m.index,'p_equipment','Lending','Tools may be lent to neighbours.\n\nDetails remain on the whole page.');
  // Stored identity syntax keeps navigation from adding the query to Index's embedding input.
  const parent=f.e.store.get(f.m.index)!;parent.data.links.push({target:page,door:false});parent.data.body+=`\n\n[[${page}]] supplies additional context.`;parent.data.revision=contentRevision(parent.data);f.e.store.put(parent);
  const secret={memoir:f.m.editor,index:f.e.memoir(f.m.editor).data.index};putPage(f.e,secret.memoir,secret.index,'p_secret','PRIVATE','PRIVATE borrowing secret.');
  await index(f.e,f.m.memoir);const indexed=provider.calls.length;
  await assert.rejects(f.e.findSemantic(s.token,secret.memoir,'borrow'),{code:'unavailable'});assert.equal(provider.calls.length,indexed);
  const credits=f.e.store.db.prepare('SELECT * FROM credits').all();
  const result=await f.e.findSemantic(s.token,f.m.memoir,'borrow');
  assert.equal(result.matches[0].id,page);assert.equal(result.matches[0].preview,'Tools may be lent to neighbours.');
  assert.equal(result.semantic.total,2);assert.ok(provider.calls.every(x=>!x.includes('PRIVATE')));
  assert.deepEqual(f.e.store.db.prepare('SELECT * FROM credits').all(),credits);assert.equal(f.e.read(s.token,page).status,'withheld');
  prepare(f.e,s.token,f.m.index);assert.equal(f.e.read(s.token,page).status,'delivered');
 }finally{f.e.close();}
});
test('unchanged scopes, changes, restart, oversized inputs and idle do not cause repeated embeddings',async()=>{
 const f=setup();let e=f.e;try{
  const provider=fake(e);const cache=join(f.dir,'cache.sqlite');e.configureSearch(provider,cache);
  await e.enableSearchIndexing({delayMs:0,catchUp:true}).settled();const indexer=e.enableSearchIndexing(),before=provider.calls.length;
  putPage(e,f.m.memoir,f.m.index,'p_topic','Lending','Neighbours lend tools.');
  putPage(e,f.m.memoir,f.m.index,'p_large','Oversize','OVERSIZE entire page.');
  await indexer.settled();assert.equal(provider.calls.length,before+2,'each changed page is embedded once, after its change');
  let result=await e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(result.semantic.oversized,1);assert.deepEqual(provider.calls.slice(before+2),['borrow']);
  const calls=provider.calls.length,writes=e.store.writes;
  await e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(provider.calls.length,calls);assert.equal(e.store.writes,writes);
  await new Promise(resolve=>setTimeout(resolve,30));await indexer.settled();assert.equal(provider.calls.length,calls);
  putPage(e,f.m.memoir,f.m.index,'p_topic','Gardening','Flowers grow in spring.');
  await indexer.settled();assert.equal(provider.calls.length,calls+1);
  await e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(provider.calls.length,calls+1,'find embeds no page');
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});const next=fake(e);e.configureSearch(next,cache);
  await e.enableSearchIndexing({delayMs:0,catchUp:true}).settled();assert.equal(next.calls.length,0,'restart catch-up skips unchanged pages');
  result=await e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(next.calls.length,1);assert.equal(next.calls[0],'borrow');assert.equal(result.semantic.oversized,1);
 }finally{e.close();}
});
test('revoked scope and changed pages are rechecked after asynchronous inference',async()=>{
 const f=setup();try{
  const other=f.m;
  let release:()=>void=()=>{};let started:()=>void=()=>{};const entered=new Promise<void>(r=>started=r);const gate=new Promise<void>(r=>release=r);
  const provider=fake(f.e),original=provider.embed;provider.embed=async text=>{started();await gate;return original(text);};f.e.configureSearch(provider,':memory:');
  const searching=f.e.findSemantic(f.s.token,other.memoir,'borrow');await entered;const replacement=f.e.replaceCredentialSecret(f.a.account,null);release();
  await assert.rejects(searching,{code:'unavailable'});const current=f.e.contexts.open(replacement.token,'current-search');prepare(f.e,current.token,current.entry);
  const p=f.e.store.get(f.m.index)!;let changed=false;
  provider.embed=async text=>{if(!changed){changed=true;p.data.body='The current changed narrative.';p.data.revision=digest(p.data.body);f.e.store.put(p);}return original(text);};
  const result=await f.e.findSemantic(current.token,f.m.memoir,'current');assert.match(result.coverage,/changed while searching/);assert.equal(result.matches[0].preview,p.data.body);
 }finally{f.e.close();}
});
test('find never embeds pages: missing coverage is explicit, indexed in background, and later searches see it',async()=>{
 const f=setup();try{
  const provider=fake(f.e);f.e.configureSearch(provider,':memory:');
  for(let i=0;i<20;i++)putPage(f.e,f.m.memoir,f.m.index,`p_${i}`,'Topic '+i,'Different lending page '+i);
  const first=await f.e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(first.semantic.indexed,0);assert.equal(first.semantic.missing,21);
  assert.match(first.coverage,/indexed in the background after they change/);assert.deepEqual(provider.calls,['borrow'],'only the query is embedded');
  // Without a long-running indexer nothing is dispatched later either.
  await new Promise(r=>setTimeout(r,20));assert.deepEqual(provider.calls,['borrow']);
  const indexer=f.e.enableSearchIndexing({delayMs:0});
  await f.e.findSemantic(f.s.token,f.m.memoir,'borrow');await indexer.settled();assert.equal(provider.calls.length,9,'a find reports at most eight missed pages to the indexer');
  for(let i=0;i<3;i++){await f.e.findSemantic(f.s.token,f.m.memoir,'borrow');await indexer.settled();}
  const third=await f.e.findSemantic(f.s.token,f.m.memoir,'borrow');assert.equal(third.semantic.missing,0);assert.equal(provider.calls.length,22);
  const raw=f.e.store.get('p_0')!;raw.state='retired';f.e.store.put(raw);
  assert.ok(!(await f.e.findSemantic(f.s.token,f.m.memoir,'borrow')).matches.some(x=>x.id==='p_0'));
 }finally{f.e.close();}
});
test('model failures and oversized queries leave honest word matches; corrupt vectors are rejected',async()=>{
 const f=setup();try{
  const provider=fake(f.e);provider.embed=async()=>{throw Error('PRIVATE FAILURE');};f.e.configureSearch(provider,':memory:');
  putPage(f.e,f.m.memoir,f.m.index,'p_topic','Borrow','Borrow safely.');
  let result=await f.e.findSemantic(f.s.token,f.m.memoir,'Borrow');assert.equal(result.semantic.status,'unavailable');assert.equal(result.matches[0].id,'p_topic');assert.ok(!JSON.stringify(result).includes('PRIVATE FAILURE'));
  const invalid=fake(f.e);invalid.embed=async()=>({tokens:1,vector:[NaN]});f.e.configureSearch(invalid,':memory:');
  result=await f.e.findSemantic(f.s.token,f.m.memoir,'Borrow');assert.equal(result.semantic.indexed,0);
  f.e.configureSearch(fake(f.e),':memory:');result=await f.e.findSemantic(f.s.token,f.m.memoir,'OVERSIZE');assert.equal(result.semantic.status,'query_oversized');
 }finally{f.e.close();}
});
test('ordinary production bridge uses the semantic path',async()=>{
 const f=setup();try{
  const p=fake(f.e);f.e.configureSearch(p,':memory:');putPage(f.e,f.m.memoir,f.m.index,'p_'+'1'.repeat(32),'Lending','Lend equipment.');await index(f.e,f.m.memoir);
  const bridge=new MemoryBridge(f.e,f.a.token),call=(name:string,args:any)=>bridge.callAsync(name,{memoir:'memoir',...args},'main',crypto.randomUUID());
  await call('read',{memoir:'system',page:'index'});await call('read',{memoir:'system',page:'external'});
  const result=JSON.parse((await call('find',{query:'borrow'})).content[0].text);assert.equal(result.matches[0].page,'lending');assert.equal(result.semantic.status,'complete');
 }finally{f.e.close();}
});
test('find returns five previews by default, with a nudge when more remain; limit and offset page through the rest (#534)',async()=>{
 const f=setup();try{
  f.e.configureSearch(fake(f.e),':memory:');
  for(let i=0;i<12;i++)putPage(f.e,f.m.memoir,f.m.index,`p_${String(i).padStart(32,'0')}`,'Lending '+i,'Lend equipment '+i+'.');
  const bridge=new MemoryBridge(f.e,f.a.token),key=()=>crypto.randomUUID();
  const call=async(args:any)=>JSON.parse((await bridge.callAsync('find',{memoir:'memoir',query:'lend',...args},'main',key())).content[0].text);
  await bridge.callAsync('read',{memoir:'system',page:'index'},'main',key());await bridge.callAsync('read',{memoir:'system',page:'external'},'main',key());
  await index(f.e,f.m.memoir);
  const first=await call({});assert.equal(first.semantic.missing,0);assert.equal(first.matches.length,5);assert.equal(first.nextOffset,5);assert.match(first.more,/offset 5/);
  const top=await call({limit:1});assert.equal(top.matches.length,1);assert.equal(top.matches[0].page,first.matches[0].page);assert.equal(top.nextOffset,1);
  const all=(await call({limit:20})).matches.length;assert.ok(all>=12);
  const rest=await call({limit:20,offset:5});assert.equal(rest.matches.length,all-5);assert.equal(rest.more,undefined);assert.equal(rest.nextOffset,null);
  assert.ok(!rest.matches.some((p:any)=>first.matches.some((q:any)=>q.page===p.page)));
  // The synchronous lexical path pages the same way.
  const lexical=JSON.parse(bridge.call('find',{memoir:'memoir',query:'lend',limit:2,offset:9},'main',key()).content[0].text);
  assert.equal(lexical.matches.length,2);assert.equal(lexical.nextOffset,11);
  for(const limit of [0,21])assert.equal((await bridge.callAsync('find',{memoir:'memoir',query:'lend',limit},'main',key())).isError,true);
 }finally{f.e.close();}
});
test('internal find pages through ranked previews with limit and offset, as external find does (#137)',async()=>{
 const f=setup();try{
  for(let i=0;i<25;i++)putPage(f.e,f.m.memoir,f.m.index,`p_${String(i).padStart(32,'0')}`,'Lending '+i,'Lend equipment '+i+'.');
  const tools=workerTools(f.e,worker(f.e,f.m.memoir).token),find=async(args:any)=>{
   const result=await tools.find(t=>t.name==='find')!.execute(crypto.randomUUID(),tools.find(t=>t.name==='find')!.prepareArguments!({memoir:'workshop',query:'lend',...args}));
   return JSON.parse((result.content[0] as any).text);
  };
  const first=await find({});assert.equal(first.returned,10);assert.equal(first.nextOffset,10);assert.match(first.more,/offset 10/);
  assert.deepEqual(first.matches[0].matchedTerms,['lend']);assert.equal(first.matches[0].matchedBy,'lexical');
  const rest=await find({offset:10,limit:20});assert.equal(rest.returned,first.totalMatches-10);assert.equal(rest.nextOffset,null);assert.equal(rest.more,undefined);
  assert.ok(!rest.matches.some((p:any)=>first.matches.some((q:any)=>q.page===p.page)));
  for(const limit of [0,21])await assert.rejects(find({limit}),/tool_arguments/);
 }finally{f.e.close();}
});
test('cache size and malformed provider output stay bounded',async()=>{
 const f=setup();const provider=fake(f.e),search=new SemanticSearch(provider,':memory:',2);try{
  const pages=[0,1,2].map(i=>{putPage(f.e,f.m.memoir,f.m.index,'p_'+i,'Page '+i,'Content '+i);return f.e.store.get('p_'+i)!.data;});
  await search.index(pages,()=>true);assert.equal((search as any).db.prepare('SELECT count(*) AS n FROM vectors').get().n,2);
 }finally{search.close();f.e.close();}
});

test('slow model returns bounded word fallback without continuing the scope in background',async()=>{
 const f=setup();let resolveInput:(value:Embedding)=>void=()=>{};let calls=0;
 const provider:EmbeddingProvider={identity:'delayed',maxTokens:2048,dimensions:512,close(){},embed:async()=>{calls++;return new Promise(resolve=>resolveInput=resolve);}};
 const search=new SemanticSearch(provider,':memory:',10000,20);
 try{
  const pages=[0,1].map(i=>{putPage(f.e,f.m.memoir,f.m.index,'p_delay_'+i,'Borrow '+i,'Borrow tools.');return f.e.store.get('p_delay_'+i)!.data;});
  const at=performance.now(),result=await search.find(pages,'Borrow');assert.ok(performance.now()-at<1000);
  assert.equal(result.semantic.status,'unavailable');assert.equal(result.matches.length,2);assert.equal(calls,1);
  const vector=Array(512).fill(0);vector[0]=1;resolveInput({tokens:10,vector});await new Promise(r=>setTimeout(r,10));assert.equal(calls,1);
 }finally{search.close();f.e.close();}
});

test('credential revocation during ordinary asynchronous search refuses the final response',async()=>{
 const f=setup();try{
  let release:(value:Embedding)=>void=()=>{};let entered:()=>void=()=>{};const started=new Promise<void>(r=>entered=r);
  const provider=fake(f.e),original=provider.embed;let delayed=false;
  provider.embed=async text=>{if(!delayed){delayed=true;entered();return new Promise(r=>release=r);}return original(text);};f.e.configureSearch(provider,':memory:');
  const b=new MemoryBridge(f.e,f.a.token),call=(name:string,args:any)=>b.callAsync(name,{memoir:'memoir',...args},'main',crypto.randomUUID());
  await call('read',{memoir:'system',page:'index'});await call('read',{memoir:'system',page:'external'});
  const search=call('find',{query:'borrow'});await started;
  const c=f.e.store.get(digest(f.a.token))!;c.state='revoked';f.e.store.put(c);
  release(await original('A fictional page.'));const result=await search;
  assert.equal(result.isError,true);assert.equal(JSON.parse(result.content[0].text).error,'unavailable');
 }finally{f.e.close();}
});
