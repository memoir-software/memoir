import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {memoirAvailability} from '../src/availability.ts';
import {LocalProcessing} from '../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {prepare} from './helpers.ts';
import {row} from '../src/store.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
// Fixture waits keep the real timer when a test mocks the processor's own.
const realTimeout=setTimeout,pause=(ms:number)=>new Promise<void>(resolve=>realTimeout(resolve,ms)),key=()=>crypto.randomUUID();
async function until(check:()=>boolean,settlement?:Promise<unknown>){
  let stopped=false;
  const milestone=(async()=>{const began=Date.now();while(!stopped&&!check()){if(Date.now()-began>60_000)throw Error('Fixture state timeout');await pause(1);}})();
  try{await (settlement?Promise.race([milestone,settlement.then(()=>{if(!check())throw Error('Worker settled before the expected fixture state.');})]):milestone);}
  finally{stopped=true;}
}
function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-startup-'))),dir=join(root,'instance');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const info=initializeProcessingUnit(dir,'Fictional startup workshop','Owner');
  fundProcessingUnit(dir,100000,'fund');setProcessingResource(dir,fixtureConfig.resource,true);
  const e=openProcessingUnit(dir);
  try{
    const connection=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8'));
    const s=e.contexts.open(connection.token,key());prepare(e,s.token,s.entry);
    e.unsent.source(s.token,info.memoir,{title:'Fictional testimony',content:'The fictional workshop accepts deliveries until 17:00.'},key());
    e.unsent.add(s.token,info.memoir,{kind:'report',text:'Remember the fictional delivery deadline.'},key());
    const saving=e.unsent.send(s.token,info.memoir,key()).batches[0].batch;
    e.unsent.add(s.token,info.memoir,{kind:'report',text:'Explain how this fictional memory is maintained.'},key());
    const observing=e.unsent.send(s.token,info.memoir,key()).batches[0].batch;
    return {dir,info,saving,observing};
  }finally{e.close();}
}
/** Two separately sent reports give two current ordinary workers. Enter the
 * later observer first so the earlier saving report queues behind its turn. */
function enterReport(p:LocalProcessing,batch:string){
  const task=p.engine.tasks.launchBatch(batch,key()).task!;
  return (p as any).run(task) as Promise<unknown>;
}
function evidence(name:string,value:unknown){const dir=process.env.MEMOIR_STARTUP_EVIDENCE;if(dir){mkdirSync(dir,{recursive:true});writeFileSync(join(dir,name+'.json'),JSON.stringify(value,null,2)+'\n');}}

for(const delayed of ['saving','observing'] as const)test(`configured ${delayed} report startup resolves during another turn without consuming refusal invocations`,async t=>{
  const f=fixture(t),{dir,info}=f,trace:{task:string;unknown:number}[]=[];
  let other:Promise<unknown>;
  const execute=scriptedExecutor({delayMs:30,resolve:async(e,task)=>{
    if(e.store.get(task)!.data.batch===f[delayed]){await until(()=>e.store.list('usage',{state:'unknown'}).length>0,other);await pause(5);}
    trace.push({task,unknown:e.store.list('usage',{state:'unknown'}).length});
  }});
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:6}},execute,{unitHostState:processingHostState(dir)});
  try{
    other=enterReport(p,delayed==='saving'?f.observing:f.saving);const result=await p.drain();await other;evidence('ordering-'+delayed,{trace,result});
    assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);
    assert.equal(result.runs,2,'Each worker needs one invocation despite delayed resolution.');
    assert.ok(trace.some(x=>x.unknown===1),'The fake resolver must cross a real unknown-usage interval.');
    assert.equal(p.engine.store.list('runner').length,2);assert.ok(p.engine.store.list('task').every(x=>x.state==='finished'));
    assert.equal(result.calls,p.engine.store.list('usage').length,'Startup must not consume model-call allowance.');
    assert.equal(result.peakCalls,1);assert.equal(result.attention.unknownUsage.count,0);
  }finally{await p.close();}
});

/** A published local rule makes the saving report require a real review child.
 * The rule is fixture input; its publication is not part of this startup test. */
function reviewFixture(t:any){
  const f=fixture(t),e=openProcessingUnit(f.dir),rules={thisPage:'Keep the delivery deadline with its source.',everythingBelow:''};
  try{e.store.put(row('companion',`companion:${f.info.index}`,f.info.memoir,{page:f.info.index,revision:key(),text:ruleDocument(rules)},'',f.info.index));}
  finally{e.close();}
  return f;
}
function reviewExecutor(f:ReturnType<typeof reviewFixture>,resolve:NonNullable<Parameters<typeof scriptedExecutor>[0]>['resolve']){
  return scriptedExecutor({delayMs:3,resolve,buildActions:(e,task)=>{
    const t=e.store.get(task)!;if(t.data.batch!==f.saving)return;
    const pages:string[]=[],seen=new Set<string>(),visit=(id:string)=>{if(seen.has(id))return;seen.add(id);const p=e.store.get(id)!.data;if(p.parent)visit(p.parent);for(const r of p.memoir==='system'?p.requires??[]:[])visit(r);pages.push(id);};
    for(const page of ['sys_report',...t.data.required,f.info.index])visit(page);
    const call=(name:string,args:any)=>()=>({name,arguments:args}),result=(c:any,name:string)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
    const source=e.store.get(f.saving)!.data.sources[0],body='The workshop record describes the arrangements people use when planning deliveries and other shared activities. It keeps each reported instruction with its source so staff can distinguish what was actually requested from assumptions made during a busy shift. Current guidance explains the relevant conditions before someone relies on a deadline, while earlier information remains available as history. This index introduces that practical purpose and provides a common starting point for later contributions. More detailed subjects can develop as the workshop supplies knowledge that future readers will need.';
    return [...pages.map(page=>call('read',{page})),call('batch_read',{}),call('source_read',{source}),call('edit_prepare',{page:f.info.index}),
      call('draft_write',{page:f.info.index,markdown:`---\nrequires: []\n---\n# Index\n\n${body}\n\nThe fictional workshop accepts deliveries until 17:00.[^deadline]\n\n[^deadline]: ${source}`}),
      call('publication_review',{summary:'Save delivery deadline',explanation:'Keep the source-backed deadline in the workshop orientation, following its local rule.',sources:[source]}),
      c=>({name:'task_wait',arguments:{task:result(c,'publication_review').reviewers[0]}}),
      c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),call('item_confirm',{item:e.store.get(f.saving)!.data.items[0].item,result:'saved',pages:[f.info.index]}),
      call('task_finish',{outcome:'success',completion:'Saved the delivery deadline after independent rule review.'})];
  }});
}
function assertReviewed(p:LocalProcessing,f:ReturnType<typeof reviewFixture>){
  const tasks=p.engine.store.list('task'),writer=tasks.find(t=>t.data.batch===f.saving)!,children=tasks.filter(t=>t.parent===writer.id),reviews=p.engine.store.list('review');
  assert.equal(children.length,1);assert.equal(children[0].data.role,'reviewer');assert.equal(children[0].state,'finished');
  assert.ok(tasks.every(t=>t.state==='finished'));assert.equal(reviews.length,1);assert.equal(reviews[0].id,children[0].data.stage);assert.equal(reviews[0].data.reviewScope,'rules');
  const verdicts=p.engine.store.list('verdict');assert.equal(verdicts.length,1);assert.equal(verdicts[0].parent,children[0].id);assert.equal(verdicts[0].data.review,reviews[0].id);assert.equal(verdicts[0].data.approved,true);
  const publications=p.engine.store.list('publication',{parent:writer.id});assert.equal(publications.length,1);assert.equal(p.engine.store.list('publication').length,1);
  assert.deepEqual(publications[0].data.reviewers,[children[0].id]);assert.equal(publications[0].data.session,reviews[0].data.session);
  assert.equal(publications[0].data.candidate[0].revision,reviews[0].data.candidate[0].revision);
  assert.match(p.engine.store.get(f.info.index)!.data.body,/accepts deliveries until 17:00/);
  assert.equal(p.engine.store.get(f.saving)!.state,'replied');
}
for(const parallelTurns of [1,4])test(`delayed required reviewer finishes with ${parallelTurns} turns at its exact invocation bound`,async t=>{
  const f=reviewFixture(t),resolutions:string[]=[];
  const p=new LocalProcessing(f.dir,{...fixtureConfig,parallelTurns,limits:{...fixtureConfig.limits,maxRuns:3}},reviewExecutor(f,async(e,task)=>{
    await pause(10);resolutions.push(e.store.get(task)!.data.role);
  }),{unitHostState:processingHostState(f.dir)});
  try{
    const result=await p.drain();evidence(`required-review-${parallelTurns}`,{resolutions,result,tasks:p.engine.store.list('task'),verdicts:p.engine.store.list('verdict'),runners:p.engine.store.list('runner'),incidents:p.engine.store.list('incident')});
    assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.runs,3);
    assert.equal(resolutions.filter(x=>x==='reviewer').length,1);assert.ok(result.peakCalls<=parallelTurns);
    assert.equal(result.calls,p.engine.store.list('usage').length);assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
    assertReviewed(p,f);
  }finally{await p.close();}
});

test('stopping delayed reviewer startup releases its waiting parent and retains one review for continuation',async t=>{
  const f=reviewFixture(t);let resolving=false,release!:()=>void;const held=new Promise<void>(r=>release=r);
  let p=new LocalProcessing(f.dir,fixtureConfig,reviewExecutor(f,async(e,task)=>{if(e.store.get(task)!.data.role==='reviewer'){resolving=true;await held;}}),{unitHostState:processingHostState(f.dir)});
  try{
    const draining=p.drain();await until(()=>resolving,draining);p.stop();release();const result=await draining;
    const reviewer=p.engine.store.list('task').find(t=>t.data.role==='reviewer')!,writer=p.engine.store.get(reviewer.parent)!;
    evidence('required-review-stop',{result,reviewer,writer});assert.equal(result.reason,'operator_stop');assert.deepEqual(result.errors,[]);
    assert.equal(reviewer.state,'pending');assert.equal(p.engine.store.list('runner',{parent:reviewer.id}).length,0);
    assert.equal(p.engine.store.list('runner',{parent:writer.id})[0].state,'paused');assert.equal(p.engine.store.list('verdict').length,0);assert.equal(p.engine.store.list('publication').length,0);
    assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
    const writes=p.engine.store.writes,calls=p.metrics.calls;await pause(40);assert.equal(p.engine.store.writes,writes,'Stopped waits cannot write a late child result.');assert.equal(p.metrics.calls,calls);
    await p.close();p=new LocalProcessing(f.dir,fixtureConfig,reviewExecutor(f,async()=>{}),{unitHostState:processingHostState(f.dir)});
    const continued=await p.drain();evidence('required-review-continued',continued);assert.equal(continued.reason,'drained');assert.deepEqual(continued.errors,[]);assertReviewed(p,f);
  }finally{release();await p.close();}
});

for(const stop of ['operator_stop','duration_limit','call_limit'])test(`${stop} refuses queued configured startup and settles the active turn`,async t=>{
  const {dir,saving,observing}=fixture(t);let queued=false,active:Promise<unknown>;
  // The duration limit runs on a mocked clock, so it expires exactly when the
  // saving report's startup is queued behind the active turn.
  if(stop==='duration_limit')t.mock.timers.enable({apis:['setTimeout']});
  const execute=scriptedExecutor({delayMs:100,resolve:async(e,task)=>{
    if(e.store.get(task)!.data.batch===saving)await until(()=>e.store.list('usage',{state:'unknown'}).length===1,active);
  }});
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,
    ...(stop==='duration_limit'?{durationMs:50}:{}),...(stop==='call_limit'?{maxCalls:1}:{})}},(e,task,limits)=>execute(e,task,{...limits,
      acquireStartup:()=>{if(e.store.get(task)!.data.batch===saving)queued=true;return limits.acquireStartup!();}}),{unitHostState:processingHostState(dir)});
  active=enterReport(p,observing);const draining=p.drain();
  try{
    await until(()=>queued,draining);if(stop==='operator_stop')p.stop();
    if(stop==='duration_limit'){
      let settled=false;void draining.then(()=>{settled=true;},()=>{settled=true;});
      t.mock.timers.tick(50);
      while(!settled){t.mock.timers.tick(100);await pause(5);}
    }
    const result=await draining;await active;evidence(stop,result);
    assert.equal(result.reason,stop);assert.equal(result.calls,1);assert.deepEqual(result.errors,[]);
    const queuedTask=p.engine.store.list('task').find(x=>x.data.batch===saving)!;
    assert.equal(queuedTask.state,'pending');assert.equal(p.engine.store.list('runner',{parent:queuedTask.id}).length,0);
    assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
    assert.equal(p.engine.store.list('runner',{state:'paused'}).length,1);
  }finally{await p.close();}
});

for(const resource of ['paused','unknown'])test(`queued startup preserves ${resource} resource refusal after capacity is free`,async t=>{
  const {dir,saving,observing}=fixture(t);let resolutions=0,pausedOnce=false,active:Promise<unknown>;
  const execute=scriptedExecutor({delayMs:50,resolve:async(e,task)=>{
    resolutions++;
    // Only the saving report's first startup waits for the observer's call; later
    // continuation runs one worker at a time.
    if(e.store.get(task)!.data.batch===saving&&resolutions<=2){
      await until(()=>e.store.list('usage',{state:'unknown'}).length===1,active);
      if(resource==='paused'&&!pausedOnce){pausedOnce=true;e.setResource(fixtureConfig.resource,false);}
    }
  }});
  const p=new LocalProcessing(dir,fixtureConfig,(e,task,limits)=>execute(e,task,{...limits,...(resource==='unknown'?{charge:()=>null}:{})}),{unitHostState:processingHostState(dir)});
  try{
    active=enterReport(p,observing);const result=await p.drain();await active;evidence('resource-'+resource,result);
    assert.equal(result.runs,2);assert.equal(result.calls,1);assert.deepEqual(result.errors,[]);
    const queuedTask=p.engine.store.list('task').find(x=>x.data.batch===saving)!;
    assert.equal(queuedTask.state,'pending');assert.equal(p.engine.store.list('runner',{parent:queuedTask.id}).length,0);
    assert.equal(result.attention.unknownUsage.count,resource==='unknown'?1:0);
    // No retry timer or spin after either refusal; quiet committed-version
    // checks must not read/write history, create sessions or resolve again.
    await pause(40);const reads=p.engine.store.reads,writes=p.engine.store.writes;
    const before={...p.metrics},began=performance.now(),cpu=process.cpuUsage(),usage=process.resourceUsage();await pause(550);
    assert.equal(resolutions,2);assert.equal(p.engine.store.reads,reads);assert.equal(p.engine.store.writes,writes);
    assert.equal(p.metrics.runs,before.runs);assert.equal(p.metrics.reconciliations,before.reconciliations);
    const after=process.resourceUsage();evidence('idle-'+resource,{elapsedMs:performance.now()-began,cpuMicros:process.cpuUsage(cpu),rssBytes:process.memoryUsage().rss,
      io:{reads:after.fsRead-usage.fsRead,writes:after.fsWrite-usage.fsWrite},
      contextSwitches:{voluntary:after.voluntaryContextSwitches-usage.voluntaryContextSwitches,involuntary:after.involuntaryContextSwitches-usage.involuntaryContextSwitches},
      changeChecks:p.metrics.changeChecks-before.changeChecks,storeReads:p.engine.store.reads-reads,storeWrites:p.engine.store.writes-writes,resolutions});
    if(resource==='paused'){
      // The thrown atomic admission released capacity: making the resource
      // available can finish the same retained work without a leaked slot.
      p.engine.setResource(fixtureConfig.resource,true);
      const continued=await p.drain();assert.equal(continued.reason,'drained');assert.deepEqual(continued.errors,[]);
      assert.ok(p.engine.store.list('task').every(x=>x.state==='finished'));
    }
  }finally{await p.close();}
  if(resource==='unknown'){
    const next=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
    try{const result=await next.drain();assert.equal(result.reason,'needs_attention');assert.equal(result.runs,0);assert.equal(result.attention.unknownUsage.count,1);}finally{await next.close();}
  }
});

import {CatalogUnavailable,ConnectionError} from '../src/connection-error.ts';
test('catalog outage retains pending tasks without inference, shares retry deadlines, survives restart and recovers',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const {dir}=fixture(t);let probes=0,unavailable=true;
 const config={...fixtureConfig,parallelTurns:4,limits:{...fixtureConfig.limits,durationMs:null}};
 const execute=scriptedExecutor({resolve:async()=>{probes++;if(unavailable)throw new CatalogUnavailable(520,60000);}});
 let p=new LocalProcessing(dir,config,execute,{unitHostState:processingHostState(dir),...{}});
 try{
  let result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.calls,0);
  const tasks=p.engine.store.list('task');assert.ok(tasks.every(t=>t.state==='pending'));
  for(const kind of ['runner','usage'])assert.equal(p.engine.store.list(kind).length,0);
  const retained=JSON.stringify(tasks),retry=p.engine.resource(config.resource)!.data.providerRetry;
  assert.equal(retry.attempt,1);assert.equal(Date.parse(retry.nextRetryAt)-Date.now(),60000);
  const first=probes;await p.close();p=new LocalProcessing(dir,config,execute,{unitHostState:processingHostState(dir),...{}});
  let ended=false;const watching=p.watch().then(r=>{ended=true;return r;});await p.drain();assert.equal(probes,first);
  t.mock.timers.tick(59999);await p.drain();assert.equal(probes,first);assert.equal(ended,false);
  t.mock.timers.tick(1);await p.drain();assert.ok(probes>first);assert.equal(ended,false);
  assert.equal(JSON.stringify(p.engine.store.list('task')),retained);assert.equal(p.engine.store.list('runner').length,0);assert.equal(p.engine.store.list('usage').length,0);
  assert.equal(p.engine.resource(config.resource)!.data.providerRetry.attempt,2);
  const reads=p.engine.store.reads,writes=p.engine.store.writes;await p.checkChanges();assert.equal(p.engine.store.reads,reads);assert.equal(p.engine.store.writes,writes);
  unavailable=false;t.mock.timers.tick(60000);result=await p.drain();assert.ok(result.calls>0);assert.deepEqual(result.errors,[]);assert.ok(p.engine.store.list('task').every(t=>t.state==='finished'));
  p.stop();await watching;const done=probes;t.mock.timers.tick(300000);assert.equal(probes,done);
 }finally{await p.close();}
});
for(const error of [new ConnectionError('connection_auth_failed'),new Error('unclassified startup')])test(`fatal catalog startup ${error.message} does not retry`,async t=>{
 const {dir,info}=fixture(t);let probes=0;
 const p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor({resolve:async()=>{probes++;throw error;}}),{unitHostState:processingHostState(dir)});
 try{const result=await p.drain();assert.equal(result.reason,error instanceof ConnectionError?'drained':'error');assert.equal(result.calls,0);assert.equal(p.engine.store.list('runner').length,0);assert.equal(p.engine.resource(fixtureConfig.resource)!.data.providerRetry,undefined);assert.ok(probes>0);
  assert.equal(memoirAvailability(p.engine.store,info.memoir)?.state,error instanceof ConnectionError?'processing_paused':'unavailable');
  const connection=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8'));
  if(error instanceof ConnectionError){
   assert.ok(p.engine.currentPagesForAccount(connection.token).pages.length);
   const before=probes;await p.drain();assert.equal(probes,before,'the durable hold prevents another catalog start');
  }else assert.throws(()=>p.engine.currentPagesForAccount(connection.token),/administrator/);
 }
 finally{await p.close();}
 if(!(error instanceof ConnectionError)){assert.throws(()=>new LocalProcessing(dir,fixtureConfig,scriptedExecutor({resolve:async()=>{probes++;throw error;}}),{unitHostState:processingHostState(dir)}),{code:'memoir_unavailable'});return;}
 const restart=new LocalProcessing(dir,fixtureConfig,scriptedExecutor({resolve:async()=>{probes++;throw error;}}),{unitHostState:processingHostState(dir)});
 try{const before=probes;await restart.drain();assert.equal(probes,before,'restart cannot clear the hold');}
 finally{await restart.close();}
});
