import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,realpathSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {updateUnit} from '../src/local-update.ts';
import {LocalProcessing} from '../src/local-processing.ts';
import {reconcileDurableRunners} from '../src/durable-runner.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {row} from '../src/store.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {setup,fixtureScribe} from './helpers.ts';

// Drills for the Pi Durable runner behind the processing host (D-518 stage 3).
// Each processor is a separate process killed without cleanup, as a crash or a
// deploy's forced stop would leave it.
const intakeChild=resolve('test/fixtures/local-processing-child.ts'),processor=resolve('test/fixtures/durable-processing-child.ts');
const execute=promisify(execFile);
const stopChildren=new WeakMap<object,(()=>Promise<void>)[]>();
function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-durable-'))),dir=join(root,'Private workshop');
  t.after(async()=>{for(const stop of stopChildren.get(t)??[])await stop();stopChildren.delete(t);rmSync(root,{recursive:true,force:true});});
  const info=initializeProcessingUnit(dir,'Fictional workshop','Owner');
  setProcessingResource(dir,fixtureConfig.resource,true);fundProcessingUnit(dir,100000,'fund');
  return {dir,info};
}
async function intake(dir:string,information?:string){return JSON.parse((await execute(process.execPath,[intakeChild,'intake',dir,...(information?[information]:[])])).stdout) as {memory:string;report:string};}
/** Observe the child through stream closure, so a missing milestone reports its
 * complete stdout/stderr instead of hanging after the child has already left. */
function start(t:any,options:object){
  const child=spawn(process.execPath,[processor,JSON.stringify(options)],{stdio:['ignore','pipe','pipe']});
  const lines:any[]=[];let stderr='',stdout='',buffer='',exit:{code:number|null;signal:string|null}|undefined;
  type Waiter={match:(line:any)=>boolean;resolve:(line:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
  const waiters=new Set<Waiter>();
  const diagnostic=(reason:string)=>new Error(`${reason}: ${JSON.stringify({exit,stdout,stderr})}`);
  const clear=(waiter:Waiter)=>{clearTimeout(waiter.timer);waiters.delete(waiter);};
  const guard=setTimeout(()=>child.kill('SIGKILL'),120_000);
  child.stdout.on('data',chunk=>{stdout+=chunk;buffer+=chunk;let i;
    while((i=buffer.indexOf('\n'))>=0){const line=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);lines.push(line);
      for(const waiter of waiters)if(waiter.match(line)){clear(waiter);waiter.resolve(line);}}
  });
  child.stderr.on('data',chunk=>stderr+=chunk);
  const exited=new Promise<{code:number|null;signal:string|null}>(resolve=>child.on('close',(code,signal)=>{
    exit={code,signal};clearTimeout(guard);
    for(const waiter of waiters){clear(waiter);waiter.reject(diagnostic('Processor exited before fixture milestone'));}resolve(exit);
  }));
  child.on('error',error=>{stderr+=String(error);});
  const stops=stopChildren.get(t)??[];stopChildren.set(t,stops);stops.push(async()=>{if(!exit)child.kill('SIGKILL');await exited;});
  const until=(match:(line:any)=>boolean,timeout=60_000)=>{
    const found=lines.find(match);if(found)return Promise.resolve(found);
    if(exit)return Promise.reject(diagnostic('Processor exited before fixture milestone'));
    return new Promise<any>((resolve,reject)=>{
      const waiter={match,resolve,reject,timer:setTimeout(()=>{waiters.delete(waiter);reject(diagnostic('Timed out waiting for fixture milestone'));},timeout)};
      waiters.add(waiter);
    });
  };
  return {child,lines,exited,until,stderr:()=>stderr};
}
async function until(check:()=>boolean,settlement:Promise<unknown>,timeout=60_000){
  let stopped=false;
  const milestone=(async()=>{const began=Date.now();while(!stopped&&!check()){
    if(Date.now()-began>timeout)throw new Error('Timed out waiting for fixture state');await new Promise(r=>setTimeout(r,20));
  }})();
  try{await Promise.race([milestone,settlement.then(()=>{if(!check())throw new Error('Processor settled before fixture state');})]);}
  finally{stopped=true;}
}
const durableFiles=(dir:string)=>existsSync(join(dir,'durable'))?readdirSync(join(dir,'durable')):[];

/** Host cleanup must not change any retained logical work or bookkeeping. */
function logicalDigest(e:Engine){
  const hash=createHash('sha256'),encode=(value:unknown)=>JSON.stringify(value,(_key,x)=>
    typeof x==='bigint'?{integer:String(x)}:ArrayBuffer.isView(x)?{blob:Buffer.from(x.buffer,x.byteOffset,x.byteLength).toString('hex')}:x);
  for(const header of ['user_version','application_id'])hash.update(encode(e.store.db.prepare(`PRAGMA ${header}`).get()));
  for(const table of e.store.db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' ORDER BY name").all()){
    hash.update(encode(table));const query=e.store.db.prepare('SELECT * FROM "'+String(table.name).replaceAll('"','""')+'"');query.setReadBigInts(true);
    for(const row of query.iterate())hash.update(encode(row));
  }
  return hash.digest('hex');
}

test('a missing child milestone rejects on exit with captured process output',async t=>{
  const {dir}=fixture(t),p=start(t,{dir,mode:'drain'});
  await assert.rejects(p.until(l=>l.hanging),/Processor exited before fixture milestone.*ready/s);
  assert.equal((await p.exited).code,0);
  await assert.rejects(p.until(l=>l.hanging),/Processor exited before fixture milestone/);
});

test('a missing milestone in a live child has a bounded wait',async t=>{
  const {dir}=fixture(t),p=start(t,{dir,mode:'watch'});await p.until(l=>l.ready);
  await assert.rejects(p.until(l=>l.hanging,20),/Timed out waiting for fixture milestone.*ready/s);
  p.child.kill('SIGTERM');assert.equal((await p.exited).code,0);
});

for(const delayMs of [0,30,80,150])test(`a report survives a processor kill ${delayMs} ms into its reviewer wait and publishes once`,async t=>{
  const {dir,info}=fixture(t),requests=await intake(dir);
  const rules={thisPage:'Keep the delivery deadline with its source.',everythingBelow:''};
  {const e=openProcessingUnit(dir);try{e.store.put(row('companion',`companion:${info.index}`,info.memoir,{page:info.index,revision:crypto.randomUUID(),text:ruleDocument(rules)},'',info.index));}finally{e.close();}}
  const predecessor=join(dirname(dir),'historical-session.sqlite');writeFileSync(predecessor,'retained predecessor');
  // 1. A real local rule requires independent review. Kill the writer while
  // its same-session wait is pending; the reviewer cannot yet have approved.
  const first=start(t,{dir,mode:'drain',reviewed:true,kill:{role:'report',tool:'task_wait',delayMs}});
  const {killing,call:interruptedCall}=await first.until(l=>l.killing);
  assert.equal((await first.exited).signal,'SIGKILL',first.stderr());
  let writer='',runId='',session='';
  {const e=openProcessingUnit(dir);try{
    const m=e.store.list('task').find(x=>x.data.batch===requests.memory)!;writer=m.id;assert.equal(killing,writer);
    assert.equal(m.state,'running');
    const run=e.store.list('runner',{parent:m.id})[0]!;assert.equal(run.state,'running');assert.ok(run.data.durable);runId=run.id;session=run.data.session;
    assert.equal(e.store.list('publication').length,0);assert.equal(e.store.list('verdict').length,0);
    assert.equal(e.store.list('draft',{state:'active'}).length,1);
    const waits=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result'").all(writer).map(r=>JSON.parse(String(r.data))).filter(r=>r.name==='task_wait');
    assert.equal(waits.length,0,'killed wait has no invented result');
    run.data.durable.file=predecessor;e.store.put(run);
    assert.ok(e.store.list('task').some(x=>x.parent===m.id&&x.state!=='finished'),'a child is still unfinished');
    assert.ok(durableFiles(dir).includes(`${run.id}.sqlite`));
  }finally{e.close();}}
  // 2. A redeploy's routine update clears the dead processor's ownership file
  // (a crash outside a deploy still needs that step, #105) and keeps every
  // Pi Durable session. The new processor resumes the writer where it stopped,
  // inside task_wait, and its reviewer. Historical paths grant no file authority.
  assert.deepEqual(updateUnit(dir).failedTasks,[]);
  const second=start(t,{dir,mode:'drain',reviewed:true});const {code}=await second.exited;
  assert.equal(code,0,second.stderr());
  const {result}=await second.until(l=>l.result);
  const e=openProcessingUnit(dir);try{
    const tasks=e.store.list('task');
    assert.deepEqual(result.errors,[],JSON.stringify({tasks:tasks.map(x=>[x.id,x.data.role,x.state]),incidents:e.store.list('incident').map(i=>i.data),failures:e.store.list('failure').map(i=>i.data),runners:e.store.list('runner').map(r=>[r.parent,r.state,r.data.pauseReason]),refusals:e.store.db.prepare("SELECT data FROM events WHERE type IN ('durable_refusal','durable_report')").all()}));
    assert.equal(result.reason,'drained');assert.equal(result.attention.incidents.count,0);
    assert.ok(tasks.every(x=>x.state==='finished'),JSON.stringify(tasks.map(x=>[x.data.role,x.state])));
    assert.ok(tasks.some(x=>x.data.role==='reviewer'));
    // The writer and its unfinished call resumed in the same run and session.
    assert.equal(e.store.list('session',{parent:writer}).length,1);assert.equal(e.store.list('runner',{parent:writer}).length,1);
    assert.equal(e.store.get(runId)!.data.session,session);assert.equal(e.store.get(runId)!.state,'finished');
    const children=tasks.filter(x=>x.parent===writer);assert.equal(children.length,1);
    const reviewer=children[0];assert.equal(reviewer.data.role,'reviewer');
    const review=e.store.get(reviewer.data.stage)!,verdicts=e.store.list('verdict'),publications=e.store.list('publication');
    assert.equal(review.data.reviewScope,'rules');assert.equal(verdicts.length,1);assert.equal(verdicts[0].parent,reviewer.id);
    assert.equal(verdicts[0].data.review,review.id);assert.equal(verdicts[0].data.approved,true);
    assert.equal(publications.length,1);assert.equal(publications[0].parent,writer);assert.deepEqual(publications[0].data.reviewers,[reviewer.id]);
    assert.equal(publications[0].data.session,review.data.session);assert.equal(publications[0].data.candidate[0].revision,review.data.candidate[0].revision);
    const waits=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result'").all(writer).map(r=>JSON.parse(String(r.data))).filter(r=>r.name==='task_wait');
    assert.equal(waits.length,1,'the original pending wait receives one real result');assert.equal(waits[0].call,interruptedCall);
    for(const id of Object.values(requests))assert.equal(e.store.get(id)!.state,'replied');
    assert.equal((e.store.get(info.index)!.data.body as string).split('deliveries until 17:00').length,2,'published once');
    assert.equal(readFileSync(predecessor,'utf8'),'retained predecessor');
    assert.equal(e.store.list('usage',{state:'unknown'}).length,0);
    assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE type='durable_report'").all(),[]);
    for(const task of tasks)assert.equal(task.data.spent,e.store.list('usage',{parent:task.id}).reduce((n,u)=>n+u.data.amount,0));
    assert.equal(e.store.get(`budget:${info.memoir}`)!.data.balance,100000-e.store.list('usage').reduce((sum,u)=>sum+u.data.amount,0),'all charges settle against the shared pool');
    t.diagnostic(JSON.stringify({writer,run:runId,session,reviewer:reviewer.id,review:review.id,interruptedCall,usage:e.store.list('usage').length,first:first.lines,second:second.lines}));
    // A reviewer can finish waiting after its runner has closed. Its task no
    // longer deletes the historical path; only host reconciliation owns cleanup.
    const retained=durableFiles(dir),runs=new Set<string>();
    for(const name of retained){
      assert.match(name,/^run_[a-f0-9]{32}\.sqlite(?:-(?:wal|shm))?$/);
      const id=name.replace(/\.sqlite(?:-(?:wal|shm))?$/,''),run=e.store.get(id)!;
      assert.ok(retained.includes(id+'.sqlite'),'no orphan SQLite sidecar');
      assert.equal(run.kind,'runner');assert.equal(run.state,'finished');assert.equal(run.data.owner,null);
      const task=e.store.get(run.parent)!;assert.equal(task.data.role,'reviewer');assert.equal(task.state,'finished');
      assert.equal(task.data.activeSession,null);
      assert.equal(run.data.task,task.id);assert.equal(e.store.get(run.data.session)!.state,'ended');runs.add(id);
    }
    const before=logicalDigest(e),cleanup=reconcileDurableRunners(e,join(dir,'durable'),fixtureConfig.accounting.microdollars);
    assert.deepEqual({...cleanup,removed:[...cleanup.removed].sort()},{settled:0,removed:[...runs].sort(),orphans:[],failed:[],faulted:[]});
    assert.equal(logicalDigest(e),before,'terminal cleanup preserves every retained logical value');
  }finally{e.close();}
  assert.deepEqual(durableFiles(dir),[],'host reconciliation removes every terminal conversation');
});

test('a request still in flight at a deploy\'s graceful stop is cut off and resent after the update (#114)',async t=>{
  const {dir}=fixture(t);const requests=await intake(dir);
  // 1. The saving report's first request after saving its draft never answers,
  // and ignores its abort. SIGTERM stops new work; once the in-flight grace
  // passes, the request is cut off and the processor ends by itself, well
  // within the deploy's 120 s (server-deploy.sh).
  const first=start(t,{dir,mode:'watch',hang:{role:'report'},interruptAfterMs:200});
  const {hanging}=await first.until(l=>l.hanging);
  first.child.kill('SIGTERM');await first.until(l=>l.stopping);
  const ended=await first.exited;
  assert.deepEqual(ended,{code:0,signal:null},first.stderr());
  const {result:stopped}=await first.until(l=>l.result);
  assert.equal(stopped.reason,'operator_stop');assert.deepEqual(stopped.errors,[]);assert.equal(stopped.attention.incidents.count,0);
  let run='';
  {const e=openProcessingUnit(dir);try{
    const r=e.store.list('runner',{parent:hanging})[0]!;run=r.id;
    assert.equal(r.state,'running');assert.equal(r.data.owner,null);assert.equal(e.store.list('usage',{parent:hanging,state:'unknown'}).length,0);
    // The stop settled the cut-off request as a failed one: this fixture's
    // configured per-call route charges its per-call amount (#114).
    const cut=e.store.list('usage',{parent:hanging}).filter(u=>u.data.cutOff==='processor_stop');
    assert.deepEqual(cut.map(u=>u.data.amount),[fixtureConfig.accounting.microdollars]);
    assert.equal(e.store.list('draft',{state:'active'}).length,1,'the draft written before the stop is kept');
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='runner_interrupted'").get(hanging)!.n,1);
  }finally{e.close();}}
  // 2. The routine update keeps the cut-off Pi Durable session; it ended such
  // tasks before.
  const update=updateUnit(dir);
  assert.deepEqual(update.failedTasks,[]);
  // 3. The restarted processor has nothing left to settle; it resends the
  // request and finishes the work once.
  const second=start(t,{dir,mode:'drain'});const {code}=await second.exited;
  assert.equal(code,0,second.stderr());
  const {result}=await second.until(l=>l.result);
  assert.deepEqual(result.errors,[]);assert.equal(result.attention.incidents.count,0);
  const e=openProcessingUnit(dir);try{
    for(const id of Object.values(requests))assert.equal(e.store.get(id)!.state,'replied');
    assert.ok(e.store.list('task').every(x=>x.state==='finished'));
    assert.equal(e.store.list('session',{parent:hanging}).length,1,'the same session continued');
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='interrupted_call_settled'").get(hanging)!.n,0,'no lost request (D-519)');
    assert.equal(e.store.list('usage',{state:'unknown'}).length,0);
    const index=e.store.get(e.store.get(hanging)!.memoir)!.data.index;
    assert.equal((e.store.get(index)!.data.body as string).split('deliveries until 17:00').length,2,'published once');
    assert.equal(e.store.get(run)!.state,'finished');
    assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE type='durable_report'").all(),[]);
  }finally{e.close();}
  assert.deepEqual(durableFiles(dir),[]);
});

test('a processor killed at five arbitrary points, mid-request and mid-tool, still finishes every task once',async t=>{
  // A fixed sample of the randomized drill run for D-518 stage 3: each kill
  // counts scripted answers or tool starts across tasks and dies before that
  // answer or tool, so the request is resent or the tool rerun. Counting one
  // kind keeps the mix fixed: the scribes run at once, so a count over both
  // kinds landed on tool starts alone in some interleavings (#391). Which
  // ordinary report each kill meets stays arbitrary; the separate reviewed
  // cases above exercise the writer/reviewer dependency.
  const {dir,info}=fixture(t);const requests=await intake(dir);
  const kills:string[]=[];
  for(const chaos of [{kind:'tool',at:2},{kind:'answer',at:4},{kind:'tool',at:6},{kind:'answer',at:8},{kind:'tool',at:10}]){
    const p=start(t,{dir,mode:'drain',chaos:{...chaos,delayMs:0}});const exit=await p.exited;
    if(exit.signal!=='SIGKILL'){assert.equal(exit.code,0,p.stderr());break;}
    kills.push(p.lines.find(l=>l.chaos).kind);updateUnit(dir);
  }
  assert.deepEqual(kills,['tool','answer','tool','answer','tool']);
  const last=start(t,{dir,mode:'drain'});assert.equal((await last.exited).code,0,last.stderr());
  const e=openProcessingUnit(dir);try{
    const tasks=e.store.list('task');
    assert.ok(tasks.every(x=>x.state==='finished'),JSON.stringify(tasks.map(x=>[x.data.role,x.state])));assert.equal(e.store.list('incident').length,0);
    for(const id of Object.values(requests))assert.equal(e.store.get(id)!.state,'replied');
    const index=e.store.get(info.index)!.data.body as string;
    assert.equal(index.split('deliveries until 17:00').length,2);assert.equal(e.store.list('publication').length,1);
    assert.equal(e.store.list('usage',{state:'unknown'}).length,0);
    assert.ok(Number(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type='interrupted_call_settled'").get()!.n)>=2,'each request cut off was settled and resent');
    for(const task of tasks)assert.equal(task.data.spent,e.store.list('usage',{parent:task.id}).reduce((n,u)=>n+u.data.amount,0));
  }finally{e.close();}
  assert.deepEqual(durableFiles(dir),[]);
});

test('a durable session paused when funding runs out resumes in the same session once the memoir is funded again',async t=>{
  const {dir}=fixture(t);const requests=await intake(dir);
  // Each answer costs 40,000 of the 100,000 balance: the third empties it.
  const p=new LocalProcessing(dir,{...fixtureConfig,accounting:{kind:'configured-per-call',microdollars:40000}},scriptedExecutor(),{unitHostState:processingHostState(dir)});
  const watching=p.watch();
  try{
    const paused=()=>p.engine.store.list('runner',{state:'paused'});
    await until(()=>paused().length>0,watching);
    const run=paused()[0]!;assert.ok(run.data.durable);assert.equal(run.data.pauseReason,'resource_pause');
    assert.ok(existsSync(run.data.durable.file),'the paused conversation is kept');
    fundProcessingUnit(dir,10_000_000,'refill');
    await until(()=>Object.values(requests).every(id=>p.engine.store.get(id)!.state==='replied'),watching);
    const resumed=p.engine.store.get(run.id)!;assert.equal(resumed.state,'finished');assert.equal(resumed.data.session,run.data.session);
    assert.equal(p.engine.store.list('session',{parent:run.data.task}).length,1);
  }finally{p.stop();await watching;await p.close();}
  assert.deepEqual(durableFiles(dir),[]);
});

test('two hundred concurrent Pi Durable sessions each keep their own file open, finish and leave nothing behind',async t=>{
  // Sized toward 100 times today's load: the host runs at most four turns at
  // once, but every running session (a writer waiting for review, say) keeps
  // its harness and file open. Here all of them are open at the same time.
  const N=200,{e,m,dir}=setup();t.after(()=>e.close());
  e.fund(m.memoir,10_000_000,'scale');const storageDir=join(dir,'durable');
  const tasks=Array.from({length:N},(_,i)=>fixtureScribe(e,m.memoir,{assignment:'Fictional independent inspection.'},'scale-'+i).task);
  let peakFiles=0,peakFds=0;const fds=()=>readdirSync('/dev/fd').length,baseFds=fds();
  const run=scriptedExecutor({delayMs:5,beforeAnswer:()=>{peakFiles=Math.max(peakFiles,durableFiles(dirname(storageDir)).filter(f=>f.endsWith('.sqlite')).length);peakFds=Math.max(peakFds,fds());}});
  const began=performance.now(),cpu=process.cpuUsage(),rss=process.memoryUsage().rss;
  const results=await Promise.all(tasks.map(task=>run(e,task,{maxCalls:100,contextCeiling:100000,responseReserve:4096,charge:()=>1,
    // Concurrent calls reserve a fixed allocation, as the host does with parallel turns.
    callAllocationBound:1,durable:{storageDir,lostRequestCharge:1}} as any))) as {state:string;calls:number}[];
  const elapsedMs=Math.round(performance.now()-began),cpuMs=Math.round((process.cpuUsage(cpu).user+process.cpuUsage(cpu).system)/1000);
  t.diagnostic(JSON.stringify({sessions:N,elapsedMs,cpuMs,calls:e.store.list('usage').length,peakFiles,peakFdsAdded:peakFds-baseFds,rssAddedMB:Math.round((process.memoryUsage().rss-rss)/1e6)}));
  assert.ok(results.every(r=>r.state==='finished'));assert.equal(peakFiles,N,'every session was open at once');
  assert.ok(peakFds-baseFds<=4*N,'about three descriptors per open session (database, WAL, shared memory)');
  // Fixed teaching, the ordinary index and finish: no retired guidance reads.
  // A no-change report needs no review or commit (#808).
  assert.ok(results.every(r=>r.calls===4));
  for(const task of tasks){
    const session=e.store.list('session',{parent:task});assert.equal(session.length,1);
    assert.deepEqual(e.store.db.prepare('SELECT page FROM credits WHERE session=? ORDER BY page').all(session[0].id).map(r=>r.page),[m.index,'sys_index','sys_report'].sort());
    assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result' ORDER BY seq").all(task).map(r=>JSON.parse(String(r.data)).name),['read','read','read','task_finish']);
  }
  assert.equal(e.store.list('usage').length,4*N);assert.equal(e.store.list('usage',{state:'unknown'}).length,0);assert.equal(e.store.list('incident').length,0);
  assert.deepEqual(readdirSync(storageDir),[]);
});
