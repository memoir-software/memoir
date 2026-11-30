import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {LocalProcessing,type ExecuteWorker} from '../src/local-processing.ts';
import {HostSuspension} from '../src/host-suspension.ts';
import {InferenceNotDispatched} from '../src/inference-attempt.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';
import {prepare,setup,runWorker,sendMemory,fixtureScribe,worker} from './helpers.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
const key=()=>crypto.randomUUID();
const model:Model<Api>={id:'attention-fixture',name:'Attention fixture',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const output=():AssistantMessage=>({role:'assistant',api:model.api,provider:model.provider,model:model.id,stopReason:'toolUse',content:[{type:'toolCall',id:key(),name:'read',arguments:{page:'sys_index'}}],usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},timestamp:1});
const config={...fixtureConfig,limits:{...fixtureConfig.limits,maxRuns:4}};
function fixture(t:any){
 const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-inference-attention-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const dir=join(parent,'instance'),info=initializeProcessingUnit(dir,'Fictional attention','Owner');fundProcessingUnit(dir,100000,'fund');setProcessingResource(dir,config.resource,true);
 const database=join(dir,'unit.sqlite'),credential=JSON.parse(readFileSync(join(dir,'connection.json'),'utf8')).token;
 const e=openProcessingUnit(dir);let request:string;
 try{const s=e.contexts.open(credential,'contributor');prepare(e,s.token,s.entry);prepare(e,s.token,info.index);
  request=sendMemory(e,s.token,'Retain the opening hour.',{source:{title:'Fictional evidence',content:'The door opens at noon.'},pages:['index']}).batch;
 }finally{e.close();}
 return {dir,info,database,credential,request};
}

test('internal work without originals has scoped owner attention and truthful notice state after failure settlement',async()=>{
 const {e,m,s}=setup();try{
  const stranger=e.createAccount(m.memoir,'Other member'),other=e.contexts.open(stranger.token,'other');prepare(e,other.token,other.entry);
  const t=fixtureScribe(e,m.memoir,{assignment:'PRIVATE internal assignment'},'automatic');
  const result=await runWorker(e,t.task,{model,thinkingLevel:'medium',maxCalls:4,contextCeiling:32000,charge:()=>1,stream:async()=>{throw new InferenceNotDispatched('connection_permission_missing');}});
  const notices=e.tasks.failureNotices(s.token).items;assert.equal(notices.length,1);assert.equal(notices[0].kind,'execution-attention');assert.equal(notices[0].task,t.task);
  assert.equal(notices[0].taskState,'running');assert.equal(notices[0].stillPaused,true);assert.equal(e.tasks.failureNotices(other.token).items.length,0);
  assert.ok(!JSON.stringify(notices).includes('PRIVATE'));assert.equal(e.store.list('incident').length,1);
  e.tasks.failTask(t.task,'Reviewed failure of this fictional task after confirmed cessation.');
  assert.equal(e.store.get(result.run)!.data.inferenceAttention,undefined);assert.equal(e.store.get(t.task)!.data.processingPause,undefined);
  const historical=e.tasks.failureNotices(s.token).items.find(n=>n.kind==='execution-attention')!;assert.equal(historical.stillPaused,false);assert.equal(historical.currentTaskState,'failed');
 }finally{e.close();}
});

test('private attempt diagnostics are redacted in ordinary history and exported task evidence',async()=>{
 const {e,m,s}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Fictional context.'},key());
  await runWorker(e,t.task,{model,thinkingLevel:'medium',maxCalls:4,contextCeiling:32000,charge:()=>1,stream:async()=>{throw new InferenceNotDispatched('connection_auth_failed');}});
  const event=e.store.db.prepare("SELECT seq,audience FROM events WHERE subject=? AND type='inference_failure'").get(t.task)!;
  assert.equal(event.audience,'private');const data=JSON.parse(e.tasks.historyEvent(s.token,t.task,Number(event.seq)).text);
  assert.equal(data.code,undefined);assert.equal(data.facts,undefined);assert.ok(data.call);
  assert.equal(e.tasks.inspect(s.token,t.task).events!.find(ev=>ev.type==='inference_failure')!.data.code,undefined);
  const exported=e.exportMemoir(s.token,m.memoir).events.find(ev=>ev.type==='inference_failure')!;
  assert.deepEqual(exported.data,data);assert.ok(!JSON.stringify(exported).includes('connection_auth_failed'));
 }finally{e.close();}
});

test('automatic editor attention preserves private saving work under the shared processing hold',async()=>{
 const {e,m,s}=setup();try{
  const stranger=e.createAccount(m.memoir,'Other member'),other=e.contexts.open(stranger.token,'other');prepare(e,other.token,other.entry);
  const parent=fixtureEditor(e,m.memoir,'PRIVATE editorial assignment.').task;
  const memory=e.editor.opening(parent).editorMemory,privateText='PRIVATE saving testimony: I found the fictional navigation explanation difficult to follow.';
  let n=0,batch='',savingTask='';const observed:string[]=[];
  const result=await runWorker(e,parent,{model,thinkingLevel:'medium',maxCalls:8,contextCeiling:32000,charge:()=>1,stream:(_model,context)=>{
   const last=context.messages.findLast((message:any)=>message.role==='toolResult') as any;
   if(last){const previous=JSON.parse(last.content[0].text);assert.equal(previous.error,undefined,JSON.stringify(previous));}
   if(++n===5){
    const sent=e.store.list('batch',{memoir:m.editor,state:'pending'});assert.equal(sent.length,1);batch=sent[0].id;
    assert.equal(e.work.pending([m.editor],[]).pending.find(work=>work.id===batch)!.parent,parent);
    // Model the dispatcher admitting the native saving report while its editor
    // still runs. Its dependency follows the actual sending session, not a
    // retired delegated-writer parent field.
    savingTask=e.tasks.launchBatch(batch,key()).task;
    assert.equal(e.work.pending([m.editor],[]).pending.find(work=>work.id===savingTask)!.parent,parent);
    throw new InferenceNotDispatched('connection_auth_failed');
   }
   const actions:{name:string;arguments:Record<string,string>}[]=[{name:'read',arguments:{page:'index'}},{name:'read',arguments:{page:memory.index}},
    {name:'contribute',arguments:{memoir:memory.memoir,text:privateText,sources:'own account'}},{name:'send',arguments:{memoir:memory.memoir}}];
   const action=actions[n-1];assert.ok(action);observed.push(action.name);
   const message=output();message.content=[{type:'toolCall',id:key(),...action}];
   const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  }});
  assert.deepEqual(observed,['read','read','contribute','send']);assert.equal(n,5);
  assert.equal(result.state,'paused');assert.equal(e.store.get(parent)!.data.batch,undefined);
  const child=e.store.get(savingTask)!;assert.ok(child);assert.equal(child.state,'pending');assert.equal(child.data.role,'report');assert.equal(child.memoir,m.editor);
  assert.equal(child.data.batch,batch);assert.equal(child.parent,'');assert.equal(child.data.allowance,undefined);assert.equal(e.budgetMemoir(child.memoir),m.memoir);
  const sent=e.store.get(batch)!;assert.equal(sent.state,'pending');assert.equal(sent.data.items.length,1);assert.equal(sent.data.items[0].text,privateText);
  assert.equal(sent.parent,e.store.get(result.run)!.data.session);assert.equal(e.store.get(sent.parent)!.parent,parent);
  assert.equal(sent.data.sources.length,1);const testimony=e.store.get(sent.data.sources[0])!;assert.equal(testimony.memoir,m.editor);assert.equal(testimony.data.content,privateText);
  const notice=e.tasks.failureNotices(s.token).items.find(n=>n.task===parent)!;assert.equal(notice.stillPaused,true);assert.ok(!JSON.stringify(notice).includes('PRIVATE'));
  assert.equal(e.tasks.failureNotices(other.token).items.length,0);
  assert.ok(!JSON.stringify(e.exportMemoir(s.token,m.memoir)).includes(privateText));
  const runs=e.store.list('runner').length,budget=e.store.get('budget:'+m.memoir);
  await assert.rejects(runWorker(e,child.id,{model,thinkingLevel:'medium',maxCalls:4,contextCeiling:32000,charge:()=>1,stream:()=>{assert.fail('The memoir hold must prevent a saving-task provider call.');}}),{code:'processing_paused'});
  assert.equal(e.store.list('runner').length,runs);assert.deepEqual(e.store.get(child.id),child);
  assert.throws(()=>e.funding.beforeCall(parent),{code:'processing_paused'});
  assert.deepEqual(e.store.get('budget:'+m.memoir),budget);assert.deepEqual(e.store.get(batch),sent);
  assert.equal(e.store.get(parent)!.state,'running');assert.equal(e.store.get(parent)!.data.allowance,undefined);
 }finally{e.close();}
});

test('ordinary local processor preserves scheduled recovery through close/reopen without halting instance or early calls',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const f=fixture(t);let calls=0;
 const overloaded:ExecuteWorker=(e,task,limits)=>runWorker(e,task,{...limits,model,thinkingLevel:'medium',stream:(_m,_c,_o,observe)=>{
  calls++;observe?.({type:'subscription_route'});observe?.({type:'http_response',status:200});observe?.({type:'stream_open'});
  const message={...output(),stopReason:'error' as const,content:[],errorMessage:'Our servers are currently overloaded. Please try again later.'};
  const s=createAssistantMessageEventStream();s.push({type:'error',reason:'error',error:message});return s;
 }});
 const settings={...config,limits:{...config.limits,durationMs:300000}};
 let p=new LocalProcessing(f.dir,settings,overloaded,{unitHostState:processingHostState(f.dir)}),run='';
 try{const result=await p.drain();assert.equal(result.reason,'drained');assert.equal(result.attention.inferenceAttention.count,0);assert.equal(calls,1);run=p.engine.store.list('runner')[0].id;}
 finally{await p.close();}
 p=new LocalProcessing(f.dir,settings,overloaded,{unitHostState:processingHostState(f.dir)});
 try{
  const result=await p.drain();assert.equal(result.reason,'drained');assert.equal(calls,1);
  t.mock.timers.tick(29999);await p.drain();assert.equal(calls,1);
  t.mock.timers.tick(1);await p.drain();assert.equal(calls,2);
  assert.equal(p.engine.store.get(run)!.data.providerRetry.attempt,2);assert.equal(p.engine.store.list('runner').length,1);
  assert.equal(p.engine.store.get(f.request)!.state,'pending');assert.equal(p.engine.store.list('incident').length,0);
  p.stop();t.mock.timers.tick(60000);assert.equal(calls,2);
 }finally{await p.close();}
});

test('watch stays alive through an overload delay and resumes the same run to a successful response',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-01-01T00:00:00Z')});
 const f=fixture(t);let calls=0;
 const execute:ExecuteWorker=(e,task,limits)=>runWorker(e,task,{...limits,model,thinkingLevel:'medium',stream:(_m,_c,_o,observe)=>{
  calls++;const s=createAssistantMessageEventStream();
  if(calls===1){
   observe?.({type:'subscription_route'});observe?.({type:'stream_open'});
   s.push({type:'error',reason:'error',error:{...output(),stopReason:'error',content:[],errorMessage:'Our servers are currently overloaded. Please try again later.'}});
  }else{
   // Explicitly pause after this successful response so the fixture need not
   // simulate the rest of the writer's assignment. Watch itself remains alive.
   e.pauseProcessing();s.push({type:'done',reason:'toolUse',message:output()});
  }
  return s;
 }});
 const p=new LocalProcessing(f.dir,{...config,limits:{...config.limits,durationMs:300000}},execute,{unitHostState:processingHostState(f.dir)});
 let ended=false;const watching=p.watch().then(result=>{ended=true;return result;});
 try{
  await p.drain();assert.equal(calls,1);assert.equal(ended,false);
  const run=p.engine.store.list('runner')[0],session=run.data.session;
  t.mock.timers.tick(29999);await p.drain();assert.equal(calls,1);assert.equal(ended,false);
  t.mock.timers.tick(1);await p.drain();assert.equal(calls,2);assert.equal(ended,false);
  assert.equal(p.engine.store.list('runner').length,1);assert.equal(p.engine.store.get(run.id)!.data.session,session);
  assert.equal(p.engine.store.get(run.id)!.data.inferenceAttention,undefined);assert.equal(p.engine.store.get(run.parent)!.data.processingPause,undefined);
  p.stop('operator_stop');assert.equal((await watching).reason,'operator_stop');
 }finally{p.stop();await watching;await p.close();}
});

test('the processor holds work for the settle period after a suspension and gives each session its monitor',async t=>{
 const f=fixture(t);let offset=0,calls=0;const seen:unknown[]=[];
 const suspension=new HostSuspension({now:()=>Date.now()+offset,tickMs:0,settleMs:400});
 const execute:ExecuteWorker=(e,task,limits)=>{seen.push(limits.suspension);return runWorker(e,task,{...limits,model,thinkingLevel:'medium',stream:()=>{
  calls++;const s=createAssistantMessageEventStream();e.pauseProcessing();s.push({type:'done',reason:'toolUse',message:output()});return s;
 }});};
 const p=new LocalProcessing(f.dir,config,execute,{unitHostState:processingHostState(f.dir),suspension});
 try{
  // The process did not run for a minute.
  offset=60000;const began=Date.now();
  await p.drain();
  assert.equal(calls,1);assert.ok(Date.now()-began>=350,String(Date.now()-began));
  assert.deepEqual(seen,[suspension]);assert.equal(suspension.recorded().length,1);
 }finally{await p.close();}
});

test('automatic retries produce no attention notices; administrator review remains visible',()=>{
 const {e,m,s}=setup();try{
  const notice=(task:string)=>e.tasks.failureNotices(s.token).items.find(n=>n.kind==='execution-attention'&&n.task===task)!;
  const ahead=worker(e,m.memoir),due=worker(e,m.memoir),held=worker(e,m.memoir);
  e.tasks.pauseForInference(ahead.task,'run-ahead','call-1',{nextRetryAt:'2099-01-01T00:00:30.000Z',attempt:1});
  e.tasks.pauseForInference(due.task,'run-due','call-1',{nextRetryAt:'2026-01-01T00:00:30.000Z',attempt:1});
  e.tasks.pauseForInference(held.task,'run-held','call-1');
  assert.equal(notice(ahead.task),undefined);assert.equal(notice(due.task),undefined);
  assert.equal(notice(held.task).stillPaused,true);
 }finally{e.close();}
});
