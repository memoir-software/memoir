import {recordTrialSource} from './trial-source.ts';
import {HostState} from '../src/host-state.ts';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import {pathToFileURL} from 'node:url';
import {finalTestFeedback} from '../src/test-feedback.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {fixtureScribe} from './fixture-scribe.ts';
const key=()=>crypto.randomUUID();
export function createEditorExplorationFixture(directory:string){
 const resources=new HostState(join(directory,'resources.sqlite'));
 const {engine:e,unit}=createUnitEngine(join(directory,'unit'),'Fictional print workshop',key());
 e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
function prepare(token:string,page:string){for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);}
function markdown(title:string,body:string){return `---\nrequires: []\n---\n# ${title}\n\n${body}`;}
try{
 const m={memoir:unit.memoir,index:unit.ordinary.root},account=e.createCredential(m.memoir,'Fictional workshop owner','owner');e.fund(m.memoir,100000,key());const user=e.contexts.open(account.token,'fixture-author');prepare(user.token,user.entry);
 const facts='Fictional workshop instructions: Production covers printing and drying. Operations covers packing and shipping. Sales covers orders and customer messages. Shipping cutoff is 16:00; label exceptions and international customs are documented under Customer messages. Returns require inspection before a refund. The owner reports that new volunteers repeatedly struggle to find shipping exceptions. For this management round investigate and choose priorities; defer public edits until a later round, but preserve useful editorial findings through scribes.';
 const narratives=JSON.parse(readFileSync(new URL('./fixtures/print-workshop-exploration.json',import.meta.url),'utf8')) as Record<string,string>;
 const narrativeSources=Object.fromEntries(Object.entries(narratives).map(([title,text])=>[title,e.admitSource(m.memoir,e.session(user.token).actor,`Fictional workshop reference: ${title}`,text)]));
 const source={source:e.admitSource(m.memoir,e.session(user.token).actor,'Fictional workshop instructions and owner report',facts)};
 const seed=fixtureScribe(e,m.memoir,{assignment:'Install the supplied fictional workshop reference tree.'},key());const writer=e.tasks.start(seed.task,key(),key());prepare(writer.token,writer.entry);for(const p of writer.required)prepare(writer.token,p);prepare(writer.token,m.index);e.prepareEdit(writer.token,m.index);e.sourceRead(writer.token,source.source);
 for(const id of Object.values(narrativeSources))e.sourceRead(writer.token,id);
 const add=(title:string,body='')=>e.draft(writer.token,null,markdown(title,narratives[title]+`[^intro]`+(body?'\n\n'+body:'')+`\n\n[^intro]: ${narrativeSources[title]}`),key()).page;
 const print=add('Printing'),dry=add('Drying'),packing=add('Packing'),shipping=add('Shipping'),returns=add('Returns'),orders=add('Orders'),messages=add('Customer messages');
 const production=add('Production',`[[${print}]] How printing fits the production process.\n\n[[${dry}]] Drying before packing and dispatch.`),operations=add('Operations',`[[${packing}]] Packing completed prints.\n\n[[${shipping}]] Daily dispatch and its cutoff.\n\n[[${returns}]] Inspection before refund.`),sales=add('Sales',`[[${orders}]] Handling customer orders.\n\n[[${messages}]] Customer correspondence and dispatch exceptions.`);
 e.draft(writer.token,m.index,markdown('Index',narratives.Index+`[^intro]\n\n[[${production}]] Making prints and preparing them to dry.\n\n[[${operations}]] Packing, dispatch and returned goods.\n\n[[${sales}]] Orders and customer communication.\n\n[^intro]: ${narrativeSources.Index}`),key());for(const d of e.store.list('draft',{actor:e.draftOwner(e.session(writer.token)),state:'active'}))e.prepareEdit(writer.token,d.parent);const reviewed=e.review(writer.token,'Found workshop reference tree','Retain the supplied fictional instructions.',[source.source,...Object.values(narrativeSources)],key());e.publish(writer.token,reviewed.token,key());e.tasks.finish(writer.token,'success','Saved the workshop reference tree.',key());
 // Synthetic, real page-read calls. Repeated contexts are deliberate fixture input.
 for(let i=0;i<18;i++){const s=e.contexts.open(account.token,`fictional-reader-${i}`);prepare(s.token,s.entry);prepare(s.token,i<10?shipping:i<14?messages:print);if(i<7){e.read(s.token,shipping);prepare(s.token,messages);}}
 e.unsent.add(user.token,m.memoir,{kind:'report',text:'New volunteers repeatedly struggle to find shipping exceptions. Investigate the existing organization and usage, then choose the next useful improvement. For this round the owner requests investigation and planning only: defer public edits, and preserve useful editor findings. Do not infer voluntary navigation from preparation reads. The fictional workshop instructions and owner report are retained as source '+source.source+'.',pages:[e.store.get(shipping)!.data.name]},key());
 const report={request:e.store.get(e.unsent.send(user.token,m.memoir,key()).batches[0].batch)!.id};
 const scribe=fixtureScribe(e,m.memoir,{assignment:'Investigate the fictional owner report and route the remaining priority judgment.',batch:report.request},key());const is=e.tasks.start(scribe.task,key(),key());prepare(is.token,is.entry);for(const p of is.required)prepare(is.token,p);prepare(is.token,shipping);prepare(is.token,messages);e.sourceRead(is.token,source.source);
 e.batches.read(is.token,0,16000);
 e.batches.issue(is.token,{page:shipping,observation:'New volunteers struggle to locate shipping exceptions across Operations and Sales.',outcome:'Recorded for later editorial judgment; no structural repair was attempted.',items:[1]},key());
 e.batches.confirm(is.token,{item:1,result:'unchanged',reason:'Retained the reader experience as an issue.',pages:[shipping,messages]},key());
 e.tasks.finish(is.token,'success','Recorded the difficulty finding shipping exceptions.',key());
 // One unresolved issue does not bypass the threshold. This fixture separately
 // exercises the owner's explicit request for editorial investigation.
 e.unsent.add(user.token,m.memoir,{kind:'message',text:'Investigate shipping exceptions across Operations and Sales and choose the next useful improvement. For this round, public edits deferred: plan only and preserve useful findings in your memory.'},key());
 e.unsent.send(user.token,m.memoir,key());
 const notice={request:e.store.list('message',{memoir:m.memoir,state:'pending'}).find(r=>r.data.kind==='message')!.id};
 const task=e.editor.launch(m.memoir,{required:['sys_testing']},key()).task!;
 const memoirs=[unit.memoir,unit.editor.scope];
 for(const memoir of memoirs)e.configureInternalExecution(memoir,'simulation');
 return {e,unit,m,account,task,source:source.source,notice:notice.request,report:report.request,seed:seed.task,tree:{production,operations,sales,print,dry,packing,shipping,returns,orders,messages},memoirs,
  close:()=>{e.close();resources.close();}};
}catch(error){e.close();resources.close();throw error;}
}
export async function editorExplorationTrial(privateRoot:string,output:string,editorLimit='32',mode:'prepare'|'run'='run'){
 const maxEditorCalls=Number(editorLimit);
 if(!privateRoot||!output||!Number.isSafeInteger(maxEditorCalls)||maxEditorCalls<1||maxEditorCalls>64)throw Error('Supply private state root, fresh output and editor call limit from 1 to 64.');
 const directory=resolve(output);mkdirSync(directory,{recursive:false,mode:0o700});
 recordTrialSource(directory,new URL(import.meta.url));
 const fixture=createEditorExplorationFixture(directory),{e,m,task,memoirs}=fixture;
 const errors:any[]=[],runs:any[]=[];let calls=0,helpers=0,editorStarts=0;
 let host:Dispatcher|undefined;
 try{
 const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));
 writeFileSync(join(directory,'manifest.json'),JSON.stringify({fixture:'editor-exploration-v2',task,memoir:m.memoir,index:m.index,notice:fixture.notice,report:fixture.report,seed:fixture.seed,source:fixture.source,tree:fixture.tree,memoirs,runtime,maxEditorCalls,maxHelperTasks:2,maxHelperCallsEach:24,maxTotalCalls:maxEditorCalls+48,contextCeiling:32000,accounting:'synthetic test units; no actual dollar conversion',personalMemoryUsed:false},null,2));
 if(mode==='prepare')return;
 const connections=localConnections(runtime,resolve(privateRoot),builtinModels());
 const options=new Map<string,{maxCalls:number;testMode:boolean}>();
 async function execute(tid:string,resumeRun?:string){
  const t=e.store.get(tid)!;
  if(!resumeRun&&e.store.list('session',{parent:tid}).length){e.tasks.failTask(tid,'Fictional trial permits only one context per task; no fresh successor was started.');return;}
  if(!resumeRun&&!options.has(tid)){if(t.data.role==='editor'){if(editorStarts++)throw Error('One editor session only in this bounded trial.');options.set(tid,{maxCalls:maxEditorCalls,testMode:true});}
   else{if(helpers++>=2){e.tasks.failTask(tid,'Fictional trial helper cap reached before inference.');return;}options.set(tid,{maxCalls:24,testMode:false});}}
  const result=await runConfiguredWorker(e,tid,runtime,connections,{...options.get(tid)!,contextCeiling:32000,resumeRun,durable:{storageDir:join(directory,'durable'),lostRequestCharge:1},charge:message=>{calls++;console.log(JSON.stringify({role:t.data.role,call:calls,stopReason:message.stopReason}));return message.stopReason==='error'||message.stopReason==='aborted'?null:1;}});
  runs.push({role:t.data.role,...result});
 }
 const allowance=10000;
 host=new Dispatcher(e,{memoirs,ordinary:[m.memoir],capacity:8,run:execute,onError:(task,error)=>errors.push({task,error:String(error)})});
 console.log(JSON.stringify({started:task,model:runtime.workloads.editor.model,limits:{editor:maxEditorCalls,helpers:2,helperCalls:24}}));
 await host.reconcile();await host.idle();
 const feedback=e.feedbackStore.list('developer-feedback');
 const finalReflection=e.store.list('session',{parent:task}).some(s=>finalTestFeedback(e,s.id).length>0);
 writeFileSync(join(directory,'feedback.json'),JSON.stringify(feedback,null,2));
 writeFileSync(join(directory,'result.json'),JSON.stringify({runs,errors,calls,editor:e.tasks.status(task),finalReflection,tasks:e.store.list('task'),incidents:e.store.list('incident')},null,2));
 console.log(JSON.stringify({finished:true,calls,runs: runs.map(r=>({role:r.role,state:r.state})),errors,finalReflection}));
}finally{host?.dispose();fixture.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [privateRoot,output,editorLimit,mode]=process.argv.slice(2);
 if(mode&&mode!=='prepare'&&mode!=='run')throw Error('Mode must be prepare or run.');
 await editorExplorationTrial(privateRoot,output,editorLimit,mode==='prepare'?'prepare':'run');
}
