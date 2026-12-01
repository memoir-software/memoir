/** Scripted end-to-end suite for Memoir 0.2 (#551), part 1: sending. An
 * outside AI calls only the Memoir MCP client's `/v1/mcp`; scribes run on the real runner with a
 * scripted model (e2e-fixture.ts). Assertions check behavior and result
 * shapes, never teaching wording. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {waitLimits} from '../src/batch-wait.ts';
import {instance,Outside} from './e2e-fixture.ts';
import {markdown} from './helpers.ts';

const keys=(value:any)=>Object.keys(value).sort();
const batchId=/^b-[a-z0-9]{6}$/;

test('one report keeps knowledge and feedback together; messages reach their recipients and observations become issues',async()=>{
  const notice='From next month the shop opens at 6:30 on weekdays.';
  const x=await instance({choices:{saveItem:item=>item.text.startsWith('The shop opens')}});try{
    const owner=x.outside(),apprentice=x.outside(x.contributor.token);await owner.startup();await apprentice.startup();
    await owner.call('source',{memoir:'memoir',title:'Fictional staff notice, October 2026',excerpt:notice});
    await owner.call('contribute',{memoir:'memoir',text:'The shop opens at 6:30 on weekdays from next month.',pages:['index'],sources:[1]});
    await owner.call('contribute',{memoir:'memoir',text:'The index does not say who unlocks the shop.',sources:'own account'});
    await owner.call('message',{memoir:'memoir',text:'Please decide whether the weekend hours need their own page.'});
    await owner.call('message',{memoir:'memoir',text:'Thank you for the oven report.',to:'Fictional apprentice'});
    // Only the owner messages: an ordinary account has no message command and escalates through a report.
    assert.equal((await apprentice.raw('message',{memoir:'memoir',text:'Please reorganize.'})).json.error,'unknown_command');
    await apprentice.call('contribute',{memoir:'memoir',text:'The oven page does not name the emergency line.',sources:'own account'});

    const sent=await owner.call('send',{memoir:'memoir'});
    assert.deepEqual(sent.batches.map((b:any)=>[b.kind,b.items]),[['report',[1,2]]]);
    assert.deepEqual(sent.delivered,[3,4]);
    const peer=await apprentice.call('send',{memoir:'memoir'});
    await x.settle();assert.deepEqual(x.errors,[]);

    // The memory scribe saved the item on the index, which the owner now reads.
    const memory=await owner.call('wait',{batch:sent.batches[0].batch});
    assert.equal(memory.progress,'completed');assert.equal(memory.outcome,'success');
    assert.deepEqual(memory.published.map((p:any)=>p.pages),[['index']]);
    assert.match((await owner.raw('read',{memoir:'memoir',page:'index'})).text,/opens at 6:30 on weekdays/);
    // The report scribe answered each reporter and sent one outcome per report to the editor.
    for(const [ai,batch] of [[owner,sent.batches[0].batch],[apprentice,peer.batches[0].batch]] as const)
      assert.equal((await ai.call('wait',{batch})).progress,'completed');
    const editorInbox=await owner.call('editor_inbox',{memoir:'memoir'});
    assert.equal(editorInbox.length,1);
    assert.equal(x.e.store.list('message').filter(m=>m.data.kind==='outcome').length,0);
    assert.equal(x.e.store.list('curation-issue').length,3);
    assert.equal(x.e.store.list('publication').length,1);

    // A later ordinary reader uses its own context and follows the delivered citation.
    const reader=x.outside(x.contributor.token);await reader.startup();
    assert.notEqual(reader.context,apprentice.context);
    const page=await reader.raw('read',{memoir:'memoir',page:'index'});
    assert.equal(page.isError,false,page.text);
    const reference=/opens at 6:30 on weekdays from next month\.\[\^([^\]]+)\]/.exec(page.text)?.[1];
    assert.ok(reference,'The later reader must receive the saved claim with its source reference.');
    const cited=await reader.call('source_reference',{memoir:'memoir',page:'index',reference});
    assert.equal(cited.source.content,notice);

    // The account's message waits unprocessed until marked done; reading it is not handling it.
    const box=await apprentice.call('inbox',{});
    assert.equal(box.messages.count,1);assert.equal(box.messages.items[0].title,'Thank you for the oven report.');
    assert.deepEqual(await apprentice.call('message_done',{message:box.messages.items[0].id}),{message:box.messages.items[0].id,status:'done'});
    assert.equal((await apprentice.call('inbox',{})).messages.count,0);
    assert.equal((await owner.call('inbox',{})).messages.count,0,'the owner\'s own message went to the editor, not to the owner');
  }finally{await x.close();}
});

test('a refused fictional report draft identifies the first failed scripted tool call',async t=>{
  const x=await instance({choices:{saveItem:()=>true}});
  try{
    const draft=x.e.draft.bind(x.e);
    t.mock.method(x.e,'draft',(token:string,page:string|null,_body:string,key:string)=>
      draft(token,page,markdown('Index','Too short.'),key));
    const diagnostic=t.mock.method(console,'error',()=>{});
    const writer=x.outside();await writer.startup();
    await writer.call('source',{memoir:'memoir',title:'Fictional staff notice',excerpt:'The bakery opens at 6:30 on weekdays.'});
    await writer.call('contribute',{memoir:'memoir',text:'The bakery opens at 6:30 on weekdays.',sources:[1]});
    await writer.call('send',{memoir:'memoir'});
    await x.settle();

    const [message]=diagnostic.mock.calls.flatMap(call=>call.arguments).map(String)
      .filter(line=>line.startsWith('report fixture tool call'));
    assert.match(message??'',/^report fixture tool call 5 \(draft_write\): expected success, received narrative\./);
    assert.match(message,/opening_too_short/);
    assert.equal(x.e.store.list('publication').length,0);
  }finally{await x.close();}
});

test('unsent items: add, remove, send, sent and wait return lean results',async t=>{
  const x=await instance({gate:true,choices:{saveItem:item=>item.item===1}});
  try{
    const ai=x.outside();await ai.startup();
    // A memory item is its sender's testimony: no warning without a source.
    assert.deepEqual(await ai.call('contribute',{memoir:'memoir',text:'Flour orders now close on Tuesday noon.',sources:'own account'}),{item:1,sources:'own account'});
    assert.deepEqual(await ai.call('source',{memoir:'memoir',title:'Fictional supplier letter, October 2026',excerpt:'Orders must now reach us by Tuesday noon.'}),{source:1});
    assert.deepEqual(await ai.call('contribute',{memoir:'memoir',text:'A mistaken concern.',sources:[1]}),{item:2,sources:[1]});
    assert.deepEqual(await ai.call('unsent',{memoir:'memoir',remove:{item:2}}),{removed:{item:2}});
    assert.equal((await ai.raw('unsent',{memoir:'memoir',remove:{item:2}})).json.error,'unsent_entry');
    // Numbering continues after a removal: deletion and adding again is the only edit.
    assert.deepEqual(await ai.call('contribute',{memoir:'memoir',text:'The supplier page still says Wednesday.',pages:['index'],sources:[1]}),{item:3,sources:[1]});
    const listed=await ai.call('unsent',{memoir:'memoir'});
    assert.deepEqual(keys(listed),['characters','items','limit','sources']);
    assert.deepEqual(listed.items,[{item:1,kind:'report',text:'Flour orders now close on Tuesday noon.',sources:'own account'},
      {item:3,kind:'report',text:'The supplier page still says Wednesday.',pages:['index'],sources:[1]}]);
    assert.deepEqual(listed.sources,[{source:1,title:'Fictional supplier letter, October 2026',characters:41}]);

    const sent=await ai.call('send',{memoir:'memoir'});
    assert.deepEqual(keys(sent),['batches','delivered']);assert.deepEqual(sent.delivered,[]);
    assert.deepEqual(sent.batches.map(keys),[['batch','items','kind']]);
    assert.ok(sent.batches.every((b:any)=>batchId.test(b.batch)));
    assert.deepEqual(sent.batches.map((b:any)=>[b.kind,b.items]),[['report',[1,3]]]);
    assert.equal((await ai.raw('send',{memoir:'memoir'})).json.error,'nothing_unsent');
    assert.deepEqual((await ai.call('unsent',{memoir:'memoir'})).items,[]);
    const listing=await ai.call('sent',{memoir:'memoir'});
    assert.deepEqual(keys(listing),['batches','meanings','next']);
    assert.deepEqual(listing.batches.map((b:any)=>b.batch).sort(),sent.batches.map((b:any)=>b.batch).sort());
    assert.deepEqual(listing.batches.map(keys),[['batch','items','kind','progress','sent']]);

    // While the scribes are held, a wait holds until its 50-second bound, on
    // mocked time, then returns with the instruction to call again.
    await x.host.reconcile();assert.equal(waitLimits.boundMs,50_000);
    t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
    const from=Date.now();let returned:number|undefined;
    const held=ai.call('wait',{batch:sent.batches[0].batch}).then(r=>{returned=Date.now();return r;});
    for(let step=0;returned===undefined&&step<120;step++){
      for(let n=0;n<5;n++)await new Promise(r=>setImmediate(r));
      if(returned===undefined)t.mock.timers.tick(1_000);
    }
    const pending=await held;t.mock.timers.reset();
    assert.ok(returned!-from>=50_000&&returned!-from<=60_000,`held ${returned!-from} ms of mocked time`);
    assert.ok(['queued','processing'].includes(pending.progress));assert.equal(typeof pending.next,'string');
    // A new wait wakes when the reply is recorded.
    const waiting=ai.call('wait',{batch:sent.batches[0].batch});
    x.release();const done=await waiting;await x.host.idle();assert.deepEqual(x.errors,[]);
    assert.deepEqual(keys(done),['batch','meaning','outcome','progress','published','reply']);
    assert.equal(done.progress,'completed');assert.match(done.reply,/Item 1: saved/);
    // Waiting again observes the same answer: no new task and no model turn.
    const [tasks,turns]=[x.started.length,x.turns.count];
    assert.deepEqual(await ai.call('wait',{batch:sent.batches[0].batch}),done);
    assert.equal(x.started.length,tasks);assert.equal(x.turns.count,turns);
    // Another account cannot wait on this account's batch.
    const other=x.outside(x.contributor.token);await other.startup();
    assert.equal((await other.raw('wait',{batch:sent.batches[0].batch})).json.error,'unavailable');
  }finally{await x.close();}
});

test('after compaction the AI starts a new context; earlier unsent items stay with the old one and idle sending still sends them',async()=>{
  const x=await instance();try{
    const ai=x.outside();await ai.startup();const before=ai.context!;
    await ai.call('contribute',{memoir:'memoir',text:'Raised before compaction.',sources:'own account'});
    // Calls without the ID, or with an invented one, are refused.
    assert.equal((await ai.raw('unsent',{memoir:'memoir'},null)).json.error,'context_required');
    assert.equal((await ai.raw('unsent',{memoir:'memoir'},'c-zzzzzz')).json.error,'context_unknown');
    const restarted=await ai.startup();const after=ai.context!;
    assert.notEqual(after,before);assert.match(restarted.text,/^Context ID: c-/);
    // The new context starts empty and may contribute at once: its startup delivered the index.
    assert.deepEqual((await ai.call('unsent',{memoir:'memoir'})).items,[]);
    assert.deepEqual(await ai.call('contribute',{memoir:'memoir',text:'Raised after compaction.',sources:'own account'}),{item:1,sources:'own account'});
    assert.deepEqual((await ai.raw('unsent',{memoir:'memoir'},before)).json.items.map((i:any)=>i.text),['Raised before compaction.']);
    const sent=await ai.call('send',{memoir:'memoir'});
    // The abandoned context goes idle and its items are sent in a batch of their own.
    x.advance(31*60_000);await ai.call('status',{memoir:'memoir'});await x.settle();
    const batches=x.e.store.list('batch');assert.equal(batches.length,2);
    const old=batches.find(b=>b.id!==sent.batches[0].batch)!;
    assert.deepEqual(old.data.items.map((i:any)=>i.text),['Raised before compaction.']);
    assert.notEqual(old.data.context,x.e.store.get(sent.batches[0].batch)!.data.context,'a batch never spans contexts');
    // The new context lists both; the old context ID would carry the one-time notice.
    assert.deepEqual((await ai.call('sent',{memoir:'memoir'})).batches.map((b:any)=>b.batch).sort(),batches.map(b=>b.id).sort());
    const told=await ai.raw('status',{memoir:'memoir'},before);
    assert.equal(told.notices.length,1);assert.ok(told.notices[0].includes(old.id));
    assert.deepEqual(x.errors,[]);
  }finally{await x.close();}
});

// The retired same-Store multi-memoir bundle is covered at the supported
// independent-unit boundary by memoir-client and v04-unit-chains.

test('a refusal is one flat object with its detail beside message',async()=>{
  const x=await instance();try{
    const ai=x.outside();await ai.startup();
    const refused=(await ai.raw('send',{memoir:'memoir'})).json;
    assert.equal(refused.error,'nothing_unsent');
    assert.throws(()=>JSON.parse(refused.message),'message is prose, not nested JSON');
  }finally{await x.close();}
});
