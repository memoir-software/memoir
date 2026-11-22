import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readdirSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {LocalProcessing} from '../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import type {AttemptFact} from '../src/inference-attempt.ts';

// Native provider holds retain the exact conversation and charge. Legacy
// continuation/failure-settlement commands are not a supported native interface.
const execute=promisify(execFile),intakeChild=resolve('test/fixtures/local-processing-child.ts');
function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-held-'))),dir=join(root,'Private workshop');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  initializeProcessingUnit(dir,'Fictional workshop','Owner');
  setProcessingResource(dir,fixtureConfig.resource,true);fundProcessingUnit(dir,100000,'fund');
  return dir;
}
async function intake(dir:string){return JSON.parse((await execute(process.execPath,[intakeChild,'intake',dir])).stdout) as {memory:string;report:string};}
const quota=(route:'subscription_route'|'api_key_route')=>({facts:[{type:route},{type:'transport_invoked'},{type:'http_response',status:429}] as AttemptFact[],errorMessage:'You exceeded your current quota.'});
async function drain(dir:string,failure?:ReturnType<typeof quota>){
  let failed=false;
  const p=new LocalProcessing(dir,fixtureConfig,scriptedExecutor({failAnswer:(e,task,step)=>{
    if(!failure||failed||e.store.get(task)!.data.role!=='report'||step!==2)return undefined;failed=true;return failure;}}),{unitHostState:processingHostState(dir)});
  try{return await p.drain();}finally{await p.close();}
}
for(const route of ['subscription_route','api_key_route'] as const)test(`native ${route} quota hold retains the same conversation and blocks retry across processor starts`,async t=>{
  const dir=fixture(t),requests=await intake(dir),held=await drain(dir,quota(route));
  assert.equal(held.reason,'drained');assert.equal(held.attention.inferenceAttention.count,1);
  assert.deepEqual(held.held.map(h=>h.reason),['inference_attention']);assert.deepEqual(held.errors,[]);assert.equal(held.attention.unknownUsage.count,0);
  let task='',run='',session='',retained:any;
  {const e=openProcessingUnit(dir);try{
    task=e.store.list('task').find(t=>t.data.role==='report')!.id;
    const r=e.store.list('runner',{parent:task})[0]!;run=r.id;session=r.data.session;retained=r;
    assert.equal(e.store.get(task)!.data.processingPause.next,'administrator_review');
    assert.equal(e.store.get(requests.memory)!.state,'pending');assert.equal(e.store.get(requests.report)!.state,'pending');
    const charge=e.store.get(`usage:${task}:${r.data.inferenceAttention.call}`)!;
    assert.equal(charge.state,'known');assert.equal(charge.data.amount,route==='subscription_route'?0:fixtureConfig.accounting.microdollars);
    assert.ok(r.data.inferenceAttention);
  }finally{e.close();}}
  assert.ok(existsSync(join(dir,'durable',`${run}.sqlite`)));
  const again=await drain(dir);assert.equal(again.reason,'drained');assert.equal(again.runs,0);assert.equal(again.calls,0);assert.equal(again.attention.inferenceAttention.count,1);
  const e=openProcessingUnit(dir);try{
    assert.deepEqual(e.store.get(run),retained);assert.equal(e.store.list('session',{parent:task}).length,1);assert.equal(e.store.list('runner',{parent:task}).length,1);
    assert.equal(e.store.get(run)!.data.session,session);assert.equal(e.store.get(requests.memory)!.state,'pending');assert.equal(e.store.get(requests.report)!.state,'pending');
    assert.deepEqual(readdirSync(join(dir,'durable')).filter(n=>n.endsWith('.sqlite')),[`${run}.sqlite`]);
  }finally{e.close();}
});


test('native reviewed stop of a real quota-held session preserves the hold and removes only its terminal conversation',async t=>{
 const dir=fixture(t),requests=await intake(dir);await drain(dir,quota('subscription_route'));
 let task='',run='',incident:any;
 {const e=openProcessingUnit(dir);try{task=e.store.list('task').find(t=>t.data.role==='report')!.id;run=e.store.list('runner',{parent:task})[0].id;incident=e.store.list('incident',{state:'active'})[0];assert.ok(incident);}finally{e.close();}}
 const cli=(...args:string[])=>{const r=spawnSync(process.execPath,['src/local-recovery.ts',...args],{encoding:'utf8',timeout:120_000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
 const preview=cli('task-stop-preview','--unit',dir,task);assert.equal(preview.eligible,true,JSON.stringify(preview.blockers));
 const input=['task-stop-apply','--unit',dir,task,preview.review,'Reviewed quota failure and stopped original.',crypto.randomUUID(),'--processes-stopped','--effects-reviewed','--stop-selected-task'];
 const stopped=cli(...input);assert.equal(stopped.status,'stopped');assert.equal(stopped.incidentsCleared,false);assert.deepEqual(stopped.answered,[requests.memory]);assert.deepEqual(cli(...input),stopped);
 {const e=openProcessingUnit(dir);try{assert.equal(e.store.get(task)!.state,'stopped');assert.equal(e.store.get(run)!.state,'stopped');assert.equal(e.store.get(run)!.data.inferenceAttention,undefined);assert.equal(e.store.get(task)!.data.processingPause,undefined);assert.deepEqual(e.store.get(incident.id),incident);assert.equal(e.store.get(requests.memory)!.data.reply.stopped,true);assert.equal(e.store.get(requests.report)!.state,'pending');}finally{e.close();}}
 const next=await drain(dir);assert.equal(next.calls,0);assert.equal(next.runs,0);assert.equal(next.attention.incidents.count,1);
 const e=openProcessingUnit(dir);try{assert.equal(e.store.list('task').filter(t=>t.data.role==='report').length,1);assert.equal(e.store.get(requests.memory)!.data.reply.stopped,true);assert.deepEqual(e.store.get(incident.id),incident);}finally{e.close();}
 assert.equal(existsSync(join(dir,'durable',`${run}.sqlite`)),false);
});

test('native metered temporary failure retains a known charge and resumes the same run at its automatic retry deadline',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const dir=fixture(t),requests=await intake(dir),failure={facts:[{type:'api_key_route'},{type:'transport_invoked'},{type:'http_response',status:503}] as AttemptFact[],errorMessage:'Service unavailable'};
 const first=await drain(dir,failure);assert.equal(first.attention.unknownUsage.count,0);assert.deepEqual(first.held,[]);
 let task='',run='',session='',deadline='';
 {const e=openProcessingUnit(dir);try{task=e.store.list('task').find(t=>t.data.role==='report')!.id;const r=e.store.list('runner',{parent:task})[0];run=r.id;session=r.data.session;deadline=r.data.providerRetry.nextRetryAt;assert.equal(e.store.get(task)!.data.processingPause.next,'automatic_retry');const usage=e.store.get(`usage:${task}:${r.data.inferenceAttention.call}`)!;assert.equal(usage.state,'known');assert.equal(usage.data.amount,fixtureConfig.accounting.microdollars);}finally{e.close();}}
 t.mock.timers.tick(Date.parse(deadline)-Date.now());const next=await drain(dir);assert.equal(next.reason,'drained');assert.deepEqual(next.errors,[]);
 const e=openProcessingUnit(dir);try{assert.equal(e.store.get(run)!.state,'finished');assert.equal(e.store.get(run)!.data.session,session);assert.equal(e.store.list('runner',{parent:task}).length,1);assert.equal(e.store.get(requests.memory)!.state,'replied');assert.equal(e.store.list('usage',{state:'unknown'}).length,0);assert.equal(e.store.list('incident').length,0);}finally{e.close();}
});
