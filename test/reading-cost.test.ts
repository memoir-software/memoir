/** What a read costs an outside assistant, and a page with its required
 * pages in one result when the assistant asks for that (Manual, Reading:
 * II.3). A withheld read and a find match say how much is still to deliver;
 * read_with_preparation delivers it in one protected call. Workers and plain
 * read keep one page per call. */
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
const tooLarge='These pages together are too large for one result, so none was delivered; read them one at a time.';
/** A retained page larger than one result leaves room for. */
function oversize(e:Engine,page:string) {
  const p=e.store.get(page)!;p.data.body+='\n\n'+'Fictional retained detail. '.repeat(8000);p.data.revision=contentRevision(p.data);e.store.put(p);
  assert.ok(proseLength(p.data.body)>pageHeadroom-8192);
}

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
  assert.equal(tools.some(tool=>tool.name==='read_with_preparation'),false,'the bundle is not a worker tool');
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

test('find in the owner\'s private editor memory counts that memory\'s own index, and its pages arrive together on request',async t=>{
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
  const bundle=text(await call('read_with_preparation',{memoir:aux,page:'private-reasoning'}));
  assert.deepEqual([...bundle.matchAll(/^(\w+) read: read\((.+)\)$/gm)].map(match=>[match[1],JSON.parse(match[2])]),
    [['Preparation',{memoir:aux,page:'index'}],['Requested',{memoir:aux,page:'private-reasoning'}]]);
  assert.ok(bundle.indexOf('Fictional editor context')<bundle.indexOf('kiln scheduling'));
  assert.deepEqual(credits(e,[editorIndex,child]),[1,1]);
});

test('read_with_preparation delivers a page\'s unread required pages in order, then the page, each as its own read',t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,o=outside(e,f.reader.token);
  const bundle=o.call('read_with_preparation',{page:'shipping'});assert.equal(bundle.isError,undefined,text(bundle));
  const body=text(bundle),calls=[...body.matchAll(/^(\w+) read: read\((.+)\)$/gm)];
  assert.deepEqual(calls.map(match=>[match[1],JSON.parse(match[2])]),[['Preparation',{memoir:'memoir',page:'index'}],['Preparation',{memoir:'memoir',page:'labels'}],['Requested',{memoir:'memoir',page:'shipping'}]]);
  // Each page is whole and exactly what its own read delivers, in dependency order.
  const alone=outside(e,f.reader.token),pages=['index','labels','shipping'].map(page=>text(alone.call('read',{page})));
  assert.equal(body,pages.map((page,i)=>`${calls[i][0]}\n\n${page}`).join('\n\n'));
  assert.equal(body.includes('deliveredPreparation'),false);assert.doesNotMatch(body,/\b[mp]_[0-9a-f]{32}\b/);
  assert.deepEqual(json(o.call('preparation',{page:'shipping'})).map((p:any)=>[p.page,p.delivered]),[['index',true],['labels',true],['shipping',true]]);
  // One credit, one usage row and one delivery event per page and context.
  assert.deepEqual(credits(e,[m.index,labels,shipping]),[2,2,2]);
  for(const page of [m.index,labels,shipping]){assert.equal(reads(e,page),2,'one counted read per page in each of the two contexts');assert.equal(delivered(e,page),2);}
  // Asked again, nothing is missing: the page alone, still led by its call.
  const again=text(o.call('read_with_preparation',{page:'shipping'}));
  assert.equal(again,`${calls[2][0]}\n\n${pages[2]}`);assert.equal(reads(e,shipping),3);assert.equal(reads(e,labels),2);
  // Plain read is unchanged: one page, no leading line.
  assert.equal(text(o.call('read',{page:'shipping'})),pages[2]);
});

test('a parent changed since the target was read is delivered again before the target',t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,o=outside(e,f.reader.token);
  for(const page of ['index','labels','shipping'])assert.equal(o.call('read',{page}).isError,undefined);
  revise(e,m.memoir,labels,'shipping marks.','shipping marks and their colours.');
  const withheld=json(o.call('read',{page:'shipping'}));
  assert.deepEqual(withheld.missing.map((p:any)=>[p.page,p.changed,p.because.of]),[['labels',true,'shipping']]);
  assert.equal(withheld.missing[0].proseCharacters,proseLength(e.store.get(labels)!.data.body));
  const body=text(o.call('read_with_preparation',{page:'shipping'}));
  assert.deepEqual([...body.matchAll(/^\w+ read: read\((.+)\)$/gm)].map(match=>JSON.parse(match[1]).page),['labels','shipping']);
  assert.match(body,/shipping marks and their colours/);assert.doesNotMatch(body,/# memoir \/ index/);
  assert.equal(json(o.call('preparation',{page:'shipping'})).every((p:any)=>p.delivered),true);
});

test('pages too large for one result deliver nothing: the plain read\'s list, its sizes and one sentence',t=>{
  const f=fixture(t),{e,m,labels,shipping,size}=f,o=outside(e,f.reader.token),pages=[m.index,labels,shipping];
  oversize(e,labels);
  const plain=json(o.call('read',{page:'shipping'})),answer=o.call('read_with_preparation',{page:'shipping'});
  assert.equal(answer.isError,undefined);
  const {message,...rest}=json(answer);
  assert.deepEqual(rest,plain);assert.equal(rest.remainingDelivery.proseCharacters,size(m.index)+size(labels)+size(shipping));
  assert.equal(message,tooLarge);
  assert.deepEqual(counts(e,pages),none,'no credit, usage row or event survives for any of the pages');
  // One at a time still works, including the oversized page itself.
  for(const page of ['index','labels','shipping'])assert.equal(o.call('read',{page}).isError,undefined);
  assert.deepEqual(counts(e,pages),once);
});

test('a page with nothing left to prepare is delivered whatever its size, as its plain read delivers it',t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,o=outside(e,f.reader.token);
  oversize(e,labels);
  const [,alone]=['index','labels'].map(page=>text(o.call('read',{page})));
  // The size check is for pages delivered together. Asked for by itself, the oversized page is one ordinary read.
  const lone=o.call('read_with_preparation',{page:'labels'});
  assert.equal(lone.isError,undefined);assert.equal(text(lone),`Requested read: read({"memoir":"memoir","page":"labels"})\n\n${alone}`);
  assert.deepEqual(counts(e,[m.index,labels,shipping]),{credits:[1,1,0],reads:[1,2,0],delivered:[1,2,0]});
  // The same page as a parent still to deliver is too large to arrive with its child.
  const other=outside(e,f.reader.token);other.call('read',{page:'index'});
  assert.equal(json(other.call('read_with_preparation',{page:'shipping'})).message,tooLarge);
});

test('read_with_preparation refuses system pages and offers its exact arguments and teaching page',async t=>{
  const f=fixture(t),{e}=f,bridge=new ConnectionBridge(e,{name:'memoir',credential:f.reader.token}),context=key();
  const tool=new MemoirTool({list:async()=>({tools:bridge.list()}),call:(name,args,context,key)=>bridge.callAsync(name,args,context,key)});
  assert.equal((await tool.call('startup',{indexes:false},context,key())).isError,undefined);
  const before=Number(e.store.db.prepare('SELECT COUNT(*) n FROM credits').get()!.n);
  const refused=await tool.call('read_with_preparation',{memoir:'system',page:'commands'},context,key()),detail=json(refused);
  assert.equal(refused.isError,true);assert.equal(detail.error,'invalid_arguments');assert.match(detail.message,/^read_with_preparation reads ordinary memoir pages\. Read a system page with read\. Nothing was done\./);
  assert.deepEqual(detail.teaching,{memoir:'system',page:'commands'});
  assert.equal(Number(e.store.db.prepare('SELECT COUNT(*) n FROM credits').get()!.n),before,'nothing was credited');
  const help=json(await tool.call('help',{command:'read_with_preparation'},context,key()));
  assert.deepEqual([help.command,Object.keys(help.arguments),help.required,help.teaching],['read_with_preparation',['page','memoir'],['page','memoir'],{memoir:'system',page:'commands'}]);
  for(const extra of [{document:'editorial-rules'},{revision:'r-abc123'}])
    assert.equal(json(await tool.call('read_with_preparation',{memoir:'memoir',page:'shipping',...extra},context,key())).error,'invalid_arguments');
  assert.equal(bridge.list().find(t=>t.name==='read_with_preparation')!._meta!['anthropic/maxResultSizeChars'],pageHeadroom);
});

/** The command API and an in-process client in front of it, as a host uses them. */
function served(f:ReturnType<typeof fixture>,token=f.reader.token) {
  const api=createCommandApi(f.e),requests:CommandRequest[]=[];
  const backend:CommandBackend={contract:async()=>api.discover(token),command:async request=>{requests.push(JSON.parse(JSON.stringify(request)));return JSON.parse(JSON.stringify(await api.command(token,request)));}};
  return {api,requests,backend,client:new MemoirClient([{name:'memoir',backend}])};
}
const contextOf=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];

test('through the command API and client: sizes on a withheld read, then one protected bundle',async t=>{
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
  const bundle=await call('read_with_preparation',{page:'shipping'});
  assert.deepEqual([...text(bundle).matchAll(/^\w+ read: read\((.+)\)$/gm)].map(match=>JSON.parse(match[1]).page),['labels','shipping']);
  assert.doesNotMatch(text(bundle),/Recovered|Retried/);
  assert.equal(e.store.list('client-call').filter(r=>r.data.command==='read_with_preparation'&&r.data.packet).length,1,'the bundle retains its whole response');
  assert.equal((await call('read',{page:'shipping'})).isError,undefined);
});

test('a repeated bundle request replays its packet and reads nothing again; the next request receives it first',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,api=createCommandApi(e),token=f.reader.token;
  const started=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'start',input:{command:'startup',arguments:{indexes:false}},received:[]});
  const request:CommandRequest={contract:api.contract(),alias:'memoir',requestId:'bundle',acknowledge:'start',received:[],input:{command:'read_with_preparation',context:started.context,arguments:{memoir:'memoir',page:'shipping'}}};
  assert.equal(repeatableRead(request.input),false,'an unknown command is protected on every client and server');
  const plain=(value:any)=>JSON.parse(JSON.stringify(value));
  const state=()=>[credits(e,[m.index,labels,shipping]),[m.index,labels,shipping].map(page=>reads(e,page)),[m.index,labels,shipping].map(page=>delivered(e,page))];
  const first=await api.command(token,request);
  assert.equal(first.result.isError,undefined,text(first.result));assert.match(text(first.result),/# memoir \/ shipping/);
  assert.deepEqual(state(),[[1,1,1],[1,1,1],[1,1,1]]);
  // A lost answer: the same request ID returns the identical whole packet.
  const replayed=await createCommandApi(e).command(token,request);
  assert.deepEqual(replayed,plain(first));assert.deepEqual(state(),[[1,1,1],[1,1,1],[1,1,1]],'the replay runs nothing and counts no read');
  // Had it run again it would have skipped the credited parents: only the target.
  assert.match(text(replayed.result),/# memoir \/ index[\s\S]*# memoir \/ labels[\s\S]*# memoir \/ shipping/);
  // A different request that does not acknowledge the bundle receives the stored result, and does not run.
  const next=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'next',acknowledge:'start',received:[],input:{command:'contribute',context:started.context,arguments:{memoir:'memoir',text:'Not added yet.',sources:'own account'}}});
  assert.deepEqual(next,plain(first));assert.equal(e.store.list('unsent_items').length,0);
  // A plain read of the same deep page in a fresh context is withheld without bodies and retains nothing.
  const other=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'start-2',input:{command:'startup',arguments:{indexes:false}},received:[]});
  const calls=e.store.list('client-call').length;
  const withheld=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'plain',acknowledge:'start-2',received:[],input:{command:'read',context:other.context,arguments:{memoir:'memoir',page:'shipping'}}});
  assert.equal(JSON.parse(text(withheld.result)).status,'withheld');assert.doesNotMatch(text(withheld.result),/Labels explain|Shipping uses/);
  assert.equal(e.store.list('client-call').length,calls);assert.equal(repeatableRead({command:'read'}),true);
  assert.equal(e.store.get(clientCallKey(token,'memoir','plain')),undefined);
});

test('a failure after the bundle\'s reads leaves no credit and no reservation, and the request then runs once',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,api=createCommandApi(e),token=f.reader.token;
  const started=await api.command(token,{contract:api.contract(),alias:'memoir',requestId:'start',input:{command:'startup',arguments:{indexes:false}},received:[]});
  const request:CommandRequest={contract:api.contract(),alias:'memoir',requestId:'bundle',acknowledge:'start',received:[],input:{command:'read_with_preparation',context:started.context,arguments:{memoir:'memoir',page:'shipping'}}};
  const state=()=>e.store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({name})=>[name,e.store.db.prepare(`SELECT * FROM "${String(name).replaceAll('"','""')}"`).all()]);
  const before=state();let read=false;
  const original=e.store.put.bind(e.store),mock=t.mock.method(e.store,'put',(value:any)=>{
    if(value.kind==='client-call'&&value.data.packet?.requestId==='bundle'){read=/# memoir \/ shipping/.test(text(value.data.packet.result));throw new MemoirError('fixture_failure','fixture_failure');}
    return original(value);
  });
  await assert.rejects(api.command(token,request),/fixture_failure/);mock.mock.restore();
  assert.equal(read,true,'the reads had completed');assert.deepEqual(state(),before,'credits, usage rows, events and the reservation are all undone');
  const completed=await createCommandApi(e).command(token,request);
  assert.match(text(completed.result),/# memoir \/ index[\s\S]*# memoir \/ labels[\s\S]*# memoir \/ shipping/);
  assert.deepEqual(credits(e,[m.index,labels,shipping]),[1,1,1]);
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

test('a bundle that meets a corrupt published path stops service exactly as a plain read of that page does',async t=>{
  // The command API runs the bundle inside the command's own transaction; a plain read opens its own.
  const met=async(command:'read'|'read_with_preparation')=>{
    const f=fixture(t),{e,m,labels,shipping}=f,d=await direct(e,f.reader.token);
    // Labels no longer links its canonical child: Shipping's published path is corrupt.
    const parent=e.store.get(labels)!;parent.data.links=parent.data.links.filter((link:any)=>link.target!==shipping);e.store.put(parent);
    const answer=await d.send('corrupt','start',command,'shipping');
    const halt=e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get(),held=halt&&JSON.parse(String(halt.value));
    const incidents=e.store.list('incident');
    if(command==='read_with_preparation')assert.deepEqual(await d.resend('corrupt','start',command,'shipping'),received(answer),'a resend receives the same answer');
    return {answer:answer.result,
      halt:held&&{ownMemoir:held.memoir===m.memoir,incident:held.incident===incidents[0]?.id},
      incidents:incidents.map(r=>({memoir:r.memoir===m.memoir,actor:r.actor,kind:r.data.kind,scope:r.data.scope,
        evidence:{...r.data.evidence,page:r.data.evidence.page===shipping&&'shipping',target:r.data.evidence.target===labels&&'labels'}})),
      ownerNotices:e.store.list('message').filter(r=>r.id.startsWith('integrity-notice:')).length,
      events:Number(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='integrity_failure'").get()!.n),
      delivered:counts(e,[m.index,labels,shipping]),
      // The next read of a sound page is refused: service has stopped.
      next:await d.send('next',command==='read'?'start':'corrupt','read','index').then(packet=>({answered:packet.result}),error=>({refused:error.code}))};
  };
  const read=await met('read'),bundle=await met('read_with_preparation');
  assert.deepEqual(read.halt,{ownMemoir:true,incident:true});
  assert.deepEqual(read.incidents,[{memoir:true,actor:'host',kind:'published-integrity',scope:'instance',evidence:{page:'shipping',code:'canonical_parent_mismatch',target:'labels'}}]);
  assert.equal(read.ownerNotices,1);assert.equal(read.events,1);assert.deepEqual(read.delivered,none);
  assert.equal(read.answer.isError,true);assert.equal(json(read.answer).error,'memoir_unavailable');assert.deepEqual(read.next,{refused:'memoir_unavailable'});
  assert.deepEqual(bundle,read,'the same halt row, incident, answer and refusal of the next read');
});

test('a failure after the bundle recorded its stop leaves that same stop, with its evidence and owner notice',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,d=await direct(e,f.reader.token);
  const parent=e.store.get(labels)!;parent.data.links=parent.data.links.filter((link:any)=>link.target!==shipping);e.store.put(parent);
  // The bundle meets the corrupt path and records the stop; then the command's transaction fails for another reason.
  const original=e.store.put.bind(e.store);let halted=false;
  const mock=t.mock.method(e.store,'put',(value:any)=>{
    if(value.kind==='client-call'&&value.data.packet?.requestId==='corrupt'){halted=!!e.store.db.prepare("SELECT 1 FROM config WHERE key='integrity-halt'").get();throw new MemoirError('fixture_failure','fixture_failure');}
    return original(value);
  });
  await assert.rejects(d.send('corrupt','start','read_with_preparation','shipping'),/fixture_failure/);mock.mock.restore();
  assert.equal(halted,true,'the stop had been recorded inside the transaction that was then undone');
  // What remains is the published-integrity halt itself, not a stop that no longer says what it is.
  const incidents=e.store.list('incident'),held=JSON.parse(String(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get()?.value??'null'));
  assert.deepEqual(incidents.map(r=>[r.memoir,r.actor,r.data.kind,r.data.scope,r.data.evidence]),[[m.memoir,'host','published-integrity','instance',{page:shipping,code:'canonical_parent_mismatch',target:labels}]]);
  assert.deepEqual([held?.incident,held?.memoir],[incidents[0].id,m.memoir]);
  assert.deepEqual(e.store.list('message').filter(r=>r.id.startsWith('integrity-notice:')).map(r=>[r.parent,r.data.recipient]),[[incidents[0].id,f.a.account]]);
  assert.equal(Number(e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='integrity_failure'").get()!.n),1);
  assert.equal(e.store.list('client-call').filter(r=>r.data.command==='read_with_preparation').length,0,'no reservation survives');
  assert.deepEqual(counts(e,[m.index,labels,shipping]),none);
  await assert.rejects(d.resend('corrupt','start','read_with_preparation','shipping'),/Memoir currently has an issue/);assert.equal(e.store.list('incident').length,1);
});

test('through the command API a bundle refused while loading undoes the pages before it, and a resend receives that refusal',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,d=await direct(e,f.reader.token),pages=[m.index,labels,shipping];
  // The second inner read delivers its page and then answers withheld, as it would had preparation changed since the plan.
  const original=e.read.bind(e);let inner=0;
  const mock=t.mock.method(e,'read',(token:string,page:string,names?:Record<string,string>)=>{
    const result=original(token,page,names);return ++inner===2?{status:'withheld',missing:[],nextRead:{},remainingDelivery:{pages:0,proseCharacters:0}}:result;});
  const refused=await d.send('bundle','start','read_with_preparation','shipping');
  assert.equal(refused.result.isError,true);assert.equal(inner,2,'two pages had been delivered inside the command\'s transaction');
  assert.deepEqual(json(refused.result),{error:'preparation_changed',message:'Preparation changed while loading. Nothing was delivered; read the pages one at a time.'});
  assert.deepEqual(counts(e,pages),none,'no credit, usage row or event survives for any page');
  // The refusal is the protected call's retained answer: the same request receives it again and reads nothing.
  assert.deepEqual(await d.resend('bundle','start','read_with_preparation','shipping'),received(refused));
  mock.mock.restore();assert.equal(inner,2);assert.deepEqual(counts(e,pages),none);
  // Asked again as a new request, the pages arrive together and are credited once.
  const again=await d.send('again','bundle','read_with_preparation','shipping');
  assert.match(text(again.result),/# memoir \/ index[\s\S]*# memoir \/ labels[\s\S]*# memoir \/ shipping/);assert.deepEqual(counts(e,pages),once);
});

test('through the command API pages too large for one result leave only the retained answer, which a resend receives',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,d=await direct(e,f.reader.token),pages=[m.index,labels,shipping];
  oversize(e,labels);
  const withheld=json((await d.send('plain','start','read','shipping')).result);
  const rows=()=>['events','credits','receipts','config'].map(table=>Number(e.store.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()!.n));
  const records=()=>e.store.db.prepare('SELECT id,kind FROM records').all().map(r=>[String(r.id),String(r.kind)]);
  const before=rows(),known=new Set(records().map(([id])=>id));
  const answer=await d.send('bundle','start','read_with_preparation','shipping'),{message,...rest}=json(answer.result);
  assert.equal(answer.result.isError,undefined);assert.deepEqual(rest,withheld);assert.equal(message,tooLarge);
  assert.deepEqual(counts(e,pages),none,'the reads made inside the command\'s transaction are undone for every page');
  // Nothing else was written: only the protected call's row, with its answer, and the context's pointer to it.
  assert.deepEqual(rows(),before);assert.deepEqual(records().filter(([id])=>!known.has(id)).map(([,kind])=>kind).sort(),['client-call','client-pending']);
  assert.equal(e.store.list('client-call').filter(r=>r.data.command==='read_with_preparation'&&r.data.packet).length,1);
  assert.deepEqual(await d.resend('bundle','start','read_with_preparation','shipping'),received(answer));
  assert.deepEqual(counts(e,pages),none);
  // One at a time still works, including the oversized page itself.
  for(const [i,page] of ['index','labels','shipping'].entries())assert.equal((await d.send(`read-${i}`,'bundle','read',page)).result.isError,undefined);
  assert.deepEqual(counts(e,pages),once);
});

test('a bundle answer lost in transit: the client resends the same request and the pages arrive once',async t=>{
  const f=fixture(t),{e,m,labels,shipping}=f,s=served(f),pages=[m.index,labels,shipping];let lose=true;
  // The server runs the bundle and commits; its answer never reaches the client.
  const backend:CommandBackend={...s.backend,command:async request=>{
    const packet=await s.backend.command(request);
    if(lose&&request.input.command==='read_with_preparation'){lose=false;throw Error('connection_unavailable');}
    return packet;}};
  const client=new MemoirClient([{name:'memoir',backend}]),c=contextOf(await client.call({command:'startup',arguments:{indexes:false}}));
  const lost=await client.call({command:'read_with_preparation',context:c,arguments:{memoir:'memoir',page:'shipping'}});
  assert.equal(lost.isError,true);assert.equal(json(lost).error,'connection_unavailable');assert.doesNotMatch(text(lost),/# memoir \//);
  assert.deepEqual(counts(e,pages),once,'the server had read and credited every page');
  // Whatever the assistant asks next, the client first recovers the pages its context was credited for.
  const next=text(await client.call({command:'read',context:c,arguments:{memoir:'memoir',page:'shipping'}}));
  assert.deepEqual([...next.matchAll(/^(\w+) read: read\((.+)\)$/gm)].map(match=>[match[1],JSON.parse(match[2]).page]),[['Preparation','index'],['Preparation','labels'],['Requested','shipping']]);
  assert.match(next,/# memoir \/ index[\s\S]*# memoir \/ labels[\s\S]*# memoir \/ shipping[\s\S]*Recovered the earlier read_with_preparation result from memoir\. The newly requested operation has not run/);
  assert.deepEqual(counts(e,pages),once,'the resend replayed the stored answer: nothing was read twice, and the new read did not run');
  const sent=s.requests.filter(r=>r.input.command==='read_with_preparation').map(r=>r.requestId);
  assert.equal(sent.length,2);assert.equal(sent[0],sent[1],'the client resent the same request ID');
  assert.equal(s.requests.filter(r=>r.input.command==='read').length,0);
});

test('an update notice leads a bundle once, is replayed with it and is not told again',async t=>{
  const f=fixture(t),{e}=f,d=await direct(e,f.reader.token);
  // A release revised teaching this context read at startup.
  const p=e.store.get('sys_external')!;p.data.body+=' Updated role teaching.';p.data.revision=contentRevision(p.data);
  e.store.updateCorpus(()=>{const {json,refs}=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET state=?,data=?,refs=? WHERE id=?').run(p.state,json,refsCell(refs),p.id);e.store.generation++;});
  const first=await d.send('bundle','start','read_with_preparation','shipping'),body=text(first.result);
  assert.match(body,/^Memoir was updated since [^\n]*\[\[system:external\]\]\.\n\nPreparation read: read\(\{"memoir":"memoir","page":"index"\}\)\n\n# memoir \/ index/);
  assert.equal(body.split('Memoir was updated').length-1,1,'one notice for the result, not one for each page');
  assert.match(body,/# memoir \/ labels[\s\S]*Requested read: read\(\{"memoir":"memoir","page":"shipping"\}\)\n\n# memoir \/ shipping/);
  assert.deepEqual(await d.resend('bundle','start','read_with_preparation','shipping'),received(first),'a resend receives the notice with the pages');
  const next=await d.send('after','bundle','read','shipping');
  assert.equal(next.result.isError,undefined);assert.doesNotMatch(text(next.result),/Memoir was updated/);
});
