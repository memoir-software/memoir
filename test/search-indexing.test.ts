import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {putPage} from './semantic-search.test.ts';
import type {EmbeddingProvider} from '../src/embeddings.ts';
import {indexFailureQuietMs,missingHintLimit} from '../src/search-indexing.ts';
import {SemanticSearch} from '../src/semantic-search.ts';

function provider(allowed?:string[]):EmbeddingProvider&{calls:string[];fail:boolean}{
  const calls:string[]=[];
  const p={identity:'scripted-index',maxTokens:2048,dimensions:4,calls,fail:false,close(){},
    async embed(text:string){calls.push(text);if(p.fail)throw Error('provider down');return {tokens:3,vector:[1,0,0,0]};},
    ...(allowed?{supportsMemoir:(memoir:string)=>allowed.includes(memoir)}:{})};
  return p;
}
test('a page change is indexed after the quiet delay, coalescing rewrites into its current text',async()=>{
  const f=setup();try{
    const p=provider();f.e.configureSearch(p,':memory:');const indexer=f.e.enableSearchIndexing({delayMs:30});
    putPage(f.e,f.m.memoir,f.m.index,'p_draft','Draft','First wording.');
    putPage(f.e,f.m.memoir,f.m.index,'p_draft','Draft','Final wording.');
    await new Promise(r=>setTimeout(r,5));assert.equal(p.calls.length,0,'nothing runs before the quiet delay');
    await indexer.settled();assert.deepEqual(p.calls,['Draft\n\nFinal wording.']);
  }finally{f.e.close();}
});
test('indexing honours the provider allowlist and stops for retired memoirs and integrity halts',async()=>{
  const f=setup();try{
    const other={memoir:f.m.editor,index:f.e.memoir(f.m.editor).data.index};
    const p=provider([f.m.memoir]);f.e.configureSearch(p,':memory:');
    await f.e.enableSearchIndexing({delayMs:0,catchUp:true}).settled();
    assert.ok(p.calls.length>0);assert.ok(!p.calls.some(text=>text.includes('Not enabled')),'unlisted memoirs are never sent');
    const before=p.calls.length,indexer=f.e.enableSearchIndexing({delayMs:0});
    putPage(f.e,other.memoir,other.index,'p_other','Other','Never embedded.');await indexer.settled();assert.equal(p.calls.length,before);
    for(const key of ['integrity-halt','restore-hold']){
      f.e.store.db.prepare("INSERT INTO config(key,value) VALUES(?,'{}')").run(key);
      putPage(f.e,f.m.memoir,f.m.index,'p_'+key,'Held','Not while '+key+'.');await indexer.settled();assert.equal(p.calls.length,before,key);
      f.e.store.db.prepare("DELETE FROM config WHERE key=?").run(key);
    }
    f.e.store.put({id:'incident_fiction',kind:'incident',memoir:f.m.memoir,actor:'host',parent:'',state:'active',data:{kind:'fictional',scope:'memoir',availability:'unavailable',at:new Date().toISOString()}} as any);
    putPage(f.e,f.m.memoir,f.m.index,'p_incident','Incident','Not during an unavailable incident.');await indexer.settled();assert.equal(p.calls.length,before);
    const incident=f.e.store.get('incident_fiction')!;incident.state='resolved';f.e.store.put(incident);
    const memoir=f.e.store.get(f.m.memoir)!;memoir.state='retired';f.e.store.put(memoir);
    putPage(f.e,f.m.memoir,f.m.index,'p_retired','Retired','Not after retirement.');await indexer.settled();assert.equal(p.calls.length,before);
  }finally{f.e.close();}
});
test('a provider failure ends the pass; find hints wait out the quiet period while page changes still retry',async()=>{
  const f=setup();try{
    const p=provider();f.e.configureSearch(p,':memory:');const indexer=f.e.enableSearchIndexing({delayMs:0});
    const other={memoir:f.m.memoir,index:f.m.index};
    p.fail=true;putPage(f.e,f.m.memoir,f.m.index,'p_a','A','Alpha.');putPage(f.e,f.m.memoir,f.m.index,'p_b','B','Beta.');putPage(f.e,other.memoir,other.index,'p_c','C','Gamma.');
    await indexer.settled();assert.equal(p.calls.length,1,'the first failure ends the whole pass, all queued pages included, without retries');
    indexer.missing(f.m.memoir,['p_a','p_b']);await indexer.settled();assert.equal(p.calls.length,1,'find hints are quiet after a failure');
    p.fail=false;putPage(f.e,f.m.memoir,f.m.index,'p_a','A','Alpha again.');await indexer.settled();assert.equal(p.calls.length,2);
    assert.ok(indexFailureQuietMs>=60_000);
  }finally{f.e.close();}
});
test('engines that did not enable indexing never embed pages, and close stops pending work',async()=>{
  const f=setup();try{
    const p=provider();f.e.configureSearch(p,':memory:');
    putPage(f.e,f.m.memoir,f.m.index,'p_tool','Tool','Written by a short-lived tool.');
    await new Promise(r=>setTimeout(r,10));assert.equal(p.calls.length,0);
    const indexer=f.e.enableSearchIndexing({delayMs:50});putPage(f.e,f.m.memoir,f.m.index,'p_late','Late','Pending at close.');
    await new Promise(r=>setImmediate(r));indexer.close();await new Promise(r=>setTimeout(r,70));assert.equal(p.calls.length,0);
  }finally{f.e.close();}
});
test('find hints are capped; malformed page vectors are rejected; a waiting query goes before queued page work',async()=>{
  const f=setup();try{
    const p=provider();f.e.configureSearch(p,':memory:');const indexer=f.e.enableSearchIndexing({delayMs:0});
    for(let i=0;i<20;i++)f.e.store.put({id:'p_quiet_'+i,kind:'page',memoir:f.m.memoir,actor:'',parent:f.m.index,state:'active',
      data:{id:'p_quiet_'+i,memoir:f.m.memoir,parent:f.m.index,title:'Quiet '+i,name:'quiet-'+i,body:'Body '+i,requires:[],links:[],revision:'r'+i,updated:new Date().toISOString()}} as any);
    await indexer.settled();p.calls.length=0;// direct writes above were hinted; start from a clean count
    indexer.missing(f.m.memoir,Array.from({length:20},(_,i)=>'p_missing_'+i));await indexer.settled();assert.equal(p.calls.length,0,'absent ids are skipped');
    assert.equal(missingHintLimit,8);
    const bad:EmbeddingProvider={identity:'nan',maxTokens:2048,dimensions:4,close(){},async embed(){return {tokens:1,vector:[NaN,0,0,0]};}};
    const search=new SemanticSearch(bad,':memory:');try{
      await assert.rejects(search.index([f.e.store.get(f.m.index)!.data],()=>true),/invalid_embedding/);
      assert.equal((search as any).db.prepare('SELECT count(*) AS n FROM vectors').get().n,0);
    }finally{search.close();}
    let releaseQuery:()=>void=()=>{};const order:string[]=[];
    const slow:EmbeddingProvider={identity:'ordered',maxTokens:2048,dimensions:4,close(){},async embed(text){
      order.push(text);if(text==='the query')await new Promise<void>(r=>releaseQuery=r);return {tokens:1,vector:[1,0,0,0]};}};
    const ordered=new SemanticSearch(slow,':memory:',10000,1000);try{
      const pages=[0,1].map(i=>({...f.e.store.get(f.m.index)!.data,id:'p_o'+i,title:'Ordered '+i}));
      const searching=ordered.find(pages,'the query');await new Promise(r=>setImmediate(r));
      const indexing=ordered.index(pages,()=>true);await new Promise(r=>setTimeout(r,10));
      assert.deepEqual(order,['the query'],'no page is dispatched while the query waits');
      releaseQuery();await searching;await indexing;assert.equal(order.length,3);
    }finally{ordered.close();}
  }finally{f.e.close();}
});
