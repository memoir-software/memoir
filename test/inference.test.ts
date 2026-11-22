import test from 'node:test';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {chmodSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createAssistantMessageEventStream,createModels,normalizeContext,type Model,type Api,type AssistantMessage,type Models} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {memoirOpenAIModels} from '../src/openai-models.ts';
import {apiKeyConnection} from '../src/api-key-connection.ts';
import {configureConnections,resolveInference} from '../src/inference.ts';
import {parseRuntimeConfig} from '../src/runtime-config.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {setup,fixtureScribe} from './helpers.ts';
import {localConnections} from '../src/local-connections.ts';

const model=(provider:string,id:string,api:Api='openai-responses'):Model<Api>=>({id,name:id,api,provider,baseUrl:`https://${provider}.invalid`,input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:true,contextWindow:100000,maxTokens:1000});
const a=model('provider-a','model-a'),b=model('provider-b','model-b','anthropic-messages');
const config=()=>parseRuntimeConfig({version:1,connections:{one:{adapter:'api-key',provider:a.provider,credentialRef:'secret-a'},two:{adapter:'api-key',provider:b.provider,credentialRef:'secret-b'}},workloads:{scribe:{connection:'one',model:a.id,thinkingLevel:'medium'},editor:{connection:'two',model:b.id,thinkingLevel:'medium'},'system-test':{connection:'one',model:a.id,thinkingLevel:'low'}}});

test('the same worker executes through two configured providers without exposing credentials to task records',async()=>{
 const dispatches:{provider:string;key:string;effort:string|undefined}[]=[];
 const counts=new Map<string,number>(),hooks:[Model<Api>,(payload:unknown,model:Model<Api>)=>unknown][]=[];
 const models:Pick<Models,'getModel'|'streamSimple'>={
  getModel:(provider,id)=>[a,b].find(m=>m.provider===provider&&m.id===id),
  streamSimple:(m,context,options)=>{
   dispatches.push({provider:m.provider,key:options!.apiKey!,effort:options!.reasoning});
   assert.equal(options!.maxRetries,0);hooks.push([m,options!.onPayload!]);
   assert.ok(options!.maxTokens!>0);
   const step=counts.get(m.provider)??0;counts.set(m.provider,step+1);
   const actions:{name:string;arguments:Record<string,any>}[]=[{name:'read',arguments:{page:'sys_index'}},{name:'read',arguments:{page:'sys_report'}},{name:'task_scratchpad',arguments:{text:'No new information supplied.'}},{name:'draft_list',arguments:{}},{name:'task_finish',arguments:{outcome:'success',completion:'No changes needed.'}}];
   const action=actions[step];
   const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step}`,name:action.name,arguments:action.arguments}],api:m.api,provider:m.provider,model:m.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:1};
   const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  }
 };
 const c=config();const connections=configureConnections(c,new Map([['api-key',profile=>apiKeyConnection(models,profile.provider,async()=>profile.credentialRef==='secret-a'?'fictional-key-a':'fictional-key-b')]]));
 for(const profile of ['one','two']){
  const {e,m,dir}=setup();try{
   const selected=structuredClone(c);selected.workloads.scribe={connection:profile,model:profile==='one'?a.id:b.id,thinkingLevel:'medium'};
   const task=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude without changes.'},'worker');
   const result=await runConfiguredWorker(e,task.task,selected,connections,{maxCalls:5,contextCeiling:20000,charge:()=>1,durable:{storageDir:join(dir,'durable'),lostRequestCharge:1}});
   assert.equal(result.state,'finished');assert.equal(result.calls,5);
   assert.equal(e.store.get(result.run)!.data.connection,profile);
   const records=JSON.stringify(e.store.db.prepare('SELECT data FROM events').all())+JSON.stringify(e.store.list('runner'));
   assert.ok(!records.includes('fictional-key-'));
  }finally{e.close();}
 }
 // The adapter adds no payload changes of its own; the runner's one-call setting arrives intact.
 assert.equal(hooks.length,10);
 for(const [m,hook] of hooks)assert.deepEqual(await hook({tools:[{name:'read'}]},m),m.api==='anthropic-messages'
  ?{tools:[{name:'read'}],tool_choice:{type:'auto',disable_parallel_tool_use:true}}:{tools:[{name:'read'}],parallel_tool_calls:false});
 assert.deepEqual(dispatches.map(d=>d.key),[...Array(5).fill('fictional-key-a'),...Array(5).fill('fictional-key-b')]);
 assert.ok(dispatches.every(d=>d.effort==='medium'));
});

test('limits derived from the resolved model reuse the launch’s single catalog read (#1009)',async()=>{
 const steps:{name:string;arguments:Record<string,any>}[]=[{name:'read',arguments:{page:'sys_index'}},{name:'read',arguments:{page:'sys_report'}},{name:'task_scratchpad',arguments:{text:'No new information supplied.'}},{name:'draft_list',arguments:{}},{name:'task_finish',arguments:{outcome:'success',completion:'No changes needed.'}}];
 let step=0,resolves=0;
 const stream=(m:Model<Api>)=>{
  const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${step}`,...steps[step++]}],api:m.api,provider:m.provider,model:m.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:1};
  const s=createAssistantMessageEventStream();s.push({type:'done',reason:'toolUse',message});return s;
 };
 const connections=new Map([['one',{resolve:async(id:string)=>{resolves++;return {model:{...a,id},stream};}}]]);
 const {e,m,dir}=setup();try{
  const limits={maxCalls:5,contextCeiling:400_000,charge:()=>1,durable:{storageDir:join(dir,'durable'),lostRequestCharge:1}};
  // A configured ceiling above the model's window is still refused.
  const refused=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude without changes.'},'worker');
  await assert.rejects(()=>runConfiguredWorker(e,refused.task,config(),connections,limits),/model_context_capacity/);
  assert.equal(resolves,1);
  const task=fixtureScribe(e,m.memoir,{assignment:'No new information. Conclude without changes.'},'worker'),seen:Model<Api>[]=[];
  const result=await runConfiguredWorker(e,task.task,config(),connections,inference=>(seen.push(inference.model),{...limits,contextCeiling:Math.min(limits.contextCeiling,inference.model.contextWindow)}));
  assert.equal(result.state,'finished');assert.equal(resolves,2);
  assert.deepEqual(seen.map(x=>[x.id,x.contextWindow]),[[a.id,100000]]);
 }finally{e.close();}
});

test('two keys for the same provider stay separate; a missing key never falls back',async()=>{
 const keys:string[]=[];
 const models:Pick<Models,'getModel'|'streamSimple'>={getModel:()=>a,streamSimple:(_m,_c,o)=>{keys.push(o!.apiKey!);return createAssistantMessageEventStream();}};
 const one=await apiKeyConnection(models,a.provider,async()=>'first-private-key').resolve(a.id);
 const two=await apiKeyConnection(models,a.provider,async()=>'second-private-key').resolve(a.id);
 const context=normalizeContext({messages:[]});await one.stream(a,context);await two.stream(a,context);
 assert.deepEqual(keys,['first-private-key','second-private-key']);
 const missing=await apiKeyConnection(models,a.provider,async()=>'').resolve(a.id);
 await assert.rejects(async()=>missing.stream(a,context),/credential_unavailable/);assert.equal(keys.length,2);
 await assert.rejects(async()=>one.stream({...a,baseUrl:'https://wrong.invalid'},context),/connection_model_mismatch/);assert.equal(keys.length,2);
});

test('unknown adapters, models and unsupported effort are explicit failures; core imports no subscription policy',async()=>{
 const c=config();assert.throws(()=>configureConnections(c,new Map()),/connection_adapter_unavailable/);
 await assert.rejects(()=>resolveInference(c,'scribe',new Map()),/connection_unavailable/);
 await assert.rejects(()=>apiKeyConnection({getModel:()=>undefined,streamSimple:()=>{throw new Error('Must not dispatch.');}},a.provider,async()=>'unused').resolve('absent-model'),/model_unavailable/);
 await assert.rejects(()=>resolveInference(c,'scribe',new Map([['one',{resolve:async()=>({model:b,stream:()=>createAssistantMessageEventStream()})}]])),/resolved_model_mismatch/);
 const connections=new Map([['one',{resolve:async()=>({model:{...a,reasoning:false},stream:()=>createAssistantMessageEventStream()})}]]);
 await assert.rejects(()=>resolveInference(c,'scribe',connections),/thinking_level_unavailable/);
 for(const file of ['runner.ts','engine/core.ts','engine/contexts.ts','engine/tasks.ts','engine/editor.ts','context.ts','inference.ts','configured-runner.ts']){
  const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
  assert.ok(!/from ['"][^'"]*(?:chatgpt-connection|chatgpt-auth|local-connections)['"]/.test(source),file);
  assert.ok(!/gpt-5\.6-|api\.openai\.com|Bearer|apiKey:/.test(source),file);
 }
});

test('the API-key adapter uses the real Pi serializer without subscription-only payload changes',async()=>{
 const models=memoirOpenAIModels();
 const c=parseRuntimeConfig({version:1,connections:{one:{adapter:'api-key',provider:'openai',credentialRef:'env:KEY_ONE'},two:{adapter:'api-key',provider:'openai',credentialRef:'env:KEY_TWO'}},workloads:{scribe:{connection:'one',model:'gpt-6.2-sol',thinkingLevel:'medium'},editor:{connection:'two',model:'gpt-6.2-sol',thinkingLevel:'medium'},'system-test':{connection:'one',model:'gpt-6.2-sol',thinkingLevel:'medium'}}});
 // Pi distinguishes OpenAI API keys from OAuth by the real key's sk- shape.
 const connections=localConnections(c,'/unused',models,{KEY_ONE:'sk-fictional-profile-one',KEY_TWO:'sk-fictional-profile-two'});
 const context=normalizeContext({messages:[{role:'user',content:'Fictional transport check.',timestamp:1}],tools:[{name:'read',description:'Read a page.',parameters:{type:'object',properties:{page:{type:'string'}},required:['page']}}]});
 const credentials:string[]=[];
 for(const use of ['scribe','editor'] as const){
  const inference=await resolveInference(c,use,connections);
  let payload:any;
  const stream=await inference.stream(inference.model,context,{reasoning:inference.thinkingLevel==='off'?undefined:inference.thinkingLevel,maxTokens:300,fetch:async(_url,init)=>{
   credentials.push(new Headers(init?.headers).get('authorization')!);
   payload=JSON.parse(String(init?.body));
   return new Response('event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response:{id:'resp_test',status:'completed',output:[],usage:{input_tokens:10,output_tokens:1,total_tokens:11}}})+'\n\n',{headers:{'content-type':'text/event-stream'}});
  }});
  const result=await stream.result();assert.equal(result.stopReason,'stop',result.errorMessage);
  assert.equal(payload.model,'gpt-6.2-sol');assert.equal(payload.max_output_tokens,300);assert.equal(payload.tools[0].type,'function');assert.equal(payload.reasoning.effort,'medium');
 }
 assert.deepEqual(credentials,['Bearer sk-fictional-profile-one','Bearer sk-fictional-profile-two']);
});

test('a local key file supplies only its selected Pi route and refuses unsafe or missing keys',async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-api-key-')));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const selected=config();
 selected.connections.one.credentialRef='file:scribe.json';
 selected.connections.two.credentialRef='file:editor.json';
 const seen:string[][]=[];
 const models={
  getModel:(provider:string,id:string)=>[a,b].find(m=>m.provider===provider&&m.id===id),
  streamSimple:(m:Model<Api>,_context:unknown,options:{apiKey:string})=>{
   seen.push([m.provider,options.apiKey]);
   return createAssistantMessageEventStream();
  }
 } as Models;
 const environment={OPENAI_API_KEY:'fictional-never-fallback'};
 const connections=localConnections(selected,root,models,environment);
 const scribe=await resolveInference(selected,'scribe',connections);
 const editor=await resolveInference(selected,'editor',connections);
 const context=normalizeContext({messages:[],tools:[]});
 const send=async(inference:typeof scribe)=>inference.stream(inference.model,context,{});
 const scribeFile=join(root,'scribe.json'),editorFile=join(root,'editor.json');
 const put=(path:string,apiKey:string)=>writeFileSync(path,JSON.stringify({apiKey}),{mode:0o600});
 const refused={code:'credential_unavailable'};
 await assert.rejects(()=>send(scribe),refused);
 put(scribeFile,'fictional-a');put(editorFile,'fictional-b');
 await send(scribe);await send(editor);
 put(scribeFile,'fictional-replacement');await send(scribe);
 chmodSync(scribeFile,0o644);await assert.rejects(()=>send(scribe),refused);
 chmodSync(scribeFile,0o600);
 writeFileSync(scribeFile,'{"apiKey":"first","apiKey":"second"}');
 await assert.rejects(()=>send(scribe),refused);
 put(scribeFile,'key\nwith-newline');await assert.rejects(()=>send(scribe),refused);
 rmSync(scribeFile);symlinkSync(editorFile,scribeFile);
 await assert.rejects(()=>send(scribe),refused);
 assert.deepEqual(seen,[[a.provider,'fictional-a'],[b.provider,'fictional-b'],[a.provider,'fictional-replacement']]);
 for(const reference of ['file:../editor.json','file:/absolute.json','file:.','file:keys/editor.json']){
  selected.connections.one.credentialRef=reference;
  assert.throws(()=>localConnections(selected,root,models,environment),{code:'credential_reference'});
 }
});

test('current roles select configured workloads and retired roles/configuration are refused',async()=>{
 const {selectionForWorkload,workloadForRole}=await import('../src/runtime-config.ts');
 const c=config();
 assert.deepEqual(selectionForWorkload(c,workloadForRole('report')),c.workloads.scribe);
 assert.deepEqual(selectionForWorkload(c,workloadForRole('editor')),c.workloads.editor);
 c.workloads.reviewer={...c.workloads.scribe,model:'reviewer-model'};
 const parsed=parseRuntimeConfig(c),seen:string[]=[];
 const connections=new Map(Object.entries(parsed.connections).map(([name,profile])=>[name,{resolve:async(id:string)=>{seen.push(id);return {model:model(profile.provider,id),stream:()=>createAssistantMessageEventStream()};}}]));
 for(const role of ['report','editor','reviewer'] as const)await resolveInference(parsed,workloadForRole(role),connections);
 assert.deepEqual(seen,['model-a','model-b','reviewer-model']);
 for(const role of ['memory','reorganization'])assert.throws(()=>workloadForRole(role as any));
 assert.throws(()=>parseRuntimeConfig({...c,workloads:{...c.workloads,reorganization:c.workloads.editor}}),{code:'runtime_config'});
 assert.throws(()=>parseRuntimeConfig({...c,workloads:{...c.workloads,reviewer:null}}),{code:'model_selection'});
 assert.throws(()=>workloadForRole('external'),{code:'internal_role_required'});
});

test('pinned Pi cross-model serialization preserves tool text and pairing while omitting opaque model-specific reasoning',async()=>{
 const {convertResponsesMessages}=await import('@earendil-works/pi-ai/api/openai-responses-shared');
 const models=memoirOpenAIModels();const terra=models.getModel('openai','gpt-5.6-terra')!;
 const messages:any[]=[{role:'user',content:'Retain café opening time.',timestamp:1},{role:'assistant',api:terra.api,provider:terra.provider,model:terra.id,stopReason:'toolUse',timestamp:1,usage:{},content:[
  {type:'thinking',thinking:'',redacted:true,thinkingSignature:JSON.stringify({type:'reasoning',id:'rs_private',encrypted_content:'fictional-opaque'})},
  {type:'thinking',thinking:'Visible rationale.',thinkingSignature:'fictional-model-specific'},
  {type:'text',text:'Opening-time evidence.',textSignature:'msg_old'},
  {type:'toolCall',id:'call_read|fc_read',name:'read',arguments:{page:'index'},thoughtSignature:'fictional-model-specific'},
  {type:'toolCall',id:'call_request|fc_request',name:'request_read',arguments:{request:'fictional-request'}}]},
  {role:'toolResult',toolCallId:'call_request|fc_request',toolName:'request_read',content:[{type:'text',text:'Complete fictional original.'}],isError:false,timestamp:2},
  {role:'toolResult',toolCallId:'call_read|fc_read',toolName:'read',content:[{type:'text',text:'Whole fictional page: café opens at noon.\nNo missing lines.'}],isError:false,timestamp:2}];
 const before=JSON.stringify(messages);
 for(const id of ['gpt-6-luna','gpt-6.1-sol','gpt-6.2-sol']){
  const target=models.getModel('openai',id)!,wire=convertResponsesMessages(target,normalizeContext({messages}),new Set(['openai'])) as any[];
  assert.ok(!JSON.stringify(wire).includes('fictional-opaque'));assert.ok(JSON.stringify(wire).includes('Visible rationale.'));
  // Every call keeps its name and arguments, and every result its whole text,
  // answering its own call.
  const results=messages.filter(m=>m.role==='toolResult'),outputs=wire.filter(m=>m.type==='function_call_output'),calls=wire.filter(m=>m.type==='function_call');
  const retained=messages[1].content.filter((b:any)=>b.type==='toolCall');
  assert.equal(outputs.length,results.length);assert.equal(calls.length,retained.length);assert.equal(new Set(calls.map(c=>c.call_id)).size,calls.length);
  calls.forEach((c,i)=>{
   assert.equal(c.name,retained[i].name);assert.deepEqual(JSON.parse(c.arguments),retained[i].arguments);assert.equal(c.id,undefined);
   const r=results.findIndex(x=>x.toolCallId===retained[i].id);assert.equal(outputs[r].call_id,c.call_id);
  });
  results.forEach((r,i)=>assert.equal(outputs[i].output,r.content[0].text));
  assert.equal(JSON.stringify(messages),before);
 }
});

test('a connection’s declared context window supersedes the registry capacity',async()=>{
 const models:Pick<Models,'getModel'|'streamSimple'>={getModel:(provider,id)=>[a,b].find(m=>m.provider===provider&&m.id===id),streamSimple:()=>{throw new Error('no dispatch expected');}};
 const factories=new Map([['api-key',(profile:{provider:string})=>apiKeyConnection(models,profile.provider,async()=>'fictional-key')]]);
 const declared=structuredClone(config());declared.connections.one.contextWindow=400000;
 const resolved=await resolveInference(parseRuntimeConfig(declared),'scribe',configureConnections(declared,factories));
 assert.equal(resolved.model.contextWindow,400000);assert.equal(resolved.model.id,a.id);assert.equal(a.contextWindow,100000);
 const plain=await resolveInference(config(),'scribe',configureConnections(config(),factories));
 assert.equal(plain.model.contextWindow,100000);
 for(const bad of [0,-1,1.5,'400000',null])
  assert.throws(()=>parseRuntimeConfig({...config(),connections:{...config().connections,one:{...config().connections.one,contextWindow:bad}}}),/connection_config/);
});
