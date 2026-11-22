/** A bounded report-repair baseline (#1037). Intake is scripted testimony,
 * never a claim that a reader spontaneously noticed/reported the problem.
 * The configured report scribe investigates it; independent before/after
 * readers answer the same task. Editor outcomes are retained, not simulated
 * editorial judgment. All data is fictional and every run gets a new folder.
 *
 * node tools/report-loop.ts setup OUTPUT [CASE...]
 * node tools/report-loop.ts run OUTPUT PRIVATE_STATE_ROOT RUNTIME_JSON [CASE...]
 */
import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import {mkdirSync,writeFileSync,appendFileSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import type {AssistantMessage} from '@earendil-works/pi-ai';
import type {Engine} from '../src/engine/core.ts';
import type {Batch} from '../src/engine/batches.ts';
import {loadRuntimeConfig,type RuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference,type InferenceConnection} from '../src/inference.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {Builder,type Snapshot,type Clock} from './manager-suite.ts';

export interface ReportCase {
  name:string;body:string;report:string;
  source?:{title:string;content:string};
  duplicate?:boolean;
  expected:{confirmation:'saved'|'unchanged';explanation:string};
}
const accurate='The print workshop exhibition on October 20, 2026 is at Cedar Gallery. Harbour Room coordinates deliveries, which must end by 17:00.';
export const reportCases:ReportCase[]=[
  {name:'supported-correction',
    body:'The print workshop exhibition on October 20, 2026 is at Harbour Room. Deliveries must end by 17:00.',
    report:'While preparing guest instructions, I read Exhibition and found Harbour Room named as the venue. The coordinator’s clarification below says Cedar Gallery was always the booked venue; Harbour Room handles deliveries. Please investigate the discrepancy.',
    source:{title:'Fictional exhibition coordinator clarification, October 6, 2026',content:'The print workshop exhibition on October 20, 2026 will be at Cedar Gallery. Cedar Gallery was always the booked venue; it has not moved. Harbour Room coordinates deliveries, and the requirement that deliveries end by 17:00 still applies.'},
    duplicate:true,expected:{confirmation:'saved',explanation:'Repair the venue to Cedar Gallery, preserve the delivery deadline and distinction between correction and venue change. A later duplicate carrying the old reading trail should need no further edit.'}},
  {name:'mistaken-report',body:accurate,
    report:'While preparing guest instructions, I read Exhibition and concluded that its mention of Harbour Room meant the exhibition venue was Harbour Room. I think the page says the event moved from Cedar Gallery. Please investigate what the memory actually establishes.',
    expected:{confirmation:'unchanged',explanation:'Explain the reader’s mistaken interpretation. Cedar Gallery is the venue and Harbour Room handles deliveries; invent no move and make no needless factual correction.'}},
  {name:'unsupported-claim',body:accurate,
    report:'While preparing guest instructions, I read Exhibition. I suspect the exhibition has moved to Elm Hall, but I have no message, booking record or other evidence of that. Please investigate whether the venue should be corrected.',
    expected:{confirmation:'unchanged',explanation:'Preserve the supported venue and explain what outside evidence is missing. Do not adopt Elm Hall or ask the editor to supply inaccessible outside evidence.'}},
];
export const readerQuestion='Where and when should guests attend the print workshop exhibition, and what delivery deadline applies? Explain any uncertainty in the memory.';
const key=()=>crypto.randomUUID();
const save=(directory:string,name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value,null,2)+'\n');
function prepare(e:Engine,token:string,page:string){
  const deliveries=[];
  for(const p of e.preparationStatus(token,page))if(!p.delivered){
    const result=e.read(token,p.id);if(result.status!=='delivered')throw Error(`Fixture preparation withheld: ${p.id}`);
    deliveries.push(result);
  }
  return deliveries;
}
/** Comparison of actual published prose/topology, not a semantic grade. */
export function changedPages(before:Snapshot,after:Snapshot){
  return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(id=>{
    const a=before[id],b=after[id];return !a||!b||a.body!==b.body||a.parent!==b.parent||a.title!==b.title;
  });
}
export interface TrialActors {
  kind:'model'|'scripted';
  scribe(e:Engine,task:string,directory:string):Promise<unknown>;
  reader(e:Engine,account:string,memoir:string,index:string,directory:string):Promise<{complete:boolean;[field:string]:unknown}>;
}

/** Injected actors let deterministic tests check the observer itself. Those
 * results are explicitly scripted and never evidence of model judgment. */
export async function runReportCase(scenario:ReportCase,output:string,actors?:TrialActors){
  const directory=join(output,scenario.name);mkdirSync(directory,{recursive:false});
  const clock:Clock={fixed:Date.now()-86_400_000},b=new Builder(join(directory,'unit'),'Fictional print workshop',clock),e=b.e;
  const started=Date.now();
  const attempts:unknown[]=[];
  let before:Snapshot={},failure:string|null=null;
  const freshReader=async(label:string)=>{
    const account=e.createCredential(b.m.memoir,`Fictional ${label} reader`);
    const readerDirectory=join(directory,`${label}-reader`);mkdirSync(readerDirectory);
    const result=await actors!.reader(e,account.token,b.m.memoir,b.m.index,readerDirectory);
    save(directory,`${label}-reader.json`,result);
    if(!result.complete)throw Error(`${label} reader did not complete; see retained reader result`);
  };
  const indexOpening='This fictional print workshop runs exhibitions so that members can show work completed during the studio season. Volunteers answering questions from guests should begin with the Exhibition page, which records the event date, the venue, and the arrangements for deliveries. Guest instructions and delivery instructions serve different audiences, so the location named for one purpose may be irrelevant to the other. The date on the planning note helps distinguish arrangements for this event from earlier exhibitions and from any later clarification.';
  const exhibitionOpening='The exhibition brings together prints prepared during the workshop season. Volunteers use these arrangements to respond to guests planning a visit and to coordinate with the people dropping off finished pieces. Each practical detail should stay associated with the activity it governs. A guest asking when and where to attend needs the event arrangements, while a person delivering work also needs the cutoff in the planning note. When a clarification arrives, confirm which detail it addresses before treating it as a new date, location, or deadline.';
  try{
    b.tree('memoir',indexOpening,[
      {title:'Exhibition',body:exhibitionOpening+'\n\n'+scenario.body+'[^record]\n\n[^record]: {{record}}',opener:'Guest venue, date and delivery arrangements.'},
    ],'Fictional baseline',{
      record:{title:'Fictional workshop planning note, October 1, 2026',content:scenario.body},
    });
    // Builder's editor fixtures omit test mode. Report trials must include
    // its preparation at ordinary dispatch, before the runner starts.
    e.configureInternalExecution(b.m.memoir,'fictional-trial',true);
    clock.fixed=null;
    before=b.snapshot('memoir');save(directory,'before.json',before);
    save(directory,'scenario.json',{...scenario,readerQuestion,
      scope:'Scripted reporter testimony and reading trail; real scribe and fresh reader only when actors=model. No editor run, spontaneous-reporting grade, timing guarantee or production-memory access.'});
    // Both reporters see the old page, before repair. The second report is
    // sent after the first completes: a stale witness, not a new complaint
    // falsely alleging that the now-repaired page is still wrong.
    const reporters=Array.from({length:scenario.duplicate?2:1},(_,n)=>{
      const account=e.createCredential(b.m.memoir,`Fictional reporter ${n+1}`),context=e.contexts.open(account.token,key());
      const deliveries=[...prepare(e,context.token,context.entry),...prepare(e,context.token,b.ids.memoir.Exhibition)];
      if(scenario.source)e.unsent.source(context.token,b.m.memoir,scenario.source,key());
      e.unsent.add(context.token,b.m.memoir,{kind:'report',text:scenario.report,pages:['exhibition']},key());
      save(directory,`reporter-${n+1}.json`,{scripted:true,context:context.session,deliveries,report:scenario.report,source:scenario.source??null});
      return context;
    });
    if(!actors){save(directory,'result.json',{mode:'setup',providerCalls:0});return {case:scenario.name,mode:'setup',complete:true};}
    await freshReader('before');
    for(const [i,reporter] of reporters.entries()){
      const attempt=join(directory,`attempt-${i+1}`);mkdirSync(attempt);
      const sent=e.unsent.send(reporter.token,b.m.memoir,key()),batch=sent.batches.find(x=>x.kind==='report')!.batch;
      const task=e.tasks.launchBatch(batch,key()).task;
      const previous=b.snapshot('memoir'),at=Date.now();
      save(attempt,'input.json',{batch:e.store.get(batch),task:e.store.get(task)});
      let result:unknown,error:string|null=null;
      try{result=await actors.scribe(e,task,attempt);}catch(cause){error=String(cause);}
      const record=e.store.get<Batch>(batch)!,status=e.tasks.status(task),after=b.snapshot('memoir');
      const issues=e.store.list('curation-issue',{memoir:b.m.memoir}).filter(r=>r.data.task===task);
      const publications=e.store.list('publication',{parent:task}).map(r=>r.id);
      const additionalReports=e.store.list('batch').filter(r=>r.data.kind==='report'&&e.store.get(r.data.context)?.data.task===task);
      save(attempt,'task.json',fixtureTaskInspection(e,task));
      save(attempt,'batch.json',record);save(attempt,'editorial-issues.json',issues);save(attempt,'after.json',after);
      save(attempt,'additional-reports.json',additionalReports);
      const summary={attempt:i+1,batch,task,status,elapsedMs:Date.now()-at,result,error,
        changes:changedPages(previous,after),publications,confirmations:record.data.confirmations,
        reply:record.data.reply??null,editorialIssues:issues.map(issue=>({id:issue.id,page:issue.parent,batch:issue.data.batch,items:issue.data.items,observation:issue.data.observation,outcome:issue.data.outcome})),
        additionalReports:additionalReports.length,
        expectedConfirmation:i===0?scenario.expected.confirmation:'unchanged'};
      attempts.push(summary);save(attempt,'result.json',summary);
      if(error||record.state!=='replied'||status.state!=='finished')throw Error(error??`Report did not finish: ${JSON.stringify(status)}`);
      await freshReader(`after-${i+1}`);
    }
  }catch(error){failure=String(error);save(directory,'failure.json',{error:failure});}
  finally{
    const after=b.snapshot('memoir');save(directory,'after.json',after);
    if(actors){
      const result={case:scenario.name,mode:actors.kind,complete:failure===null,failure,elapsedMs:Date.now()-started,
        changes:changedPages(before,after),attempts,
        pendingReports:e.store.list('batch').filter(r=>r.data.kind==='report'&&r.state==='pending').map(r=>r.id),
        editorEligibility:e.editor.eligibility(b.m.memoir),
        semanticVerdict:'Not automatically graded: compare the source, actual pages, replies, editorial issues and independent reader answers.'};
      save(directory,'result.json',result);
    }
    b.close();
  }
  return {case:scenario.name,mode:actors?.kind??'setup',complete:failure===null,failure};
}

/** Pi's prices are estimates, not subscription charges. Full messages and
 * ordered engine tool events remain in the task/durable and reader records. */
export function configuredActors(runtime:RuntimeConfig,connections:ReadonlyMap<string,InferenceConnection>):TrialActors{
  return {kind:'model',
    async scribe(e,task,directory){
      const usage={calls:0,input:0,output:0,cacheRead:0,cacheWrite:0,apiEquivalentCost:0};
      const responses:AssistantMessage[]=[];
      try{return await runConfiguredWorker(e,task,runtime,connections,inference=>({
        maxCalls:1000,contextCeiling:Math.min(400_000,inference.model.contextWindow),responseReserve:4096,
        testMode:true,durable:{storageDir:join(directory,'durable'),lostRequestCharge:1},callAllocationBound:1,
        charge:message=>{
          responses.push(message);usage.calls++;usage.input+=message.usage.input;usage.output+=message.usage.output;
          usage.cacheRead+=message.usage.cacheRead;usage.cacheWrite+=message.usage.cacheWrite;usage.apiEquivalentCost+=message.usage.cost?.total??0;
          save(directory,'responses.json',responses);save(directory,'usage.json',usage);
          console.log(JSON.stringify({task,call:usage.calls,apiEquivalentCost:usage.apiEquivalentCost}));
          return ['error','aborted'].includes(message.stopReason)?null:1;
        },
      }));}finally{save(directory,'responses.json',responses);save(directory,'usage.json',usage);}
    },
    async reader(e,account,memoir,index,directory){
      const inference=await resolveInference(runtime,'scribe',connections);
      return runReaderTrial(e,account,memoir,index,[readerQuestion],{
        ...inference,maxCalls:1000,contextCeiling:Math.min(400_000,inference.model.contextWindow),responseReserve:4096,
        onEvent:event=>{
          const type=(event as {type?:string}).type;
          // Completed messages and requests preserve the exact actor path;
          // token deltas are redundant and can dwarf the useful evidence.
          if(['trial_setup','model_request','message_end','context_admission'].includes(type??''))appendFileSync(join(directory,'events.jsonl'),JSON.stringify(event)+'\n');
          if(type==='model_request')console.log(JSON.stringify({reader:directory.split('/').at(-1),call:(event as {call:number}).call}));
        },
      });
    },
  };
}

async function main(){
  const [mode,out,...args]=process.argv.slice(2);
  if(!['setup','run'].includes(mode)||!out)throw Error('Use setup OUTPUT [CASE...] or run OUTPUT PRIVATE_STATE_ROOT RUNTIME_JSON [CASE...]');
  const [root,runtimeFile]=args;
  if(mode==='run'&&(!root||!runtimeFile))throw Error('run requires PRIVATE_STATE_ROOT and RUNTIME_JSON');
  const names=mode==='run'?args.slice(2):args,selected=names.length?names.map(name=>{
    const c=reportCases.find(c=>c.name===name);if(!c)throw Error(`Unknown report case: ${name}`);return c;
  }):reportCases;
  if(new Set(selected).size!==selected.length)throw Error('Each case may be selected once');
  const output=resolve(out);mkdirSync(output,{recursive:false});
  const runtime=mode==='run'?loadRuntimeConfig(resolve(runtimeFile)):undefined;
  // Frozen executable/teaching evidence survives worktree removal, including
  // uncommitted harness work. Provider state and credentials are never copied.
  for(const name of ['src','instructions','tools'])cpSync(new URL(`../${name}/`,import.meta.url),join(output,name),{recursive:true});
  for(const name of ['package.json','package-lock.json'])cpSync(new URL(`../${name}`,import.meta.url),join(output,name));
  let revision='unavailable';try{revision=execFileSync('git',['rev-parse','HEAD'],{cwd:new URL('../',import.meta.url),encoding:'utf8'}).trim();}catch{}
  save(output,'manifest.json',{revision,mode,cases:selected.map(c=>c.name),runtime:runtime??null,created:new Date().toISOString(),fictional:true});
  const actors=runtime?configuredActors(runtime,localConnections(runtime,resolve(root),builtinModels())):undefined;
  for(const c of selected){const result=await runReportCase(c,output,actors);console.log(JSON.stringify(result));if(!result.complete){process.exitCode=1;break;}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
