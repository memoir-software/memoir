import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {setupUnit,prepare} from './native-helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {row,id,digest} from '../src/store.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {commandsClient} from './direct-client.ts';


function fixture(){
  const native=setupUnit(undefined,{title:'Fictional workshop',systemPages:loadSystem()}),{e,m,unit}=native,dir=native.root,database=native.path,a={account:native.owner.credential,token:native.owner.token};
  // A pre-restriction batch keeps ordinary visibility of its admitted evidence
  // while the account can read its own report and independently visible work.
  prepare(e,native.s.token,m.index);
  const sender=e.session(native.s.token),source=e.admitSource(m.memoir,sender.actor,'Supplier deadline é 日本語','COMPLETE SOURCE BODY');
  const batch=e.batches.create(sender,m.memoir,'report',[{item:1,kind:'report',text:'Retained work',pages:[]}],[source]);
  const report=e.tasks.launchBatch(batch,'launch').task;
  const worker=e.tasks.start(report,'start','start');prepare(e,worker.token,worker.entry);for(const page of worker.required)prepare(e,worker.token,page);
  e.batches.read(worker.token);e.batches.confirm(worker.token,{item:1,result:'unchanged',reason:'The fixture retains the report as evidence without a publication.'},'confirm');
  e.tasks.finish(worker.token,'success','Handled the report.','finish');
  const task=fixtureScribe(e,m.memoir,{assignment:'Independent public assignment.'}).task;
  const independent=e.tasks.start(task,'independent','independent-start');
  for(const page of [independent.entry,...independent.required])prepare(e,independent.token,page);
  e.tasks.finish(independent.token,'success','COMPLETE EVENT BODY','independent-finish');
  const privateUnit=setupUnit(undefined,{title:'PRIVATE MEMORY'}),privateMemory=privateUnit.m;privateUnit.e.close();
  const connected={memoir:m.memoir,index:id('p')};
  e.store.put(row('page',connected.index,m.memoir,{...e.store.get(m.index)!.data,id:connected.index,parent:m.index,title:'Guidance',name:'guidance',body:'Shared guidance.',links:[],requires:[]}));
  e.store.put(row('revision',id('rev'),m.memoir,{page:e.page(connected.index),reason:'fictional-guidance'},'',connected.index));
  const p=e.store.get(m.index)!;
  e.store.transaction(()=>{
    p.data.body='Read [[guidance]] and [[private]].\n\nThe deadline is 17:00.[^1]\n\n[^1]: '+source;
    p.data.links=[{target:connected.index,door:false},{target:privateMemory.index,door:true}];
    e.store.put(p);e.store.put(row('revision',id('rev'),m.memoir,{page:p.data,reason:'fictional-current'},'',p.id));
  });
  return {e,m,a,unit,connected,privateMemory,source,task,report,batch,dir,database};
}

test('current pages are audience filtered and preserve exact page bodies without AI credit or evidence materialization',()=>{
  const f=fixture();try{
    const before={credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),writes:f.e.store.writes};
    const get=f.e.store.get.bind(f.e.store),list=f.e.store.list.bind(f.e.store);
    f.e.store.get=((key:string)=>{const r=get(key);assert.ok(!r||!['source','report-source','task','revision','publication'].includes(r.kind),'no full evidence record read');return r;}) as typeof f.e.store.get;
    f.e.store.list=((kind:string,filters:any)=>{assert.ok(['page','grant','incident'].includes(kind),'only current pages, grants and active availability metadata are listed');if(kind==='page'||kind==='incident')assert.equal(filters.state,'active');return list(kind,filters);}) as typeof f.e.store.list;
    const out=f.e.currentPagesForAccount(f.a.token),raw=JSON.stringify(out);
    f.e.store.get=get;f.e.store.list=list;
    assert.equal(out.pages.length,2);assert.equal(out.pages.find(p=>p.id===f.m.index)!.body,get(f.m.index)!.data.body);
    assert.equal(out.sources[0].data.description,'Supplier deadline é 日本語');
    assert.equal(out.pages.find(p=>p.id===f.connected.index)!.title,'Guidance');assert.equal(out.destinations[f.connected.index],undefined,'local bodies need no separate destination label');
    assert.ok(!Object.hasOwn(out.destinations,f.privateMemory.index));
    assert.doesNotMatch(raw,/PRIVATE MEMORY|COMPLETE SOURCE BODY|COMPLETE EVENT BODY|Retained work/);
    assert.deepEqual({credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:list('session'),writes:f.e.store.writes},before);
    for(const denied of ['unknown',f.privateMemory.memoir])assert.throws(()=>f.e.currentPagesForAccount(f.a.token,denied),/unavailable/);
    {const guide=f.e.store.get(f.connected.index)!;guide.state='retired';f.e.store.put(guide);f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:guide.data,reason:'fictional-retirement',retired:true},'',guide.id));}
    assert.equal(f.e.currentPagesForAccount(f.a.token).destinations[f.connected.index].title,'Guidance','retired local identity keeps its link label without a current body');
    const full=f.e.exportForAccount(f.a.token);assert.equal(full.sources.find(source=>source.id===f.source)!.data.content,'COMPLETE SOURCE BODY');
    assert.deepEqual(full.tasks.filter(task=>task.id===f.task).map(task=>({id:task.id,role:task.role,state:task.state,completion:task.completion})),[{id:f.task,role:'report',state:'finished',completion:'COMPLETE EVENT BODY'}]);
    assert.equal(full.tasks.find(task=>task.id===f.report)?.restrictedIntake,true);
    assert.equal(full.requests[0].id,f.batch);assert.equal(full.requests[0].data.items[0].text,'Retained work');
    assert.deepEqual(full.events.filter(event=>event.subject===f.task&&event.type==='completed').map(event=>event.data),[{outcome:'success',completion:'COMPLETE EVENT BODY'}]);
    const c=get(digest(f.a.token))!;c.state='revoked';f.e.store.put(c);
    assert.throws(()=>f.e.currentPagesForAccount(f.a.token),/unavailable/);
  }finally{f.e.close();}
});

test('local labels match complete-export visibility despite unavailable optional recommendations',()=>{
  const f=fixture();try{
    const retiredLocal=id('p');
    f.e.store.transaction(()=>{
      const index=f.e.store.get(f.m.index)!;
      const retired={...index.data,id:retiredLocal,title:'Retained local label',parent:f.m.index,links:[],requires:[],body:'Retired fictional text'};
      f.e.store.put(row('page',retiredLocal,f.m.memoir,retired,'','','retired'));
      f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:retired,reason:'fictional-retirement',retired:true},'',retiredLocal));
      index.data.links.push({target:retiredLocal,door:true});f.e.store.put(index);
      f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:index.data,reason:'fictional-local-retired-link'},'',index.id));
      const foreign=f.e.store.get(f.connected.index)!;
      foreign.data.requires=[f.privateMemory.index];f.e.store.put(foreign);
      f.e.store.put(row('revision',id('rev'),f.connected.memoir,{page:foreign.data,reason:'fictional-unavailable-preparation'},'',foreign.id));
    });
    const compare=()=>{
      const full=f.e.exportForAccount(f.a.token),current=f.e.currentPagesForAccount(f.a.token);
      const index=full.navigation.views.find(v=>full.navigation.current.includes(v.key)&&v.page.id===f.m.index)!;
      for(const target of [f.connected.index,f.privateMemory.index,retiredLocal]){
        const view=full.navigation.views.find(v=>v.key===index.routes[target]);
        const local=current.pages.find(p=>p.id===target),label=local?{title:local.title,memoirName:current.memoir.name}:current.destinations[target];
        assert.deepEqual(label,view?{title:view.page.title,memoirName:view.memoirName}:undefined);
      }
      assert.doesNotMatch(JSON.stringify(current),/PRIVATE MEMORY/);
    };
    compare();
    f.e.store.transaction(()=>{
      const foreign=f.e.store.get(f.connected.index)!;foreign.state='retired';f.e.store.put(foreign);
      f.e.store.put(row('revision',id('rev'),f.connected.memoir,{page:foreign.data,reason:'fictional-retirement',retired:true},'',foreign.id));
    });
    compare();{const guide=f.e.store.get(f.connected.index)!;guide.state='retired';f.e.store.put(guide);f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:guide.data,reason:'fictional-retirement',retired:true},'',guide.id));}compare();
  }finally{f.e.close();}
});

test('current-page output and record reads do not grow with uncited evidence and old revisions',()=>{
  const f=fixture();try{
    const expected=f.e.currentPagesForAccount(f.a.token),reads=f.e.store.reads;
    f.e.currentPagesForAccount(f.a.token);const work=f.e.store.reads-reads;
    const text='fictional retained evidence '.repeat(2500);
    f.e.store.transaction(()=>{
      for(let n=0;n<160;n++){
        f.e.store.put(row('source',id('s'),f.m.memoir,{description:'Uncited',content:text}));
        f.e.store.put(row('revision',id('rev'),f.m.memoir,{page:{...expected.pages[0],body:text},reason:'fictional-old'},'',f.m.index));
        f.e.store.event(f.m.memoir,f.a.account,'memoir','unrelated','recorded-work',{content:text},'fictional');
      }
    });
    const start=f.e.store.reads,out=f.e.currentPagesForAccount(f.a.token);
    assert.deepEqual({...out,contentRevision:expected.contentRevision},expected);
    assert.equal(f.e.store.reads-start,work);
  }finally{f.e.close();}
});

test('snapshot remains coherent when another WAL connection publishes and retires a local page during inspection',()=>{
  const f=fixture(),writer=new Engine(f.database,undefined,{unit:f.unit});try{
    const before=f.e.currentPagesForAccount(f.a.token),get=f.e.store.get.bind(f.e.store);let changed=false;
    f.e.store.get=((key:string)=>{
      const record=get(key);
      if(key===f.m.memoir&&!changed){changed=true;writer.store.transaction(()=>{
        const p=writer.store.get(f.m.index)!;p.data.body='Later current page';writer.store.put(p);
        const guide=writer.store.get(f.connected.index)!;guide.state='retired';writer.store.put(guide);writer.store.put(row('revision',id('rev'),f.m.memoir,{page:guide.data,reason:'fictional-retirement',retired:true},'',guide.id));
      });}
      return record;
    }) as typeof f.e.store.get;
    assert.deepEqual(f.e.currentPagesForAccount(f.a.token),before);
    f.e.store.get=get;
    const after=f.e.currentPagesForAccount(f.a.token);assert.equal(after.pages.find(p=>p.id===f.m.index)!.body,'Later current page');
    assert.equal(after.pages.some(p=>p.id===f.connected.index),false);assert.equal(after.destinations[f.connected.index].title,'Guidance');
  }finally{writer.close();f.e.close();}
});

test('the stateless authenticated current_pages operation needs no bridge connection slots',async()=>{
  const f=fixture(),server=createMemoryService(f.e,{});server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,ui=commandsClient(endpoint,f.a.token);
    const pages=(args:Record<string,unknown>={})=>ui.post({operation:'current_pages',...args});
    const before={credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()};
    const copy=await pages({memoir:f.m.memoir});assert.equal(copy.status,200);
    assert.deepEqual((await copy.json() as any).result,JSON.parse(JSON.stringify(f.e.currentPagesForAccount(f.a.token))));
    assert.deepEqual({credits:f.e.store.db.prepare('SELECT * FROM credits').all(),sessions:f.e.store.list('session'),events:f.e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()},before);
    assert.equal((await ui.post({operation:'initialize'})).status,400);
    for(const target of [f.privateMemory.memoir,'unknown'])assert.equal((await pages({memoir:target})).status,403);
    assert.equal((await pages({memoir:f.m.editor})).status,200);
    assert.equal((await pages({memoir:'system'})).status,200);
    const directory=(await ui.command('memoirs',{ids:true})).json;assert.equal(directory.format,'memoir-catalog-1');assert.ok(directory.items.some((m:any)=>m.id===f.m.editor));
    for(const args of [{database:'private'},{memoir:1},{connection:'invented'},{params:{}}])assert.equal((await pages(args)).status,400,JSON.stringify(args));
    assert.equal((await ui.post({operation:'backupInstance'})).status,400);
    const c=f.e.store.get(digest(f.a.token))!;c.state='revoked';f.e.store.put(c);
    assert.equal((await pages()).status,401);
  }finally{server.close();server.closeAllConnections();await once(server,'close');f.e.close();}
});
