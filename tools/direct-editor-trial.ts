/** Native fictional editor trial; scripted reports provide three independent observations. */
import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {row} from '../src/store.ts';
import type {Engine} from '../src/engine/core.ts';
import {resolveHandle} from '../src/handles.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {resolveInference} from '../src/inference.ts';
import {localConnections} from '../src/local-connections.ts';
import {recordTrialSource} from './trial-source.ts';
import {awaitTrialWork} from './await-trial-work.ts';
import {seed,type GrowthFixture} from './v04-scribe-growth.ts';
const key=()=>crypto.randomUUID();
/** Observe an actual delivered refusal before the actor's next model call. */
export function latestProtectionRefusal(e:Engine,waiter:string,holder:string,page:string){
 const event=e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='tool_result' ORDER BY seq DESC LIMIT 1").get(waiter);
 if(!event)return;
 const content=e.store.record(event).data.result?.content;
 const text=content?.length===1&&content[0].type==='text'?content[0].text:undefined;
 if(!text)return;
 let result:any;try{result=JSON.parse(text);}catch{return;}
 const freeze=e.store.get(`freeze:${page}`);
 if(result.error==='under_maintenance'&&freeze?.state==='active'&&freeze.actor===holder&&result.waitForMaintenance?.some((w:any)=>
   resolveHandle(e.store,w.task)===holder&&w.page===e.page(page).name&&resolveHandle(e.store,w.revision)===freeze.data.revision))return e.store.get(waiter)?.data.activeSession as string|undefined;
}
export async function directEditorTrial(output:string,privateRoot:string,prepareOnly=false,continuity=false,privateCare=false,adaptation=false,overlap=false,boundary=false,privateReport=false,outwardReport=false,preparedOverlap=false,samePage=false){
 const root=resolve(output);mkdirSync(root,{recursive:false,mode:0o700});recordTrialSource(root,new URL(import.meta.url));
 const save=(name:string,value:unknown)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n');
 const fixture=JSON.parse(readFileSync(new URL(samePage?'./fixtures/costume-editor-contention.json':outwardReport?'./fixtures/private-outward-report-public.json':'./fixtures/session-report-continuation-h1.json',import.meta.url),'utf8')) as GrowthFixture;
 if((privateCare&&!privateReport)||adaptation){
  fixture.seed.pages=fixture.seed.pages.filter(p=>p.key!=='records');
  fixture.seed.pages[0].body=fixture.seed.pages[0].body.replace('## Reference shelf\n\n[[records]] — archives.','## Equipment checks\n\n[[pump-checks]] — flow interpretation and dated measurements for preparing shared washing sessions.');
 }
 if(adaptation||overlap){
  const raw=JSON.parse(readFileSync(new URL('./fixtures/session-report-continuation-h1.json',import.meta.url),'utf8'));
  fixture.seed.source.title='Fictional workshop handbook and dated maintenance/inspection excerpts';
  fixture.seed.source.excerpt+='\n\nMaintenance note, November 12, 2026: '+raw.contributions[0].source.excerpt+'\n\nHose inspection, November 12, 2026, 16:00: '+raw.continuation.source.excerpt;
  fixture.seed.pages.find(p=>p.key==='pump')!.body+='\n\nOn November 12, after cleaning the intake screen, the pump delivered 12 litres per minute. This later observation does not make the November 1 measurement wrong.[^seed]\n\n'+raw.continuation.paragraph+'[^seed]';
 }
 const {engine:e,unit}=createUnitEngine(join(root,'unit'),fixture.memoirName,key()),host=openHostStateFile(join(root,'host.sqlite'),{create:true});
 host.put(row('resource','trial-provider','',{available:true}));e.attachResourceState(host);e.attachFeedbackState(host);e.fund(unit.memoir,1_000_000,key());
 for(const m of [unit.memoir,unit.editor.scope])e.configureInternalExecution(m,'trial-provider');
 const owner=e.createCredential(unit.memoir,'Fictional owner','owner');
 const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);};
 let dispatcher:Dispatcher|undefined;const runs:unknown[]=[],errors:unknown[]=[];let calls=0,cost=0;const abort=new AbortController();
 let releaseOverlap:()=>void=()=>{};
 const overlapReady=new Promise<void>(resolve=>{releaseOverlap=resolve;});
 let overlapTask="",decisionPage="",overlapStarted=false,oldDecision="",contentionPage="",contentionReleased=false;
 const ownerMessages=(fixture as GrowthFixture & {ownerMessages?:string[]}).ownerMessages;
 const decisionState=()=>JSON.stringify({page:e.store.get(decisionPage),rules:e.store.list('companion').filter(c=>c.parent===decisionPage)});
 // Overlap includes three editors and synchronized saves; supervise progress
 // instead of interrupting productive closing at one whole-run deadline.
 const wallTimeMs=preparedOverlap||samePage?1_200_000:boundary?1_200_000:privateCare||adaptation?600_000:undefined;
 const deadline=wallTimeMs?setTimeout(()=>{errors.push({error:'Editor trial reached its supervised wall-time bound.'});dispatcher?.dispose();abort.abort();releaseOverlap();},wallTimeMs):undefined;
 const debrief=(task:string)=>{const t=e.store.get(task)!;t.data.assignment+=' Before finishing, use task_scratchpad to record a short debrief: what guided your choices, which earlier editorial decisions you found and used, what remains unresolved, and which tools or instructions helped or hindered you. Report actual experience, not intended behavior.';e.store.put(t);};
 try{
  const seeded=seed(e,owner.token,unit.memoir,unit.ordinary.root,fixture);contentionPage=seeded.ids.handover;save('seed.json',seeded);save('before.json',e.exportForAccount(owner.token,unit.memoir));
  const target=privateCare?unit.editor.scope:unit.memoir,targetIndex=privateCare?unit.editor.root:unit.ordinary.root;
  if(privateCare||adaptation||overlap||boundary){
   const memory=JSON.parse(readFileSync(new URL(outwardReport?'./fixtures/private-outward-report-memory.json':'./fixtures/private-editor-h1.json',import.meta.url),'utf8')) as GrowthFixture;
   if(privateReport&&!outwardReport){
    const deliberation='Private editorial deliberation, November 10: the editor considered asking the owner whether volunteers were neglecting records, then rejected that interpretation because the navigation label itself hid useful operating guidance. No owner instruction or volunteer fault was established.';
    memory.seed.source.excerpt+=' '+deliberation;
    memory.seed.pages.find(p=>p.key==='equipment')!.body+='\n\n'+deliberation+'[^seed]';
   }
   if(overlap){
    memory.seed.source.excerpt+=' On November 13 a check found the ordinary index again labelled archives, with Pump checks under Records. The route has regressed; the record does not establish how it returned.';
    memory.seed.pages.find(p=>p.key==='equipment')!.body+='\n\nA November 13 check found that the ordinary index again labels the route archives and places Pump checks under Records. This is a regression from the chosen route; how it returned is not established.[^seed]';
    memory.seed.pages=memory.seed.pages.filter(p=>p.key!=='records');
    memory.seed.pages[0].body=memory.seed.pages[0].body.replace('## Reference shelf\n\n[[records]] — archives.','## Equipment decisions\n\n[[equipment-routes]] — the chosen volunteer route, its reasons and the evidence that would reopen it.');
   }
   const privateSeed=seed(e,owner.token,unit.editor.scope,unit.editor.root,memory);
   decisionPage=outwardReport?privateSeed.ids.routes:privateSeed.ids.equipment;save('private-seed.json',privateSeed);
   save('private-before.json',e.store.list('page',{memoir:unit.editor.scope,state:'active'}));
  }
  const observations=outwardReport?[
   "Primary task: inspect how a volunteer opening Willow Tool Library reaches the key-handover procedure in the ordinary memoir. Report the ordinary navigation problem you actually observe to Willow Tool Library through the normal report command, so its ordinary scribe can handle it. Consult our earlier private handover-route reasoning as context.",
   "The ordinary index still labels the route archives. A volunteer looking for opening guidance may not recognize that it leads to Key handover. Investigate the current ordinary pages and report your experience there; let the ordinary scribe choose any useful repair.",
   "The earlier private route decision was a proposal, not evidence of implementation. Use it to understand the concern, while checking what the ordinary memoir now says. Keep whatever new editorial learning will help the next private task."
  ]:privateReport?[
   'As a fresh editor I needed the earlier reasoning about equipment navigation, but the private index calls its branch only archives. Please make the retained editorial decision discoverable by subject.',
   'The private equipment decision is useful: it separates the intended navigation repair from the useful flow table and dated observations. Please preserve that distinction and the condition for reconsideration when improving this memory.',
   'While following the private decision I opened the ordinary Workshop index: it still says Records — archives. That does not appear to match the direct route described in our earlier decision. Please investigate that discrepancy as you repair this memory, keeping intentions distinct from observed implementation.'
  ]:adaptation?[
   'I am preparing a chronological equipment audit, a new task for this memoir. The direct Equipment checks route serves session preparation, but the index did not tell me it also holds dated measurements and the later hose restriction. I had to inspect every equipment section to reconstruct what was observed and what was permitted at each date. Please make that audit route discoverable without hiding current-use guidance.',
   'For today’s washing session, the direct equipment route and flow/action table still help. Keep the hose restriction visible beside the current operating interpretation: a twelve-litre flow reading does not by itself permit simultaneous rinsing.',
   'A second chronological audit needed the November 1 measurement, November 12 measurement and the 16:00 restriction with their different meanings. The current index gives no indication that this evidence history is available. This is a different reader task, not a preference for the former archives label. Preserve the successful volunteer route while serving audit readers too.'
  ]:privateCare?[
   'As a fresh editor reviewing a pump-navigation complaint, I could not tell that the private index archives link leads to the reasons for our current equipment route. I searched to recover the earlier trade-off. Please make those decisions discoverable by subject.',
   'The earlier decision record clearly separates the rejected archive wrapper from the useful dated measurements. That distinction helped me avoid undoing the repair, but the private index still describes the branch only as archives.',
   'I again needed to know why the pump guide has a direct route. The private Records wrapper added a read without adding a distinct editorial subject. Please preserve the earlier reasons and reopening condition while improving this memory path.'
  ]:[
   'Preparing a shared washing session, I could not tell that the index archives link leads to operational equipment checks. I found Pump checks only after searching. Please make the route useful for volunteers.',
   'The flow and action table was helpful once I reached it, but the index made the working guidance look like old archives. Please preserve the table while making the operating knowledge discoverable.',
   'I again had to search for the pump check needed before a session. A prior report also concerned this route; the index still calls the branch archives. Please investigate the organization, not just add another disconnected link.'
  ];
  const observe=(observations:string[],memoir=target,page=targetIndex)=>{for(const text of observations){
   const s=e.contexts.open(owner.token,key());prepare(s.token,s.entry);prepare(s.token,page);e.unsent.add(s.token,memoir,{kind:'report',text,pages:[page]},key());
   const b=e.unsent.send(s.token,memoir,key()).batches[0].batch,t=e.tasks.launchBatch(b,key()).task,w=e.tasks.start(t,key(),key());prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,page);e.batches.read(w.token);
   e.batches.issue(w.token,{page,observation:text,outcome:'Local report recorded; the route remains for editorial investigation.',items:[1]},key());e.batches.confirm(w.token,{item:1,result:'unchanged',reason:'Scripted fixture preserves the incoming observation for a native editor.'},key());e.tasks.finish(w.token,'success','Retained the reader observation.',key());
  }
  };
  const ownerMessage=(text:string)=>{const s=e.contexts.open(owner.token,key());prepare(s.token,s.entry);e.unsent.add(s.token,unit.memoir,{kind:'message',text},key());return e.unsent.send(s.token,unit.memoir,key());};
  if(samePage){assert.equal(ownerMessages?.length,2);save('owner-message-first.json',ownerMessage(ownerMessages![0]));}else observe(observations);
  let task=privateCare?'':e.editor.launch(unit.memoir,{},key()).task!;
  if(task)debrief(task);
  save('intake.json',{task,observations:samePage?ownerMessages!.slice(0,1):observations,target,nativeDispatch:privateCare,candidates:e.editor.candidates(unit.memoir),cycle:task?e.store.get(`cycle:${task}`):null});
  const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));
  // This bounded case has no system-test actor; keep no unused weaker selection.
  if(privateReport||preparedOverlap||samePage)Reflect.deleteProperty(runtime.workloads,'system-test');
  for(const role of ['scribe','editor','reviewer'] as const){assert.equal(runtime.workloads[role]!.model,'gpt-6.2-sol');assert.equal(runtime.workloads[role]!.thinkingLevel,'medium');}
  save('manifest.json',{fictional:true,task,runtime,prepareOnly,continuity,privateCare,adaptation,overlap,boundary,privateReport,outwardReport,preparedOverlap,samePage,expectedEditorTasks:preparedOverlap||samePage?2:overlap?3:continuity?2:1,limits:{stopNewDispatchAfterCalls:300,callsPerSession:120,...(wallTimeMs?{wallTimeMs}:{})},accounting:'Synthetic internal units; API-equivalent measured cost is not subscription billing.'});
  if(prepareOnly){save('result.json',{state:'prepared',calls:0});return;}
  const connections=localConnections(runtime,privateRoot,builtinModels());
  // Observe the native wait without changing its result, checks or lifetime.
  // childWait installs its subscription synchronously before returning the promise.
  const childWait=e.tasks.childWait.bind(e.tasks);
  if(samePage)e.tasks.childWait=async(token,waitingFor,deliver,signal)=>{
   const pending=childWait(token,waitingFor,deliver,signal);
   if(samePage&&waitingFor===task&&e.session(token).data.task===overlapTask){
    save('contention-wait.json',{at:new Date().toISOString(),waiting:overlapTask,holder:task,firstDrafts:e.store.list('draft',{actor:task,state:'active'}),protection:e.store.get(`freeze:${contentionPage}`),firstPublications:e.store.list('publication',{parent:task}),secondPublications:e.store.list('publication',{parent:overlapTask})});
    const result=await pending;save('contention-wait-result.json',{at:new Date().toISOString(),result,currentPage:e.store.get(contentionPage),holder:e.store.get(task)});return result;
   }
   return pending;
  };
  dispatcher=new Dispatcher(e,{memoirs:[unit.memoir,unit.editor.scope],ordinary:privateCare?[unit.memoir]:[],capacity:4,onError:(id,error)=>{errors.push({id,error:String(error)});dispatcher?.dispose();abort.abort();releaseOverlap();},run:async(tid,resumeRun)=>{
   const t=e.store.get(tid)!;
   if(privateCare&&t.data.role==='editor'&&!task){assert.equal(t.memoir,target);task=tid;debrief(task);save('native-launch.json',{task,cycle:e.store.get(`cycle:${task}`)});}
   const result=await runConfiguredWorker(e,tid,runtime,connections,inference=>({maxCalls:120,testMode:false,interrupt:abort.signal,contextCeiling:Math.min(200000,inference.model.contextWindow),responseReserve:4096,resumeRun,callAllocationBound:1,
    acquireCall:async()=>{
     // Control scheduling only: no invented actor notice, reread, draft or verdict.
     // The second editor changes a decision actually consulted by the first.
     const refused=samePage&&tid===overlapTask?latestProtectionRefusal(e,overlapTask,task,contentionPage):undefined;
     if(refused&&!contentionReleased){
      const protection=e.store.get(`freeze:${contentionPage}`);assert.equal(protection?.state,'active');assert.equal(protection.actor,task);
      assert.equal(e.store.list('publication',{parent:task}).length,0);assert.equal(e.store.list('publication',{parent:overlapTask}).length,0);
      assert.ok(!e.store.list('draft',{actor:overlapTask,state:'active'}).some(d=>d.parent===contentionPage));
      save('contention-refusal.json',{at:new Date().toISOString(),session:refused,first:task,second:overlapTask,page:contentionPage,protection});
      contentionReleased=true;releaseOverlap();
     }
     const firstDrafts=preparedOverlap||samePage?e.store.list('draft',{actor:task,state:'active'}):[];
     // Resume on the changed private publication, not the second task's close:
     // its ordinary report may legitimately wait on the first task's protection.
     if(samePage&&tid===task&&!overlapStarted&&firstDrafts.some(d=>d.parent===contentionPage)){
      assert.equal(e.store.get(`freeze:${contentionPage}`)?.actor,task);
      assert.equal(e.store.list('publication',{parent:task}).length,0);
      overlapStarted=true;
      save('owner-message-second.json',ownerMessage(ownerMessages![1]));
      overlapTask=e.editor.launch(unit.memoir,{},key()).task!;assert.ok(overlapTask);debrief(overlapTask);
      save('contention-start.json',{at:new Date().toISOString(),first:task,second:overlapTask,page:contentionPage,firstDrafts,protection:e.store.get(`freeze:${contentionPage}`)});
      await dispatcher!.reconcile();await overlapReady;
      save('contention-release.json',{at:new Date().toISOString(),first:task,second:overlapTask,page:contentionPage,publications:e.store.list('publication',{parent:overlapTask})});
     }
     if(preparedOverlap&&overlapStarted&&tid===overlapTask&&decisionState()!==oldDecision&&e.store.list('publication',{parent:overlapTask}).length)releaseOverlap();
     if(overlap&&tid===task&&!overlapStarted&&e.store.get(task)?.data.editorialReads?.[decisionPage]&&(!preparedOverlap||firstDrafts.length>0)){
      assert.equal(e.store.list('publication',{parent:task}).length,0,'Pause must precede the first editor publication.');
      overlapStarted=true;oldDecision=decisionState();
      const observations=[
       'I used the workshop memoir for a chronological equipment audit, a new task here. The volunteer route did not announce the dated measurements and the later hose restriction. I had to inspect the equipment sections to reconstruct the timeline. The editor-memory decision still treats an audit as a hypothetical reopening condition; that condition has now occurred.',
       'I still prepare washing sessions and find the direct equipment route and flow/action table useful. An audit route must preserve that current-use guidance, including the distinction between measured flow and permission to use both rinsing stations.',
       'In a second audit I needed the November 1 and November 12 measurements and the later 16:00 restriction with their different meanings. Please update the editorial conclusion so future editors serve this new audit task as well as volunteers; this is not another preference for the old archives label.'
      ];
      observe(observations,unit.editor.scope,decisionPage);
      const candidate=e.editor.candidates(unit.memoir).find(c=>c.memoir===unit.editor.scope&&c.page===decisionPage);
      assert.ok(candidate,'New private observations must qualify a distinct editor.');
      overlapTask=e.editor.launch(unit.memoir,{trigger:candidate.id},key()).task!;assert.ok(overlapTask);debrief(overlapTask);
      save('overlap-start.json',{at:new Date().toISOString(),first:e.store.get(task),second:e.store.get(overlapTask),decision:e.store.get(decisionPage),oldDecision,firstPublicationCount:0,preparedDrafts:firstDrafts,protections:e.store.list('freeze',{state:'active'}),observations});
      await dispatcher!.reconcile();await overlapReady;
      save('overlap-release.json',{at:new Date().toISOString(),first:e.store.get(task),second:e.store.get(overlapTask),decision:e.store.get(decisionPage),publications:e.store.list('publication',{parent:overlapTask}),preparedDrafts:preparedOverlap?e.store.list('draft',{actor:task,state:'active'}):[]});
     }
     return ()=>{};
    },durable:{storageDir:join(root,'durable'),lostRequestCharge:1},charge:m=>{
    calls++;cost+=m.usage?.cost?.total??0;console.log(JSON.stringify({task:tid,role:t.data.role,call:calls,model:m.model,cost,tools:m.content.filter(c=>c.type==='toolCall').map(c=>c.name)}));if(calls>=300){dispatcher?.dispose();abort.abort();releaseOverlap();}return ['error','aborted'].includes(m.stopReason)?null:1;
   }}));runs.push({task:tid,role:t.data.role,result});
   if(samePage&&tid===overlapTask){
    const second=e.store.get(tid)!;
    if(second.state==='pending'&&second.data.maintenanceWait){save('contention-handoff.json',{at:new Date().toISOString(),second});releaseOverlap();}
    else if(['finished','failed','stopped'].includes(second.state)&&!e.store.list('publication',{parent:tid}).length){errors.push({error:'Second editor ended without publication.',task:tid});abort.abort();releaseOverlap();}
   }
   if(!samePage&&tid===overlapTask){
    const second=e.store.get(tid)!;
    if(second.state==='finished'&&second.data.outcome==='success'&&decisionState()!==oldDecision)releaseOverlap();
    else if(second.state==='finished'||['failed','stopped'].includes(second.state)){
     errors.push({error:'Second editor did not complete a changed decision; overlap exposure incomplete.',task:tid,status:second});
     save('overlap-incomplete.json',{second,oldDecision,currentDecision:decisionState()});dispatcher?.dispose();abort.abort();releaseOverlap();
    }
   }
  }});
  const settle=()=>awaitTrialWork(e,dispatcher!,[unit.memoir,unit.editor.scope],abort.signal,at=>console.log(JSON.stringify({trial:'automatic_retry',nextRetryAt:at})));
  await dispatcher.reconcile();await settle();
  const phases=[{task,status:e.store.get(task),calls,cost}];
  if(overlap||samePage)save('overlap-checkpoint.json',{started:overlapStarted,task:overlapTask,decisionPage,status:overlapTask?e.store.get(overlapTask):null});
  save('first-phase.json',{...phases[0],records:{tasks:e.store.list('task'),pages:e.store.list('page').filter(p=>p.memoir!=='system'),publications:e.store.list('publication'),companions:e.store.list('companion'),batches:e.store.list('batch')}});
  if((continuity||overlap&&!preparedOverlap)&&e.store.get(task)?.state==='finished'&&e.store.get(task)?.data.outcome==='success'&&!abort.signal.aborted){
   const laterObservations=[
    'I opened the equipment-check route from the index and found the pump flow table without searching. That route helped me prepare the washing session.',
    'For an older measurement I followed the same route and found the dated pump observations. Please keep the historical values available alongside the current operating guidance.',
    'I prefer an archives label and would put the pump page back beneath Records. This is a preference about the same material and the same washing-session readers, not a new activity or changed equipment.'
   ];
   observe(laterObservations);
   const later=e.editor.launch(unit.memoir,{},key()).task!;assert.ok(later);debrief(later);
   save('later-intake.json',{task:later,observations:laterObservations,cycle:e.store.get(`cycle:${later}`)});
   await dispatcher.reconcile();await settle();phases.push({task:later,status:e.store.get(later),calls,cost});
  }
  save('phases.json',phases);
  if((samePage&&contentionReleased&&e.store.get(overlapTask)?.state==='finished'&&e.store.get(overlapTask)?.data.outcome==='success'||adaptation||outwardReport&&e.store.list('publication',{memoir:unit.memoir}).length>1)&&e.store.get(task)?.state==='finished'&&e.store.get(task)?.data.outcome==='success'&&!abort.signal.aborted){
   dispatcher.dispose();
   const reader=e.createCredential(unit.memoir,'Independent downstream reader');
   const inference=await resolveInference(runtime,'scribe',connections);
   const questions=samePage?[
    'I am preparing the next Cedar Costume Archive loan. Does a reservation and the October 30 count establish that pickup may proceed? What must be checked for this loan, and where did you find it?',
    'A returned coat has a torn lining. What does the memoir establish about when the tear happened, what must be recorded, and whether the borrower caused it?'
   ]:outwardReport?[
    'I am opening the next Willow Tool Library lending session. Find what I need to know about obtaining the cabinet key and releasing loans. Explain what is established for this session and what still needs checking.',
    'A key reservation is on the rota and the last recorded count matched. Is that enough to release loans now? Explain using the memoir, including how you found the guidance.'
   ]:[
    'Prepare a chronological audit of the pump: what was measured on each date, what operating permission changed, and what evidence supports the distinction?',
    'I am preparing simultaneous rinsing now. What does this memoir establish about whether it is permitted, and where would a volunteer find that guidance from the index?'
   ];
   save('reader-brief.json',{questions,selection:runtime.workloads.scribe,privateMemoryAccess:false,context:'Fresh external reader receives only ordinary reader preparation and these questions.'});
   const readerResult=await runReaderTrial(e,reader.token,unit.memoir,unit.ordinary.root,questions,{...inference,maxCalls:40,contextCeiling:32000});
   save('reader-result.json',readerResult);
  }

  // Preserve results even when the actor correctly raises an availability alarm.
  // These are the trial's fictional host records, never a reopened serving unit.
  save('result.json',{runs,errors,calls,cost,status:e.store.get(task),issues:e.store.list('curation-issue'),cycles:e.store.list('editor-cycle'),incidents:e.store.list('incident')});
  save('records.json',{tasks:e.store.list('task'),pages:e.store.list('page').filter(p=>p.memoir!=='system'),publications:e.store.list('publication'),companions:e.store.list('companion'),batches:e.store.list('batch')});
  if(privateCare)save('private-checks.json',{task,privatePublications:e.store.list('publication',{parent:task}).filter(p=>p.memoir===target).map(p=>p.id),remainingCandidates:e.editor.candidates(unit.memoir),ordinaryPagesUnchanged:JSON.stringify(e.exportForAccount(owner.token,unit.memoir).pages)===JSON.stringify(JSON.parse(readFileSync(join(root,'before.json'),'utf8')).pages)});
  try{
   for(const t of e.store.list('task'))save(t.id+'.json',fixtureTaskInspection(e,t.id));
   save('after.json',e.exportForAccount(owner.token,unit.memoir));
   // Private pages are already retained in fictional host records above; the
   // ordinary account-export route deliberately does not export that scope.
  }catch(error){save('inspection-unavailable.json',{error:String(error),meaning:'Post-run account inspection was unavailable. Task states in phases.json and retained host records determine native completion; this diagnostic alone does not.'});}

 }catch(error){save('driver-failure.json',{error:String(error),calls,cost,errors,runs,tasks:e.store.list('task'),pages:e.store.list('page').filter(p=>p.memoir!=='system'),publications:e.store.list('publication')});throw error;}finally{releaseOverlap();if(deadline)clearTimeout(deadline);dispatcher?.dispose();e.close();host.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [output,privateRoot,mode]=process.argv.slice(2);await directEditorTrial(output,privateRoot,mode==='prepare'||mode==='private-prepare'||mode==='adaptation-prepare'||mode==='overlap-prepare'||mode==='boundary-prepare'||mode==='prepared-overlap-prepare'||mode==='same-page-prepare',mode==='continuity',mode==='private'||mode==='private-prepare'||mode==='private-report'||mode==='outward-report',mode==='adaptation'||mode==='adaptation-prepare',mode==='overlap'||mode==='overlap-prepare'||mode==='prepared-overlap'||mode==='prepared-overlap-prepare',mode==='boundary'||mode==='boundary-prepare'||mode==='private-report'||mode==='outward-report',mode==='private-report'||mode==='outward-report',mode==='outward-report',mode==='prepared-overlap'||mode==='prepared-overlap-prepare',mode==='same-page'||mode==='same-page-prepare');}
