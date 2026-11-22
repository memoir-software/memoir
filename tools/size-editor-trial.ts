/** Actual direct editor on a naturally accumulated fictional oversized page. */
import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {row} from '../src/store.ts';
import {proseLength} from '../src/pages.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {resolveInference} from '../src/inference.ts';
import {localConnections} from '../src/local-connections.ts';
import {recordTrialSource} from './trial-source.ts';
import {awaitTrialWork} from './await-trial-work.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {seed,type GrowthFixture} from './v04-scribe-growth.ts';

const key=()=>crypto.randomUUID();
export async function sizeEditorTrial(output:string,privateRoot:string,prepareOnly=false){
 const root=resolve(output);mkdirSync(root,{recursive:false,mode:0o700});recordTrialSource(root,new URL(import.meta.url));
 const save=(name:string,value:unknown)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/estuary-size-editor.json',import.meta.url),'utf8')) as GrowthFixture & {
  records:{title:string;paragraphs:string[]}[];rules:Record<string,{thisPage:string;everythingBelow:string}>;questions:string[];
 };
 const {engine:e,unit}=createUnitEngine(join(root,'unit'),fixture.memoirName,key()),host=openHostStateFile(join(root,'host.sqlite'),{create:true});
 host.put(row('resource','trial-provider','',{available:true}));e.attachResourceState(host);e.attachFeedbackState(host);e.fund(unit.memoir,1_000_000,key());
 for(const m of [unit.memoir,unit.editor.scope])e.configureInternalExecution(m,'trial-provider');
 const owner=e.createCredential(unit.memoir,'Fictional station owner','owner');
 const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);};
 let dispatcher:Dispatcher|undefined;const runs:unknown[]=[],errors:unknown[]=[];let calls=0,cost=0;const abort=new AbortController();
 const deadline=setTimeout(()=>{errors.push({error:'Supervised size trial reached twenty minutes.'});dispatcher?.dispose();abort.abort();},1_200_000);
 try{
  const seeded=seed(e,owner.token,unit.memoir,unit.ordinary.root,fixture),page=seeded.ids.visits;
  const observer=e.contexts.open(owner.token,key());prepare(observer.token,observer.entry);
  const originals=fixture.records.map(r=>({title:r.title,excerpt:r.paragraphs.join('\n\n')}));
  const sources=originals.map(r=>e.admitSource(unit.memoir,e.session(observer.token).actor,r.title,r.excerpt));
  // Grow an existing page, as ordinary additions do. New pages retain their
  // normal publication limit; native publication creates the size condition.
  const growth=fixtureScribe(e,unit.memoir,{assignment:'Scripted setup: retain the supplied fictional visit notes on the existing page.'});
  const w=e.tasks.start(growth.task,key(),key());prepare(w.token,w.entry);for(const p of w.required)prepare(w.token,p);prepare(w.token,page);e.prepareEdit(w.token,page);
  for(const s of [seeded.source,...sources])e.sourceRead(w.token,s);
  const prior=e.store.get(page)!.data;
  const body=prior.body+'\n\n## Visit notes\n\n'+fixture.records.flatMap((r,i)=>r.paragraphs.map(p=>p+`[^record${i}]`)).join('\n\n')+'\n\n'+sources.map((s,i)=>`[^record${i}]: ${s}`).join('\n');
  e.draft(w.token,page,`---\nrequires: []\n---\n# ${prior.title}\n\n${body}`,key());
  const review=e.review(w.token,'Retain accumulated field-visit notes','Scripted fixture growth before actual editorial inference.',[seeded.source,...sources],key());
  e.publish(w.token,review.token,key());e.tasks.finish(w.token,'success','Fictional visit notes retained.',key());
  // These are old editorial decisions in the starting fixture, not actor work.
  for(const [name,rules] of Object.entries(fixture.rules)){
   const p=seeded.ids[name];assert.ok(p);e.store.put(row('companion',`companion:${p}`,unit.memoir,{page:p,revision:key(),text:ruleDocument(rules)},'',p));
  }
  const candidates=e.editor.candidates(unit.memoir);assert.equal(candidates.length,1);assert.equal(candidates[0].kind,'size');assert.equal(candidates[0].page,page);assert.equal(candidates[0].maximum,4000);
  const task=e.editor.launch(unit.memoir,{trigger:candidates[0].id},key()).task!;assert.ok(task);assert.equal(e.editor.candidates(unit.memoir).length,0);
  const t=e.store.get(task)!;t.data.assignment+=' Before finishing, record a short task_scratchpad debrief of the structure you chose, any policy adaptation, what evidence or tools helped, and what remains unresolved. Describe actual experience.';e.store.put(t);
  save('seed.json',{seeded,growth,originals,sources,page,candidates,task,cycle:e.store.get(`cycle:${task}`),targetProse:proseLength(e.store.get(page)!.data.body),setup:'Native scripted source publications plus explicitly seeded old rules. No model work yet.'});
  save('before.json',e.exportForAccount(owner.token,unit.memoir));save('before-rules.json',e.store.list('companion'));
  const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));Reflect.deleteProperty(runtime.workloads,'system-test');
  for(const role of ['scribe','editor','reviewer'] as const){assert.equal(runtime.workloads[role]!.model,'gpt-6.2-sol');assert.equal(runtime.workloads[role]!.thinkingLevel,'medium');}
  save('manifest.json',{fictional:true,runtime,prepareOnly,limits:{stopNewInternalDispatchAfterCalls:300,callsPerSession:120,readerCalls:50,wallTimeMs:1_200_000},accounting:'calls/cost count internal actors; reader usage is retained separately in reader-result. Synthetic bounded internal units; API-equivalent cost is not subscription billing.'});
  if(prepareOnly){save('result.json',{state:'prepared',calls:0});return;}
  const connections=localConnections(runtime,privateRoot,builtinModels());
  dispatcher=new Dispatcher(e,{memoirs:[unit.memoir,unit.editor.scope],ordinary:[],capacity:4,onError:(id,error)=>{errors.push({id,error:String(error)});dispatcher?.dispose();abort.abort();},run:async(tid,resumeRun)=>{
   const t=e.store.get(tid)!;
   const result=await runConfiguredWorker(e,tid,runtime,connections,inference=>({maxCalls:120,testMode:false,interrupt:abort.signal,contextCeiling:Math.min(200000,inference.model.contextWindow),responseReserve:4096,resumeRun,callAllocationBound:1,
    durable:{storageDir:join(root,'durable'),lostRequestCharge:1},charge:m=>{
     calls++;cost+=m.usage?.cost?.total??0;console.log(JSON.stringify({task:tid,role:t.data.role,call:calls,model:m.model,cost,tools:m.content.filter(c=>c.type==='toolCall').map(c=>c.name)}));if(calls>=300){dispatcher?.dispose();abort.abort();}return ['error','aborted'].includes(m.stopReason)?null:1;
    }}));runs.push({task:tid,role:t.data.role,result});
  }});
  const settle=()=>awaitTrialWork(e,dispatcher!,[unit.memoir,unit.editor.scope],abort.signal,at=>console.log(JSON.stringify({trial:'automatic_retry',nextRetryAt:at})));
  await dispatcher.reconcile();await settle();
  save('editor-result.json',{task:e.store.get(task),work:e.store.get(candidates[0].id),cycle:e.store.get(`cycle:${task}`),calls,cost,remaining:e.editor.candidates(unit.memoir)});
  if(e.store.get(task)?.state==='finished'&&e.store.get(task)?.data.outcome==='success'&&!abort.signal.aborted){
   const target=e.store.get(page)!;assert.ok(target.state==='retired'||proseLength(target.data.body)<=candidates[0].maximum!);
   const reader=e.createCredential(unit.memoir,'Independent field-visit reader'),inference=await resolveInference(runtime,'scribe',connections);
   save('reader-brief.json',{questions:fixture.questions,selection:runtime.workloads.scribe,privateMemoryAccess:false});
   save('reader-result.json',await runReaderTrial(e,reader.token,unit.memoir,unit.ordinary.root,fixture.questions,{...inference,maxCalls:50,contextCeiling:40000,
    stream:(model,context,options,observe)=>{
     abort.signal.throwIfAborted();
     return inference.stream(model,context,{...options,signal:options?.signal?AbortSignal.any([options.signal,abort.signal]):abort.signal},observe);
    }}));
   // Settle a reader contribution if it chooses to send one.
   await dispatcher.reconcile();await settle();
  }
  save('after.json',e.exportForAccount(owner.token,unit.memoir));
  try{
   for(const t of e.store.list('task'))save(t.id+'.json',fixtureTaskInspection(e,t.id));
  }catch(error){save('inspection-unavailable.json',{error:String(error),meaning:'Diagnostic inspection does not determine native completion.'});}
  save('result.json',{runs,errors,calls,cost,task:e.store.get(task),remaining:e.editor.candidates(unit.memoir),incidents:e.store.list('incident')});
  save('records.json',{tasks:e.store.list('task'),pages:e.store.list('page').filter(p=>p.memoir!=='system'),publications:e.store.list('publication'),companions:e.store.list('companion'),batches:e.store.list('batch'),maintenance:e.store.list('maintenance'),reviews:e.store.list('review'),freezes:e.store.list('freeze'),drafts:e.store.list('draft'),issues:e.store.list('curation-issue')});
 }catch(error){save('driver-failure.json',{error:String(error),calls,cost,errors,runs,tasks:e.store.list('task'),publications:e.store.list('publication')});throw error;}
 finally{clearTimeout(deadline);dispatcher?.dispose();e.close();host.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [output,privateRoot,mode]=process.argv.slice(2);await sizeEditorTrial(output,privateRoot,mode==='prepare');}
