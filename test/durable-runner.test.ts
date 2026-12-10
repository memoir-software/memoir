import {fixtureEditor} from '../tools/fixture-editor.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {attachFixtureResources} from './helpers.ts';
import {setupUnit} from './native-helpers.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage,type Message} from '@earendil-works/pi-ai';
import {modelInputEvent} from '../src/model-input.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {runDurableWorker,reconcileDurableRunners,lostRequestCharge,memoirView,contextNotice,DURABLE_FORMAT,type DurableRunnerOptions} from '../src/durable-runner.ts';
import {ContextAdmission} from '../src/context.ts';
import {memoirAvailability} from '../src/availability.ts';

import {apiKeyConnection} from '../src/api-key-connection.ts';
import {createModels} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import type {Dispatcher} from '../src/dispatcher.ts';


import {updateUnit} from '../src/local-update.ts';
import type {InferenceStream,AttemptFact} from '../src/inference-attempt.ts';
import type {DollarAccounting} from '../src/dollar-accounting.ts';
import {setup,worker,prepare,markdown,seedRequires,source as admit,fixtureScribe,dispatcher,sendReport,answerReport} from './helpers.ts';
import {row} from '../src/store.ts';
import {resolveHandle} from '../src/handles.ts';
import {prepareDrafts} from './snapshot-fixture.ts';

// The Pi Durable runner's own obligations (D-518 stage 3), each checked with a
// scripted provider. The crash drill is in pi-durable-runner.slow.test.ts and the
// host drills in durable-processing.slow.test.ts.
const model=(contextWindow=100000):Model<Api>=>({id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow,maxTokens:1000});
type Action={name:string;arguments:any}|{calls:{name:string;arguments:any}[]}|null;
/** Answers in order; `seen` keeps every request as the provider received it. */
function scripted(actions:((context:any)=>Action)[],totalTokens:number|number[]=110){
  let step=0;const seen:any[][]=[];
  const stream:InferenceStream=(_model,context)=>{
    seen.push(JSON.parse(JSON.stringify(context.messages)));
    const action=actions[step++]?.(context)??null;
    const calls=!action?[]:'calls' in action?action.calls:[action];
    const message:AssistantMessage={role:'assistant',content:calls.length?calls.map((c,i)=>({type:'toolCall' as const,id:`tool-${step}-${i}`,name:c.name,arguments:c.arguments})):[{type:'text',text:'Done.'}],
      api:'openai-responses',provider:'simulation',model:'fictional-model',stopReason:calls.length?'toolUse':'stop',timestamp:Date.now(),
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:Array.isArray(totalTokens)?totalTokens[step-1]!:totalTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    const out=createAssistantMessageEventStream();out.push({type:'done',reason:calls.length?'toolUse':'stop',message});return out;
  };
  return {stream,seen};
}
const call=(name:string,args:any)=>()=>({name,arguments:args});
const lastResult=(c:any)=>c.messages.findLast((m:any)=>m.role==='toolResult');
const lastJson=(c:any)=>JSON.parse(lastResult(c).content[0].text);
// Small fixtures use this ceiling; deeper preparation fixtures budget extra
// startup/tool-schema headroom. Dedicated pressure tests own capacity behavior.
const options=(dir:string,stream:InferenceStream,extra:Partial<DurableRunnerOptions>={}):DurableRunnerOptions=>({model:model(),thinkingLevel:'medium',stream,maxCalls:12,contextCeiling:20000,charge:()=>1,
  durable:{storageDir:join(dir,'durable'),lostRequestCharge:1},...extra});

test('native execution without host resource authority refuses before resolution, inference or durable work',async()=>{
  const f=setupUnit(),{e,m}=f;let calls=0,resolutions=0;
  try{
    const task=fixtureScribe(e,m.memoir,{assignment:'No work may dispatch without resource authority.'}).task;
    const before=JSON.stringify(['usage','runner','session'].map(kind=>e.store.list(kind))),writes=e.store.writes;
    const limits=options(f.root,()=>{calls++;throw Error('No provider call is authorized.');});
    await assert.rejects(()=>runDurableWorker(e,task,limits),{code:'host_resources_required'});
    const selection={connection:'fixture',model:model().id,thinkingLevel:'medium'};
    const runtime=parseRuntimeConfig({version:1,connections:{fixture:{adapter:'api-key',provider:'simulation',credentialRef:'unused'}},workloads:{scribe:selection,editor:selection,'system-test':selection}});
    await assert.rejects(()=>runConfiguredWorker(e,task,runtime,new Map([['fixture',{resolve:async()=>{resolutions++;throw Error('No connection resolution is authorized.');}}]]),limits),{code:'host_resources_required'});
    assert.equal(calls,0);assert.equal(resolutions,0);assert.equal(e.store.writes,writes);
    assert.equal(JSON.stringify(['usage','runner','session'].map(kind=>e.store.list(kind))),before);
    assert.equal(e.store.get(task)!.state,'pending');assert.equal(existsSync(join(f.root,'durable')),false);
  }finally{e.close();}
});

// Narrative is meaningful fixture context, not a relaxed production validator.
const workshopContext='This fictional workshop keeps the practical knowledge its staff use when receiving supplies and preparing work together. Readers need to distinguish a current arrangement from a dated observation and find the supporting record before relying on either. The index provides that common orientation; detailed pages explain particular activities without asking every reader to study the whole collection. Staff contributions can extend the record as their work changes, while the earlier wording remains available through history. This fixture exercises how a saved clarification survives interruption, rather than prescribing how a real workshop must operate.';

test('processor stop cancels a pending durable reviewer wait and reopens the same unfinished call', {timeout:60_000},async()=>{
  const {e,m,dir}=setup();try{
    const rules={thisPage:'Preserve the workshop orientation.',everythingBelow:''};
    e.store.put(row('companion',`companion:${m.index}`,m.memoir,{page:m.index,revision:crypto.randomUUID(),text:ruleDocument(rules)},'',m.index));
    const task=fixtureScribe(e,m.memoir,{assignment:'Clarify the fictional workshop orientation with required rule review.'}).task;
    const stop=new AbortController();let entered!:()=>void;
    const pending=new Promise<void>(resolve=>entered=resolve);
    let child!:string;
    const {stream,seen}=scripted([call('read',{page:'index'}),call('edit_prepare',{page:'index'}),call('draft_write',{page:'index',markdown:markdown('Index',workshopContext)}),
      call('publication_review',{summary:'Clarify orientation',explanation:'Keep a useful common starting point under the existing local rule.',sources:[]}),
      c=>{child=lastJson(c).reviewers[0];return {name:'task_wait',arguments:{task:child}};},
      c=>{const review=c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName==='publication_review');return {name:'publication_commit',arguments:{token:JSON.parse(review.content[0].text).token}};},
      call('task_finish',{outcome:'success',completion:'Published the reviewed workshop orientation.'})]);
    const before=e.resultListeners.size;
    const first=runDurableWorker(e,task,options(dir,stream,{interrupt:stop.signal,beforeOperation:name=>{if(name==='task_wait')setImmediate(entered);}}));
    await Promise.race([pending,first.then(r=>{throw Error(`Worker settled before reviewer wait: ${JSON.stringify({r,seen,incidents:e.store.list("incident")})}`);})]);
    const reviewer=resolveHandle(e.store,child) as string,reviewTask=e.store.get(reviewer)!;
    assert.equal(reviewTask.parent,task);assert.equal(reviewTask.data.role,'reviewer');assert.equal(reviewTask.state,'pending');
    assert.equal(e.store.list('runner',{parent:reviewer}).length,0);
    assert.equal(e.resultListeners.size,before+1);stop.abort();
    const interrupted=await first;
    assert.equal(interrupted.state,'interrupted');assert.equal(e.resultListeners.size,before);
    const results=()=>e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='tool_result'").all(task).map(r=>JSON.parse(String(r.data)));
    assert.equal(results().filter(r=>r.name==='task_wait').length,0,'interruption records no artificial tool result');
    assert.equal(e.store.list('incident').length,0);assert.equal(e.store.list('session',{parent:task}).length,1);
    const checks={original:'Compared the fixture orientation.',preservation:'Its purpose remains intact.',connections:'The index remains the starting point.'};
    const reviewScript=scripted([call('review_stage',{}),call('review_page',{version:'old',page:'index'}),call('review_page',{version:'proposed',page:'index'}),
      c=>{const stage=c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName==='review_stage');return {name:'review_verdict',arguments:{review:JSON.parse(stage.content[0].text).review,approved:true,findings:checks}};},
      call('task_finish',{outcome:'success',completion:'The orientation follows its local rule; no reader difficulty found.'})]);
    const approved=await runDurableWorker(e,reviewer,options(join(dir,'reviewer'),reviewScript.stream));
    assert.equal(approved.state,'waiting_revision');assert.equal(e.tasks.status(reviewer).state,'approved');
    assert.equal(results().filter(r=>r.name==='task_wait').length,0,'closed writer has no late effects after real review');
    const resumed=await runDurableWorker(e,task,options(dir,stream,{resumeRun:interrupted.run}));
    assert.equal(resumed.state,'finished',JSON.stringify({resumed,results:results(),incidents:e.store.list('incident')}));assert.equal(resumed.run,interrupted.run);
    assert.equal(e.store.list('session',{parent:task}).length,1);assert.equal(e.store.list('incident').length,0);
    const waited=seen.at(-1)!.filter((r:any)=>r.role==='toolResult'&&r.toolName==='task_wait');
    assert.equal(waited.length,1);assert.equal(waited[0].toolCallId,'tool-5-0');assert.equal(JSON.parse(waited[0].content[0].text).state,'approved');
    assert.equal(results().filter(r=>r.name==='task_wait').length,1);
    const stage=e.store.get(reviewTask.data.stage)!,verdict=e.store.list('verdict',{parent:reviewer})[0],publication=e.store.list('publication',{parent:task})[0];
    assert.equal(verdict.data.review,stage.id);assert.equal(verdict.data.approved,true);
    assert.deepEqual(publication.data.reviewers,[reviewer]);assert.equal(publication.data.session,stage.data.session);
    assert.equal(publication.data.candidate[0].revision,stage.data.candidate[0].revision);
    assert.equal(e.store.list('publication').length,1);assert.equal(e.tasks.status(reviewer).state,'finished');
  }finally{e.close();}
});

test('a durable worker closes safely, and the evidence records exactly what the provider received',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    const {stream,seen}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
      call('task_finish',{outcome:'success',completion:'No changes were needed and a durable no-change finish was recorded.'})]);
    const result=await runDurableWorker(e,t.task,options(dir,stream));
    assert.equal(result.state,'finished');assert.equal(result.calls,3);assert.equal(e.store.get(t.task)!.data.spent,3);
    const retained=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq").all(t.task);
    assert.deepEqual(retained.map(ev=>modelInputEvent(e.store.db,{...ev,data:JSON.parse(String(ev.data))} as any).messages),seen);
    // Pi Durable places the role statement as a named prompt section.
    const system=seen[0]!.find((m:any)=>m.role==='system');
    // Startup names the memoir and its index as reading shows them, not by ID.
    const input=JSON.parse(seen[0]!.find((m:any)=>m.role==='user').content);assert.equal(input.memoir,'workshop');assert.equal(input.index,'index');
    assert.deepEqual(JSON.parse(system.sections.memoir),{role:'report',writableMemoir:'workshop',requiredSystemEntry:'sys_report',toolUse:'Call at most one Memoir tool per response, including preparation reads. Wait for its result before choosing the next call.'});
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type IN ('durable_report','durable_refusal')").get()!.n,0,'Pi Durable reported nothing unexpected');
    assert.equal(e.store.get(result.run)!.data.durable.format,DURABLE_FORMAT);assert.equal(e.store.get(result.run)!.data.calls,3);
    assert.deepEqual(readdirSync(join(dir,'durable')),[]);
  }finally{e.close();}
});

test('several calls in one response run none, and unknown tools and refused arguments read as Memoir refusals',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional memory.'},'worker');
    const {stream,seen}=scripted([
      ()=>({calls:[{name:'read',arguments:{page:'sys_index'}},{name:'read',arguments:{page:'sys_report'}}]}),
      call('shell_exec',{command:'ls'}),
      call('draft_write',{page:7,markdown:'x'}),
      ()=>null,()=>null]);
    const result=await runDurableWorker(e,t.task,options(dir,stream));
    assert.equal(result.state,'fault');
    const results=seen.at(-1)!.filter((m:any)=>m.role==='toolResult');
    const [first,second,unknown,invalid]=results.map((r:any)=>r.content.map((c:any)=>c.text).join(''));
    // Both calls of one response were refused with the runner's one-call text.
    assert.equal(first,second);assert.equal(JSON.parse(first).error,'multiple_memoir_tools');assert.equal(JSON.parse(first).callsInResponse,2);
    assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='page_delivered' ORDER BY seq").all(t.task).map(r=>JSON.parse(String(r.data)).page),['sys_index','sys_report'],'only automatic startup preparation ran; neither proposed read ran');
    // Pi Durable's own <harness> diagnostics never reach the model.
    assert.ok(!JSON.stringify(seen).includes('<harness>'));
    assert.deepEqual(JSON.parse(unknown),{error:'tool_unavailable',message:JSON.parse(unknown).message,tool:'shell_exec',transient:false});
    assert.match(JSON.parse(unknown).message,/No operation ran/);
    // A session resumed across the reading rename learns the current name (#742).
    const renamed=memoirView([{role:'toolResult',toolCallId:'c',toolName:'page_read',isError:true,timestamp:0,content:[{type:'text',text:'<harness>\n[error] Tool page_read is not available\n</harness>'}]} as any]);
    assert.equal(JSON.parse((renamed[0] as any).content[0].text).renamedTo,'read');
    assert.equal(JSON.parse(invalid).error,'tool_arguments');assert.deepEqual(JSON.parse(invalid).invalidFields,['page']);
    assert.equal(e.store.list('draft').length,0);
  }finally{e.close();}
});

test('memoirView changes only Pi Durable error diagnostics',()=>{
  const result=(text:string,isError=true)=>({role:'toolResult' as const,toolCallId:'c',toolName:'x',content:[{type:'text' as const,text}],isError,timestamp:1});
  const plain=result('{"error":"read_before_write"}');assert.equal(memoirView([plain])[0],plain);
  const success=result('<harness>\n[error] Tool x is not available\n</harness>',false);assert.equal(memoirView([success])[0],success);
  assert.equal((memoirView([result('<harness>\n[error] {"error":"tool_arguments"}\n</harness>')])[0] as any).content[0].text,'{"error":"tool_arguments"}');
  const long='n'.repeat(500),unknown=JSON.parse((memoirView([result(`<harness>\n[error] Tool ${long} is not available\n</harness>`)])[0] as any).content[0].text);
  assert.equal(unknown.tool.length,65);
});

test('large automatic-reorganization preparation needs a supported ceiling with startup headroom',async()=>{
  // Preparation fits its carrier, but Pi's complete first request also includes
  // the system/tool framing. Test that actual boundary, not just page length.
  const body='Complete fictional workshop preparation stays available.\n'.repeat(1450);
  for(const contextCeiling of [100000,200000]){
    const {e,m,s,dir,path}=setup();try{
      const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);
      e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',body),'seed');
      const review=e.review(seed.token,'Seed preparation','Fictional startup-capacity fixture.',[],'review');
      e.publish(seed.token,review.token,'publish');e.tasks.finish(seed.token,'success','Seeded fictional preparation.','finish');
      const task=e.editor.launch(e.budgetMemoir(m.memoir),{},'automatic').task!;
      const {stream,seen}=scripted([call('task_finish',{outcome:'unable',completion:'Capacity fixture only; no structural changes attempted.'})]);
      if(contextCeiling===200000){
        await assert.rejects(runDurableWorker(e,task,options(dir,stream,{model:model(100000),contextCeiling,responseReserve:4096})),
          {code:'model_context_capacity'});
        assert.equal(seen.length,0);assert.equal(e.tasks.status(task).state,'pending');
      }
      const result=await runDurableWorker(e,task,options(dir,stream,{model:model(200000),contextCeiling,responseReserve:4096}));
      assert.equal(e.store.get(m.index)!.data.body,body.trim(),'startup must preserve the published preparation');
      assert.equal(e.store.list('draft',{actor:task}).length,0);
      assert.equal(e.store.list('freeze',{actor:task}).length,0);
      if(contextCeiling===100000){
        assert.equal(result.state,'fault');assert.equal(result.calls,0);assert.equal(seen.length,0);
        const admission=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission'").get(task)!;
        const detail=JSON.parse(String(admission.data));
        assert.equal(detail.measuredTokens,0);assert.equal(detail.admitted,false);
        assert.ok(detail.inputAllowance+detail.responseReserve>=contextCeiling);
        assert.equal(e.store.list('usage',{parent:task}).length,0,'refused startup spends no provider allocation');
        assert.equal(e.store.list('incident',{parent:task,state:'active'}).length,1);
        assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
        assert.equal(e.read(s.token,m.index).status,'delivered','a known initial capacity failure preserves ordinary reading');
        e.unsent.add(s.token,m.memoir,{kind:'report',text:'Fictional queued contribution while capacity is repaired.'},'capacity-item');
        const queued=e.unsent.send(s.token,m.memoir,'capacity-send');
        assert.equal(e.store.get(queued.batches[0].batch)!.state,'pending','durable intake continues without admitting AI processing');
        assert.equal(e.tasks.failureNotices(s.token).items.find((n:any)=>n.task===task)?.taskState,'fault');
        assert.equal(e.store.get(task)!.data.stopCause.code,'context_admission');
        const incident=e.store.list('incident',{parent:task,state:'active'})[0].id;
      }else{
        assert.equal(result.state,'finished');assert.equal(result.calls,1);assert.equal(seen.length,1);
        const startup=JSON.parse(seen[0]!.find((message:any)=>message.role==='user').content);
        assert.ok(JSON.stringify(startup.deliveredInstructions).includes(JSON.stringify(body.trim()).slice(1,-1)),
          'the admitted request carries the complete preparation');
        assert.equal(e.store.list('incident',{parent:task,state:'active'}).length,0);
      }
    }finally{e.close();}
  }
});

test('capacity refusal after any admitted call remains a serious alarm rather than reclassified as initial configuration',()=>{
 const {e,m}=setup();try{
  const w=worker(e,m.memoir);e.funding.recordUsage(w.task,'already-dispatched',1);
  const admission=new ContextAdmission(100,10).inspect([{role:'user',content:'A large fictional required input.',timestamp:0}]);
  assert.equal(admission.admitted,false);assert.equal(admission.measuredTokens,0);
  const {incident}=e.tasks.alarm(w.task,'context_admission',undefined,admission);
  assert.equal(e.store.get(incident)!.data.reason,'context_admission');assert.equal(e.store.get(incident)!.data.code,undefined);
  // A task's alarm holds processing; reading and sending continue.
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
 }finally{e.close();}
});

test('a result over 50 KB reaches the model whole; Pi Durable\'s output cut is off',async()=>{
  const {e,m,s,dir}=setup();try{
    const content='Complete fictional ledger line. '.repeat(2500);assert.ok(content.length>60000);
    const source=admit(e,s.token,'Fictional long ledger',content);
    const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional ledger.'},'worker');
    const {stream,seen}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('source_read',{source}),()=>null,()=>null]);
    await runDurableWorker(e,t.task,options(dir,stream,{model:model(1_000_000),contextCeiling:500000,responseReserve:4096}));
    const delivered=seen[3]!.findLast((m:any)=>m.role==='toolResult');
    assert.equal(delivered.isError,false,delivered.content[0].text.slice(0,400));assert.equal(JSON.parse(delivered.content[0].text).content,content);
    assert.ok(!JSON.stringify(delivered).includes('truncated'));
  }finally{e.close();}
});

test('context pressure brings the warning and the mandatory closing notice once each, after the tool result',async()=>{
  const {e,m,s,dir}=setup();try{
    const source={source:admit(e,s.token,'Fictional closing evidence','Complete fictional details. '.repeat(500))};
    const t=fixtureScribe(e,m.memoir,{assignment:'Inspect a fictional source during a no-change close, then hand off honestly.'},'worker');
    const {stream,seen}=scripted([
      call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
      call('source_read',{source:source.source}),
      c=>{const notice=JSON.parse(c.messages.at(-1).content);assert.equal(notice.event,'mandatory_closing');assert.ok(notice.usedTokens<60000);assert.ok(notice.inputAllowance>60000);
        return {name:'session_handoff',arguments:{text:'No changes were needed. The complete fictional source was inspected; resume remaining investigation.'}};}
    ],[40000,51000,55000,65000]);
    const result=await runDurableWorker(e,t.task,options(dir,stream,{maxCalls:4,contextCeiling:100000,responseReserve:4096}));
    assert.equal(result.state,'pending',JSON.stringify(e.store.list('incident')));assert.equal(result.calls,4);
    const notices=seen.at(-1)!.flatMap((m:any,i:number,all:any[])=>{if(m.role!=='user')return [];try{const n=JSON.parse(m.content);return ['context_usage','context_warning','mandatory_closing'].includes(n.event)?[{event:n.event,after:all[i-1].role}]:[];}catch{return [];}});
    assert.equal(notices.filter((n:any)=>n.event==='context_warning').length,1);assert.equal(notices.filter((n:any)=>n.event==='mandatory_closing').length,1);
    assert.ok(notices.every((n:any)=>n.after==='toolResult'));
    for(const event of ['context_warning','mandatory_closing'])assert.equal(e.store.db.prepare('SELECT COUNT(*) AS n FROM events WHERE subject=? AND type=?').get(t.task,event)!.n,1);
    assert.ok(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='context_admission'").all(t.task).every(r=>JSON.parse(String(r.data)).admitted));
  }finally{e.close();}
});

test('notices are known by their event, so notices that named help before #992 still count once each after a release',()=>{
  const ceiling=100000;
  const notice=(event:string,inputAllowance:number,help:boolean):Message=>({role:'user',timestamp:1,
    content:JSON.stringify({event,usedTokens:inputAllowance-500,inputAllowance,ceiling,measurement:'provider total plus new UTF-8 allowance',...(help?{help:'sys_task-work'}:{})})});
  const answer=(totalTokens:number):Message=>({role:'assistant',content:[{type:'text',text:'Continuing.'}],api:'openai-responses',provider:'simulation',model:'fictional-model',stopReason:'stop',timestamp:1,
    usage:{input:totalTokens,output:0,cacheRead:0,cacheWrite:0,totalTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}});
  const next=(prior:Message,totalTokens:number)=>{
    const messages=[prior,answer(totalTokens)],admission=new ContextAdmission(ceiling,4096);admission.observe(messages,totalTokens);
    return contextNotice(messages,admission,ceiling)?.event;
  };
  for(const help of [true,false]){
    // The same band brings no second notice; a later band brings telemetry, not the warning again.
    assert.equal(next(notice('context_usage',15500,help),16000),undefined);
    assert.equal(next(notice('context_warning',51000,help),55000),'context_usage');
    assert.equal(next(notice('mandatory_closing',61000,help),62000),undefined);
  }
  // A notice the transcript lacks is still given.
  assert.equal(next({role:'user',content:'Fictional assignment.',timestamp:1},55000),'context_warning');
});

test('the unfinished-task reminder names the task lifecycle page to a scribe that lacks it, and nothing to an editor (#992)',async()=>{
  for(const role of ['report','editor'] as const){
    // Each in its own instance: the second stop raises a serious alarm.
    const f=setupUnit(undefined,{systemPages:loadSystem()}),{e,m,s,dir}=f;attachFixtureResources(e,join(f.root,'host.sqlite'));e.setResource('simulation',true);try{
      let task:string;
      if(role==='report')task=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude honestly.'},'worker').task;
      else task=fixtureEditor(e,m.memoir,'Investigate the fictional rules-maintenance condition.').task;
      const {stream,seen}=scripted([]);
      const result=await runDurableWorker(e,task,options(join(dir,role),stream,{contextCeiling:100000}));
      assert.equal(result.state,'fault');assert.equal(seen.length,2);
      const reminder=JSON.parse(seen[1]!.at(-1).content);
      assert.equal(reminder.event,'unfinished_task_reminder');assert.equal(reminder.help,undefined);
      assert.deepEqual(reminder.requiredReads,role==='report'?[{operation:'read',arguments:{page:'sys_task-work'}}]:undefined);
    }finally{e.close();}
  }
});

test('test mode asks for the final reflection before closing and keeps the feedback',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude honestly.',required:['sys_testing']},'worker');
    const feedback='The error identified the missing preparation; I have no further suggestions.';
    const {stream}=scripted([
      c=>{assert.equal(JSON.parse(c.messages.find((m:any)=>m.role==='user').content).testMode.finalReflectionRequired,true);return {name:'read',arguments:{page:'sys_index'}};},
      call('read',{page:'sys_report'}),call('read',{page:'sys_testing'}),
      call('task_finish',{outcome:'success',completion:'No changes needed.'}),
      c=>{assert.equal(lastJson(c).error,'test_final_reflection_missing');return {name:'feedback',arguments:{text:feedback}};},
      call('task_finish',{outcome:'success',completion:'No changes needed.'})]);
    // This tests reflection, not startup capacity; include the feedback tool's
    // framing without depending on the small default fixture ceiling.
    const result=await runDurableWorker(e,t.task,options(dir,stream,{maxCalls:null,testMode:true,contextCeiling:32000}));
    assert.equal(result.state,'finished',JSON.stringify(e.store.list('incident')));
    const items=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='test_feedback' ORDER BY seq").all(t.task).map(r=>JSON.parse(String(r.data)));
    assert.equal(items.length,1);assert.equal(items[0].text,feedback);
    assert.equal(e.feedbackStore.list('dogfood-context')[0]!.state,'completed');
  }finally{e.close();}
});

test('two runs of one session never open its durable file together',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional memory.'},'worker');
    let release!:()=>void;const held=new Promise<void>(r=>{release=r;});
    const slow:InferenceStream=async(model,context,o)=>{await held;return scripted([()=>null]).stream(model,context,o) as any;};
    const first=runDurableWorker(e,t.task,options(dir,slow as any));
    // The first run holds its durable file from when its runner record exists.
    const began=Date.now();while(!e.store.list('runner',{parent:t.task}).length){assert.ok(Date.now()-began<60_000,'first run started');await new Promise(r=>setTimeout(r,10));}
    const run=e.store.list('runner',{parent:t.task})[0]!;
    await assert.rejects(runDurableWorker(e,t.task,options(dir,scripted([]).stream,{resumeRun:run.id})),{code:'runner_busy'});
    release();assert.equal((await first).state,'fault');
  }finally{e.close();}
});

// A stop settles the cut-off request as a failed request (#114): a resend at
// the next start then carries the only real charge on a subscription route.
const usageFact=(input:number,output:number)=>({type:'terminal' as const,event:'response.completed' as const,usagePresent:true,usage:{input,output,cacheRead:0,cacheWrite:0}});
const dollars:DollarAccounting={kind:'api-equivalent',unknownUsageMicrodollars:50,prices:[{provider:'simulation',api:'openai-responses',model:'fictional-model',source:'https://example.invalid/prices',asOf:'2026-10-18',
  rates:{input:1_000_000,output:2_000_000,cacheRead:1_000_000,cacheWrite:1_000_000}}]};
for(const c of [
  {name:'a configured per-call route is charged its per-call amount',route:[] as AttemptFact[],reported:false,dollarAccounting:undefined,amount:1,allocation:undefined,basis:undefined},
  {name:'a subscription route with unknown usage costs zero',route:[{type:'subscription_route'}] as AttemptFact[],reported:false,dollarAccounting:dollars,amount:0,allocation:{basis:'failed-subscription-zero-v1',providerUsage:'unknown'},basis:'api-equivalent-subscription-unknown-zero-v1'},
  {name:'a metered route with unknown usage is charged the estimate',route:[{type:'api_key_route'}] as AttemptFact[],reported:false,dollarAccounting:dollars,amount:50,allocation:undefined,basis:'api-equivalent-unknown-estimate-v1'},
  {name:'reported usage is priced, even on a subscription route',route:[{type:'subscription_route'}] as AttemptFact[],reported:true,dollarAccounting:dollars,amount:120,allocation:undefined,basis:'api-equivalent-usage-v1'},
])test(`a stopping processor cuts off a request that never answers and settles it as failed: ${c.name}; the session resumes as after a crash`,async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    const actions=[call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('task_finish',{outcome:'success',completion:'No changes were needed.'})];
    // Each answer follows from the transcript, so a resumed run continues it.
    // The third request never answers and ignores its abort signal.
    let hang=true,hanging=false;
    const stream:InferenceStream=(_model,context,_options,observe)=>{
      const step=(context.messages as any[]).filter(m=>m.role==='toolResult'&&!m.isError).length,out=createAssistantMessageEventStream();
      for(const fact of c.route)observe?.(fact);
      if(hang&&step===2){if(c.reported)observe?.(usageFact(100,10));hanging=true;return out;}
      observe?.(usageFact(100,10));
      const action=actions[step]?.() as {name:string;arguments:any}|undefined;
      out.push({type:'done',reason:action?'toolUse':'stop',message:{role:'assistant',content:action?[{type:'toolCall',id:`tool-${step}-${hang}`,name:action.name,arguments:action.arguments}]:[{type:'text',text:'Done.'}],
        api:'openai-responses',provider:'simulation',model:'fictional-model',stopReason:action?'toolUse':'stop',timestamp:Date.now(),
        usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}});
      return out;
    };
    const stop=new AbortController(),accounting=c.dollarAccounting?{dollarAccounting:c.dollarAccounting}:{};
    const first=runDurableWorker(e,t.task,options(dir,stream,{interrupt:stop.signal,...accounting}));
    let ended=false;void first.finally(()=>{ended=true;});
    const began=Date.now();while(!hanging){assert.equal(ended,false,'runner ended before the expected in-flight request');assert.ok(Date.now()-began<60_000,'third request in flight');await new Promise(r=>setTimeout(r,10));}
    stop.abort();
    const interrupted=await first;
    assert.equal(interrupted.state,'interrupted');
    const r=e.store.get(interrupted.run)!;
    assert.equal(r.state,'running');assert.equal(r.data.owner,null);assert.equal(e.store.get(t.task)!.state,'running');
    assert.equal(e.store.list('incident').length,0);
    assert.equal(e.store.list('usage',{parent:t.task,state:'unknown'}).length,0,'the cut-off request is settled at the stop');
    const cut=e.store.get(`usage:${t.task}:${interrupted.run}:3`)!;
    assert.equal(cut.data.amount,c.amount);assert.equal(cut.data.cutOff,'processor_stop');
    assert.deepEqual(cut.data.allocation,c.allocation);assert.equal(cut.data.accounting?.basis,c.basis);
    const usageEvents=e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='usage'").all(t.task).map(ev=>JSON.parse(String(ev.data)));
    assert.equal(usageEvents.filter(ev=>ev.cutOff==='processor_stop').length,1,'the settlement is visible as a cut-off');
    assert.ok(existsSync(r.data.durable.file),'the conversation is kept');
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='request_cut_off'").get(t.task)!.n,1);
    // The next start has nothing left to settle; it resumes the session, which
    // resends the request as a new call.
    const reconciled=reconcileDurableRunners(e,join(dir,'durable'),1);
    assert.deepEqual(reconciled.orphans,[interrupted.run]);assert.equal(reconciled.settled,0);
    hang=false;
    const resumed=await runDurableWorker(e,t.task,options(dir,stream,{resumeRun:interrupted.run,...accounting}));
    assert.equal(resumed.state,'finished');assert.equal(resumed.run,interrupted.run);
    assert.equal(e.store.list('session',{parent:t.task}).length,1,'the same session continued');
    assert.equal(e.store.list('usage',{state:'unknown'}).length,0);assert.equal(e.store.list('incident').length,0);
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='interrupted_call_settled'").get(t.task)!.n,0);
    const each=c.dollarAccounting?120:1;
    assert.equal(e.store.get(t.task)!.data.spent,3*each+c.amount,'three answered requests and the cut-off one');
    assert.ok(!existsSync(r.data.durable.file));
  }finally{e.close();}
});

test('a session whose owner is alive elsewhere on this host is refused; a dead owner is taken over',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    // Pause the session after its first answer: funding runs out.
    let n=0;const {stream}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
      call('task_finish',{outcome:'success',completion:'No changes were needed.'})]);
    const paused=await runDurableWorker(e,t.task,options(dir,stream,{charge:()=>++n===1?e.store.get(`budget:${m.memoir}`)!.data.balance:1}));
    assert.equal(paused.state,'paused');e.fund(m.memoir,100000,'refill');
    const r=e.store.get(paused.run)!;r.data.owner={pid:process.ppid,host:hostname()};e.store.put(r);
    await assert.rejects(runDurableWorker(e,t.task,options(dir,stream,{resumeRun:paused.run})),{code:'runner_busy'});
    r.data.owner={pid:spawnSync(process.execPath,['-e','']).pid,host:hostname()};e.store.put(r);
    const resumed=await runDurableWorker(e,t.task,options(dir,stream,{resumeRun:paused.run}));
    assert.equal(resumed.state,'finished');assert.equal(resumed.run,paused.run);
  }finally{e.close();}
});

test('a resume refused before reaching the provider does not stop later resumes',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    let n=0;const {stream}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
      call('task_finish',{outcome:'success',completion:'No changes were needed.'})]);
    const o=options(dir,stream,{charge:()=>++n===1?e.store.get(`budget:${m.memoir}`)!.data.balance:1});
    const paused=await runDurableWorker(e,t.task,o);assert.equal(paused.state,'paused');
    // Resumed while still unfunded: refused at the gate, no provider call.
    const again=await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
    assert.equal(again.state,'paused');assert.equal(again.calls,paused.calls);
    e.fund(m.memoir,100000,'refill');
    const resumed=await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
    assert.equal(resumed.state,'finished');assert.equal(resumed.calls,3);
  }finally{e.close();}
});

// #102: the resume notice says whether the interrupted operation took effect,
// from its receipt, so the scribe need not list its drafts to find out.
for(const committed of [true,false])test(`processing_resumed reports whether a paused draft_write took effect (${committed?'committed':'refused at the pause'})`,async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Record the fictional fog at Harrow Point.'},'worker');
    const drain=()=>{const b=e.store.get(`budget:${m.memoir}`)!;b.data.balance=0;e.store.put(b);};
    let resumedWith:any,afterPause:any,remindedWith:any;const index=e.store.get(m.memoir)!.data.index;
    const {stream}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('read',{page:'index'}),
      call('edit_prepare',{page:'index'}),call('draft_write',{page:'index',markdown:markdown('Index',workshopContext)}),
      c=>{resumedWith=JSON.parse(c.messages.at(-1).content);return null;}]);
    // Funding runs out either after the write commits or before it runs.
    let n=0;
    const o=options(dir,stream,{charge:()=>++n===5&&!committed?e.store.get(`budget:${m.memoir}`)!.data.balance:1,
      afterOperation:name=>{if(committed&&name==='draft_write')drain();}});
    const paused=await runDurableWorker(e,t.task,o);
    assert.equal(paused.state,'paused');assert.equal(paused.reason,'resource_pause');
    // A funding pause is not the server's pause: its record carries no server flag (#870).
    assert.deepEqual(e.store.db.prepare("SELECT data FROM events WHERE subject=? AND type='runner_paused'").all(t.task).map((r:any)=>JSON.parse(r.data)),[{reason:'resource_pause'}]);
    assert.equal(e.store.list('draft',{state:'active'}).length,committed?1:0);
    e.fund(m.memoir,100000,'refill');
    await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
    assert.equal(resumedWith.event,'processing_resumed');
    assert.deepEqual(resumedWith.lastOperation,{tool:'draft_write',call:'tool-5-0',applied:committed});
  }finally{e.close();}
});

// #357: a resumed session keeps its reading. When another scribe changed the
// index during the pause, the resume names it for explicit reading without
// resending its body, the unchanged required page or its other ancestors.
test('processing_resumed names changed preparation without loading any page',async()=>{
  const {e,m,dir}=setup();try{
    const key=()=>crypto.randomUUID();
    const seed=(title:string,body:string,parent=m.index)=>{
      const w=worker(e,m.memoir);prepare(e,w.token,parent);
      const page=e.draft(w.token,null,markdown(title,workshopContext+'\n\n'+body),key()).page;
      e.prepareEdit(w.token,parent);e.draft(w.token,parent,markdown(e.store.get(parent)!.data.title,(e.store.get(parent)!.data.body.length<500?workshopContext:e.store.get(parent)!.data.body)+`\n\n[[${title.toLowerCase()}]] explains ${title.toLowerCase()}.`),key());
      prepareDrafts(e,w.token);e.publish(w.token,e.review(w.token,`Save ${title}`,'Keep it discoverable.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
      return page;
    };
    const labels=seed('Labels','Labels explain the fictional shipping marks.');
    const shipping=seed('Shipping','Shipping uses the labelled crates.',labels);
    const t=fixtureScribe(e,m.memoir,{assignment:'Record the fictional crate count.',required:[shipping]},'worker');
    const drain=()=>{const b=e.store.get(`budget:${m.memoir}`)!;b.data.balance=0;e.store.put(b);};
    let resumedWith:any,afterPause:any,remindedWith:any;
    const {stream,seen}=scripted([call('read',{page:'sys_index'}),c=>{resumedWith=JSON.parse(c.messages.at(-1).content);return null;}]);
    const o=options(dir,stream,{contextCeiling:32000,afterOperation:name=>{if(name==='read')drain();}});
    // Delivered pages as the worker reads them, by name.
    const delivered=(value:any)=>(value.deliveredInstructions??[]).flatMap((r:any)=>[...(r.deliveredPreparation??[]),r].map((p:any)=>p.page));
    const paused=await runDurableWorker(e,t.task,o);
    assert.equal(paused.state,'paused',JSON.stringify({paused,seen,incidents:e.store.list('incident')}));
    assert.deepEqual(delivered(JSON.parse(seen[0]!.find((x:any)=>x.role==='user').content)).slice(-3),['index','labels','shipping']);
    e.fund(m.memoir,100000,'refill');
    seed('Packing','Packing follows the labels.');
    await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
    assert.equal(resumedWith.event,'processing_resumed');
    assert.deepEqual(delivered(resumedWith),[]);
    assert.deepEqual(resumedWith.requiredReads,[{operation:'read',arguments:{page:'index'}}]);
    // The session still holds the required page and may act on it.
    assert.equal(e.store.list('session',{parent:t.task}).length,1);
  }finally{e.close();}
});

// #357: each resume composes its own refresh. A second pause under the same
// release must not replay the first resume's input and miss a later change.
test('a second resume under the same release names still-unread changed preparation',async()=>{
  const {e,m,dir}=setup();try{
    const key=()=>crypto.randomUUID();
    const seed=(title:string,body:string)=>{
      const w=worker(e,m.memoir);prepare(e,w.token,m.index);
      const page=e.draft(w.token,null,markdown(title,workshopContext+'\n\n'+body),key()).page;
      e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',(e.store.get(m.index)!.data.body.length<500?workshopContext:e.store.get(m.index)!.data.body)+`\n\n[[${title.toLowerCase()}]] explains ${title.toLowerCase()}.`),key());
      prepareDrafts(e,w.token);e.publish(w.token,e.review(w.token,`Save ${title}`,'Keep it discoverable.',[],key()).token,key());e.tasks.finish(w.token,'success','Saved.',key());
      return page;
    };
    const shipping=seed('Shipping','Shipping uses the labelled crates.');
    const t=fixtureScribe(e,m.memoir,{assignment:'Record the fictional crate count.',required:[shipping]},'worker');
    const drain=()=>{const b=e.store.get(`budget:${m.memoir}`)!;b.data.balance=0;e.store.put(b);};
    // Each resumed request: the index revisions every input so far delivered, and the latest input.
    const resumes:{indexes:string[];reads:any[];last:any}[]=[];
    const seen=(c:any)=>{const inputs=c.messages.filter((x:any)=>x.role==='user').map((x:any)=>JSON.parse(x.content));
      resumes.push({reads:inputs.flatMap((v:any)=>v.requiredReads??[]),indexes:inputs.flatMap((v:any)=>(v.deliveredInstructions??[]).flatMap((r:any)=>[...(r.deliveredPreparation??[]),r])).filter((p:any)=>p.page==='index').map((p:any)=>resolveHandle(e.store,p.revision) as string),last:inputs.at(-1)});};
    const {stream}=scripted([call('read',{page:'sys_index'}),c=>{seen(c);return {name:'read',arguments:{page:'sys_report'}};},c=>{seen(c);return null;}]);
    const o=options(dir,stream,{contextCeiling:32000,afterOperation:name=>{if(name==='read')drain();}});
    const revision=()=>e.store.get(m.index)!.data.revision,initial=revision();
    const first=await runDurableWorker(e,t.task,o);assert.equal(first.state,'paused',JSON.stringify({first,incidents:e.store.list('incident')}));
    e.fund(m.memoir,100000,'seed');seed('Packing','Packing follows the labels.');drain();
    // A resume refused before its model request still placed its input, and the
    // required index read in it, in the conversation.
    const refused=await runDurableWorker(e,t.task,{...o,resumeRun:first.run});assert.equal(refused.state,'paused');assert.equal(resumes.length,0);
    e.fund(m.memoir,100000,'first refill');
    const second=await runDurableWorker(e,t.task,{...o,resumeRun:first.run});assert.equal(second.state,'paused');
    e.fund(m.memoir,100000,'second refill');seed('Loading','Loading follows packing.');
    await runDurableWorker(e,t.task,{...o,resumeRun:first.run});
    assert.deepEqual(resumes.map(r=>r.last.event),['processing_resumed','processing_resumed']);
    // Refreshes name the unread index; they never claim to have delivered a new body.
    assert.deepEqual(resumes.map(r=>r.indexes),[[initial],[initial]]);
    for(const resumed of resumes){assert.ok(resumed.reads.some(r=>r.operation==='read'&&r.arguments.page==='index'));assert.equal(resumed.last.deliveredInstructions,undefined);}
  }finally{e.close();}
});

// #470: a sibling's incident halts this run too. Its own collateral incident
// names the one that holds the memoir; the AI still reads only the bare code.
test('a sibling incident pauses intact running work without creating another fault',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'Record fictional fog.'},'worker');
    const sibling=fixtureScribe(e,m.memoir,{assignment:'Record fictional tide.'},'sibling');
    const {stream}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),call('read',{page:'index'}),
      ()=>{e.tasks.alarm(sibling.task,'Fictional fault');return {name:'draft_write',arguments:{page:'index',markdown:markdown('Index','Fictional fog.')}};}]);
    const result=await runDurableWorker(e,t.task,options(dir,stream));
    assert.equal(result.state,'paused');assert.equal(e.tasks.status(t.task).state,'running');
    assert.equal(e.store.list('incident').length,1);assert.equal(e.store.list('incident',{parent:t.task}).length,0);
    assert.equal(e.store.list('draft',{actor:t.task}).length,0);
    assert.throws(()=>e.funding.checkTaskResources(t.task),{code:'processing_paused'});
  }finally{e.close();}
});

for(const revise of [true,false])test(`a reviewer resumes its same session for ${revise?'a corrected second round':'a dependency recheck within two rounds'}`,async()=>{
  const f=setup(),{e,m}=f;try{
    const key=()=>crypto.randomUUID();
    const checks={original:'Checked the retained fictional instruction.',preservation:'Kept its wording.',connections:'Routes remain.'};
    const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);const original='Retained fictional teaching observations. '.repeat(220);
    e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',original),key());e.publish(seed.token,e.review(seed.token,'Seed','Fictional fixture.',[],key()).token,key());e.tasks.finish(seed.token,'success','Saved.',key());
    const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;assert.ok(task);
    const writer=e.tasks.start(task,key(),key());prepare(e,writer.token,writer.entry);for(const page of writer.required)prepare(e,writer.token,page);
    e.tasks.scratchpad(writer.token,'Preserve the observations while reviewing a clarification.',key());e.reorganizationCheck(writer.token,checks,key());e.reorganizationProtect(writer.token,[m.index],false,key());
    e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',original+'\n\nA proposed clarification.'),key());const first=e.review(writer.token,'Clarify','Review clarification.',[],key());
    const reviewer=first.reviewers![0]!;let resumedWith:any,afterPause:any,remindedWith:any;
    const stageReview=(c:any)=>JSON.parse(c.messages.findLast((m:any)=>m.role==='toolResult'&&m.toolName==='review_stage').content[0].text).review;
    const {stream,seen}=scripted([call('review_stage',{}),call('review_page',{version:'old',page:'index'}),call('review_page',{version:'proposed',page:'index'}),
      c=>({name:'review_verdict',arguments:{review:stageReview(c),approved:!revise,findings:checks}}),
      ...(!revise?[call('task_finish',{outcome:'success',completion:'No reader difficulty found; the proposed clarification preserves the observations.'})]:[]),
      c=>{resumedWith=JSON.parse(c.messages.at(-1).content);
        if(revise)return {name:'review_stage',arguments:{}};
        const budget=e.store.get(`budget:${m.memoir}`)!;budget.data.balance=0;e.store.put(budget);return null;},
      ...(!revise?[(c:any)=>{afterPause=JSON.parse(c.messages.at(-1).content);return null;},
        (c:any)=>{remindedWith=JSON.parse(c.messages.at(-1).content);return {name:'review_stage',arguments:{}};}]:[]),
      ...(revise?[call('review_page',{version:'proposed',page:'index'})]:[]),
      c=>({name:'review_verdict',arguments:{review:stageReview(c),approved:true,findings:checks}}),
      call('task_finish',{outcome:'success',completion:'No reader difficulty found; checked the second and final candidate in the same conversation.'})]);
    const o=options(join(f.dir,'review'),stream,{maxCalls:16,contextCeiling:100000,charge:()=>0});
    const waiting=await runDurableWorker(e,reviewer,o);
    assert.equal(waiting.state,'waiting_revision');assert.equal(waiting.calls,revise?4:5);
    assert.equal(e.tasks.status(reviewer).state,revise?'waiting_revision':'approved');
    assert.ok(existsSync(join(f.dir,'review','durable',`${waiting.run}.sqlite`)),'the conversation is kept while waiting');
    assert.deepEqual(reconcileDurableRunners(e,join(f.dir,'review','durable'),1),{settled:0,removed:[],orphans:[],failed:[],faulted:[]},'a host start keeps a waiting session');
    const session=e.tasks.status(reviewer).session;
    if(revise){e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',original+'\n\nThe clarification remains a proposal.'),key());}
    const current=e.review(writer.token,'Clarify carefully','Preserve the qualification.',[],key());assert.deepEqual(current.reviewers,[reviewer]);
    if(!revise){
      const paused=await runDurableWorker(e,reviewer,{...o,resumeRun:waiting.run});
      assert.equal(paused.state,'paused');e.fund(m.memoir,100000,'Resume the recheck');
    }
    const errors:unknown[]=[];let resumes=0;
    const supervisor=dispatcher(e,undefined,async(t,run)=>{resumes++;return runDurableWorker(e,t,{...o,resumeRun:run});},(_,error)=>errors.push(error));
    try{await supervisor.reconcile();await supervisor.idle();}finally{supervisor.dispose();}
    assert.deepEqual(errors,[]);assert.equal(resumes,1);assert.equal(resumedWith.event,revise?'review_revision_available':'dependency_delta');
    if(!revise){
      assert.equal(afterPause.event,'processing_resumed');assert.equal(afterPause.lastOperation.tool,'task_finish');
      assert.equal(remindedWith.event,'unfinished_task_reminder');
      for(const notice of [resumedWith,afterPause,remindedWith]){
        assert.equal(notice.task,resumedWith.task);assert.equal(resolveHandle(e.store,notice.task),reviewer);
        assert.equal(resolveHandle(e.store,notice.stage),current.token);assert.equal(resolveHandle(e.store,notice.previousReview),first.token);
        assert.equal(notice.reviewRound,2);assert.equal(notice.operation,'review_stage');
      }
    }
    assert.equal(e.tasks.status(reviewer).state,'approved');assert.equal(e.tasks.status(reviewer).session??session,session);
    assert.equal(e.store.list('session',{parent:reviewer}).length,1);assert.equal(e.store.list('runner',{parent:reviewer}).length,1);
    assert.equal(e.store.get(waiting.run)!.data.calls,revise?8:10);assert.equal(e.store.list('verdict',{parent:reviewer}).length,2);
    assert.ok(seen.flat().filter(m=>m.role==='toolResult').every(m=>!m.isError),'both rounds use valid current tools and preparation');
    const count=seen.length;
    // A third submission uses the writer's final judgment, never a third review.
    const final=e.review(writer.token,'Clarify carefully','Preserve the qualification.',[],key());
    assert.deepEqual(final.reviewers,[]);assert.equal(final.finalJudgment?.reviewer,reviewer);assert.equal(final.finalJudgment?.review,current.token);assert.equal(seen.length,count);
    assert.equal(e.store.list('task',{parent:task}).length,1);assert.equal(e.tasks.status(reviewer).state,'finished');
    // An archival path cannot authorize erasure in another installation.
    const predecessor=join(f.dir,'predecessor.sqlite');writeFileSync(predecessor,'retained predecessor');
    const savedRun=e.store.get(waiting.run)!;savedRun.data.durable.file=predecessor;e.store.put(savedRun);
    const published=e.publish(writer.token,final.token,key());
    assert.equal(e.store.get(waiting.run)!.state,'finished');assert.equal(readFileSync(predecessor,'utf8'),'retained predecessor');
    assert.ok(existsSync(join(f.dir,'review','durable',`${waiting.run}.sqlite`)),'terminal review waits for host cleanup');
    assert.equal(e.store.list('publication',{parent:task}).length,1);assert.ok(published.publication);
    reconcileDurableRunners(e,join(f.dir,'review','durable'),1);assert.deepEqual(readdirSync(join(f.dir,'review','durable')),[]);
    assert.equal(readFileSync(predecessor,'utf8'),'retained predecessor');
  }finally{e.close();}
});

test('a temporary provider failure pauses the shared resource; the same session continues after the retry time',async()=>{
  let now=Date.parse('2026-10-15T00:00:00Z');
  const f=setup();f.e.close();const e=openUnitEngine(f.dir,{now:()=>new Date(now).toISOString()});attachFixtureResources(e,f.hostPath);
  try{
    const t=fixtureScribe(e,f.m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    const {stream:script,seen}=scripted([call('read',{page:'sys_index'}),
      c=>{assert.equal(JSON.parse(c.messages.at(-1).content).event,'inference_continuation');return {name:'read',arguments:{page:'sys_report'}};},
      call('task_finish',{outcome:'success',completion:'No changes were needed.'})]);
    let failed=false;
    const stream:InferenceStream=(m,c,o,observe)=>{
      if(seen.length===1&&!failed){
        // The second request meets an overloaded provider.
        failed=true;observe?.({type:'api_key_route'});observe?.({type:'transport_invoked'});observe?.({type:'http_response',status:503});
        const error:AssistantMessage={role:'assistant',content:[],api:'openai-responses',provider:'simulation',model:'fictional-model',stopReason:'error',errorMessage:'Service unavailable',timestamp:Date.now(),
          usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
        const out=createAssistantMessageEventStream();out.push({type:'error',reason:'error',error});return out;
      }
      return script(m,c,o);
    };
    const o=options(f.dir,stream,{charge:m=>m.stopReason==='error'?0:1});
    const paused=await runDurableWorker(e,t.task,o);
    assert.equal(paused.state,'paused');assert.equal(paused.reason,'inference_attention');
    const run=e.store.get(paused.run)!;assert.ok(run.data.providerRetry);assert.ok(e.resource(e.store.get(t.task)!.data.resource)!.data.providerRetry);
    assert.equal(e.store.get(t.task)!.data.processingPause.next,'automatic_retry');
    now+=60_000;
    const resumed=await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
    assert.equal(resumed.state,'finished',JSON.stringify(e.store.list('incident')));assert.equal(resumed.run,paused.run);
    assert.equal(e.store.get(t.task)!.data.processingPause,undefined);assert.equal(e.store.get(paused.run)!.data.inferenceAttention,undefined);
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='inference_failure'").get(t.task)!.n,1);
  }finally{e.close();}
});

test('the API-key connection reports a 503 and the processor\'s charge, so the failure retries by itself (D-523)',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude honestly without changing pages.'},'worker');
    const models=createModels();models.setProvider(openaiProvider());
    const {model:luna,stream}=await apiKeyConnection(models,'openai',async()=>'fictional-key').resolve('gpt-6-luna');
    let dispatched=0;
    const unavailable:InferenceStream=(selected,context,o,observe)=>stream(selected,context,{...o,fetch:async()=>{dispatched++;
      return new Response(JSON.stringify({error:{message:'Service unavailable',type:'server_error'}}),{status:503,headers:{'content-type':'application/json'}});}},observe);
    // The processor's charge rule: every request that reached the provider costs one call.
    const paused=await runDurableWorker(e,t.task,options(dir,unavailable,{model:luna,charge:()=>3}));
    assert.equal(dispatched,1);assert.equal(paused.state,'paused');assert.equal(paused.reason,'inference_attention');
    const run=e.store.get(paused.run)!;
    assert.deepEqual(run.data.inferenceAttention.facts.map((f:any)=>f.type),['api_key_route','transport_invoked','http_response']);
    assert.ok(run.data.providerRetry,'a temporary failure schedules the shared retry');
    assert.equal(e.store.get(t.task)!.data.processingPause.next,'automatic_retry');
    assert.deepEqual(e.store.list('usage').map(u=>[u.state,u.data.amount]),[['known',3]]);
  }finally{e.close();}
});

test('host start settles a dead session\'s lost request by D-519 and removes files that cannot resume',()=>{
  const {e,m,dir}=setup();try{
    assert.equal(lostRequestCharge(7),7,'the configured per-call amount');
    const storageDir=join(dir,'durable');mkdirSync(storageDir,{recursive:true});
    const dead=()=>spawnSync(process.execPath,['-e','']).pid!;
    const session=(name:string)=>{const t=fixtureScribe(e,m.memoir,{assignment:'Inspect the fictional memory.'},name),run=`run_${name}`,s=e.tasks.start(t.task,run,run),task=e.store.get(t.task)!;
      e.store.put(row('runner',run,task.memoir,{task:t.task,session:s.session,durable:{format:DURABLE_FORMAT,file:join(storageDir,`${run}.sqlite`)},calls:1,owner:{pid:dead(),host:hostname()}},task.actor,t.task,'running'));
      writeFileSync(join(storageDir,`${run}.sqlite`),'');return {task:t.task,run};};
    // Cut off mid-request: the process is gone and the request's usage unknown.
    const cut=session('cut'),ended=session('ended');e.funding.recordUsage(cut.task,`${cut.run}:1`,null);
    // A session whose task ended while it was paused, and a stray file.
    e.tasks.failTask(ended.task,'Ended for the fixture.');
    writeFileSync(join(storageDir,'run_unknown.sqlite'),'');
    const result=reconcileDurableRunners(e,storageDir,5);
    assert.equal(result.settled,1);assert.deepEqual(result.removed.sort(),[ended.run,'run_unknown'].sort());
    assert.equal(e.store.get(`usage:${cut.task}:${cut.run}:1`)!.data.amount,5);
    assert.equal(e.store.get(`usage:${cut.task}:${cut.run}:1`)!.data.cutOff,undefined,'a crash is not a processor stop');
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE subject=? AND type='interrupted_call_settled'").get(cut.task)!.n,1);
    assert.deepEqual(readdirSync(storageDir),[`${cut.run}.sqlite`]);
    assert.equal(reconcileDurableRunners(e,storageDir,5).settled,0,'settling twice charges once');
  }finally{e.close();}
});

test('the routine update keeps Pi Durable sessions of the current format and ends those it cannot read',()=>{
  const f=setup(),{e,m:created}=f,instance=f.dir;
  const dead=()=>spawnSync(process.execPath,['-e','']).pid!;
  const runner=(format:string,state:string)=>{const w=worker(e,created.memoir),t=e.store.get(w.task)!,id=`run_${format.replace(/\W/g,'')}${state}`;
    e.store.put({id,kind:'runner',memoir:t.memoir,actor:t.actor,parent:w.task,state,data:{task:w.task,session:w.session,durable:{format,file:join(instance,'durable',`${id}.sqlite`)},owner:{pid:dead(),host:hostname()}}});
    mkdirSync(join(instance,'durable'),{recursive:true});writeFileSync(join(instance,'durable',`${id}.sqlite`),'');return {task:w.task,id};};
  e.fund(created.memoir,100000,'fund');
  const current=runner(DURABLE_FORMAT,'running'),paused=runner(DURABLE_FORMAT,'paused'),old=runner('pi-durable-0.9.0','paused'),lost=runner(DURABLE_FORMAT,'waiting_revision');
  rmSync(join(instance,'durable',`${lost.id}.sqlite`));
  e.close();
  const result=updateUnit(instance);
  assert.deepEqual(result.failedTasks,[old.task],'documented dogfood incompatible-format discard');
  assert.deepEqual(result.faultedTasks,[lost.task],'an unexpected missing compatible file is not a deliberate update discard');
  assert.ok(result.heldForReview.includes('serious_alarm'));
  assert.deepEqual(readdirSync(join(instance,'durable')).sort(),[`${current.id}.sqlite`,`${paused.id}.sqlite`,`${old.id}.sqlite`].sort(),'the transaction leaves files for processor cleanup');
  const after=openUnitEngine(instance);try{
    assert.equal(after.store.get(current.task)!.state,'running');assert.equal(after.store.get(paused.task)!.state,'running');assert.equal(after.store.get(old.task)!.state,'failed');assert.equal(after.store.get(lost.task)!.state,'fault');
    assert.equal(after.store.list('incident',{state:'active'}).length,1);
    assert.deepEqual(reconcileDurableRunners(after,join(instance,'durable')).removed,[old.id]);
    assert.deepEqual(readdirSync(join(instance,'durable')).sort(),[`${current.id}.sqlite`,`${paused.id}.sqlite`].sort());
  }finally{after.close();}
});

for(const terminal of [false,true])test(`missing-context alarm later settles D-519 without resume or duplicate alarm (settled task: ${terminal})`,()=>{
 const {e,m,dir}=setup();try{
  const w=worker(e,m.memoir),t=e.store.get(w.task)!,run='run_missing_charge',storageDir=join(dir,'durable');
  e.store.put(row('runner',run,m.memoir,{task:w.task,session:w.session,durable:{format:DURABLE_FORMAT,file:join(storageDir,`${run}.sqlite`)},calls:1,owner:null},t.actor,w.task,'running'));
  e.funding.recordUsage(w.task,`${run}:1`,null);
  assert.deepEqual(reconcileDurableRunners(e,storageDir,undefined,false).faulted,[w.task]);
  assert.equal(e.store.get(`usage:${w.task}:${run}:1`)!.state,'unknown');
  if(terminal)e.tasks.failTask(w.task,'Operator confirmed cessation before processor startup.');
  const result=reconcileDurableRunners(e,storageDir,7);assert.equal(result.settled,1);assert.deepEqual(result.faulted,[]);
  assert.equal(e.store.get(`usage:${w.task}:${run}:1`)!.data.amount,7);assert.equal(e.store.get(w.task)!.state,terminal?'failed':'fault');
  assert.equal(e.store.get(run)!.state,terminal?'failed':'fault');assert.equal(e.store.list('incident',{state:'active'}).length,1);
  const [incident]=e.store.list('incident',{state:'active'});
  assert.equal(incident.data.code,undefined,'missing required context is a serious alarm, not a configuration-capacity pause');assert.equal(incident.data.task,w.task);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'processing_paused');
  assert.equal(reconcileDurableRunners(e,storageDir,7).settled,0);
  assert.throws(()=>e.funding.beforeCall(w.task),{code:'task_not_running'});
 }finally{e.close();}
});

import {chatgptSubscriptionConnection} from '../src/chatgpt-connection.ts';
test('400k admission uses subscription capacity and an intact 200k session resumes with its history',async()=>{
 const models=createModels();models.setProvider(openaiProvider());
 const registered=models.getModel('openai','gpt-6.1-sol')!;
 const resolved=await chatgptSubscriptionConnection('/fictional',{models,accessToken:async()=>'fictional',
  listModels:async()=>[{slug:registered.id,name:registered.name,contextWindow:500000}]}).resolve(registered.id);
 const {e,m,dir}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'No new information was supplied. Conclude without changes.'},'worker');
  let n=0;const {stream,seen}=scripted([call('read',{page:'sys_index'}),call('read',{page:'sys_report'}),
   call('task_finish',{outcome:'success',completion:'No changes were needed.'})],130000);
  const o=options(dir,stream,{model:resolved.model,contextCeiling:400000,charge:()=>++n===2?e.store.get(`budget:${m.memoir}`)!.data.balance:1});
  await assert.rejects(runDurableWorker(e,t.task,{...o,model:{...registered,contextWindow:272000}}),{code:'model_context_capacity'});
  assert.equal(seen.length,0);assert.equal(e.tasks.status(t.task).state,'pending');
  const paused=await runDurableWorker(e,t.task,{...o,contextCeiling:200000});assert.equal(paused.state,'paused');
  const session=e.store.get(paused.run)!.data.session;e.fund(m.memoir,100000,'refill');
  const resumed=await runDurableWorker(e,t.task,{...o,resumeRun:paused.run});
  assert.equal(resumed.state,'finished');assert.equal(resumed.run,paused.run);assert.equal(resumed.calls,3);
  assert.equal(e.store.get(resumed.run)!.data.session,session);
  assert.ok(seen[1]!.some((m:any)=>m.role==='toolResult'&&m.toolName==='read'),'prior result survives ceiling increase');
  const notices=seen.at(-1)!.filter((m:any)=>m.role==='user'&&typeof m.content==='string').flatMap((m:any)=>{try{return [JSON.parse(m.content)];}catch{return [];}});
  const closing=notices.filter((m:any)=>m.event==='mandatory_closing');
  assert.equal(closing.length,1,'the earlier mandatory close remains, without a duplicate');
  assert.equal(closing[0].ceiling,200000,'raising capacity does not retract the earlier close');
 }finally{e.close();}
});
