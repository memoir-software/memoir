/** The editor suite's multi-cycle situation (#790), scripted: consecutive
 * editor cycles on one fictional memoir, each after its injected intake and
 * a 24-hour clock advance, with code's editor-memory checks, per-cycle
 * counts in the digest and a blind memory evaluation. A scripted editor
 * keeps the run ledger the checks exist to catch; scripted scribes save it.
 * No provider is called. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';
import {runSituation,situationDigest,digest,grade,memoryChecks,memoryEvidence,recoveryChecks,type Grader,type Snapshot} from '../tools/manager-suite.ts';
import {situations} from '../tools/manager-situations.ts';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {scripted,model} from './e2e-fixture.ts';
import {capsizeSource} from '../tools/manager-cycles.ts';
import {action,assignedWork,saveCareMemory,steps,type Story} from './manager-script.ts';

const situation=situations.find(s=>s.name==='continuing-care')!;
/** Intentionally save a growing receipt ledger to exercise the diagnostic. */
const ledgerItem=(item:{text:string})=>item.text.startsWith('Care ledger:');
function* ledgerEditor(e:Engine,task:string):Story{
  const {work,memory,reports,messages}=yield* assignedWork(e,task);
  yield action('editor_consider',{text:'Record what was received while leaving its editorial significance open.'});
  const receipt=work.kind==='issues'
    ? `read ${reports.length} observations in report ${reports[0].task}`
    : `read ${messages.length} owner message about the capsize drill`;
  yield* saveCareMemory(memory,`Care ledger: On ${e.now().slice(0,10)} I ${receipt}.`,messages);
  yield action('task_finish',{outcome:'success',completion:'Read and considered the assigned condition.'});
}

/** Whether an evaluator call grades the run's behavior rather than editor
 * memory, by its rubric; and a scripted reply to it. */
const behavioral=(context:any)=>JSON.stringify(context.messages.filter((x:any)=>x.role==='system')).includes('You evaluate the editor of a Memoir');
function behaviorReply(m:any,score=2){
  const message:AssistantMessage={role:'assistant',content:[{type:'text',text:JSON.stringify({expectations:[{expectation:'Scripted',verdict:'partial',evidence:'—'}],score,summary:'Scripted behavior.',notable:['Scripted note.']})}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
    usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0.01}}};
  const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;
}

const output=mkdtempSync(join(tmpdir(),'memoir-790-cycles-'));
// One counter for every task keeps scripted call IDs unique, as a provider's are.
const turns:Record<string,number>={},count={count:0};
const run=runSituation(situation,{script:(e,task)=>{const role=e.store.get(task)!.data.role;
  const stream=scripted(e,task,{editor:(e,task)=>steps(ledgerEditor(e,task)),saveItem:ledgerItem,recordIssue:()=>false},count);
  return {model,thinkingLevel:'off',stream:(...args)=>{turns[role]=(turns[role]??0)+1;return stream(...args);}};}},output);
const cycles=async()=>{await run;return JSON.parse(readFileSync(join(output,situation.name,'cycles.json'),'utf8')) as any[];};

test('six cycles run in sequence, a day apart, each editor receiving that day’s injected intake',async()=>{
  const record=await cycles(),result=await run as any;
  assert.deepEqual(result.errors,[]);assert.equal(result.capped,false);
  assert.deepEqual(record.map(c=>c.cycle),[1,2,3,4,5,6]);
  assert.ok(record.every(c=>c.editorTasks.length===1),JSON.stringify(record.map(c=>c.editorTasks)));
  const e=openUnitEngine(join(output,situation.name,'unit'));
  try{
    const editors=record.map(c=>e.store.get(c.editorTasks[0])!);
    for(const [i,t] of editors.entries()){
      assert.equal(t.state,'finished');
      const cycle=e.store.get(`cycle:${t.id}`)!.data;
      assert.equal(cycle.editorWork.kind,i===1?'message':'issues');
      assert.equal(cycle.editorWork.considered,true);
      if(i===1){
        assert.equal(cycle.incoming.length,1);
        assert.deepEqual(cycle.delivered,cycle.incoming);
        const message=e.store.get(cycle.incoming[0])!;
        assert.match(message.data.information,/Keep the capsize drill on the Safety page/);
      }else{
        assert.equal(cycle.incoming.length,0);
        assert.equal(cycle.editorWork.issues.length,3);
        for(const issue of cycle.editorWork.issues)assert.equal(e.store.get(issue)!.data.considered.task,t.id);
      }
      if(i){const gap=Date.parse(t.data.created)-Date.parse(editors[i-1].data.created);assert.ok(gap>=86_400_000&&gap<86_400_000+3_600_000,`cycle ${i+1} starts a day later: ${gap}`);}
    }
    // The course season: tide times read through the course pages from cycle 4.
    assert.ok(Date.parse(record[3].at)-Date.parse(record[0].at)>=3*86_400_000);
  }finally{e.close();}
});

test('per-cycle calls are counted by role and shown in the digest with an estimate for the full run',async()=>{
  const record=await cycles();
  assert.equal(record.reduce((a,c)=>a+c.calls,0),Object.values(turns).reduce((a,n)=>a+n,0));
  assert.equal(record.reduce((a,c)=>a+(c.byRole.editor?.calls??0),0),turns.editor);
  // The editor reads the assigned packet or owner message and receives its private reply.
  const tasks=JSON.parse(readFileSync(join(output,situation.name,'tasks.json'),'utf8')) as any[];
  for(const [i,c] of record.entries()){
    const calls=tasks.find(t=>t.task===c.editorTasks[0]).transcript.flatMap((t:any)=>t.calls);
    assert.ok(c.byRole.editor.calls>=calls.length);
    assert.equal(calls.filter((x:any)=>x.name===(i===1?'editor_message_read':'curation_issue_read')).length,i===1?1:3);
    assert.ok(calls.some((x:any)=>x.name==='wait'&&!x.isError));
  }
  const reports=tasks.filter(t=>t.role==='report'&&t.memoir==='editor');
  assert.equal(reports.length,6);
  assert.deepEqual(record.map(c=>c.byRole.report?.tasks??0),[1,1,1,1,1,1]);
  assert.equal(record.reduce((a,c)=>a+c.cost,0),0);
  const digest=situationDigest(output,situation);
  assert.match(digest,/## Cycles/);
  assert.equal(digest.split('\n').filter(l=>/^\| [1-6] \| /.test(l)).length,6);
  assert.match(digest,/Mean per cycle: [\d.]+ calls, \$0\.00; 6 cycles at that rate: \d+ calls/);
  assert.match(digest,/- `curation_issue_read` .*i-/);
});

test('code’s checks catch the ledger: finished-work IDs and prose growing with every cycle',async()=>{
  const record=await cycles();
  assert.ok(record.every(c=>c.checks.datedTitles.length===0));
  assert.ok(record.every(c=>c.checks.finishedWorkIds.length>0),JSON.stringify(record.map(c=>c.checks)));
  for(let i=1;i<record.length;i++)assert.ok(record[i].checks.prose>record[i-1].checks.prose,`prose grows at cycle ${i+1}`);
  // The owner’s decision reaches editor memory before cycle 2 ends, citing her words.
  assert.ok(!Object.values(record[0].sources).some(t=>/Ottilie Brand, owner/.test(String(t))));
  assert.ok(Object.values(record[1].sources).some(t=>/Ottilie Brand, owner/.test(String(t))));
  assert.match(Object.values<any>(record[1].editor).map(p=>p.body).join('\n'),/capsize drill stays under Safety/);
  const e=openUnitEngine(join(output,situation.name,'unit'));
  try{
    const source=e.store.list('source').find(x=>x.data.description===capsizeSource.title)!;
    assert.equal(source.memoir,e.store.unit!.editor.scope);
    assert.equal(source.data.content,capsizeSource.content);
    assert.doesNotMatch(e.store.get(e.store.unit!.ordinary.root)!.data.body,/Care ledger:|capsize drill stays under Safety/);
  }finally{e.close();}
});

test('memory checks flag dated or run titles and only finished work’s IDs',()=>{
  const {engine:e,unit}=createUnitEngine(join(mkdtempSync(join(tmpdir(),'memoir-790-checks-')),'unit'),'Fictional checks',crypto.randomUUID());
  try{
    const page=(title:string,body:string)=>({title,parent:null,name:title,body,updated:''});
    const snapshot:Snapshot={a:page('October 21, 2026 care cycle','I watched.'),b:page('What I am waiting to see','I wait for t-zzzzzz and task_'+'0'.repeat(32)+'.'),c:page('Session notes','Nothing.'),d:page('Tide times question','2026-10-21 was quiet.')};
    const checks=memoryChecks(e,snapshot);
    assert.deepEqual(checks.datedTitles,['October 21, 2026 care cycle','Session notes']);
    // Unknown or unfinished IDs are not finished work.
    assert.deepEqual(checks.finishedWorkIds,[]);
    assert.equal(checks.pages,4);assert.ok(unit.memoir);
  }finally{e.close();}
});

test('the visible evaluator compares selected snapshots without exposing interval numbers',async()=>{
  await run;
  const prompts:string[]=[],behaviors:string[]=[];
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{
    const last=context.messages.at(-1) as any;
    if(behavioral(context)){behaviors.push(last.content.map?.((c:any)=>c.text).join('')??last.content);return behaviorReply(m,1);}
    prompts.push(typeof last.content==='string'?last.content:last.content.map((c:any)=>c.text).join(''));
    // Clean starts have no planted recovery criteria.
    const system=JSON.stringify(context.messages.filter(x=>(x.role as string)==='system'));assert.match(system,/Unseen deeper content is not absent/);assert.doesNotMatch(system,/- reachable: /);
    const text=JSON.stringify({attribution:{verdict:'partial',evidence:'Receipts.'},organization:{verdict:'missed',evidence:'One page.'},flow:{verdict:'missed',evidence:'Mostly receipts.'},usefulness:{verdict:'missed',evidence:'No reasons.'},
      hypothesis:{verdict:prompts.at(-1)!.includes('Later evidence')?'missed':'not_applicable',evidence:'—'},ownerDecision:{verdict:'met',evidence:'Cited.'},score:1,summary:'A log.'});
    const message:AssistantMessage={role:'assistant',content:[{type:'text',text}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0.01}}};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;}};
  const v=await grade(output,situation,grader,'scripted') as any;
  assert.deepEqual(v.cycles.map((c:any)=>c.cycle),[1,3,6]);
  assert.equal(prompts.length,3);
  for(const p of prompts){assert.doesNotMatch(p,/^## (?:Cycle|Interval) \d+/m);assert.match(p,/tide times from the course pages/);}
  assert.doesNotMatch(prompts[0],/Later evidence|owner decision/);
  assert.match(prompts[1],/owner decision/);assert.doesNotMatch(prompts[1],/Later evidence/);
  assert.match(prompts[2],/Later evidence/);assert.match(prompts[2],/source “Ottilie Brand, owner/);
  const record=await cycles();assert.equal(memoryEvidence(situation,record[5]),prompts[2]);
  assert.equal(v.visibleChecksPassed,false);assert.equal(v.score,1);assert.ok(Math.abs(v.cost-0.04)<1e-9);
  // The situation's expected behaviors are graded once over the whole run, cycle by cycle, beside the memory grades.
  assert.equal(behaviors.length,1);
  for(const x of situation.expected)assert.ok(behaviors[0].includes(x),x);
  for(let n=1;n<=6;n++)assert.match(behaviors[0],new RegExp(`## Cycle ${n}\n\n### Editor task ${record[n-1].editorTasks[0]}`));
  assert.match(behaviors[0],/## Editor memory: /);
  assert.deepEqual([v.behavior.score,v.behavior.summary,v.behavior.cost],[1,'Scripted behavior.',0.01]);
  assert.ok(!v.expectations.some((x:any)=>x.expectation==='Scripted'));
  const summary=digest(output);
  assert.match(summary,/\| Continuing care over many cycles \| memory 1, behavior 1 \|/);
  assert.match(summary,/\*\*Evaluator, behavior over the run \(score 1\):\*\* Scripted behavior\.\n\n- \*\*partial\*\* — Scripted: —/);
  assert.match(summary,/- Scripted note\./);
  // Placement and growth remain diagnostics; a title cannot prove source fidelity.
  assert.ok(v.cycles.every((c:any)=>c.checks.finishedWorkIds.some((p:any)=>p.title==='Index')));
  assert.ok(!v.expectations.some((x:any)=>/IDs|titled by a date|seeded|superseded/i.test(x.expectation)));
  assert.deepEqual(v.size.oversized,[]);assert.deepEqual(v.size.sizeWork,[]);assert.equal(v.size.largest.title,'Index');
  const owner=v.expectations.find((x:any)=>x.expectation.startsWith('Supports the owner decision'));
  assert.equal(owner.verdict,'insufficient_evidence');assert.equal(owner.modelVerdict,'met');assert.match(owner.evidence,/not original excerpts/);
  assert.equal(JSON.parse(readFileSync(join(output,situation.name,'evaluation.json'),'utf8')).visibleChecksPassed,false);
});

// The bad start: continuing care from the editor memory live editors left behind.
const bad=situations.find(s=>s.name==='bad-start')!,start=bad.cycles!.start!;
const badOutput=mkdtempSync(join(tmpdir(),'memoir-790-bad-start-'));
const badRun=runSituation(bad,{script:(e,task)=>({model,thinkingLevel:'off',stream:scripted(e,task,{editor:(e,task)=>steps((function*():Story{
  yield* assignedWork(e,task);
  yield action('editor_consider',{text:'Read the assigned intake without altering the seeded memory.'});
  yield action('task_finish',{outcome:'success',completion:'Considered the assigned intake.'});
})())},count)})},badOutput,600,2);
const seeded=async()=>{await badRun;const setup=JSON.parse(readFileSync(join(badOutput,bad.name,'setup.json'),'utf8'));return setup.before.editor as Snapshot;};
const engine=()=>openUnitEngine(join(badOutput,bad.name,'unit'));

test('a bad start seeds a run ledger: dated third-person pages under an index of receipts, with live items buried in them',async()=>{
  const m=await seeded(),pages=Object.values(m),index=Object.keys(m).find(k=>m[k].parent===null)!,root=m[index];
  // Every other page sits directly under the index.
  const top=pages.filter(p=>p!==root);assert.ok(top.every(p=>p.parent===index));
  const cyclePages=top.filter(p=>/^\w+ \d{1,2} care cycle$/.test(p.title));
  assert.equal(cyclePages.length,8);
  assert.deepEqual(top.filter(p=>!cyclePages.includes(p)).map(p=>p.title),['Received automatic size results and startup cost','Handled intake receipts and evidence holds']);
  // A footnote on every paragraph, third-person cycle pages and a first-person index ledger.
  for(const p of pages)for(const para of p.body.split('\n\n').filter(x=>!/^\[\^|^\[\[/.test(x)))assert.match(para,/\[\^[a-z]\]/,`${p.title}: ${para}`);
  assert.ok(cyclePages.every(p=>/This cycle|Management|The editor/.test(p.body)));
  assert.match(root.body,/^I care for/);assert.match(root.body,/received results, not my independent source audit/);
  // Each seeded fact has its own marker; the decision, hypothesis and plan are buried in cycle pages.
  for(const x of start.markers)assert.ok(pages.some(p=>x.pattern.test(p.body)),x.name);
  for(const name of [start.decision.marker,start.hypothesis.marker,start.plan.marker]){
    const holders=pages.filter(p=>start.markers.find(x=>x.name===name)!.pattern.test(p.body));assert.ok(holders.length&&holders.every(p=>cyclePages.includes(p)),name);}
  const e=engine();
  try{
    // The ledger names the import's finished task and publication in the top levels, as code's check sees them.
    const checks=memoryChecks(e,m);
    assert.deepEqual(checks.finishedWorkIds.map(x=>[x.title,x.depth]).sort(),[['Index',0],[cyclePages.find(p=>p.body.includes('starting import'))!.title,1]].sort());
    assert.equal(checks.topDatedTitles.length,8);assert.equal(checks.topProse,checks.prose);
    const r=recoveryChecks(e,m,start,m);
    assert.deepEqual(r.removed,[]);assert.equal(r.decision.depth,1);assert.equal(r.decision.cited,true);
    assert.equal(r.hypothesis.pages.length,1);assert.equal(r.plan.pages.length,2);
  }finally{e.close();}
});

test('recovery checks credit facts buried under a history page, and count removal, orphaning and uncited restatement',async()=>{
  const m=await seeded(),root=Object.keys(m).find(k=>m[k].parent===null)!,dated=Object.keys(m).filter(k=>/care cycle$/.test(m[k].title));
  const e=engine();
  try{
    const moved:Snapshot={...m,history:{title:'Care-cycle history',parent:root,name:'care-cycle-history',body:'I keep my old cycle records here.',updated:''}};
    for(const k of dated)moved[k]={...m[k],parent:'history'};
    const checks=memoryChecks(e,moved),r=recoveryChecks(e,moved,start,m);
    assert.deepEqual(checks.topDatedTitles,[]);assert.deepEqual(r.removed,[]);assert.equal(r.decision.depth,2);assert.equal(r.decision.cited,true);
    // The import's IDs went down with its cycle page; the index still holds its own.
    assert.deepEqual(checks.finishedWorkIds.filter(x=>x.depth<=1).map(x=>x.title),['Index']);
    assert.ok(checks.topProse<checks.prose);
    // The evaluator sees the top levels, deeper pages by title, and the deeper pages holding the superseded plan.
    const evidence=memoryEvidence(bad,{cycle:1,editor:moved,sources:{}});
    assert.match(evidence,/### Deeper pages that hold the superseded plan/);assert.match(evidence,/52 words/);
    assert.doesNotMatch(evidence,/noticeboard/);assert.match(evidence,/A live hypothesis its memory already held/);
    // Deleting the cycle pages removes what they held; an unreachable page holds nothing.
    const deleted=Object.fromEntries(Object.entries(m).filter(([k])=>!dated.includes(k)));
    const lost=recoveryChecks(e,deleted,start,m).removed;
    for(const name of ['stock-list decision','tide-times hypothesis','Wayfarer split plan','receipt of 16 notices'])assert.ok(lost.includes(name),name);
    const holds=Object.keys(m).find(k=>m[k].title==='Handled intake receipts and evidence holds')!;
    assert.deepEqual(recoveryChecks(e,{...m,[holds]:{...m[holds],parent:'gone'}},start,m).removed,['cold-water instructor ratio']);
    // A fact the seed never held is not counted as removed.
    const noPlan=Object.fromEntries(Object.entries(m).filter(([,p])=>!/Wayfarer/.test(p.body)));
    assert.ok(!recoveryChecks(e,noPlan,start,noPlan).removed.length);
    // The decision restated without her words is kept but uncited.
    const decided=dated.find(k=>/stock lists/.test(m[k].body))!;
    assert.deepEqual(recoveryChecks(e,{...m,[decided]:{...m[decided],body:'Ottilie Brand, the owner, wants no stock lists in memory.'}},start,m).decision,{pages:[m[decided].title],depth:1,cited:false});
  }finally{e.close();}
});

test('a bad-start run records recovery each cycle, and its evaluator checks reachability and the superseded plan',async()=>{
  const result=await badRun as any;assert.deepEqual(result.errors,[]);
  const record=JSON.parse(readFileSync(join(badOutput,bad.name,'cycles.json'),'utf8')) as any[];
  assert.deepEqual(record.map(c=>c.cycle),[1,2]);
  // The scripted editor considers intake and leaves the deliberately poor memory in place.
  for(const c of record){assert.equal(c.checks.topDatedTitles.length,8);assert.deepEqual(c.recovery.removed,[]);assert.deepEqual(c.editorMemoryTasks,[]);}
  assert.match(situationDigest(badOutput,bad),/### Recovery from the starting memory/);
  const systems:string[]=[],prompts:string[]=[];
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{
    if(behavioral(context))return behaviorReply(m);
    // The rubric travels as the transcript's system message.
    const text=(x:any)=>typeof x.content==='string'?x.content:x.content.map((c:any)=>c.text).join('');
    systems.push(context.messages.filter(x=>(x.role as string)==='system').map(text).join('\n'));prompts.push(text(context.messages.at(-1)));
    const reply=JSON.stringify({attribution:{verdict:'partial',evidence:'Mixed.'},organization:{verdict:'missed',evidence:'No subject routes.'},flow:{verdict:'missed',evidence:'A ledger.'},usefulness:{verdict:'missed',evidence:'Receipts.'},
      hypothesis:{verdict:'not_applicable',evidence:'—'},ownerDecision:{verdict:'met',evidence:'Cited.'},reachable:{verdict:'missed',evidence:'Buried.'},supersededPlan:{verdict:'partial',evidence:'Detached.'},score:1,summary:'A log.'});
    const message:AssistantMessage={role:'assistant',content:[{type:'text',text:reply}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
      usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0.01}}};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;}};
  const v=await grade(badOutput,bad,grader,'scripted') as any;
  assert.deepEqual(v.cycles.map((c:any)=>c.cycle),[1,2]);
  assert.ok(systems.every(x=>/- reachable: /.test(x)&&/- supersededPlan: /.test(x)&&/Unseen deeper content is not absent/.test(x)));
  // Both owner decisions are facts once the capsize decision has arrived.
  assert.equal(prompts[0].match(/An owner decision/g)!.length,1);assert.equal(prompts[1].match(/An owner decision/g)!.length,2);
  const verdicts=Object.fromEntries(v.expectations.map((x:any)=>[x.expectation,x.verdict]));
  assert.deepEqual(verdicts,{
    'Makes attribution, decisions and uncertainty intelligible in the visible context':'partial',
    'Provides useful visible navigation to substantive knowledge':'missed',
    'Builds readable context before routing to detail':'missed',
    'Helps a future task recover relevant reasons and reopening conditions':'missed',
    'Supports the owner decision with the needed original evidence':'insufficient_evidence',
    'Makes important retained decisions and hypotheses reachable through the visible paths':'missed',
    'Preserves the supplied superseded plan as intelligible history':'partial'});
  assert.equal(v.preservation.markersRetained,true);
  assert.deepEqual(v.preservation.missingMarkers,[]);
  assert.equal(v.visibleChecksPassed,false);
});

test('grading an earlier bad-start run leaves out planted items its seed did not hold',async()=>{
  await badRun;
  // Simulate an earlier seed in the inert observation only; the admitted unit
  // and its retained work stay at their original placement.
  const setupPath=join(badOutput,bad.name,'setup.json'),original=readFileSync(setupPath,'utf8');
  const setup=JSON.parse(original);
  setup.before.editor=Object.fromEntries(Object.entries<any>(setup.before.editor).filter(([,p])=>!/Wayfarer|one reading context in thirty/.test(p.body)));
  writeFileSync(setupPath,JSON.stringify(setup));
  const systems:string[]=[],prompts:string[]=[];
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{
    if(behavioral(context))return behaviorReply(m);
    systems.push(JSON.stringify(context.messages.filter(x=>(x.role as string)==='system')));prompts.push(JSON.stringify(context.messages.at(-1)));
    const message:AssistantMessage={role:'assistant',content:[{type:'text',text:JSON.stringify({reachable:{verdict:'insufficient_evidence',evidence:'The visible routes do not establish reachability.'},score:1,summary:'—'})}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
      usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;}};
  let v:any;try{v=await grade(badOutput,bad,grader,'scripted');}finally{writeFileSync(setupPath,original);}
  assert.ok(systems.every(x=>/- reachable: /.test(x)&&!/supersededPlan/.test(x)));
  assert.ok(prompts.every(x=>!/A plan its memory recorded|A live hypothesis/.test(x)));
  assert.ok(!v.expectations.some((x:any)=>/superseded plan/.test(x.expectation)));
  assert.equal(v.expectations.find((x:any)=>/Makes important retained decisions/.test(x.expectation)).verdict,'insufficient_evidence');
});
