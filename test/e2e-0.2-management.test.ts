/** Scripted end-to-end tests of editor intake, private saving and test-mode feedback. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {instance,type Instance,type ScribeChoices} from './e2e-fixture.ts';
import {resolveHandle} from '../src/handles.ts';

function batchId(x:Instance,handle:string){
  const batch=resolveHandle(x.e.store,handle);
  assert.ok(typeof batch==='string');
  return batch;
}

test('editor activity starts at three retained observations on the same page',async()=>{
  const reports=[
    ['Who unlocks the shop in the morning?','A reader could not find the opening routine.'],
    ['Two notices give different opening hours.','Opening hours conflict between two notices; a decision is needed.'],
    ['The weekday opening hours on the index match the door sign.','A reader confirmed the weekday hours on the index.'],
  ];
  const x=await instance({choices:{outcome:report=>reports.find(([text])=>text===report.text)![1]}});
  try{
    const owner=x.outside(),apprentice=x.outside(x.contributor.token);await owner.startup();await apprentice.startup();
    for(const [i,[text,outcome]] of reports.entries()){
      await apprentice.call('contribute',{memoir:'memoir',text,pages:['index'],sources:'own account'});
      const sent=(await apprentice.call('send',{memoir:'memoir'})).batches[0];
      await x.settle();assert.deepEqual(x.errors,[]);
      const reply=await apprentice.call('wait',{batch:sent.batch});
      assert.deepEqual([reply.progress,reply.outcome],['completed','success']);
      assert.deepEqual(Object.keys(reply).sort(),['batch','meaning','outcome','progress','reply']);
      const batch=batchId(x,sent.batch);
      const issue=x.e.store.list('curation-issue',{parent:x.m.index}).find(issue=>issue.data.batch===batch)!;
      assert.deepEqual([issue.state,issue.data.observation,issue.data.outcome,issue.data.items],['pending',text,outcome,sent.items]);
      const task=x.e.store.get(issue.data.task)!;
      assert.equal(task.data.batch,batch);
      assert.equal(x.e.store.get(batch)!.data.items[0].text,text);
      const inspected=await owner.call('task_inspect',{memoir:'memoir',task:task.id});
      assert.deepEqual([inspected.batch,inspected.state],[sent.batch,'finished']);
      assert.equal((await owner.call('editor_status',{memoir:'memoir'})).eligibility.eligible,i===2);
    }
    assert.deepEqual(x.e.editor.candidates(x.m.memoir).map(({kind,page,issues})=>[kind,page,issues?.length]),[['issues',x.m.index,3]]);
    assert.deepEqual(await owner.call('editor_inbox',{memoir:'memoir'}),[]);
    assert.equal((await apprentice.raw('editor_inbox',{memoir:'memoir'})).json.error,'unknown_command');
  }finally{await x.close();}
});

test('the owner saves a sourced contribution privately and sends direction to the editor',async()=>{
  const excerpt='Keep supplier pages short; one page per supplier.';
  const contribution='The owner wants one short page per supplier.';
  const direction='Check that the fictional index names every supplier page.';
  const x=await instance({choices:{saveItem:item=>item.text===contribution}});
  try{
    const owner=x.outside(),apprentice=x.outside(x.contributor.token);await owner.startup();await apprentice.startup();
    const privateMemoir='memoir-editor-memory';
    await owner.call('source',{memoir:privateMemoir,title:'Fictional owner direction, October 20, 2026',excerpt});
    assert.deepEqual(await owner.call('contribute',{memoir:privateMemoir,text:contribution,pages:['index'],sources:[1]}),{item:1,sources:[1]});
    assert.deepEqual((await owner.call('unsent',{memoir:'memoir'})).items,[]);
    const sent=await owner.call('send',{memoir:privateMemoir});
    assert.deepEqual(sent.batches.map((b:any)=>b.kind),['report']);
    const {batch}=sent.batches[0];
    const stored=x.e.store.get(batchId(x,batch))!;
    assert.equal(stored.memoir,x.m.editor);

    // A member cannot address the private memoir. The retired selector is refused.
    const unknown=(await apprentice.raw('contribute',{memoir:'no-such-memoir',text:'x',sources:'own account'})).json;
    assert.deepEqual((await apprentice.raw('contribute',{memoir:privateMemoir,text:'x',sources:'own account'})).json,unknown);
    assert.equal(unknown.error,'memoir_required');
    const retired=(await apprentice.raw('contribute',{memoir:'memoir',memory:'editor',text:'x',sources:'own account'})).json;
    assert.equal(retired.error,'invalid_arguments');
    assert.match(retired.message,/memory is retired: name the memoir instead, such as personal-editor-memory\./);

    await x.settle();assert.deepEqual(x.errors,[]);
    const saved=await owner.call('wait',{memoir:privateMemoir,batch});
    assert.equal((await owner.raw('wait',{memoir:'memoir',batch})).json.error,'unavailable');
    assert.deepEqual(await owner.call('wait',{batch}),saved);
    assert.equal(saved.progress,'completed');assert.match(saved.reply,/Item 1: saved/);
    const editorIndex=x.e.store.get(x.m.editor)!.data.index,source=x.e.store.get(stored.data.sources[0])!;
    assert.equal(source.memoir,x.m.editor);assert.equal(source.data.content,excerpt);
    const privateBody=x.e.store.get(editorIndex)!.data.body;
    assert.ok(privateBody.includes(contribution));assert.ok(privateBody.includes(source.id));
    assert.doesNotMatch(x.e.store.get(x.m.index)!.data.body,/supplier/);
    assert.equal((await apprentice.raw('wait',{batch})).json.error,'unavailable');

    await owner.call('message',{memoir:'memoir',text:direction});
    const delivered=await owner.call('send',{memoir:'memoir'});
    assert.equal(delivered.delivered.length,1);assert.deepEqual(delivered.batches,[]);
    const inbox=await owner.call('editor_inbox',{memoir:'memoir'});
    assert.deepEqual(inbox.map((entry:any)=>[entry.kind,entry.information]),[['message',direction]]);
    assert.equal((await owner.call('editor_status',{memoir:'memoir'})).eligibility.eligible,true);
    assert.equal((await apprentice.raw('editor_inbox',{memoir:'memoir'})).json.error,'unknown_command');
    assert.equal((await apprentice.call('inbox',{})).messages.count,0);
  }finally{await x.close();}
});

test('the editor saves privately, receives the reply and hands off to a session that reads the finding',async()=>{
  const direction='Two opening-hours notices disagree. Keep a table that distinguishes the seasons.';
  const learned='Keep one seasonal table to distinguish the opening hours the owner described.';
  const results:any[]=[];let saved='';
  const editor:NonNullable<ScribeChoices['editor']>=(e,task,session)=>{
    const memory=e.editor.opening(task).editorMemory;
    if(session!==1)return [
      ()=>({name:'read',arguments:{page:memory.index}}),
      ({last})=>{assert.equal(last.status,'delivered');saved=last.markdown;return {name:'task_finish',arguments:{outcome:'success',completion:'Read and confirmed the saved seasonal finding.'}};}
    ];
    let message='',original='';
    return [
      ()=>({name:'read',arguments:{page:memory.index}}),
      ()=>({name:'editor_inbox',arguments:{}}),
      ({last})=>{assert.equal(last.messages.length,1);message=last.messages[0].id;return {name:'editor_message_read',arguments:{message}};},
      ({last})=>{original=last.information;assert.equal(original,direction);return {name:'editor_consider',arguments:{text:'Keep the distinction by season when organizing the hours.'}};},
      ()=>({name:'task_scratchpad',arguments:{text:'Save the decision with the owner’s exact words. The next session should check the saved text.'}}),
      ()=>({name:'source',arguments:{memoir:memory.memoir,title:'Fictional owner instruction about opening hours',excerpt:original}}),
      ()=>({name:'contribute',arguments:{memoir:memory.memoir,text:learned,pages:['index'],sources:[1]}}),
      ()=>({name:'session_handoff',arguments:{text:'Check the seasonal finding.'},expectError:'editor_saving_unsent'}),
      ({last})=>{results.push(last);return {name:'send',arguments:{memoir:memory.memoir}};},
      ({last})=>{results.push(last);return {name:'wait',arguments:{batch:last.batches[0].batch}};},
      ({last})=>{results.push(last);return {name:'read',arguments:{page:memory.index}};},
      ()=>({name:'session_handoff',arguments:{text:'The seasonal finding is saved in editor memory. Read it and check the decision.'}})
    ];
  };
  // With one slot, the private saving task runs while its editor waits.
  const x=await instance({editor:true,capacity:1,choices:{editor,saveItem:item=>item.text===learned}});
  try{
    const owner=x.outside(),apprentice=x.outside(x.contributor.token);await owner.startup();await apprentice.startup();
    const publicBefore=x.e.store.get(x.m.index)!.data.body;
    await owner.call('message',{memoir:'memoir',text:direction});
    await owner.call('send',{memoir:'memoir'});
    await x.settle();assert.deepEqual(x.errors,[]);
    const [refusal,sent,waited]=results;
    assert.equal(refusal.error,'editor_saving_unsent');
    assert.deepEqual(sent.batches.map((b:any)=>b.kind),['report']);
    const batch=x.e.store.get(batchId(x,sent.batches[0].batch))!;
    assert.equal(batch.memoir,x.m.editor);
    assert.equal(waited.progress,'completed');assert.match(waited.reply,/Item 1: saved/);
    const source=x.e.store.get(batch.data.sources[0])!;
    assert.equal(source.memoir,x.m.editor);assert.equal(source.data.content,direction);
    assert.ok(saved.includes(learned));
    assert.equal(x.e.store.get(x.m.index)!.data.body,publicBefore);
    const hidden=await apprentice.raw('read',{memoir:'memoir-editor-memory',page:'index'});
    const unknown=await apprentice.raw('read',{memoir:'no-such-memoir',page:'index'});
    assert.equal(hidden.isError,true);assert.deepEqual(hidden.json,unknown.json);
    const [task,report,successor]=x.started;
    assert.equal(x.started.length,3);assert.equal(successor,task);
    assert.equal(x.e.store.get(report)!.memoir,x.m.editor);
    assert.match(x.e.store.get(task)!.data.handoff,/saved in editor memory/);
    assert.equal(x.e.store.get(task)!.state,'finished');assert.equal(x.e.store.list('session',{parent:task}).length,2);
  }finally{await x.close();}
});

test('test mode: feedback is an unsent-item kind, and a send without any reminds once',async()=>{
  const plain=await instance();try{
    const ai=plain.outside();await ai.startup();
    assert.equal((await ai.raw('feedback',{memoir:'memoir',text:'Not in test mode.'})).json.error,'unknown_command');
  }finally{await plain.close();}
  const x=await instance({testMode:true});try{
    const ai=x.outside();await ai.startup();
    assert.equal((await ai.call('status',{memoir:'memoir'})).testMode.enabled,true);
    await ai.call('contribute',{memoir:'memoir',text:'The supplier page seems stale.',sources:'own account'});
    const first=await ai.call('send',{memoir:'memoir'});
    assert.deepEqual(Object.keys(first).sort(),['batches','delivered','reminder']);assert.equal(typeof first.reminder,'string');
    assert.deepEqual(await ai.call('feedback',{memoir:'memoir',text:'The unsent page answered my question about removal.'}),{item:2});
    assert.deepEqual(await ai.call('send',{memoir:'memoir'}),{batches:[],delivered:[2]});
    assert.deepEqual(x.e.feedbackStore.list('developer-feedback').map(f=>f.data.text),['The unsent page answered my question about removal.']);
    await ai.call('contribute',{memoir:'memoir',text:'A later concern.',sources:'own account'});
    assert.equal((await ai.call('send',{memoir:'memoir'})).reminder,undefined,'reminded once: the reflection was sent');
    // A fresh context is reminded again until it sends its own.
    const fresh=x.outside();await fresh.startup();
    await fresh.call('contribute',{memoir:'memoir',text:'Another context\'s concern.',sources:'own account'});
    assert.equal(typeof (await fresh.call('send',{memoir:'memoir'})).reminder,'string');
    await x.settle();assert.deepEqual(x.errors,[]);
  }finally{await x.close();}
});
