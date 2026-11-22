import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import type {Engine} from '../src/engine/core.ts';
import {LocalProcessing,type HeldTask} from '../src/local-processing.ts';
import {exitStatus} from '../src/local-process.ts';
import {fixtureConfig,scriptedExecutor} from './fixtures/local-processing-script.ts';
import {prepare,sendMemory} from './helpers.ts';
import {initializeProcessingUnit,fundProcessingUnit,setProcessingResource,openProcessingUnit,processingHostState} from './fixtures/native-processing.ts';

const key=()=>crypto.randomUUID(),pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function until(check:()=>boolean){const began=Date.now();while(!check()){if(Date.now()-began>60_000)throw Error('Fixture state timeout');await pause(10);}}
function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-task-hold-'))),dir=join(root,'shared'),otherDir=join(root,'private');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const shared=initializeProcessingUnit(dir,'Shared workshop','Alice'),other=initializeProcessingUnit(otherDir,'Private workshop','Bob');
  for(const directory of [dir,otherDir]){setProcessingResource(directory,fixtureConfig.resource,true);fundProcessingUnit(directory,100000,key());}
  return {dir,otherDir,shared,other};
}
function intake(directory:string,text:string){
  const e=openProcessingUnit(directory);
  try{const credential=JSON.parse(readFileSync(join(directory,'connection.json'),'utf8')).token;
    const s=e.contexts.open(credential,key());prepare(e,s.token,s.entry);const memoir=e.store.get(s.session)!.memoir,index=e.store.get(memoir)!.data.index;prepare(e,s.token,index);
    return sendMemory(e,s.token,text,{source:{title:'Fictional statement',content:text}}).batch;
  }finally{e.close();}
}
const alarming=(batch:string,called:string[])=>scriptedExecutor({buildActions:(e,task)=>{
  const work=e.store.get(task)!;if(work.data.batch!==batch)return undefined;
  assert.equal(work.data.role,'report','The fault injector must run in the admitted native report.');called.push(task);
  return [()=>({name:'session_alarm',arguments:{reason:'Fictional engine fault raised by the scripted scribe.'}})];
}});
const batchTask=(e:Engine,batch:string)=>e.store.list('task').find(t=>t.data.batch===batch);

test('a native task alarm pauses its unit\'s processing while intake continues, another unit finishes and both existing watches remain active',async t=>{
  const f=fixture(t),holds:HeldTask[]=[],called:string[]=[],shared=intake(f.dir,'The shared workshop closes at 17:00.'),other=intake(f.otherDir,'The private workshop closes at 17:00.');
  const p=new LocalProcessing(f.dir,fixtureConfig,alarming(shared,called),{unitHostState:processingHostState(f.dir),onHold:h=>holds.push(h)});
  const q=new LocalProcessing(f.otherDir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(f.otherDir)});
  let ended=false;const watching=p.watch().then(r=>{ended=true;return r;}),otherWatching=q.watch();
  try{
    await until(()=>batchTask(p.engine,shared)?.state==='fault'&&q.engine.store.get(other)!.state==='replied');
    const faulted=batchTask(p.engine,shared)!;assert.deepEqual(called,[faulted.id]);assert.equal(faulted.data.role,'report');
    assert.equal(ended,false);assert.deepEqual(holds.map(h=>({task:h.task,memoir:h.memoir,reason:h.reason})),[{task:faulted.id,memoir:f.shared.memoir,reason:'fault'}]);
    // Sending still works; the task's incident holds processing of the request.
    const held=intake(f.dir,'A later shared statement.');
    const later=intake(f.otherDir,'The private workshop still closes at 17:00.');await until(()=>q.engine.store.get(later)!.state==='replied');
    assert.equal(p.engine.store.get(shared)!.state,'pending');assert.equal(p.engine.store.get(held)!.state,'pending');assert.equal(p.engine.store.list('task').filter(t=>t.data.role==='report').length,1);
    assert.equal(p.engine.store.get(faulted.id)!.state,'fault');assert.equal(p.engine.store.list('runner',{parent:faulted.id})[0]!.state,'fault');assert.equal(ended,false);
    p.stop();const result=await watching;
    assert.equal(result.reason,'operator_stop');assert.deepEqual(result.errors,[]);assert.equal(exitStatus(result),0);assert.equal(result.held.length,1);
    assert.equal(result.attention.incidents.count,1);assert.equal(result.attention.incidents.first[0].task,faulted.id);assert.equal(result.attention.inferenceAttention.count,0);assert.equal(result.attention.unknownUsage.count,0);
    assert.ok(p.engine.store.list('message').some(m=>m.data.kind==='execution-failure'));
    assert.equal(q.engine.store.get(shared),undefined);assert.equal(p.engine.store.get(other),undefined);
  }finally{p.stop();q.stop();await Promise.all([watching,otherWatching]);await p.close();await q.close();}
});

test('a native unit task alarm holds a new processor\'s work while another unit and its released CLI remain usable',async t=>{
  const f=fixture(t),called:string[]=[],shared=intake(f.dir,'The shared workshop closes at 17:00.'),other=intake(f.otherDir,'The private workshop closes at 17:00.');
  const first=new LocalProcessing(f.dir,fixtureConfig,alarming(shared,called),{unitHostState:processingHostState(f.dir)});let faulted='';
  try{const result=await first.drain();assert.equal(result.reason,'drained');assert.equal(result.attention.incidents.count,1);faulted=batchTask(first.engine,shared)!.id;assert.deepEqual(called,[faulted]);assert.equal(first.engine.store.get(faulted)!.data.role,'report');assert.equal(first.engine.store.get(shared)!.state,'pending');}finally{await first.close();}
  // A new processor neither relaunches the faulted task nor starts the held request.
  const again=new LocalProcessing(f.dir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(f.dir)});
  try{const result=await again.drain();assert.equal(result.attention.incidents.count,1);assert.equal(again.engine.store.get(faulted)!.state,'fault');assert.equal(again.engine.store.get(shared)!.state,'pending');
    assert.equal(again.engine.store.list('task').filter(t=>t.data.role==='report').length,1);}finally{await again.close();}
  const p=new LocalProcessing(f.otherDir,fixtureConfig,scriptedExecutor(),{unitHostState:processingHostState(f.otherDir)});
  try{const result=await p.drain();assert.equal(result.reason,'drained');assert.deepEqual(result.errors,[]);assert.equal(result.attention.incidents.count,0);assert.equal(p.engine.store.get(other)!.state,'replied');assert.equal(p.engine.store.get(faulted),undefined);}finally{await p.close();}
  const path=join(f.otherDir,'processing.json');writeFileSync(path,JSON.stringify({...fixtureConfig,runtime:resolve('runtime.json'),privateStateRoot:join(f.otherDir,'absent-provider-state')}),{mode:0o600});
  const child=spawn(process.execPath,['src/local-process.ts','watch','--unit',f.otherDir,path,'--host-state',processingHostState(f.otherDir)],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',c=>stdout+=c);child.stderr.on('data',c=>stderr+=c);const exited=new Promise<number|null>(r=>child.on('exit',r));
  try{await until(()=>stdout.includes('"processing":"ready"'));assert.equal(child.exitCode,null,stderr);child.kill('SIGTERM');assert.equal(await exited,0,stderr);assert.match(stdout,/"reason": "operator_stop"/);assert.equal(existsSync(join(f.otherDir,'processing-owner.json')),false);}finally{if(child.exitCode===null)child.kill('SIGKILL');}
});
