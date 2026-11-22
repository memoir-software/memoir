import {attachFixtureResources} from './helpers.ts';
// The Pi Durable upgrade contract (D-518): run this crash drill, after reading
// the changelog's breaking changes, before bumping the pinned Pi packages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync,mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createAssistantMessageEventStream,createModels,type AssistantMessage} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {apiKeyConnection} from '../src/api-key-connection.ts';
import type {InferenceStream} from '../src/inference-attempt.ts';
import {Engine} from '../src/engine/core.ts';
import {setup,fixtureScribe} from './helpers.ts';
import {setupUnit} from './native-helpers.ts';
import {runDurableWorker} from '../src/durable-runner.ts';
import {durableBody,durableScript,fictionalModel} from './pi-durable-fixture.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import {updateUnit} from '../src/local-update.ts';
import {loadSystem} from '../src/system.ts';
import {ContextAdmission} from '../src/context.ts';
import {resolveHandle} from '../src/handles.ts';

const assignment='Add the fictional fog observation to the index.';
const events=(e:Engine,task:string,type:string)=>e.store.db.prepare('SELECT data FROM events WHERE subject=? AND type=? ORDER BY seq').all(task,type).map(r=>JSON.parse(String(r.data)));
const receipts=(e:Engine,session:string,operation:string)=>e.store.db.prepare('SELECT key FROM receipts WHERE actor=? AND input LIKE ?').all(session,`["${operation}"%`).length;
/** Read the durable file directly, as an operator would after a crash. */
function durable(storageDir:string) {
  const [file]=readdirSync(storageDir).filter(f=>f.endsWith('.sqlite'));
  const db=new DatabaseSync(join(storageDir,file!),{readOnly:true});
  try{
    const live=db.prepare("SELECT json_extract(record,'$.kind') AS kind,json_extract(record,'$.state.checkpoint.phase') AS phase FROM tasks WHERE status!='terminal'").all() as {kind:string;phase:string}[];
    const entries=db.prepare("SELECT json_extract(record,'$.kind') AS kind,json_extract(record,'$.model') AS model FROM entries ORDER BY id").all()
      .map(r=>({kind:String(r.kind),message:JSON.parse(String(r.model??'[]'))[0]}));
    return {live,entries};
  }finally{db.close();}
}

test('a Pi Durable worker survives kills mid-tool and mid-request without lost or repeated effects, and switches model on resume',()=>{
  const {e,m,dir,path,hostPath}=setup();
  const t=fixtureScribe(e,m.memoir,{assignment},'worker');e.close();
  const storageDir=join(dir,'durable');
  const child=(model:string,crash?:object)=>{
    const r=spawnSync(process.execPath,[join(import.meta.dirname,'pi-durable-child.ts'),JSON.stringify({path,hostPath,storageDir,task:t.task,index:m.index,model,crash})],{encoding:'utf8',timeout:120000});
    if(crash)assert.equal(r.signal,'SIGKILL',r.stderr+'\n'+r.stdout);else assert.equal(r.status,0,r.stderr);
    return r.stdout.trim().split('\n').map(line=>JSON.parse(line)).at(-1);
  };
  const inspect=(fn:(e:Engine)=>void)=>{const e=openUnitEngine(dirname(path));attachFixtureResources(e,hostPath);try{fn(e);}finally{e.close();}};

  // 1. Killed after draft_write committed in Memoir, before Pi Durable recorded
  // its result: the tool task is left in its intent phase.
  child('model-a',{at:'after_operation',tool:'draft_write'});
  let session='';
  inspect(e=>{session=e.store.get(t.task)!.data.activeSession;assert.equal(e.store.list('draft',{state:'active'}).length,1);assert.equal(receipts(e,session,'draft'),1);});
  assert.deepEqual(durable(storageDir).live.map(x=>`${x.kind}:${x.phase}`).sort(),['pi.generation:tools','pi.tool:execute']);

  // 2. The resume reruns draft_write (replay-safe): Memoir returns the stored
  // result for the same call ID. Then the process dies mid model request,
  // after a partial answer was committed.
  child('model-a',{at:'mid_request',step:5});
  inspect(e=>{assert.equal(e.store.list('draft',{state:'active'}).length,1);assert.equal(receipts(e,session,'draft'),1);
    assert.equal(e.store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='usage' AND state='unknown'").get()!.n,1);});
  assert.deepEqual(durable(storageDir).live.map(x=>`${x.kind}:${x.phase}`),['pi.generation:request']);

  // 3. Resume under another model. The cut-off request was pinned to model-a,
  // which is no longer configured: Pi Durable fails it with no_model and the
  // session continues on model-b. This process dies before publication_commit
  // runs, so nothing was published.
  child('model-b',{at:'before_operation',tool:'publication_commit'});
  inspect(e=>assert.equal(e.store.list('publication').length,0));
  const {entries}=durable(storageDir);
  const results=entries.filter(x=>x.kind==='pi.tool-result').map(x=>x.message.toolCallId);
  assert.equal(new Set(results).size,results.length,'one recorded result per tool call');
  assert.ok(entries.some(x=>x.kind==='pi.assistant'&&x.message.stopReason==='aborted'&&x.message.model==='model-a'),'the cut-off partial is kept as an aborted answer');
  assert.ok(entries.some(x=>x.kind==='pi.assistant'&&x.message.model==='model-b'));

  // 4. The last resume runs publication_commit once and finishes.
  const result=child('model-b');
  assert.equal(result.state,'finished');
  inspect(e=>{
    assert.equal(e.store.get(result.run)!.data.session,session,'all crash resumes keep the original session');
    assert.equal(e.store.list('publication').length,1);assert.equal(receipts(e,session,'publish'),1);
    const body=e.store.get(m.index)!.data.body as string;assert.equal(body.split(durableBody).length,2,'published exactly once');
    assert.equal(body,durableBody);
    // Eight answered requests plus the one cut off mid-stream, each charged once.
    const usage=e.store.db.prepare("SELECT state,json_extract(data,'$.amount') AS amount FROM records WHERE kind='usage' AND parent=?").all(t.task);
    assert.equal(usage.length,9);assert.ok(usage.every(u=>u.state==='known'&&u.amount===1));assert.equal(e.store.get(t.task)!.data.spent,9);
    assert.equal(events(e,t.task,'interrupted_call_settled').length,1);
    const models=events(e,t.task,'model_request').map(r=>r.model);
    assert.deepEqual(models,['model-a','model-a','model-a','model-a','model-a','model-a','model-b','model-b','model-b']);
    assert.equal(events(e,t.task,'durable_model_change').length,1);
    const runner=e.store.get(result.run)!;assert.equal(runner.state,'finished');assert.equal(runner.data.owner,null);
    assert.equal(e.store.list('incident').length,0);
  });
  assert.deepEqual(readdirSync(storageDir),[],'the durable file is deleted once the session ends');
});

test('a kill right after task_finish committed leaves nothing to resume and no alarm',()=>{
  const {e,m,dir,path,hostPath}=setup();
  const t=fixtureScribe(e,m.memoir,{assignment},'worker');e.close();
  const storageDir=join(dir,'durable');
  const child=(crash?:object)=>spawnSync(process.execPath,[join(import.meta.dirname,'pi-durable-child.ts'),JSON.stringify({path,hostPath,storageDir,task:t.task,index:m.index,model:'model-a',crash})],{encoding:'utf8',timeout:120000});
  assert.equal(child({at:'after_operation',tool:'task_finish'}).signal,'SIGKILL');
  const resumed=child();assert.equal(resumed.status,0,resumed.stderr);
  assert.equal(JSON.parse(resumed.stdout.trim().split('\n').at(-1)!).state,'finished');
  const after=openUnitEngine(dirname(path));attachFixtureResources(after,hostPath);try{
    assert.equal(after.store.get(t.task)!.state,'finished');assert.equal(after.store.list('publication').length,1);assert.equal(after.store.list('incident').length,0);
  }finally{after.close();}
  assert.deepEqual(readdirSync(storageDir),[]);
});

for(const committed of [false,true])test(`an instruction update ${committed?'replays a committed tool result':'defers an unexecuted tool and survives a second near-capacity resume'}`,()=>{
  const f=setupUnit(undefined,{systemPages:loadSystem()}),{e,m,dir,path}=f,hostPath=join(f.root,'host.sqlite'),instance=dir,storageDir=join(instance,'durable'),capture=join(f.root,'request.json');
  attachFixtureResources(e,hostPath);e.setResource('simulation',true);
  const t=fixtureScribe(e,m.memoir,{assignment},'worker');e.close();
  const child=(crash?:object,contextCeiling=100000)=>{
    const r=spawnSync(process.execPath,[join(import.meta.dirname,'pi-durable-child.ts'),JSON.stringify({path,hostPath,storageDir,task:t.task,index:m.index,model:'model-a',crash,contextCeiling,capture,instructionUpdate:true})],{encoding:'utf8',timeout:120000});
    if(crash)assert.equal(r.signal,'SIGKILL',r.stderr+'\n'+r.stdout);else assert.equal(r.status,0,r.stderr);
    return r.stdout.trim().split('\n').map(line=>JSON.parse(line)).at(-1);
  };
  const inspect=(fn:(e:Engine)=>void)=>{const e=openUnitEngine(dirname(path));attachFixtureResources(e,hostPath);try{fn(e);}finally{e.close();}};
  child({at:committed?'after_operation':'before_operation',tool:'draft_write'});
  let session='';
  inspect(e=>{session=e.store.get(t.task)!.data.activeSession;assert.equal(receipts(e,session,'draft'),committed?1:0);});
  // Use the real stopped-instance update, preserving the durable session and
  // history while adding required preparation that was not in its old input.
  const marker='Revised fictional release preparation: preserve the keeper\'s attribution.';
  const originalTeaching=loadSystem();assert.equal(originalTeaching.filter(p=>p.name==='report').length,1);
  const teaching=[...originalTeaching.map(p=>p.name==='report'?{...p,requires:[...(p.requires??[]),'release-check']}:p),
    {name:'release-check',title:'Release check',parent:null,requires:[],body:marker+'\n'+('Fictional preparation. '.repeat(150))}];
  const updated=updateUnit(instance,{teaching});assert.deepEqual(updated.failedTasks,[]);
  const nextStep=committed?5:4;
  child({at:'request_seen',step:nextStep});
  const context=JSON.parse(readFileSync(capture,'utf8')),messages=context.messages;
  const instructionInputs=messages.filter((m:any)=>m.role==='user'&&typeof m.content==='string'&&m.content.includes('requiredReads')&&m.content.includes('sys_release-check'));
  assert.equal(instructionInputs.length,1,'changed preparation is named once for explicit reading before another action');
  assert.ok(!JSON.stringify(messages).includes(marker),'resume does not preload a changed page body');
  const results=messages.filter((m:any)=>m.role==='toolResult'&&m.toolName==='draft_write');
  assert.equal(results.length,1);
  const result=JSON.parse(results[0].content[0].text);
  if(committed){
    assert.equal(results[0].isError,false,'replay reports the actual committed effect');
    assert.equal(result.error,undefined);
    inspect(e=>{
      assert.equal(receipts(e,session,'draft'),1);
      const receipt=e.store.db.prepare('SELECT output FROM receipts WHERE actor=? AND input LIKE ?').get(session,'["draft"%')!;
      // The receipt keeps the page's ID and revision; the worker reads them by name and handle.
      const stored=JSON.parse(String(receipt.output));
      assert.deepEqual({...result,revision:resolveHandle(e.store,result.revision)},{...stored,page:'index'});
    });
  }else{
    assert.equal(result.error,'instructions_updated');assert.equal(results[0].isError,true);
    inspect(e=>{assert.equal(receipts(e,session,'draft'),0);assert.equal(e.store.list('draft',{state:'active'}).length,0);});
    // The refreshed input is already in this intact durable context. Leave
    // room for the actual pending request, but not another copy of that input.
    const last=messages.findLastIndex((m:any)=>m.role==='assistant'&&!['error','aborted'].includes(m.stopReason)&&m.usage.totalTokens>0);
    const admission=new ContextAdmission(100000,1000);
    admission.observe(messages.slice(0,last+1),messages[last].usage.totalTokens);
    const ceiling=admission.inspect(messages).inputAllowance+4596;
    const bounded=new ContextAdmission(ceiling,Math.min(4096,Math.floor(ceiling/10)));
    bounded.observe(messages.slice(0,last+1),messages[last].usage.totalTokens);
    assert.equal(bounded.inspect(messages).admitted,true);
    // The metadata notice is now small; verify it is not repeated even when
    // another copy would fit in the reserved context room.
    child({at:'request_seen',step:nextStep},ceiling);
    const second=JSON.parse(readFileSync(capture,'utf8'));
    assert.equal(second.messages.filter((m:any)=>m.role==='user'&&typeof m.content==='string'&&m.content.includes('requiredReads')&&m.content.includes('sys_release-check')).length,1);
  }
  const finished=child();assert.equal(finished.state,'finished');
  const completed=JSON.parse(readFileSync(capture,'utf8'));
  assert.equal(completed.messages.filter((m:any)=>m.role==='toolResult'&&m.toolName==='read'&&!m.isError&&JSON.parse(m.content[0].text).page==='sys_release-check').length,1,'the actor consumes the changed page once and advances');
  inspect(e=>{
    assert.equal(e.store.get(finished.run)!.data.session,session,'the teaching update preserves the session');
    assert.equal(receipts(e,session,'draft'),1);assert.equal(receipts(e,session,'publish'),1);
    assert.equal(e.store.list('publication').length,1);assert.equal(e.store.list('incident').length,0);
    assert.equal(e.store.get(m.index)!.data.body.split(durableBody).length,2);
    assert.equal(e.store.get(m.index)!.data.body,durableBody);
  });
});

test('a funding pause keeps the durable conversation and the same session continues after funding returns',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment},'worker');
    const storageDir=join(dir,'durable');let calls=0;
    const options={model:fictionalModel('model-a'),stream:durableScript(e.store.get(m.index)!.data.name,e.store.get(m.index)!.data.title),thinkingLevel:'medium' as const,maxCalls:20,contextCeiling:100000,durable:{storageDir,lostRequestCharge:1},
      // The third answer spends the whole memoir budget.
      charge:()=>++calls===3?e.store.get(`budget:${m.memoir}`)!.data.balance:1};
    const paused=await runDurableWorker(e,t.task,options);
    assert.equal(paused.state,'paused');assert.equal(paused.reason,'resource_pause');assert.equal(e.store.get(paused.run)!.state,'paused');
    assert.ok(existsSync(join(storageDir,`${paused.run}.sqlite`)));
    const session=e.store.get(t.task)!.data.activeSession;
    e.fund(m.memoir,100000,'refill');
    const resumed=await runDurableWorker(e,t.task,options);
    assert.equal(resumed.state,'finished');assert.equal(resumed.run,paused.run);
    assert.equal(e.store.get(paused.run)!.data.session,session,'the same session, reading credit included, continued');
    assert.equal(e.store.list('publication').length,1);assert.equal(receipts(e,session,'draft'),1);
    assert.equal(readdirSync(storageDir).length,0);
  }finally{e.close();}
});

test('a model that stops twice without a tool call gets one reminder, then the host raises the alarm',async()=>{
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment},'worker');
    const seen:string[]=[];
    const stream=(model:any,context:any)=>{
      seen.push(JSON.stringify(context.messages.at(-1).content));
      const message:AssistantMessage={role:'assistant',content:[{type:'text',text:'I think I am done.'}],api:'openai-responses',provider:'simulation',model:model.id,stopReason:'stop',timestamp:Date.now(),
        usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:1000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      const s=createAssistantMessageEventStream();s.push({type:'done',reason:'stop',message});return s;
    };
    const result=await runDurableWorker(e,t.task,{model:fictionalModel('model-a'),stream,thinkingLevel:'medium',maxCalls:20,contextCeiling:100000,durable:{storageDir:join(dir,'durable'),lostRequestCharge:1},charge:()=>1});
    assert.equal(result.state,'fault');assert.equal(result.calls,2);
    assert.match(seen[1]!,/unfinished_task_reminder/);
    assert.equal(e.store.list('incident').length,1);
  }finally{e.close();}
});

test('the durable transcript becomes an OpenAI Responses request with Memoir instructions, tools and one call per response',async()=>{
  // Offline: Memoir's real API-key connection builds the payload, which is
  // captured and never sent.
  const {e,m,dir}=setup();try{
    const t=fixtureScribe(e,m.memoir,{assignment},'worker');
    const models=createModels();models.setProvider(openaiProvider());
    const {model,stream}=await apiKeyConnection(models,'openai',async()=>'fictional-key').resolve('gpt-6-luna');
    let payload:any;
    const capture:InferenceStream=(selected,context,options)=>stream(selected,context,{...options,onPayload:async(p,s)=>{payload=await options!.onPayload!(p,s);throw new Error('captured before sending');}});
    const result=await runDurableWorker(e,t.task,{model,stream:capture,thinkingLevel:'medium',maxCalls:5,contextCeiling:100000,durable:{storageDir:join(dir,'durable'),lostRequestCharge:1},charge:()=>0});
    // The capture deliberately raises an unknown exception before dispatch.
    // Its payload remains inspectable, but the runtime must fail closed.
    assert.equal(result.state,'fault');assert.equal(result.reason,'inference_attention');
    assert.equal(e.store.list('incident',{state:'active'}).length,1);
    assert.equal(payload.parallel_tool_calls,false);
    assert.equal(payload.model,'gpt-6-luna');
    assert.match(JSON.stringify(payload.instructions??payload.input[0]),/requiredSystemEntry/);
    assert.ok(JSON.stringify(payload.input).includes(assignment));
    const tools=payload.tools.map((tool:any)=>tool.name);
    for(const name of ['read','draft_write','publication_commit','task_finish'])assert.ok(tools.includes(name),name);
  }finally{e.close();}
});
