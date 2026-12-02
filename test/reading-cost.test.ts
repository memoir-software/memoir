/** What an outside assistant is told is still to deliver (Manual, Reading:
 * II.3). A withheld read and a find match say how much a read would still
 * deliver. Reading stays one page per call for every reader: no command
 * delivers a page together with its required pages. */
import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge,pageHeadroom} from '../src/memory-bridge.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {MemoirTool} from '../src/memoir-tool.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {createCommandApi,repeatableRead,type CommandRequest} from '../src/command-api.ts';
import {clientCallKey} from '../src/command-delivery.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirError,row} from '../src/store.ts';
import {proseLength,contentRevision} from '../src/pages.ts';
import {encodeJson,refsCell} from '../src/content.ts';
import {setup,worker,prepare,markdown} from './helpers.ts';

const key=()=>crypto.randomUUID();
const lead='The workshop preserves practical observations so volunteers can prepare a shared session from a common understanding. This record separates the purpose of the guidance from the specific details supplied below, allowing later readers to distinguish established instructions from a fictional example. Each contribution should keep its source and uncertainty intact while improving how the subject is explained. Related pages provide more detail when it helps a particular task; following those routes remains a choice, and the present page supplies the context needed to decide which detail is useful.';
/** Publish a page under its canonical parent, as one memory scribe would. */
function seed(e:Engine,memoir:string,index:string,title:string,body:string,parent=index) {
  const w=worker(e,memoir);prepare(e,w.token,parent);e.prepareEdit(w.token,parent);
  const page=e.draft(w.token,null,markdown(title,lead+'\n\n'+body),key()).page;
  e.draft(w.token,parent,markdown(e.page(parent).title,(e.page(parent).body.length<500?lead:e.page(parent).body)+`\n\n[[${title.toLowerCase()}]] explains ${title.toLowerCase()}.`),key());
  for(const target of [parent,page])e.prepareEdit(w.token,target);
  const r=e.review(w.token,`Save ${title}`,'Keep it discoverable.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
  return page;
}
/** Another writer revises a published page. */
function revise(e:Engine,memoir:string,page:string,from:string,to:string) {
  const w=worker(e,memoir);prepare(e,w.token,page);e.prepareEdit(w.token,page);
  e.draft(w.token,page,markdown(e.page(page).title,e.page(page).body.replace(from,to)),key());
  const r=e.review(w.token,'Revise','A detail was confirmed.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved.',key());
}
/** Index > Labels > Shipping, with the released teaching and a non-owner reader. */
function fixture(t:{after(fn:()=>void):void}) {
  const f=setup(undefined,{systemPages:loadSystem()}),{e,m}=f;t.after(()=>e.close());
  const labels=seed(e,m.memoir,m.index,'Labels','Labels explain the shipping marks.');
  const shipping=seed(e,m.memoir,m.index,'Shipping','Shipping uses the labelled crates.',labels);
  const reader=e.createAccount(m.memoir,'Fictional reader');
  const size=(page:string)=>proseLength(e.store.get(page)!.data.body);
  return {...f,labels,shipping,reader,size};
}
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n') as string;
const json=(r:any)=>JSON.parse(r.content[0].text);
const longId=/\b[mp]_[0-9a-f]{32}\b|sys_[a-z]/;
/** One outside context on the plain bridge, started without its index. */
function outside(e:Engine,token:string,context=key()) {
  const bridge=new MemoryBridge(e,token),call=(name:string,args:any={})=>bridge.call(name,name==='startup'?args:{memoir:'memoir',...args},context,key());
  assert.equal(call('startup',{indexes:false}).isError,undefined);
  return {bridge,call,context,find:async(args:any)=>json(await bridge.callAsync('find',{memoir:'memoir',...args},context,key()))};
}
/** Outside contexts only: the fixture's writers read these pages too. */
const outsideSessions=(e:Engine)=>new Set(e.store.list('session').filter(s=>s.data.role==='external').map(s=>s.id));
const credits=(e:Engine,pages:string[])=>pages.map(page=>e.store.db.prepare('SELECT session FROM credits WHERE page=?').all(page).filter(r=>outsideSessions(e).has(String(r.session))).length);
const reads=(e:Engine,page:string)=>e.store.list('page-day').filter(r=>r.parent===page).reduce((n,r)=>n+r.data.externalReads,0);
const delivered=(e:Engine,page:string)=>e.store.db.prepare("SELECT json_extract(data,'$.session') session FROM events WHERE type='page_delivered' AND json_extract(data,'$.page')=?").all(page).filter(r=>outsideSessions(e).has(String(r.session))).length;
/** What a delivery leaves for each page: credits, counted reads and delivery events. */
const counts=(e:Engine,pages:string[])=>({credits:credits(e,pages),reads:pages.map(page=>reads(e,page)),delivered:pages.map(page=>delivered(e,page))});
const none={credits:[0,0,0],reads:[0,0,0],delivered:[0,0,0]},once={credits:[1,1,1],reads:[1,1,1],delivered:[1,1,1]};

test('an outside withheld read keeps each missing page\'s size, the page it prepares and the total still to deliver',t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f,o=outside(e,f.reader.token);
  const withheld=json(o.call('read',{page:'shipping'}));
  assert.deepEqual(withheld,{status:'withheld',
    missing:[{memoir:'memoir',page:'index',proseCharacters:size(m.index),because:{relation:'parent',of:'labels'}},
      {memoir:'memoir',page:'labels',proseCharacters:size(labels),because:{relation:'parent',of:'shipping'}}],
    remainingDelivery:{pages:3,proseCharacters:size(m.index)+size(labels)+size(shipping)},
    nextRead:{operation:'read',arguments:{memoir:'memoir',page:'index'}}});
  assert.doesNotMatch(JSON.stringify(withheld),longId,'no internal ID and no ofTitle reach an outside result');
  assert.equal(JSON.stringify(withheld).includes('ofTitle'),false);
  assert.deepEqual(credits(e,[m.index,labels,shipping]),[0,0,0],'a withheld read delivers and credits nothing');
  // After one parent the list and the total shrink together.
  o.call('read',{page:'index'});
  const next=json(o.call('read',{page:'shipping'}));
  assert.deepEqual(next.missing,[{memoir:'memoir',page:'labels',proseCharacters:size(labels),because:{relation:'parent',of:'shipping'}}]);
  assert.deepEqual(next.remainingDelivery,{pages:2,proseCharacters:size(labels)+size(shipping)});
});

test('a withheld system page names the page that requires each missing one',t=>{
  const f=fixture(t),{e}=f,bridge=new MemoryBridge(e,f.reader.token),context=key();
  const withheld=json(bridge.call('read',{memoir:'system',page:'external'},context,key()));
  assert.equal(withheld.status,'withheld');
  const reasons=Object.fromEntries(withheld.missing.map((p:any)=>[p.page,p.because]));
  assert.deepEqual(reasons.save,{relation:'required',of:'external'});
  assert.deepEqual(reasons.disclosure,{relation:'required',of:'save'});
  for(const p of withheld.missing){assert.equal(p.memoir,'system');assert.equal(p.because.relation,'required');assert.ok(p.proseCharacters>0);}
  assert.equal(withheld.remainingDelivery.pages,withheld.missing.length+1);
  assert.doesNotMatch(JSON.stringify(withheld),longId);
});

test('workers keep their withheld result: sizes and a total, no reason, one page per read',async t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f;
  const w=worker(e,m.memoir),direct:any=e.read(w.token,shipping);
  assert.deepEqual(direct,{status:'withheld',missing:[{id:m.index,title:'Index',proseCharacters:size(m.index)},{id:labels,title:'Labels',proseCharacters:size(labels)}],
    nextRead:{operation:'read',arguments:{page:m.index}},remainingDelivery:{pages:3,proseCharacters:size(m.index)+size(labels)+size(shipping)}});
  const tools=workerTools(e,w.token,'report');
  assert.equal(tools.some(tool=>tool.name==='read_with_preparation'),false,'no worker tool delivers a chain');
  const out=JSON.parse(((await tools.find(tool=>tool.name==='read')!.execute(key(),{page:'shipping'} as any)).content[0] as {text:string}).text);
  assert.deepEqual(out.missing.map((p:any)=>Object.keys(p).sort()),[['page','proseCharacters','title'],['page','proseCharacters','title']]);
  const found=JSON.parse(((await tools.find(tool=>tool.name==='find')!.execute(key(),{query:'labelled crates'} as any)).content[0] as {text:string}).text);
  assert.ok(found.matches.length);assert.equal(JSON.stringify(found).includes('remainingDelivery'),false);
});

test('each outside find match says what a read of it would still deliver, as a withheld read of it reports',async t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f,o=outside(e,f.reader.token);
  const cost=async(page:string)=>(await o.find({query:'labels shipping crates marks',limit:20})).matches.find((p:any)=>p.page===page).remainingDelivery;
  for(const page of ['shipping','labels'])assert.deepEqual(await cost(page),json(o.call('read',{page})).remainingDelivery,page);
  assert.deepEqual(await cost('shipping'),{pages:3,proseCharacters:size(m.index)+size(labels)+size(shipping)});
  assert.deepEqual(await cost('index'),{pages:1,proseCharacters:size(m.index)},'nothing has to be read first');
  assert.deepEqual(credits(e,[m.index,labels,shipping]),[0,0,0],'a search credits nothing');
  o.call('read',{page:'index'});
  assert.deepEqual(await cost('shipping'),{pages:2,proseCharacters:size(labels)+size(shipping)});
  assert.deepEqual(await cost('shipping'),json(o.call('read',{page:'shipping'})).remainingDelivery);
  o.call('read',{page:'labels'});o.call('read',{page:'shipping'});
  assert.deepEqual(await cost('shipping'),{pages:1,proseCharacters:size(shipping)},'a page already read is still one page to deliver again');
  // The synchronous lexical find answers alike; a system match carries no total.
  const lexical=json(o.call('find',{query:'labelled crates'}));
  assert.deepEqual(lexical.matches.find((p:any)=>p.page==='shipping').remainingDelivery,{pages:1,proseCharacters:size(shipping)});
  const system=json(await o.bridge.callAsync('find',{memoir:'system',query:'preparation'},o.context,key()));
  assert.ok(system.matches.length);assert.equal(JSON.stringify(system).includes('remainingDelivery'),false);
});

test('a corrupt published parent edge among find matches omits that match\'s total and stops nothing',async t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f,o=outside(e,f.reader.token);
  // Labels no longer links its canonical child: Shipping's published path is corrupt.
  const parent=e.store.get(labels)!;parent.data.links=parent.data.links.filter((link:any)=>link.target!==shipping);e.store.put(parent);
  const halted=()=>e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get();
  for(const found of [await o.find({query:'labels shipping crates marks',limit:20}),json(o.call('find',{query:'labels shipping crates marks',limit:20}))]){
    const match=(page:string)=>found.matches.find((p:any)=>p.page===page);
    assert.ok(match('shipping'));assert.equal('remainingDelivery' in match('shipping'),false);
    assert.deepEqual(match('labels').remainingDelivery,{pages:2,proseCharacters:size(m.index)+size(labels)});
  }
  assert.equal(halted(),undefined,'a search records no integrity halt');assert.equal(e.store.list('incident').length,0);
  assert.equal(o.call('read',{page:'index'}).isError,undefined,'the instance still serves');
  // A read of the corrupt page still stops service, as before.
  assert.equal(o.call('read',{page:'shipping'}).isError,true);assert.ok(halted());
});

test('find in the owner\'s private editor memory counts that memory\'s own index, as its withheld read reports',async t=>{
  const f=fixture(t),{e,m}=f,editorIndex=e.store.get(m.editor)!.data.index;
  const alter=(id:string,change:any)=>{const p=e.store.get(id)!;Object.assign(p.data,change);p.data.revision=contentRevision(p.data);e.store.put(p);};
  const child='p_'+key().replaceAll('-',''),p:any={id:child,memoir:m.editor,parent:editorIndex,title:'Private reasoning',name:'private-reasoning',body:'Fictional private maintenance reasoning about kiln scheduling.',requires:[],links:[],revision:'',updated:'2026-11-30'};
  p.revision=contentRevision(p);e.store.put(row('page',child,m.editor,p));
  alter(editorIndex,{body:`Fictional editor context.\n\n[[${child}]]`,links:[{target:child,door:false}]});
  const bridge=new ConnectionBridge(e,{name:'memoir',credential:f.a.token}),context=key(),aux='memoir-editor-memory';
  const call=async(name:string,args:any={})=>bridge.callAsync(name,args,context,key());
  assert.equal((await call('startup',{indexes:false})).isError,undefined);
  const size=(page:string)=>proseLength(e.store.get(page)!.data.body);
  const found=json(await call('find',{memoir:aux,query:'kiln scheduling'})),match=found.matches.find((q:any)=>/private-reasoning$/.test(q.page));
  assert.deepEqual(match.remainingDelivery,{pages:2,proseCharacters:size(editorIndex)+size(child)});
  const withheld=json(await call('read',{memoir:aux,page:'private-reasoning'}));
  assert.deepEqual(withheld.remainingDelivery,match.remainingDelivery);
  assert.deepEqual(withheld.missing,[{memoir:aux,page:'index',proseCharacters:size(editorIndex),because:{relation:'parent',of:'private-reasoning'}}]);
  assert.deepEqual(credits(e,[editorIndex,child]),[0,0],'a withheld read credits nothing');
});

/** The command API and an in-process client in front of it, as a host uses them. */
function served(f:ReturnType<typeof fixture>,token=f.reader.token) {
  const api=createCommandApi(f.e),requests:CommandRequest[]=[];
  const backend:CommandBackend={contract:async()=>api.discover(token),command:async request=>{requests.push(JSON.parse(JSON.stringify(request)));return JSON.parse(JSON.stringify(await api.command(token,request)));}};
  return {api,requests,backend,client:new MemoirClient([{name:'memoir',backend}])};
}
const contextOf=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];

test('through the command API and client: sizes on a withheld read, and no command that delivers a chain',async t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f,s=served(f),{client}=s;
  const c=contextOf(await client.call({command:'startup',arguments:{indexes:false}}));
  const call=(command:string,args:any)=>client.call({command,context:c,arguments:{memoir:'memoir',...args}});
  for(const page of ['index','labels','shipping'])assert.equal((await call('read',{page})).isError,undefined);
  revise(e,m.memoir,labels,'shipping marks.','shipping marks and their colours.');
  const withheld=json(await call('read',{page:'shipping'}));
  assert.deepEqual(withheld,{status:'withheld',missing:[{memoir:'memoir',page:'labels',proseCharacters:size(labels),because:{relation:'parent',of:'shipping'},changed:true}],
    remainingDelivery:{pages:2,proseCharacters:size(labels)+size(shipping)},nextRead:{operation:'read',arguments:{memoir:'memoir',page:'labels'}}});
  const found=json(await call('find',{query:'labelled crates'}));
  assert.deepEqual(found.matches.find((p:any)=>p.page==='shipping').remainingDelivery,withheld.remainingDelivery);
  // Plain reads and searches retain no response.
  assert.equal(e.store.list('client-call').filter(r=>['read','find'].includes(r.data.command)).length,0);
  const refused=await call('read_with_preparation',{page:'shipping'});
  assert.equal(refused.isError,true);assert.equal(json(refused).error,'unknown_command');assert.equal(json(refused).commands.includes('read_with_preparation'),false);
  assert.deepEqual(counts(e,[labels,shipping]),{credits:[1,1],reads:[1,1],delivered:[1,1]},'the refusal read nothing: only the first reads count');
  for(const page of ['labels','shipping'])assert.equal((await call('read',{page})).isError,undefined);
});

/** One outside context on the command API itself, each request under its own ID. */
async function direct(e:Engine,token:string) {
  const api=createCommandApi(e);
  const started=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'start',input:{command:'startup',arguments:{indexes:false}},received:[]});
  const request=(requestId:string,acknowledge:string,command:string,page:string):CommandRequest=>
    ({contract:api.contract(),alias:'memoir',requestId,acknowledge,received:[],input:{command,context:started.context,arguments:{memoir:'memoir',page}}});
  return {request,send:(...args:Parameters<typeof request>)=>api.command(token,request(...args)),
    // A resend after a lost answer may reach a restarted server.
    resend:(...args:Parameters<typeof request>)=>createCommandApi(e).command(token,request(...args))};
}
/** A packet as a client receives it. */
const received=(value:any)=>JSON.parse(JSON.stringify(value));

test('a plain read that meets a corrupt published path stops service',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,d=await direct(e,f.reader.token);
  // Labels no longer links its canonical child: Shipping's published path is corrupt.
  const parent=e.store.get(labels)!;parent.data.links=parent.data.links.filter((link:any)=>link.target!==shipping);e.store.put(parent);
  const answer=(await d.send('corrupt','start','read','shipping')).result;
  const halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),held=halt&&JSON.parse(String(halt.value)),incidents=e.store.list('incident');
  assert.deepEqual(held&&{ownMemoir:held.memoir===m.memoir,incident:held.incident===incidents[0]?.id},{ownMemoir:true,incident:true});
  assert.deepEqual(incidents.map(r=>[r.memoir,r.actor,r.data.kind,r.data.scope,r.data.evidence]),[[m.memoir,'host','published-integrity','instance',{page:shipping,code:'canonical_parent_mismatch',target:labels}]]);
  assert.equal(e.store.list('message').filter(r=>r.id.startsWith('integrity-notice:')).length,1);
  assert.equal(Number(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='integrity_failure'").get()!.n),1);
  assert.deepEqual(counts(e,[m.index,labels,shipping]),none);
  assert.equal(answer.isError,true);assert.equal(json(answer).error,'memoir_unavailable');
  // The next read of a sound page is refused: service has stopped.
  await assert.rejects(d.send('next','start','read','index'),(error:any)=>error.code==='memoir_unavailable');
});
