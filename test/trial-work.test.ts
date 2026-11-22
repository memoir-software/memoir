import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {setupUnit} from './native-helpers.ts';
import {attachFixtureResources,fixtureScribe} from './helpers.ts';
import {scriptedExecutor} from './fixtures/local-processing-script.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {awaitTrialWork} from '../tools/await-trial-work.ts';

for(const failure of ['temporary','permanent','abort'] as const)test(`supervised trial ${failure} inference state is distinguished from completion`,async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
  const {e,m,root}=setupUnit();attachFixtureResources(e,join(root,'host.sqlite'));
  e.setResource('simulation',true);e.configureInternalExecution(m.memoir,'simulation');
  const task=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional index without changing it.'}).task;
  let first=true;const runs:any[]=[],waits:string[]=[],errors:unknown[]=[],abort=new AbortController();
  const execute=scriptedExecutor({failAnswer:()=>{
    if(!first)return;first=false;
    return {facts:[{type:'subscription_route'},{type:'http_response',status:failure==='permanent'?401:504}],errorMessage:failure==='permanent'?'Invalid API key':'Fictional gateway timeout'};
  }});
  const d=new Dispatcher(e,{memoirs:[m.memoir],ordinary:[],capacity:1,onError:(_task,error)=>errors.push(error),run:async(task,resumeRun)=>{
    runs.push(await execute(e,task,{maxCalls:30,contextCeiling:100000,responseReserve:4096,callAllocationBound:1,charge:()=>1,resumeRun,
      durable:{storageDir:join(root,'durable'),lostRequestCharge:1}}));
  }});
  try{
    await d.reconcile();let ended=false;
    const work=awaitTrialWork(e,d,[m.memoir],abort.signal,at=>waits.push(at)).then(()=>{ended=true;});
    // Let the real durable worker finish its first failed request, without
    // advancing the native retry timer.
    await d.idle();await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(runs[0].state,'paused');assert.notEqual(e.store.get(task)!.state,'finished');
    if(failure==='permanent'){
      await work;assert.equal(waits.length,0);assert.equal(runs.length,1);
      assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
    }else{
      assert.equal(ended,false);assert.equal(waits[0],'2026-01-01T00:00:30.000Z');
      if(failure==='abort'){
        abort.abort();await work;d.dispose();t.mock.timers.tick(30000);await d.idle();
        assert.equal(ended,true);assert.equal(runs.length,1);
      }else{
        t.mock.timers.tick(29999);await d.idle();assert.equal(runs.length,1);
        t.mock.timers.tick(1);await work;
        assert.equal(e.store.get(task)!.state,'finished');assert.equal(runs.length,2);
        assert.equal(runs[1].run,runs[0].run,'Automatic recovery resumes the intact run.');
        assert.equal(e.store.list('session',{parent:task}).length,1);
        assert.equal(e.store.list('runner',{parent:task}).length,1);
      }
    }
    assert.deepEqual(errors,[]);
  }finally{d.dispose();e.close();}
});
