import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import {HostState} from '../src/host-state.ts';
import {createCommandApi,type CommandPacket} from '../src/command-api.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {ClientStateStore,ClientStateError} from '../src/client-state.ts';
import {collectStartup,startupSummary,type StartupSummary} from '../src/startup-presentation.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {digest,row} from '../src/store.ts';
const text=(r:any)=>r.content.map((p:any)=>p.text).join('\n\n');
function orientationFirst(out:string){
  const page=out.indexOf('# system / purpose');assert.ok(page>=0);
  for(const fact of ['Development test mode is on.','Memoir: owner.','Memoir: member.','Memoir: work.'])
    if(out.includes(fact))assert.ok(out.indexOf(fact)<page,`${fact} must precede the teaching it qualifies`);
  assert.ok(out.indexOf('Startup complete.')<0||out.lastIndexOf('# ')<out.indexOf('Startup complete.'));
}
test('non-startup packet rendering retains its single complete text block',()=>{
  const packet=(ConnectionBridge.prototype as any).packet;
  const page={status:'delivered',id:'p_fixture',markdown:'# Fictional page\n\nExact complete body.'};
  assert.deepEqual(packet({},[page]).content,[{type:'text',text:page.markdown}]);
  assert.deepEqual(packet({error:'unavailable',message:'Fixture unavailable'},[page],true).content,
    [{type:'text',text:`unavailable: Fixture unavailable\n\n${page.markdown}`}]);
});
function fixture(t:any,name:string,owner:boolean,testing=false){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-startup-presentation-')));
  const {engine,unit}=createUnitEngine(join(dir,'unit'),name,crypto.randomUUID());
  const host=new HostState(join(dir,'host.sqlite'));engine.attachFeedbackState(host);
  const account=engine.createAccount(unit.memoir,name,owner),api=createCommandApi(engine,{testMode:testing});
  if(!owner)engine.createAccount(unit.memoir,'Separate fictional owner',true);
  const packets:CommandPacket[]=[];
  const backend:CommandBackend={contract:async()=>api.discover(account.token),command:async request=>{
    const packet=await api.command(account.token,request);packets.push(structuredClone(packet));return packet;
  }};
  t.after(()=>{engine.close();host.close();rmSync(dir,{recursive:true,force:true});});
  return {dir,engine,unit,account,api,backend,packets};
}
for(const deferred of [false,true])test(`startup binds one outside role and reports actual index selection (${deferred})`,async t=>{
  const owner=fixture(t,'Owner',true,true),member=fixture(t,'Member',false);
  const client=new MemoirClient([{name:'owner',backend:owner.backend},{name:'member',backend:member.backend}]);
  const result=await client.call({command:'startup',...(deferred?{arguments:{indexes:false}}:{})}),out=text(result);
  assert.equal((out.match(/Startup complete\./g)??[]).length,1);
  assert.equal((out.match(/Role: outside assistant\./g)??[]).length,1);
  assert.equal((out.match(/Development test mode is on\./g)??[]).length,1);
  assert.equal((out.match(/Memoir: owner\./g)??[]).length,1);
  assert.equal((out.match(/Memoir: member\./g)??[]).length,1);
  assert.doesNotMatch(out,/You own|act as its editor|Indexes deferred/);
  assert.equal((out.match(/Index deferred:/g)??[]).length,deferred?2:0);
  assert.equal(out.includes('# owner / index'),!deferred);
  assert.equal(out.includes('# member / index'),!deferred);
  assert.ok(out.endsWith('Startup complete.'));
  orientationFirst(out);
  for(const packet of [...owner.packets,...member.packets])for(const [i,part] of packet.result.content.entries())
    if(i!==packet.startup?.announcement)assert.ok(out.includes(part.text),'whole page and notice block preserved');
  const context=/Context ID: (c-[a-z0-9]+)/.exec(out)![1];
  const denied=await client.call({command:'editor_inbox',context,arguments:{memoir:'member'}});
  assert.equal(denied.isError,true);assert.equal(JSON.parse(text(denied)).error,'unknown_command');
  const ordinary=member.engine.contexts.open(member.account.token,member.packets.find(p=>p.context)!.context!);
  assert.throws(()=>member.engine.editor.inbox(ordinary.token),{code:'owner_required'});
});
test('configured deferred selection and appended backend notices survive composition',async t=>{
  const f=fixture(t,'Fictional',true),command=f.backend.command;let n=0;
  f.backend.command=async request=>{const packet=await command(request);return {...packet,result:{...packet.result,content:[...packet.result.content,{type:'text',text:`Consequential fixture notice ${++n}.`}]}};};
  const client=new MemoirClient([{name:'work',backend:f.backend,startup:false}]);
  const out=text(await client.call({command:'startup'}));
  assert.equal((out.match(/Index deferred:/g)??[]).length,1);assert.doesNotMatch(out,/# work \/ index/);
  for(let i=1;i<=n;i++)assert.equal(out.split(`Consequential fixture notice ${i}.`).length,2);
});
test('a deferred sibling index leaves a prepared destination’s report and sources independent',async t=>{
  const work=fixture(t,'Workshop',false),other=fixture(t,'Other',false);
  const client=new MemoirClient([{name:'work',backend:work.backend},{name:'other',backend:other.backend,startup:false}]);
  t.after(()=>client.close());
  const startup=text(await client.call({command:'startup'}));
  assert.match(startup,/Index deferred: read the index of other before contributing there/);
  assert.match(startup,/# work \/ index/);
  assert.doesNotMatch(startup,/# other \/ index/);
  const context=/Context ID: (c-[a-z0-9]+)/.exec(startup)![1];
  const call=(command:string,memoir:string,args={})=>client.call({command,context,arguments:{memoir,...args}});
  const note='I booked the bench. The workshop notice says the tool stays inside.';
  assert.equal((await call('contribute','other',{text:note,sources:'own account'})).isError,true);
  const sendWork=async(command:string,args={})=>{
    const result=await call(command,'work',args);
    assert.equal(result.isError,undefined,text(result));
    return JSON.parse(text(result));
  };
  const excerpt='Tools stay inside. Bring a badge.';
  assert.deepEqual(await sendWork('source',{title:'Workshop notice',excerpt}),{source:1});
  assert.deepEqual(await sendWork('contribute',{text:note,sources:[1]}),{item:1,sources:[1]});
  assert.deepEqual(await sendWork('contribute',{text:'The same workshop notice asks visitors to bring a badge.',sources:[1]}),{item:2,sources:[1]});
  const sent=await sendWork('send');
  assert.equal(sent.batches.length,1);
  assert.deepEqual(sent.batches[0].items,[1,2]);
  const [batch]=work.engine.store.list('batch');
  const sources=batch.data.sources.map((id:string)=>work.engine.store.get(id)!);
  assert.equal(sources.length,3);
  assert.ok(sources.every((record:any)=>record.kind==='report-source'&&record.parent===batch.id));
  assert.deepEqual(sources.map((record:any)=>record.data.content),[excerpt,note,'The same workshop notice asks visitors to bring a badge.']);
  assert.equal(other.engine.store.list('batch').length,0);
  assert.match(text(await call('read','other',{page:'index'})),/# other \/ index/);
  assert.equal((await call('contribute','other',{text:'I opened this index.',sources:'own account'})).isError,undefined);
});
test('unaccepted assembled startup replays complete pages and one status after restart',async t=>{
  const f=fixture(t,'Fictional',true,true),path=join(f.dir,'client','contexts.sqlite');
  const make=()=>new MemoirClient([{name:'work',backend:f.backend}],{store:new ClientStateStore(path,'fixture')});
  let client=make();const original=await client.prepare({command:'startup'});assert.equal(original.result.isError,undefined,text(original.result));
  const context=/Context ID: (c-[a-z0-9]+)/.exec(text(original.result))![1];
  client.close();client=make();t.after(()=>client.close());const count=f.packets.length;
  const recovered=await client.prepare({command:'startup',context});
  orientationFirst(text(recovered.result));
  assert.deepEqual(recovered.result.content.slice(0,-1),original.result.content);
  assert.equal(f.packets.length,count);assert.equal((text(recovered.result).match(/Startup complete\./g)??[]).length,1);
  client.delivered(recovered.delivery);
});
test('a lost teaching response returns full recovered pages and only an incomplete status',async t=>{
  const f=fixture(t,'Fictional',true),command=f.backend.command;let lost=true;
  f.backend.command=async request=>{const packet=await command(request);if(lost){lost=false;throw Error('lost fixture response');}return packet;};
  const client=new MemoirClient([{name:'work',backend:f.backend}]);
  const first=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(first))![1];
  const recovered=await client.call({command:'startup',context}),out=text(recovered);
  orientationFirst(out);
  assert.match(out,/Recovered the earlier startup/);assert.match(out,/# system \/ purpose/);
  assert.equal((out.match(/Startup partially complete\./g)??[]).length,1);assert.doesNotMatch(out,/Startup complete\.|Index deferred:/);
  assert.match(text(await client.call({command:'startup',context})),/# work \/ index/);
});
test('interrupted durable startup recovers its announcement facts with its complete pages',async t=>{
  const f=fixture(t,'Fictional',true,true),path=join(f.dir,'client','contexts.sqlite'),command=f.backend.command;
  let count=0,context='',client:MemoirClient;
  f.backend.command=async request=>{
    if(++count===2){context=[...(client as any).contexts.keys()][0];throw new ClientStateError('context_state_unavailable');}
    return command(request);
  };
  const make=()=>new MemoirClient([{name:'work',backend:f.backend}],{store:new ClientStateStore(path,'fixture')});
  client=make();assert.equal((await client.prepare({command:'startup'})).result.isError,true);client.close();
  client=make();t.after(()=>client.close());const before=count;
  const recovered=await client.prepare({command:'startup',context}),out=text(recovered.result);
  orientationFirst(out);
  assert.equal(count,before);assert.match(out,/Recovered the completed parts/);assert.match(out,/# system \/ purpose/);
  assert.equal((out.match(/Startup partially complete\./g)??[]).length,1);
  assert.equal((out.match(/Memoir: work\./g)??[]).length,1);
  assert.equal((out.match(/Development test mode is on\./g)??[]).length,1);
  assert.doesNotMatch(out,/Startup complete\.|Index deferred:/);client.delivered(recovered.delivery);
});
test('a later failed index startup retains the account’s outstanding inbox notice',async t=>{
  const f=fixture(t,'Fictional',false),command=f.backend.command;let first=true;
  f.engine.store.put(row('message','pending-topic',f.unit.memoir,{kind:'message',recipient:f.account.account,information:'Fictional topic.'},'editor','','pending'));
  f.backend.command=async request=>{
    const packet=await command(request);
    if(first){first=false;const index=f.engine.store.get(f.unit.ordinary.root)!;index.data.parent='missing-fixture-parent';f.engine.store.put(index);}
    return packet;
  };
  const client=new MemoirClient([{name:'work',backend:f.backend}]);
  const out=text(await client.call({command:'startup'}));
  assert.match(out,/Could not open work/);assert.match(out,/Startup partially complete/);
  assert.equal((out.match(/1 unprocessed message/g)??[]).length,1);
});
test('a repaired intermediate failure completes without clearing another failed selection',()=>{
  const summary:StartupSummary={selections:[],testing:false,partial:false};
  const selection=(name:string,failed:boolean)=>({name,text:`${name} ${failed?'unavailable':'prepared'}`,failed,deferred:false,notices:[]});
  collectStartup(summary,{announcement:0,testing:false,partial:true,selections:[selection('first',true),selection('second',true)]},false);
  collectStartup(summary,{announcement:0,testing:false,partial:false,selections:[selection('first',false)]},false);
  assert.match(startupSummary(summary,true).text,/Startup partially complete/);
  collectStartup(summary,{announcement:0,testing:false,partial:false,selections:[selection('second',false)]},false);
  assert.match(startupSummary(summary,true).text,/Startup complete/);assert.doesNotMatch(startupSummary(summary,true).text,/partially|unavailable/);
});

for(const permissions of [[true],[false],[true,false]])test(`owner guidance is conditional once across outside views (${permissions})`,async t=>{
  const fixtures=permissions.map((owner,i)=>fixture(t,`Fictional ${i}`,owner));
  const client=new MemoirClient(fixtures.map((f,i)=>({name:`work${i}`,backend:f.backend})));
  const startup=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];
  for(const page of ['editor-inspection','owner']){
    const counts=fixtures.map(f=>f.packets.length);
    const result=await client.call({command:'read',context,arguments:{memoir:'system',page}}),out=text(result);
    assert.equal(result.isError,undefined,out);
    assert.equal(out.split(`# system / ${page}\n`).length,2,'one whole body, even with both teaching views');
    assert.match(out,/Owner guidance applies on connections with owner permission/);
    assert.doesNotMatch(out,/You are not one of them|commands will be refused/);
    const packets=fixtures.flatMap((f,i)=>f.packets.slice(counts[i])),views=packets.flatMap(p=>p.sharedTeaching?[p.sharedTeaching]:[]);
    assert.deepEqual(views.map(v=>v.view),permissions.includes(true)?['external','owner']:['external']);
    const body=result.content.find((p:any)=>p.text.includes(`# system / ${page}\n`)).text;
    for(const view of views)assert.equal(view.pages.find(p=>p.page===`sys_${page}`)?.presentation,digest(body),'each view records the exact delivered presentation');
    const again=await client.call({command:'read',context,arguments:{memoir:'system',page}});
    assert.equal(text(again),out,'an explicit reread still supplies the whole page');
  }
  for(const [i,f] of fixtures.entries()){
    const inspection=await client.call({command:'editor_inbox',context,arguments:{memoir:`work${i}`}});
    assert.equal(!!inspection.isError,!permissions[i]);
    const reader=f.engine.contexts.open(f.account.token,f.packets.find(p=>p.context)!.context!);
    assert.throws(()=>f.engine.editor.read(reader.token,'msg-fictional'),{code:permissions[i]?'editor_task_required':'owner_required'});
    if(!permissions[i])assert.throws(()=>f.engine.read(reader.token,f.unit.editor.root),{code:'unavailable'});
  }
  const fresh=await client.call({command:'startup',arguments:{indexes:false}});
  assert.match(text(fresh),/# system \/ purpose/);
  const freshContext=/Context ID: (c-[a-z0-9]+)/.exec(text(fresh))![1];
  const unprepared=await client.call({command:'read',context:freshContext,arguments:{memoir:'system',page:'owner'}});
  assert.match(text(unprepared),/editor-inspection/);assert.doesNotMatch(text(unprepared),/# system \/ owner/);
});

for(const lostView of ['external','owner'])test(`lost ${lostView} owner guidance preserves preparation and complete recovery`,async t=>{
  const f=fixture(t,'Fictional',true),command=f.backend.command;
  let lost=false;
  f.backend.command=async request=>{
    const packet=await command(request);
    if(!lost&&request.input.command==='read'&&request.input.arguments?.page==='owner'&&request.teachingView===lostView){lost=true;throw Error('lost fictional owner guidance');}
    return packet;
  };
  const client=new MemoirClient([{name:'work',backend:f.backend}]),start=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(start))![1];
  await client.call({command:'read',context,arguments:{memoir:'system',page:'editor-inspection'}});
  const interrupted=await client.call({command:'read',context,arguments:{memoir:'system',page:'owner'}});
  assert.equal(interrupted.isError,true);
  assert.equal(text(interrupted).includes('# system / owner'),lostView==='owner','a later-view failure preserves the first view body supporting its receipts');
  const recovered=await client.call({command:'contribute',context,arguments:{memoir:'work',text:'Must not execute during recovery.',sources:'own account'}});
  assert.match(text(recovered),/newly requested operation has not run/);
  if(lostView==='external')assert.match(text(recovered),/# system \/ owner/);
  assert.doesNotMatch(text(await client.call({command:'unsent',context,arguments:{memoir:'work'}})),/Must not execute/);
  const complete=await client.call({command:'read',context,arguments:{memoir:'system',page:'owner'}});
  assert.equal(text(complete).split('# system / owner\n').length,2);
  assert.doesNotMatch(text(complete),/You are not one of them/);
});

test('a durable second-view interruption retains the first body until the host accepts recovery',async t=>{
  const f=fixture(t,'Fictional',true),command=f.backend.command,path=join(f.dir,'client','contexts.sqlite');
  let interrupted=false,calls=0;
  f.backend.command=async request=>{
    calls++;
    if(!interrupted&&request.input.command==='read'&&request.input.arguments?.page==='owner'&&request.teachingView==='owner'){
      interrupted=true;throw new ClientStateError('context_state_unavailable');
    }
    return command(request);
  };
  const make=()=>new MemoirClient([{name:'work',backend:f.backend}],{store:new ClientStateStore(path,'fixture')});
  let client=make();
  const start=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(start))![1];
  await client.call({command:'read',context,arguments:{memoir:'system',page:'editor-inspection'}});
  const failed=await client.prepare({command:'read',context,arguments:{memoir:'system',page:'owner'}});
  assert.equal(failed.result.isError,true);assert.match(text(failed.result),/context_state_unavailable/);
  client.close();client=make();const before=calls;
  const request={command:'contribute',context,arguments:{memoir:'work',text:'Not before complete recovery.',sources:'own account'}};
  const recovered=await client.prepare(request);
  assert.equal(calls,before,'recover retained body before any new backend call');
  assert.match(text(recovered.result),/# system \/ owner/);
  assert.match(text(recovered.result),/newly requested operation has not run/);
  client.close();client=make();t.after(()=>client.close());
  const repeated=await client.prepare(request);
  assert.equal(repeated.delivery,recovered.delivery);
  assert.deepEqual(repeated.result.content.slice(0,-1),recovered.result.content);
  assert.equal(calls,before,'unaccepted complete recovery replays exactly');
  client.delivered(repeated.delivery);
  const resumed=await client.call(request);
  assert.match(text(resumed),/newly requested operation has not run/);
  assert.doesNotMatch(text(await client.call({command:'unsent',context,arguments:{memoir:'work'}})),/Not before complete recovery/);
  assert.match(text(await client.call({command:'read',context,arguments:{memoir:'system',page:'owner'}})),/# system \/ owner/);
});
