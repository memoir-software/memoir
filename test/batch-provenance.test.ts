import {fixtureScribe} from '../tools/fixture-scribe.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {workerTools} from '../src/runner.ts';
import {setup,prepare,runWorker,sendMemory,worker} from './helpers.ts';
import {resolveHandle} from '../src/handles.ts';
const key=()=>crypto.randomUUID();
const model:Model<Api>={id:'mock-provenance',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',
  input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
function stream(actions:{name:string;arguments:any}[]){let n=0;return ()=>{const action=actions[n++];assert.ok(action,'Unexpected scripted turn');
  const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'op-'+n,...action}],api:'openai-responses',provider:'simulation',model:model.id,
    usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
  const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;};}
async function invoke(tools:ReturnType<typeof workerTools>,name:string,args:any){
  const tool=tools.find(t=>t.name===name)!;
  const result=await tool.execute(key(),tool.prepareArguments!(args) as any);return JSON.parse((result.content[0] as any).text);
}

for(const kind of ['report'] as const)test(`${kind} batch testimony stays exact through whole and bounded worker deliveries (#1043)`,async()=>{
 const {e,m,s}=setup();try{
  prepare(e,s.token,m.index);
  const checksum='a'.repeat(64),artifact='libfile_'+'b'.repeat(32),session='ctx_'+'c'.repeat(32);
  // Authored identifiers stay literal even when they resemble real selectors.
  const item=`Measured checksum ${checksum}; artifact ${artifact}; literal page ${m.index} and memoir ${m.memoir}.\nQuoted "text" and \\path, handle v-abc123, session ${session}.`;
  e.unsent.add(s.token,m.memoir,{kind,text:item,pages:['index']},key());
  e.unsent.add(s.token,m.memoir,{kind,text:session},key());
  const sent=e.unsent.send(s.token,m.memoir,key()).batches[0].batch;
  const w=worker(e,m.memoir,sent,'report'),tools=workerTools(e,w.token,'report');
  const whole=await invoke(tools,'batch_read',{limit:16000}),view=JSON.parse(whole.text);
  assert.equal(view.items[0].text,item);assert.equal(view.items[1].text,session);
  assert.equal(whole.complete,true);assert.equal(whole.totalCharacters,whole.text.length);
  // Metadata still uses names and handles rather than exposing stored identities.
  assert.equal(view.items[0].pages[0].page,'index');
  assert.match(view.items[0].pages[0].revisionAtSend,/^r-/);
  assert.equal(resolveHandle(e.store,view.items[0].pages[0].revisionAtSend),e.latestRevision(m.index));
  assert.match(whole.version,/^v-/);
  {
    assert.match(view.sources[0].source,/^s-/);
    const original=await invoke(tools,'source_read',{source:view.sources[0].source});
    assert.equal(original.content,item);
  }
  let offset:number|null=0,text='';
  while(offset!==null){
    const part=await invoke(tools,'batch_read',{offset,limit:71,version:whole.version});
    assert.equal(part.version,whole.version);assert.equal(part.offset,text.length);
    text+=part.text;offset=part.nextOffset;
  }
  assert.equal(text,whole.text);assert.deepEqual(JSON.parse(text),view);
  for(const literal of [checksum,artifact,session])assert.equal(e.store.list('handle',{parent:literal}).length,0);
 }finally{e.close();}
});

// #587: a later scribe reaches the batch item a writer relied on through the
// taught route: task_inspect full → batch, task_history type batch_read → the
// tool_result after it → task_history_event.
test('a later scribe can still reach a pre-restriction batch through its historical task record',async()=>{
 const {e,m,s}=setup();try{
  const item='Fictional testimony: the kiln is fired only on Thursdays.';
  // Historical records had already admitted the original and exposed the transcript.
  const actor=e.session(s.token),original=e.admitSource(m.memoir,actor.actor,'Historical testimony',item);
  const batch=e.batches.create(actor,m.memoir,'report',[{item:1,text:item,pages:[]}],[original]);
  const writer={task:e.tasks.launchBatch(batch,key()).task};
  const later=fixtureScribe(e,m.memoir,{assignment:'Check what a fictional writer relied on.'});
  // The writer closes its context normally, so later work can inspect its evidence.
  const r=e.tasks.start(later.task,key(),key());prepare(e,r.token,r.entry);
  await runWorker(e,writer.task,{model,thinkingLevel:'medium',stream:stream([{name:'batch_read',arguments:{}},{name:'session_handoff',arguments:{text:'Continue the fictional investigation with retained batch evidence.'}}]) as any,maxCalls:2,contextCeiling:100000,charge:()=>1});
  const tools=workerTools(e,r.token,'report');
  assert.equal((await invoke(tools,'task_inspect',{task:writer.task,full:true})).batch,batch);
  const [read]=(await invoke(tools,'task_history',{task:writer.task,type:'batch_read'})).events;
  const [next]=(await invoke(tools,'task_history',{task:writer.task,after:read.seq,limit:1})).events;
  assert.equal(next.type,'tool_result');
  let offset:number|null=0,text='';
  while(offset!==null){const part=await invoke(tools,'task_history_event',{task:writer.task,event:next.seq,offset});text+=part.text;offset=part.nextOffset;}
  const body=JSON.parse(text);assert.equal(body.name,'batch_read');
  // The seq task_history lists is accepted under its own name (#762).
  const named=tools.find(t=>t.name==='task_history_event')!.prepareArguments!({task:writer.task,seq:next.seq});
  assert.equal((await invoke(tools,'task_history_event',named)).event,next.seq);
  const delivered=JSON.parse(JSON.parse(body.result.content[0].text).text);
  assert.equal(delivered.batch,batch);assert.equal(delivered.items[0].text,item);
 }finally{e.close();}
});
