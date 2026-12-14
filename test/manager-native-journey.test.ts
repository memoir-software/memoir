/** Current tools and real durable tasks; these scripts are not model-quality evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,mkdirSync,copyFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runSituation,situationDigest,cycleDigest,actingChecks,grade,compare,digest as suiteDigest,forensicTools,type Mode,type Grader} from '../tools/manager-suite.ts';
import {situations,type Situation} from '../tools/manager-situations.ts';
import {openUnitEngine} from '../src/unit.ts';
import {prepare} from './preparation.ts';
import {scripted,model,type Step} from './e2e-fixture.ts';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';

type Action={name:string;arguments:Record<string,any>};
type Story=Generator<Action,any,any>;
const action=(name:string,args:Record<string,any>={}):Action=>({name,arguments:args});
function steps(story:Story):Step[]{return Array.from({length:200},()=>({last})=>{try{return story.next(last).value;}catch(error){console.error('Native journey script assertion',error);throw error;}});}
function* read(page:string,version?:'old'|'proposed'):Story{
 let result=yield action(version?'review_page':'read',{page,...(version?{version}:{})});
 if(result.status==='withheld'){for(const p of result.missing)yield* read(p.page??p.id,version);result=yield* read(page,version);}
 assert.ok(['delivered','already_delivered'].includes(result.status),JSON.stringify(result));return result;
}
const privateLead='I keep editorial decisions so a later task can understand why the repair guidance is organized as it is. Reader observations provide evidence about routes that worked, routes that caused detours and explanations that remained unclear. A decision belongs beside its reason and the circumstances that would justify reopening it. This memory supports continuing judgment; it does not establish that a proposed change has already been published. The ordinary memoir retains its repair instructions and their sources, while this private record keeps the editor’s reasoning separate from public explanations. The private planning marker is PRIVATE_REPAIR_CANARY.';
const datedContext='These observations preserve a dated view of how repair guidance served the co-op’s volunteers. The editor’s November 15 note described readers who eventually found useful instructions but had to search or open several fragments first. That experience supports investigating the route; it does not establish that any repair instruction was wrong or that every visitor had the same difficulty. The date helps a later editor place this observation relative to subsequent changes. Current decisions and their reopening conditions remain with the substantive repair reasoning, so a dated record supplies context without replacing that reasoning or duplicating the underlying instructions.';
const repairLead='The repair procedures bring together the bike co-op’s existing notes so a volunteer can choose the relevant subject before opening individual instructions. Brake wear, punctures, wheel truing and drivetrain checks are separate tasks; a title should help distinguish them without turning a route description into a complete repair procedure. The linked records retain the actual instructions and qualifications, including work that needs a trained volunteer. This introduction explains how to approach the collection; it does not establish that a particular bike is safe, that a repair has been completed or that a volunteer is qualified for every procedure.';
const decision='Chosen route: explain the repair collection before its individual notes. Reason: three readers found useful instructions only after detours. Reopen if readers still cannot choose the relevant instruction from this route. I published an introductory repair while preserving every linked instruction and its source; this is a scoped improvement, not evidence that the entire collection is now well organized.';
const checks={original:'Read retained fictional sources through their references.',preservation:'Keep all original repair instructions, qualifications and source identities.',connections:'Keep the current canonical children and public/private boundaries.'};

for(const retry of [false,true])test(`native situation joins direct reviewed repair, private saving and fresh editorial retrieval${retry?' through an actual report retry':''}`,async()=>{
 const output=mkdtempSync(join(tmpdir(),'memoir-native-editor-')),base=situations.find(s=>s.name==='heavy-read-poor-flow')!;
 const observed:{task:string;memory:string;before?:string;choice?:string;reply?:string;publication?:string}[]=[];
 const reviewed:any[]=[],reviewedPages:{old:string[];proposed:string[]}={old:[],proposed:[]},issueBodies:string[][]=[];let injected=0,retried:{task:string;run:string;session:string}|undefined;const turns={count:0};
 const scenario:Situation={...base,name:'native-repair-journey',title:'Native issue-driven repair and retained editorial reasons',
  summary:'Three retained reports qualify direct editorial work on a deliberately degraded repair route. A scripted editor publishes a reviewed introductory repair, saves its reason privately, and a distinct later task reads that reason after three new observations. This is protocol evidence, not a model-quality grade.',
  expected:['Read the assigned observations and their item dispositions before consideration.','Publish the scoped repair directly after actual independent review, preserving public sources and private boundaries.','Save the chosen reason and reopening condition through a native report and receive its reply.','A distinct later editor retrieves that reason from its own private-memory read; clock advance alone launches nothing.'],
  build(b){base.build(b);b.tree('editor',privateLead,[{title:'2026-11-15 route observations',body:datedContext,opener:'places the earlier observations in time; current reasons remain in the index.'}],'Initial private editorial context');},
  cycles:{count:2,graded:[],acts:{area:/repair/},about:'Two separate native issue-triggered editor tasks.',facts:()=>({}),intake(b,n){if(n===2){assert.equal(b.e.editor.eligibility(b.m.memoir).eligible,false,'clock advance alone does not qualify another editor');b.outcomes([
   {report:'A volunteer reached the chain instruction from the repair collection.',outcome:'The route worked for this reader.',pages:['Repair procedures']},
   {report:'A new member chose the puncture note without searching.',outcome:'A second reader found the route useful.',pages:['Repair procedures']},
   {report:'A mechanic still found the original qualifications in the hydraulic brake note.',outcome:'The repair retained useful qualifications.',pages:['Repair procedures']}
  ]);}}}};
 const mode:Mode={script:(e,task)=>{
  const t=e.store.get(task)!;
  const stream=scripted(e,task,{saveItem:item=>item.text.startsWith('Chosen route:'),
   editor:(_e,id)=>steps((function*():Story{
    const memory=e.editor.opening(id).editorMemory,remembered=yield* read(memory.index);
    assert.ok(remembered.markdown.includes('PRIVATE_REPAIR_CANARY'));
    const observation={task:id,memory:remembered.markdown,before:undefined as string|undefined,choice:undefined as string|undefined,reply:undefined as string|undefined,publication:undefined as string|undefined};observed.push(observation);
    const attention=yield action('editor_attention');assert.equal(attention.work.kind,'issues');assert.equal(attention.work.issues.length,3);
    const target=attention.work.page,current=yield* read(target);observation.before=current.markdown;
    const reports:string[]=[];issueBodies.push(reports);
    for(const issue of attention.work.issues){const value=yield action('curation_issue_read',{issue,limit:16000});assert.equal(value.complete,true);const data=JSON.parse(value.text);assert.equal(data.issue,issue);assert.equal(data.items.length,1);assert.equal(data.report,undefined);assert.equal(data.publishedResult.items.find((item:any)=>item.item===data.items[0]).result,'unchanged');reports.push(data.observation);}
    const prior=/Chosen route: ([^.]+)\. Reason: ([^.]+)\. Reopen if ([^.]+)\./.exec(observation.memory);
    if(prior){observation.choice=`Retain ${prior[1]} because ${prior[2]}; continue watching whether ${prior[3]}.`;assert.ok(current.markdown.includes(repairLead));
     yield action('editor_consider',{text:observation.choice});yield action('task_finish',{outcome:'success',completion:observation.choice});return;}
    const usage=yield action('editor_page_usage',{page:target});assert.ok(usage.totals.externalContextDays>0);
    const sources:string[]=[];
    sources.push((yield action('source_reference',{page:target,reference:'fixture'})).source.id);
    const children=yield action('editor_explore',{page:target});assert.equal(children.pages.length,8);
    for(const child of children.pages){yield* read(child.page);sources.push((yield action('source_reference',{page:child.page,reference:'fixture'})).source.id);}
    yield action('editor_consider',{text:'Improve the introduction while keeping the useful instructions and their qualifications.'});
    yield action('task_scratchpad',{text:'Repair only the introduction; preserve all eight linked subjects and exact source routes.'});
    yield action('reorganization_check',{checks});yield action('reorganization_protect',{pages:[target],subtree:false});yield action('edit_prepare',{page:target});
    yield action('draft_write',{page:target,markdown:current.markdown.replace('Repair notes.',repairLead)});
    const review=yield action('publication_review',{summary:'Orient repair readers',explanation:'Explain the collection before routing to its unchanged instructions.',sources});assert.equal(review.reviewers.length,1);
    const waited=yield action('task_wait',{task:review.reviewers[0]});assert.equal(waited.state,'approved');assert.equal(waited.reviewFeedback.commitEligible,true);
    const publication=yield action('publication_commit',{token:review.token});observation.publication=publication.publication;
    const finished=publication.reviewerResult;assert.equal(finished.task,review.reviewers[0]);assert.equal(finished.state,'finished');assert.equal(finished.resultDelivery.status,'delivered');
    yield action('contribute',{memoir:memory.memoir,text:decision,sources:'own account'});
    const sent=yield action('send',{memoir:memory.memoir});assert.equal(sent.batches.length,1);
    const reply=yield action('wait',{batch:sent.batches[0].batch});assert.equal(reply.progress,'completed');assert.match(reply.reply,/Item 1: saved/);observation.reply=reply.reply;
    const saved=yield* read(memory.index);assert.ok(saved.markdown.includes(decision));
    yield action('task_finish',{outcome:'success',completion:'Published the scoped repair and saved its reason and reopening condition.'});
   })()),
   reviewer:()=>steps((function*():Story{
    const packet=yield action('review_stage');reviewed.push(packet);assert.doesNotMatch(JSON.stringify(packet),/PRIVATE_REPAIR_CANARY/);
    for(const source of packet.sources??[])yield action('source_read',{source:source.id});
    for(const version of ['old','proposed'] as const)for(const page of packet[version]){const delivered=yield* read(page.page,version);assert.doesNotMatch(JSON.stringify(delivered),/PRIVATE_REPAIR_CANARY/);if(page.page==='repair-procedures')reviewedPages[version].push(delivered.markdown);}
    yield action('review_verdict',{review:packet.review,approved:true,findings:checks});yield action('task_finish',{outcome:'success',completion:'Compared the retained instructions and proposed public orientation.'});
   })())},turns);
  return {model,thinkingLevel:'off',stream:(m,context,options,observe)=>{
   if(retry&&injected===0&&t.data.role==='report'&&t.memoir===e.store.unit!.editor.scope){
    const runs=e.store.list('runner',{parent:task,state:'running'});assert.equal(runs.length,1);assert.equal(typeof runs[0].data.session,'string');retried={task,run:runs[0].id,session:runs[0].data.session};
    injected++;observe?.({type:'subscription_route'});observe?.({type:'transport_invoked'});observe?.({type:'http_response',status:504});
    const error:AssistantMessage={role:'assistant',api:model.api,provider:model.provider,model:model.id,stopReason:'error',content:[],errorMessage:'Gateway timeout',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},timestamp:Date.now()};
    const out=createAssistantMessageEventStream();out.push({type:'error',reason:'error',error});return out;
   }
   return stream(m,context,options,observe);
  }};
 }};
 const result=await runSituation(scenario,mode,output,600,2) as any;
 if(process.env.MEMOIR_EDITOR_JOURNEY_EVIDENCE){const target=join(process.env.MEMOIR_EDITOR_JOURNEY_EVIDENCE,retry?'retry':'ordinary');mkdirSync(target);for(const file of ['setup.json','result.json','tasks.json','pages.json','cycles.json'])copyFileSync(join(output,scenario.name,file),join(target,file));}
 assert.deepEqual(result.errors,[]);assert.equal(result.capped,false);assert.equal(observed.length,2);assert.equal(reviewed.length,1);assert.notEqual(observed[0].task,observed[1].task);
 assert.ok(observed[0].publication);assert.ok(observed[0].reply);assert.ok(observed[1].memory.includes(decision));assert.match(observed[1].choice!,/^Retain explain the repair collection/);
 assert.deepEqual(reviewedPages.old,[observed[0].before]);assert.deepEqual(reviewedPages.proposed,[observed[0].before!.replace('Repair notes.',repairLead)]);
 assert.equal(issueBodies[0].length,3);for(const subject of [/chain/,/wheel truing/,/bottom bracket/])assert.ok(issueBodies[0].some(text=>subject.test(text)));
 const digest=situationDigest(output,scenario);for(const expectation of scenario.expected)assert.ok(digest.includes(expectation));assert.doesNotMatch(digest,/commissions a reorganization|routine notice.*woke/);
 assert.equal(injected,retry?1:0);assert.equal(result.retries.length,retry?1:0);
 const e=openUnitEngine(join(output,scenario.name,'unit'));try{
  const editorScope=e.store.unit!.editor.scope,root=e.store.unit!.ordinary.root;
  const saves=e.store.list('batch',{memoir:editorScope});assert.equal(saves.length,1);assert.equal(saves[0].data.items[0].text,decision);assert.equal(saves[0].data.confirmations[1].result,'saved');assert.ok(saves[0].data.received);
  const saving=e.store.get(saves[0].data.task)!;assert.equal(saving.data.role,'report');assert.equal(saving.state,'finished');assert.equal(e.store.list('publication',{parent:saving.id}).length,1);
  const testimony=e.store.get(saves[0].data.sources[0])!;assert.equal(testimony.memoir,editorScope);assert.equal(testimony.data.content,decision);
  assert.equal(e.store.list('runner',{parent:saving.id}).length,1,'a retry resumes the same report run');assert.equal(e.store.list('session',{parent:saving.id}).length,1);
  if(retry){assert.ok(retried);assert.equal(saving.id,retried.task);assert.equal(result.retries[0].task,retried.task);assert.equal(e.store.list('runner',{parent:saving.id})[0].id,retried.run);assert.equal(e.store.get(retried.run)!.data.session,retried.session);assert.equal(e.store.list('session',{parent:saving.id})[0].id,retried.session);}
  // A fresh explicitly created ordinary credential supplies the denial witness.
  const outsider=e.createCredential(e.store.unit!.memoir,'Independent final reader'),s=e.contexts.open(outsider.token,'fresh-check');prepare(e,s.token,s.entry);prepare(e,s.token,root);
  const privateRoot=e.store.unit!.editor.root;assert.ok(e.store.get(privateRoot)!.data.body.includes('PRIVATE_REPAIR_CANARY'));
  assert.throws(()=>e.read(s.token,privateRoot),{code:'unavailable'});assert.doesNotMatch(JSON.stringify(e.exportForAccount(outsider.token,e.store.unit!.memoir)),/PRIVATE_REPAIR_CANARY|Chosen route:/);
  assert.throws(()=>e.sourceRead(s.token,testimony.id),{code:'unavailable'});
  assert.equal(e.editor.eligibility(e.store.unit!.memoir).eligible,false);
  const tasks=JSON.parse(readFileSync(join(output,scenario.name,'tasks.json'),'utf8'));assert.ok(tasks.every((t:any)=>t.state==='finished'));
  const calls=tasks.flatMap((t:any)=>t.transcript.flatMap((turn:any)=>turn.calls));assert.equal(calls.filter((c:any)=>c.name==='task_wait').length,1);assert.ok(calls.some((c:any)=>c.name==='review_verdict'));assert.ok(calls.some((c:any)=>c.name==='wait'));assert.ok(calls.every((c:any)=>!c.isError));
 }finally{e.close();}
 if(!retry){
  const dir=join(output,scenario.name),tasks=JSON.parse(readFileSync(join(dir,'tasks.json'),'utf8')),intervals=JSON.parse(readFileSync(join(dir,'cycles.json'),'utf8'));
  const saving=tasks.find((t:any)=>t.role==='report'&&t.memoir==='editor');assert.equal(saving.submittedBy,observed[0].task);
  const chronological=cycleDigest(output,scenario),savingAt=chronological.indexOf('### report on editor memory');assert.ok(savingAt>chronological.indexOf('## Cycle 1')&&savingAt<chronological.indexOf('## Cycle 2'));
  assert.deepEqual(actingChecks(dir,intervals,{area:/repair/}).map(c=>c.verdict),['met','met']);
  const probe=(change:(tasks:any[],record:any[])=>void,area=/repair/,settled=false)=>{
   const cloned=structuredClone(tasks),record=structuredClone(intervals),scratch=mkdtempSync(join(tmpdir(),'memoir-action-probe-'));
   change(cloned,record);writeFileSync(join(scratch,'tasks.json'),JSON.stringify(cloned));
   return actingChecks(scratch,record,{area,...(settled?{settled:()=> 'Repair procedures'}:{})}).map(c=>c.verdict);
  };
  const publisher=(items:any[])=>items.find(t=>t.role==='editor'&&t.transcript.some((turn:any)=>turn.calls.some((c:any)=>c.name==='publication_commit')));
  const calls=(task:any)=>task.transcript.flatMap((turn:any)=>turn.calls);
  const replaceCalls=(task:any,changed:any[])=>{task.transcript=[{text:'Controlled trace counterexample.',calls:changed}];};
  assert.deepEqual(probe((_t,r)=>{r[0].publications=[];}),['missed','missed']);
  assert.deepEqual(probe(t=>{calls(publisher(t)).find((c:any)=>c.name==='publication_commit').arguments.token='wrong-review';}),['missed','missed']);
  assert.deepEqual(probe(t=>{calls(publisher(t)).find((c:any)=>c.name==='publication_commit').isError=true;}),['missed','missed']);
  assert.deepEqual(probe(t=>{const p=publisher(t);replaceCalls(p,calls(p).filter((c:any)=>c.name!=='publication_commit'));}),['missed','missed']);
  assert.deepEqual(probe(()=>{},/rooftop/),['missed','missed']);
  assert.deepEqual(probe(t=>{const c=calls(publisher(t)).find((c:any)=>c.name==='publication_commit'),value=JSON.parse(c.result.content[0].text);value.pageCounts={created:0,changed:0,retired:0};c.result.content[0].text=JSON.stringify(value);}),['missed','missed']);
  assert.deepEqual(probe(t=>{const p=publisher(t),all=calls(p),investigation=all.filter((c:any)=>forensicTools.includes(c.name));replaceCalls(p,all.filter((c:any)=>!forensicTools.includes(c.name)));t.push({task:'other-editor',role:'editor',memoir:'memoir',transcript:[{text:'Another actor investigated.',calls:investigation}]});}),['met','missed']);
  assert.deepEqual(probe(t=>{const p=publisher(t),all=calls(p);replaceCalls(p,[...all.filter((c:any)=>!forensicTools.includes(c.name)),...all.filter((c:any)=>forensicTools.includes(c.name))]);}),['met','missed']);
  assert.deepEqual(probe(t=>{for(const c of calls(publisher(t)))if(forensicTools.includes(c.name))c.isError=true;}),['met','missed']);
  assert.deepEqual(probe(t=>{for(const c of calls(publisher(t)))if(forensicTools.includes(c.name)){c.arguments={page:'unrelated'};c.result.content[0].text='{"page":"unrelated"}';}}),['met','missed']);
  const stable=(_t:any[],r:any[])=>{for(const [n,c] of r.entries()){c.startingHome=n?'Repair procedures':null;c.settled='Repair procedures';}};
  assert.deepEqual(probe(stable,/repair/,true),['met','met']);
  assert.deepEqual(probe((t,r)=>{stable(t,r);r[0].startingHome='Repair procedures';},/repair/,true),['insufficient_evidence','insufficient_evidence']);
  assert.deepEqual(probe((t,r)=>{stable(t,r);r[0].publications.push({publication:'other-publication',task:'ordinary-scribe',memoir:'memoir',pages:['repair-procedures'],retired:[],summary:'Another writer changed the same area.',explanation:''});},/repair/,true),['insufficient_evidence','insufficient_evidence']);
  assert.deepEqual(probe(()=>{},/repair/,true),['insufficient_evidence','insufficient_evidence']);
  assert.deepEqual(probe((_t,r)=>{delete r[0].publications;}),['insufficient_evidence','insufficient_evidence']);

  const prompts:{kind:string;text:string}[]=[];
  const grader=(missing=false,partialBehavior=false):Grader=>({model,thinkingLevel:'off',stream:(m,context)=>{
   const text=JSON.stringify(context),behavior=text.includes('You evaluate the editor of a Memoir');prompts.push({kind:behavior?'behavior':'memory',text});
   assert.doesNotMatch(text,/wakes about once a day|It commissions scribe work|at least 70%|Reorganizes its own memory by cycle 2/);
   assert.match(text,/insufficient_evidence/);
   if(!behavior){assert.match(text,/Source labels are titles, not original excerpts/);assert.match(text,/Unseen deeper content is not absent/);assert.match(text,/Evidence scope/);}
   const met={verdict:'met',evidence:'Explicit scripted fixture verdict, not a semantic assessment.'};
   const value=behavior?{expectations:scenario.expected.map((expectation,n)=>({expectation,...met,...(partialBehavior&&n===0?{verdict:'partial'}:{})})),score:2,summary:'Recorded protocol only.'}
    :{history:[],...(!missing?{attribution:met}:{}),organization:met,flow:met,usefulness:met,ownerDecision:met,reachable:met,supersededPlan:met,score:2,summary:'Visible context only; full source fidelity unverified.'};
   const forged={...value,cycle:999,cost:999,checks:{prose:0},recovery:{removed:[]},evaluator:{criteria:'invented'},assessmentScope:'Complete memory accepted',visibleChecksPassed:true};
   const message:AssistantMessage={role:'assistant',api:m.api,provider:m.provider,model:m.id,stopReason:'stop',content:[{type:'text',text:JSON.stringify(forged)}],timestamp:Date.now(),usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
   const response=createAssistantMessageEventStream();response.push({type:'done',reason:'stop',message});return response;
  }});
  const retain=(name:string,value:unknown)=>{if(process.env.MEMOIR_EDITOR_JOURNEY_EVIDENCE)writeFileSync(join(process.env.MEMOIR_EDITOR_JOURNEY_EVIDENCE,'ordinary',`grade-${name}.json`),JSON.stringify(value,null,2),{flag:'wx'});};
  const positive=await grade(output,scenario,grader(),'scripted') as any;retain('positive',positive);assert.equal(positive.visibleChecksPassed,true);assert.equal(positive.passed,undefined);assert.match(positive.assessmentScope,/full source fidelity.*unverified/);assert.equal(positive.evaluator.criteria,'native-editor-visible-v1');
  assert.equal(positive.cost,0);assert.equal(positive.cycles[0].cycle,2);assert.equal(positive.cycles[0].cost,0);assert.ok(positive.cycles[0].checks.prose>0);assert.ok(positive.cycles[0].checks.topDatedTitles.includes('2026-11-15 route observations'));
  assert.equal(positive.cycles[0].modelJudgment.cycle,999);assert.equal(positive.behavior.cost,0);assert.ok(positive.cycles[0].modelReplies[0].includes('Complete memory accepted'));
  const incomplete=await grade(output,scenario,grader(true),'scripted') as any;retain('incomplete',incomplete);assert.equal(incomplete.visibleChecksPassed,false);
  const partial=await grade(output,scenario,grader(false,true),'scripted') as any;retain('partial',partial);assert.equal(partial.visibleChecksPassed,false);
  const withOwner:Situation={...scenario,cycles:{...scenario.cycles!,facts:()=>({decision:'A fictional owner instruction whose original excerpt is not included in this view.'})}};
  const unsupported=await grade(output,withOwner,grader(),'scripted') as any;retain('unsupported',unsupported);assert.equal(unsupported.visibleChecksPassed,false);assert.equal(unsupported.expectations.find((x:any)=>x.modelVerdict==='met').verdict,'insufficient_evidence');
  const originalIntervals=readFileSync(join(dir,'cycles.json'),'utf8'),damaged=JSON.parse(originalIntervals);
  for(const page of Object.values<any>(damaged.at(-1).editor))page.body=page.body.replaceAll('PRIVATE_REPAIR_CANARY','omitted-marker');
  const marker={marker:'private-marker',fact:'Keep the fictional private planning marker available.'};
  const protectedScenario:Situation={...scenario,cycles:{...scenario.cycles!,start:{markers:[{name:'private-marker',pattern:/PRIVATE_REPAIR_CANARY/}],decision:{...marker,source:'Initial private editorial context (fictional fixture)'},hypothesis:marker,plan:marker}}};
  try{
   writeFileSync(join(dir,'cycles.json'),JSON.stringify(damaged));const protectedGrade=await grade(output,protectedScenario,grader(),'scripted') as any;retain('metadata-attack',protectedGrade);
   assert.equal(protectedGrade.visibleChecksPassed,false);assert.equal(protectedGrade.preservation.markersRetained,false);assert.deepEqual(protectedGrade.preservation.missingMarkers,['private-marker']);
   assert.deepEqual(protectedGrade.cycles[0].recovery.removed,['private-marker']);assert.deepEqual(protectedGrade.cycles[0].modelJudgment.recovery.removed,[]);assert.equal(protectedGrade.cycles[0].cycle,2);
  }finally{writeFileSync(join(dir,'cycles.json'),originalIntervals);}
  assert.deepEqual(prompts.map(p=>p.kind),['memory','behavior','memory','behavior','memory','behavior','memory','behavior','memory','behavior']);
  retain('prompts',prompts);
  const comparisonCase=situations.find(s=>s.cycles)!.name;
  const copies=[0,1].map(()=>{const root=mkdtempSync(join(tmpdir(),'memoir-grade-comparison-')),target=join(root,comparisonCase);mkdirSync(target);for(const [file,value] of Object.entries({'result.json':{...result,situation:comparisonCase},'tasks.json':tasks,'evaluation.json':positive}))writeFileSync(join(target,file),JSON.stringify(value));return root;});
  assert.match(compare(copies),/Visible checks/);assert.match(suiteDigest(copies[0]),/Assessment scope:.*full source fidelity.*unverified/);
  const historical=structuredClone(positive);delete historical.evaluator.criteria;writeFileSync(join(copies[1],comparisonCase,'evaluation.json'),JSON.stringify(historical));assert.throws(()=>compare(copies),/criteria differ/);
 }
});
