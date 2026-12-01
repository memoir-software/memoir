import {oldSavingSetting} from './helpers.ts';
/** Scripted end-to-end suite for Memoir 0.2 (#551), part 2: idle sending,
 * held batches, scheduler capacity and the absence of idle work. Deadlines
 * expire on the test's engine clock and mocked timers; nothing sleeps. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {instance} from './e2e-fixture.ts';

const minute=60_000;
const timer=(x:{host:unknown})=>(x.host as any).timer;
const turn=()=>new Promise(r=>setImmediate(r));

test('AUTO sends idle unsent items when the dispatcher\'s timer fires and tells the context once',async t=>{
  const x=await instance({choices:{saveItem:item=>item.item===1}});try{
    const ai=x.outside();await ai.startup();
    t.mock.timers.enable({apis:['setTimeout']});
    await ai.call('source',{memoir:'memoir',title:'Fictional staff notice, October 2026',excerpt:'Deliveries end at 17:00.'});
    await ai.call('contribute',{memoir:'memoir',text:'Deliveries end at 17:00.',sources:[1]});
    await x.host.reconcile();assert.ok(timer(x),'one timer for the idle deadline');
    x.advance(29*minute);t.mock.timers.tick(29*minute);await x.host.reconcile();
    assert.equal(x.e.store.list('batch').length,0,'not yet idle');
    x.advance(minute);t.mock.timers.tick(minute);
    // The runner keeps real timers; the deadline already fired.
    t.mock.timers.reset();await x.settle();assert.deepEqual(x.errors,[]);
    const [batch]=x.e.store.list('batch');assert.ok(batch);assert.equal(batch.data.kind,'report');
    assert.deepEqual(batch.data.items.map((item:any)=>item.text),['Deliveries end at 17:00.']);
    assert.ok(batch.data.sources.some((id:string)=>x.e.store.get(id)!.data.content==='Deliveries end at 17:00.'));
    assert.equal(x.e.store.list('publication').length,1);assert.match(x.e.page(x.m.index).body,/Deliveries end at 17:00/);
    assert.equal(timer(x),undefined,'nothing left to wake for');
    // The next call with this context ID carries one notice naming the batch; later calls none.
    const told=await ai.raw('unsent',{memoir:'memoir'});
    assert.deepEqual(told.json.items,[]);assert.equal(told.notices.length,1);assert.ok(told.notices[0].includes(batch.id));
    assert.deepEqual((await ai.raw('unsent',{memoir:'memoir'})).notices,[]);
    const reply=await ai.call('wait',{batch:batch.id});
    assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: saved/);
    assert.deepEqual(await ai.call('wait',{batch:batch.id}),reply);assert.equal(x.started.length,1);
    assert.equal(x.e.store.list('batch').length,1);assert.equal(x.e.store.list('publication').length,1);
  }finally{t.mock.timers.reset();await x.close();}
});

test('AUTO holds the complete refused report and sources while delivering developer feedback separately',async()=>{
  // No capacity: earlier memory batches stay unanswered.
  const x=await instance({capacity:0,testMode:true});try{
    const ai=x.outside();await ai.startup();
    // One session report is refused while ten earlier reports await replies.
    for(let i=0;i<10;i++){await ai.call('contribute',{memoir:'memoir',text:`Fact ${i}.`,sources:'own account'});await ai.call('send',{memoir:'memoir'});}
    const earlier=new Set(x.e.store.list('batch').map(b=>b.id));
    await ai.call('source',{memoir:'memoir',title:'Fictional held notice',excerpt:'The gate closes at six.'});
    await ai.call('contribute',{memoir:'memoir',text:'One fact too many.',sources:[1]});
    await ai.call('contribute',{memoir:'memoir',text:'The opening hours page seems stale.',sources:'own account'});
    const feedback='The fictional idle command was easy to use.';
    await ai.call('feedback',{memoir:'memoir',text:feedback});
    x.advance(30*minute);await x.settle();assert.deepEqual(x.errors,[]);
    assert.deepEqual(x.e.store.list('batch').filter(b=>!earlier.has(b.id)),[]);
    assert.deepEqual(x.e.feedbackStore.list('developer-feedback').map(r=>r.data.text),[feedback]);
    assert.equal(JSON.stringify(x.e.exportForAccount(x.contributor.token)).includes(feedback),false);
    // The next call, an account command here, carries the one notice.
    const told=await ai.raw('held',{}),held=told.json;
    assert.equal(held.count,1);assert.equal(held.items[0].refusal,'bulk_import_unsupported');
    assert.deepEqual(held.items[0].items.map((i:any)=>[i.item,i.kind,i.text]),[[11,'report','One fact too many.'],[12,'report','The opening hours page seems stale.']]);
    assert.deepEqual(held.items[0].sources.map((s:any)=>[s.title,s.characters]),[['Fictional held notice','The gate closes at six.'.length]]);
    assert.deepEqual(x.e.store.get(held.items[0].held)!.data.sources.map((s:any)=>[s.title,s.content]),[['Fictional held notice','The gate closes at six.']]);
    assert.equal(told.notices.length,1);assert.ok(told.notices[0].includes(held.items[0].held));
    assert.match(told.notices[0],/delivered item 13/);
    assert.deepEqual((await ai.raw('status',{memoir:'memoir'})).notices,[]);
    // Still unsendable: the refusal says why; discarding sends nothing.
    assert.equal((await ai.raw('held',{send:held.items[0].held})).json.error,'bulk_import_unsupported');
    assert.deepEqual(await ai.call('held',{discard:held.items[0].held}),{held:held.items[0].held,status:'discarded'});
    assert.equal(x.e.store.list('batch').length,10);assert.equal(x.e.feedbackStore.list('developer-feedback').length,1);
    assert.equal(x.started.length,0);assert.equal(x.turns.count,0);
  }finally{await x.close();}
});

test('An upgrade freezes previously private unsent items into the account\'s held batch, shown to a new context, sent or discarded only on request',async()=>{
  const x=await instance({choices:{saveItem:item=>item.item===1}});try{
    const owner=x.outside(),ai=x.outside(x.contributor.token);await owner.startup();await ai.startup();
    await ai.call('source',{memoir:'memoir',title:'Fictional supplier letter',excerpt:'Orders close on Tuesday noon.'});
    await ai.call('contribute',{memoir:'memoir',text:'Flour orders close on Tuesday noon.',sources:[1]});
    await ai.call('contribute',{memoir:'memoir',text:'The supplier page still says Wednesday.',sources:'own account'});
    oldSavingSetting(x.e,x.contributor.account);x.e.unsent.migrateSavingModes();await owner.call('status',{memoir:'memoir'});await x.settle();
    assert.equal(x.e.store.list('batch').length,0,'nothing is sent without the person');
    const told=await ai.raw('unsent',{memoir:'memoir'});
    assert.deepEqual(told.json.items,[],'the items left the unsent list');assert.equal(told.notices.length,1);
    // A new context of the same account is told at startup and lists it in its inbox.
    const later=x.outside(x.contributor.token),started=await later.startup();
    const box=await later.call('inbox',{});assert.equal(box.held.count,1);
    const held=box.held.items[0];assert.ok(told.notices[0].includes(held.held));assert.match([started.text,...started.notices].join('\n'),/held/i);
    assert.deepEqual(held.items.map((i:any)=>[i.item,i.kind]),[[1,'report'],[2,'report']]);
    assert.deepEqual(held.sources.map((s:any)=>s.title),['Fictional supplier letter']);
    assert.equal(held.refusal,undefined);
    // Another account cannot act on it; one call cannot both send and discard.
    assert.equal((await owner.raw('held',{send:held.held})).json.error,'unavailable');
    assert.equal((await later.raw('held',{send:held.held,discard:held.held})).json.error,'held_option');
    const sent=await later.call('held',{send:held.held});
    assert.deepEqual(sent.batches.map((b:any)=>[b.kind,b.items]),[['report',[1,2]]]);
    assert.deepEqual(await later.call('held',{send:held.held}),sent,'a repeated send returns the same batches');
    assert.equal((await later.raw('held',{discard:held.held})).json.error,'unavailable');
    assert.equal((await later.call('held',{})).count,0);
    await x.settle();assert.deepEqual(x.errors,[]);
    assert.equal(sent.batches.length,1);
    const reply=await later.call('wait',{batch:sent.batches[0].batch});
    assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: saved/);assert.match(reply.reply,/Item 2: no page change/);
    assert.deepEqual(await later.call('wait',{batch:sent.batches[0].batch}),reply);
    assert.equal(x.started.length,1);assert.equal(x.e.store.list('publication').length,1);
    assert.match(x.e.page(x.m.index).body,/Flour orders close on Tuesday noon/);
    // The batch keeps the context whose items it carries.
    assert.equal(x.e.store.get(sent.batches[0].batch)!.data.context,x.e.contexts.sessionsOf([x.contributor.token],(await x.serverContext(ai,x.contributor.token))!)[0]);

    // A second freeze, discarded: nothing in it is ever sent. The scribe
    // changed the index; the context still contributes without rereading (#986).
    await ai.call('contribute',{memoir:'memoir',text:'A concern the person decides to drop.',sources:'own account'});
    oldSavingSetting(x.e,x.contributor.account);x.e.unsent.migrateSavingModes();await x.settle();
    const dropped=(await later.call('held',{})).items[0].held;
    assert.deepEqual(await later.call('held',{discard:dropped}),{held:dropped,status:'discarded'});
    assert.equal((await later.raw('held',{send:dropped})).json.error,'unavailable');
    assert.deepEqual(await later.call('held',{discard:dropped}),{held:dropped,status:'discarded'});
    assert.equal(x.e.store.list('batch').length,1);assert.equal(x.e.store.list('publication').length,1);
  }finally{await x.close();}
});

test('scheduler capacity: at most capacity scribes run at once, started in sending order',async()=>{
  const x=await instance({capacity:2,gate:true});try{
    const ai=x.outside();await ai.startup();const batches:string[]=[];
    for(let i=0;i<5;i++){
      await ai.call('contribute',{memoir:'memoir',text:`Fictional concern number ${i+1}.`,sources:'own account'});
      batches.push((await ai.call('send',{memoir:'memoir'})).batches[0].batch);
    }
    await x.host.reconcile();await turn();
    assert.equal(x.executing,2);
    assert.deepEqual(x.started.map(task=>x.e.store.get(task)!.data.batch),batches.slice(0,2));
    assert.deepEqual(batches.map(b=>!!x.e.store.get(b)!.data.task),[true,true,false,false,false],'the rest wait unlaunched');
    x.release();await x.settle();assert.deepEqual(x.errors,[]);
    assert.deepEqual(x.started.map(task=>x.e.store.get(task)!.data.batch),batches);assert.equal(x.peak,2);
    for(const batch of batches)assert.equal((await ai.call('wait',{batch})).progress,'completed');
  }finally{await x.close();}
});

test('absence of work while idle: no task, model turn, timer or write when nothing is unsent, before and after processing',async t=>{
  const x=await instance({editor:true});try{
    t.mock.timers.enable({apis:['setTimeout']});
    const ai=x.outside();await ai.startup();await ai.raw('read',{memoir:'memoir',page:'index'});
    const day=24*60*minute;
    const quiet=async(label:string)=>{
      const [tasks,turns]=[x.started.length,x.turns.count];
      for(let i=0;i<5;i++)await x.host.reconcile();
      // A week without eligible work must cause no wakeup or writes.
      const writes=x.e.store.writes;
      for(let d=0;d<7;d++){
        assert.equal(timer(x),undefined,`${label}: no timer`);
        x.advance(day);t.mock.timers.tick(day);await x.host.reconcile();await x.host.idle();
      }
      assert.equal(x.e.store.writes,writes,`${label}: no write`);
      assert.equal(x.started.length,tasks,`${label}: no task`);assert.equal(x.turns.count,turns,`${label}: no model turn`);
      assert.equal(x.e.store.list('batch').length,label==='a fresh memoir'?0:1,`${label}: nothing sent`);
    };
    await quiet('a fresh memoir');
    assert.equal(x.started.length,0);assert.equal(x.turns.count,0);
    // One report with a handled outcome, processed; then nothing more happens.
    await ai.raw('read',{memoir:'memoir',page:'index'});
    await ai.call('contribute',{memoir:'memoir',text:'The index does not say who unlocks.',sources:'own account'});
    const {batches:[sent]}=await ai.call('send',{memoir:'memoir'});
    t.mock.timers.reset();await x.settle();assert.deepEqual(x.errors,[]);
    assert.equal((await ai.call('wait',{batch:sent.batch})).progress,'completed');
    assert.equal(x.started.length,1,'only the report scribe ran: a handled outcome does not wake the editor');
    t.mock.timers.enable({apis:['setTimeout']});await x.host.reconcile();
    await quiet('after processing');
    // Reading while idle starts nothing either.
    const [tasks,turns]=[x.started.length,x.turns.count];
    await ai.raw('read',{memoir:'memoir',page:'index'});await ai.call('sent',{memoir:'memoir'});await x.host.reconcile();await x.host.idle();
    assert.equal(x.started.length,tasks);assert.equal(x.turns.count,turns);
  }finally{t.mock.timers.reset();await x.close();}
});
