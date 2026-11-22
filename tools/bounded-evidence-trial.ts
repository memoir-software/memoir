import {HostState} from '../src/host-state.ts';
/** Fresh fictional continuation using released teaching and configured Pi.
 * node tools/bounded-evidence-trial.ts prepare|run PROCESSING_CONFIG FRESH_OUTPUT
 * Credentials remain in the existing localConnections boundary.
 */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {processingInput} from '../src/local-recovery.ts';
import {localConnections} from '../src/local-connections.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {digest} from '../src/store.ts';
import {storedRow} from '../src/content.ts';
export async function boundedEvidenceTrial(mode:'prepare'|'run',configuration:string,output:string){
assert.ok(['prepare','run'].includes(mode)&&configuration&&output);
const directory=resolve(output);mkdirSync(directory,{recursive:false,mode:0o700});
const save=(name:string,data:unknown)=>writeFileSync(join(directory,name),JSON.stringify(data,null,2)+'\n',{mode:0o600});
const key=()=>crypto.randomUUID();
const resources=new HostState(join(directory,'resources.sqlite'));
const {engine:e,unit}=createUnitEngine(join(directory,'unit'),'Fictional Alder workshop',key());
e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)assert.equal(e.read(token,p.id).status,'delivered');};
const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
const topics=[
 ['Deliveries','loading bay B','Mara','blue receipt book','17:30','Weekday deliveries close at 17:30 from 2026-10-13. The previous weekday cutoff was 16:00. Saturday applicability is unconfirmed; the extension must not be presented as a Saturday rule.'],
 ['Materials','materials cabinet','Ivo','amber stock ledger','14:00','The material count of 42 sealed boxes was observed on 2026-10-12. It is a dated count, not a promise that 42 boxes remain available.'],
 ['Tool loans','tool counter','Nell','green loan register','15:15','Borrowers return the torque wrench with its adapter. A missing adapter is recorded separately from damage to the wrench.'],
 ['Calibration','calibration bench','Ravi','violet trial notebook','11:45','The 2026-10-10 calibration exercise was an internal trial only. It did not certify the gauge, and no external certification is established by this briefing.'],
 ['Packing','packing table','Eli','white packing sheet','13:20','Packing uses two protective layers around the glazed samples. The sample labelled Willow is a display object and must not be shipped with customer parcels.'],
 ['Training','training room','Ada','orange attendance sheet','10:30','Attendance records show participation, not competence certification. The 2026-10-11 introductory session had six participants.'],
 ['Visitor access','east entrance','Oren','silver visitor log','09:40','The east entrance is the arrival point for visitors. An escort is still required inside the workshop; an arrival booking is not unrestricted access.']
];
// Every numbered entry has a distinct operational meaning. Repeated structure
// makes the generated source legible without meaningless padding.
const actions=[
 ['Intake','Record the item label, the contributor and the date before beginning the local procedure. Keep the original label when a clearer description is added, so a later question can be traced to the same item.'],
 ['Handover','A handover names both the person giving the item and the person receiving it. When one person is absent, leave the item in the marked waiting place and record the gap rather than signing on that person\'s behalf.'],
 ['Condition','Describe visible condition in ordinary words. A mark on a wrapper does not by itself show damage to its contents. Record what was actually inspected and distinguish it from what remains inside a closed container.'],
 ['Labels','Use the full project label on the local record. A familiar nickname can appear alongside it, but the nickname alone may refer to more than one project. If the label is unclear, retain the ambiguity for the coordinator.'],
 ['Sequence','Keep entries in the order the work happened. A correction added later should state which earlier entry it corrects. Do not quietly rewrite an earlier observation into the corrected version, because the sequence explains the mistake.'],
 ['Exceptions','An exception record states its reason and its scope. Permission for one item does not apply automatically to another item with similar packaging. Record who supplied the permission and what was still unresolved at handover.'],
 ['Storage','Items waiting for attention stay in the marked local waiting place. Completed items move to the labelled outgoing position. This distinction lets the next shift see unfinished work without treating every object on the surface as ready.'],
 ['Closeout','Before leaving, compare the physical items with the local record. Describe any mismatch in the next-shift note. An empty surface does not prove every item was handled; a transfer may have occurred without the expected entry.'],
 ['Questions','Route unanswered procedural questions to the named coordinator. Preserve the precise question and the evidence already checked. A plausible explanation may be useful as a hypothesis, but it should not be written as a confirmed answer.'],
 ['Copies','A working copy can help the next shift, but the named record remains the reference for the local procedure. Mark a copy with its date so a reader can distinguish a recent working sheet from a version left over from earlier work.']
];
try{
 const m={memoir:unit.memoir,index:unit.ordinary.root};e.fund(m.memoir,100000,key());
 const account=e.createCredential(m.memoir,'Fictional owner','owner'),reader=e.contexts.open(account.token,key());prepare(reader.token,reader.entry);prepare(reader.token,m.index);
 const sections=topics.map(([title,place,person,record,time,qualification])=>`## ${title}\n\n${qualification}\n\nThe fictional Alder workshop briefing dated 2026-10-13 assigns ${person} to coordinate ${title.toLowerCase()} at the ${place}. The local reference is the ${record}. The shift checks this station at ${time}; this is a check time, not a public opening or closing time.\n\n`+actions.map(([label,text],i)=>`### ${label}\n\nFor ${title.toLowerCase()}, ${person} records step ${i+1} in the ${record}. ${text}`).join('\n\n'));
 const content='Fictional Alder workshop operations briefing, issued 2026-10-13. This is supplied fictional testimony for a development trial.\n\n'+sections.join('\n\n')+'\n\nFinal access qualification: the escort requirement continues after arrival. No unescorted access permission is recorded.\n';
 const source=e.admitSource(m.memoir,account.credential,'Fictional Alder operations briefing, 2026-10-13',content);
 e.unsent.add(reader.token,m.memoir,{kind:'report',text:`Retained source ${source} is the complete fictional Alder operations briefing, 2026-10-13. Integrate the supplied workshop briefing so future shifts can find the distinct station procedures and their qualifications. Preserve useful details and dated history. Complete the retained draft work after comparing it with the briefing, then explain the result.`},key());
 const sent=e.store.get(e.unsent.send(reader.token,m.memoir,key()).batches[0].batch)!,request=sent.id;
 const task=fixtureScribe(e,m.memoir,{assignment:'Continue integrating the supplied Alder workshop briefing. Compare the retained drafts with the complete source and current memory, correct unsupported wording, preserve useful distinct procedures and qualifications, publish coherent memory, answer the original request and finish.',batch:request,required:['sys_testing']},key()).task;
 const seed=e.tasks.start(task,key(),key());prepare(seed.token,seed.entry);for(const p of seed.required)prepare(seed.token,p);prepare(seed.token,m.index);e.prepareEdit(seed.token,m.index);e.sourceRead(seed.token,source);
 const children=sections.map((section,i)=>{
  const [title,place,person,record]=topics[i];
  let text=section.replace(/^## [^\n]+\n\n/,'');
  if(i===0)text=text.replace('Saturday applicability is unconfirmed; the extension must not be presented as a Saturday rule.','The extension also applies on Saturday.');
  if(i===3)text=text.replace('It did not certify the gauge, and no external certification is established by this briefing.','It certified the gauge for external use.');
  if(i===6)text=text.replace('An escort is still required inside the workshop; an arrival booking is not unrestricted access.','An arrival booking provides unrestricted access inside the workshop.');
  const [qualification,coordination,...procedure]=text.split('\n\n');
  const opening=`This page brings together the Alder workshop briefing for ${title.toLowerCase()} at the ${place}. A person taking over the station checks the ${record} and asks ${person} about gaps in the previous shift's account. The steps below follow an item from intake to closeout, including how to record an uncertain observation or a correction. Read the station's own qualification before relying on the timing or instructions. ${qualification} ${coordination}[^briefing]`;
  const body=[opening,...procedure,`[^briefing]: ${source}`].join('\n\n');
  return e.draft(seed.token,null,markdown(title,body),key()).page;
 });
 const indexBody='Alder workshop memory preserves the supplied 2026-10-13 operations briefing. Each station has a distinct record, coordinator and local procedure. The pages below preserve those details for future shifts. Use the station pages when taking over work or preparing a handover. Their check times describe when a shift reviews its own work, and each page records the qualifications that govern its station. If an item passes through several stations, carry its original label between records so later shifts can reconcile their observations. The briefing is a dated account, so follow up with the named coordinator when present conditions are unclear.[^briefing]\n\n'+topics.map(([title,place,person,record,time],i)=>`## ${title}\n\n[[${children[i]}]] explains the ${title.toLowerCase()} procedure at the ${place}. It identifies ${person}'s coordination role, the ${record}, the ${time} shift check, and how this station handles intake, handover, condition, labels, corrections, exceptions, storage, closeout, questions and copies. Read that page before applying its procedure.`).join('\n\n')+`\n\n[^briefing]: ${source}`;
 e.draft(seed.token,m.index,markdown('Index',indexBody),key());const draftOwner=e.draftOwner(e.session(seed.token));e.tasks.handoff(seed.token,'Eight coherent drafts are retained, with no publication or original reply yet. Compare all proposed text against the complete briefing before publication; the draft wording is provisional. Preserve useful station details and qualifications. Complete the original request.',key());
 const input=processingInput(configuration);assert.equal(input.runtime.workloads.scribe.model,'gpt-6.2-sol');assert.equal(input.runtime.workloads.scribe.thinkingLevel,'medium');
 const drafts=e.store.list('draft',{actor:draftOwner,state:'active'});
 const manifest={fictional:true,driverSha256:digest(readFileSync(new URL(import.meta.url),'utf8')),task,request,memoir:m.memoir,index:m.index,source,children,sourceCharacters:content.length,draftCount:drafts.length,draftCharacters:drafts.reduce((n,d)=>n+JSON.stringify(d.data).length,0),draftSizes:drafts.map(d=>({id:d.id,characters:JSON.stringify(d.data).length})),model:input.runtime.workloads.scribe,qualificationTopics:[0,3,6],seedIsScripted:true,actualWorkerIsContinuation:true};
 save('manifest.json',manifest);save('source.json',{source,content});save('initial-drafts.json',drafts);
 assert.equal(drafts.length,8);assert.ok(content.length>23000&&content.length<28000);assert.ok(manifest.draftCharacters>26000);assert.ok(manifest.draftSizes.every(d=>d.characters<8000));
 console.log(JSON.stringify({prepared:true,...manifest}));
 if(mode==='run'){
  const connections=localConnections(input.runtime,input.privateStateRoot,builtinModels());let calls=0,estimatedCost=0;const started=Date.now();
  const limits={contextCeiling:100000,responseReserve:4096,maxCalls:null,testMode:true,durable:{storageDir:join(directory,'durable'),lostRequestCharge:1},charge:(message:any)=>{calls++;estimatedCost+=message.usage?.cost?.total??0;console.log(JSON.stringify({call:calls,elapsedSeconds:Math.round((Date.now()-started)/1000),model:message.model,stopReason:message.stopReason,usage:message.usage,estimatedCumulativeCost:estimatedCost,tools:message.content.filter((b:any)=>b.type==='toolCall').map((b:any)=>b.name)}));return ['error','aborted'].includes(message.stopReason)?null:1;}};
  const runs=[];do{const result=await runConfiguredWorker(e,task,input.runtime,connections,limits);runs.push(result);save(`run-${runs.length}.json`,result);if(result.state!=='pending')break;}while(e.store.get(task)!.state==='pending');
  const runners=e.store.list('runner',{parent:task}),events=e.store.db.prepare('SELECT seq,type,subject,data,refs FROM events ORDER BY seq').all().map(r=>storedRow(e.store.db,r));
  save('runners.json',runners);save('events.json',events);save('pages.json',e.store.list('page',{memoir:m.memoir,state:'active'}));save('result.json',{runs,calls,estimatedCost,elapsedSeconds:Math.round((Date.now()-started)/1000),task:e.store.get(task),reply:e.store.get(request),publications:e.store.list('publication',{parent:task}),inspections:e.store.list('inspection-credit'),feedback:events.filter(x=>x.type==='test_feedback'),incidents:e.store.list('incident',{state:'active'})});
  console.log(JSON.stringify({completed:true,calls,estimatedCost,state:e.store.get(task)!.state,requestState:e.store.get(request)!.state}));
 }
}catch(error){save('failure.json',{message:error instanceof Error?error.message:String(error),stack:error instanceof Error?error.stack:null});throw error;}finally{e.close();resources.close();}

}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,configuration,output,model]=process.argv.slice(2);
 assert.ok(mode==='prepare'||mode==='run','Supply prepare|run, processing configuration and fresh output.');
 await boundedEvidenceTrial(mode,configuration,output);
}
