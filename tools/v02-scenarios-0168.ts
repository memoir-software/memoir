/** The #552 scenarios against the 0.1.68 release (b01da52): the same person
 * turns, assistant and checks, with that checkout's own server, tool surface
 * and scribes. tools/v02-scenarios.ts `run --baseline CHECKOUT` starts this
 * file once per scenario, so the baseline's modules load in a process of
 * their own, as session-cost --baseline does:
 *   node tools/v02-scenarios-0168.ts CHECKOUT OUTPUT PRIVATE_STATE_ROOT WORKLOAD SCENARIO
 * What differs between the versions, and why:
 * - 0.1.68 sends each request alone: a `save` is one memory request with its
 *   information and source, `requestDraft`/`requestRelease` an issue. A
 *   request reads as a batch of one item without per-item confirmation.
 * - The endpoint gets `x-memoir-hooks: none`: the scenario host has no hooks,
 *   so 0.1.68 teaches saving directly instead of `note`.
 * - Scribes run under 0.1.68's own supervisors (memory, issue,
 *   reorganization with its reviewers, and paused runs), one memory scribe
 *   at a time per memoir, its LocalProcessing default; the background editor
 *   and dated reviews do not run, as in the 0.2 harness. */
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import type {AssistantMessage} from '@earendil-works/pi-ai';
import {seed,scenarios,runScenario,runMode,chat,key,minute,tally,add,log,setVerbose,
  type Conversation,type MakeWorld,type SentBatch,type Snapshot,type Usage,type View,type World} from './v02-scenarios.ts';

const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;

/** A world factory on CHECKOUT, whose scribes use the private state ROOT. */
export async function baselineWorld(checkout:string,root:string):Promise<MakeWorld>{
  const load=(path:string)=>import(pathToFileURL(join(checkout,path)).href);
  const [{Engine},{loadSystem},{createMemoryService},{loadRuntimeConfig},{localConnections},{runConfiguredWorker},
    {MemorySupervisor},{IssueSupervisor},{ReorganizationSupervisor},{WorkerSupervisor},{conversationFromText},{builtinModels}]=await Promise.all(
    ['src/engine.ts','src/system.ts','src/memory-service.ts','src/runtime-config.ts','src/local-connections.ts','src/configured-runner.ts',
      'src/memory-supervisor.ts','src/issue-supervisor.ts','src/reorganization-supervisor.ts','src/supervisor.ts','src/conversation-id.ts',
      'node_modules/@earendil-works/pi-ai/dist/providers/all.js'].map(load));
  // The baseline's own runtime.json: the same scribe workloads as this branch's.
  const runtime=loadRuntimeConfig(pathToFileURL(join(checkout,'runtime.json'))),connections=localConnections(runtime,resolve(root),builtinModels());
  return async(directory,mode,options={})=>{
    if(mode.kind!=='run')throw Error('The 0.1.68 baseline runs only with real models.');
    let offset=0;const now=()=>new Date(Date.now()+offset).toISOString();
    const e=new Engine(join(directory,'memory.sqlite'),now);e.installSystem(loadSystem());
    const m=e.found('Fictional Alder print workshop',key());
    const owner=e.createAccount(m.memoir,'Fictional owner Rosa',true),contributor=e.createAccount(m.memoir,'Fictional apprentice Tomas');
    e.fund(m.memoir,10_000_000,key());
    e.setResource('fictional-trial',true);
    // The same starting memory as seedTrial, through 0.1.68's writing and publication.
    const prepare=(token:string,page:string)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);};
    const reader=e.openSession(owner.token,'scripted-fixture-source');prepare(reader.token,reader.entry);
    const source=e.sourceAdmit(reader.token,m.memoir,'Scripted fictional starting-memory fixture',JSON.stringify(seed,null,2),key()).source;
    const fixture=e.launchWorker(m.memoir,'memory',{assignment:'Scripted setup: establish the supplied fictional starting memory before the actual-model trial.'},key()).task;
    const session=e.startTask(fixture,key(),key());prepare(session.token,session.entry);for(const p of session.required)prepare(session.token,p);prepare(session.token,m.index);
    e.sourceRead(session.token,source);
    const ids=seed.pages.map(p=>e.draft(session.token,null,markdown(p.title,p.body),key()).page as string);
    e.draft(session.token,m.index,markdown('Index',[seed.indexBody,...seed.pages.map((p,i)=>`[[${ids[i]}]] ${p.opener}`)].join('\n\n')),key());
    e.publish(session.token,e.review(session.token,'Establish fictional starting memory','Scripted setup before model inference; retain the supplied equipment guidance and its route.',[source],key()).token,key());
    e.finish(session.token,'success','Scripted fictional starting memory established.',key());
    const pages=Object.fromEntries(seed.pages.map((p,i)=>[p.title,ids[i]]));
    const memoirs=[m.memoir,m.editor,m.guidance];
    for(const memoir of memoirs)e.configureInternalExecution(memoir,'fictional-trial',!!options.testMode);
    const server=createMemoryService(e,{testMode:options.testMode});server.listen(0,'127.0.0.1');await once(server,'listening');
    const endpoint=`http://127.0.0.1:${server.address().port}/v1/mcp`;
    const errors:unknown[]=[],tasks:string[]=[],scribes=new Map<string,Usage>(),running=new Map<string,Promise<unknown>>();
    const durable={storageDir:join(directory,'durable'),lostRequestCharge:1};
    // As LocalProcessing.run: one execution per task, and a pending successor after a handoff starts afresh.
    const run=(task:string,resumeRun?:string):Promise<unknown>=>{
      const old=running.get(task);
      if(old)return !resumeRun&&e.taskStatus(task).state==='pending'?old.then(r=>e.taskStatus(task).state==='pending'?run(task):r):old;
      if(!tasks.includes(task))tasks.push(task);const usage=scribes.get(task)??tally();scribes.set(task,usage);
      log({started:task,role:e.store.get(task).data.role});
      const charge=(message:AssistantMessage)=>{add(usage,message);return message.stopReason==='error'||message.stopReason==='aborted'?null:1;};
      const execution=runConfiguredWorker(e,task,runtime,connections,{maxCalls:150,contextCeiling:200000,responseReserve:16000,testMode:!!options.testMode,durable,resumeRun,charge,callAllocationBound:1})
        .then((result:unknown)=>{log({finished:task,state:e.store.get(task).state,calls:usage.calls,cost:usage.cost});return result;})
        .finally(()=>running.delete(task));
      running.set(task,execution);return execution;
    };
    const onError=(id:string,error:unknown)=>{errors.push({id,error:String(error)});log({supervisorError:id,error:String(error)});};
    const supervisors=[...memoirs.flatMap(memoir=>[new MemorySupervisor(e,memoir,100_000,run,onError),new IssueSupervisor(e,memoir,100_000,run,onError),
      new ReorganizationSupervisor(e,memoir,100_000,run,onError)]),new WorkerSupervisor(e,run,onError,new Set(memoirs))];
    const reconcile=async()=>{await Promise.all(supervisors.map(s=>s.reconcile()));await Promise.all(supervisors.map(s=>s.idle()));};
    /** Unfinished scribe tasks and sent requests no task has answered. */
    const pendingWork=()=>[
      ...memoirs.flatMap(memoir=>e.store.list('task',{memoir})).filter((t:any)=>t.data.role!=='external'&&!['finished','failed','stopped'].includes(t.state)).map((t:any)=>({id:t.id,role:t.data.role,state:t.state,task:t.id})),
      ...memoirs.flatMap(memoir=>e.store.list('message',{memoir,state:'pending'})).filter((r:any)=>['memory','issue','owner-commission'].includes(r.data.kind)).map((r:any)=>({id:r.id,kind:r.data.kind,task:r.data.claim}))];
    const label=(memoir:string)=>memoir===m.memoir?'memoir':memoir===m.editor?'editor':memoir;
    const snapshot=(memoir:string):Snapshot=>Object.fromEntries(e.store.list('page',{memoir,state:'active'}).map((p:any)=>[p.id,{title:p.data.title,parent:p.data.parent,body:p.data.body}]));
    const feedback=():{text:string;role:string}[]=>e.store.list('developer-feedback').map((f:any)=>({text:f.data.text as string,role:(f.data.role??'external') as string}));
    const view:View={
      batches(cs?:Conversation[]):SentBatch[]{
        const accounts=cs&&new Set(cs.map(c=>c.account));
        return memoirs.flatMap(memoir=>e.store.list('message',{memoir})).filter((r:any)=>['memory','issue'].includes(r.data.kind)&&!['draft','withdrawn'].includes(r.state)&&(!accounts||accounts.has(r.data.sender)))
          .map((r:any)=>({id:r.id,kind:r.data.kind,memoir:label(r.memoir),state:r.state,items:[{text:r.data.information}],
            sources:r.data.sources.map((id:string)=>{const s=e.store.get(id);return {id,title:s.data.description,content:s.data.content};}),
            task:r.data.reply?.task??r.data.claim??undefined,reply:r.data.reply?.text}));
      },
      pages:memoir=>snapshot(memoir==='memoir'?m.memoir:m.editor),
      outcomes:()=>e.store.list('message',{memoir:m.memoir}).filter((r:any)=>r.data.kind==='editor-outcome').map((r:any)=>({disposition:r.data.disposition,text:r.data.information})),
      // One external conversation per scenario that reflects: its feedback is the external role's.
      feedback:()=>({mine:feedback().filter(f=>f.role==='external').map(f=>f.text),all:feedback()}),
      held:()=>[],
      task:id=>{const r=e.store.get(id);return {role:r.data.role,state:r.state,outcome:r.data.outcome};},
      // A launch is an owner_scribe_draft the owner then released.
      launches:cs=>cs.flatMap(c=>c.calls).filter(k=>k.command==='owner_scribe_draft'&&!k.isError).map(k=>{
        let request:string|undefined;try{request=JSON.parse(k.text.split('\n')[0]).request;}catch{}
        return {...k.arguments,released:!!request&&e.store.get(request)?.state!=='draft'};
      }).filter(a=>a.released),
      ownerResults:task=>e.store.list('message').filter((r:any)=>r.data.kind==='owner-commission'&&r.data.reply?.task===task).map((r:any)=>r.data.reply.text),
      dump:()=>({messages:e.store.list('message'),feedback:e.store.list('developer-feedback')}),
    };
    const x:World={version:'0.1.68',owner,contributor,pages,connect:async(token:string)=>({endpoint,token}),mode,errors,tasks,scribes,turnLimit:options.turnLimit??40,
      headers:{'x-memoir-hooks':'none'},contextFromText:conversationFromText,conversations:[],observations:[],view,now,
      chat:(who,label,script)=>chat(x,who,label,script),
      async idle(minutes){offset+=minutes*minute;await reconcile();},
      async settle(ms=45*minute){
        const deadline=Date.now()+ms;
        for(;;){
          await reconcile();
          const pending=pendingWork();
          if(!pending.length)return true;
          const failed=new Set(errors.map((r:any)=>r.id));
          if(Date.now()>deadline||pending.every(w=>failed.has(w.id)||failed.has(w.task))){x.observe('settled',false,{pending,errors});return false;}
          await new Promise(r=>setTimeout(r,2000));
        }
      },
      observe(name,pass,detail){x.observations.push({name,pass,detail});log({observe:name,pass});},
      async close(){for(const s of supervisors)s.dispose();await Promise.allSettled(running.values());
        await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});e.close();}};
    await reconcile();
    return x;
  };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [checkout,output,root,workload,name]=process.argv.slice(2);
  if(!checkout||!output||!root||!workload||!name)throw Error('Usage: node tools/v02-scenarios-0168.ts CHECKOUT OUTPUT PRIVATE_STATE_ROOT WORKLOAD SCENARIO');
  const scenario=scenarios.find(s=>s.name===name);
  if(!scenario||scenario.versions?.includes('0.1.68')===false)throw Error(`Scenario ${name} does not apply to 0.1.68.`);
  setVerbose(true);
  await runScenario(scenario,await runMode(root,workload),resolve(output),await baselineWorld(resolve(checkout),root));
  // The server's waits and timers must not hold the process open.
  process.exit(0);
}
