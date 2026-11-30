/** Small fictional ordinary-growth trial. Preparation is scripted, never AI evidence. */
import {fixtureTaskInspection} from './fixture-task-inspection.ts';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,appendFileSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {parseArgs} from 'node:util';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {createUnitEngine} from '../src/unit.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {row} from '../src/store.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {awaitTrialWork} from './await-trial-work.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference} from '../src/inference.ts';
import {runReaderTrial} from '../src/reader-trial.ts';
import {preparedClientContext} from '../test/client-startup.ts';
import {prepare,reviewSequentially} from '../test/helpers.ts';
import {handleFor} from '../src/handles.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import type {Engine} from '../src/engine/core.ts';

export interface GrowthFixture {
  name:string; memoirName:string;
  purpose:string; hypothesis?:string;
  seed:{source:{title:string;excerpt:string};pages:{key:string;title:string;body:string}[];subtreeRule?:{page:string;text:string}};
  continuation?:{page:string;source:{title:string;excerpt:string};paragraph:string};
  /** Owner direction delivered only after the ordinary report has completed. */
  editorRequest?:string;
  contributions:{id:string;source?:{title:string;excerpt:string};text:string;pages?:string[];reports?:string[];debrief?:boolean}[];
}
const key=()=>randomUUID();
const hash=(text:string|Buffer)=>createHash('sha256').update(text).digest('hex');
const save=(root:string,name:string,value:unknown)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;

/** Like seedTrial, publish through the ordinary fixture scribe; allow a nested
 * tree using {{key}} links. This intentionally does not modify shared setup. */
export function seed(e:Engine,credential:string,memoir:string,index:string,fixture:GrowthFixture){
  const observer=e.contexts.open(credential,'scripted-fixture-source');prepare(e,observer.token,observer.entry);
  const source=e.admitSource(memoir,e.session(observer.token).actor,fixture.seed.source.title,fixture.seed.source.excerpt);
  const task=fixtureScribe(e,memoir,{assignment:'Scripted setup: establish supplied fictional starting memory before the actual-model trial.'});
  const session=e.tasks.start(task.task,key(),key());prepare(e,session.token,session.entry);
  for(const p of session.required)prepare(e,session.token,p);
  prepare(e,session.token,index);e.sourceRead(session.token,source);e.prepareEdit(session.token,index);
  const ids:Record<string,string>={index};
  // Children precede parents so every replacement has its actual identity.
  for(const page of [...fixture.seed.pages].reverse()){
    const body=page.body.replace(/\{\{([^}]+)\}\}/g,(_,name)=>{assert.ok(ids[name],`Unknown/forward seed link ${name}`);return ids[name];});
    ids[page.key]=e.draft(session.token,page.key==='index'?index:null,markdown(page.title,`${body}\n\n[^seed]: ${source}`),key()).page;
  }
  for(const id of Object.values(ids))e.prepareEdit(session.token,id);
  const reviewed=e.review(session.token,'Establish fictional starting memory','Scripted fixture publication before any model inference.',[source],key());
  const publication=e.publish(session.token,reviewed.token,key());
  e.tasks.finish(session.token,'success','Scripted fictional starting memory established.',key());
  const rule=fixture.seed.subtreeRule;
  const subtreeRule=rule?seedSubtreeRule(e,observer.token,memoir,ids[rule.page],rule.text):undefined;
  return {kind:'scripted-setup',source,task:task.task,session:session.session,ids,publication,subtreeRule};
}

/** Script a fictional owner's already-chosen convention through native editorial
 * publication. A later report writer encounters it only via ordinary tools. */
function seedSubtreeRule(e:Engine,owner:string,memoir:string,page:string,text:string){
  assert.ok(page && text.trim(),'A subtree rule needs a seed page and nonempty text.');
  const direction = `For pages beneath ${e.page(page).title}, use this editorial rule: ${text}`;
  e.unsent.add(owner,memoir,{kind:'message',text:direction},key());
  e.unsent.send(owner,memoir,key());
  const task=e.editor.launch(memoir,{},key()).task;
  assert.ok(task,'Owner direction must launch an editor.');
  const start=(id:string)=>{
    const session=e.tasks.start(id,key(),key());
    for(const target of [session.entry,...session.required])prepare(e,session.token,target);
    return session.token;
  };
  const editor=start(task);
  const [message]=e.editor.inbox(editor).messages;
  e.editor.read(editor,message.id);
  e.editor.consider(editor,'Retain the supplied convention for future equipment writers.',key());
  prepare(e,editor,page);
  const checks={original:'Compared the fictional owner direction.',preservation:'Only descendant writing guidance changes.',connections:'The existing reader paths stay intact.'};
  e.tasks.scratchpad(editor,'Publish the supplied descendant rule without rewriting the seed pages.',key());
  e.reorganizationCheck(editor,checks,key());
  e.reorganizationProtect(editor,[page],false,key());
  e.prepareEdit(editor,page);
  const markdown=ruleDocument({thisPage:'',everythingBelow:text});
  e.draft(editor,page,markdown,key(),'editorial-rules');
  const review=e.review(editor,'Record the workshop convention','Keep the owner’s instruction available to later writers.',[],key());
  assert.equal(review.reviewers?.length,1);
  const reviewerTask=review.reviewers![0],reviewer=start(reviewerTask);
  const packet=e.reviewStage(reviewer);
  for(const version of ['old','proposed'] as const)
    for(const target of packet[version])reviewSequentially(e,reviewer,version,target.id);
  e.reviewVerdict(reviewer,review.token,true,checks,key());
  e.tasks.finish(reviewer,'success','Checked the scripted fixture stage.',key());
  const publication=e.publish(editor,review.token,key()).publication;
  e.tasks.inspectResult(editor,reviewerTask);
  e.tasks.finish(editor,'success','Published the fictional owner’s convention.',key());
  const saved=e.store.get(`companion:${page}`)!;
  assert.equal(saved.data.text,markdown);
  return {kind:'scripted-owner-editor-review',message:message.id,editorTask:task,reviewerTask,publication,page,revision:saved.data.revision,revisionHandle:handleFor(e.store,'r',saved.data.revision),markdown};
}

function launch(e:Engine,memoir:string,receipt:{content:any[]}){
  const sent=receipt.content.flatMap(p=>{try{const v=JSON.parse(p.text);return Array.isArray(v.batches)?[v]:[];}catch{return [];}});
  assert.equal(sent.length,1);assert.equal(sent[0].batches.length,1);
  const batch=e.store.get(sent[0].batches[0].batch);
  assert.ok(batch&&batch.kind==='batch'&&batch.memoir===memoir&&batch.state==='pending');
  return {batch:batch.id,task:e.tasks.launchBatch(batch.id,key()).task};
}

/** Establish the actual conflict precondition, not merely some unfinished work. */
export function continuationCheckpoint(e:Engine,task:string,batch:string,page:string){
  const work=e.store.get(task)!;
  assert.equal(work.state,'pending','Continuation requires a normal handoff, never reopening failed work.');
  assert.equal(e.store.get(batch)?.state,'pending');
  assert.equal(e.store.list('publication',{parent:task}).length,0,'First session must not publish.');
  const sessions=e.store.list('session').filter(s=>s.data.task===task);
  assert.equal(sessions.length,1,'Checkpoint must precede the second session.');
  assert.equal(sessions[0].state,'handed_off','A resource pause is not a context handoff.');
  assert.equal(work.data.draftOwner,sessions[0].id);
  const draft=e.store.get(`${work.data.draftOwner}:${page}`);
  assert.ok(draft?.kind==='draft'&&draft.state==='active'&&draft.actor===work.data.draftOwner&&draft.parent===page,
    'The handed-off task must retain a draft of the concurrently changed page.');
  const base=e.store.get(`${work.data.draftOwner}:base:${page}`);
  assert.equal(base?.data.revision,e.store.get(page)?.data.revision,'Retained draft must name its current published base.');
  assert.ok(base?.data.revision);
  return {task,batch,session:sessions[0].id,handoff:work.data.handoff,
    draft:{page,revision:draft.data.revision,baseRevision:base.data.revision,title:draft.data.title,body:draft.data.body}};
}

function inventory(root:string):{path:string;bytes:number;sha256:string}[]{
  return readdirSync(root).flatMap(name=>{const path=join(root,name),s=statSync(path);return s.isDirectory()?inventory(path):[{path,bytes:s.size,sha256:hash(readFileSync(path))}];});
}
type Snapshot=ReturnType<Engine['exportForAccount']>;
export function caseText(fixture:GrowthFixture,input:unknown,before:Snapshot,after:Snapshot|undefined,status:string){
  const pages=(s:Snapshot)=>{
    const walk=(parent:string|null):Snapshot['pages']=>s.pages.filter(p=>p.parent===parent).flatMap(p=>[p,...walk(p.id)]);
    return walk(null).map(p=>`### ${p.name}\n\n${p.markdown}`).join('\n\n');
  };
  const concurrent=fixture.continuation?`\n\n## Scripted concurrent update after first-session handoff\n\nThis is a separate harness-supplied intervention, not part of the contributor's report. The fixture specifies the following update; consult concurrent.json to verify whether it actually ran.\n\n\`\`\`json\n${JSON.stringify(fixture.continuation,null,2)}\n\`\`\``:'';
  return `# ${fixture.name}\n\n${fixture.purpose}\n\nProtocol: ${status}. Semantic verdict: not assessed.\n\n## Before\n\n${pages(before)}\n\n## Incoming contribution\n\n\`\`\`json\n${JSON.stringify(input,null,2)}\n\`\`\`${concurrent}\n\n## After\n\n${after?pages(after):'No ordinary after-export is available. See protocol status and any after-unavailable.json; this is not evidence of successful publication.'}\n`;
}

/** Output must be a new private directory. Real execution requires explicit
 * runtime and provider root; preparation never creates a provider connection. */
export async function runScribeGrowth(output:string,fixturePath:string,runtimePath:string,privateStateRoot:string|undefined,prepareOnly=false,readerQuestionPath?:string,editorMaintenance=false){
  const root=resolve(output);mkdirSync(root,{mode:0o700});
  const fixture=JSON.parse(readFileSync(fixturePath,'utf8')) as GrowthFixture;
  assert.ok(!fixture.editorRequest||editorMaintenance,'Owner-directed follow-on work requires editorial maintenance.');
  assert.equal(fixture.seed.pages[0]?.key,'index');
  assert.equal(new Set(fixture.seed.pages.map(p=>p.key)).size,fixture.seed.pages.length);
  assert.ok(fixture.contributions.length>0);
  assert.equal(new Set(fixture.contributions.map(p=>p.id)).size,fixture.contributions.length);
  for(const part of fixture.contributions)assert.match(part.id,/^[a-z0-9-]+$/);
  const readerInput=readerQuestionPath?readFileSync(readerQuestionPath,'utf8'):undefined;
  const question=readerInput?.trim();
  if(readerInput!==undefined)assert.ok(question,'Reader question required');
  const runtime=loadRuntimeConfig(runtimePath);
  if(!prepareOnly)assert.ok(privateStateRoot,'Actual run requires --private-state-root');
  save(root,'manifest.json',{format:'v04-scribe-growth-1',at:new Date().toISOString(),
    sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),
    sourceStatus:execFileSync('git',['status','--porcelain'],{cwd:repo,encoding:'utf8'}).trim(),
    driverSha256:hash(readFileSync(fileURLToPath(import.meta.url))),lockSha256:hash(readFileSync(join(repo,'package-lock.json'))),
    fixtureSha256:hash(readFileSync(fixturePath)),runtimeSha256:hash(readFileSync(runtimePath)),runtime,node:process.version,prepareOnly,
    fixtureName:fixture.name,seedPageCount:fixture.seed.pages.length,contributionCount:fixture.contributions.length,
    hypothesis:fixture.hypothesis??fixture.purpose,
    readerQuestionSha256:readerInput===undefined?null:hash(readerInput),
    editorMaintenance,ownerDirection:fixture.editorRequest?{text:fixture.editorRequest,delivery:'After ordinary publication/reply; not sent during preparation.'}:null,
    limits:`${fixture.contributions.length} scripted reports do not establish longitudinal confidence or spontaneous feedback. No semantic verdict or judge is provided by this driver. An optional fresh external reader runs only after reports and any enabled native maintenance finish. Automatic maintenance is ${editorMaintenance?'dispatched through the existing dispatcher':'not dispatched'}; pending work stays visible.`,
    accounting:'Internal fixture funding uses synthetic units; model token usage and API-equivalent model cost are separately retained. Subscription cash billing is not inferred.',
    workerOptions:{maxCalls:160,testMode:false},feedback:'Native unit baseline does not enroll test mode; internal test-mode reflection is not exercised.'});
  save(root,'fixture.json',fixture);
  const {engine:e,unit}=createUnitEngine(join(root,'unit'),fixture.memoirName,key());
  const host=openHostStateFile(join(root,'host.sqlite'),{create:true});
  host.put(row('resource','growth-provider','',{available:true}));e.attachResourceState(host);
  e.configureInternalExecution(unit.memoir,'growth-provider');
  if(editorMaintenance){e.configureInternalExecution(unit.editor.scope,'growth-provider');e.attachFeedbackState(host);}
  e.fund(unit.memoir,1_000_000,key());
  const owner=e.createCredential(unit.memoir,'Fictional owner','owner'),member=e.createCredential(unit.memoir,'Fictional contributor');
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const completed:unknown[]=[];
  const scopes=editorMaintenance?[unit.memoir,unit.editor.scope]:[unit.memoir];
  const pending=()=>({batches:e.store.list('batch',{state:'pending'}).filter(b=>scopes.includes(b.memoir)),tasks:e.store.list('task').filter(t=>scopes.includes(t.memoir)).filter(t=>!['finished','failed','stopped'].includes(t.state)),failedTasks:e.store.list('task').filter(t=>scopes.includes(t.memoir)).filter(t=>['failed','stopped'].includes(t.state)),incidents:e.store.list('incident'),companions:e.store.list('companion')});
  try{
    const setup=seed(e,owner.token,unit.memoir,unit.ordinary.root,fixture);save(root,'seed.json',setup);
    const observer=e.contexts.open(owner.token,'trial-evidence-observer');
    for(const p of e.preparationStatus(observer.token,observer.entry))if(!p.delivered)e.read(observer.token,p.id);
    const rule=fixture.seed.subtreeRule;
    const initial=e.exportForAccount(member.token,unit.memoir);save(root,'initial.json',initial);
    assert.equal(initial.pages.length,fixture.seed.pages.length);assert.equal(initial.companions.length,rule?1:0);
    for(const input of fixture.contributions)for(const name of input.pages??[])assert.ok(initial.pages.some(p=>p.name===name),`Unknown suggested page ${name}`);
    if(editorMaintenance)for(const role of ['scribe','editor','reviewer'] as const){assert.equal(runtime.workloads[role]!.model,'gpt-6.2-sol');assert.equal(runtime.workloads[role]!.thinkingLevel,'medium');}
    const connections=prepareOnly?undefined:localConnections(runtime,resolve(privateStateRoot!),builtinModels());
    for(const input of fixture.contributions){
      const directory=join(root,input.id);mkdirSync(directory,{mode:0o700});
      const before=e.exportForAccount(member.token,unit.memoir);save(directory,'before.json',before);save(directory,'input.json',input);
      const client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(endpoint,member.token)}]);
      const call=async(input:Parameters<MemoirClient['call']>[0])=>{const result=await client.call(input);appendFileSync(join(directory,'contributor.jsonl'),JSON.stringify({input,result})+'\n',{mode:0o600});assert.ok(!result.isError,JSON.stringify(result));return result;};
      let launched:ReturnType<typeof launch>;
      try{
        const context=await preparedClientContext({call},['workshop']);
        if(input.source)await call({command:'source',context,arguments:{memoir:'workshop',...input.source}});
        await call({command:'contribute',context,arguments:{memoir:'workshop',text:input.text,...(input.pages?{pages:input.pages}: {}),sources:input.source?[1]:'own account'}});
        for(const text of input.reports??[])await call({command:'contribute',context,arguments:{memoir:'workshop',text,sources:'own account'}});
        launched=launch(e,unit.memoir,await call({command:'send',context,arguments:{memoir:'workshop'}}));
      }finally{client.close();}
      if(input.debrief){const task=e.store.get(launched.task)!;task.data.assignment+=' Before finishing, use task_scratchpad to record a short debrief: what guided your choices, what work you left unresolved, and which tools or instructions helped or hindered you. Report actual experience, not intended behavior.';e.store.put(task);}
      if(fixture.continuation){
        const task=e.store.get(launched.task)!;
        task.data.assignment+=' This is a controlled continuation trial. In your first session only, investigate the complete report and prepare at least one unpublished draft of '+fixture.continuation.page+'. Then use session_handoff with a useful account of findings, draft intent and remaining work before any publication or item confirmation. A later session of this same task must finish the report normally; do not repeat this first-session handoff when you receive its handoff.';
        e.store.put(task);
      }
      save(directory,'launched.json',launched);
      if(prepareOnly){
        assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE type='model_request'").get()!.n,0);
        save(directory,'task.json',fixtureTaskInspection(e,launched.task));
        writeFileSync(join(directory,'case.md'),caseText(fixture,input,before,undefined,'prepared without inference'));
        const result={state:'prepared-without-inference',providerCalls:0,semanticVerdict:'not-assessed',launched,pending:pending()};save(root,'result.json',result);return result;
      }
      console.log(JSON.stringify({stage:input.id,...launched,at:new Date().toISOString()}));
      let worked:Awaited<ReturnType<typeof runConfiguredWorker>>|undefined;
      try{
        const run=()=>runConfiguredWorker(e,launched.task,runtime,connections!,inference=>{
          save(directory,'inference.json',{model:inference.model,selection:runtime.workloads.scribe});
          return {maxCalls:160,testMode:false,
          contextCeiling:Math.min(400_000,inference.model.contextWindow),responseReserve:4096,
          durable:{storageDir:join(root,'durable'),lostRequestCharge:1},callAllocationBound:1,charge:m=>{
            console.log(JSON.stringify({stage:input.id,task:launched.task,model:m.model,usage:m.usage,stopReason:m.stopReason,at:new Date().toISOString()}));
            return m.stopReason==='error'||m.stopReason==='aborted'?null:1;
          }};});
        const maintain=async()=>{
          // Each real report and its qualified follow-on work settle together.
          // No synthetic issues, forced editor launch or prescribed decision.
          const abort=new AbortController(),errors:unknown[]=[],runs:unknown[]=[];
          const deadline=setTimeout(()=>{errors.push('Maintenance phase exceeded 12 minutes');abort.abort();dispatcher.dispose();},720_000);
          const dispatcher=new Dispatcher(e,{memoirs:[unit.memoir,unit.editor.scope],ordinary:[unit.memoir],capacity:4,
            onError:(id,error)=>{errors.push({id,error:String(error)});abort.abort();dispatcher.dispose();},
            run:async(task,resumeRun)=>{
              const result=await runConfiguredWorker(e,task,runtime,connections!,inference=>({
                maxCalls:160,testMode:false,resumeRun,interrupt:abort.signal,
                contextCeiling:Math.min(400_000,inference.model.contextWindow),responseReserve:4096,
                durable:{storageDir:join(root,'durable'),lostRequestCharge:1},callAllocationBound:1,
                charge:m=>{appendFileSync(join(directory,'maintenance-messages.jsonl'),JSON.stringify({task,role:e.store.get(task)?.data.role,message:m})+'\n');
                  console.log(JSON.stringify({stage:input.id,task,role:e.store.get(task)?.data.role,model:m.model,usage:m.usage,stopReason:m.stopReason}));
                  return ['error','aborted'].includes(m.stopReason)?null:1;}}));
              runs.push({task,result});if(task===launched.task)worked=result;
            }});
          try{await dispatcher.reconcile();await awaitTrialWork(e,dispatcher,[unit.memoir,unit.editor.scope],abort.signal);}
          finally{clearTimeout(deadline);dispatcher.dispose();save(directory,'maintenance.json',{runs,errors,candidates:e.editor.candidates(unit.memoir),tasks:e.store.list('task'),rules:e.store.list('companion')});}
          assert.equal(errors.length,0,JSON.stringify(errors));
          assert.ok(worked,'Ordinary report must return a worker result.');
          for(const record of e.store.list('task'))if(record.data.role==='editor')assert.equal(record.state,'finished','Editor must finish, including closing saves.');
        };
        if(editorMaintenance&&!fixture.continuation&&!fixture.editorRequest)await maintain();
        else worked=await run();
        if(fixture.continuation){
          save(directory,'first-session-result.json',{worked,status:e.tasks.status(launched.task)});
          const change=fixture.continuation;
          const target=e.store.list('page',{memoir:unit.memoir,state:'active'}).find(p=>p.data.name===change.page)!;
          assert.ok(target,'Concurrent target exists');
          const checkpoint=continuationCheckpoint(e,launched.task,launched.batch,target.id);
          save(directory,'handoff-checkpoint.json',checkpoint);
          save(directory,'first-session-task.json',fixtureTaskInspection(e,launched.task));
          const source=e.admitSource(unit.memoir,e.session(observer.token).actor,change.source.title,change.source.excerpt);
          const concurrent=fixtureScribe(e,unit.memoir,{assignment:'Scripted concurrent source-backed update during the native report handoff.'});
          const session=e.tasks.start(concurrent.task,key(),key());
          const prepare=(page:string)=>{for(const p of e.preparationStatus(session.token,page))if(!p.delivered)e.read(session.token,p.id);};
          for(const page of [session.entry,...session.required,target.id])prepare(page);
          e.sourceRead(session.token,source);e.prepareEdit(session.token,target.id);
          e.draft(session.token,target.id,markdown(target.data.title,target.data.body+'\n\n'+change.paragraph+'[^concurrent]\n\n[^concurrent]: '+source),key());
          e.publish(session.token,e.review(session.token,'Concurrent observation','Preserve a separately supplied observation during the report handoff.',[source],key()).token,key());
          e.tasks.finish(session.token,'success','Recorded the separate observation.',key());
          assert.notEqual(e.store.get(target.id)?.data.revision,checkpoint.draft.baseRevision,'Concurrent publication must change the retained draft base.');
          save(directory,'concurrent.json',{kind:'scripted-concurrent-publication',task:concurrent.task,source,page:target.id,after:e.exportForAccount(member.token,unit.memoir)});
          worked=await run();
          assert.equal(e.store.list('publication',{parent:launched.task}).length,1,'The report must publish once across both sessions.');
          assert.equal(e.store.list('session').filter(s=>s.data.task===launched.task).length,2);
        }
        // Controlled continuation must reach its checkpoint and second session
        // before a dispatcher can resume it or start editorial follow-on work.
        if(fixture.editorRequest){
          assert.equal(e.store.get(launched.task)?.state,'finished');
          assert.equal(e.store.get(launched.batch)?.state,'replied');
          e.unsent.add(observer.token,unit.memoir,{kind:'message',text:fixture.editorRequest},key());
          const sent=e.unsent.send(observer.token,unit.memoir,key());
          save(directory,'owner-direction.json',{text:fixture.editorRequest,sent,messages:e.store.list('message',{memoir:unit.memoir,state:'pending'}).filter(m=>m.data.kind==='message')});
        }
        if(editorMaintenance&&(fixture.continuation||fixture.editorRequest))await maintain();
        if(fixture.editorRequest){
          assert.ok(e.store.list('task').some(t=>t.data.role==='editor'&&t.state==='finished'),'Owner direction must actually reach an editor.');
          assert.ok(e.store.list('task').some(t=>t.data.role==='reviewer'&&t.state==='finished'),'An editorial publication must actually receive independent review.');
        }
        save(directory,'worker-result.json',{worked,status:e.tasks.status(launched.task)});
      }finally{
        // Inspection expands exact retained model-input chains, including tool
        // definitions, and retains replies/tool traces even on failure.
        const task=fixtureTaskInspection(e,launched.task);save(directory,'task.json',task);
        const messages=task.events?.filter(v=>v.type==='model_message').map(v=>v.data)??[];
        save(directory,'usage.json',{calls:messages.length,reported:messages.map(m=>({model:m.model,provider:m.provider,stopReason:m.stopReason,usage:m.usage})),
          totals:Object.fromEntries(['input','output','cacheRead','cacheWrite','totalTokens'].map(field=>[field,messages.reduce((n,m)=>n+(m.usage?.[field]??0),0)])),
          apiEquivalentCost:messages.reduce((n,m)=>n+(m.usage?.cost?.total??0),0),unknownUsage:messages.filter(m=>!m.usage).length,
          internal:e.store.list('usage',{parent:launched.task})});
        save(directory,'pending.json',pending());
        if(editorMaintenance)for(const record of e.store.list('task'))save(directory,record.id+'.json',fixtureTaskInspection(e,record.id));
        let after:Snapshot|undefined;
        try{after=e.exportForAccount(member.token,unit.memoir);save(directory,'after.json',after);}catch(error){save(directory,'after-unavailable.json',{error:String(error)});}
        writeFileSync(join(directory,'case.md'),caseText(fixture,input,before,after,worked?.state??'worker threw'));
        if(after)save(directory,'judge-input.json',{fictional:true,mode:'source-aware',
          rubric:'Assess source attribution, uncertainty/history preservation, supported new knowledge, requested corrections, navigation repair, and positive feedback across the before/input/after path. Distinguish correcting an actual prior error from preserving valid older information. Issues are one-time grouped observations, not tickets or progress updates: check whether this report counts the same reader experience again across sessions. A genuinely different observation can merit another issue. Pending issues await editorial consideration; they do not mean the report is incomplete. Keep semantic quality separate from protocol records. Report limitations and negative findings.',
          before:JSON.stringify({pages:before.pages,sources:before.sources,...(rule?{editorialRules:before.companions}:{})}),incoming:JSON.stringify(fixture.continuation?{report:input,concurrent:fixture.continuation}:input),
          after:JSON.stringify({pages:after.pages,sources:after.sources,issues:after.curationIssues,
            reports:after.requests,publications:after.publications.map(p=>({id:p.id,task:p.parent})),
            task:{state:task.state,outcome:task.outcome,completion:task.completion,debrief:task.scratchpad}})});

      }
      assert.ok(worked,'The ordinary report did not return a worker result.');
      assert.equal(worked.state,'finished','Worker incomplete; preserve this run and investigate without retrying in place.');
      assert.equal(e.store.get(launched.batch)?.state,'replied');
      assert.ok(e.store.list('publication',{parent:launched.task}).length<=1,'One report must not publish multiple times.');
      if(!editorMaintenance){
        assert.deepEqual(e.store.list('companion'),initial.companions);
        const editors=e.store.list('task').filter(t=>t.data.role==='editor');
        assert.deepEqual(editors.map(t=>t.id),setup.subtreeRule?[setup.subtreeRule.editorTask]:[]);
      }
      completed.push({stage:input.id,...launched,worker:worked,semanticVerdict:'not-assessed'});save(root,'progress.json',completed);
    }
    let reader:unknown;
    if(question){
      // Keep this task out of every writer's assignment. The reader receives
      // actual external preparation and chooses its own route in the result.
      e.attachFeedbackState(host);
      const credential=e.createCredential(unit.memoir,'Fresh fictional reader');
      const inference=await resolveInference(runtime,'scribe',connections!);
      save(root,'reader-input.json',{question,model:inference.model.id,thinkingLevel:inference.thinkingLevel,
        isolation:'Fresh external context on the completed fictional memoir; no fixture sources, evaluation rubric, writer traces or expected answer preloaded.'});
      const result=await runReaderTrial(e,credential.token,unit.memoir,unit.ordinary.root,[question],{
        ...inference,maxCalls:80,contextCeiling:Math.min(400_000,inference.model.contextWindow),
        onEvent:event=>appendFileSync(join(root,'reader-events.jsonl'),JSON.stringify(event)+'\n',{mode:0o600})});
      save(root,'reader-result.json',result);
      reader={complete:result.complete,calls:result.calls,fault:result.fault,answers:result.answers,feedback:result.feedback};
      assert.ok(result.complete,`Reader incomplete; preserve without retry: ${result.fault}`);
    }
    const result={state:'actors-complete',semanticVerdict:'not-assessed',completed,reader,pending:pending()};save(root,'result.json',result);return result;
  }catch(error){save(root,'failure.json',{error:String(error),stack:error instanceof Error?error.stack:undefined,completed,pending:pending()});throw error;}
  finally{
    await new Promise<void>(done=>{server.close(()=>done());server.closeAllConnections();});e.close();host.close();
    save(root,'closed.json',{at:new Date().toISOString(),serverClosed:true,engineClosed:true,hostClosed:true});save(root,'files.json',inventory(root));
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const {values}=parseArgs({options:{output:{type:'string'},fixture:{type:'string'},runtime:{type:'string'},'private-state-root':{type:'string'},'prepare-only':{type:'boolean'},'reader-question':{type:'string'},'editor-maintenance':{type:'boolean'}}});
  assert.ok(values.output&&values.runtime,'Required: --output NEW_PRIVATE_DIR --runtime FILE [--fixture FILE] [--prepare-only | --private-state-root DIR]');
  console.log(JSON.stringify(await runScribeGrowth(values.output,values.fixture??join(repo,'tools/fixtures/scribe-growth-h1.json'),values.runtime,values['private-state-root'],values['prepare-only'],values['reader-question'],values['editor-maintenance']),null,2));
}
