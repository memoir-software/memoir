import {attachFixtureResources} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import type {Engine} from '../src/engine/core.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {WorkerReadingAuthority} from '../src/worker-reading-authority.ts';
import {ConnectionEvidence,connectionTool} from './connection-evidence.ts';
import {createUnitEngine} from '../src/unit.ts';
import {durableFile} from '../src/durable-files.ts';
import {createAssistantMessageEventStream,type Api,type AssistantMessage,type Model} from '@earendil-works/pi-ai';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import {fixtureScribe,runWorker} from './helpers.ts';
import {createHash} from 'node:crypto';

const restoreEnvironment=(value:string|undefined)=>{if(value===undefined)delete process.env.MEMOIR_CONNECTION_EVIDENCE_DIR;else process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=value;};
const entries=(root:string)=>readFileSync(join(root,'connection-trace.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
// Outside the runner TMPDIR, with no fixed path or dependency on a home directory.
const external=()=>realpathSync(mkdtempSync(join(dirname(realpathSync(tmpdir())),'memoir-connection-evidence-check-')));

test('ordinary connection fixtures install no hooks or traces and keep normal cleanup',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR;delete process.env.MEMOIR_CONNECTION_EVIDENCE_DIR;
  const original=[globalThis.fetch,RemoteWorkerReads.prototype.call,WorkerReadingAuthority.prototype.permission,WorkerReadingAuthority.prototype.exchange];
  const evidence=new ConnectionEvidence('memoir-connection-off-');
  try{
    const e={databasePath:join(evidence.root,'fictional.sqlite')} as Engine,output={status:'unchanged'};
    writeFileSync(e.databasePath,'fictional file');evidence.observe([e]);evidence.record('must-not-write',{private:'fictional'});
    assert.deepEqual([globalThis.fetch,RemoteWorkerReads.prototype.call,WorkerReadingAuthority.prototype.permission,WorkerReadingAuthority.prototype.exchange],original);
    assert.equal(await connectionTool(e,'read',{},async()=>output),output);
    evidence.beforeClose();assert.ok(!existsSync(join(evidence.root,'connection-trace.jsonl')));
    evidence.cleanup();assert.ok(!existsSync(evidence.root));
  }finally{restoreEnvironment(old);}
});

test('opt-in retains a private complete fictional family and snapshots prior results before close',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR,parent=external();process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=parent;
  const evidence=new ConnectionEvidence('memoir-connection-retained-'),e={databasePath:join(evidence.root,'fictional.sqlite')} as Engine;
  const originalFetch=globalThis.fetch;
  let success=false;
  try{
    for(const file of ['fictional.sqlite','fictional.sqlite-wal','fictional.sqlite-shm'])writeFileSync(join(evidence.root,file),file);
    mkdirSync(join(evidence.root,'durable'));writeFileSync(join(evidence.root,'durable','actor.json'),'fictional prior conversation');
    evidence.observe([e]);assert.equal(statSync(evidence.root).mode&0o777,0o700);
    const previous={error:{code:'fictional_lower_error'}};evidence.record('actor.previous',{previous});previous.error.code='mutated later';
    const result={status:'delivered',value:'fictional exact result'};
    assert.equal(await connectionTool(e,'read',{page:'index'},async()=>result),result);
    evidence.beforeClose();assert.equal(globalThis.fetch,originalFetch);
    for(const file of ['fictional.sqlite','fictional.sqlite-wal','fictional.sqlite-shm','durable/actor.json'])assert.ok(existsSync(join(evidence.root,file)));
    const trace=entries(evidence.root);
    assert.equal(trace.find(x=>x.event==='actor.previous').detail.previous.error.code,'fictional_lower_error');
    assert.deepEqual(trace.find(x=>x.event==='actor.tool.result').detail.result,result);
    assert.equal(trace.at(-1).event,'fixture.before-close');evidence.cleanup();assert.equal(entries(evidence.root).at(-1).event,'fixture.closed');
    success=true;
  }finally{evidence.beforeClose();restoreEnvironment(old);if(success)rmSync(parent,{recursive:true,force:true});}
});

test('HTTP observer uses the same response and reader, records actual body errors and nested causes',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR,parent=external();process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=parent;
  const evidence=new ConnectionEvidence('memoir-connection-http-'),originalFetch=globalThis.fetch;
  const cause=Object.assign(Error('fictional native cause'),{code:'FICTIONAL_SOCKET'}),failure=Error('fictional body failed',{cause});
  let reads=0,success=false;
  const stream=new ReadableStream<Uint8Array>({pull(controller){reads++;if(reads===1)controller.enqueue(new TextEncoder().encode('fictional body'));else controller.error(failure);}}),response=new Response(stream);
  const stub:typeof fetch=async()=>response;globalThis.fetch=stub;
  try{
    evidence.observe([]);
    const observed=await fetch('http://127.0.0.1:1/v1/commands',{method:'POST',body:JSON.stringify({operation:'delegated_read'})});
    assert.equal(observed,response);assert.equal(response.bodyUsed,false);
    const reader=observed.body!.getReader();const first=await reader.read();assert.equal(new TextDecoder().decode(first.value),'fictional body');
    await assert.rejects(()=>reader.read(),error=>error===failure);
    evidence.beforeClose();assert.equal(globalThis.fetch,stub);
    const trace=entries(evidence.root),error=trace.find(x=>x.event==='http.body.read.error').detail.error;
    assert.equal(error.message,failure.message);assert.equal(error.cause.message,cause.message);assert.equal(error.cause.code,'FICTIONAL_SOCKET');
    assert.equal(trace.filter(x=>x.event==='http.body.chunk').length,1);assert.equal(trace.filter(x=>x.event==='http.body.end').length,0);
    assert.ok(trace.some(x=>x.event==='http.headers'));success=true;
  }finally{evidence.beforeClose();globalThis.fetch=originalFetch;restoreEnvironment(old);if(success)rmSync(parent,{recursive:true,force:true});}
});

test('pending spans retain late errors after pre-close flush and rethrow the same object',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR,parent=external();process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=parent;
  const evidence=new ConnectionEvidence('memoir-connection-late-'),failure=Error('fictional late error',{cause:Error('fictional earlier cause')});
  let reject!:(error:Error)=>void,success=false;
  try{
    const pending=evidence.span('actor.tool',{name:'read'},()=>new Promise<never>((_resolve,r)=>reject=r));
    evidence.beforeClose();assert.ok(entries(evidence.root).some(x=>x.event==='actor.tool.start'));
    reject(failure);await assert.rejects(()=>pending,error=>error===failure);evidence.cleanup();
    const trace=entries(evidence.root),late=trace.findIndex(x=>x.event==='actor.tool.error'),close=trace.findIndex(x=>x.event==='fixture.before-close');
    assert.ok(late>close);assert.equal(trace[late].detail.error.cause.message,'fictional earlier cause');success=true;
  }finally{evidence.beforeClose();restoreEnvironment(old);if(success)rmSync(parent,{recursive:true,force:true});}
});

test('diagnostic flush failure does not replace the actor failure',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR,parent=external();process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=parent;
  const evidence=new ConnectionEvidence('memoir-connection-write-error-'),failure=Error('fictional actor failure'),errors:unknown[][]=[],originalError=console.error;
  let success=false;
  try{
    console.error=(...args)=>{errors.push(args);};
    mkdirSync(join(evidence.root,'connection-trace.jsonl'));
    await assert.rejects(()=>evidence.span('actor.tool',{},async()=>{throw failure;}),error=>error===failure);
    assert.doesNotThrow(()=>evidence.beforeClose());assert.ok(errors.some(args=>args[0]==='connection evidence flush failed:'));success=true;
  }finally{evidence.beforeClose();console.error=originalError;restoreEnvironment(old);if(success)rmSync(parent,{recursive:true,force:true});}
});

test('actual scripted unit fault captures its closed raw conversation before ordinary terminal deletion',async()=>{
  const old=process.env.MEMOIR_CONNECTION_EVIDENCE_DIR,parent=external();process.env.MEMOIR_CONNECTION_EVIDENCE_DIR=parent;
  const evidence=new ConnectionEvidence('memoir-connection-fault-'),{engine:e,unit}=createUnitEngine(join(evidence.root,'unit'),'fictional',crypto.randomUUID());
  let success=false;
  try{
    attachFixtureResources(e,join(evidence.root,'resources.sqlite'));e.setResource('simulation',true);e.configureInternalExecution(unit.memoir,'simulation');
    e.fund(unit.memoir,100000,crypto.randomUUID());
    const task=fixtureScribe(e,unit.memoir,{assignment:'FICTIONAL-CAPTURE-FAULT-CONTEXT: inspect the supplied fictional context.'},crypto.randomUUID()).task;
    const model:Model<Api>={id:'capture-script',name:'Fictional capture script',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
    let step=0;
    const stream:StreamFn=(_model,context)=>{
      const last=context.messages.findLast((m:any)=>m.role==='toolResult') as any,previous=last?JSON.parse(last.content[0].text):undefined;
      evidence.record('actor.previous',{unit:'fictional',task,step,previous});
      // This is the actual failed-actor shape: a lower tool refusal followed
      // by a normal assertion in the scripted model, ending as runner fault.
      assert.ok(!previous?.error,JSON.stringify(previous));step++;
      const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'fictional-missing-call',name:'fictional_missing_tool',arguments:{}}],api:'openai-responses',provider:'simulation',model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
      const response=createAssistantMessageEventStream();response.push({type:'done',reason:'toolUse',message});return response;
    };
    const inherited=e.store.put,own=Object.getOwnPropertyDescriptor(e.store,'put');evidence.observe([e],{terminalDurable:true});
    const result=await runWorker(e,task,{model,stream,thinkingLevel:'medium',maxCalls:10,contextCeiling:100000,charge:()=>1});
    assert.equal(result.state,'fault');assert.equal(e.store.get(result.run)!.data.owner,null);
    assert.ok(!existsSync(durableFile(join(evidence.root,'unit','durable'),result.run)),'native terminal removal still runs');
    const captures=readdirSync(join(evidence.root,'captured-durable'));assert.equal(captures.length,1);
    const captured=join(evidence.root,'captured-durable',captures[0]),manifest=JSON.parse(readFileSync(join(captured,'capture.json'),'utf8'));
    assert.equal(manifest.run,result.run);assert.equal(manifest.task,task);assert.equal(manifest.state,'fault');
    const bytes=readFileSync(join(captured,result.run+'.sqlite'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.family.find((file:any)=>file.suffix==='').sha256);
    assert.ok(bytes.includes(Buffer.from('FICTIONAL-CAPTURE-FAULT-CONTEXT')));assert.ok(bytes.includes(Buffer.from('tool_unavailable')));
    evidence.beforeClose();assert.equal(e.store.put,inherited);assert.deepEqual(Object.getOwnPropertyDescriptor(e.store,'put'),own);
    const trace=entries(evidence.root);assert.ok(trace.some(x=>x.event==='actor.previous'&&x.detail.previous?.error==='tool_unavailable'));
    assert.ok(trace.some(x=>x.event==='durable.captured'&&x.detail.run===result.run));success=true;
  }finally{evidence.beforeClose();e.close();evidence.cleanup();restoreEnvironment(old);if(success)rmSync(parent,{recursive:true,force:true});}
});
