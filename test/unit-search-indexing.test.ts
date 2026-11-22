import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,fenceUnitSource,unitHostDirectory} from '../src/unit.ts';
import {digest} from '../src/store.ts';
import {SemanticSearch,searchText} from '../src/semantic-search.ts';
import type {EmbeddingProvider} from '../src/embeddings.ts';
import {prepare} from './helpers.ts';

const embedding={tokens:3,vector:[1,0,0,0]};
function fixture(t:any){
  const root=mkdtempSync(join(tmpdir(),'memoir-unit-search-')),directory=join(root,'workshop');
  const f=createUnitEngine(directory,'Fictional workshop','create');let closed=false;
  const close=()=>{if(!closed){closed=true;f.engine.close();}};
  t.after(()=>{close();rmSync(root,{recursive:true,force:true});});
  return {...f,root,directory,close};
}
function page(f:ReturnType<typeof fixture>,title:string){
  const original=f.engine.store.get(f.unit.ordinary.root)!,id='p_'+crypto.randomUUID();
  const data={...original.data,id,title,name:title.toLowerCase(),parent:original.id,body:title+' fictional body.',links:[],requires:[],revision:digest(title)};
  f.engine.store.put({...original,id,parent:original.id,data});return data;
}
function provider(allowed:string[]):EmbeddingProvider&{calls:string[]}{
  const calls:string[]=[];return {identity:'fictional-unit-indexer',maxTokens:2048,dimensions:4,calls,
    supportsMemoir:memoir=>allowed.includes(memoir),async embed(text,assertAccess){assertAccess?.();calls.push(text);return embedding;},close(){}};
}
test('native catch-up indexes only explicitly enabled local scopes; ordinary readers cannot search editor memory',async t=>{
  const f=fixture(t),sibling=createUnitEngine(join(f.root,'sibling'),'Fictional offline sibling','sibling');sibling.engine.close();
  renameSync(join(f.root,'sibling'),join(f.root,'sibling-offline'));
  const p=provider([f.unit.memoir]);f.engine.configureSearch(p,':memory:');
  const indexer=f.engine.enableSearchIndexing({delayMs:0,catchUp:true});await indexer.settled();
  assert.deepEqual(p.calls,[searchText(f.engine.store.get(f.unit.ordinary.root)!.data)]);
  f.engine.enableSearchIndexing({catchUp:true});await indexer.settled();assert.equal(p.calls.length,1,'unchanged pages reuse their vectors');
  const reader=f.engine.createCredential(f.unit.memoir,'Fictional ordinary reader'),s=f.engine.contexts.open(reader.token,crypto.randomUUID());
  prepare(f.engine,s.token,s.entry);prepare(f.engine,s.token,f.unit.ordinary.root);
  await assert.rejects(f.engine.findSemantic(s.token,f.unit.editor.scope,'private'),{code:'unavailable'});
  assert.equal(p.calls.length,1,'private search refuses before query dispatch');
  assert.equal(existsSync(join(f.directory,'unit.sqlite.search.json')),false,'indexing creates no provider enrollment');
});
for(const stop of ['fence','missing-host'] as const)test(`native indexing dispatches no next page after ${stop}`,async t=>{
  const f=fixture(t),pages=[page(f,'First'),page(f,'Second')];
  let started!:()=>void,release!:()=>void;const waiting=new Promise<void>(r=>started=r),blocked=new Promise<void>(r=>release=r),calls:string[]=[];
  const p:EmbeddingProvider={identity:'fictional-in-flight',maxTokens:2048,dimensions:4,supportsMemoir:m=>m===f.unit.memoir,close(){},
    async embed(text,assertAccess){assertAccess?.();calls.push(text);started();await blocked;return embedding;}};
  f.engine.configureSearch(p,':memory:');const indexer=f.engine.enableSearchIndexing({delayMs:0});indexer.changed(f.unit.memoir,pages.map(p=>p.id));
  await waiting;
  if(stop==='fence')fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'fence'});
  else renameSync(unitHostDirectory(f.directory),join(f.root,'host-offline'));
  release();await indexer.settled();assert.deepEqual(calls,[searchText(pages[0])]);
  assert.equal(f.engine.store.list('incident').length,0);assert.equal(existsSync(join(f.directory,'memoir-unavailable.json')),false);
});
test('a queued embedding rechecks native placement immediately before provider dispatch',async t=>{
  const f=fixture(t),selected=page(f,'Queued');let queued!:()=>void,release!:()=>void;
  const waiting=new Promise<void>(r=>queued=r),blocked=new Promise<void>(r=>release=r),dispatched:string[]=[];
  const p:EmbeddingProvider={identity:'fictional-queued',maxTokens:2048,dimensions:4,close(){},
    async embed(text,assertAccess){queued();await blocked;assertAccess?.();dispatched.push(text);return embedding;}};
  f.engine.configureSearch(p,':memory:');const indexer=f.engine.enableSearchIndexing({delayMs:0});indexer.changed(f.unit.memoir,[selected.id]);
  await waiting;fenceUnitSource(f.directory,{memoir:f.unit.memoir,generation:1,operation:'queued-fence'});release();await indexer.settled();
  assert.deepEqual(dispatched,[]);assert.equal(f.engine.store.list('incident').length,0);
});
test('closing a native engine during an in-flight embedding prevents later dispatch and closed-cache writes',async t=>{
  const f=fixture(t),pages=[page(f,'First'),page(f,'Second')];let started!:()=>void,release!:()=>void,finished!:()=>void;
  const waiting=new Promise<void>(r=>started=r),blocked=new Promise<void>(r=>release=r),done=new Promise<void>(r=>finished=r),calls:string[]=[];
  const p:EmbeddingProvider={identity:'fictional-close',maxTokens:2048,dimensions:4,close(){},
    async embed(text,assertAccess){assertAccess?.();calls.push(text);started();await blocked;finished();return embedding;}};
  f.engine.configureSearch(p,':memory:');const indexer=f.engine.enableSearchIndexing({delayMs:0});indexer.changed(f.unit.memoir,pages.map(p=>p.id));
  await waiting;f.close();release();await done;await new Promise(r=>setImmediate(r));assert.deepEqual(calls,[searchText(pages[0])]);
});
test('background indexing repairs malformed saved cache values once, then reuses the valid vector',async t=>{
  const f=fixture(t),selected=f.engine.store.get(f.unit.ordinary.root)!.data;
  for(const damaged of ['{invalid',JSON.stringify({tokens:1,vector:[0,0,0,0]})]){
    const p=provider([f.unit.memoir]),search=new SemanticSearch(p,':memory:');
    try{
      (search as any).db.prepare('INSERT INTO vectors VALUES(?,?,?)').run(digest(p.identity+'\n'+searchText(selected)),damaged,1);
      const before=await search.find([selected],'query');assert.equal(before.semantic.missing,1);p.calls.length=0;
      assert.equal(await search.index([selected],()=>true),1);assert.deepEqual(p.calls,[searchText(selected)]);
      assert.equal((await search.find([selected],'query')).semantic.missing,0);
      assert.equal(await search.index([selected],()=>true),0);assert.equal(p.calls.length,1);
    }finally{search.close();}
  }
});
