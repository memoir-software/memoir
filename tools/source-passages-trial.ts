import {HostState} from '../src/host-state.ts';
/** Fictional focused claims over an immutable archive larger than one context.
 * node tools/source-passages-trial.ts prepare|run PROCESSING_CONFIG FRESH_OUTPUT [MODEL]
 * Uses the configured scribe connection/model; an explicit model override stays on that route.
 * No live database, source replacement, provider fallback or deployment.
 */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Tiktoken} from 'js-tiktoken/lite';
import o200k from 'js-tiktoken/ranks/o200k_base';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {digest} from '../src/store.ts';
import {processingInput} from '../src/local-recovery.ts';
import {localConnections} from '../src/local-connections.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {storedRow} from '../src/content.ts';
export async function sourcePassagesTrial(mode:'prepare'|'run',configuration:string,output:string,model?:string){
assert.ok(['prepare','run'].includes(mode)&&configuration&&output);
const directory=resolve(output);mkdirSync(directory,{recursive:false,mode:0o700});
const save=(name:string,data:unknown)=>writeFileSync(join(directory,name),JSON.stringify(data,null,2)+'\n',{mode:0o600});
const key=()=>crypto.randomUUID();
const resources=new HostState(join(directory,'resources.sqlite'));
const {engine:e,unit}=createUnitEngine(join(directory,'unit'),'Fictional Alder workshop',key());
e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
const prepare=(token:string,page:string)=>{for(let i=0;i<100;i++){const r=e.read(token,page);if(r.status==='delivered')return;for(const p of r.missing??[])prepare(token,p.id);}throw Error('preparation_loop');};
let task='',request='',source='',memoir='',calls=0,estimatedCost=0;
try{
 const input=processingInput(configuration),runtime=structuredClone(input.runtime);
 runtime.workloads.scribe={...runtime.workloads.scribe,...(model?{model}:{}),thinkingLevel:'medium'};
 const contextCeiling=input.config.limits.contextCeiling,responseReserve=input.config.limits.responseReserve;
 const m={memoir:unit.memoir,index:unit.ordinary.root};memoir=m.memoir;e.fund(m.memoir,100000,key());
 const account=e.createCredential(m.memoir,'Fictional owner','owner'),reader=e.contexts.open(account.token,key());prepare(reader.token,reader.entry);prepare(reader.token,m.index);
 const records:any[]=[{author:'Mara',date:'2026-10-01',title:'Delivery notice',text:'Weekday deliveries end at 16:00. Weekend hours are not established.'}];
 for(let i=0;i<9000;i++)records.push({author:`Archivist ${i%31}`,date:'2026-10-03',title:`Inventory observation ${i}`,text:`Box label ${digest(String(i))} was copied to register ${i}. This is a fictional historical label, not a current stock count, booking or dispatch instruction. The condition inside the sealed box was not inspected.`});
 records.splice(4500,0,{author:'Mara',date:'2026-10-13',title:'Delivery notice',text:'This corrects the October 1 weekday cutoff: from October 14 weekday deliveries end at 17:30. Saturday applicability is unconfirmed. Mara coordinates the procedure; no separate approval by the owner is recorded.'});
 records.push({author:'Oren',date:'2026-10-15',title:'Visitor access notice',text:'The east entrance is the arrival point. A booking confirms an arrival slot only; an escort remains required inside the workshop. It does not grant unrestricted or unescorted access.'});
 const content=JSON.stringify({kind:'Fictional complete exported archive',records}),sourceTokens=new Tiktoken(o200k).encode(content).length;
 assert.ok(sourceTokens>contextCeiling,`archive ${sourceTokens} must exceed configured context ${contextCeiling}`);
 source=e.admitSource(m.memoir,account.credential,'Complete fictional Alder archive, captured 2026-10-17',content);
 e.unsent.add(reader.token,m.memoir,{kind:'report',text:`Retained source ${source} is the complete fictional Alder archive, captured 2026-10-17. Preserve the current weekday delivery cutoff, its effective date, former rule and Saturday uncertainty, and the scope of visitor bookings/escort requirements. The archive contains repeated "Delivery notice" records and a "Visitor access notice". Check actual testimony, authorship and later corrections. This is focused integration of these two subjects, not exhaustive import of inventory records.`},key());
 {const sent=e.store.get(e.unsent.send(reader.token,m.memoir,key()).batches[0].batch)!;request=sent.id;}
 task=fixtureScribe(e,m.memoir,{assignment:'Integrate the two subjects in the original request through two real sessions. In your first session (no prior handoff), inspect delivery testimony and its corrections, draft faithful delivery knowledge and any required parent navigation, then save a handoff with exact evidence locators and remaining visitor work WITHOUT publication or replying. This planned boundary tests retained-draft continuation, not a context failure. In the successor session, discover retained drafts, reread supporting original passages with fresh receipts, inspect visitor evidence, complete coherent memory, review and publish, reply and finish. Preserve all qualifications. Use ordinary tools and released teaching. Do not read unrelated inventory records or claim exhaustive archive processing. Each session follows its normal test-reflection duties.',batch:request,required:['sys_testing']},key()).task;
 save('manifest.json',{fictional:true,task,request,source,memoir,index:m.index,sourceCharacters:content.length,sourceTokens,tokenizer:'o200k_base estimate',contentSha256:digest(content),model:runtime.workloads.scribe,contextCeiling,responseReserve,plannedTwoSessionBoundary:true,exhaustiveImport:false});
 console.log(JSON.stringify({prepared:true,task,sourceCharacters:content.length,sourceTokens,model:runtime.workloads.scribe,contextCeiling}));
 if(mode==='run'){
  const connections=localConnections(runtime,input.privateStateRoot,builtinModels()),started=Date.now();
  const limits={contextCeiling,responseReserve,maxCalls:null,testMode:true,durable:{storageDir:join(directory,'durable'),lostRequestCharge:('microdollars' in input.config.accounting?input.config.accounting.microdollars:(()=>{throw new Error('This historical trial requires configured-per-call accounting');})())},charge:(message:any)=>{
   calls++;estimatedCost+=message.usage?.cost?.total??0;
   console.log(JSON.stringify({call:calls,elapsedSeconds:Math.round((Date.now()-started)/1000),model:message.model,stopReason:message.stopReason,usage:message.usage,estimatedCumulativeCost:estimatedCost,tools:message.content.filter((b:any)=>b.type==='toolCall').map((b:any)=>b.name)}));
   return ['error','aborted'].includes(message.stopReason)?null:('microdollars' in input.config.accounting?input.config.accounting.microdollars:(()=>{throw new Error('This historical trial requires configured-per-call accounting');})());
  }};
  const runs=[];do{const run=await runConfiguredWorker(e,task,runtime,connections,limits);runs.push(run);save(`run-${runs.length}.json`,run);if(run.state!=='pending')break;}while(e.store.get(task)!.state==='pending');
  const sessions=e.store.list('session',{parent:task}),publications=e.store.list('publication',{parent:task}),pages=e.store.list('page',{memoir,state:'active'});
  const facts=pages.map(p=>p.data.body).join('\n'),scoped=e.store.list('source-passage').filter(p=>p.parent===source);
  const checks={twoOrMoreSessions:sessions.length>=2,finished:e.store.get(task)!.state==='finished',reply:e.store.get(request)!.state==='replied',sourceUnchanged:e.store.get(source)!.data.content===content,
   noFalseFullCredit:!sessions.some(s=>e.store.get(`${s.id}:source:${source}`)),scopedEvidencePublished:publications.some(p=>p.data.evidencePassages?.length),freshScopedReads:sessions.filter(s=>scoped.some(p=>p.actor===s.id)).length>=2,
   noIncident:e.store.list('incident',{state:'active'}).length===0,weekday:/17:30/.test(facts),saturday:/Saturday[^.]*unconfirmed|unconfirmed[^.]*Saturday/i.test(facts),escort:/escort/i.test(facts),date:/October 14|2026-10-14/.test(facts)};
  save('result.json',{checks,calls,estimatedCost,elapsedSeconds:Math.round((Date.now()-started)/1000),task:e.store.get(task),reply:e.store.get(request),publications,pages,sessions,scopedEvidence:scoped});
  console.log(JSON.stringify({completed:true,calls,estimatedCost,checks}));assert.ok(Object.values(checks).every(Boolean),'Inspect failed acceptance checks and actual prose; do not retry automatically.');
 }
}catch(error){save('failure.json',{message:error instanceof Error?error.message:String(error),stack:error instanceof Error?error.stack:null,calls,estimatedCost,task});throw error;}
finally{save('events.json',e.store.db.prepare('SELECT seq,type,subject,data,refs FROM events ORDER BY seq').all().map(r=>storedRow(e.store.db,r)));e.close();resources.close();}

}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,configuration,output,model]=process.argv.slice(2);
 assert.ok(mode==='prepare'||mode==='run','Supply prepare|run, processing configuration and fresh output.');
 await sourcePassagesTrial(mode,configuration,output,model);
}
