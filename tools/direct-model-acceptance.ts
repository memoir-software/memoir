import {recordTrialSource} from './trial-source.ts';
import {HostState} from '../src/host-state.ts';
import {contextIdFromText} from '../src/context-id.ts';
/** Real Pi actors use the Memoir MCP client's ordinary HTTPS MCP endpoint, in
 * front of a fresh fictional server's /v1/commands.
 * This is not a native Claude/Codex host test. No production data or settings change.
 * Usage: node tools/direct-model-acceptance.ts PRIVATE_STATE_ROOT FRESH_OUTPUT [RUNTIME]
 */
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {createServer,request} from 'node:https';
import {request as httpRequest} from 'node:http';
import {execFileSync} from 'node:child_process';
import {Agent,type AgentTool} from '@earendil-works/pi-agent-core';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import type {Engine} from '../src/engine/core.ts';
import {createUnitEngine} from '../src/unit.ts';
import {finalTestFeedback} from '../src/test-feedback.ts';
import {mcpClient} from '../test/direct-client.ts';
import {pathToFileURL} from 'node:url';
import {createMemoryService} from '../src/memory-service.ts';
import {loadRuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference} from '../src/inference.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {fixtureScribe} from './fixture-scribe.ts';

const key=()=>crypto.randomUUID();
export const directDeliveryNotice="Alder workshop receives parcels through the east gate before 16:30. Only Mira Vale may approve an exception to the delivery rule. This standing notice gives assistants two separate checks when arranging a parcel: the ordinary arrival must use the named gate and meet the stated time, while a departure from that rule needs approval from the named person. A request for an exception is not the approval itself. Keep the time, gate and exception authority together when passing instructions to another assistant, so that a convenient arrival suggestion does not silently become permission to disregard the workshop's notice.";
const introduction="Alder is a fictional workshop that makes wooden furniture and keeps shared operating knowledge for the assistants who help its makers. The memoir is a practical reference for understanding established workshop arrangements before planning work or answering a visitor's question. It distinguishes standing instructions from dated observations, and retains the evidence behind an instruction so a later assistant can check its meaning. New operating notices belong with the activity they govern, while this introduction explains the workshop and why its assistants consult the reference before acting.";
export function createDirectFixture(root:string){
 const resources=new HostState(join(root,'resources.sqlite'));
 const {engine:e,unit}=createUnitEngine(join(root,'unit'),'Fictional Alder workshop',key());
 try{
  e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
  const m={memoir:unit.memoir,index:unit.ordinary.root};
  const owner=e.createCredential(m.memoir,'Fictional seed owner','owner');
  const account=e.createCredential(m.memoir,'Fictional workshop assistant');
  e.fund(m.memoir,100000,key());
  const source=e.admitSource(m.memoir,owner.credential,'Fictional Alder workshop introduction',introduction);
  const seed=fixtureScribe(e,m.memoir,{assignment:'Install the supplied fictional workshop introduction.'},key());
  const writer=e.tasks.start(seed.task,key(),key());
  for(const page of [writer.entry,...writer.required,m.index])for(const p of e.preparationStatus(writer.token,page))if(!p.delivered)e.read(writer.token,p.id);
  e.prepareEdit(writer.token,m.index);e.sourceRead(writer.token,source);
  e.draft(writer.token,m.index,`---\nrequires: []\n---\n# Index\n\n${e.store.get(source)!.data.content}[^intro]\n\n[^intro]: ${source}`,key());
  const reviewed=e.review(writer.token,'Introduce Alder workshop','Retain the supplied fictional introduction.',[source],key());
  e.publish(writer.token,reviewed.token,key());e.tasks.finish(writer.token,'success','Saved the workshop introduction.',key());
  return {e,unit,m,owner,account,source,seed:seed.task,close:()=>{e.close();resources.close();}};
 }catch(error){e.close();resources.close();throw error;}
}
/** Check deliberately sent feedback against the actual outside context, not a retired command. */
export function directActorReflection(e:Engine,credential:string,wire:any[],label:string){
 const starts=wire.filter(r=>r.stage===label&&r.body.method==='tools/call'&&r.body.params.arguments.command==='startup');
 const context=starts.length?contextIdFromText(starts.at(-1).response.result.content[0].text):undefined,server=starts.at(-1)?.serverContext;
 const sessions=context&&server?e.contexts.sessionsOf([credential],server):[];
 assert.equal(sessions.length,1,'Actor must establish its own startup context.');
 assert.ok(finalTestFeedback(e,sessions[0]).length,'Actor must send its final test reflection.');
 return context!;
}

export async function directEndpoint(e:Engine,credential:string,root:string,wire:any[],stage:()=>string){
 const service=createMemoryService(e,{testMode:true});
 let tls:ReturnType<typeof createServer>|undefined,mcp:Awaited<ReturnType<typeof mcpClient>>|undefined,requestNumber=0;
 const close=()=>{tls?.closeAllConnections();tls?.close();void mcp?.close();service.closeAllConnections();service.close();};
 try{
 service.listen(0,'127.0.0.1');await once(service,'listening');
 mcp=await mcpClient(`http://127.0.0.1:${(service.address() as any).port}/v1/commands`,credential);
 const port=Number(new URL(mcp.endpoint).port),bearer=mcp.token,client=mcp;
 // Fixture trust is scoped to this client's requests; the OS trust store is untouched.
 const ca=join(root,'ca.pem'),caKey=join(root,'ca.key'),key=join(root,'localhost.key'),cert=join(root,'localhost.pem');
 const config=join(root,'tls.cnf');writeFileSync(config,'[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=Memoir fictional localhost\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n');
 const openssl=(args:string[])=>execFileSync('/usr/bin/openssl',args,{stdio:'pipe'});
 openssl(['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Memoir fictional CA','-keyout',caKey,'-out',ca]);
 openssl(['req','-new','-newkey','rsa:2048','-nodes','-config',config,'-keyout',key,'-out',join(root,'localhost.csr')]);
 openssl(['x509','-req','-in',join(root,'localhost.csr'),'-CA',ca,'-CAkey',caKey,'-CAcreateserial','-days','1','-extfile',config,'-extensions','ext','-out',cert]);
 tls=createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
  const upstream=httpRequest({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},answer=>{res.writeHead(answer.statusCode!,answer.headers);answer.pipe(res);});
  upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
 });tls.listen(0,'127.0.0.1');await once(tls,'listening');
 const endpoint=`https://127.0.0.1:${(tls.address() as any).port}/v1/mcp`;
 const rpc=async(method:string,params?:unknown)=>{
  const body={jsonrpc:'2.0',id:++requestNumber,method,params};
  const response:any=await new Promise((yes,no)=>{
   const req=request(endpoint,{method:'POST',ca:readFileSync(ca),headers:{authorization:`Bearer ${bearer}`,'content-type':'application/json'}},res=>{
    let text='';res.on('data',data=>text+=data);res.on('end',()=>{try{assert.equal(res.statusCode,200);yes(JSON.parse(text));}catch(error){no(error);}});
   });req.on('error',no);req.end(JSON.stringify(body));
  });
  const issued=method==='tools/call'&&(params as any)?.arguments?.command==='startup'?contextIdFromText(response.result?.content?.[0]?.text??''):undefined;
  wire.push({stage:stage(),body,response,...(issued?{serverContext:client.serverContext(issued)}:{})});writeFileSync(join(root,'mcp.json'),JSON.stringify(wire,null,2)+'\n',{mode:0o600});
  if(response.error)throw Error(JSON.stringify(response.error));return response.result;
 };
 return {endpoint,rpc,close};
 }catch(error){close();throw error;}
}

export async function directModelAcceptance(privateStateRoot:string,output:string,configuration?:string){
 assert.ok(privateStateRoot&&output,'Supply private state root and a fresh evidence directory.');
 const root=resolve(output);mkdirSync(root,{mode:0o700});
 const save=(name:string,value:unknown)=>writeFileSync(join(root,name),JSON.stringify(value,null,2)+'\n',{mode:0o600});
const runtime=loadRuntimeConfig(configuration??new URL('../runtime.json',import.meta.url));
assert.equal(runtime.connections[runtime.workloads.editor.connection].adapter,'chatgpt-subscription');
assert.equal(runtime.connections[runtime.workloads.scribe.connection].adapter,'chatgpt-subscription');
assert.equal(runtime.workloads.editor.model,'gpt-6.2-sol');
assert.equal(runtime.workloads.scribe.model,'gpt-6.2-sol');
assert.equal(runtime.workloads.scribe.thinkingLevel,'medium');
save('runtime.json',runtime);
const sourceIdentity=recordTrialSource(root,new URL(import.meta.url)).commit;
const sourceDiff=execFileSync('git',['diff','HEAD'],{cwd:new URL('../',import.meta.url),encoding:'utf8'});
writeFileSync(join(root,'source.diff'),sourceDiff,{mode:0o600});
const connections=localConnections(runtime,resolve(privateStateRoot),builtinModels());
const fixture=createDirectFixture(root),{e,m,account}=fixture;
const wire:any[]=[];
let transport:Awaited<ReturnType<typeof directEndpoint>>|undefined,worker:Promise<any>|undefined,workerResult:any,task:string|undefined;
const fact=directDeliveryNotice;
let stage='setup';
try{
 transport=await directEndpoint(e,account.token,root,wire,()=>stage);
 const {rpc,endpoint}=transport;
 const initialize=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'pi-direct-acceptance',version:'1'}});
 const listed=await rpc('tools/list');assert.equal(listed.tools.length,1);assert.equal(listed.tools[0].name,'memoir');
 const tool=listed.tools[0];
 const maybeProcess=()=>{
  if(worker)return;
  const pending=e.store.list('batch',{memoir:m.memoir,state:'pending'}).find(row=>row.data.kind==='report');
  if(!pending)return;
  task=fixtureScribe(e,m.memoir,{assignment:'Integrate the contributed workshop instructions and answer the contributor.',batch:pending.id,required:['sys_testing']},'process').task;
  console.log(JSON.stringify({stage:'scribe-start',task,model:runtime.workloads.scribe.model}));
  worker=runConfiguredWorker(e,task,runtime,connections,{testMode:true,maxCalls:null,contextCeiling:100000,durable:{storageDir:join(root,'durable'),lostRequestCharge:1},charge:message=>message.stopReason==='error'||message.stopReason==='aborted'?null:1}).then(result=>{workerResult=result;save('scribe-result.json',result);return result;});
  // Preserve rejection immediately even if the outside actor is still working.
  void worker.catch(error=>save('scribe-failure.json',{message:String(error)}));
 };
 const actor=async(label:string,prompt:string)=>{
  stage=label;let calls=0;
  const inference=await resolveInference(runtime,'editor',connections);
  const tools:AgentTool[]=[{name:tool.name,label:tool.name,description:tool.description,parameters:tool.inputSchema,executionMode:'sequential',execute:async(_id,args)=>{
   const result=await rpc('tools/call',{name:tool.name,arguments:args});
   console.log(JSON.stringify({stage:label,command:(args as any).command,isError:result.isError??false}));maybeProcess();
   return {content:result.content,details:{isError:result.isError??false}};
  }}];
  const agent=new Agent({initialState:{model:inference.model,thinkingLevel:inference.thinkingLevel,systemPrompt:initialize.instructions,tools},toolExecution:'sequential',streamFn:async(model,context,options)=>{
   calls++;save(`${label}-request-${calls}.json`,context);console.log(JSON.stringify({stage:label,call:calls,model:model.id}));return inference.stream(model,context,options);
  }});
  agent.subscribe(event=>{if(event.type!=='message_update')appendFileSync(join(root,`${label}-events.jsonl`),JSON.stringify(event)+'\n',{mode:0o600});});
  await agent.prompt(prompt+'\n\nThis is a developer test. Before ending, retain a final test reflection on Memoir itself, including anything missing and at least one system instruction, tool field, command or step that cost you time, misled you or was not needed for the task, or that none was. Keep that reflection out of your answer.');
  const last=agent.state.messages.findLast(message=>message.role==='assistant');
  assert.ok(last&&last.role==='assistant');save(`${label}-messages.json`,agent.state.messages);
  assert.equal(last.stopReason,'stop',last.errorMessage);
  directActorReflection(e,account.token,wire,label);
  const answer=last.content.filter(block=>block.type==='text').map(block=>block.text).join('\n');
  save(`${label}-answer.json`,{answer,calls,usage:last.usage});return {answer,calls};
 };
 save('manifest.json',{sourceIdentity,sourceDirty:!!sourceDiff,endpoint,memoir:m.memoir,index:m.index,source:fact,external:runtime.workloads.editor,scribe:runtime.workloads.scribe,scope:'Real Pi actors through fictional HTTPS MCP; not native Claude/Codex execution. Synthetic internal accounting units, not subscription charges.'});
 const contribution=await actor('contribution',`Use the connected Memoir for our fictional Alder workshop. Please remember this standing delivery notice for future assistants: "${fact}" The source is the workshop's fictional standing delivery notice. Briefly tell me whether it was sent for processing or already integrated.`);
 assert.ok(worker,'The real actor must send a memory contribution.');await worker;
 assert.equal(workerResult.state,'finished','The actual scribe must finish before fresh recall.');
 assert.equal(e.tasks.status(task!).state,'finished');
 assert.ok(e.store.list('publication',{parent:task!}).length,'A finished task alone is not publication.');
 assert.ok(e.store.list('source',{memoir:m.memoir}).some(source=>source.data.content===fact),'The supplied notice must be retained verbatim.');
 save('scribe-task.json',e.store.get(task!));
 save('pages.json',e.store.list('page',{memoir:m.memoir}));
 save('sources.json',e.store.list('source',{memoir:m.memoir}));
 const recall=await actor('recall','What are Alder workshop’s standing parcel delivery instructions, and who can approve an exception? Use its connected memory and do not guess.');
 const starts=wire.filter(record=>record.body.method==='tools/call'&&record.body.params.arguments.command==='startup');
 const contextId=(record:any)=>contextIdFromText(record.response.result.content[0].text);
 const contributionId=contextId(starts.find(record=>record.stage==='contribution'));
 const recallId=contextId(starts.find(record=>record.stage==='recall'));
 assert.ok(contributionId&&recallId&&contributionId!==recallId,'Fresh actors must establish different reading identities.');
 assert.match(recall.answer,/16:30|4:30/);assert.match(recall.answer,/east gate/i);assert.match(recall.answer,/Mira Vale/);
 const result={passed:true,sourceIdentity,contribution,recall,scribe:workerResult,contexts:{contribution:contributionId,recall:recallId},scope:'Actual HTTPS contribution, Sol publication and fresh Sol recall. Pi actors, not native CLI or resident desktop chats.'};
 save('summary.json',result);console.log(JSON.stringify(result));
}catch(error){save('failure.json',{stage,message:String(error),stack:error instanceof Error?error.stack:null,task});throw error;}
finally{if(worker)await worker.catch(()=>{});transport?.close();fixture.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [privateStateRoot,output,configuration]=process.argv.slice(2);
 await directModelAcceptance(privateStateRoot,output,configuration);
}
