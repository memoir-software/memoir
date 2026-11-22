import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {OpenAIEmbeddings,countOpenAITokens,type OpenAISearchConfig} from '../src/openai-embeddings.ts';
import {createEmbeddings} from '../src/embeddings.ts';
import {warmSearch} from '../src/search-warm.ts';
import {setup} from './helpers.ts';
const config:OpenAISearchConfig={provider:'openai',model:'text-embedding-3-large',apiKeyCommand:[process.execPath,'-e','process.stdout.write("FAKE-TEST-CREDENTIAL")'],memoirs:['m_allowed']};
const vector=()=>{const v=Array(3072).fill(0);v[0]=1;return v;};
function transport(calls:{text:string;options:RequestInit}[],change?:(body:any)=>void):typeof fetch{
 return (async(url:unknown,options:RequestInit)=>{
  assert.equal(url,'https://api.openai.com/v1/embeddings');assert.equal(options.redirect,'error');
  const input=JSON.parse(String(options.body));calls.push({text:input.input,options});
  assert.equal(input.model,config.model);assert.equal(input.dimensions,3072);assert.equal(input.encoding_format,'float');
  const tokens=countOpenAITokens(input.input),body={model:config.model,data:[{index:0,embedding:vector()}],usage:{prompt_tokens:tokens,total_tokens:tokens}};
  change?.(body);return new Response(JSON.stringify(body));
 }) as typeof fetch;
}
test('complete English/French, literal special markers and exact 8192-token boundary use the full input',async()=>{
 const calls:{text:string;options:RequestInit}[]=[];const p=new OpenAIEmbeddings(config,transport(calls));
 try{
  assert.equal(countOpenAITokens('hello world'),2);assert.equal(countOpenAITokens('<|endoftext|>'),7);
  for(const text of [('A fictional workshop describes equipment loans and safe returns. ').repeat(170),('Une bibliothèque fictive prête des outils aux voisins et organise leur retour. ').repeat(140),' edge'.repeat(8192)]){
   const result=await p.embed(text);assert.equal(result.tokens,countOpenAITokens(text));assert.equal(result.vector?.length,3072);assert.equal(calls.at(-1)!.text,text);
  }
  assert.equal(calls.at(-1)!.text.length,40960);
  const result=await p.embed(' edge'.repeat(8193));assert.deepEqual(result,{tokens:8193,oversized:true});assert.equal(calls.length,3);
 }finally{p.close();}
});
test('oversized input is counted before any credential command or network call',async()=>{
 const p=new OpenAIEmbeddings({...config,apiKeyCommand:['/does/not/exist']},async()=>{throw Error('must not call');});
 try{assert.deepEqual(await p.embed(' edge'.repeat(8193)),{tokens:8193,oversized:true});await assert.rejects(p.embed('normal'),/^Error: search_unavailable$/);}finally{p.close();}
});
test('credential failure is sanitized, inherited API keys are ignored and HTTP failure is never retried',async()=>{
 const failing=new OpenAIEmbeddings({...config,apiKeyCommand:[process.execPath,'-e','process.stdout.write("PRIVATE-STDOUT");process.stderr.write("PRIVATE-STDERR");process.exit(1)']},async()=>{throw Error('must not call');});
 try{await assert.rejects(failing.embed('text'),e=>String(e)==='Error: search_unavailable');}finally{failing.close();}
 let calls=0;const p=new OpenAIEmbeddings(config,(async()=>{calls++;return new Response('PRIVATE-RESPONSE',{status:429});}) as typeof fetch);
 try{await assert.rejects(p.embed('text'),/^Error: search_unavailable$/);assert.equal(calls,1);}finally{p.close();}
 assert.throws(()=>createEmbeddings({...config,apiKeyCommand:undefined} as any),/^Error: search_configuration$/);
});
test('malformed model, vector, index and usage responses are refused without exposing bodies',async()=>{
 for(const mutate of [(b:any)=>b.model='wrong',(b:any)=>b.data[0].index=1,(b:any)=>b.data.push(b.data[0]),(b:any)=>b.data[0].embedding=[1],(b:any)=>b.data[0].embedding=Array(3072).fill(0),(b:any)=>b.data[0].embedding[0]='PRIVATE',(b:any)=>b.usage.prompt_tokens++, (b:any)=>b.usage.total_tokens++]){
  const p=new OpenAIEmbeddings(config,transport([],mutate));try{await assert.rejects(p.embed('text'),/^Error: search_unavailable$/);}finally{p.close();}
 }
});
test('vector identity changes for revision, not credential rotation or memoir selection',()=>{
 const p=new OpenAIEmbeddings(config),same=new OpenAIEmbeddings({...config,apiKeyCommand:['/new/helper'],memoirs:[]}),changed=new OpenAIEmbeddings({...config,revision:'new-version'});
 assert.equal(p.identity,same.identity);assert.notEqual(p.identity,changed.identity);assert.equal(p.supportsMemoir('m_allowed'),true);assert.equal(p.supportsMemoir('m_other'),false);
 p.close();same.close();changed.close();
});
test('unlisted memoir uses lexical search without tokenizing or sending text; warmer refuses it',async()=>{
 const f=setup();const calls:{text:string;options:RequestInit}[]=[];const p=new OpenAIEmbeddings(config,transport(calls));
 try{
  f.e.configureSearch(p);const result=await f.e.findSemantic(f.s.token,f.m.memoir,'fictional');assert.equal(result.semantic.status,'unavailable');assert.match(result.coverage,/not enabled/);assert.equal(calls.length,0);
  writeFileSync(f.path+'.search.json',JSON.stringify(config));await assert.rejects(warmSearch(f.path,f.m.memoir),/not enabled/);assert.equal(calls.length,0);
 }finally{f.e.close();}
});
test('production sidecar selects OpenAI and configured memoir before creating any request',async()=>{
 const f=setup();try{
  writeFileSync(f.path+'.search.json',JSON.stringify({...config,memoirs:[]}));
  const result=await f.e.findSemantic(f.s.token,f.m.memoir,'fictional');assert.match(result.coverage,/not enabled/);
 }finally{f.e.close();}
});
test('closing aborts active HTTP work and refuses queued requests',async()=>{
 let started!:()=>void;const entered=new Promise<void>(r=>started=r);let calls=0;
 const p=new OpenAIEmbeddings(config,(async(_url:unknown,options:RequestInit)=>{calls++;started();await new Promise((_,reject)=>options.signal!.addEventListener('abort',()=>reject(Error('PRIVATE'))));throw Error('unreachable');}) as typeof fetch);
 const active=p.embed('first');await entered;const queued=p.embed('second');p.close();
 await assert.rejects(active,/search_unavailable/);await assert.rejects(queued,/search_closed/);assert.equal(calls,1);
});
test('revocation while resolving credentials prevents dispatch and subsequent page/query sends',async()=>{
 const f=setup();let calls=0;
 try{
  const other=f.m;
  const p=new OpenAIEmbeddings({...config,memoirs:[other.memoir],apiKeyCommand:[process.execPath,'-e','setTimeout(()=>process.stdout.write("FAKE"),80)']},(async()=>{calls++;throw Error('must not dispatch');}) as typeof fetch);
  f.e.configureSearch(p);const searching=f.e.findSemantic(f.s.token,other.memoir,'fictional');
  await new Promise(r=>setTimeout(r,20));f.e.replaceCredentialSecret(f.a.account,null);
  await assert.rejects(searching,{code:'unavailable'});assert.equal(calls,0);
 }finally{f.e.close();}
});
test('search deadline during a slow helper prevents a late HTTP dispatch',async()=>{
 const {SemanticSearch}=await import('../src/semantic-search.ts');const f=setup();let calls=0;
 const p=new OpenAIEmbeddings({...config,apiKeyCommand:[process.execPath,'-e','setTimeout(()=>process.stdout.write("FAKE"),80)']},(async()=>{calls++;throw Error('must not dispatch');}) as typeof fetch);
 const search=new SemanticSearch(p,':memory:',10000,20);
 try{
  const result=await search.find([f.e.store.get(f.m.index)!.data],'fictional');assert.equal(result.semantic.status,'unavailable');
  await new Promise(r=>setTimeout(r,140));assert.equal(calls,0);
 }finally{search.close();f.e.close();}
});
test('ordinary credential/account revocation during helper wait stops disclosure, not only final delivery',async()=>{
 const {MemoryBridge}=await import('../src/memory-bridge.ts');const {digest}=await import('../src/store.ts');
 for(const revoked of ['credential','account']){const f=setup();let calls=0;
 try{
  const p=new OpenAIEmbeddings({...config,memoirs:[f.m.memoir],apiKeyCommand:[process.execPath,'-e','setTimeout(()=>process.stdout.write("FAKE"),80)']},(async()=>{calls++;throw Error('must not dispatch');}) as typeof fetch);
  f.e.configureSearch(p);const b=new MemoryBridge(f.e,f.a.token),call=(name:string,args:any)=>b.callAsync(name,{memoir:'memoir',...args},'main',crypto.randomUUID());
  await call('read',{memoir:'system',page:'index'});await call('read',{memoir:'system',page:'external'});
  const searching=call('find',{query:'fictional'});await new Promise(r=>setTimeout(r,20));
  const credential=f.e.store.get(digest(f.a.token))!;
  const c=revoked==='credential'?credential:f.e.store.get(credential.data.account)!;c.state='revoked';f.e.store.put(c);
  const result=await searching;assert.equal(result.isError,true);assert.equal(JSON.parse(result.content[0].text).error,'unavailable');assert.equal(calls,0);
 }finally{f.e.close();}}
});
