import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {MemoirTool} from '../src/memoir-tool.ts';
import {workerTools} from '../src/runner.ts';
import {batchLimit} from '../src/engine/unsent.ts';
import {sourceLimit,unansweredMemoryLimit} from '../src/refusals.ts';
import {longIds} from '../src/handles.ts';
import {setup,prepare,worker,editor,markdown,attachFixtureResources} from './helpers.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
const key=()=>crypto.randomUUID(),minute=60_000;
const opening='These workshop notes explain how volunteers prepare shared sessions and interpret the records left by earlier participants. Equipment, terminology and plans are recorded together with the conditions that make each detail useful, so a later reader can tell an observation from a general operating rule. The current guidance leads, while dated results and unsettled questions remain identifiable. People use these notes to coordinate practical work without assuming that a past arrangement still applies. The sections below organize the particular details and point to their supporting evidence where an original statement is available.';
/** A memoir on a clock the test sets, with one outside context that has read the index. */
function fixture(start='2026-10-19T09:00:00.000Z'){
  const f=setup();f.e.close();let now=Date.parse(start);
  const e=new Engine(f.path,()=>new Date(now).toISOString(),{unit:f.unit}),host=attachFixtureResources(e,f.hostPath);e.attachFeedbackState(host);
  prepare(e,f.s.token,f.m.index);
  return {...f,e,advance:(ms:number)=>{now+=ms;}};
}
const sourcesOf=(e:Engine,batch:string)=>(e.store.get(batch)!.data.sources as string[]).map(id=>e.store.get(id)!).filter(r=>!/^AI testimony: /.test(r.data.description));
const refusal=(code:string,reason:RegExp,source?:number)=>(error:any)=>{
  const detail=JSON.parse(error.message);
  return error.code===code&&reason.test(detail.reason)&&detail.source===source;
};

test('a source an item names travels with that item after an idle send took it, and the notice says which sources left',()=>{
  const f=fixture(),{e,m,s}=f;try{
    // The collector's path: evidence for two items is waiting when the context goes quiet.
    assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional venue email, 2026-10-18',content:'Deliveries end at 17:00.'},key()),{source:1});
    assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional caretaker note, 2026-10-18',content:'The side gate is locked on Sundays.'},key()),{source:2});
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'The venue email says deliveries end at 17:00.',sources:[1]},key()),{item:1});
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items.map(i=>[i.item,i.sources]),[[1,[1]]]);
    f.advance(30*minute);assert.equal(e.unsent.idleDue([m.memoir]).length,1);
    const [first]=e.store.list('batch'),[notice]=e.unsent.activity([s.session]);
    assert.match(notice,/^At 2026-10-19T09:30Z, after 30 minutes without a call to this memoir, Memoir sent this context's unsent items for /);
    assert.match(notice,new RegExp(`batch ${first.id} \\(report item 1\\)\\. Follow a batch with wait\\. Sources 1, 2 went with that batch\\. An item added later that relies on one of them names the number in contribute's sources: its batch then carries that source again\\. See system:unsent\\.$`));
    assert.deepEqual(sourcesOf(e,first.id).map(r=>r.data.content),['Deliveries end at 17:00.','The side gate is locked on Sundays.']);
    assert.deepEqual(e.unsent.list(s.token,m.memoir).sources,[]);
    // The later item names the source that left; a third source is new.
    assert.deepEqual(e.unsent.source(s.token,m.memoir,{title:'Fictional rota, 2026-10-19',content:'Mara opens on Sundays.'},key()),{source:3});
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'The caretaker note says the side gate is locked on Sundays; the rota says Mara opens then.',sources:[3,2,2]},key()),{item:2});
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items[0].sources,[2,3]);
    assert.deepEqual(e.unsent.list(s.token,m.memoir).sources.map(x=>x.source),[3],'only unsent sources are listed');
    const second=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!;
    const carried=sourcesOf(e,second.id);
    assert.deepEqual(carried.map(r=>[r.data.description,r.data.content,r.kind,r.parent]),[
      ['Fictional caretaker note, 2026-10-18','The side gate is locked on Sundays.','report-source',second.id],
      ['Fictional rota, 2026-10-19','Mara opens on Sundays.','report-source',second.id]]);
    // The copy is a separate restricted record of the second batch; the first batch keeps its own.
    const original=sourcesOf(e,first.id)[1];assert.notEqual(carried[0].id,original.id);assert.equal(original.parent,first.id);
    assert.equal(carried[0].data.captured,original.data.captured);
    assert.deepEqual(second.data.items[0].sources,carried.map(r=>r.id));
    // The second scribe reads its item's named sources; the first batch's scribe cannot read the copy.
    const scribe=worker(e,m.memoir,second.id);prepare(e,scribe.token,m.index);
    const view=longIds(e.store,JSON.parse(e.batches.read(scribe.token).text));
    assert.deepEqual(view.items[0].sources,carried.map(r=>r.id));
    assert.deepEqual(view.sources.slice(0,2).map((x:any)=>[x.source,x.title]),carried.map(r=>[r.id,r.data.description]));
    assert.equal(e.sourceRead(scribe.token,carried[0].id).content,'The side gate is locked on Sundays.');
    assert.throws(()=>e.sourceRead(scribe.token,original.id),{code:'unavailable'});
    // A number stays nameable after any number of sends.
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The rota also covers the Sunday gate.',sources:[2,3]},key());
    const third=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!;
    assert.deepEqual(sourcesOf(e,third.id).map(r=>r.data.content),['The side gate is locked on Sundays.','Mara opens on Sundays.']);
  }finally{e.close();}
});

test('a sender who names nothing sends exactly as before, and an idle send of a source-less box mentions no source',()=>{
  const f=fixture(),{e,m,s}=f;try{
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'The workshop closes at five.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The workshop closes at five.'},key());
    const box=e.store.get(`unsent:${s.session}:${m.memoir}`)!;
    assert.deepEqual(Object.keys(box.data.items[0]).sort(),['added','item','kind','pages','text']);
    const sent=e.unsent.send(s.token,m.memoir,key());assert.deepEqual(Object.keys(sent).sort(),['batches','delivered']);
    const batch=e.store.get(sent.batches[0].batch)!;
    assert.deepEqual(Object.keys(batch.data.items[0]).sort(),['item','kind','pages','text']);
    assert.equal(batch.data.sources.length,2);
    const scribe=worker(e,m.memoir,batch.id);prepare(e,scribe.token,m.index);
    assert.deepEqual(Object.keys(JSON.parse(e.batches.read(scribe.token).text).items[0]).sort(),['item','kind','text']);
    // An empty list is no naming.
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.',sources:[]},key());
    assert.equal(e.unsent.list(s.token,m.memoir).items[0].sources,undefined);
    f.advance(30*minute);e.unsent.idleDue([m.memoir]);
    const [notice]=e.unsent.activity([s.session]);
    assert.match(notice,/\(report item 2\)\. Follow a batch with wait\. See system:unsent\.$/);assert.doesNotMatch(notice,/went with that batch/);
  }finally{e.close();}
});

test('an idle send that only delivers feedback tells no one to wait for a batch',()=>{
  const f=fixture(),{e,m,s}=f;try{
    enrollDogfood(e,s.session,'named-sources');
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'The workshop closes at five.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'The fictional interface was clear.'},key());
    f.advance(30*minute);e.unsent.idleDue([m.memoir]);
    const [notice]=e.unsent.activity([s.session]);
    assert.match(notice,/delivered item 1\. See system:unsent\.$/);
    // No report left, so the source still waits for its item.
    assert.deepEqual(e.unsent.list(s.token,m.memoir).sources.map(x=>x.source),[1]);
  }finally{e.close();}
});

test('naming is refused, with nothing added, for a number never issued, a removed source, a held source, another context, and outside contributions',()=>{
  const f=fixture(),{e,m,s,a}=f;try{
    const add=(sources:number[],token=s.token,kind:'report'|'feedback'='report')=>e.unsent.add(token,m.memoir,{kind,text:'A fictional claim.',sources},key());
    assert.throws(()=>add([1]),refusal('item_source',/added no source with that number.*Add the excerpt with source first/,1));
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'The workshop closes at five.'},key());
    e.unsent.source(s.token,m.memoir,{title:'Fictional wrong notice',content:'The workshop closes at four.'},key());
    e.unsent.remove(s.token,m.memoir,{source:2},key());
    assert.throws(()=>add([1,2]),refusal('item_source',/can no longer be named: it was removed, or it is kept in a held batch/,2));
    assert.throws(()=>add([0]),refusal('item_source',/number its source call returned/,0));
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items,[]);
    // Another context of the same account has its own numbers.
    const other=e.contexts.open(a.token,'second');prepare(e,other.token,other.entry);
    assert.throws(()=>add([1],other.token),refusal('item_source',/added no source with that number/,1));
    // Feedback never carries a source to the developers.
    enrollDogfood(e,s.session,'named-sources');
    assert.throws(()=>add([1],s.token,'feedback'),refusal('item_source',/Only a contribution names sources, and only where this context may add them/));
    // An internal worker has no numbered sources to name.
    const scribe=worker(e,m.memoir);prepare(e,scribe.token,m.index);
    assert.throws(()=>add([1],scribe.token),refusal('item_source',/Only a contribution names sources, and only where this context may add them/));
    // A source kept only in a held batch was never sent: the person decides it.
    for(let i=0;i<unansweredMemoryLimit;i++){e.unsent.add(s.token,m.memoir,{kind:'report',text:`Fact ${i}.`},key());e.unsent.send(s.token,m.memoir,key());}
    // Source 1 left with the first of those batches, so it can be named; source 3 will only be held.
    e.unsent.source(s.token,m.memoir,{title:'Fictional gate notice',content:'The gate closes at six.'},key());
    add([1,3]);
    f.advance(30*minute);e.unsent.idleDue([m.memoir]);
    const [held]=e.store.list('held');assert.deepEqual(held.data.items.map((i:any)=>i.sources),[[1,3]]);
    assert.throws(()=>add([3]),refusal('item_source',/kept in a held batch that the person has not sent/,3));
    assert.deepEqual(add([1]),{item:12});
  }finally{e.close();}
});

test('the same number names only the local excerpt even after another context of the same account has sent it',()=>{
  const {e,m,s,a}=fixture();try{
    const first=e.unsent.source(s.token,m.memoir,{title:'Fictional gate notice',content:'Deliveries use the east gate.'},key()).source;
    e.unsent.contribute(s.token,m.memoir,{text:'Keep the delivery entrance.',sources:[first]},key());
    const old=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
    const fresh=e.contexts.open(a.token,'fresh');prepare(e,fresh.token,fresh.entry);prepare(e,fresh.token,m.index);
    const second=e.unsent.source(fresh.token,m.memoir,{title:'Fictional packing notice',content:'Wrap glass separately.'},key()).source;
    assert.equal(first,second);
    e.unsent.contribute(fresh.token,m.memoir,{text:'Keep the wrapping rule.',sources:[second]},key());
    const current=e.unsent.send(fresh.token,m.memoir,key()).batches[0].batch;
    for(const [batch,content] of [[old,'Deliveries use the east gate.'],[current,'Wrap glass separately.']]){
      const [source]=sourcesOf(e,batch);
      assert.deepEqual(e.store.get(batch)!.data.items[0].sources,[source.id]);
      assert.equal(source.data.content,content);
    }
  }finally{e.close();}
});

test('a held batch the person sends carries its items\' named sources, both those it holds and those sent before it',()=>{
  const f=fixture(),{e,m,s,a}=f;try{
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'The workshop closes at five.'},key());
    for(let i=0;i<unansweredMemoryLimit;i++){e.unsent.add(s.token,m.memoir,{kind:'report',text:`Fact ${i}.`},key());e.unsent.send(s.token,m.memoir,key());}
    e.unsent.source(s.token,m.memoir,{title:'Fictional gate notice',content:'The gate closes at six.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Closing times of the workshop and the gate.',sources:[1,2]},key());
    f.advance(30*minute);e.unsent.idleDue([m.memoir]);
    const [held]=e.store.list('held');
    // One earlier report is answered, so the held batch can go.
    const [answered]=e.store.list('batch');answered.state='replied';e.store.put(answered);
    const sent=e.unsent.heldSend(a.token,held.id) as any,batch=e.store.get(sent.batches[0].batch)!;
    assert.deepEqual(sourcesOf(e,batch.id).map(r=>r.data.content),['The workshop closes at five.','The gate closes at six.']);
    assert.deepEqual(batch.data.items[0].sources,sourcesOf(e,batch.id).map(r=>r.id));
    assert.deepEqual(e.unsent.heldSend(a.token,held.id),sent,'a repeated held send returns the same result and stages nothing more');
    assert.equal(e.store.list('report-source').filter(r=>r.parent===batch.id).length,3);
  }finally{e.close();}
});

test('an unsent item keeps the source it names: the source is removed only after its items',()=>{
  const f=fixture(),{e,m,s}=f;try{
    e.unsent.source(s.token,m.memoir,{title:'Fictional notice',content:'The workshop closes at five.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'The workshop closes at five.',sources:[1]},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Closing at five is new this year.',sources:[1]},key());
    assert.throws(()=>e.unsent.remove(s.token,m.memoir,{source:1},key()),(error:any)=>error.code==='unsent_entry'&&/^Nothing was removed: items 1, 2 name source 1 as support\. Remove those items first, then the source\.$/.test(JSON.parse(error.message).message));
    e.unsent.remove(s.token,m.memoir,{item:1},key());
    assert.throws(()=>e.unsent.remove(s.token,m.memoir,{source:1},key()),(error:any)=>/item 2 names source 1 as support\. Remove that item first/.test(JSON.parse(error.message).message));
    e.unsent.remove(s.token,m.memoir,{item:2},key());
    assert.deepEqual(e.unsent.remove(s.token,m.memoir,{source:1},key()),{removed:{source:1}});
  }finally{e.close();}
});

test('a named source an earlier batch took counts toward one scribe\'s size bound',()=>{
  const f=fixture(),{e,m,s}=f;try{
    e.unsent.source(s.token,m.memoir,{title:'Excerpt 1 of a fictional archive',content:'x'.repeat(sourceLimit)},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Keep the first excerpt.',sources:[1]},key());e.unsent.send(s.token,m.memoir,key());
    const fill=Math.floor(batchLimit/sourceLimit);
    for(let n=0;n<fill;n++)e.unsent.source(s.token,m.memoir,{title:`Excerpt ${n+2} of a fictional archive`,content:'y'.repeat(sourceLimit)},key());
    // The box is exactly full: one more source read again by the same scribe would pass the bound.
    assert.throws(()=>e.unsent.add(s.token,m.memoir,{kind:'report',text:'Both.',sources:[1,2]},key()),(error:any)=>error.code==='batch_size'&&JSON.parse(error.message).characters===batchLimit+sourceLimit&&/names its number in sources/.test(JSON.parse(error.message).message));
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'The second only.',sources:[2]},key()),{item:2});
  }finally{e.close();}
});

test('through the outside tools: contribute offers sources, message and feedback do not, and a scribe saves the later item from the carried source',()=>{
  const {e,m,a}=setup();try{
    const b=new MemoryBridge(e,a.token,true),call=(name:string,args:any)=>JSON.parse(b.call(name,{memoir:'memoir',...args},'bridge',key()).content[0].text);
    const tools=Object.fromEntries(b.list().map(t=>[t.name,t]));
    assert.deepEqual(Object.keys(tools.contribute.inputSchema.properties).sort(),['memoir','pages','sources','text']);
    for(const name of ['message','feedback'])assert.equal(Object.hasOwn(tools[name].inputSchema.properties,'sources'),false,name);
    assert.match(tools.contribute.inputSchema.properties.sources.description,/only in this context and memoir, even after a send/);
    assert.deepEqual([...(tools.contribute.inputSchema as any).required].sort(),['memoir','sources','text']);
    b.call('startup',{},'bridge',key());b.call('read',{memoir:'memoir',page:'index'},'bridge',key());
    assert.deepEqual(call('source',{title:'Fictional owner message, 2026-10-19',excerpt:'Yes, close at five.'}),{source:1});
    assert.deepEqual(call('contribute',{text:'The owner confirmed a change of hours.',sources:[1]}),{item:1,sources:[1]});
    assert.deepEqual(call('unsent',{}).items[0].sources,[1]);
    call('send',{});
    assert.deepEqual(call('contribute',{text:'I asked the owner whether the workshop should close at five; they said yes.',sources:[1]}),{item:2,sources:[1]});
    const refused=call('contribute',{text:'x',sources:[4]});
    assert.equal(refused.error,'item_source');assert.equal(refused.source,4);assert.match(refused.message,/^Nothing was added\. Check reason/);assert.match(refused.reason,/added no source with that number/);
    const batch=call('send',{}).batches[0].batch,p=e.store.get(batch)!;
    const [owner,item]=p.data.sources as string[];assert.equal(e.store.get(owner)!.data.content,'Yes, close at five.');
    // The scribe of the later batch cites the carried source and saves the claim.
    const w=worker(e,m.memoir,batch);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
    e.draft(w.token,m.index,markdown('Index',opening+'\n\nThe owner\'s AI reports asking whether to close at five; the owner said yes.[^1][^2]\n\n[^1]: '+item+' The AI\'s question.\n[^2]: '+owner+' The owner\'s answer.'),key());
    e.publish(w.token,e.review(w.token,'Closing time','Fictional.',[owner,item],key()).token,key());
    e.batches.confirm(w.token,{item:2,result:'saved',pages:['index']},key());e.tasks.finish(w.token,'success','Saved.',key());
    assert.equal(e.store.get(owner)!.kind,'source');assert.match(e.store.get<any>(m.index)!.data.body,new RegExp(`\\[\\^2\\]: ${owner}`));
    // A published copy can still be named; the first batch's own record stays restricted.
    assert.deepEqual(call('contribute',{text:'The five o\'clock closing also applies on Sundays, per the same message.',sources:[1]}),{item:3,sources:[1]});
    const third=e.store.get(call('send',{}).batches[0].batch)!;
    assert.equal(e.store.get(third.data.sources[0])!.data.content,'Yes, close at five.');assert.equal(e.store.get(third.data.sources[0])!.parent,third.id);
  }finally{e.close();}
});

test('the editor names sources for its private memory only, with the same field as outside contexts',()=>{
  const {e,m,a}=setup();try{
    const mgr=editor(e,m.memoir,a.token);
    assert.deepEqual(e.unsent.source(mgr.token,m.editor,{title:'Fictional owner message, 2026-10-19',content:'Keep the tools page short.'},key()),{source:1});
    assert.deepEqual(e.unsent.add(mgr.token,m.editor,{kind:'report',text:'The owner wants the tools page kept short.',sources:[1]},key()),{item:1});
    const first=e.unsent.sendNow(mgr.token,key(),m.editor).batches[0].batch;
    // After its own early send, a later conclusion still names the owner's message.
    e.unsent.add(mgr.token,m.editor,{kind:'report',text:'Short pages were the owner\'s reason for splitting the tools page.',sources:[1]},key());
    const second=e.store.get(e.unsent.sendNow(mgr.token,key(),m.editor).batches[0].batch)!;
    assert.equal(e.store.get(second.data.sources[0])!.data.content,'Keep the tools page short.');assert.equal(e.store.get(second.data.sources[0])!.parent,second.id);assert.notEqual(second.id,first);
    // Ordinary contributions refer to evidence the memoir already retains.
    assert.throws(()=>e.unsent.add(mgr.token,m.memoir,{kind:'report',text:'A fictional observation.',sources:[1]},key()),refusal('item_source',/only where this context may add them with source/));
  }finally{e.close();}
});

test('a contribution says what it rests on: source numbers or its own account, and neither is refused with both forms',()=>{
  const f=fixture(),{e,m,s}=f;try{
    const contribute=(sources:unknown,text='A fictional claim.')=>e.unsent.contribute(s.token,m.memoir,{text,sources},key());
    const owed=(given:string,unsentSources?:number[])=>(error:any)=>{
      const detail=JSON.parse(error.message);
      assert.match(detail.message,/^Nothing was added\. A contribution says what it rests on, in sources\. If any of it comes from something you read.*give the numbers, such as sources:\[1,2\]\. Numbers stay valid after sending only in this context and memoir\. Elsewhere the same number can mean another source\. If all of it is what you did, observed or concluded yourself, say sources:"own account"\./);
      assert.deepEqual([error.code,detail.given,detail.unsentSources],['item_support',given,unsentSources]);return true;
    };
    assert.throws(()=>contribute(undefined),owed('nothing'));
    e.unsent.source(s.token,m.memoir,{title:'Fictional venue email, 2026-10-18',content:'Deliveries end at 17:00.'},key());
    assert.throws(()=>contribute(undefined),owed('nothing',[1]));
    assert.throws(()=>contribute([]),owed('an empty list',[1]));
    for(const other of ['none','mine',7,true,null,{own:true}])assert.throws(()=>contribute(other),owed('an unrecognized value',[1]));
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items,[],'a refused contribution adds nothing');
    // Its own account, while a source waits that no item names: accepted, and told so once.
    const mine=contribute('own account','I checked the loading bay at 16:40 and found it open.');
    assert.equal(mine.item,1);assert.equal(mine.sources,'own account');
    assert.equal(mine.note,'Item 1 is recorded as your own account. Source 1 waits unsent and no item names it: if item 1 relies on it, remove the item and add it again with the number in sources.');
    // Naming the source: no note; then nothing waits unnamed, so a later own account has none either.
    assert.deepEqual(contribute([1,1],'The venue email says deliveries end at 17:00.'),{item:2,sources:[1]});
    assert.deepEqual(contribute('Own_Account ','The hours page was easy to find.'),{item:3,sources:'own account'});
    assert.deepEqual(e.unsent.list(s.token,m.memoir).items.map(i=>[i.item,i.sources]),[[1,'own account'],[2,[1]],[3,'own account']]);
    const box=e.store.get(`unsent:${s.session}:${m.memoir}`)!;
    assert.deepEqual(box.data.items.map((i:any)=>[i.own,i.sources]),[[true,undefined],[undefined,[1]],[true,undefined]]);
    // The batch keeps the declaration, and its scribe reads it where a named item shows its sources.
    const batch=e.store.get(e.unsent.send(s.token,m.memoir,key()).batches[0].batch)!;
    assert.deepEqual(batch.data.items.map((i:any)=>[i.item,i.own,i.sources?.length]),[[1,true,undefined],[2,undefined,1],[3,true,undefined]]);
    assert.equal(batch.data.sources.length,4,'one supplied source and each item as its sender\'s testimony');
    const scribe=worker(e,m.memoir,batch.id);prepare(e,scribe.token,m.index);
    const view=JSON.parse(e.batches.read(scribe.token).text);
    assert.deepEqual(view.items.map((i:any)=>i.sources),['own account',view.items[1].sources,'own account']);assert.equal(view.items[1].sources.length,1);
    // Two sources waiting, neither named.
    e.unsent.source(s.token,m.memoir,{title:'Fictional rota',content:'Mara opens on Sundays.'},key());e.unsent.source(s.token,m.memoir,{title:'Fictional note',content:'The gate is locked.'},key());
    assert.match(contribute('own account').note!,/^Item 4 is recorded as your own account\. Sources 2, 3 wait unsent and no item names them: if item 4 relies on one, remove the item and add it again with the number in sources\.$/);
    // An already-sent number is still nameable, as before.
    assert.deepEqual(contribute([3,1]),{item:5,sources:[1,3]});
  }finally{e.close();}
});

test('the low-level add owes no statement, so messages, feedback and internal reports are unchanged',()=>{
  const f=fixture(),{e,m,s}=f;try{
    assert.deepEqual(e.unsent.add(s.token,m.memoir,{kind:'report',text:'A fictional observation.'},key()),{item:1});
    assert.deepEqual(Object.keys(e.store.get(`unsent:${s.session}:${m.memoir}`)!.data.items[0]).sort(),['added','item','kind','pages','text']);
    // A scribe's own report cannot name sources and owes nothing; it may still say own account.
    const scribe=worker(e,m.memoir);prepare(e,scribe.token,m.index);
    assert.deepEqual(e.unsent.contribute(scribe.token,m.memoir,{text:'A fictional scribe observation.'},key()),{item:1});
    assert.deepEqual(e.unsent.contribute(scribe.token,m.memoir,{text:'Another.',sources:'own account'},key()),{item:2,sources:'own account'});
    assert.throws(()=>e.unsent.contribute(scribe.token,m.memoir,{text:'A third.',sources:'elsewhere'},key()),refusal('item_source',/Only a contribution names sources/));
  }finally{e.close();}
});

test('through the outside tools: contribute without a readable sources is refused with the rule, the schema and the teaching page',async()=>{
  const {e,a}=setup();try{
    const b=new MemoryBridge(e,a.token,true),tool=new MemoirTool({list:async()=>({tools:b.list()}),call:async(name,args,context,k)=>b.call(name,args,context,k)});
    const call=async(name:string,args:any)=>JSON.parse((await tool.call(name,{memoir:'memoir',...args},'bridge',key())).content[0].text);
    b.call('startup',{},'bridge',key());b.call('read',{memoir:'memoir',page:'index'},'bridge',key());
    for(const [args,fault] of [[{},' Missing argument: sources.'],[{sources:[]},' Invalid value for sources.'],[{sources:'own_account'},' Invalid value for sources.'],[{sources:[0]},' Invalid value for sources.'],[{sources:['b-abc123']},' Invalid value for sources.'],[{sources:['s-abc123']},' Invalid value for sources.']] as const){
      const refused=await call('contribute',{text:'A fictional claim.',...args});
      assert.equal(refused.error,'invalid_arguments');
      assert.equal(refused.message,'Nothing was added. A contribution says what it rests on, in sources. If any of it comes from something you read, such as a person’s words, an email, a file or a page, add that original’s exact passage with source and give the numbers, such as sources:[1,2]. Numbers stay valid after sending only in this context and memoir. Elsewhere the same number can mean another source. If all of it is what you did, observed or concluded yourself, say sources:"own account".'+fault);
      assert.ok(refused.required.includes('sources'));assert.match(refused.arguments.sources.description,/"own account" when all of it is what you did, observed or concluded yourself/);
      assert.deepEqual(refused.teaching,{memoir:'system',page:'report-help'});
    }
    assert.deepEqual((await call('unsent',{})).items,[]);
    // Another fault of contribute keeps the general sentence.
    assert.match((await call('contribute',{sources:'own account'})).message,/^These arguments do not match contribute\. Nothing was done\./);
    assert.deepEqual(await call('contribute',{text:'I ran the fictional check; it passed.',sources:'own account'}),{item:1,sources:'own account'});
    assert.deepEqual((await call('unsent',{})).items[0].sources,'own account');
    const help=await call('help',{command:'contribute'});assert.ok(help.required.includes('sources'));assert.match(help.arguments.sources.description,/only in this context and memoir, even after a send/);
  }finally{e.close();}
});

test('the editor owes the statement for its private memory, not for ordinary contributions',async()=>{
  const {e,m,a}=setup();try{
    const mgr=editor(e,m.memoir,a.token),tools=workerTools(e,mgr.token,'editor'),contributeTool=tools.find(t=>t.name==='contribute')!;
    const call=async(args:any)=>JSON.parse((await contributeTool.execute(key(),await contributeTool.prepareArguments!(args)) as any).content[0].text);
    assert.equal(((contributeTool.parameters as any).required??[]).includes('sources'),false,'optional in the schema: ordinary contributions name nothing');
    const privateName=e.memoirLabel(m.memoir,m.editor);
    await assert.rejects(call({memoir:privateName,text:'The owner wants the tools page kept short.'}),(error:any)=>{
      const detail=JSON.parse(error.message);return error.code==='item_support'&&detail.given==='nothing'&&/say sources:"own account"\./.test(detail.message);});
    assert.ok((await call({memoir:privateName,text:'I split the tools page because it had grown past one screen.',sources:'own account'})).item);
    e.unsent.source(mgr.token,m.editor,{title:'Fictional owner message, 2026-10-19',content:'Keep the tools page short.'},key());
    assert.ok((await call({memoir:privateName,text:'The owner wants the tools page kept short.',sources:[1]})).item);
    assert.deepEqual(e.unsent.list(mgr.token,m.editor).items.map(i=>i.sources),['own account',[1]]);
    // Ordinary contributions: nothing owed; own account accepted; a number refused as before.
    assert.ok((await call({text:'A fictional observation about the ordinary index.'})).item);
    assert.ok((await call({text:'Another fictional observation.',sources:'own account'})).item);
    await assert.rejects(call({text:'A third.',sources:[1]}),{code:'item_source'});
  }finally{e.close();}
});
