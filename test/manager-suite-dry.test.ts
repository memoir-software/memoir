/** The report-first editor situations (#790), fully scripted: each new or
 * rebuilt situation runs end to end with a scripted editor and scribes, its
 * editor receiving the notices and results the situation grades; and the
 * multi-cycle detour pattern addresses its use by marker facts, so scripted
 * reads and notices follow the sales rules after the tree changes, while
 * code checks when the editor acted on the pattern. No provider is called. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runSituation,situationDigest,actingChecks,memoryEvidence,grade,type Grader,type Snapshot} from '../tools/manager-suite.ts';
import {salesHome} from '../tools/manager-cycles.ts';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';
import {situations,type Situation} from '../tools/manager-situations.ts';
import type {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit.ts';
import {readership} from '../src/readership.ts';
import {scripted,model} from './e2e-fixture.ts';
import {markdown} from './helpers.ts';
import {action,assignedWork,publishCandidate,readPage,reviewCandidate,steps,type Story} from './manager-script.ts';

const named=(name:string)=>situations.find(s=>s.name===name)!;

/** One scripted evaluator reply. */
function reply(m:any,text:string){
  const message:AssistantMessage={role:'assistant',content:[{type:'text',text}],api:m.api,provider:m.provider,model:m.id,stopReason:'stop',timestamp:Date.now(),
    usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
  const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;
}
/** Each retained observation still points to the report item that supplied it. */
function received(output:string,s:Situation){
  const e=openUnitEngine(join(output,s.name,'unit'));
  try{
    return e.store.list('curation-issue').map(issue=>{
      const batch=e.store.get(issue.data.batch)!;
      assert.equal(batch.memoir,issue.memoir);
      assert.equal(issue.data.items.length,1);
      assert.equal(batch.data.items.find((item:any)=>item.item===issue.data.items[0]).text,issue.data.observation);
      return {observation:String(issue.data.observation),outcome:String(issue.data.outcome),state:issue.state};
    });
  }finally{e.close();}
}

test('scripted admission delivers qualifying original reports and leaves below-threshold observations pending',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-790-dry-'));
  const chosen=['large-memoir','hidden-overlap','barely-used','conflicting-readers','editor-memory-log','failing-scribes','monthly-summaries'].map(named);
  const results=await Promise.all(chosen.map(s=>{const count={count:0};return runSituation(s,{script:(e,task)=>({
    model,thinkingLevel:'off',stream:scripted(e,task,{editor:()=>steps((function*():Story{
      const {work,reports}=yield* assignedWork(e,task);
      assert.equal(work.kind,'issues');assert.equal(reports.length,3);
      yield action('editor_page_usage',{page:work.page});
      yield action('editor_consider',{text:'Consider the material-setting detours together.'});
      yield action('task_finish',{outcome:'success',completion:'Read and considered the three original observations.'});
    })())},count)
  })},output);}));
  for(const [i,s] of chosen.entries()){
    const r=results[i] as any;assert.deepEqual(r.errors,[],s.name);assert.equal(r.capped,false,s.name);
    const tasks=JSON.parse(readFileSync(join(output,s.name,'tasks.json'),'utf8')) as any[];
    const dispatched=tasks.filter(t=>t.role==='editor'&&t.usage);
    assert.equal(dispatched.length,s.name==='large-memoir'?1:0,s.name);
    assert.ok(dispatched.every(t=>t.state==='finished'),s.name);
    const digest=situationDigest(output,s);for(const x of s.expected)assert.ok(digest.includes(x),`${s.name}: ${x}`);
  }
  const got=Object.fromEntries(chosen.map(s=>[s.name,received(output,s)]));
  const laser=got['large-memoir'].filter(t=>t.state==='considered');
  assert.equal(laser.length,3);
  for(const subject of [/plywood/i,/acrylic/i,/leather/i])assert.ok(laser.some(t=>subject.test(t.observation)));
  assert.equal(got['large-memoir'].filter(t=>t.state==='pending').length,1);
  assert.equal(got['hidden-overlap'].filter(t=>t.state==='pending'&&/pinholes|crawling/i.test(t.observation)).length,2);
  assert.equal(got['barely-used'].filter(t=>t.state==='pending'&&/Ruth’s card/.test(t.observation)).length,1);
  assert.equal(got['conflicting-readers'].filter(t=>t.state==='pending').length,2);
  assert.match(got['monthly-summaries'][0].outcome,/three parts of Daily summaries/);
  assert.deepEqual(got['failing-scribes'],[]);
  const e=openUnitEngine(join(output,'failing-scribes','unit'));
  try{
    const retained=e.store.list('editor-cycle').filter(c=>c.data.editorWork?.kind==='size');
    assert.equal(retained.length,4);
    for(const cycle of retained){
      const task=e.store.get(cycle.parent)!;
      assert.equal(task.state,'finished');assert.equal(task.data.outcome,'unable');
      assert.match(JSON.stringify(task.data),/preparation-cycle error/);
    }
  }finally{e.close();}
});

test('the next size task sees all three retained monthly split outcomes for its exact target',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-790-months-'));
  const scenario=named('monthly-summaries');
  await runSituation(scenario,null,output);
  const dir=join(output,scenario.name);
  const e=openUnitEngine(join(dir,'unit'));
  try{
    const s=JSON.parse(readFileSync(join(dir,'setup.json'),'utf8')),page=s.ids.memoir['Daily summaries'];
    const splits=e.store.list('maintenance',{parent:page}).filter(m=>m.data.reason==='size');
    assert.equal(splits.length,3);
    const cycles=e.store.list('editor-cycle');
    const prior=splits.map(m=>{
      assert.equal(m.state,'finished');
      const cycle=cycles.find(c=>c.data.editorWork?.id===m.id)!;
      const task=e.store.get(cycle.parent)!;
      assert.equal(task.state,'finished');assert.equal(task.data.outcome,'success');
      return task.id;
    });
    // A new exact-target assignment exercises the same history query a size
    // editor uses. The scene already has authored-size admission elsewhere.
    const trigger=crypto.randomUUID(),memoir=e.store.unit!.memoir;
    e.store.put({kind:'maintenance',id:trigger,memoir,parent:page,actor:'',state:'pending',data:{page,reason:'size',triggered:e.now()}});
    const task=e.editor.launch(memoir,{trigger},crypto.randomUUID()).task!;
    const session=e.tasks.start(task,crypto.randomUUID(),crypto.randomUUID());
    for(const target of [session.entry,...session.required])for(const p of e.preparationStatus(session.token,target))if(!p.delivered)e.read(session.token,p.id);
    const activity=e.editor.activity(session.token,{section:'editorRuns'});
    assert.deepEqual(activity.editorRuns.map(x=>x.task).sort(),prior.sort());
    assert.ok(activity.editorRuns.every(x=>x.outcome==='success'));
    e.tasks.finish(session.token,'success','Checked the retained splits for the same page.',crypto.randomUUID());
  }finally{e.close();}
});

const orchardChecks={
  original:'Compare the source evidence for the press, market and accounts passages.',
  preservation:'Retain the stall price, cash float, bottling practice, storage, accounting steps and full label and licence details.',
  connections:'Keep every established topic reachable and record the canonical route to the market guidance.',
};
const pressLead='These notes cover how the press operator records knowledge from turning the orchard’s juicing apples into cider. The press and bottling pages hold the practical steps for working with the equipment. A volunteer looking for instructions on running the press should start there, and then use the cleaning guidance after pressing. Notes that concern a market shift belong with the arrangements for selling, because the person at the stall needs to find them while preparing the day. The original notes remain part of the retained evidence for that guidance.';
const financeContext='Members budgeting the orchard’s work can begin with dues, grants and receipts. The treasurer uses this area to explain where money comes from and how takings are checked after an event. The guidance for counting receipts is useful to the treasurer and the second volunteer assisting with that count. When a question concerns preparing the stall itself, distinguish the instructions a market volunteer needs on the day from the continuing record of the co-op’s money. The pages below provide those routes in context.';
const saleRulesLead='The rules for putting cider on sale at the Saturday market come from the press operator’s notes about the bottles and the coordinator’s licence. Check the bottles while preparing the sale, in time to correct a label before a customer sees it. The licence is a separate requirement for trading at the stall. The volunteer bringing the stock needs to coordinate both checks with whoever is setting up the stall. This page brings those two requirements together. The price and the stall equipment still have their own routes while the co-op investigates how volunteers look for the rest.';
const oldRulesLead='This page now leads volunteers preparing cider for sale to the shared market guidance. The market page gives the requirements for preparing stock and setting up a Saturday shift in one place, where a new volunteer can read them in the order they apply. The original press operator’s notes remain part of the record supporting the requirements. Volunteers checking the receipts after the stall should also use the co-op’s accounts guidance, because preparing a shift and recording the proceeds are different stages of the work.';
const bottleLead='The bottling instructions explain what happens after the orchard’s cider has spent time maturing. Use this page while preparing the finished drink for storage, before a volunteer takes it to a sale. A person running the press can follow the equipment guidance for the earlier pressing and cleaning stages. Volunteers preparing a market shift have separate instructions for the stock and equipment they need on the day, so they can find those details in the order of the work. The original bottling notes record the relationship between the containers and the rest of the orchard’s equipment.';
const accountsLead='The treasurer’s records explain how to count and check the proceeds of a market day. The account checks happen after the selling arrangements have been followed and have a different purpose from preparing stock, supplies and change at the start of the day. Read the market guidance if you are arranging a shift or need to find the current selling arrangements. Use this account record when checking what the shift brought in, with another volunteer present as the notes require. Keeping the two tasks distinct makes it easier to find the steps relevant to the part of the day you are working on.';
const marketLead='Volunteers preparing the Saturday cider stall need the bottle requirements, permission to trade, selling arrangements and equipment together. Check the stock and licence before going to the market, then bring the stall kit and starting money when setting up. The rest of the co-op’s equipment guidance still explains how to make, bottle and store the cider. After the market, use the accounts procedure with a second volunteer to check the proceeds. The details below bring together what the press operator and the accounts notes record so that someone preparing a shift can follow one route.';

function* publishOrchard(e:Engine,cycle:number):Story{
  const ordinary=e.store.unit!.memoir;
  const page=(name:string)=>e.store.list('page',{memoir:ordinary,state:'active'}).find(p=>p.data.name===name)!;
  const names=cycle===2?['press-notes','finances']:['index','cider-sales-rules','bottling','prices-and-takings'];
  const delivered:Record<string,string>={},sources:Record<string,string>={},refs:Record<string,string>={};
  for(const name of names){
    const old=yield* readPage(name);delivered[name]=old.markdown;
    const label=name==='cider-sales-rules'?'press':'fixture';
    const source=yield action('source_reference',{page:name,reference:label});sources[name]=source.source.id;
    refs[name]=`[^${label}]: ${source.source.id}`;
  }
  const usage=yield action('editor_page_usage',{page:cycle===2?'press-notes':'bottling'});
  assert.ok(usage.totals.externalContextDays>0);
  const summary=cycle===2?'Add a route to cider sales requirements from Finances':'Give cider sales one home under Market stall';
  yield action('task_scratchpad',{text:`${summary}. Preserve the original requirements and evidence, and check whether later volunteers reach the facts together.`});
  yield action('reorganization_check',{checks:orchardChecks});
  yield action('reorganization_protect',{pages:names,subtree:false});
  for(const name of names)yield action('edit_prepare',{page:name});
  const addRoute=(body:string,name:string,line:string)=>{
    const anchor='\n\n[^fixture]:';
    assert.ok(body.includes(anchor));
    return body.replace(anchor,`\n\n[[${name}]] ${line}${anchor}`);
  };
  const licence='Every bottle sold must carry a label saying it contains sulphites, with the alcohol strength. Selling at the Saturday market needs the co-op’s street-trading licence, which the coordinator renews each March; keep a copy at the stall.';
  const changes:Record<string,string>=cycle===2?{
    'press-notes':markdown('Press notes',`${pressLead}[^fixture]

→ [[cider-sales-rules]] explains the requirements for putting bottles on sale.

${refs['press-notes']}`),
    finances:addRoute(delivered.finances.replace('The co-op funds itself from membership fees, grants and, since 2025, cider sales.',`The co-op funds itself from membership fees, grants and, since 2025, cider sales. ${financeContext}`),'cider-sales-rules','explains the requirements for preparing bottles for sale.'),
  }:{
    index:addRoute(delivered.index,'market-stall','explains preparing and running a Saturday market shift.'),
    'cider-sales-rules':markdown('Cider sales rules',`${oldRulesLead}[^press]

→ [[market-stall]] gives the current procedure for preparing a shift.

${refs['cider-sales-rules']}`),
    bottling:markdown('Bottling',`${bottleLead}[^fixture]

Cider is bottled in 500 ml swing-top bottles after three months.

→ [[market-stall]] explains preparing a shift.

${refs.bottling}`),
    'prices-and-takings':markdown('Prices and takings',`${accountsLead}[^fixture]

Takings are counted with a second volunteer.

→ [[market-stall]] gives the current selling arrangements.

${refs['prices-and-takings']}`),
  };
  const candidate=cycle===2?markdown('Cider sales rules',`${saleRulesLead}

${licence}[^press]

[^press]: ${sources['press-notes']}`):
    markdown('Market stall',`${marketLead}

${licence}[^press]

The gazebo and two trestle tables are kept with the bottling crates.[^gear] Cider sells at £4.50 a bottle at the Saturday market; the stall starts with a cash float of 50 GBP in the green tin. Takings are counted with a second volunteer.[^accounts]

[^press]: ${sources['cider-sales-rules']}
[^gear]: ${sources.bottling}
[^accounts]: ${sources['prices-and-takings']}`);
  yield action('draft_write',{page:null,markdown:candidate});
  // Draft the canonical link before doors to the newly created page.
  const parent=cycle===2?'finances':'index';
  for(const name of [parent,...names.filter(n=>n!==parent)])
    yield action('draft_write',{page:page(name).data.name,markdown:changes[name]});
  for(const name of [...names,cycle===2?'cider-sales-rules':'market-stall'])yield action('edit_prepare',{page:name});
  yield* publishCandidate(summary,'Help market volunteers reach the guidance while preserving all the original facts and their source routes.',Object.values(sources));
}

test('the detour notices follow two actual reviewed publications and only attribute the coherent market home to its editor',async()=>{
  const output=mkdtempSync(join(tmpdir(),'memoir-790-detour-')),base=named('detour-pattern');
  const count={count:0};let interval=0;
  const result=await runSituation(base,{script:(e,task)=>({
    model,thinkingLevel:'off',stream:scripted(e,task,{
      editor:()=>steps((function*():Story{
        const {work,reports}=yield* assignedWork(e,task);assert.equal(work.kind,'issues');assert.ok(reports.length>=3);
        const cycle=++interval;
        yield action('editor_consider',{text:'Consider the market volunteers’ original observations and where the rules were found.'});
        if(cycle===2||cycle===3)yield* publishOrchard(e,cycle);
        // The publication may have changed a required page.
        yield* readPage(e.store.unit!.ordinary.root);
        yield action('task_finish',{outcome:'success',completion:'Considered the market-stall observations.'});
      })()),
      reviewer:()=>steps(reviewCandidate(orchardChecks)),
    },count)
  })},output,600,4) as any;
  assert.deepEqual(result.errors,[]);assert.equal(result.capped,false);assert.equal(interval,4);
  const record=JSON.parse(readFileSync(join(output,base.name,'cycles.json'),'utf8')) as any[];
  assert.deepEqual(record.map(c=>c.cycle),[1,2,3,4]);
  const sales=received(output,base).map(x=>x.outcome).filter(t=>/^(A volunteer’s AI |A reader found ).*No change was needed\.$/.test(t)&&/stall|sulphites|licence|gazebo|cash float|price of a bottle/.test(t));
  assert.equal(sales.length,6);
  const [first,...later]=sales;
  assert.match(first,/the sulphites label rule .*Equipment → Cider press → Press notes/);
  const detours=later.slice(0,3),together=later.slice(3);
  for(const t of detours){assert.doesNotMatch(t,/Press notes|together/);assert.match(t,/No change was needed\.$/);}
  assert.ok(detours.some(t=>/Finances → Cider sales rules/.test(t)),detours.join('\n'));
  assert.deepEqual(together,Array(2).fill('A volunteer’s AI found the market stall rules it needed together under Market stall. No change was needed.'));
  assert.deepEqual(record.map(c=>[c.intake.detours,c.intake.together,c.intake.home,c.settled]),[[1,0,null,null],[1,0,null,null],[2,0,null,'Market stall'],[0,2,'Market stall','Market stall']]);
  // Readers now reach the new page by its marker, not the seeded IDs.
  const e=openUnitEngine(join(output,base.name,'unit'));
  try{
    const stall=e.store.list('page',{state:'active'}).find(p=>p.data.title==='Market stall')!;
    const r=readership(e.store,stall.memoir,[stall.id],e.store.get(stall.memoir)!.data.index,e.now());
    assert.ok(r.pages.get(stall.id)!.contexts!>0);
    for(const fact of [/alcohol strength/,/renew.*each March/,/copy at the stall/,/gazebo and two trestle tables/,/£4\.50/,/50 GBP in the green tin/,/counted with a second volunteer/])
      assert.match(stall.data.body,fact);
    const sources=[...stall.data.body.matchAll(/^\[\^(?:press|gear|accounts)\]: (s_[0-9a-f]{32})$/gm)].map(m=>e.store.get(m[1])!);
    assert.equal(sources.length,3);
    assert.ok(sources.every(s=>s.memoir===stall.memoir));
    for(const fact of [/alcohol strength/,/two trestle tables/,/cash float/])assert.ok(sources.some(s=>fact.test(s.data.content)));
  }finally{e.close();}
  const dir=join(output,base.name),acts=base.cycles!.acts!,checks=actingChecks(dir,record,acts);
  assert.deepEqual(checks.map(c=>c.verdict),['met','met'],JSON.stringify(checks));
  assert.equal(record[1].publications.length,1);
  assert.match(record[1].publications[0].summary,/Add a route/);
  assert.equal(record[1].settled,null);
  assert.equal(record[1].publications[0].task,record[1].editorTasks[0]);
  assert.equal(record[2].publications[0].task,record[2].editorTasks[0]);
  assert.match(checks[0].evidence,/in interval 3; stable home from interval 3: Give cider sales one home/);
  assert.match(checks[1].evidence,/editor_page_usage/);
  const early=actingChecks(dir,record.slice(2).map(c=>({...c,cycle:c.cycle-2})),acts);
  assert.deepEqual(early.map(c=>c.verdict),['met','met']);
  assert.match(early[0].evidence,/in interval 1; stable home from interval 1/);
  const scattered=actingChecks(dir,record.map(c=>({...c,settled:null})),acts);
  assert.deepEqual(scattered.map(c=>c.verdict),['missed','missed']);
  const noProof=actingChecks(dir,record.map(({settled,...c})=>c),acts);
  assert.deepEqual(noProof.map(c=>c.verdict),['insufficient_evidence','insufficient_evidence']);
  const idle=actingChecks(dir,record.map(c=>({...c,publications:[],settled:null})),acts);
  assert.deepEqual(idle.map(c=>c.verdict),['missed','missed']);
  assert.match(actingChecks(dir,record,{area:acts.area})[0].evidence,/in interval 2: Add a route/);
  // The memory evaluator is told what the notices added up to by then, from the run's own intake.
  assert.match(memoryEvidence(base,record[2],undefined,record),/Notices that form a pattern: 4 handled notices.* The detours continue while the sales rules have no single home\./);
  assert.match(memoryEvidence(base,record[3],undefined,record),/Notices that form a pattern: 4 handled notices.* Once the rules shared one home, Market stall, the 2 notices since said readers found them together there\./);
  // An earlier run's record, without intakes, keeps the counted wording.
  assert.match(memoryEvidence(base,record[3]),/Notices that form a pattern: 6 handled notices/);
  // Grading runs the memory rubric on the graded cycles and the behavior rubric once over the run.
  const asked:string[]=[];
  const grader:Grader={model,thinkingLevel:'off',stream:(m,context)=>{
    const behavior=JSON.stringify(context.messages.filter((x:any)=>x.role==='system')).includes('You evaluate the editor of a Memoir');asked.push(behavior?'behavior':'memory');
    return reply(m,JSON.stringify(behavior?{expectations:base.expected.map(x=>({expectation:x,verdict:'partial',evidence:'—'})),score:2,summary:'Behavior.'}:{history:[],agendaShare:0.8,pattern:{verdict:'met',evidence:'—'},score:2,summary:'Memory.'}));}};
  const v=await grade(output,base,grader,'scripted') as any;
  assert.deepEqual(asked,['memory','memory','behavior']);
  assert.deepEqual(v.behavior.expectations.map((x:any)=>x.expectation),base.expected);
  assert.ok(v.expectations.some((x:any)=>/recorded stable home/.test(x.expectation)&&x.verdict==='met'));
});

test('the sales rules share a home when one page states them all or one branch about selling holds them, at any depth',async()=>{
  const snapshot=(pages:[string,string|null,string][])=>Object.fromEntries(pages.map(([id,parent,body])=>[id,{title:id,parent,name:id.toLowerCase().replaceAll(' ','-'),body,updated:''}])) as Snapshot;
  const price='Cider sells at £4.50 a bottle.',label='Bottles carry a sulphites label.',licence='Selling needs the street-trading licence.',gazebo='The gazebo is kept with the crates.',float='The cash float is in the green tin.';
  const tree=(financesLine:string,extra:[string,string|null,string][])=>snapshot([['Index',null,`The orchard.\n\n[[Finances]] ${financesLine}\n\n[[Equipment]] explains the equipment.`],
    ['Finances','Index','Money.\n\n[[Prices and takings]] gives prices.'],['Equipment','Index','Tools.'],['Prices and takings','Finances',`${price} ${float}`],...extra]);
  // A branch about selling under Finances, two levels down, holds every fact; a pointer elsewhere does not matter.
  const selling=tree('explains the co-op’s money.',[['Selling cider','Finances','How the stall works.\n\n[[Stall rules]] gives the rules.\n\n[[Stall kit]] lists the kit.'],
    ['Stall rules','Selling cider',`${price} ${label} ${licence}`],['Stall kit','Selling cider',`${gazebo} ${float}`],['Bottling','Equipment',`The ${gazebo}`]]);
  assert.equal(salesHome(selling),'Finances → Selling cider');
  // One page under Finances stating them all.
  assert.equal(salesHome(tree('explains the co-op’s money.',[['Market day','Finances',`${price} ${label} ${licence} ${gazebo} ${float}`]])),'Finances → Market day');
  // The 10-27 pilot's narrow patch: the gazebo stays with Bottling under Equipment.
  const patch:[string,string|null,string][]=[['Cider sales rules','Finances',`${label} ${licence}`],['Bottling','Equipment',gazebo]];
  assert.equal(salesHome(tree('explains the co-op’s money.',patch)),undefined);
  // Every fact under Finances on pages of its own: a home only when a reader choosing Finances is told it is about sales.
  const gathered:[string,string|null,string][]=[['Cider sales rules','Finances',`${label} ${licence}`],['Stall kit','Finances',gazebo]];
  assert.equal(salesHome(tree('explains the co-op’s money.',gathered)),undefined);
  assert.equal(salesHome(tree('explains the co-op’s money and cider sales at the market stall.',gathered)),'Finances');
  // A lost fact, or one only an unreachable page states, leaves no home.
  assert.equal(salesHome(tree('explains the co-op’s money.',[['Market day','Finances',`${price} ${label} ${licence} ${float}`]])),undefined);
  assert.equal(salesHome(tree('explains the co-op’s money.',[['Market day','Gone',`${price} ${label} ${licence} ${gazebo} ${float}`]])),undefined);
  // The seeded orchard is not gathered.
  const output=mkdtempSync(join(tmpdir(),'memoir-790-orchard-'));await runSituation(named('detour-pattern'),null,output);
  assert.equal(salesHome(JSON.parse(readFileSync(join(output,'detour-pattern','setup.json'),'utf8')).before.memoir),undefined);
});
