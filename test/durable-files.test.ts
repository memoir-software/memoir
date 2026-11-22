import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,existsSync,linkSync,mkdirSync,readFileSync,readdirSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hostname} from 'node:os';
import {createAssistantMessageEventStream,type AssistantMessage,type Api,type Model} from '@earendil-works/pi-ai';
import {Engine} from '../src/engine/core.ts';
import {durableFile,durableStorageDirectory} from '../src/durable-files.ts';
import {runDurableWorker,reconcileDurableRunners,type DurableRunnerOptions} from '../src/durable-runner.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {readUnitDescriptor} from '../src/unit-engine.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {setup,fixtureScribe} from './helpers.ts';

const model:Model<Api>={id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const actions:{name:string;arguments:Record<string,string>}[]=[{name:'read',arguments:{page:'sys_index'}},{name:'read',arguments:{page:'sys_report'}},{name:'task_finish',arguments:{outcome:'success',completion:'No change was needed.'}}];
function streamFor(before?:(step:number)=>boolean){
  const seen:any[][]=[];
  const stream:InferenceStream=(_model,context,_options,observe)=>{
    seen.push(JSON.parse(JSON.stringify(context.messages)));
    const step=context.messages.filter(m=>m.role==='toolResult'&&!m.isError).length;
    const out=createAssistantMessageEventStream();
    if(before?.(step))return out;
    const action=actions[step];
    const message:AssistantMessage={role:'assistant',content:action?[{type:'toolCall',id:`call-${step}`,name:action.name,arguments:action.arguments}]:[{type:'text',text:'Done.'}],api:model.api,provider:model.provider,model:model.id,stopReason:action?'toolUse':'stop',timestamp:Date.now(),usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    out.push({type:'done',reason:action?'toolUse':'stop',message});return out;
  };
  return {stream,seen};
}
const options=(storageDir:string,stream:InferenceStream):DurableRunnerOptions=>({model,thinkingLevel:'medium',stream,maxCalls:12,contextCeiling:20000,charge:()=>1,durable:{storageDir,lostRequestCharge:1}});
function bytes(directory:string){return Object.fromEntries(readdirSync(directory).filter(x=>x.endsWith('.sqlite')||x.endsWith('.sqlite-wal')||x.endsWith('.sqlite-shm')).sort().map(name=>[name,readFileSync(join(directory,name)).toString('base64')]));}
async function original(hold=false,zero=false){
  const f=setup(),dir=realpathSync(f.dir),storageDir=join(dir,'custom-runtime');
  const task=fixtureScribe(f.e,f.m.memoir,{assignment:'Conclude the fictional investigation without changes.'},'work').task;
  const abort=new AbortController();let reached!:()=>void;const ready=new Promise<void>(r=>reached=r);
  const normal=streamFor(step=>{if(step===2){reached();return true;}return false;});
  const stream:InferenceStream=hold?(_model,context,_options,observe)=>{
    const step=context.messages.filter(m=>m.role==='toolResult'&&!m.isError).length;
    if(step!==2)return normal.stream(_model,context,_options,observe);
    observe?.({type:'subscription_route'});observe?.({type:'transport_invoked'});observe?.({type:'http_response',status:429});
    const out=createAssistantMessageEventStream();out.push({type:'error',reason:'error',error:{role:'assistant',content:[],api:model.api,provider:model.provider,model:model.id,stopReason:'error',errorMessage:'You exceeded your current quota.',timestamp:Date.now(),usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}});return out;
  }:normal.stream;
  const promise=runDurableWorker(f.e,task,{...options(storageDir,stream),interrupt:abort.signal,...(zero?{acquireStartup:async()=>()=>abort.abort()}: {})});
  if(!hold&&!zero){
    let deadline:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([ready,promise.then(result=>{throw Error(`Runner settled before the intended interruption: ${JSON.stringify(result)}`);}),
        new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error('Runner never reached the intended interruption.')),60000);})]);
    }catch(error){abort.abort();await promise.catch(()=>{});f.e.close();throw error;}
    finally{clearTimeout(deadline);}
    abort.abort();
  }
  const result=await promise;assert.equal(result.state,hold?'paused':'interrupted');
  const runner=f.e.store.get(result.run)!,session=runner.data.session,path=f.path;f.e.close();
  return {dir,storageDir,path,hostPath:f.hostPath,task,run:result.run,session,recorded:runner.data.durable.file,main:bytes(dir),runtime:bytes(storageDir)};
}
function reopen(f:Awaited<ReturnType<typeof original>>){const e=openUnitEngine(f.dir);attachFixtureResources(e,f.hostPath);return e;}

test('same-placement resume uses the host-selected runtime and retains absolute provenance',async()=>{
  const f=await original(),e=reopen(f),script=streamFor();
  try{
    const before=e.store.get(f.run)!.data.durable.file;
    const result=await runDurableWorker(e,f.task,{...options(f.storageDir,script.stream),resumeRun:f.run});
    assert.equal(result.state,'finished');assert.equal(result.run,f.run);
    assert.equal(e.store.get(f.run)!.data.durable.file,before);assert.equal(before,f.recorded);
    assert.equal(e.store.list('session',{parent:f.task}).length,1);assert.equal(e.store.get(f.task)!.data.activeSession,null);
    assert.equal(script.seen[0]!.filter(m=>m.role==='toolResult').length,2,'intact earlier context resumes');
    assert.equal(existsSync(join(f.storageDir,`${f.run}.sqlite`)),false);
  }finally{e.close();}
});

for(const operation of ['resume','reconcile'] as const)test(`${operation} faults missing host-selected context without following retained absolute provenance`,async()=>{
  const f=await original(),selected=join(f.dir,operation),e=reopen(f);mkdirSync(selected);let calls=0;
  try{
    if(operation==='resume')assert.equal((await runDurableWorker(e,f.task,{...options(selected,()=>{calls++;throw Error('must not infer');}),resumeRun:f.run})).state,'fault');
    else assert.deepEqual(reconcileDurableRunners(e,selected,1).faulted,[f.task]);
    assert.equal(calls,0);assert.equal(e.store.get(f.task)!.state,'fault');assert.equal(e.store.list('incident',{state:'active'}).length,1);
  }finally{e.close();}
  assert.deepEqual(bytes(f.storageDir),f.runtime,'recorded predecessor conversation is never touched');
});

test('an interrupted zero-call native runner requires its retained host-selected conversation',async()=>{
  const f=await original(false,true),selected=join(f.dir,'empty-local'),e=reopen(f);mkdirSync(selected);let calls=0;
  try{
    assert.equal(e.store.list('usage',{parent:f.task}).length,0);
    assert.equal((await runDurableWorker(e,f.task,{...options(selected,()=>{calls++;throw Error('must not infer');}),resumeRun:f.run})).state,'fault');
    assert.equal(calls,0);assert.equal(e.store.list('incident',{state:'active'}).length,1);
  }finally{e.close();}
  assert.deepEqual(bytes(f.storageDir),f.runtime);
});

test('native reconciliation finds and cleans only the selected host directory',async()=>{
  const f=await original(),e=reopen(f);
  try{
    assert.deepEqual(reconcileDurableRunners(e,f.storageDir,1).orphans,[f.run]);
    assert.equal(e.store.list('incident').length,0);assert.ok(existsSync(join(f.storageDir,`${f.run}.sqlite`)));
    e.tasks.failTask(f.task,'Fictional operator conclusion.');
    assert.deepEqual(reconcileDurableRunners(e,f.storageDir,1).removed,[f.run]);
    assert.equal(existsSync(join(f.storageDir,`${f.run}.sqlite`)),false);
  }finally{e.close();}
});

for(const owner of [{pid:process.pid,host:hostname()},{pid:1,host:'different-fictional-host'}])test(`native runner preserves process ownership guard (${owner.host===hostname()?'same host':'different host'})`,async()=>{
  const f=await original(),e=reopen(f);let calls=0;
  try{
    const r=e.store.get(f.run)!;r.data.owner=owner;e.store.put(r);
    await assert.rejects(runDurableWorker(e,f.task,{...options(f.storageDir,()=>{calls++;throw Error('must not infer');}),resumeRun:f.run}),{code:owner.host===hostname()?'runner_busy':'runner_host'});assert.equal(calls,0);
  }finally{e.close();}
});

test('authentic copied native files do not authorize a writer at a different directory',async()=>{
  const f=await original(),dir=join(f.dir,'unauthorized-copy');mkdirSync(dir);
  copyFileSync(f.path,join(dir,'unit.sqlite'));copyFileSync(join(f.dir,'unit.json'),join(dir,'unit.json'));
  const before=bytes(dir),descriptor=readUnitDescriptor(dir);
  assert.throws(()=>new Engine(join(dir,'unit.sqlite'),undefined,{unit:descriptor}),{code:'unit_fenced'});
  assert.deepEqual(bytes(dir),before);assert.deepEqual(bytes(f.dir),f.main);assert.deepEqual(bytes(f.storageDir),f.runtime);
});

test('runtime roots, main files and SQLite sidecars cannot be symlink or hardlink aliases',()=>{
  const f=setup();f.e.close();const root=realpathSync(f.dir),target=join(root,'target');mkdirSync(target);
  const linkedRoot=join(root,'root-link');symlinkSync(target,linkedRoot);assert.throws(()=>durableStorageDirectory(linkedRoot),{code:'durable_file_path'});
  const sentinel=join(root,'sentinel');writeFileSync(sentinel,'retained predecessor bytes');
  for(const suffix of ['','-wal','-shm','-journal']){
    const dir=join(root,`case-${suffix||'main'}`);mkdirSync(dir);symlinkSync(sentinel,join(dir,`run_test.sqlite${suffix}`));
    assert.throws(()=>durableFile(dir,'run_test'),{code:'durable_file_path'});
  }
  const hard=join(root,'hard');mkdirSync(hard);linkSync(sentinel,join(hard,'run_test.sqlite'));assert.throws(()=>durableFile(hard,'run_test'),{code:'durable_file_path'});
  for(const run of ['../escape','a/b','a\\b','..','', '\u0000'])assert.throws(()=>durableFile(target,run),{code:'durable_file_path'});
  assert.equal(readFileSync(sentinel,'utf8'),'retained predecessor bytes');
});
