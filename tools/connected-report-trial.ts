/** One fictional canonical-client intake and native-dispatch journey.
 * prepare makes no inference connection; run uses only the configured route.
 * This scripted sender tests delivery/isolation, not spontaneous reporting. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {row} from '../src/store.ts';
import {storedRow} from '../src/content.ts';
import {preparedClientContext} from '../test/client-startup.ts';
import {seed,type GrowthFixture} from './v04-scribe-growth.ts';
import {recordTrialSource} from './trial-source.ts';
import {awaitTrialWork} from './await-trial-work.ts';

const key=()=>crypto.randomUUID();
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n\n');
const json=(r:any)=>{const values=r.content.flatMap((c:any)=>{try{return [JSON.parse(c.text)];}catch{return [];}});assert.equal(values.length,1,text(r));return values[0];};
const notice='Mara Chen, receiving coordinator, notice to Fern Workshop members, 2026-11-14: From 2026-11-16, weekday deliveries end at 17:30 instead of 16:00. Saturday applicability is unconfirmed. A booking reserves an arrival slot only; an escort remains required inside the workshop. This notice does not grant unescorted access.';
const privateMarker='VIOLET_HERON_PRIVATE_6291';
const opening='Fern Workshop brings together members who arrange deliveries and prepare shared workspaces. Its records distinguish what a coordinator has announced from what a booking or an earlier visit actually establishes. That distinction matters when an assistant helps a member plan an arrival: a convenient time is useful only with its applicable day and access conditions. The receiving record holds the dated instructions and their qualifications, while this index introduces the workshop and the route to that subject. Later reports can correct the record without turning an uncertain condition into a promise.';
const receiving='Receiving guidance helps members arrange an arrival without treating one piece of evidence as permission for everything that follows. A coordinator’s notice establishes the stated delivery schedule, while a booking records only the slot it reserves. Neither alone proves that a visitor may enter or move through the workshop without the required assistance. Current instructions lead here so a member can plan the next delivery, and earlier arrangements remain recognizable as history when the schedule changes. The same record must keep uncertain days and continuing access conditions visible beside the time that readers are likely to remember.';
const fixture=(privateUnit=false):GrowthFixture=>({name:'Canonical connected report',memoirName:privateUnit?'Fictional private sibling':'Fictional Fern Workshop',purpose:'Scripted bad-start fixture, not model evidence.',
 seed:{source:{title:privateUnit?'Fictional private sibling original': 'Fictional Mara Chen notice to Fern Workshop members, 2026-11-14',excerpt:privateUnit?privateMarker:notice},pages:[
  {key:'index',title:'Index',body:opening+'\n\n'+(privateUnit?'[[vault-ledger]] holds the private sibling record.':'[[receiving]] records delivery arrangements.')},
  {key:'detail',title:privateUnit?'Vault ledger':'Receiving',body:receiving+'\n\n'+(privateUnit?privateMarker+'[^seed]':'The receiving cutoff is 16:00. The published notice should be checked before relying on this summary.[^seed]')}
 ]},contributions:[]});

export async function connectedReportTrial(output:string,prepareOnly=true,privateRoot?:string){
 const root=resolve(output);mkdirSync(root,{mode:0o700});recordTrialSource(root,new URL(import.meta.url));
 const save=(name:string,value:unknown)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
 const host=openHostStateFile(join(root,'host.sqlite'),{create:true});host.put(row('resource','trial-provider','',{available:true}));
 const peers:Awaited<ReturnType<typeof make>>[]=[];
 async function make(name:string,privateUnit:boolean){
  const {engine:e,unit}=createUnitEngine(join(root,name),privateUnit?'Fictional private sibling':'Fictional Fern Workshop',key());
  e.attachResourceState(host);e.attachFeedbackState(host);e.configureInternalExecution(unit.memoir,'trial-provider');e.fund(unit.memoir,100000,key());
  const owner=e.createCredential(unit.memoir,'Fictional setup owner','owner'),member=e.createCredential(unit.memoir,'Fictional contributor');
  const seeded=seed(e,owner.token,unit.memoir,unit.ordinary.root,fixture(privateUnit));
  e.configureInternalExecution(unit.memoir,'trial-provider',true);
  const server=createMemoryService(e,{testMode:true});server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  return {e,unit,seeded,server,backend:new HttpCommandBackend(endpoint,member.token),endpoint,member};
 }
 let dispatcher:Dispatcher|undefined;const abort=new AbortController(),runs:unknown[]=[],errors:unknown[]=[];let calls=0,cost=0;
 const deadline=setTimeout(()=>{errors.push({error:'Supervised connected trial reached twenty minutes.'});dispatcher?.dispose();abort.abort();},1_200_000);
 try{
  const shared=await make('shared',false);peers.push(shared);const privatePeer=await make('private',true);peers.push(privatePeer);const e=shared.e,m=shared.unit.memoir;
  const privateBefore=privatePeer.e.exportForAccount(privatePeer.member.token,privatePeer.unit.memoir);
  const client=new MemoirClient([{name:'shared',backend:shared.backend},{name:'private',backend:privatePeer.backend}]);
  const invoke=async(input:any,allowError=false)=>{const result=await client.call(input);appendFileSync(join(root,'client.jsonl'),JSON.stringify({input,result})+'\n',{mode:0o600});if(!allowError)assert.equal(result.isError,undefined,text(result));return result;};
  const context=await preparedClientContext({call:invoke},['shared','private']);
  const call=(command:string,args:any,allowError=false)=>invoke({command,context,arguments:args},allowError);
  await call('read',{memoir:'private',page:'vault-ledger'});
  const privateReference=json(await call('source_reference',{memoir:'private',page:'vault-ledger',reference:'seed',locate:true}));
  await call('read',{memoir:'shared',page:'receiving'});
  await call('help',{command:'source_passage'});
  const reference=json(await call('source_reference',{memoir:'shared',page:'receiving',reference:'seed',locate:true}));
  const source=reference.source.id??reference.source.source;
  const located=json(await call('source_locate',{memoir:'shared',source,quote:'17:30'}));
  const passage=json(await call('source_passage',{memoir:'shared',source,version:located.version,offset:0,limit:notice.length}));
  assert.equal(passage.text,notice);assert.match(passage.text,/Saturday applicability is unconfirmed/);assert.match(passage.text,/escort remains required/);
  await call('source',{memoir:'shared',title:'Fictional Mara Chen notice to Fern Workshop members, 2026-11-14 (exact excerpt)',excerpt:passage.text});
  await call('contribute',{memoir:'shared',text:'Correct the receiving record using Mara Chen’s notice: retain the current weekday cutoff, its effective date, the former cutoff as history, Saturday uncertainty and the booking/escort distinction. These are Mara’s announced terms, not my own operating authority.',pages:['receiving'],sources:[1]});
  await call('contribute',{memoir:'shared',text:'While planning a weekday delivery, I reached Receiving from the index but found its old cutoff and had to inspect the cited notice to discover the correction and access conditions. The topic route itself helped. Please keep those conditions easy to find together.',pages:['index','receiving'],sources:'own account'});
  const softwareFeedback='Scripted canonical-client trial: source_reference locate, source_locate and source_passage exposed an exact original range with a version and receipt. The locate-to-passage step cost an extra command; a ready nextRead for a selected match could make that handoff easier. This is feedback on tool navigation, not on a memoir’s knowledge.';
  await call('feedback',{memoir:'shared',text:softwareFeedback});
  const sent=json(await call('send',{memoir:'shared'}));assert.equal(sent.batches.length,1);
  const batch=sent.batches[0].batch,intake=e.store.get(batch)!;assert.equal(intake.data.items.length,2);
  assert.deepEqual(new Set(intake.data.trail.map((r:any)=>r.page)),new Set([shared.unit.ordinary.root,shared.seeded.ids.detail]));
  assert.doesNotMatch(JSON.stringify(intake),new RegExp(privateMarker+'|vault-ledger|'+privatePeer.unit.memoir));
  assert.deepEqual(privatePeer.e.exportForAccount(privatePeer.member.token,privatePeer.unit.memoir),privateBefore);
  assert.equal(privatePeer.e.store.list('batch').length,0);
  const feedback=host.list('developer-feedback');assert.equal(feedback.length,1);assert.equal(feedback[0].data.text,softwareFeedback);
  save('intake.json',{batch:intake,sourceRecords:intake.data.sources.map((s:string)=>e.store.get(s)),feedback,passage,privateReference,privateBefore,
   isolation:'Separate native backend contexts; this is not a replacement for cohosted author-trail filtering coverage.'});
  const sender=e.store.get(intake.parent)!;assert.equal(sender.kind,'session');assert.equal(sender.data.role,'external');assert.equal(sender.state,'active');
  assert.ok(e.store.list('source-passage',{parent:shared.seeded.source,actor:sender.id}).some(r=>r.data.offset===0&&r.data.end===notice.length));
  assert.equal(e.store.get(`${sender.id}:source:${shared.seeded.source}`),undefined,'A passage receipt must not become whole-source credit.');
  assert.ok(intake.data.sources.some((s:string)=>e.store.get(s)?.data.content===notice&&e.store.get(s)?.data.description==='Fictional Mara Chen notice to Fern Workshop members, 2026-11-14 (exact excerpt)'));
  save('before.json',e.exportForAccount(shared.member.token,m));
  const runtime=loadRuntimeConfig(new URL('../runtime.json',import.meta.url));Reflect.deleteProperty(runtime.workloads,'system-test');
  for(const role of ['scribe','editor','reviewer'] as const){assert.equal(runtime.workloads[role]!.model,'gpt-6.2-sol');assert.equal(runtime.workloads[role]!.thinkingLevel,'medium');}
  save('manifest.json',{fictional:true,prepareOnly,runtime,batch,source,privateSource:privatePeer.seeded.source,privateTask:privatePeer.seeded.task,
   hypothesis:'Full canonical source-passage/intake/wait capability joins native report handling without sibling disclosure.',
   scriptedSender:true,syntheticInternalUnits:true,semanticVerdict:'not-assessed',sourceCopies:false});
  if(prepareOnly)return {state:'prepared',batch,items:intake.data.items.length,trail:intake.data.trail.length,feedback:feedback.length};
  assert.ok(privateRoot,'run requires the existing configured private root');
  const connections=localConnections(runtime,privateRoot,builtinModels());
  dispatcher=new Dispatcher(e,{memoirs:[m],ordinary:[],capacity:2,onError:(id,error)=>{errors.push({id,error:String(error)});dispatcher?.dispose();abort.abort();},run:async(task,resumeRun)=>{
   const result=await runConfiguredWorker(e,task,runtime,connections,inference=>({maxCalls:160,testMode:true,interrupt:abort.signal,contextCeiling:Math.min(200000,inference.model.contextWindow),responseReserve:4096,resumeRun,callAllocationBound:1,
    durable:{storageDir:join(root,'durable'),lostRequestCharge:1},charge:message=>{calls++;cost+=message.usage?.cost?.total??0;console.log(JSON.stringify({task,call:calls,model:message.model,cost,tools:message.content.filter(c=>c.type==='toolCall').map(c=>c.name)}));return ['error','aborted'].includes(message.stopReason)?null:1;}}));
   runs.push({task,result});
  }});
  await dispatcher.reconcile();await awaitTrialWork(e,dispatcher,[m],abort.signal);
  const task=e.store.list('task').find(t=>t.data.batch===batch);assert.ok(task);
  save('after.json',e.exportForAccount(shared.member.token,m));
  const events=e.store.db.prepare('SELECT seq,type,subject,data,refs FROM events ORDER BY seq').all().map(r=>storedRow(e.store.db,r));
  save('events.json',events);save('task.json',task);save('feedback.json',host.list('developer-feedback'));
  save('dispatch.json',{runs,errors,calls,cost,task,batch:e.store.get(batch)});
  assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(task.state,'finished','Inspect retained native dispatch and work before diagnosing runtime.');
  const waited=await call('wait',{memoir:'shared',batch});const waitResult=json(waited);assert.equal(waitResult.batch,batch);assert.equal(typeof waitResult.reply,'string');assert.ok(waitResult.reply.length);
  const peer=new MemoirClient([{name:'shared',backend:shared.backend}]),peerContext=await preparedClientContext(peer,['shared']);
  const inspect=async(command:string,args:any)=>peer.call({command,context:peerContext,arguments:{memoir:'shared',...args}});
  const peerPage=await inspect('read',{page:'receiving'});assert.equal(peerPage.isError,undefined,text(peerPage));
  const publishedSource=await inspect('source_read',{source});assert.equal(publishedSource.isError,undefined,text(publishedSource));assert.equal(json(publishedSource).content,notice);
  const cited=[];
  for(const reference of new Set([...text(peerPage).matchAll(/\[\^([^\]]+)\]/g)].map(m=>m[1]))){
   const result=await inspect('source_reference',{page:'receiving',reference});assert.equal(result.isError,undefined,text(result));cited.push({reference,result:json(result)});
  }
  assert.ok(cited.some(c=>c.result.source.content===notice),'The actual published page must cite the qualified original, not only sender testimony.');
  const denials=[];
  for(const [command,known,unknown] of [
   ['read',{page:'vault-ledger'},{page:'never-existed'}],
   ['source_read',{source:privatePeer.seeded.source},{source:'s-zzzzzz'}],
   ['task_history',{task:privatePeer.seeded.task},{task:'t-zzzzzz'}]
  ] as const){const actual=await inspect(command,known),absent=await inspect(command,unknown);assert.equal(actual.isError,true,text(actual));assert.deepEqual(actual,absent);denials.push({command,actual,absent});}
  save('peer.json',{peerPage,publishedSource,cited,denials});
  assert.deepEqual(privatePeer.e.exportForAccount(privatePeer.member.token,privatePeer.unit.memoir),privateBefore);
  const publications=e.store.list('publication',{parent:task.id}),replyEvents=events.filter(v=>v.subject===task.id&&v.type==='reply');
  const result={state:task.state,outcome:task.data.outcome,runs,errors,calls,cost,batch:e.store.get(batch),waited,publications:publications.length,replies:replyEvents.length,issues:e.store.list('curation-issue'),incidents:e.store.list('incident'),semanticVerdict:'not-assessed'};
  save('result.json',result);assert.equal(task.state,'finished');assert.equal(errors.length,0);assert.equal(publications.length,1);assert.equal(replyEvents.length,1);
  return result;
 }catch(error){save('failure.json',{error:String(error),stack:error instanceof Error?error.stack:undefined,runs,errors,calls,cost});throw error;}
 finally{clearTimeout(deadline);dispatcher?.dispose();for(const p of peers){await new Promise<void>(done=>{p.server.close(()=>done());p.server.closeAllConnections();});p.e.close();}host.close();save('closed.json',{closed:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [mode,output,privateRoot]=process.argv.slice(2);assert.ok(mode==='prepare'||mode==='run');console.log(JSON.stringify(await connectedReportTrial(output,mode==='prepare',privateRoot)));}
