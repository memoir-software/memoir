/** Real released APIs; scripted inference only. No positive SQL writes. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
const [root,out]=process.argv.slice(2),load=p=>import(pathToFileURL(join(root,p)).href);
const {initializeLocalInstance}=await load('src/local-admin.ts'),{createLocalMemoir}=await load('src/local-create.ts'),{changeLocalAccess}=await load('src/local-access.ts');
const {Engine}=await load('src/engine/core.ts'),{runDurableWorker}=await load('src/durable-runner.ts');
const {durableScript,fictionalModel}=await load('test/pi-durable-fixture.ts');
const {createMemoryService}=await load('src/memory-service.ts'),{createCommandApi}=await load('src/command-api.ts');
const {MemoirClient}=await load('src/memoir-client.ts'),{ClientStateStore}=await load('src/client-state.ts');
const {changeClientConfiguration}=await load('src/local-client-config.ts');
const {fixtureConfig,scriptedExecutor}=await load('test/fixtures/local-processing-script.ts');
const sha=x=>createHash('sha256').update(x).digest('hex'),json=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600});
const installation=join(out,'installation'),clientRoot=join(out,'client'),hostRoot=join(out,'host');
mkdirSync(clientRoot,{mode:0o700});mkdirSync(hostRoot,{mode:0o700});
const trajectory=[],call=(op,f)=>{try{const r=f();trajectory.push({op,result:r});return r;}catch(e){trajectory.push({op,error:{code:e.code,message:e.message}});throw e;}};
const info=call('initializeLocalInstance',()=>initializeLocalInstance(installation,'Fictional complete workshop','Fictional owner'));
const connection=JSON.parse(readFileSync(info.connection,'utf8')),database=join(installation,'instance.sqlite');
const runtime={version:1,connections:{scripted:{adapter:'scripted',provider:'simulation',credentialRef:'unused'}},workloads:Object.fromEntries(['scribe','manager','system-test'].map(k=>[k,{connection:'scripted',model:'local-script',thinkingLevel:'off'}]))};
json(join(hostRoot,'runtime.json'),runtime);
json(join(hostRoot,'processing.json'),{...fixtureConfig,runtime:join(hostRoot,'runtime.json'),privateStateRoot:join(hostRoot,'state'),ordinaryMemoirs:[info.memoir]});
mkdirSync(join(hostRoot,'state'),{mode:0o700});
json(join(installation,'instance.sqlite.search.json'),{provider:'local-jina-v2-small-en',modelDirectory:join(hostRoot,'not-installed-model')});
const sibling=call('createLocalMemoir',()=>createLocalMemoir(installation,'sibling',{name:'Fictional unrelated workshop',account:'Other owner',endpoint:'http://127.0.0.1:9/v1/commands',processing:join(hostRoot,'processing.json'),search:false}));
const granted=call('changeLocalAccess.grant',()=>changeLocalAccess(installation,'reader',{operation:'grant',memoir:info.memoir,name:'Ordinary reader',scope:[info.memoir],endpoint:'http://127.0.0.1:9/v1/commands',connection:'reader'}));
const delivered=JSON.parse(readFileSync(join(installation,'access','reader','connection.json'),'utf8'));
const clientConfig={connections:[{name:'workshop',endpoint:delivered.endpoint,token:delivered.token,identity:info.memoir,startup:true}]};
call('changeClientConfiguration',()=>changeClientConfiguration(join(clientRoot,'memoirs.json'),'install',{mode:'stdio',expectedHash:null,configuration:clientConfig}));
const e=new Engine(database);let server,client,scenario;
try{
 e.fund(info.memoir,100000,'fictional-installation-fund');
 const key=()=>crypto.randomUUID();
 const outside=call('contexts.open',()=>e.contexts.open(connection.credential,key()));
 const prepare=(token,page)=>{for(const p of e.preparationStatus(token,page))if(!p.delivered){const result=call('read',()=>e.read(token,p.id));assert.equal(result.status,'delivered');}};
 prepare(outside.token,outside.entry);prepare(outside.token,info.index);prepare(outside.token,'sys_owner');
 function contribution(memoir,index,text){
  prepare(outside.token,index);
  call('unsent.source',()=>e.unsent.source(outside.token,memoir,{title:'Fictional installation witness',content:text},key()));
  call('unsent.add',()=>e.unsent.add(outside.token,memoir,{kind:'memory',text,pages:[index]},key()));
  const sent=call('unsent.send',()=>e.unsent.send(outside.token,memoir,key()));const batch=sent.batches.find(b=>b.kind==='memory').batch;
  return call('tasks.launchBatch',()=>e.tasks.launchBatch(batch,1000,key()));
 }
 const completed=contribution(info.memoir,info.index,'The fictional workshop accepts deliveries until 17:00.');
 const limits={maxCalls:100,contextCeiling:100000,charge:()=>1,durable:{storageDir:join(installation,'durable')}};
 const completedResult=await scriptedExecutor()(e,completed.task,limits);
 assert.equal(completedResult.state,'finished');trajectory.push({op:'runDurableWorker.completed',result:completedResult});
 const managerIndex=e.store.get(info.manager).data.index;
 const privateSave=contribution(info.manager,managerIndex,'The fictional owner considered delivery policy. One observation is not enough to justify a reorganization.');
 const privateResult=await scriptedExecutor({memoryBody:()=> 'The fictional owner considered delivery policy. One observation is not enough to justify a reorganization.'})(e,privateSave.task,limits);
 assert.equal(privateResult.state,'finished');trajectory.push({op:'runDurableWorker.private-owner-save',result:privateResult});
 const pending=contribution(info.memoir,info.index,'The fictional workshop requires a blue receiving label.');
 const stop=new AbortController();
 const pendingResult=await runDurableWorker(e,pending.task,{model:fictionalModel('scripted-installation'),stream:durableScript('index','Index',{midRequest:step=>{if(step===2){setImmediate(()=>stop.abort());return true;}return false;}}),interrupt:stop.signal,thinkingLevel:'off',maxCalls:20,contextCeiling:100000,charge:()=>1,durable:{storageDir:join(installation,'durable')}});
 assert.ok(!['finished','failed','stopped'].includes(e.store.get(pending.task).state));assert.ok(readdirSync(join(installation,'durable')).some(x=>x.endsWith('.sqlite')));trajectory.push({op:'runDurableWorker.interrupted',result:pendingResult});
 const api=createCommandApi(e),backend={contract:async()=>api.contract(),command:r=>api.command(delivered.token,r)};
 client=new MemoirClient([{name:'workshop',backend}],{store:new ClientStateStore(join(clientRoot,'contexts.sqlite'),'fictional-installation')});
 const startup=await client.call({command:'startup'}),text=startup.content.map(c=>c.text).join('\n'),context=/Context ID: (c-[a-z0-9]+)/.exec(text)?.[1];assert.ok(context,text);
 const undelivered=await client.prepare({command:'memory',context,arguments:{memoir:'workshop',text:'A fictional client result has not yet been delivered.'}});
 trajectory.push({op:'MemoirClient.prepare.undelivered',context,result:undelivered});client.close();client=undefined;
 server=createMemoryService(e,{publicUrl:'https://memoir.example'});server.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}`,redirect='http://127.0.0.1:9/callback';
 const registered=await fetch(base+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'Fictional capture connector',redirect_uris:[redirect]})});assert.equal(registered.status,201);const {client_id}=await registered.json();
 const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
 const query=new URLSearchParams({response_type:'code',client_id,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',state:'fictional',scope:'memoir'});
 const page=await fetch(base+'/oauth/authorize?'+query);assert.equal(page.status,200);const html=await page.text(),hidden=Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1],m[2].replace(/&#(\d+);/g,(_,c)=>String.fromCharCode(Number(c)))]));
 const accepted=await fetch(base+'/oauth/authorize',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',origin:'https://memoir.example'},body:new URLSearchParams({...hidden,token:connection.credential})});assert.equal(accepted.status,302);
 const code=new URL(accepted.headers.get('location')).searchParams.get('code');
 const exchanged=await fetch(base+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect,client_id,code_verifier:verifier})});assert.equal(exchanged.status,200);const tokens=await exchanged.json();json(join(clientRoot,'oauth-result.json'),tokens);trajectory.push({op:'OAuth.registration-authorization-exchange',client:client_id,grantRetained:true});
 await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});server=undefined;
 const modelInputs=e.store.db.prepare("SELECT count(*) n FROM records WHERE kind='model-input'").get().n;assert.ok(modelInputs>0);
 scenario={format:'memoir-fictional-installation-scenario-1',roots:{installation,client:clientRoot,host:hostRoot},info,sibling,granted,completed:completedResult,privateSave:privateResult,pending:pendingResult,modelInputs,coverage:{normalBatchAdmission:true,privateOwnerSave:true,realDurableRunner:true,modelInputs:true,oauth:true,clientUndeliveredResult:true,processingEnrollment:true,searchConfigurationOnly:true},conversionReady:false};
}finally{client?.close();if(server)await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});e.close();}
let interrupted=false;try{changeLocalAccess(installation,'interrupted-reader',{operation:'grant',memoir:info.memoir,name:'Pending delivery reader',scope:[info.memoir],endpoint:'http://127.0.0.1:9/v1/commands',connection:'pending'},{at:stage=>{if(stage==='committed')throw Error('FICTIONAL_INTERRUPTED_AFTER_ACCESS_COMMIT');}});}catch(error){if(error.message!=='FICTIONAL_INTERRUPTED_AFTER_ACCESS_COMMIT')throw error;interrupted=true;trajectory.push({op:'changeLocalAccess.interrupted',stage:'committed',error:error.message});}
assert.equal(interrupted,true);assert.ok(existsSync(join(installation,'access','interrupted-reader','prepared.json')));assert.equal(existsSync(join(installation,'access','interrupted-reader','complete.json')),false);
// Normalize only ordinary filesystem privacy of new fictional API artifacts. No data edits.
function privateTree(dir){for(const n of readdirSync(dir,{withFileTypes:true})){const p=join(dir,n.name);chmodSync(p,n.isDirectory()?0o700:0o600);if(n.isDirectory())privateTree(p);}}
for(const dir of [installation,clientRoot,hostRoot])privateTree(dir);
json(join(out,'trajectory.json'),trajectory);
const db=new DatabaseSync(database,{readOnly:true});try{const summary=db.prepare('SELECT kind,state,count(*) n FROM records GROUP BY kind,state ORDER BY kind,state').all();json(join(out,'source-record-summary.json'),summary);}finally{db.close();}
json(join(out,'scenario.json'),{...scenario,sourceStopped:true,quiescence:'All owned worker promises, client and localhost server closed; Engine and final read-only database closed; interrupted access API unwound before this assertion. Successful producer subprocess exit is separately bound. No arbitrary outside-writer observation.'});
console.log(JSON.stringify({roots:{installation,client:clientRoot,host:hostRoot},interruptedPrivateDelivery:true,allOwnedProcessesClosed:true,conversionReady:false}));
