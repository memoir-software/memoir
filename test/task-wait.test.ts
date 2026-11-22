import {fixtureEditor} from '../tools/fixture-editor.ts';
/** task_wait on unfinished work: an editor may wait on any task it may
 * inspect (#123), and a released wait names why (#531). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {latestProtectionRefusal} from '../tools/direct-editor-trial.ts';
import {Engine} from '../src/engine/core.ts';
import {row} from '../src/store.ts';
import {waitLimits} from '../src/batch-wait.ts';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {setup,prepare,fixtureScribe,worker,runWorker} from './helpers.ts';
const key=()=>crypto.randomUUID();
const model:Model<Api>={id:'mock-editor',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const call=(name:string,args:any)=>()=>({name,arguments:args});
function script(actions:((c:any)=>{name:string;arguments:any})[]){let n=0;return (_:any,c:any)=>{const action=actions[n++]?.(c);assert.ok(action,'Unexpected additional model turn');const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'call-'+n,...action}],api:'openai-responses',provider:'simulation',model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;};}

function editorFixture(){
  const f=setup(),{e,m}=f;
  const l=fixtureEditor(e,m.memoir,'Inspect the fictional workshop navigation.');
  const mgr=e.tasks.start(l.task,key(),key());prepare(e,mgr.token,mgr.entry);
  for(const page of mgr.required)prepare(e,mgr.token,page);
  return {...f,mgr:{...mgr,task:l.task!}};
}
const automatic=(e:Engine,memoir:string)=>fixtureScribe(e,memoir,{assignment:'Integrate fictional evidence.'}).task;
const released=async(wait:Promise<any>)=>{let done=false;wait.then(()=>{done=true;},()=>{done=true;});await new Promise(r=>setImmediate(r));return done;};

test('aborting a pending wait removes subscriptions and cannot later receive a result',{timeout:60_000},async()=>{
  const {e,m,mgr}=editorFixture();try{
    const task=automatic(e,m.memoir),stop=new AbortController();let deliveries=0,subscriptions=0;
    for(const name of ['onWorkChange','onResourceChange'] as const){
      const subscribe=e[name].bind(e);e[name]=(listener:any)=>{subscriptions++;const off=subscribe(listener);return ()=>{subscriptions--;off();};};
    }
    const before=e.resultListeners.size;
    const waiting=e.tasks.childWait(mgr.token,task,read=>{deliveries++;return read();},stop.signal);
    const callbacks=[...e.resultListeners];
    assert.equal(await released(waiting),false);assert.equal(subscriptions,2);
    const rejected=assert.rejects(waiting,{name:'AbortError'});stop.abort();await rejected;
    assert.equal(e.resultListeners.size,before);assert.equal(subscriptions,0);
    assert.equal(getEventListeners(stop.signal,'abort').length,0);
    const t=e.store.get(task)!;t.state='finished';t.data.outcome='success';t.data.completion='Fictional work finished.';e.store.put(t);
    e.recheckTaskResults();for(const check of callbacks)check();
    assert.equal(deliveries,0,'cancelled waits do not record late receipt or result');
    await assert.rejects(e.tasks.childWait(mgr.token,task,read=>{deliveries++;return read();},stop.signal),{name:'AbortError'});
    assert.equal(deliveries,0,'already aborted calls have no effects');
    const completed=new AbortController(),result=await e.tasks.childWait(mgr.token,task,undefined,completed.signal);completed.abort();
    assert.equal(result.completion,'Fictional work finished.','a completed result survives later cancellation');
  }finally{e.close();}
});

test('an editor waits on another task it did not launch',{timeout:60_000},async context=>{
  const {e,m,mgr}=editorFixture();try{
    const reorganization=fixtureEditor(e,m.memoir,'Reorganize the fictional index.').task;
    const wait=e.tasks.childWait(mgr.token,reorganization,undefined,context.signal);
    assert.equal(await released(wait),false,'waiting holds while the task can proceed');
    const t=e.store.get(reorganization)!;t.state='finished';t.data.outcome='success';t.data.completion='Fictional reorganization done.';e.store.put(t);
    e.recheckTaskResults();
    const result=await wait;assert.equal(result.state,'finished');assert.equal(result.completion,'Fictional reorganization done.');
    // A finished automatic scribe returns its result at once.
    const w=worker(e,m.memoir);e.tasks.finish(w.token,'success','Saved fictional evidence.',key());
    assert.equal((await e.tasks.childWait(mgr.token,w.task)).completion,'Saved fictional evidence.');
  }finally{e.close();}
});

test('waiting stays within inspection authority: not the own task, another memoir, or for a non-editor',{timeout:60_000},async t=>{
  const {e,m,mgr}=editorFixture();try{
    await assert.rejects(e.tasks.childWait(mgr.token,mgr.task),{code:'unavailable'});
    const independent=setup();try{
    await assert.rejects(e.tasks.childWait(mgr.token,automatic(independent.e,independent.m.memoir)),{code:'unavailable'});
    }finally{independent.e.close();}
    // Ordinary report writers have no authority to wait on unrelated tasks.
    const r=worker(e,m.memoir);
    await assert.rejects(e.tasks.childWait(r.token,automatic(e,m.memoir),undefined,t.signal),{code:'unavailable'});
  }finally{e.close();}
});

test('a released wait names its reason, who acts next and any retry time, without alarm text',async()=>{
  const {e,m,mgr}=editorFixture();try{
    const wait=async(task:string)=>{const r=await e.tasks.childWait(mgr.token,task);assert.equal(r.processing,'attention_or_resource_pause');return r;};
    const retryAt=new Date(Date.now()+3600_000).toISOString();
    e.resources.put(row('resource','simulation','',{available:true,providerRetry:{nextRetryAt:retryAt,attempt:2}}));
    const pending=automatic(e,m.memoir);
    // A scheduled retry is waited through up to the wait bound, then returned (#762).
    const bound=waitLimits.boundMs;waitLimits.boundMs=50;let retrying;
    try{retrying=wait(pending);assert.equal(await released(retrying),false,'waiting holds through a scheduled retry');}finally{waitLimits.boundMs=bound;}
    assert.deepEqual(await retrying,{id:pending,state:'pending',processing:'attention_or_resource_pause',reason:'provider_retry_scheduled',next:'automatic_retry',nextRetryAt:retryAt});
    e.resources.put(row('resource','simulation','',{available:true}));
    const t=e.store.get(pending)!;t.data.processingPause={reason:'provider_retry',next:'automatic_retry',nextRetryAt:retryAt};e.store.put(t);
    waitLimits.boundMs=50;try{retrying=e.tasks.childWait(mgr.token,pending);assert.equal(await released(retrying),false);}finally{waitLimits.boundMs=bound;}
    const pendingRetry=await retrying;assert.equal(pendingRetry.state,'pending');assert.equal(pendingRetry.processingPause,undefined);delete t.data.processingPause;e.store.put(t);
    e.resources.put(row('resource','simulation','',{available:false}));
    assert.equal((await wait(pending)).reason,'provider_unavailable');
    e.resources.put(row('resource','simulation','',{available:true}));
    const budget=e.store.get(`budget:${m.memoir}`)!,balance=budget.data.balance;budget.data.balance=0;e.store.put(budget);
    assert.deepEqual(await wait(pending),{id:pending,state:'pending',processing:'attention_or_resource_pause',reason:'funds_exhausted',next:'owner_funding'});
    budget.data.balance=balance;e.store.put(budget);
    const sibling=automatic(e,m.memoir);
    e.tasks.alarm(pending,'Fictional private alarm detail.');
    // The alarm holds the memoir's processing, the waiting manager's included, never with the alarm text.
    for(const task of [pending,sibling])await assert.rejects(wait(task),(error:any)=>{
      assert.equal(error.code,'processing_paused');assert.doesNotMatch(error.message,/Fictional private/);return true;
    });
    assert.equal(e.store.get(pending)!.state,'fault');assert.equal(e.store.get(sibling)!.state,'pending');
  }finally{e.close();}
});

test('the compact task result offers full details as an optional follow-up',()=>{
  const {e,m,mgr}=editorFixture();try{
    const task=automatic(e,m.memoir),result=e.tasks.inspectResult(mgr.token,task);
    assert.equal('details' in result,false);
    assert.deepEqual(result.moreDetails,{operation:'task_inspect',arguments:{task,full:true},adds:'assignment, scratchpad, handoff and funding'});
    assert.equal('moreDetails' in e.tasks.inspectResult(mgr.token,task,true),false);
  }finally{e.close();}
});

test('an editor waiting on its sent batch hears why its own processing paused',async t=>{
  const {e,mgr}=editorFixture();try{
    const memory=e.memoir(e.session(mgr.token).memoir).data.editor;
    e.unsent.source(mgr.token,memory,{title:'Editor reasoning, fictional',content:'Navigation questions recur.'},key());
    e.unsent.add(mgr.token,memory,{kind:'report',text:'Navigation questions recur.'},key());
    const [sent]=(e.unsent.sendNow(mgr.token,key()) as any).batches;
    // A scheduled retry of its own processing is waited through up to the bound (#762).
    e.resources.put(row('resource','simulation','',{available:true,providerRetry:{nextRetryAt:new Date(Date.now()+3600_000).toISOString(),attempt:2}}));
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    const bound=waitLimits.boundMs;waitLimits.boundMs=50;let retrying;
    try{retrying=e.tasks.childWait(mgr.token,sent.batch);assert.equal(await released(retrying),false);t.mock.timers.tick(50);}finally{waitLimits.boundMs=bound;}
    assert.equal((await retrying).reason,'provider_retry_scheduled');e.resources.put(row('resource','simulation','',{available:true}));
    e.pauseProcessing();
    const r=await e.tasks.childWait(mgr.token,sent.batch);
    assert.equal(r.processing,'attention_or_resource_pause');assert.equal(r.reason,'processor_stopping');assert.equal(r.next,'processor_restart');
  }finally{e.close();}
});

test('a background editor runs beside another editor and waits without holding a call slot',{timeout:60_000},async()=>{
  const {e,m}=setup();try{
    const busy=fixtureEditor(e,m.memoir,'Inspect the fictional index.').task;
    const peer=e.tasks.start(busy,key(),key());prepare(e,peer.token,peer.entry);
    for(const page of peer.required)prepare(e,peer.token,page);
    const checks={original:'Read the supplied fictional context.',preservation:'No edits are proposed.',connections:'Existing routes retained.'};
    e.tasks.scratchpad(peer.token,'Inspect the index without changing it.',key());e.reorganizationCheck(peer.token,checks,key());e.reorganizationProtect(peer.token,[m.index],false,key());
    const l=fixtureEditor(e,m.memoir,'Inspect the fictional workshop structure.');
    assert.equal(e.store.get(busy)!.state,'running');assert.equal(e.store.get(l.task)!.data.role,'editor');
    const tasks=e.store.list('task').length;
    let active=0,during=-1,waited:any,refused:any,observedRefusal:string|undefined,afterWait=-1;
    const last=(c:any)=>JSON.parse(c.messages.findLast((x:any)=>x.role==='toolResult').content[0].text);
    const actions=[
      call('read',{page:'sys_index'}),call('read',{page:'sys_editor'}),call('read',{page:'sys_editor-work'}),call('read',{page:'index'}),
      call('read',{page:e.memoirLabel(m.memoir,m.editor)+':index'}),call('reorganization_check',{checks}),call('reorganization_protect',{pages:['index'],subtree:false}),
      (c:any)=>{refused=last(c);return {name:'task_wait',arguments:{task:busy}};},
      (c:any)=>{waited=last(c);afterWait=active;return {name:'task_inspect',arguments:{task:busy}};}
    ];
    await runWorker(e,l.task,{model,thinkingLevel:'medium',stream:script(actions),maxCalls:actions.length,contextCeiling:100000,charge:()=>1,
      acquireCall:async()=>{active++;observedRefusal??=latestProtectionRefusal(e,l.task,busy,m.index);return ()=>{active--;};},
      beforeOperation:name=>{if(name!=='task_wait')return;during=active;
        assert.equal(observedRefusal,e.store.get(l.task)!.data.activeSession);
        assert.equal(latestProtectionRefusal(e,l.task,l.task,m.index),undefined,'a different holder cannot release the trial gate');
        assert.equal(latestProtectionRefusal(e,l.task,busy,e.memoir(m.editor).data.index),undefined,'a different page cannot release the trial gate');
        // Simulate the other task completing while the runner awaits its result.
        setImmediate(()=>{e.reorganizationAbandon(peer.token,'Keep the fictional index unchanged.',key());const t=e.store.get(busy)!;t.state='finished';t.data.outcome='success';t.data.completion='Fictional index inspected.';e.store.put(t);e.recheckTaskResults();});}});
    assert.equal(refused.error,'under_maintenance');assert.ok(observedRefusal,'trial scheduling observes the actual delivered refusal');
    assert.equal(afterWait,1,'the next model turn reacquires capacity');
    assert.equal(during,0,'a waiting editor holds no model-call slot');assert.equal(active,0);
    assert.equal(waited.state,'finished');assert.equal(waited.completion,'Fictional index inspected.');
    assert.equal(e.store.list('task').length,tasks,'inspection and waiting launch no duplicate work');
    // The script ends at its call limit; nothing else stopped the editor.
    assert.deepEqual(e.store.list('incident').map(i=>i.data.reason),['run_limit']);
  }finally{e.close();}
});
