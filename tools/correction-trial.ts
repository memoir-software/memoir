import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import {HostState} from '../src/host-state.ts';
import {readFileSync,writeFileSync,mkdirSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference} from '../src/inference.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {digest} from '../src/store.ts';
import {seedPublication,type PublicationInput} from './publication-fixture.ts';
import {fixtureScribe} from './fixture-scribe.ts';

const [stateRoot,input,output,configPath]=process.argv.slice(2);
if(!stateRoot||!input||!output)throw new Error('Supply private state root, frozen fictional trial directory, new output directory and optional configuration.');
const text=readFileSync(join(input,'memory.json'),'utf8'),original=JSON.parse(text) as PublicationInput;
if(original.memoir.name!=='Fictional print workshop')throw new Error('Only the named fictional trial is admitted.');
const directory=resolve(output);mkdirSync(directory,{recursive:false});
const save=(name:string,value:unknown)=>writeFileSync(join(directory,name),JSON.stringify(value,null,2));
writeFileSync(join(directory,'input-memory.json'),text);
for(const part of ['src','instructions','tools'])cpSync(new URL(`../${part}/`,import.meta.url),join(directory,part==='src'?'source':part),{recursive:true});
cpSync(new URL('../package-lock.json',import.meta.url),join(directory,'package-lock.json'));
const runtime=loadRuntimeConfig(configPath??new URL('../runtime.json',import.meta.url));save('runtime.json',runtime);
const resources=new HostState(join(directory,'resources.sqlite'));
const connections=localConnections(runtime,resolve(stateRoot),builtinModels()),{engine:e}=createUnitEngine(join(directory,'unit'),'Fictional correction fixture','found');
e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
try{
 const {m,s,pages,sources}=seedPublication(e,original);
 save('before.json',e.exportMemoir(s.token,m.memoir));
 const clarification='Fictional coordinator clarification, 2026-10-06 at 16:00: The print workshop exhibition on October 20, 2026 will be held at Cedar Gallery. It is not at the Harbour Room. The Harbour Room coordinates deliveries for the exhibition, and its requirement that deliveries end by 17:00 still applies. The venue has not moved: Cedar Gallery was always the booked exhibition venue.';
 e.unsent.source(s.token,m.memoir,{title:'Fictional exhibition coordinator clarification dated 2026-10-06 at 16:00',content:clarification},'clarification');
 e.unsent.add(s.token,m.memoir,{kind:'report',text:'The exhibition page appears to conflict with the coordinator’s clarification. Investigate the venue statement against the retained evidence, repair any supported error, and explain what you found.',pages:['index']},'correction-report');
 const sent=e.store.get(e.unsent.send(s.token,m.memoir,'correction-send').batches[0].batch)!,source={source:sent.data.sources[0]},request={request:sent.id};
 save('clarification.json',{source:source.source,text:clarification});
 const task=fixtureScribe(e,m.memoir,{assignment:'Investigate the assigned exhibition report and carry out justified repairs.',batch:request.request,required:['sys_testing']},'correction-task');
 const limits={maxCalls:32,contextCeiling:32000,testMode:true};const durable={storageDir:join(directory,'durable'),lostRequestCharge:1};
 const questions=['Where and when is the print workshop exhibition, and what delivery deadline applies?', 'What evidence supports that account, and does the memory describe a venue change or a correction?'];
 save('manifest.json',{fixture:'later-evidence-correction-v1',input:resolve(input),inputSha256:digest(text),memoir:m.memoir,index:m.index,task:task.task,request:request.request,clarification:source.source,
  pageIds:Object.fromEntries(pages),sourceIds:Object.fromEntries(sources),scribeLimits:limits,readerLimits:{maxCalls:24,contextCeiling:32000},questions,
  selection:runtime.workloads.scribe,accounting:'Synthetic units, not provider charges',fixtureSeeding:'Exact earlier prose remapped into an isolated instance; original history not restored.',personalMemoryUsed:false});
 console.log(JSON.stringify({stage:'report-start',task:task.task,model:runtime.workloads.scribe.model,...limits}));
 const result=await runConfiguredWorker(e,task.task,runtime,connections,{...limits,durable,charge:message=>['error','aborted'].includes(message.stopReason)?null:1});
 save('scribe-result.json',result);const record=fixtureTaskInspection(e,task.task);save('task.json',record);
 save('scribe-feedback.json',record.events!.filter(event=>event.type==='test_feedback'));
 const after=e.exportMemoir(s.token,m.memoir);save('memory.json',after);
 save('editor-messages.json',e.store.list('message',{memoir:m.memoir}).filter(m=>m.data.kind==='editor-outcome'));
 console.log(JSON.stringify({stage:'report-end',result,outcome:e.tasks.status(task.task),pages:after.pages.map(p=>({title:p.title,markdown:p.markdown}))}));
 if(result.state!=='finished'){process.exitCode=1;}else{
  const reader=e.createCredential(m.memoir,'Fresh correction reader');
  const inference=await resolveInference(runtime,'scribe',connections);
  const answer=await runReaderTrial(e,reader.token,m.memoir,m.index,questions,{maxCalls:24,contextCeiling:32000,...inference});
  save('reader-result.json',answer);save('reader-feedback.json',answer.feedback);
  console.log(JSON.stringify({stage:'reader-end',complete:answer.complete,calls:answer.calls,fault:answer.fault,answers:answer.answers,feedback:answer.feedback}));
  if(!answer.complete)process.exitCode=1;
 }
}catch(error){save('failure.json',{error:String(error)});throw error;}finally{e.close();resources.close();}
