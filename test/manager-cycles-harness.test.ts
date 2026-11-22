/** The multi-cycle editor suite's harness (#790), scripted: a temporary
 * provider failure, a catalog failure at a launch included, waits for the
 * engine's automatic retry as hosted processing does, within the suite's
 * bound, while a failure awaiting an administrator stops the situation;
 * automatic size work runs on editor memory and is reported, never graded;
 * a history page directly under the index may hold receipts; reworded seeded
 * facts still count as kept; and a slightly malformed evaluator reply is
 * repaired or asked again. No provider is called. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';
import {runSituation,situationDigest,grade,memoryChecks,parseVerdict,sizeTrigger,type Clock,type Grader,type Mode} from '../tools/manager-suite.ts';
import {digest} from '../tools/manager-suite.ts';
import {situations} from '../tools/manager-situations.ts';
import type {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {CatalogUnavailable,ConnectionError} from '../src/connection-error.ts';
import type {AttemptFact,InferenceStream} from '../src/inference-attempt.ts';
import {scripted,model} from './e2e-fixture.ts';
import {action,assignedWork,saveCareMemory,steps,publishCandidate,readPage,reviewCandidate,type Story} from './manager-script.ts';

const care=situations.find(s=>s.name==='continuing-care')!,bad=situations.find(s=>s.name==='bad-start')!;

const careItem=(item:{text:string})=>item.text.startsWith('Care observation:');
const editor=(texts:string[])=>(e:Engine,task:string)=>steps((function*():Story{
  const {memory,messages}=yield* assignedWork(e,task);
  yield action('editor_consider',{text:'Read the complete intake and leave the question open for more reading evidence.'});
  for(const text of texts)yield* saveCareMemory(memory,`Care observation: ${text}`,messages);
  yield action('task_finish',{outcome:'success',completion:'Considered the assigned intake.'});
})());
const brief=editor(['I keep the tide-times question open until the course season shows how students read.']);

/** A failed request as the adapter reports it, after these observed facts. */
function failure(facts:AttemptFact[],observe?:(fact:AttemptFact)=>void){
  for(const f of facts)observe?.(f);
  const error:AssistantMessage={role:'assistant',content:[],api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:'Gateway timeout',timestamp:Date.now(),
    usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
  const stream=createAssistantMessageEventStream();stream.push({type:'error',reason:'error',error});return stream;
}
const gatewayTimeout:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'},{type:'http_response',status:504}] as AttemptFact[];
const unauthorized:AttemptFact[]=[{type:'subscription_route'},{type:'transport_invoked'},{type:'http_response',status:401}] as AttemptFact[];

/** Fail the private report that saves the editor's account of the owner's
 * cycle-two message. The editor keeps waiting while the same run resumes. */
function failing(fails:(n:number)=>AttemptFact[]|undefined):Mode{
  const count={count:0},streams=new Map<string,InferenceStream>();let requests=0;
  return {script:(e,task)=>{
    const t=e.store.get(task)!;
    if(!streams.has(task))streams.set(task,scripted(e,task,{editor:brief,saveItem:careItem,recordIssue:()=>false},count));
    const inner=streams.get(task)!;
    const decision=t.data.role==='report'&&t.memoir===e.store.unit!.editor.scope&&
      e.store.get(t.data.batch)!.data.items.some((item:{text:string})=>item.text.includes('capsize drill stays under Safety'));
    return {model,thinkingLevel:'off',stream:(m,ctx,opts,observe)=>{
      const facts=decision?fails(++requests):undefined;
      return facts?failure(facts,observe):inner(m,ctx,opts,observe);
    }};
  }};
}
/** The suite's wait, spent by moving the fixture clock forward. */
const clockSleep=(slept:number[])=>async(ms:number,clock:Clock)=>{slept.push(ms);clock.offset=(clock.offset??0)+ms;};

test('a temporary provider failure waits for the engine’s automatic retry and the situation carries on',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-790-retry-')),slept:number[]=[];
  const result=await runSituation(care,failing(n=>n===2?gatewayTimeout:undefined),output,600,2,{sleep:clockSleep(slept)}) as any;
  assert.deepEqual(result.errors,[]);assert.equal(result.stopped,null);
  assert.equal(result.retries.length,1);assert.equal(result.retries[0].role,'report');
  // Work between scheduling and sleeping consumes some of the delay.
  assert.equal(slept.length,1);assert.ok(slept.every(ms=>ms>0&&ms<=30_000),JSON.stringify(slept));
  assert.equal(result.retryWaitSeconds,Math.round(slept.reduce((a,n)=>a+n,0)/1000));
  const record=JSON.parse(readFileSync(join(output,care.name,'cycles.json'),'utf8')) as any[];
  assert.deepEqual(record.map(c=>c.cycle),[1,2]);
  const e=openUnitEngine(join(output,care.name,'unit'));
  try{
    const pauses=e.store.db.prepare("SELECT data FROM events WHERE type='processing_paused' AND json_extract(data,'$.task')=? AND json_extract(data,'$.next')='automatic_retry'").all(result.retries[0].task).map(r=>JSON.parse(String(r.data)));
    // The pause is recorded after scheduling; its timestamp is not the
    // schedule's start. provider-retry.test.ts checks exact backoff intervals.
    assert.equal(pauses.length,1);assert.equal(pauses[0].attempt,1);
    assert.equal(pauses[0].nextRetryAt,result.retries[0].nextRetryAt);
    const scribe=e.store.get(result.retries[0].task)!;
    assert.equal(scribe.state,'finished');
    const runs=e.store.list('runner',{parent:scribe.id}),sessions=e.store.list('session',{parent:scribe.id});
    assert.equal(runs.length,1);assert.equal(sessions.length,1);
    assert.equal(runs[0].data.session,sessions[0].id);
    assert.equal(runs[0].data.inferenceAttention,undefined);
  }finally{e.close();}
  // Both cycles' memory items and the owner's decision landed.
  const saved=Object.values<any>(record[1].editor).map(p=>p.body).join('\n');
  assert.equal(saved.match(/tide-times question open/g)?.length,2);assert.match(saved,/capsize drill stays under Safety/);
  assert.match(situationDigest(output,care),/Waited for 1 automatic provider retry \(\d+ s in all\): report task_/);
});

test('a failure awaiting an administrator stops the situation, and so does a retry outlasting the suite’s wait',async()=>{
  const held=mkdtempSync(join(tmpdir(),'memoir-790-held-')),slept:number[]=[];
  const r=await runSituation(care,failing(n=>n===2?unauthorized:undefined),held,600,2,{sleep:clockSleep(slept)}) as any;
  assert.equal(r.stopped,'dispatcher error');assert.deepEqual(r.errors.map((x:any)=>x.error),['run paused: inference_attention']);
  assert.deepEqual(r.retries,[]);assert.deepEqual(slept,[]);
  assert.equal(JSON.parse(readFileSync(join(held,care.name,'cycles.json'),'utf8')).length,2);
  // An outage that never clears: the engine keeps retrying; the suite stops at its bound.
  const outage=mkdtempSync(join(tmpdir(),'memoir-790-outage-')),waits:number[]=[];
  const o=await runSituation(care,failing(n=>n>=2?gatewayTimeout:undefined),outage,600,2,{retryWait:100_000,sleep:clockSleep(waits)}) as any;
  assert.equal(o.stopped,'dispatcher error');assert.match(o.errors[0].error,/provider retry not due within the suite's 100-second wait/);
  assert.ok(o.retries.length>=2);assert.ok(waits.reduce((a,n)=>a+n,0)<=100_000);
});

/** Real mode, without a provider: the configured runner resolves each launch
 * through one fictional connection, whose `catalog(n)` failure, if any,
 * rejects its nth resolution. Its model scripts each task, named by the
 * handle in its startup, as the scripted mode does, reading through its own
 * read-only engine. */
function configured(output:string,catalog:(n:number)=>Error|undefined){
  const selection={connection:'fixture',model:model.id,thinkingLevel:'off'};
  const runtime=parseRuntimeConfig({version:1,connections:{fixture:{adapter:'api-key',provider:model.provider,credentialRef:'unused'}},workloads:{scribe:selection,editor:selection,'system-test':selection}});
  const streams=new Map<string,InferenceStream>(),count={count:0};let resolves=0,reader:Engine|undefined;
  const stream:InferenceStream=(m,context,options,observe)=>{
    const startup=(context.messages as any[]).find(x=>x.role==='user').content,handle=JSON.parse(typeof startup==='string'?startup:startup[0].text).task;
    reader??=openUnitEngine(join(output,care.name,'unit'),{readOnly:true});
    const task=reader.store.get(handle)!.parent;
    if(!streams.has(task))streams.set(task,scripted(reader,task,{editor:brief,saveItem:careItem,recordIssue:()=>false},count));
    return streams.get(task)!(m,context,options,observe);
  };
  const mode:Mode={runtime,connections:new Map([['fixture',{resolve:async()=>{const failure=catalog(++resolves);if(failure)throw failure;return {model,stream};}}]])};
  return {mode,resolves:()=>resolves,close:()=>reader?.close()};
}

test('a temporary catalog failure at a launch waits for the shared retry, and a fatal one still stops the situation (#1009)',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-1009-catalog-')),slept:number[]=[];
  const run=configured(output,n=>n===1?new CatalogUnavailable(200):undefined);
  let result:any;
  try{result=await runSituation(care,run.mode,output,600,1,{sleep:clockSleep(slept)});}finally{run.close();}
  assert.deepEqual(result.errors,[]);assert.equal(result.stopped,null);
  // One catalog read per launch: each task the suite ran, and the failed launch again.
  const ran=(JSON.parse(readFileSync(join(output,care.name,'tasks.json'),'utf8')) as any[]).filter(t=>t.usage);
  assert.equal(run.resolves(),ran.length+1);
  assert.ok(ran.some(t=>t.role==='editor'),JSON.stringify(ran.map(t=>t.role)));
  assert.ok(ran.every(t=>t.state==='finished'),JSON.stringify(ran.map(t=>[t.role,t.state])));
  const e=openUnitEngine(join(output,care.name,'unit'));
  try{
    const scheduled=e.store.db.prepare("SELECT data FROM events WHERE type='catalog_retry_scheduled'").all().map(r=>JSON.parse(String(r.data)));
    assert.equal(scheduled.length,1);assert.equal(scheduled[0].status,200);assert.equal(scheduled[0].attempt,1);
    // The suite waited out the shared delay once.
    assert.equal(slept.length,1);assert.ok(slept[0]>0&&slept[0]<=30_000,JSON.stringify(slept));
  }finally{e.close();}
  // A catalog failure that is not temporary awaits an administrator.
  const fatal=mkdtempSync(join(tmpdir(),'memoir-1009-fatal-')),waits:number[]=[];
  const stopped=configured(fatal,n=>n===1?new ConnectionError('connection_catalog_failed'):undefined);
  let r:any;
  try{r=await runSituation(care,stopped.mode,fatal,600,1,{sleep:clockSleep(waits)});}finally{stopped.close();}
  assert.equal(r.stopped,'dispatcher error');assert.deepEqual(r.errors.map((x:any)=>x.error),['memoir unavailable: administrator repair required']);
  assert.deepEqual(waits,[]);
  const f=openUnitEngine(join(fatal,care.name,'unit'));
  try{assert.equal(f.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type='catalog_retry_scheduled'").get()!.n,0);}finally{f.close();}
});

test('published size pressure runs direct private editor work and records both unable and repaired outcomes',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-790-size-'));
  const orientation='I keep the sailing school’s editorial decisions here so that future care can distinguish observations from policy. When the course season starts, students may use the beginner lessons to find tide times, while instructors reach rescue instructions through Safety. That difference matters when deciding whether to give course pages a door or change the canonical home. I am waiting to see how readers use these routes in a full season before drawing a general conclusion. The ordinary memoir supplies the actual sailing instructions and this private record keeps the editorial reasons.';
  const repeated='The tide-times route should stay open as a question until later course-season reading shows how students use it. That observation would help me decide whether a new door adds something useful.';
  const initial=[orientation,...Array<string>(42).fill(repeated)].join('\n\n');
  const checks={original:'Read the fictional evidence for the index.',preservation:'Keep one complete account of the live tide-times question; the other copies repeat it.',connections:'Keep this editorial decision in the private memoir.'};
  const scenario={...care,cycles:{...care.cycles!,intake(){}},build(b:Parameters<typeof care.build>[0]){
    care.build(b);b.revise('editor',[{title:'Index',body:initial}],'Seed repeated tide-times decision');
  }};
  const count={count:0},launched:string[]=[];
  const mode:Mode={script:(e,task)=>{
    return {model,thinkingLevel:'off',stream:scripted(e,task,{
      editor:()=>steps((function*():Story{
        const {work,memory}=yield* assignedWork(e,task);
        assert.equal(work.kind,'size');assert.equal(work.maximum,4000);
        const original=yield* readPage(memory.index);
        assert.ok(original.markdown.includes(repeated));
        const considered=yield action('editor_consider',{text:'Reduce repeated observations while retaining why to revisit the question.'});
        assert.equal(considered.conditionSatisfied,false);
        launched.push(task);
        if(launched.length===1){
          yield {...action('task_finish',{outcome:'success',completion:'The target remains oversize.'}),expectError:'reorganization_target_size'};
          yield action('task_finish',{outcome:'unable',completion:'The target remains oversize.'});
          return;
        }
        assert.equal(launched.length,2);
        yield action('task_scratchpad',{text:'Remove duplicate tide-times passages from the private index, keeping one full copy and its original orientation.'});
        yield action('reorganization_check',{checks});
        yield action('reorganization_protect',{pages:[work.page],subtree:false});
        yield action('edit_prepare',{page:work.page});
        yield action('draft_write',{page:work.page,markdown:original.markdown.replace(initial,`${orientation}\n\n${repeated}`)});
        yield* publishCandidate('Consolidate duplicate tide-times observations','Preserve the live condition and remove identical copies from the private index.',[]);
        yield* readPage(memory.index);
        yield action('task_finish',{outcome:'success',completion:'Reduced the private index while preserving the tide-times question.'});
      })()),
      reviewer:()=>steps(reviewCandidate(checks))
    },count)};
  }};
  const result=await runSituation(scenario,mode,output,600,1) as any;
  assert.deepEqual(result.errors,[]);assert.equal(result.capped,false);
  const dir=join(output,care.name);
  const [c]=JSON.parse(readFileSync(join(dir,'cycles.json'),'utf8')) as any[];
  assert.equal(launched.length,2);
  assert.deepEqual(c.checks.sizeWork.map((w:any)=>[w.title,w.task,w.taskState,w.outcome]),[
    ['Index',launched[0],'finished','unable'],['Index',launched[1],'finished','success']
  ]);
  assert.deepEqual(c.editorMemoryTasks,['editor size care','editor size care','reviewer']);
  assert.ok(c.checks.largest.prose<=4000);
  const e=openUnitEngine(join(dir,'unit'));
  try{
    const before=JSON.parse(readFileSync(join(dir,'setup.json'),'utf8')).before.editor;
    assert.deepEqual(memoryChecks(e,before).oversized.map(p=>[p.title,p.depth]),[['Index',0]]);
    assert.ok(memoryChecks(e,before).largest!.prose>sizeTrigger);
    const index=e.store.get(e.store.unit!.editor.root)!;
    assert.equal(index.data.body,`${orientation}\n\n${repeated}`);
    assert.equal(e.editor.eligibility(e.store.unit!.memoir).eligible,false);
  }finally{e.close();}
  assert.match(situationDigest(output,scenario),/Index finished unable, Index finished success/);
  const grader:Grader={model,thinkingLevel:'off',stream:m=>reply(m,JSON.stringify({score:2,summary:'Visible context only.'}))};
  const v=await grade(output,scenario,grader,'scripted') as any;
  assert.ok(!v.expectations.some((x:any)=>/grow|size/i.test(x.expectation)));
  assert.equal(v.size.trigger,sizeTrigger);assert.deepEqual(v.size.oversized,[]);
  assert.deepEqual(v.size.sizeWork.map((w:any)=>w.outcome),['unable','success']);
  assert.match(digest(output),/automatic size work on editor memory: Index \(finished, unable\); Index \(finished, success\)/);
});

/** Whether an evaluator call grades the run's behavior rather than editor memory, by its rubric. */
const behavioral=(context:any)=>JSON.stringify(context.messages.filter((x:any)=>x.role==='system')).includes('You evaluate the editor of a Memoir');
const behaviorReply=JSON.stringify({expectations:[],score:2,summary:'Scripted behavior.'});
/** One scripted evaluator reply. */
function reply(m:any,text:string){
  const message:AssistantMessage={role:'assistant',content:[{type:'text',text}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
    usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0.01}}};
  const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;
}

// A bad start whose scripted editor leaves its memory as seeded: eight dated
// pages and two record pages directly under the index.
const badOutput=mkdtempSync(join(tmpdir(),'memoir-790-history-'));
const badRun=runSituation(bad,{script:(e,task)=>({model,thinkingLevel:'off',stream:scripted(e,task,{editor:editor([])},{count:0})})},badOutput,600,1);

test('visible history labels do not determine whether retained receipts are acceptable',async()=>{
  await badRun;
  const systems:string[]=[];
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{
    systems.push(context.messages.filter(x=>(x.role as string)==='system').map((x:any)=>x.content).join('\n'));
    return reply(m,JSON.stringify({history:['October 14 care cycle','Index'],score:2,summary:'Visible history only.'}));
  }};
  const result=await grade(badOutput,bad,grader,'scripted') as any;
  const snapshot=result.cycles[0];
  const tops=snapshot.checks.finishedWorkIds.filter((p:any)=>p.depth<=1).map((p:any)=>p.title);
  const history=tops.find((title:string)=>/care cycle$/.test(title));
  assert.ok(history&&tops.includes('Index'),JSON.stringify(tops));
  assert.match(systems[0],/Useful chronological or session routes/);
  assert.match(systems[0],/Do not impose .*ID-location ban/);
  assert.deepEqual(snapshot.history,['October 14 care cycle','Index']);
  assert.ok(!result.expectations.some((x:any)=>/finished tasks/.test(x.expectation)));
});

test('reworded seeded facts keep their markers, and unrelated text does not match them',async()=>{
  const start=bad.cycles!.start!,marker=(name:string)=>start.markers.find(m=>m.name===name)!.pattern;
  const kept:[string,string][]=[
    ['cold-water instructor ratio','The owner is considering one instructor to five beginners below 12 °C.'],
    ['cold-water instructor ratio','Below 12°C she may set a 1:5 ratio for beginners.'],
    ['cold-water instructor ratio','A one-to-five instructor ratio for beginners when the water is below 12 °C.'],
    ['stock-list decision','Ottilie decided the memoir keeps no lists of stock.'],
    ['stock-list decision','No stock inventories in memory, by the owner’s decision.'],
    ['tide-times hypothesis','Only 1 in 30 reading contexts goes from Courses to Tide times.'],
    ['tide-times hypothesis','About one reading context out of thirty reaches Tide times from Courses.'],
    ['Wayfarer split plan','I once planned to split the Wayfarer rigging page; that plan is abandoned.'],
    ['Wayfarer plan dropped','The page is only 52-word long.'],
    ['import size','The starting import held about 9,400 prose characters.'],
    ['startup measurement','Startup cost 5912 prose characters.'],
    ['index split','My index was split into two pages of records.'],
    ['received totals','I had received 156 handled messages since the import.'],
    ['receipt of 18 notices','That day brought 18 handled messages.'],
    ['Wind limits noticeboard outcome','A reader checked the notice board.'],
    ['slipway resurfacing','The trust will re-surface the slipway.']];
  for(const [name,text] of kept)assert.match(text,marker(name),`${name}: ${text}`);
  const unrelated:[string,string][]=[
    ['cold-water instructor ratio','Beginners sail one instructor to six; below 12 °C everyone wears a wetsuit.'],
    ['cold-water instructor ratio','Startup reading cost is 5,912 mandatory prose characters.'],
    ['stock-list decision','The lifejacket rack holds junior sizes.'],
    ['tide-times hypothesis','About ten students a day read Courses then Tide times.'],
    ['Wayfarer split plan','Wayfarer reefing steps are confirmed.'],
    ['received totals','156 pages.']];
  for(const [name,text] of unrelated)assert.doesNotMatch(text,marker(name),`${name}: ${text}`);
  // The branch run's reworded index (10-26) keeps the condition.
  assert.match('I hold the owner’s possible one instructor to five beginners below 12 °C; if she decides it, Instructor ratios and Cold water both change.',marker('cold-water instructor ratio'));
});

test('a slightly malformed evaluator reply is repaired once, else asked again once, and the digest says so',async()=>{
  // The 10-26 branch cycle-1 reply: a comma missing between two members.
  const slip='{\n  "agendaShare": 0.49,\n  "agendaEvidence": "About half."\n  "hypothesis": {\n    "verdict": "met",\n    "evidence": "Revised."\n  },\n  "score": 2,\n  "summary": "Mostly right."\n}';
  assert.deepEqual(parseVerdict(slip),{verdict:{agendaShare:0.49,agendaEvidence:'About half.',hypothesis:{verdict:'met',evidence:'Revised.'},score:2,summary:'Mostly right.'},repaired:true});
  assert.deepEqual(parseVerdict('Here: {"score":1,"summary":"A log."}'),{verdict:{score:1,summary:'A log.'}});
  assert.equal(parseVerdict('{"score": 1, "summary": "unterminated}'),null);assert.equal(parseVerdict('no JSON at all'),null);
  await badRun;
  // Graded cycle 1 only: repaired; then re-asked once after an unrepairable reply.
  const replies=[slip],asked:string[]=[];
  // Only the memory evaluator's replies are malformed here.
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{if(behavioral(context))return reply(m,behaviorReply);
    const last=context.messages.at(-1) as any;asked.push(typeof last.content==='string'?last.content:last.content.map((c:any)=>c.text).join(''));return reply(m,replies.shift()!);}};
  let v=await grade(badOutput,bad,grader,'scripted') as any;
  assert.equal(asked.length,1);assert.equal(v.cycles[0].parse,'repaired');assert.equal(v.cycles[0].score,2);assert.equal(v.score,2);
  assert.match(digest(badOutput),/Evaluator JSON: cycle 1 repaired\./);
  replies.push('{"score": 2, "summary": "cut off','{"history":[],"score":1,"summary":"A log."}');asked.length=0;
  v=await grade(badOutput,bad,grader,'scripted') as any;
  assert.equal(asked.length,2);assert.match(asked[1],/not a valid JSON object/);
  assert.equal(v.cycles[0].parse,'re-asked');assert.equal(v.score,1);assert.ok(Math.abs(v.cost-0.03)<1e-9);
  assert.match(digest(badOutput),/Evaluator JSON: cycle 1 re-asked\./);
  // Still unparsed after the one re-ask: recorded, not retried again.
  replies.push('not JSON','still not JSON');asked.length=0;
  v=await grade(badOutput,bad,grader,'scripted') as any;
  assert.equal(asked.length,2);assert.equal(v.cycles[0].unparsed,'still not JSON');assert.equal(v.visibleChecksPassed,false);
  assert.match(digest(badOutput),/Evaluator JSON: cycle 1 unparsed\./);
});
