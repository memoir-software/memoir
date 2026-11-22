import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {LocalProcessing} from '../src/local-processing.ts';
import {nextProviderRetry,retryExhausted,PROVIDER_RECOVERY_MS,overloadSignal,clusterFailures,PROVIDER_CLUSTER_FAILURES,PROVIDER_CLUSTER_WINDOW_MS,pauseHolds} from '../src/provider-retry.ts';
import type {AttemptFact} from '../src/inference-attempt.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {prepare} from './helpers.ts';

// A request that keeps failing temporarily while its resource answers other
// work is held alone at the per-task limit (#377); an outage holds nothing.
const key=()=>crypto.randomUUID();
const overloaded={facts:[{type:'subscription_route'},{type:'http_response',status:200},{type:'stream_open'}] as AttemptFact[],errorMessage:'Our servers are currently overloaded. Please try again later.'};
function fixture(t:any,reports=1){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-repeat-'))),dir=join(root,'instance');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  initializeProcessingUnit(dir,'Fictional bakery','Owner');setProcessingResource(dir,fixtureConfig.resource,true);fundProcessingUnit(dir,100000,'fund');
  const connection=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8'));
  const e=openProcessingUnit(dir);
  try{
    const s=e.contexts.open(connection.token,key());prepare(e,s.token,s.entry);
    const memoir=e.store.get(s.session)!.memoir;prepare(e,s.token,e.store.get(memoir)!.data.index);
    e.unsent.source(s.token,memoir,{title:'Fictional note',content:'The fictional bakery opens at seven.'},key());
    e.unsent.add(s.token,memoir,{kind:'report',text:'Remember the fictional opening hour.'},key());
    const primaryBatch=e.unsent.send(s.token,memoir,key()).batches[0]!.batch;
    // Each separately submitted report queues an independent task on this resource.
    const questions=Array.from({length:reports},(_,i)=>{
      e.unsent.add(s.token,memoir,{kind:'report',text:`Explain fictional maintenance question ${i+1}.`},key());
      return e.unsent.send(s.token,memoir,key()).batches[0]!.batch;
    });
    return {dir,database:join(dir,connection.database),primaryBatch,reports:questions};
  }finally{e.close();}
}
// Mocked time passes hours of backoff; the duration guard must not end the drain.
const config={...fixtureConfig,limits:{...fixtureConfig.limits,durationMs:86400000}};
const open=(dir:string)=>openProcessingUnit(dir);

test('recovery expires after thirty minutes even when no other work succeeds',()=>{
  const at='2026-01-01T00:00:00.000Z';let retry=nextProviderRetry(at);
  assert.equal(retryExhausted(retry,at),false);
  const end=new Date(Date.parse(at)+PROVIDER_RECOVERY_MS).toISOString();
  assert.equal(retryExhausted(retry,end),true);
  retry=nextProviderRetry(new Date(Date.parse(at)+60000).toISOString(),retry);
  assert.equal(retry.startedAt,at);assert.equal(retryExhausted(retry,end),true);
});

const connectionError={facts:[{type:'subscription_route'},{type:'transport_invoked'},{type:'transport_unavailable',code:'ECONNRESET'}] as AttemptFact[],errorMessage:'Connection error.'};
const failureScopes=(e:Engine)=>e.store.db.prepare("SELECT json_extract(data,'$.retryScope') AS scope FROM events WHERE type='inference_failure' ORDER BY seq").all().map(r=>r.scope);

test('cluster signals: overload statuses, Retry-After and overload text; the window keeps recent failures only',()=>{
  const message=(errorMessage:string)=>({stopReason:'error',errorMessage}) as any;
  for(const status of [429,503,529])assert.equal(overloadSignal(message('x'),[{type:'http_response',status}]),true,String(status));
  assert.equal(overloadSignal(message('x'),[{type:'http_response',status:500,retryAfter:true}]),true);
  assert.equal(overloadSignal(message(overloaded.errorMessage),overloaded.facts),true);
  assert.equal(overloadSignal(message('x'),[{type:'http_response',status:500}]),false);
  assert.equal(overloadSignal(message(connectionError.errorMessage),connectionError.facts),false);
  const now='2026-01-01T00:01:00.000Z';
  assert.deepEqual(clusterFailures(['2026-01-01T00:00:00.000Z','2026-01-01T00:00:30.000Z'],now),['2026-01-01T00:00:30.000Z',now]);
  assert.deepEqual(clusterFailures(undefined,now),[now]);
  assert.equal(PROVIDER_CLUSTER_FAILURES,3);assert.equal(PROVIDER_CLUSTER_WINDOW_MS,60000);
});

test('one connection error pauses only its task while other work starts, and success leaves no resource delay',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
  const f=fixture(t,2);let failed=false;
  const execute=scriptedExecutor({failAnswer:(e,task,step)=>{
    if(failed||e.store.get(task)!.data.batch!==f.primaryBatch||step!==2)return undefined;failed=true;return connectionError;}});
  const p=new LocalProcessing(f.dir,config,execute,{unitHostState:processingHostState(f.dir)});
  try{
    let result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.held,[]);
    const primary=p.engine.store.list('task').find(x=>x.data.batch===f.primaryBatch)!,resource=p.engine.resource(primary.data.resource)!;
    assert.equal(resource.data.providerRetry,undefined);
    assert.equal(primary.data.processingPause.next,'automatic_retry');
    assert.equal(Date.parse(primary.data.processingPause.nextRetryAt)-Date.now(),30000);
    assert.equal(p.engine.store.list('runner',{parent:primary.id})[0]!.data.providerRetry.scope,'task');
    // Both questions started and answered while the first report waited.
    for(const id of f.reports)assert.equal(p.engine.store.get(id)!.state,'replied');
    assert.equal(pauseHolds(primary.data.processingPause,new Date().toISOString()),true);
    assert.deepEqual(failureScopes(p.engine),['task']);
    t.mock.timers.tick(30000);
    result=await p.drain();assert.equal(result.reason,'drained');
    assert.equal(p.engine.store.get(f.primaryBatch)!.state,'replied');
    const after=p.engine.resource(primary.data.resource)!;
    assert.equal(after.data.providerRetry,undefined);assert.equal(after.data.recentFailures,undefined);
    const runner=p.engine.store.list('runner',{parent:primary.id})[0]!;
    assert.equal(runner.data.providerBackoff,undefined);assert.equal(runner.data.providerRepeat,undefined);
  }finally{await p.close();}
});

test('three temporary failures on a resource within the window set the shared delay',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
  const f=fixture(t,3);const failed=new Set<string>();
  // Three tasks' first requests fail, so no request answers between failures.
  const execute=scriptedExecutor({failAnswer:(_e,task,step)=>{if(step!==0||failed.has(task)||failed.size>=3)return undefined;failed.add(task);return connectionError;}});
  const p=new LocalProcessing(f.dir,config,execute,{unitHostState:processingHostState(f.dir)});
  try{
    const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.held,[]);
    assert.deepEqual(failureScopes(p.engine),['task','task','resource']);
    const resource=p.engine.resources.list('resource').find(r=>r.data.providerRetry)!;
    assert.equal(resource.data.recentFailures.length,3);
    assert.equal(Date.parse(resource.data.providerRetry.nextRetryAt)-Date.now(),30000);
    // The shared delay stops the fourth question from starting.
    assert.equal(failed.size,3);assert.equal(f.reports.filter(id=>p.engine.store.get(id)!.state==='replied').length,0);
    t.mock.timers.tick(30000);
    const later=await p.drain();assert.equal(later.reason,'drained');assert.deepEqual(later.held,[]);
    for(const id of [f.primaryBatch,...f.reports])assert.equal(p.engine.store.get(id)!.state,'replied');
    assert.equal(p.engine.resource(resource.id)!.data.providerRetry,undefined);
  }finally{await p.close();}
});

test('a 429 sets the shared delay at once',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
  const f=fixture(t,2);let failed=false;
  const limited={facts:[{type:'subscription_route'},{type:'transport_invoked'},{type:'http_response',status:429}] as AttemptFact[],errorMessage:'429 Too Many Requests'};
  const execute=scriptedExecutor({failAnswer:()=>{if(failed)return undefined;failed=true;return limited;}});
  const p=new LocalProcessing(f.dir,config,execute,{unitHostState:processingHostState(f.dir)});
  try{
    const result=await p.drain();assert.equal(result.reason,'drained');
    assert.deepEqual(failureScopes(p.engine),['resource']);
    const resource=p.engine.resources.list('resource').find(r=>r.data.providerRetry)!;
    assert.equal(Date.parse(resource.data.providerRetry.nextRetryAt)-Date.now(),30000);
    // Nothing else started during the shared delay.
    assert.equal([f.primaryBatch,...f.reports].filter(id=>p.engine.store.get(id)!.state==='replied').length,0);
  }finally{await p.close();}
});
