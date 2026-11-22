import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalProcessing,parseProcessingConfig,maxParallelTurns,type ExecuteWorker} from '../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor,preparation} from './fixtures/local-processing-script.ts';
import {prepare,setup,worker,sendMemory,sendReport,fixtureScribe,markdown} from './helpers.ts';
import {Engine} from '../src/engine/core.ts';
import {row} from '../src/store.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function until(check:()=>boolean){const began=Date.now();while(!check()){if(Date.now()-began>60_000)throw Error('Fixture timeout');await pause(1);}}
/** Holds the first answers of the tasks it counts until `width` of their calls are
 * in flight together, then until the test releases them. A loaded machine can start
 * parallel calls further apart than any short answer delay, and these tests check
 * that they overlap. Other tasks' answers pass, so they can free their turns. */
function wave(width:number,counts:(e:Engine,task:string)=>boolean=()=>true){
 let reached!:()=>void,release!:()=>void,done=false;const full=new Promise<void>(r=>reached=r),open=new Promise<void>(r=>release=r);
 const inFlight=(e:Engine)=>e.store.list('usage',{state:'unknown'}).filter(u=>counts(e,u.parent!)).length;
 return {full,release,beforeAnswer:async(e:Engine,task:string)=>{if(done||!counts(e,task))return;await until(()=>done||inFlight(e)>=width);reached();await open;done=true;}};
}
const unknownCalls=(e:Engine)=>e.store.list('usage',{state:'unknown'}).length;
async function fixture(t:any,overrides:any={},execute=scriptedExecutor({delayMs:5}),workers=5){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-parallel-'))),dir=join(root,'instance');t.after(()=>rmSync(root,{recursive:true,force:true}));
 const info=initializeProcessingUnit(dir,'Fictional parallel workshop','Owner');fundProcessingUnit(dir,100000,'fund');setProcessingResource(dir,fixtureConfig.resource,true);
 const config=Object.fromEntries(Object.entries({...fixtureConfig,parallelTurns:4,...overrides}).filter(([,v])=>v!==undefined)) as typeof fixtureConfig;const p=new LocalProcessing(dir,config,execute,{unitHostState:processingHostState(dir)});
 await p.reconcile();
 for(let i=0;i<workers;i++){const task=fixtureScribe(p.engine,info.memoir,{assignment:'Fictional independent inspection.'},'worker-'+i).task;
  // Enter the actual host dispatch callback at once, as the dispatcher does for
  // launched tasks; its later attempt joins the same invocation.
  void (p as any).run(task).catch(()=>{});
 }
 return {p,dir,info};
}
test('parallel turn configuration is optional and validates one through sixteen; the per-memoir limit likewise',()=>{
 const {parallelTurns:_,...omitted}=fixtureConfig;assert.equal(parseProcessingConfig(omitted).parallelTurns,undefined);assert.equal(maxParallelTurns,16);
 for(const parallelTurns of [1,2,4,8,16])assert.equal(parseProcessingConfig({...fixtureConfig,parallelTurns}).parallelTurns,parallelTurns);
 for(const parallelTurns of [0,-1,17,1.5,null,'4'])assert.throws(()=>parseProcessingConfig({...fixtureConfig,parallelTurns}),{code:'processing_parallel_turns'});
 for(const perMemoirLimit of [1,8,16])assert.equal(parseProcessingConfig({...fixtureConfig,perMemoirLimit}).perMemoirLimit,perMemoirLimit);
 for(const perMemoirLimit of [0,17,2.5,null,'8'])assert.throws(()=>parseProcessingConfig({...fixtureConfig,perMemoirLimit}),{code:'processing_per_memoir_limit'});
});
test('five same-budget workers overlap four calls, finish, and preserve external reading and intake',async t=>{
 const calls=wave(4),{p,dir,info}=await fixture(t,{},scriptedExecutor({delayMs:5,beforeAnswer:calls.beforeAnswer}));const draining=p.drain();
 try{
  await calls.full;assert.equal(unknownCalls(p.engine),4);
  const credential=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8')).token;
  const reader=openProcessingUnit(dir);
  try{const s=reader.contexts.open(credential,'external');prepare(reader,s.token,s.entry);prepare(reader,s.token,info.index);
   assert.equal(reader.read(s.token,info.index).status,'delivered');
   const draft=reader.unsent.add(s.token,info.memoir,{kind:'report',text:'Fictional later intake.'},'intake');assert.ok(draft);
  }finally{reader.close();}
  calls.release();const result=await draining;
  assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.peakCalls,4);assert.equal(result.parallelTurns,4);
  assert.equal(result.runs,5);assert.equal(p.engine.store.list('task').filter(t=>t.state==='finished').length,5);
  assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
  assert.equal(p.engine.store.get('budget:'+info.memoir)!.data.balance,100000-result.calls);
  const reads=p.engine.store.reads,writes=p.engine.store.writes,cpu=process.cpuUsage(),io=process.resourceUsage();
  await pause(550);assert.equal(p.engine.store.reads,reads);assert.equal(p.engine.store.writes,writes);
  const after=process.resourceUsage();t.diagnostic(JSON.stringify({active:{elapsedMs:result.elapsedMs,cpuMicros:result.cpuMicros,rssBytes:result.rssBytes,calls:result.calls,peakCalls:result.peakCalls},idle:{ms:550,cpuMicros:process.cpuUsage(cpu),io:{reads:after.fsRead-io.fsRead,writes:after.fsWrite-io.fsWrite},storeReads:0,storeWrites:0}}));
 }finally{await p.close();}
});
test('by default sixteen calls overlap through the host, and the processor writes its private load snapshot',async t=>{
 const calls=wave(16),{p,dir}=await fixture(t,{parallelTurns:undefined},scriptedExecutor({delayMs:5,beforeAnswer:calls.beforeAnswer}),17);const draining=p.drain();
 try{
  await calls.full;assert.equal(unknownCalls(p.engine),16);calls.release();
  const result=await draining;assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);
  assert.equal(result.parallelTurns,16);assert.equal(result.perMemoirLimit,8);assert.equal(result.peakCalls,16);assert.equal(result.runs,17);
  const path=join(dir,'processing-load.json'),load=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(statSync(path).mode&0o777,0o600);
  assert.equal(load.capacity,16);assert.equal(load.perMemoirLimit,8);assert.ok(Date.parse(load.at));
  assert.ok(Number.isSafeInteger(load.inUse)&&Number.isSafeInteger(load.waiting)&&load.byMemoir&&typeof load.byMemoir==='object');
 }finally{await p.close();}
});
for(const stop of ['operator_stop','call_limit','run_limit'])test(`parallel ${stop} settles admitted work without exceeding global bounds`,async t=>{
 const calls=wave(4),{p}=await fixture(t,{limits:{...fixtureConfig.limits,...(stop==='call_limit'?{maxCalls:4}:{}),...(stop==='run_limit'?{maxRuns:4}:{})}},scriptedExecutor({delayMs:5,beforeAnswer:calls.beforeAnswer}));
 const draining=p.drain();try{
  await calls.full;if(stop==='operator_stop'){assert.equal(unknownCalls(p.engine),4);p.stop();}calls.release();
  const result=await draining;assert.equal(result.reason,stop);assert.deepEqual(result.errors,[]);assert.equal(result.peakCalls,4);assert.equal(result.parallelTurns,4);
  assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
  if(stop!=='run_limit')assert.equal(result.calls,4);else assert.equal(result.runs,4);
 }finally{await p.close();}
});
test('bounded shared pool admits only backed calls and unknown settlement remains blocking across restart',()=>{
 const {e,m,path}=setup();
 try{
  const tasks=Array.from({length:5},()=>worker(e,m.memoir).task);
  const budget=e.store.get('budget:'+m.memoir)!;budget.data.balance=3;e.store.put(budget);
  for(let i=0;i<3;i++)e.funding.beginBoundedCall(tasks[i],'call',1);
  assert.throws(()=>e.funding.beginBoundedCall(tasks[3],'call',1),{code:'resource_pause'});
  assert.equal(e.store.list('usage',{state:'unknown'}).length,3);
  e.funding.recordUsage(tasks[0],'call',1);e.funding.recordUsage(tasks[1],'call',1);
  assert.throws(()=>e.funding.beginBoundedCall(tasks[3],'call',1),{code:'resource_pause'});
  e.funding.recordUsage(tasks[2],'call',1);assert.equal(e.store.get(budget.id)!.data.balance,0);
  e.fund(m.memoir,10,'more');e.funding.beginBoundedCall(tasks[3],'unknown',1);e.funding.recordUsage(tasks[3],'unknown',null);
  assert.throws(()=>e.funding.beforeCall(tasks[4]),{code:'usage_unknown'});
  e.close();const reopened=openUnitEngine(dirname(path));try{assert.throws(()=>reopened.funding.beforeCall(tasks[4]),{code:'usage_unknown'});}finally{reopened.close();}
 }finally{try{e.close();}catch{}}
});
test('crash-lost live reservation and exceeded allocation bound never waive unknown usage',()=>{
 const {e,m,path}=setup();try{
  const a=worker(e,m.memoir),b=worker(e,m.memoir);e.funding.beginBoundedCall(a.task,'bounded',1);
  assert.throws(()=>e.funding.recordUsage(a.task,'bounded',2),{code:'allocation_bound_exceeded'});
  assert.throws(()=>e.funding.beforeCall(b.task),{code:'usage_unknown'});
  e.funding.recordUsage(a.task,'bounded',1);e.funding.beginBoundedCall(a.task,'crashed',1);e.close();
  const reopened=openUnitEngine(dirname(path));try{assert.throws(()=>reopened.funding.beforeCall(b.task),{code:'usage_unknown'});}finally{reopened.close();}
 }finally{try{e.close();}catch{}}
});

test('parallel runners wait quietly when the remaining pool cannot back another fixed charge',async t=>{
 const {p,info}=await fixture(t,{accounting:{kind:'configured-per-call',microdollars:60000}});
 try{
  const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);
  assert.equal(result.calls,5,'Each initial host turn may be admitted, but only one provider call is funded.');
  assert.equal(p.engine.store.list('usage').length,1);assert.equal(result.attention.unknownUsage.count,0);
  assert.equal(p.engine.store.get('budget:'+info.memoir)!.data.balance,40000);
  const runs=p.metrics.runs;await pause(50);assert.equal(p.metrics.runs,runs);
 }finally{await p.close();}
});

function batchFixture(t:any){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-batches-'))),dir=join(root,'instance');t.after(()=>rmSync(root,{recursive:true,force:true}));
 const info=initializeProcessingUnit(dir,'Fictional batch workshop','Owner');fundProcessingUnit(dir,100000,'fund');setProcessingResource(dir,fixtureConfig.resource,true);
 const credential=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8')).token,e=openProcessingUnit(dir);
 try{
  const s=e.contexts.open(credential,'external');prepare(e,s.token,s.entry);prepare(e,s.token,info.index);
  const rules={thisPage:'Keep the delivery deadline with its source.',everythingBelow:''};
  // Published rule input, as in the startup/recovery fixture. Its creation is
  // outside this test; the resulting independent review is real worker work.
  e.store.put(row('companion',`companion:${info.index}`,info.memoir,{page:info.index,revision:crypto.randomUUID(),text:ruleDocument(rules)},'',info.index));
  const saving=sendMemory(e,s.token,'Remember the fictional delivery deadline.',{source:{title:'Fictional testimony',content:'The fictional workshop accepts deliveries until 17:00.'}}).batch;
  for(let i=1;i<10;i++)sendReport(e,s.token,'Fictional independent inspection '+i+'. No page change requested.');
  return {dir,info,saving,token:s.token};
 }finally{e.close();}
}
test('an eleventh unanswered report stays unsent without admitting sources or worker work',t=>{
 const f=batchFixture(t),e=openProcessingUnit(f.dir);
 try{
  e.unsent.source(f.token,f.info.memoir,{title:'Unsent testimony',content:'A later fictional observation.'},crypto.randomUUID());
  e.unsent.add(f.token,f.info.memoir,{kind:'report',text:'A later independent report.'},crypto.randomUUID());
  const unsent=e.unsent.list(f.token,f.info.memoir),sources=e.store.list('source'),batches=e.store.list('batch');
  assert.equal(batches.length,10);assert.ok(batches.every(b=>b.state==='pending'));
  assert.throws(()=>e.unsent.send(f.token,f.info.memoir,crypto.randomUUID()),{code:'bulk_import_unsupported'});
  assert.deepEqual(e.unsent.list(f.token,f.info.memoir),unsent);
  assert.deepEqual(e.store.list('source'),sources);assert.deepEqual(e.store.list('batch'),batches);
  for(const kind of ['task','runner','usage','publication'])assert.equal(e.store.list(kind).length,0);
 }finally{e.close();}
});
test('ordinary same-memoir intake overlaps four report calls and admits an independent reviewer beyond occupied task limits',async t=>{
 const f=batchFixture(t),{dir,info}=f;
 let releaseWriter!:()=>void,releasePeers!:()=>void,releaseReviewer!:()=>void,reviewerReady=false;
 const writerGate=new Promise<void>(r=>releaseWriter=r),peerGate=new Promise<void>(r=>releasePeers=r),reviewerGate=new Promise<void>(r=>releaseReviewer=r);
 const scripted=scriptedExecutor({delayMs:3,beforeAnswer:async(engine,task,step)=>{
  const record=engine.store.get(task)!;
  if(step===0&&record.data.role==='report')await (record.data.batch===f.saving?writerGate:peerGate);
  if(step===0&&record.data.role==='reviewer'){reviewerReady=true;await reviewerGate;}
 },buildActions:(engine,task)=>{
  const record=engine.store.get(task)!;if(record.data.batch!==f.saving)return;
  const source=engine.store.get(f.saving)!.data.sources[0],call=(name:string,args:any)=>()=>({name,arguments:args});
  const result=(c:any,name:string)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName===name).content[0].text);
  const body='The workshop record describes the arrangements people use when planning deliveries and other shared activities. It keeps each reported instruction with its source so staff can distinguish what was actually requested from assumptions made during a busy shift. Current guidance explains the relevant conditions before someone relies on a deadline, while earlier information remains available as history. This index introduces that practical purpose and provides a common starting point for later contributions. More detailed subjects can develop as the workshop supplies knowledge that future readers will need.';
  return [...preparation(engine,['sys_report',...record.data.required,info.index]).map(page=>call('read',{page})),
   call('batch_read',{}),call('source_read',{source}),call('edit_prepare',{page:info.index}),
   call('draft_write',{page:info.index,markdown:markdown('Index',body+'\n\nThe fictional workshop accepts deliveries until 17:00.[^deadline]\n\n[^deadline]: '+source)}),
   call('publication_review',{summary:'Save delivery deadline',explanation:'Keep the source-backed deadline in the workshop orientation, following its local rule.',sources:[source]}),
   c=>({name:'task_wait',arguments:{task:result(c,'publication_review').reviewers[0]}}),
   c=>({name:'publication_commit',arguments:{token:result(c,'publication_review').token}}),
   call('item_confirm',{item:engine.store.get(f.saving)!.data.items[0].item,result:'saved',pages:[info.index]}),
   call('task_finish',{outcome:'success',completion:'Saved the delivery deadline after independent rule review.'})];
 }});
 let failure:unknown;
 const execute:ExecuteWorker=async(...args)=>{try{return await scripted(...args);}catch(error){failure=error;throw error;}};
 const p=new LocalProcessing(dir,{...fixtureConfig,parallelTurns:4,perMemoirLimit:4},execute,{unitHostState:processingHostState(dir),onHold:held=>{failure=held;}});
 const draining=p.drain();
 // A failed/settled worker must surface before a milestone timeout. Gates are
 // always released during teardown, including after a failed assertion.
 const milestone=async(check:()=>boolean)=>{
  let stopped=false;
  const waiting=(async()=>{const start=Date.now();while(!stopped&&!check()){
   if(failure)throw Error('Parallel fixture worker failed: '+(failure instanceof Error?failure.stack:JSON.stringify(failure)));
   if(Date.now()-start>60_000)throw Error('Parallel fixture milestone timeout');await pause(1);
  }})();
  try{await Promise.race([waiting,draining.then(result=>{if(!check())throw Error('Processor settled before milestone: '+JSON.stringify(result));})]);}
  finally{stopped=true;}
 };
 try{
  await milestone(()=>unknownCalls(p.engine)===4);
  const records=p.engine.store.list('task');assert.equal(records.length,4);assert.ok(records.every(t=>t.data.role==='report'&&t.data.batch));
  releaseWriter();await milestone(()=>reviewerReady);
  const tasks=p.engine.store.list('task'),reviewer=tasks.find(t=>t.data.role==='reviewer')!,writer=tasks.find(t=>t.data.batch===f.saving)!;
  assert.equal(tasks.length,5);assert.equal(reviewer.parent,writer.id);assert.notEqual(reviewer.id,writer.id);
  assert.ok(tasks.every(t=>t.state==='running'));assert.equal(unknownCalls(p.engine),4);
  const load=(p as any).dispatcher.load();assert.equal(load.inUse,5);assert.equal(load.waiting,6);
  assert.equal(load.capacity,4);assert.equal(load.perMemoirLimit,4);
  const live=p.engine.store.list('usage',{state:'unknown'});
  assert.equal(live.filter(u=>p.engine.store.get(u.parent!)!.data.role==='report').length,3);
  assert.equal(live.filter(u=>u.parent===reviewer.id).length,1);
  assert.equal(p.engine.store.list('publication').length,0);
  t.diagnostic(JSON.stringify({reviewBarrier:{reports:4,reviewers:1,activeReportCalls:3,activeReviewerCalls:1,load}}));
  releaseReviewer();releasePeers();const result=await draining;
  assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.peakCalls,4);
  assert.equal(p.engine.store.list('task').filter(t=>t.data.role==='report').length,10);
  assert.equal(p.engine.store.list('task').filter(t=>t.data.role==='reviewer').length,1);
  assert.ok(p.engine.store.list('task').every(t=>t.state==='finished'));
  assert.equal(p.engine.store.list('batch').length,10);assert.ok(p.engine.store.list('batch').every(b=>b.state==='replied'&&b.data.reply));
  const publication=p.engine.store.list('publication');assert.equal(publication.length,1);assert.equal(publication[0].parent,writer.id);
  assert.deepEqual(publication[0].data.reviewers,[reviewer.id]);assert.equal(p.engine.store.list('verdict').length,1);
  assert.equal(p.engine.store.list('verdict')[0].parent,reviewer.id);assert.equal(p.engine.store.list('verdict')[0].data.approved,true);
  assert.equal(p.engine.store.list('review')[0].data.reviewScope,'rules');assert.match(p.engine.store.get(info.index)!.data.body,/accepts deliveries until 17:00/);
  assert.equal(result.runs,11);assert.equal(p.engine.store.list('runner').length,11);
  assert.equal(result.calls,p.engine.store.list('usage').length);assert.equal(p.engine.store.get('budget:'+info.memoir)!.data.balance,100000-result.calls);
  assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
  const reads=p.engine.store.reads,writes=p.engine.store.writes;await pause(550);
  assert.equal(p.engine.store.reads,reads);assert.equal(p.engine.store.writes,writes);
  t.diagnostic(JSON.stringify({completed:result}));
 }finally{releaseWriter();releaseReviewer();releasePeers();await p.close();}
});
