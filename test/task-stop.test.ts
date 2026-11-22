import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {RecoveryInspection} from '../src/recovery-inspection.ts';
import {row,type RecordRow} from '../src/store.ts';
import {DURABLE_FORMAT} from '../src/durable-runner.ts';
import {previewTaskStop} from '../src/task-stop.ts';
import {setup,worker,prepare,markdown,sendMemory,fixtureScribe,pendingBatch} from './helpers.ts';
import {accountMonitor} from '../src/account-monitor.ts';
const key=()=>crypto.randomUUID(),confirmation={processesStopped:true,effectsReviewed:true,stopSelectedTask:true,reason:'Reviewed fictional cessation and retained effects.'};
function paused(e:Engine,w:ReturnType<typeof worker>):RecordRow{
 const r=row('runner',key(),e.store.get(w.task)!.memoir,{task:w.task,session:w.session,durable:{format:DURABLE_FORMAT,file:'unused.sqlite'},calls:2,owner:null},e.store.get(w.task)!.actor,w.task,'paused');e.store.put(r);return r;
}
function request(e:Engine,token:string){const sent=sendMemory(e,token,'Remember closing time.',{source:{title:'Fictional statement',content:'Doors close at five.'}});return {request:sent.batch,batch:sent.batch,source:sent.sources[0]};}
function apply(e:Engine,path:string,task:string){const p=previewTaskStop(path,task);return e.tasks.stopTaskAfterReview(task,p.review,confirmation,key());}
const closingBody=(source:string)=>'This workshop record keeps practical instructions with the evidence supplied for them, so a later reader can distinguish a stated closing time from an assumption. The current account leads, while earlier versions remain available for anyone investigating how it changed. A source reference identifies the statement supporting each operational detail; it does not make that detail more certain than the statement itself. This page provides a common starting point for the workshop’s contributions, and can acquire more specific branches when the knowledge supplied makes them useful.\n\nThe statement says doors close at five.[^closing]\n\n[^closing]: '+source;

test('healthy stop retains effects, ends the unanswered batch, keeps the unsent items and runner context; settlement is once only',()=>{
 const {e,m,s,a:account,path}=setup();try{
 const a=request(e,s.token),b=request(e,s.token),saver=worker(e,m.memoir,a.request);prepare(e,saver.token,m.index);
 e.batches.read(saver.token);e.sourceRead(saver.token,a.source);
 e.prepareEdit(saver.token,m.index);e.draft(saver.token,m.index,markdown('Index',closingBody(a.source)),key());
 const review=e.review(saver.token,'Save time','Retain testimony.',[a.source],key());e.publish(saver.token,review.token,key());
 e.batches.confirm(saver.token,{item:1,result:'saved',pages:[m.index]},key());e.tasks.finish(saver.token,'success','Saved.',key());
 const w=worker(e,m.memoir,b.request);
 // Explicit retained domain state: batch scribes now record curation issues,
 // but stopping must still preserve unsent content already held by a task.
 e.unsent.add(w.token,m.memoir,{kind:'report',text:'Date unspecified.'},key());const run=paused(e,w);
 const held=e.store.get(`unsent:${w.session}:${m.memoir}`)!;
 const t=e.store.get(w.task)!;t.data.processingPause={task:w.task,run:run.id};e.store.put(t);const msg=e.store.get(b.request)!;msg.data.processingPause={task:w.task};e.store.put(msg);
 const preserved=['page','publication','draft','source','conversation'].flatMap(kind=>e.store.list(kind)).map(r=>JSON.stringify(r));
 const funding=['budget','usage'].flatMap(kind=>e.store.list(kind));
 const plan=previewTaskStop(path,w.task),k=key(),count=e.store.list('task').length;
 assert.equal(plan.eligible,true,JSON.stringify(plan));const result=e.tasks.stopTaskAfterReview(w.task,plan.review,confirmation,k);
 assert.deepEqual(e.tasks.stopTaskAfterReview(w.task,plan.review,confirmation,k),result);
 assert.throws(()=>e.tasks.stopTaskAfterReview(w.task,plan.review,{...confirmation,reason:'Different'},k),{code:'operation_key_reused'});
 assert.equal(e.store.list('task').length,count);assert.equal(e.store.get(w.task)!.state,'stopped');assert.equal(e.store.get(w.task)!.data.completion,null);assert.equal(Object.hasOwn(e.store.get(w.task)!.data,'reserved'),false);
 assert.deepEqual(['budget','usage'].flatMap(kind=>e.store.list(kind)),funding);assert.deepEqual(e.store.get(held.id),held);
 assert.equal(e.store.get(w.session)!.state,'ended');assert.equal(e.store.get(b.request)!.data.task,w.task);assert.equal(e.store.get(b.request)!.data.recipient,msg.data.recipient);assert.equal(e.store.get(b.request)!.data.processingPause,undefined);
 // The unanswered batch ends with a plain stop reply, without the private
 // reason; its assignment keeps it from being relaunched.
 const stopped=e.batches.wait(s.token,b.batch),stopReply=e.store.get(b.request)!.data.reply;assert.equal(stopped.progress,'stopped');assert.equal(stopReply.stopped,true);assert.equal(stopReply.task,w.task);
 assert.match(stopped.reply!,/administrator stopped the task/);assert.equal(stopped.reply!.includes(confirmation.reason),false);assert.deepEqual(result.answered,[b.request]);
 assert.equal(pendingBatch(e,m.memoir,'report'),undefined);
 assert.equal(e.store.get(a.request)!.state,'replied');assert.match(e.store.get(a.request)!.data.reply.text,/^Saved\./);
 const done=new Map((accountMonitor(e,account.token,{view:'done'}) as any).requests.map((r:any)=>[r.id,r.status]));assert.equal(done.get(b.request),'stopped');assert.equal(done.get(a.request),'completed');assert.equal(e.store.get(`unsent:${w.session}:${m.memoir}`)!.data.items.length,1);assert.equal(e.store.list('failure').length,0);assert.equal(e.store.list('message').filter(r=>r.data.kind==='execution-failure').length,0);
 assert.deepEqual(['page','publication','draft','source','conversation'].flatMap(kind=>e.store.list(kind)).map(r=>JSON.stringify(r)),preserved);
 assert.deepEqual(e.store.get(run.id)!.data.durable,run.data.durable);assert.equal(e.store.get(run.id)!.state,'stopped');assert.equal(e.store.get(w.task)!.actor,t.actor);
 const inspection=new RecoveryInspection(path);try{assert.equal(inspection.task(w.task).taskStops.items[0].id,result.record);assert.equal(inspection.evidence(result.record).record.data.confirmation.reason,confirmation.reason);}finally{inspection.close();}
 assert.equal(JSON.stringify(e.tasks.inspect(s.token,w.task)).includes(confirmation.reason),false);
 }finally{e.close();}
});

test('read-only snapshot, stale review, assertions, unrelated global halt and restore hold',()=>{
 const {e,m,path}=setup();try{const w=worker(e,m.memoir);paused(e,w);const p=previewTaskStop(path,w.task),writes=e.store.writes;
 e.store.db.exec('BEGIN IMMEDIATE');assert.equal(previewTaskStop(path,w.task).review,p.review);e.store.db.exec('ROLLBACK');assert.equal(e.store.writes,writes);
 for(const flag of ['processesStopped','effectsReviewed','stopSelectedTask'])assert.throws(()=>e.tasks.stopTaskAfterReview(w.task,p.review,{...confirmation,[flag]:false},key()),{code:'task_stop_acknowledgments'});
 e.tasks.scratchpad(w.token,'Intervening work.',key());assert.throws(()=>e.tasks.stopTaskAfterReview(w.task,p.review,confirmation,key()),{code:'stale_task_stop_review'});
 const fresh=previewTaskStop(path,w.task);e.store.db.prepare(`INSERT INTO events(memoir,actor,audience,subject,type,at,data) VALUES('${m.memoir}','host','private','unrelated','test','now','{}')`).run();assert.throws(()=>e.tasks.stopTaskAfterReview(w.task,fresh.review,confirmation,key()),{code:'stale_task_stop_review'});
 e.store.db.prepare("INSERT INTO config VALUES('integrity-halt','fictional halt')").run();const incident=row('incident',key(),m.memoir,{reason:'Unrelated fixture incident'},'host','other','active');e.store.put(incident);
 apply(e,path,w.task);assert.equal(e.store.get(incident.id)!.state,'active');assert.equal(e.store.db.prepare("SELECT value FROM config WHERE key='integrity-halt'").get()!.value,'fictional halt');
 }finally{e.close();}
 const x=setup();const w=worker(x.e,x.m.memoir);paused(x.e,w);x.e.store.db.prepare("INSERT INTO config VALUES('restore-hold','{}')").run();x.e.close();const p=previewTaskStop(x.path,w.task);assert.equal(p.restoreHeld,true);assert.throws(()=>openUnitEngine(x.directory),/host review/);
 assert.throws(()=>previewTaskStop(`${x.dir}/missing.sqlite`,w.task));
});

test('conservative refusals for unsupported scope, responsibilities, unsettled sessions and allocations',()=>{
 const cases:[string,(e:Engine,w:ReturnType<typeof worker>,r:ReturnType<typeof paused>)=>void][]=[
 ['task_stop_scope',(e,w)=>{const t=e.store.get(w.task)!;t.parent='parent';e.store.put(t);}],
 ['task_stop_scope',(e,w)=>{const t=e.store.get(w.task)!;t.data.role='editor';e.store.put(t);}],
 ['task_stop_not_healthy',(e,w)=>{const t=e.store.get(w.task)!;t.state='fault';e.store.put(t);}],
 ['task_stop_not_healthy',(e,w)=>{const t=e.store.get(w.task)!;t.data.completion='Inconsistent premature completion';e.store.put(t);}],
 ['task_stop_responsibility',(e,w)=>e.store.put(row('task',key(),e.store.get(w.task)!.memoir,{},'',w.task,'finished'))],
 ['task_stop_responsibility',(e,w)=>e.store.put(row('child-result',key(),e.store.get(w.task)!.memoir,{},'',w.task,'reviewed'))],
 ['task_stop_structural',(e,w)=>e.store.put(row('freeze',key(),e.store.get(w.task)!.memoir,{},w.task,'','active'))],
 ['task_stop_allocation_unsettled',(e,w)=>e.store.put(row('usage',key(),e.store.get(w.task)!.memoir,{},'',w.task,'unknown'))],
 ['task_stop_incident',(e,w)=>e.store.put(row('incident',key(),e.store.get(w.task)!.memoir,{task:w.task},'',w.task,'active'))],
 ['task_stop_unsettled_boundary',(e,w,r)=>{r.actor='foreign';e.store.put(r);}],
 ['task_stop_runner',(e,w,r)=>{r.state='running';e.store.put(r);}],
 ['task_stop_session',(e,w)=>{const s=e.store.get(w.session)!;s.state='ended';e.store.put(s);}],
 ['runner_still_alive',(e,w,r)=>{r.data.owner={host:hostname(),pid:process.pid};e.store.put(r);}],
 ['runner_cessation_unverified',(e,w,r)=>{r.data.owner={host:'foreign',pid:123};e.store.put(r);}],
 ['runner_cessation_unverified',(e,w,r)=>{r.data.owner={host:hostname(),pid:'bad'};e.store.put(r);}]
 ];
 for(const [code,mutate] of cases){const {e,m,path}=setup();try{const w=worker(e,m.memoir),r=paused(e,w);mutate(e,w,r);const p=previewTaskStop(path,w.task);assert.equal(p.eligible,false,code);assert.ok(p.blockers.includes(code),JSON.stringify(p));assert.throws(()=>e.tasks.stopTaskAfterReview(w.task,p.review,confirmation,key()));}finally{e.close();}}
});

test('report root and dead stored local owner can stop',()=>{const {e,m,path}=setup();try{const w=worker(e,m.memoir,undefined,'report'),r=paused(e,w),child=spawnSync(process.execPath,['-e','process.exit(0)']);r.data.owner={host:hostname(),pid:child.pid};e.store.put(r);assert.equal(apply(e,path,w.task).status,'stopped');assert.equal(e.store.get(r.id)!.data.owner,null);}finally{e.close();}});

test('actual scripted runner pauses after publication with retained tools, usage and no completion',async()=>{
 const {scriptedExecutor}=await import('./fixtures/local-processing-script.ts');
 const {e,m,s,path}=setup();try{
 const req=request(e,s.token),task=fixtureScribe(e,m.memoir,{assignment:'Retain the fictional contribution.',batch:req.request},key()).task;
 const put=e.store.put.bind(e.store);let once=false;
 e.store.put=r=>{put(r);if(r.kind==='publication'&&r.parent===task&&!once){once=true;e.setResource(e.store.get(task)!.data.resource,false);}};
 const execute=scriptedExecutor({memoryBody:()=>closingBody(req.source)});const outcome:any=await execute(e,task,{maxCalls:100,contextCeiling:100000,responseReserve:4096,testMode:false,charge:()=>1,durable:{storageDir:join(dirname(path),'durable'),lostRequestCharge:1}});
 e.store.put=put;assert.equal(outcome.state,'paused');const run=e.store.list('runner',{parent:task})[0];
 assert.equal(e.store.get(m.index)!.data.body,closingBody(req.source));assert.equal(e.store.list('publication',{parent:task}).length,1);
 assert.ok(existsSync(run.data.durable.file),'the paused conversation is kept');
 assert.ok(e.store.list('usage',{parent:task}).length>0);assert.equal(e.store.list('usage',{parent:task,state:'unknown'}).length,0);
 const balance=e.store.list('budget')[0].data.balance;
 const funding=['budget','usage'].flatMap(kind=>e.store.list(kind));
 const p=previewTaskStop(path,task);assert.equal(p.eligible,true,JSON.stringify(p));apply(e,path,task);
 assert.equal(e.store.get(run.id)!.state,'stopped');assert.equal(e.store.list('budget')[0].data.balance,balance);
 assert.deepEqual(['budget','usage'].flatMap(kind=>e.store.list(kind)),funding);
 assert.equal(e.store.list('publication',{parent:task}).length,1);assert.equal(e.store.get(req.request)!.data.reply.stopped,true);assert.equal(e.store.get(task)!.data.completion,null);
 }finally{e.close();}
});

test('private task-stop capability is absent from account and sealed worker tools',async()=>{
 const {MemoryBridge}=await import('../src/memory-bridge.ts'),{workerTools}=await import('../src/runner.ts');const {e,m,a}=setup();try{
 const w=worker(e,m.memoir),bridge=new MemoryBridge(e,a.token);
 for(const names of [bridge.list().map(t=>t.name),workerTools(e,w.token).map(t=>t.name)])assert.equal(names.some(n=>/task.stop|stopTaskAfterReview/.test(n)),false);
 const result=bridge.call('task_stop_apply',{},'main','stop');assert.equal(result.isError,true);assert.equal(e.store.get(w.task)!.state,'running');
 }finally{e.close();}
});

test('reviewed deliberate stop preserves a known processing hold and never clears it',()=>{
 const {e,m,path}=setup();try{
  const w=worker(e,m.memoir);paused(e,w);
  const incident=row('incident',key(),m.memoir,{availability:'processing_paused',scope:'memoir',code:'connection_auth_failed',origin:'connection',at:e.now(),task:w.task},'host',w.task,'active');e.store.put(incident);
  const preview=previewTaskStop(path,w.task);assert.equal(preview.eligible,true);
  apply(e,path,w.task);
  assert.equal(e.store.get(w.task)!.state,'stopped');
  assert.deepEqual(e.store.get(incident.id),incident);
 }finally{e.close();}
});
