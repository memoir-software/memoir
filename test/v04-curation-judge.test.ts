import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {slicePassage,prepareJudge,executeJudge,runCurationJudge,type JudgeInput} from '../tools/v04-curation-judge.ts';

const cold:JudgeInput={fictional:true,mode:'cold',baseline:'A new workshop visitor.',assessment:'Assess whether the path explains its purpose and each passage belongs.',preparation:[{label:'Index',text:'This is the workshop memory.\n'}],target:[{label:'Arrivals',text:'A'.repeat(600)+'FUTURE_SENTINEL\nMeet at the east gate.'}]};
const model:Model<Api>={id:'fictional-reviewer',name:'fictional reviewer',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.example',input:['text'],cost:{input:1,output:2,cacheRead:0,cacheWrite:0},reasoning:true,contextWindow:100000,maxTokens:16000};
const report={teachBack:'Workshop visitor arrival.',classifiedSummary:'friction',whatWouldHelp:'Explain the gate earlier.',verdict:'Needs work.'};
const temp=()=>mkdtempSync(join(tmpdir(),'memoir-curation-judge-'));

test('slices preserve Unicode and exact line endings under both granularity bounds',()=>{
  for(const text of ['x'.repeat(1500),'α😀\n'.repeat(20),'\r\n'.repeat(12),'hello', '']){
    const chunks=slicePassage(text);assert.equal(chunks.map(c=>c.text).join(''),text);
    for(const c of chunks){assert.ok(Array.from(c.text).length<=600);assert.ok(c.text.split('\n').length-(c.text.endsWith('\n')?1:0)<=5);}
  }
});

test('cold input admits only preparation and target, and never source rubric fields',()=>{
  assert.throws(()=>prepareJudge({...cold,before:'hidden source evidence'}),/Unexpected cold field/);
  assert.throws(()=>prepareJudge({...cold,fictional:false}),/fictional/);
  const plan=prepareJudge(cold);assert.equal(plan.chunks,3);assert.equal(plan.packets.at(-1)?.kind,'final');
  assert.ok(!plan.system.includes('FUTURE_SENTINEL'));assert.ok(!plan.system.includes('{{'));
});

test('actual Pi requests remain tool-free and reveal future content only after prior responses',async()=>{
  const root=temp(),plan=prepareJudge(cold);let calls=0;
  const result=await executeJudge(plan,{model,thinkingLevel:'medium',stream:(m,context)=>{
    calls++;const serialized=JSON.stringify(context.messages);
    const systems=context.messages.filter(x=>x.role==='system');assert.equal(systems.length,1);
    assert.deepEqual(systems[0].toolsAdded??[],[]);
    assert.equal(serialized.includes('FUTURE_SENTINEL'),calls>=3);
    assert.equal(context.messages.filter(x=>x.role==='assistant').length,calls-1);
    const message:AssistantMessage={role:'assistant',content:[{type:'text',text:calls===4?JSON.stringify(report):`chunk ${calls} notes`}],api:m.api,provider:m.provider,model:m.id,usage:{input:10,output:5,cacheRead:2,cacheWrite:0,totalTokens:17,cost:{input:0.01,output:0.02,cacheRead:0,cacheWrite:0,total:0.03}},stopReason:'stop',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;
  }},root);
  assert.equal(result.completed,4);assert.equal(result.chunks,3);assert.equal(result.usage.totalTokens,68);assert.equal(result.usage.apiEquivalentCost,0.12);
  assert.deepEqual(JSON.parse(readFileSync(join(root,'report.json'),'utf8')),{chunkLog:[1,2,3].map(chunk=>({chunk,notes:`chunk ${chunk} notes`})),...report});
  assert.equal(readFileSync(join(root,'requests.jsonl'),'utf8').trim().split('\n').length,4);
  assert.equal(readFileSync(join(root,'responses.jsonl'),'utf8').trim().split('\n').length,4);
});

test('source-aware evaluation starts fresh and has no cold reader transcript',async()=>{
  const plan=prepareJudge({fictional:true,mode:'source-aware',rubric:'Preserve qualified claims.',before:'Earlier schedule.',incoming:'Unconfirmed change.',after:'Claimed as confirmed.'});
  await executeJudge(plan,{model,thinkingLevel:'medium',stream:(m,context)=>{
    assert.equal(context.messages.length,2);assert.ok(!JSON.stringify(context).includes('FUTURE_SENTINEL'));
    const message:AssistantMessage={role:'assistant',content:[{type:'text',text:'Unsupported certainty.'}],api:m.api,provider:m.provider,model:m.id,usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'stop',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'stop',message});return stream;
  }},temp());
});

test('incomplete response halts before future chunk without retry and preserves evidence',async()=>{
  const root=temp();let calls=0;
  await assert.rejects(()=>executeJudge(prepareJudge(cold),{model,thinkingLevel:'medium',stream:m=>{
    calls++;const message:AssistantMessage={role:'assistant',content:[{type:'text',text:'partial'}],api:m.api,provider:m.provider,model:m.id,usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'length',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'length',message});return stream;
  }},root),/incomplete/);
  assert.equal(calls,1);assert.ok(existsSync(join(root,'failure.json')));assert.ok(!existsSync(join(root,'result.json')));
});

test('prepare-only does not resolve provider state and excludes private configuration from packets/manifest',async()=>{
  const root=temp(),input=join(root,'input.json'),runtime=join(root,'runtime.json'),output=join(root,'prepared');
  writeFileSync(input,JSON.stringify(cold));
  const selection={connection:'private-connection-name',model:'fictional-reviewer',thinkingLevel:'medium'};
  writeFileSync(runtime,JSON.stringify({version:1,connections:{'private-connection-name':{adapter:'chatgpt-subscription',provider:'openai',credentialRef:'PRIVATE_REFERENCE_SENTINEL'}},workloads:{scribe:selection,editor:selection,'system-test':selection,reviewer:selection}}));
  const result=await runCurationJudge(input,output,'/missing/provider-state',runtime,true);assert.equal(result.state,'prepared');
  const text=readFileSync(join(output,'manifest.json'),'utf8')+readFileSync(join(output,'packets.json'),'utf8');
  assert.ok(!text.includes('PRIVATE_REFERENCE_SENTINEL'));assert.ok(!text.includes('private-connection-name'));assert.ok(!existsSync(join(output,'requests.jsonl')));
});
