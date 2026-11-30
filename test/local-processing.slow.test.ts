import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,existsSync,mkdirSync,rmSync} from 'node:fs';
import {hostname,tmpdir,uptime} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile,spawn,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {DURABLE_FORMAT} from '../src/durable-runner.ts';
import {memoirAvailability} from '../src/availability.ts';
import {LocalProcessing,parseProcessingConfig} from '../src/local-processing.ts';
import {HELD_EXIT} from '../src/local-process.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {editorCycleExecutor,type EditorCycle} from './fixtures/editor-processing.ts';
import {prepare,worker,markdown,sendMemory,sendReport,fixtureScribe,answerReport} from './helpers.ts';
import {createModels} from '@earendil-works/pi-ai';
import {authLockLimits,writeProtected} from '../src/chatgpt-auth.ts';
import {localConnections} from '../src/local-connections.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
const child=resolve('test/fixtures/local-processing-child.ts'),execute=promisify(execFile),key=()=>crypto.randomUUID();
function fixture(funded=true){
  const evidence=process.env.MEMOIR_STAGE3_EVIDENCE;
  if(evidence)mkdirSync(evidence,{recursive:true});
  const parent=realpathSync(mkdtempSync(join(evidence??tmpdir(),'memoir-process-'))),dir=join(parent,'Private workshop');
  const info=initializeProcessingUnit(dir,'Fictional workshop','Owner');
  setProcessingResource(dir,fixtureConfig.resource,true);if(funded)fundProcessingUnit(dir,100000,'fund');
  return {dir,info};
}
async function intake(dir:string,information?:string){return JSON.parse((await execute(process.execPath,[child,'intake',dir,...(information?[information]:[])])).stdout);}
// Fixture waits keep the real timer when a test mocks the processor's own.
const realTimeout=setTimeout;
async function until(check:()=>boolean,timeout=60_000){const start=Date.now();while(!check()){if(Date.now()-start>timeout)throw new Error('Timed out waiting for fixture state');await new Promise(r=>realTimeout(r,20));}}
function recordEvidence(name:string,value:unknown){const root=process.env.MEMOIR_STAGE3_EVIDENCE;if(root){mkdirSync(root,{recursive:true});writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n');}}
async function editorCycle(){
  const f=fixture(),requests=await intake(f.dir),e=openProcessingUnit(f.dir);
  try{
    const credential=JSON.parse(readFileSync(join(f.dir,'connection.json'),'utf8')).token,s=e.contexts.open(credential,key());prepare(e,s.token,s.entry);prepare(e,s.token,f.info.index);
    e.unsent.add(s.token,f.info.memoir,{kind:'message',text:'Clarify the workshop orientation without changing the reported delivery deadline, then retain your judgment and evidence limits.'},key());
    e.unsent.send(s.token,f.info.memoir,key());
    const message=e.store.list('message').find(m=>m.data.session===s.session)!.id;
    const script:EditorCycle={index:f.info.index,privateIndex:e.store.get(f.info.editor)!.data.index,message};
    return {...f,requests,script};
  }finally{e.close();}
}
async function drainEditor(p:LocalProcessing){
  const deadline=setTimeout(()=>p.stop('fixture_timeout'),60_000);
  try{return await p.drain();}finally{clearTimeout(deadline);}
}
function assertEditorCycle(p:LocalProcessing,f:Awaited<ReturnType<typeof editorCycle>>){
  const e=p.engine,tasks=e.store.list('task'),editors=tasks.filter(t=>t.data.role==='editor'),reviewers=tasks.filter(t=>t.data.role==='reviewer');
  assert.equal(editors.length,1);assert.equal(reviewers.length,1);assert.equal(tasks.length,5);
  assert.ok(tasks.every(t=>t.state==='finished'),JSON.stringify(tasks.map(t=>[t.id,t.data.role,t.state])));
  const editor=editors[0],reviewer=reviewers[0],reviews=e.store.list('review').filter(r=>r.actor===editor.id),verdicts=e.store.list('verdict'),publications=e.store.list('publication');
  assert.equal(reviewer.parent,editor.id);assert.equal(reviews.length,1);assert.equal(reviews[0].data.reviewScope,'structural');
  assert.equal(verdicts.length,1);assert.equal(verdicts[0].parent,reviewer.id);assert.equal(verdicts[0].data.approved,true);
  const published=publications.filter(x=>x.parent===editor.id);assert.equal(published.length,1);assert.deepEqual(published[0].data.reviewers,[reviewer.id]);
  assert.equal(publications.length,3,'Ordinary saving, direct editing and private saving each publish once.');
  assert.equal(e.store.list('freeze').length,1);assert.equal(e.store.list('freeze',{state:'active'}).length,0);
  assert.match(e.store.get(f.script.index)!.data.body,/accepts deliveries until 17:00/);
  assert.match(e.store.get(f.script.privateIndex)!.data.body,/report was investigated; no reader trial was performed/);
  const batches=e.store.list('batch');assert.equal(batches.length,3);assert.ok(batches.every(b=>b.state==='replied'));
  assert.equal(e.editor.eligibility(f.info.memoir).eligible,false);
  const runs=e.store.list('runner');assert.equal(runs.length,5);assert.ok(runs.every(r=>r.state==='finished'&&r.data.durable));
  assert.equal(runs.reduce((n,r)=>n+r.data.calls,0),e.store.list('usage').length);
  assert.ok(e.store.list('usage').every(u=>u.state!=='unknown'));assert.equal(e.store.list('incident',{state:'active'}).length,0);
  for(const task of tasks)assert.equal(task.data.spent,e.store.list('usage',{parent:task.id}).reduce((n,u)=>n+u.data.amount,0));
  recordEvidence('editor-cycle.json',{tasks,reviews,verdicts,publications,freezes:e.store.list('freeze'),batches,runs,summary:p.summary()});
}

// Before any session, a peer's refresh outlasting the wait and a catalog
// request the provider never answered (whatever the network error, decided
// November 30, 2026) are temporary catalog failures with the shared retry.
// The other failures stop processing: `catalog` is an answer Memoir does not
// understand.
for(const [failure,code] of [['lock',null],['unanswered',null],['catalog','connection_catalog_failed'],['model','connection_model_unavailable'],['unknown','processing_error']] as const){
 test(`pre-session ${failure} failure keeps pending work and exposes only a safe code`,async t=>{
  const {dir}=fixture();await intake(dir);
  const root=mkdtempSync(join(tmpdir(),'memoir-fake-connection-')),directory=join(root,'chatgpt');mkdirSync(directory);
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  writeProtected(join(directory,'profile.json'),{host:'fake',client:'fake',subject:'fake',idToken:'FAKE-ID-SECRET',accessToken:'FAKE-ACCESS-SECRET',refreshToken:'FAKE-REFRESH-SECRET',scopes:['chatgpt.tokens.use.direct'],expires:Date.now()+(failure==='lock'?0:3600000)});
  // A young lock of another host's live refresh, which this host cannot check.
  const lock=join(directory,'auth.lock'),holder=JSON.stringify({pid:1,host:'fictional-other-host',purpose:'refresh'});
  if(failure==='lock'){writeFileSync(lock,holder);const wait=authLockLimits.waitMs;authLockLimits.waitMs=300;t.after(()=>{authLockLimits.waitMs=wait;});}
  let fetches=0;t.mock.method(globalThis,'fetch',async()=>{fetches++;if(failure==='lock')assert.fail('Locked startup must not fetch.');if(failure==='unanswered')throw new Error('FAKE-PROVIDER-SECRET '+directory);if(failure==='catalog')return new Response('FAKE-PROVIDER-SECRET '+directory,{status:400});return Response.json({models:[]});});
  const runtime=parseRuntimeConfig(JSON.parse(readFileSync(new URL('../runtime.json',import.meta.url),'utf8'))),connections=localConnections(runtime,root,createModels());
  if(failure==='unknown')connections.set(runtime.workloads.scribe.connection,{resolve:async()=>{throw Object.assign(new Error('FAKE-PROVIDER-SECRET '+directory),{code:'FAKE-UNTRUSTED-CODE'});}});
  // Two turns let the dispatcher start both scribes before the first failure stops it.
  const p=new LocalProcessing(dir,{...fixtureConfig,parallelTurns:2},(engine,task,limits)=>runConfiguredWorker(engine,task,runtime,connections,limits),{unitHostState:processingHostState(dir)});
  try{
   const sessions=p.engine.store.list('session');const result=await p.drain();
   const tasks=p.engine.store.list('task');assert.equal(tasks.length,2);assert.ok(tasks.every(task=>task.state==='pending'&&!task.data.activeSession));
   const temporary=failure==='lock'||failure==='unanswered';
   if(temporary){assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(p.engine.resource(fixtureConfig.resource)!.data.providerRetry.attempt,1);}
   else if(failure==='unknown'){assert.equal(result.reason,'error');assert.ok(result.errors.length>0);assert.ok(result.errors.every(e=>e.code===code));}
   else{assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);}
   assert.equal(result.calls,0);assert.equal(p.engine.store.list('runner').length,0);assert.deepEqual(p.engine.store.list('session'),sessions);
   assert.equal(p.engine.store.list('publication').length,0);
   const incidents=p.engine.store.list('incident',{state:'active'});
   if(temporary){assert.equal(incidents.length,0);assert.equal(memoirAvailability(p.engine.store),null);}
   else{assert.ok(incidents.length>0);assert.equal(memoirAvailability(p.engine.store)?.state,failure==='model'?'processing_paused':'unavailable');
    assert.ok(incidents.every(i=>i.data.code===(failure==='unknown'?'unexpected_error':code)));}
   const evidence=JSON.stringify(result)+JSON.stringify(p.engine.store.db.prepare('SELECT data FROM records').all())+JSON.stringify(p.engine.store.db.prepare('SELECT data FROM events').all());
   for(const secret of ['FAKE-',directory])assert.ok(!evidence.includes(secret));
   if(failure==='lock'){assert.equal(fetches,0);assert.equal(readFileSync(lock,'utf8'),holder);}
   // Both scribes shared one catalog request, and nothing asked again before the retry time.
   if(failure==='unanswered')assert.equal(fetches,1);
  }finally{await p.close();}
 });
}

test('finite drain processes prior separate-process memory and report intake through sealed tools',async()=>{
  const {dir,info}=fixture(),requests=await intake(dir),p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{
    const result=await p.drain();assert.deepEqual(result.errors,[]);assert.equal(result.reason,'drained');
    for(const id of Object.values(requests) as string[])assert.equal(p.engine.store.get(id)!.state,'replied');
    assert.match(p.engine.store.get(info.index)!.data.body,/deliveries until 17:00/);
    assert.equal(p.engine.store.list('task').filter(t=>t.data.role==='editor').length,0,'handled notice is non-activating');
    assert.equal(p.metrics.peakCalls,1);assert.ok(p.metrics.calls>10);
    for(const t of p.engine.store.list('task')){assert.equal(t.data.resource,fixtureConfig.resource);assert.equal(t.data.estimate,undefined);}
    recordEvidence('initial-drain.json',{directory:dir,requests,result});
  }finally{await p.close();}
  assert.equal(existsSync(join(dir,'processing-owner.json')),false);
});

test('one-run admission completes independent work and a fresh process continues the retained pending task once',async()=>{
  const {dir}=fixture(),requests=await intake(dir),config={...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1}};
  const executeWorker=scriptedExecutor();let starts=0;
  const p=new LocalProcessing(dir,config,(...args)=>{starts++;return executeWorker(...args);},{unitHostState:processingHostState(dir)});
  let pendingTask:string,completedRun:any,publications:any[];
  try{
    const result=await p.drain();assert.equal(result.reason,'run_limit');assert.deepEqual(result.errors,[]);
    assert.equal(result.runs,1);assert.equal(starts,1);assert.ok(result.calls>0);
    const runs=p.engine.store.list('runner');assert.equal(runs.length,1);assert.equal(runs[0].state,'finished');
    assert.equal(result.calls,runs[0].data.calls);completedRun=runs[0];
    const tasks=p.engine.store.list('task');assert.equal(tasks.filter(t=>t.state==='finished').length,1);
    const pending=tasks.filter(t=>t.state==='pending');assert.equal(pending.length,1);pendingTask=pending[0].id;
    const states=Object.values(requests).map(id=>p.engine.store.get(String(id))!.state).sort();assert.deepEqual(states,['pending','replied']);
    publications=p.engine.store.list('publication');assert.equal(publications.length,1);
    assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);
    recordEvidence('one-run-progress.json',{starts,result,tasks:tasks.map(t=>({id:t.id,role:t.data.role,state:t.state}))});
  }finally{await p.close();}
  const continued=await execute(process.execPath,[child,'drain',dir,JSON.stringify({maxRuns:1})]);
  const result=JSON.parse(continued.stdout.trim().split('\n').at(-1)!);
  assert.equal(result.reason,'drained');assert.equal(result.runs,1);assert.ok(result.calls>0);assert.deepEqual(result.errors,[]);
  const e=openProcessingUnit(dir);try{
    for(const request of Object.values(requests))assert.equal(e.store.get(String(request))!.state,'replied');
    assert.equal(e.store.get(pendingTask!)!.state,'finished');assert.equal(e.store.list('task').length,2);
    assert.deepEqual(e.store.get(completedRun!.id),completedRun!);assert.equal(e.store.list('runner').length,2);
    // The report task changes no page, so its finish publishes nothing (#808).
    assert.equal(e.store.list('publication').length,1);for(const publication of publications!)assert.deepEqual(e.store.get(publication.id),publication);
    assert.equal(e.store.list('incident').length,0);recordEvidence('one-run-fresh-process.json',{result});
  }finally{e.close();}
});

test('one-call capacity completes direct editing, independent review and private saving',async()=>{
  const f=await editorCycle(),{dir}=f;
  const p=new LocalProcessing(dir,fixtureConfig,editorCycleExecutor(f.script),{unitHostState:processingHostState(dir)});
  try{
    const result=await drainEditor(p);assert.deepEqual(result.errors,[]);assert.equal(result.reason,'drained');
    assert.equal(p.metrics.peakCalls,1);assertEditorCycle(p,f);
  }finally{await p.close();}
});

test('watch settles admitted work at the run limit without waiting for its deadline',async()=>{
  const {dir}=fixture();await intake(dir);
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1}},scriptedExecutor({delayMs:5}),{unitHostState:processingHostState(dir)});
  try{
    const result=await p.watch();assert.equal(result.reason,'run_limit');assert.equal(result.runs,1);assert.ok(result.calls>0);
    assert.deepEqual(result.errors,[]);assert.equal(p.engine.store.list('runner',{state:'finished'}).length,1);
    assert.equal(p.engine.store.list('task',{state:'pending'}).length,1);assert.ok(result.elapsedMs<fixtureConfig.limits.durationMs);
    recordEvidence('one-run-watch.json',result);
  }finally{await p.close();}
});

test('an unrelated editor admission waits quietly while an admitted report is in flight',async()=>{
  const {dir,info}=fixture(),requests=await intake(dir);
  const e=openProcessingUnit(dir);try{
    e.configureInternalExecution(info.memoir,fixtureConfig.resource);
    const s=worker(e,info.memoir);prepare(e,s.token,info.index);
    e.prepareEdit(s.token,info.index);e.draft(s.token,info.index,markdown('Index','Fictional retained workshop observations. '.repeat(220)),key());
    e.publish(s.token,e.review(s.token,'Scripted oversized starting page','Trigger independent structural maintenance.',[],key()).token,key());
    e.tasks.finish(s.token,'success','Saved the fictional starting observations.',key());
  }finally{e.close();}
  // Four turns let both ordinary reports start. The later report holds its
  // second answer until the saving report has settled, so it
  // still needs calls after the first admitted run ends.
  let memoryDone:Promise<unknown>|undefined,afterMemory=0;
  const scripted=scriptedExecutor({delayMs:10,beforeAnswer:async(e,task,step)=>{
    if(e.store.get(task)!.data.batch!==requests.report)return;
    if(step===1){await until(()=>!!memoryDone);await memoryDone!.catch(()=>{});await new Promise(r=>setImmediate(r));}
    if(step>=1&&memoryDone)afterMemory++;
  }});
  const p=new LocalProcessing(dir,{...fixtureConfig,parallelTurns:4,limits:{...fixtureConfig.limits,maxRuns:2}},(e,task,limits)=>{
    const run=scripted(e,task,limits);if(e.store.get(task)!.data.batch===requests.memory)memoryDone=run;return run;},{unitHostState:processingHostState(dir)});
  try{
    const result=await p.drain();assert.equal(result.reason,'run_limit');assert.deepEqual(result.errors,[]);
    assert.equal(result.runs,2);assert.ok(result.calls>20);
    const finished=p.engine.store.list('runner',{state:'finished'});assert.equal(finished.length,2);
    assert.deepEqual(finished.map(r=>p.engine.store.get(r.parent)!.data.batch).sort(),Object.values(requests).sort());
    assert.ok(afterMemory>1,'The report must keep answering after the memory run settles.');
    assert.deepEqual(p.engine.store.list('task',{state:'pending'}).map(t=>t.data.role),['editor']);assert.equal(result.attention.incidents.count,0);
    recordEvidence('structural-admission.json',result);
  }finally{await p.close();}
});

test('watch sees idle external intake and funding changes; quiet checks do not scan or write history',async()=>{
  const {dir}=fixture(false),p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  const watching=p.watch();
  try{
    // Wait for the startup reconciliation to settle, then for two quiet checks, rather than for guessed durations.
    await until(()=>p.metrics.reconciliations>=1);await (p as any).settle();const reads=p.engine.store.reads,writes=p.engine.store.writes,reconciliations=p.metrics.reconciliations;
    const idleBegan=performance.now(),idleCpu=process.cpuUsage(),idleUsage=process.resourceUsage(),idleChecks=p.metrics.changeChecks,idleHints=p.metrics.hints;
    await until(()=>p.metrics.changeChecks>=idleChecks+2);
    assert.equal(p.engine.store.reads,reads);assert.equal(p.engine.store.writes,writes);assert.equal(p.metrics.reconciliations,reconciliations);
    const idleAfter=process.resourceUsage();recordEvidence('idle-resource-cost.json',{elapsedMs:performance.now()-idleBegan,cpuMicros:process.cpuUsage(idleCpu),rssBytes:process.memoryUsage().rss,
      io:{reads:idleAfter.fsRead-idleUsage.fsRead,writes:idleAfter.fsWrite-idleUsage.fsWrite},contextSwitches:{voluntary:idleAfter.voluntaryContextSwitches-idleUsage.voluntaryContextSwitches,involuntary:idleAfter.involuntaryContextSwitches-idleUsage.involuntaryContextSwitches},
      changeChecks:p.metrics.changeChecks-idleChecks,hints:p.metrics.hints-idleHints,storeReads:p.engine.store.reads-reads,storeWrites:p.engine.store.writes-writes,reconciliations:p.metrics.reconciliations-reconciliations,runs:p.metrics.runs,calls:p.metrics.calls});
    const requests=await intake(dir);await new Promise(r=>setTimeout(r,100));assert.equal(p.metrics.runs,0);
    const began=performance.now();await execute(process.execPath,['src/local-admin.ts','unit-fund',dir,'10000','external-fund']);
    await until(()=>Object.values(requests).every(id=>p.engine.store.get(String(id))!.state==='replied'));
    recordEvidence('watch-funding.json',{directory:dir,dispatchAndCompleteMs:performance.now()-began,summary:p.summary()});
  }finally{p.stop();await watching;await p.close();}
});

test('lost/coalesced hints reconcile committed work and restart does not recommission handled reports',async()=>{
  const {dir}=fixture(),p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,recoveryIntervalMs:150}},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  const watching=p.watch();
  try{
    (p as any).watcher.close();(p as any).hostWatcher.close();const first=await intake(dir),second=await intake(dir);
    await until(()=>[...Object.values(first),...Object.values(second)].every(id=>p.engine.store.get(String(id))!.state==='replied'));
    assert.ok(p.metrics.changeChecks>0);assert.equal(p.metrics.hints,0);
  }finally{p.stop();await watching;await p.close();}
  const reopened=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});try{const result=await reopened.drain();assert.equal(result.runs,0);assert.deepEqual(result.errors,[]);}finally{await reopened.close();}
});

test('second coordinator and stale ownership refuse, including another process',async()=>{
  const {dir}=fixture(),p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{
    assert.throws(()=>new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)}),{code:'processing_owned'});
    await assert.rejects(execute(process.execPath,[child,'drain',dir]),error=>String(error).includes('Processing ownership already exists'));
  }finally{await p.close();}
  writeFileSync(join(dir,'processing-owner.json'),JSON.stringify({token:'stale',pid:2147483647,host:'fictional',started:'yesterday'}),{mode:0o600});
  assert.throws(()=>new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)}),{code:'processing_owned'});
  assert.match(readFileSync(join(dir,'processing-owner.json'),'utf8'),/stale/);
  const owner=(pid:number,started:string)=>writeFileSync(join(dir,'processing-owner.json'),JSON.stringify({token:'stale',pid,host:hostname(),operation:'processing',started}),{mode:0o600});
  owner(process.pid,new Date().toISOString());
  assert.throws(()=>new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)}),{code:'processing_owned'});
  writeFileSync(join(dir,'processing-owner.json'),'partial crash record',{mode:0o600});
  assert.throws(()=>new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)}),{code:'processing_owned'});
});

test('a crashed or rebooted processor leaves ownership the next start removes',async()=>{
  const {dir}=fixture(),started=new Date().toISOString();
  // A crash: the recorded process is gone. A reboot: the PID may now name
  // another process, but the owner started before this boot.
  for(const [pid,at] of [[spawnSync(process.execPath,['-e','']).pid!,started],[process.pid,new Date(Date.now()-uptime()*1000-3600_000).toISOString()]] as const){
    writeFileSync(join(dir,'processing-owner.json'),JSON.stringify({token:'crashed',pid,host:hostname(),operation:'processing',started:at}),{mode:0o600});
    const p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
    try{assert.equal(p.staleOwner?.started,at);assert.doesNotMatch(readFileSync(join(dir,'processing-owner.json'),'utf8'),/crashed/);assert.equal((await p.drain()).reason,'drained');}
    finally{await p.close();}
    assert.equal(existsSync(join(dir,'processing-owner.json')),false);
  }
});

for(const parallelTurns of [1,4])test(`global call bound pauses before dispatch and retained run resumes with ${parallelTurns} turns`,async()=>{
  const {dir}=fixture(),requests=await intake(dir);
  const p=new LocalProcessing(dir,{...fixtureConfig,parallelTurns:2,limits:{...fixtureConfig.limits,maxCalls:3}},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  let sessions:number;let retained:{id:string;session:string;fingerprint:string;calls:number}[]=[];
  try{
    const result=await p.drain();assert.equal(result.reason,'call_limit');assert.equal(result.calls,3);assert.deepEqual(result.errors,[]);
    assert.equal(p.engine.store.list('incident').length,0);assert.equal(p.engine.store.list('usage',{state:'unknown'}).length,0);
    assert.equal(p.engine.resource(fixtureConfig.resource)!.data.available,true);sessions=p.engine.store.list('session').length;
    retained=p.engine.store.list('runner').map(r=>({id:r.id,session:r.data.session,fingerprint:r.data.fingerprint,calls:r.data.calls}));
    assert.ok(p.engine.store.list('runner',{state:'paused'}).length);recordEvidence('bounded-pause.json',{directory:dir,result});
  }finally{await p.close();}
  const next=new LocalProcessing(dir,{...fixtureConfig,parallelTurns},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{
    const result=await next.drain();assert.deepEqual(result.errors,[]);
    for(const id of Object.values(requests) as string[])assert.equal(next.engine.store.get(id)!.state,'replied');
    for(const old of retained){const run=next.engine.store.get(old.id)!;assert.equal(run.data.session,old.session);assert.equal(run.data.fingerprint,old.fingerprint);assert.ok(run.data.calls>=old.calls);
      const task=next.engine.store.get(run.data.task)!;assert.equal(task.data.spent,next.engine.store.list('usage',{parent:task.id}).reduce((n,u)=>n+u.data.amount,0));
    }
    assert.equal(next.engine.store.list('session').length,sessions!);assert.equal(next.engine.store.list('incident').length,0);
  }finally{await next.close();}
});

for(const pauseResource of [false,true])test(`run-bound editor retains its review and resumes once after resource pause ${pauseResource}`,async()=>{
  const f=await editorCycle(),{dir}=f;
  let p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:3}},editorCycleExecutor(f.script),{unitHostState:processingHostState(dir)});
  let reviewer:string,retainedRuns:any[],retainedReview:any,retainedDrafts:any[],publications:any[];
  try{
    const result=await drainEditor(p);assert.equal(result.reason,'run_limit');assert.deepEqual(result.errors,[]);assert.equal(result.runs,3);
    const child=p.engine.store.list('task').find(t=>t.data.role==='reviewer')!;assert.ok(child);assert.equal(child.state,'pending');reviewer=child.id;
    assert.equal(p.engine.store.list('runner',{parent:reviewer}).length,0);
    retainedRuns=p.engine.store.list('runner');assert.equal(retainedRuns.length,3);
    const paused=retainedRuns.filter(r=>r.state==='paused');assert.equal(paused.length,1);assert.equal(paused[0].parent,child.parent);assert.equal(paused[0].data.owner,null);
    retainedReview=p.engine.store.get(child.data.stage)!;retainedDrafts=p.engine.store.list('draft',{state:'active'});assert.equal(retainedDrafts.length,1);
    publications=p.engine.store.list('publication');assert.equal(publications.length,1);assert.equal(p.engine.store.list('verdict').length,0);
    assert.equal(p.engine.store.list('freeze',{state:'active'}).length,1);
    assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);
    recordEvidence(`editor-run-limit-${pauseResource}.json`,{result,retainedRuns,retainedReview,retainedDrafts});
  }finally{await p.close();}
  if(pauseResource)setProcessingResource(dir,fixtureConfig.resource,false);
  p=new LocalProcessing(dir,fixtureConfig,editorCycleExecutor(f.script),{unitHostState:processingHostState(dir)});
  try{
    if(pauseResource){
      const held=await p.drain();assert.equal(held.runs,0);assert.equal(held.calls,0);assert.equal(p.engine.resource(fixtureConfig.resource)!.data.available,false);
      assert.deepEqual(p.engine.store.get(retainedReview.id),retainedReview);assert.deepEqual(p.engine.store.list('draft',{state:'active'}),retainedDrafts);
      p.engine.setResource(fixtureConfig.resource,true);
    }
    const result=await drainEditor(p);assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);
    assertEditorCycle(p,f);assert.equal(p.engine.store.get(reviewer!)!.state,'finished');assert.equal(p.engine.store.get(retainedReview.id)!.state,'published');
    for(const run of retainedRuns!){const current=p.engine.store.get(run.id)!;assert.equal(current.data.session,run.data.session);assert.equal(current.data.fingerprint,run.data.fingerprint);assert.equal(current.state,'finished');}
    for(const publication of publications!)assert.deepEqual(p.engine.store.get(publication.id),publication);
    const counters={...p.metrics},usage=p.engine.store.list('usage').length;
    await p.drain();assert.equal(p.metrics.runs,counters.runs);assert.equal(p.metrics.calls,counters.calls);assert.equal(p.engine.store.list('usage').length,usage);
    recordEvidence(`editor-run-limit-continuation-${pauseResource}.json`,result);
  }finally{await p.close();}
});

test('operator stop releases a private-save wait and resumes the same editor and saving task',async()=>{
  const f=await editorCycle(),{dir}=f;let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
  const executor=editorCycleExecutor(f.script,{beforeAnswer:async(e,task,step)=>{
    const t=e.store.get(task)!;
    if(t.data.role==='report'&&t.memoir===e.store.get(f.script.privateIndex)!.memoir&&step===0){entered();await hold;}
  }});
  let p=new LocalProcessing(dir,fixtureConfig,executor,{unitHostState:processingHostState(dir)}),retained:any[],publications:any[];
  try{
    const draining=drainEditor(p);
    await Promise.race([ready,draining.then(()=>{throw Error('Processor ended before the private save got its turn.');})]);
    p.stop();release();const result=await draining;assert.equal(result.reason,'operator_stop');assert.deepEqual(result.errors,[]);
    retained=p.engine.store.list('runner').filter(r=>r.state==='paused');assert.equal(retained.length,2);
    publications=p.engine.store.list('publication');assert.equal(publications.length,2);
    assert.equal(p.engine.store.list('batch',{state:'pending'}).length,1);assert.equal(result.attention.unknownUsage.count,0);
    const calls=p.metrics.calls,writes=p.engine.store.writes;await new Promise(r=>realTimeout(r,40));
    assert.equal(p.metrics.calls,calls);assert.equal(p.engine.store.writes,writes,'Stopped wait cannot write a late result.');
  }finally{release();await p.close();}
  p=new LocalProcessing(dir,fixtureConfig,editorCycleExecutor(f.script),{unitHostState:processingHostState(dir)});
  try{
    const result=await drainEditor(p);assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assertEditorCycle(p,f);
    for(const old of retained!){const run=p.engine.store.get(old.id)!;assert.equal(run.state,'finished');assert.equal(run.data.session,old.data.session);}
    for(const old of publications!)assert.deepEqual(p.engine.store.get(old.id),old);
  }finally{await p.close();}
});

test('failed reports retain their own dispatch and never receive another automatic task',async()=>{
  const {dir,info}=fixture(),requests=await intake(dir),p=new LocalProcessing(dir,fixtureConfig,async(e,task,limits)=>{
    if(e.store.get(task)!.data.role==='report'){e.tasks.failTask(task,'Confirmed scripted execution failure.');return;}
    return scriptedExecutor()(e,task,limits);
  },{unitHostState:processingHostState(dir)});
  let retained:any[];
  const records=(e:LocalProcessing['engine'])=>Object.values(requests).map(id=>{
    const batch=e.store.get(String(id))!,task=e.store.get(batch.data.task)!;
    const dispatch=e.store.list('report-dispatch',{parent:task.id});
    assert.equal(batch.state,'pending');assert.equal(batch.data.executionFailure.task,task.id);assert.equal(task.state,'failed');
    assert.equal(dispatch.length,1);assert.equal(dispatch[0].data.batch,batch.id);
    return {batch,task,dispatch};
  });
  try{
    await p.drain();retained=records(p.engine);
    assert.equal(retained.length,2,'Each of the two sent reports owns its own failed task.');
    assert.deepEqual(p.engine.work.pending([info.memoir],[]).pending,[]);
  }finally{await p.close();}
  const next=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});try{
    const result=await next.drain();assert.equal(result.runs,0);assert.equal(result.calls,0);
    assert.deepEqual(records(next.engine),retained!);assert.equal(next.engine.store.list('task').length,retained!.length);
    assert.deepEqual(next.engine.work.pending([info.memoir],[]).pending,[]);
    assert.equal(next.engine.store.list('publication').length,0);
  }finally{await next.close();}
});

test('clean worker process wakes for intake from another process and exits gracefully',async()=>{
  const {dir}=fixture(),processWorker=spawn(process.execPath,[child,'watch',dir],{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';processWorker.stdout.on('data',d=>{stdout+=d;});processWorker.stderr.on('data',d=>{stderr+=d;});
  const ended=new Promise<number|null>(resolve=>processWorker.once('exit',resolve));
  try{
    await until(()=>stdout.includes('"ready":true'));const requests=await intake(dir);
    const e=openProcessingUnit(dir);try{await until(()=>Object.values(requests).every(id=>e.store.get(String(id))!.state==='replied'));}finally{e.close();}
    processWorker.kill('SIGTERM');assert.equal(await ended,0,stderr);assert.equal(existsSync(join(dir,'processing-owner.json')),false);
    recordEvidence('two-process-watch.json',{directory:dir,stdout,stderr});
  }finally{if(processWorker.exitCode===null)processWorker.kill('SIGKILL');}
});

test('configuration rejects missing/unbounded fields before opening work',()=>{
  assert.throws(()=>parseProcessingConfig({}),{code:'processing_config'});
  for(const limits of [{maxRuns:0},{durationMs:Infinity},{recoveryIntervalMs:0},{maxCalls:-1}])assert.throws(()=>parseProcessingConfig({...fixtureConfig,limits:{...fixtureConfig.limits,...limits}}),{code:'processing_limits'});
});

test('a retained serious native fault holds a new processor\'s work without another worker or incident',async()=>{
  const {dir,info}=fixture(),e=openProcessingUnit(dir);let faulted='';
  try{e.configureInternalExecution(info.memoir,fixtureConfig.resource);faulted=fixtureScribe(e,info.memoir,{assignment:'Fictional failed commissioned work.'},key()).task;e.tasks.alarm(faulted,'Confirmed fictional execution fault.');}finally{e.close();}
  // The task's alarm pauses processing, not the unit: the processor starts and dispatches nothing.
  const p=new LocalProcessing(dir,fixtureConfig,async()=>assert.fail('No worker may start'),{unitHostState:processingHostState(dir)});
  try{const result=await p.drain();assert.deepEqual(result.errors,[]);assert.equal(result.attention.incidents.count,1);assert.equal(p.engine.store.get(faulted)!.state,'fault');
    assert.equal(memoirAvailability(p.engine.store)?.state,'processing_paused');}finally{await p.close();}
});

test('per-run bound is a visible retained pause without a fabricated inference failure',async()=>{
  const {dir}=fixture();await intake(dir);
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1,maxCallsPerRun:2}},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{const result=await p.drain();assert.equal(result.reason,'per_run_call_limit');assert.deepEqual(result.errors,[]);assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);assert.ok(p.engine.store.list('runner',{state:'paused'}).length);}finally{await p.close();}
});

test('duration stops after the in-flight response settles without resetting an operator resource',async t=>{
  const {dir}=fixture();await intake(dir);
  // On a mocked clock the deadline expires during the first response, however
  // long the machine takes to start it.
  t.mock.timers.enable({apis:['setTimeout']});
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1,durationMs:1000}},scriptedExecutor({delayMs:2000}),{unitHostState:processingHostState(dir)});
  try{const draining=p.drain();let settled=false;void draining.then(()=>{settled=true;},()=>{settled=true;});
    await until(()=>p.metrics.calls===1);t.mock.timers.tick(1000);
    while(!settled){t.mock.timers.tick(2000);await new Promise(r=>realTimeout(r,5));}
    const result=await draining;assert.equal(result.reason,'duration_limit');assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);assert.equal(p.engine.store.list('usage').length,1);assert.equal(p.engine.resource(fixtureConfig.resource)!.data.available,true);}finally{await p.close();}
});

test('operator stop overrides closed admission and settles the actual in-flight turn',async()=>{
  const {dir}=fixture();await intake(dir);
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1}},scriptedExecutor({delayMs:100}),{unitHostState:processingHostState(dir)});
  const draining=p.drain();
  try{
    await until(()=>p.metrics.calls===1);p.stop();const result=await draining;
    assert.equal(result.reason,'operator_stop');assert.equal(result.calls,1);assert.deepEqual(result.errors,[]);
    assert.equal(result.attention.unknownUsage.count,0);assert.equal(result.attention.incidents.count,0);
    assert.equal(p.engine.store.list('runner',{state:'paused'}).length,1);assert.equal(p.engine.store.list('usage').length,1);
  }finally{await p.close();}
});

test('an execution rejection after independent admission closes remains an error',async()=>{
  const {dir}=fixture();await intake(dir);
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1}},async()=>{throw new Error('Scripted execution setup failure');},{unitHostState:processingHostState(dir)});
  try{
    const result=await p.drain();assert.equal(result.reason,'error');assert.deepEqual(result.errors.map(e=>e.code),['processing_error']);
    assert.equal(result.runs,1);assert.equal(result.calls,0);assert.equal(p.engine.store.list('runner').length,0);
  }finally{await p.close();}
});

test('unknown usage during closed admission remains retained and blocks another foreground process',async()=>{
  const {dir}=fixture();await intake(dir);const executeWorker=scriptedExecutor();
  const p=new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:1}},(e,t,limits)=>executeWorker(e,t,{...limits,charge:()=>null}),{unitHostState:processingHostState(dir)});
  try{
    const result=await p.drain();assert.equal(result.calls,1);assert.equal(result.attention.unknownUsage.count,1);
    assert.equal(p.engine.store.list('runner',{state:'paused'}).length,1);assert.ok(p.engine.store.list('task').every(t=>t.state!=='finished'));
  }finally{await p.close();}
  const next=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{const result=await next.drain();assert.equal(result.reason,'needs_attention');assert.equal(result.runs,0);assert.equal(result.attention.unknownUsage.count,1);}finally{await next.close();}
});

test('operator resource names cannot overwrite existing memoir records',()=>{
  const {dir,info}=fixture();setProcessingResource(dir,info.index,true);
  const e=openProcessingUnit(dir);try{assert.equal(e.store.get(info.index)!.kind,'page');}finally{e.close();}
});

test('released foreground CLI drains and exits at a watch deadline without loading idle provider credentials',async()=>{
  const {dir}=fixture(false),path=join(dir,'processing.json');
  // Only the watch runs to the 150 ms deadline: a drain on a loaded machine can take longer than that to finish.
  const config={...fixtureConfig,parallelTurns:4,runtime:resolve('runtime.json'),privateStateRoot:join(dir,'absent-provider-state')};
  writeFileSync(path,JSON.stringify(config),{mode:0o600});
  const drained=await execute(process.execPath,['src/local-process.ts','drain','--unit',dir,path,'--host-state',processingHostState(dir)]);
  writeFileSync(path,JSON.stringify({...config,limits:{...config.limits,durationMs:150}}),{mode:0o600});
  assert.match(drained.stdout,/"processing":"ready"/);assert.match(drained.stdout,/"reason": "drained"/);assert.match(drained.stdout,/"runs": 0/);
  assert.equal(JSON.parse(drained.stdout.split("\n")[0]).parallelTurns,4);assert.match(drained.stdout,/"parallelTurns": 4/);
  const watched=await execute(process.execPath,['src/local-process.ts','watch','--unit',dir,path,'--host-state',processingHostState(dir)]);
  assert.match(watched.stdout,/"reason": "duration_limit"/);assert.match(watched.stdout,/"calls": 0/);assert.equal(existsSync(join(dir,'processing-owner.json')),false);
  recordEvidence('released-cli-idle.json',{directory:dir,drained:drained.stdout,watched:watched.stdout});
});

const continuousConfig={...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null}};
test('native processing rejects unlimited call ceilings before ownership or work',()=>{
  const {dir}=fixture();
  assert.deepEqual(parseProcessingConfig(continuousConfig),continuousConfig);
  for(const name of ['maxCalls','maxCallsPerRun']){
    assert.throws(()=>new LocalProcessing(dir,{...fixtureConfig,limits:{...fixtureConfig.limits,[name]:null}},scriptedExecutor(),{unitHostState:processingHostState(dir)}),{code:'supervised_test_mode_required'});
    assert.equal(existsSync(join(dir,'processing-owner.json')),false);
  }
  for(const name of ['contextCeiling','responseReserve','recoveryIntervalMs'])assert.throws(()=>parseProcessingConfig({...continuousConfig,limits:{...continuousConfig.limits,[name]:null}}),{code:'processing_limits'});
});
test('native continuous processing drains a direct editor, reviewer and private save with exact accounting',async()=>{
  const f=await editorCycle(),{dir}=f;
  const p=new LocalProcessing(dir,continuousConfig,editorCycleExecutor(f.script),{unitHostState:processingHostState(dir)});
  try{
    const result=await drainEditor(p);assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.peakCalls,1);
    assertEditorCycle(p,f);assert.equal(result.calls,p.engine.store.list('runner').reduce((n,r)=>n+r.data.calls,0));
    assert.equal(result.attention.unknownUsage.count,0);
  }finally{await p.close();}
});
test('native continuous operator stop settles one in-flight turn and same config resumes intact',async()=>{
  const {dir}=fixture();await intake(dir);const executeWorker=scriptedExecutor({delayMs:50});
  const p=new LocalProcessing(dir,continuousConfig,executeWorker,{unitHostState:processingHostState(dir)});let run:string;
  try{
    const drained=p.drain();await until(()=>p.metrics.calls===1);p.stop();const result=await drained;
    assert.equal(result.reason,'operator_stop');assert.equal(result.calls,1);assert.deepEqual(result.errors,[]);assert.equal(result.attention.unknownUsage.count,0);
    const runs=p.engine.store.list('runner');assert.ok(runs.every(r=>r.state==='paused'));assert.equal(runs.reduce((n,r)=>n+r.data.calls,0),1);run=runs.find(r=>r.data.calls===1)!.id;
  }finally{await p.close();}
  const next=new LocalProcessing(dir,continuousConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{const result=await next.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(next.engine.store.get(run!)!.state,'finished');assert.ok(next.engine.store.list('task').every(t=>t.state==='finished'));}
  finally{await next.close();}
});
test('native continuous processing preserves real funding and unknown-usage admission controls',async()=>{
  const unfunded=fixture(false);await intake(unfunded.dir);const empty=new LocalProcessing(unfunded.dir,continuousConfig,scriptedExecutor(),{unitHostState:processingHostState(unfunded.dir)});
  try{const result=await empty.drain();assert.equal(result.calls,0);assert.equal(result.runs,0);}finally{await empty.close();}
  const {dir}=fixture();await intake(dir);const executeWorker=scriptedExecutor();
  const p=new LocalProcessing(dir,continuousConfig,(e,t,limits)=>executeWorker(e,t,{...limits,charge:()=>null}),{unitHostState:processingHostState(dir)});
  try{const result=await p.drain();assert.equal(p.engine.store.list('usage').length,1);assert.equal(result.attention.unknownUsage.count,1);assert.ok(p.engine.store.list('task').every(t=>t.state!=='finished'));}finally{await p.close();}
  const next=new LocalProcessing(dir,continuousConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{const result=await next.drain();assert.equal(result.reason,'needs_attention');assert.equal(result.runs,0);}finally{await next.close();}
  // The held status keeps the server unit from restarting into the same hold.
  const path=join(dir,'processing.json');
  writeFileSync(path,JSON.stringify({...continuousConfig,runtime:resolve('runtime.json'),privateStateRoot:join(dir,'absent-provider-state')}),{mode:0o600});
  await assert.rejects(()=>execute(process.execPath,['src/local-process.ts','watch','--unit',dir,path,'--host-state',processingHostState(dir)]),e=>(e as any).code===HELD_EXIT&&/"reason": "needs_attention"/.test((e as any).stdout));
  assert.equal(existsSync(join(dir,'processing-owner.json')),false);
});
test('released CLI native watch has no deadline and handles SIGTERM without provider startup',async()=>{
  const {dir}=fixture(false),path=join(dir,'processing.json');
  writeFileSync(path,JSON.stringify({...continuousConfig,runtime:resolve('runtime.json'),privateStateRoot:join(dir,'absent-provider-state')}),{mode:0o600});
  const child=spawn(process.execPath,['src/local-process.ts','watch','--unit',dir,path,'--host-state',processingHostState(dir)],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',c=>stdout+=c);child.stderr.on('data',c=>stderr+=c);const ended=new Promise<number|null>(r=>child.on('exit',r));
  try{await until(()=>stdout.includes('"processing":"ready"'));assert.equal(child.exitCode,null);child.kill('SIGTERM');assert.equal(await ended,0,stderr);assert.match(stdout,/"reason": "operator_stop"/);assert.equal(existsSync(join(dir,'processing-owner.json')),false);}
  finally{if(child.exitCode===null)child.kill('SIGKILL');}
});

test('native continuous configuration can retain an aggregate call ceiling',async()=>{
  const {dir}=fixture();await intake(dir);const p=new LocalProcessing(dir,{...continuousConfig,limits:{...continuousConfig.limits,maxCalls:2}},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  try{const result=await p.drain();assert.equal(result.reason,'call_limit');assert.equal(result.calls,2);assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);}
  finally{await p.close();}
});

for(const parallelTurns of [1,4])test(`resource-resumed memory and report handoffs start successors after the old invocation settles (${parallelTurns} turns)`,async()=>{
  const {dir}=fixture(),requests=await intake(dir);
  const handoff=scriptedExecutor({buildActions:(e,task)=>{
    const record=e.store.get(task)!;
    const pages:string[]=[],seen=new Set<string>();
    const visit=(id:string)=>{if(seen.has(id))return;seen.add(id);const p=e.store.get(id)!.data;if(p.parent)visit(p.parent);for(const r of p.requires??[])visit(r);pages.push(id);};
    visit(`sys_${record.data.role}`);
    return [...pages.map(page=>()=>({name:'read',arguments:{page}})),
      ()=>({name:'task_scratchpad',arguments:{text:'Fictional resource pause is settled. Continue the same originals in a fresh context.'}}),
      ()=>({name:'session_handoff',arguments:{text:'No publication or reply yet. Investigate and complete the retained originals.'}})];
  }});
  const first=new LocalProcessing(dir,{...fixtureConfig,parallelTurns:2,limits:{...fixtureConfig.limits,maxCalls:3}},handoff,{unitHostState:processingHostState(dir)});
  let paused:any[];
  try{const result=await first.drain();assert.equal(result.reason,'call_limit');assert.deepEqual(result.errors,[]);
    paused=first.engine.store.list('runner',{state:'paused'});assert.equal(paused.length,2);
  }finally{await first.close();}
  const finish=scriptedExecutor(),starts=new Map<string,number>();
  const next=new LocalProcessing(dir,{...fixtureConfig,parallelTurns},(e,task,limits)=>{
    starts.set(task,(starts.get(task)??0)+1);return (limits.resumeRun?handoff:finish)(e,task,limits);
  },{unitHostState:processingHostState(dir)});
  try{
    const result=await next.drain();assert.deepEqual(result.errors,[]);assert.equal(result.reason,'drained');
    for(const original of Object.values(requests))assert.equal(next.engine.store.get(String(original))!.state,'replied');
    for(const old of paused!){
      assert.equal(next.engine.store.get(old.data.session)!.state,'handed_off');
      assert.equal(next.engine.store.list('session',{parent:old.parent}).length,2);
      assert.equal(starts.get(old.parent),2,'One resumed invocation and exactly one successor.');
      assert.equal(next.engine.store.get(old.parent)!.state,'finished');
    }
    assert.equal(result.attention.incidents.count,0);assert.equal(result.attention.unknownUsage.count,0);
  }finally{await next.close();}
});

test('a failed batch is never reassigned; an explicitly resent report keeps its preexisting root after reopening',async()=>{
 const {dir,info}=fixture(),e=openProcessingUnit(dir);
 const credential=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8')).token,s=e.contexts.open(credential,key());prepare(e,s.token,s.entry);prepare(e,s.token,info.index);
 const original=sendMemory(e,s.token,'Retain the fictional delivery deadline.',{source:{title:'Fictional supplier',content:'The workshop accepts deliveries until 17:00.'}}).batch;
 e.configureInternalExecution(info.memoir,fixtureConfig.resource);
 assert.equal(e.work.pending([info.memoir],[]).pending.find(w=>w.kind==='batch')!.id,original);
 const old=e.tasks.launchBatch(original,key()).task!;e.tasks.failTask(old,'Fictional verified execution failure before any inference.');
 const oldRecord=e.store.get(old),failed=e.store.get(original);
 assert.throws(()=>fixtureScribe(e,info.memoir,{assignment:'Complete the same fictional batch.',batch:original},key()),/batch_unavailable/);
 // The sender deliberately sends a new report; the failed original is never recommissioned.
 const replacement=sendMemory(e,s.token,'Remember the fictional delivery deadline.',{source:{title:'Fictional supplier resend',content:'The workshop accepts deliveries until 17:00.'}}).batch;
 const root=e.tasks.launchBatch(replacement,key()).task!;
 assert.notEqual(replacement,original);assert.equal(e.store.get(root)!.data.batch,replacement);
 assert.equal(e.store.get(original)!.data.task,old);
 assert.deepEqual(e.work.pending([info.memoir],[]).pending.map(w=>[w.kind,w.task]),[['task',root]]);e.close();
 const p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(dir)});try{
  const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);
  assert.equal(p.engine.store.get(root)!.state,'finished');assert.deepEqual(p.engine.store.get(old),oldRecord);assert.deepEqual(p.engine.store.get(original),failed);
  assert.deepEqual(p.engine.work.pending([info.memoir],[]).pending,[]);
  assert.equal(p.engine.store.list('report-dispatch',{parent:old}).length,1);
  assert.equal(p.engine.store.list('report-dispatch',{parent:root}).length,1);
  assert.equal(p.engine.store.get(replacement)!.data.task,root);assert.equal(p.engine.store.get(replacement)!.state,'replied');
  assert.equal(p.engine.store.list('task').length,2);assert.equal(p.engine.store.list('publication',{parent:root}).length,1);
 }finally{await p.close();}
});

test('unexpected required durable-context loss holds its task and memoir before that memoir\'s queued work can run',async()=>{
 const {dir,info}=fixture();const requests=await intake(dir);
 const e=openProcessingUnit(dir);
 e.configureInternalExecution(info.memoir,fixtureConfig.resource);
 const w=worker(e,info.memoir,requests.memory),task=e.store.get(w.task)!;
 const file=join(dir,'durable','run_missing.sqlite');
 e.store.put({id:'run_missing',kind:'runner',memoir:info.memoir,actor:task.actor,parent:w.task,state:'paused',data:{task:w.task,session:w.session,durable:{format:DURABLE_FORMAT,file},owner:null,calls:0}});
 e.close();let calls=0;
 const p=new LocalProcessing(dir,fixtureConfig,async()=>{calls++;throw new Error('No worker may run after missing required context.');},{unitHostState:processingHostState(dir)});
 try{
  // The processor proceeds (D-562); the engine's serious-alarm check keeps this
  // memoir's queued work from dispatching while the incident is active.
  const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(calls,0);
  assert.equal(result.attention.incidents.count,1);assert.equal(result.attention.incidents.first[0].task,w.task);
  assert.equal(p.engine.store.get(w.task)!.state,'fault');assert.equal(p.engine.store.get('run_missing')!.state,'fault');
  assert.equal(p.engine.store.get(requests.memory)!.state,'pending');assert.equal(p.engine.store.get(requests.report)!.state,'pending');
  assert.equal(p.engine.store.list('incident',{state:'active'}).length,1);
  assert.ok(p.engine.store.list('message').some(m=>m.data.kind==='execution-failure'));
 }finally{await p.close();}
 const again=new LocalProcessing(dir,fixtureConfig,async()=>{calls++;throw new Error('No retry.');},{unitHostState:processingHostState(dir)});
 try{assert.deepEqual((await again.drain()).errors,[]);}finally{await again.close();}assert.equal(calls,0);
});
