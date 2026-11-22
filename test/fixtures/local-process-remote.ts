/** Fictional inference below the production local processor composition. */
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {mkdtempSync,realpathSync,mkdirSync,chmodSync,readFileSync,writeFileSync,existsSync,readdirSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {generateKeyPair,exportJWK} from 'jose';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {Engine} from '../../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../../src/unit.ts';
import {openHostStateFile} from '../../src/host-state-file.ts';
import {fundLocalUnit,localAdmin} from '../../src/local-admin.ts';
import {loadSystem} from '../../src/system.ts';
import {createMemoryService} from '../../src/memory-service.ts';
import {grantDelegatedReading,publicSigningKey} from '../../src/delegated-read-auth.ts';
import {fixtureConfig} from './local-processing-script.ts';
import {fixtureScribe} from '../helpers.ts';
const root=realpathSync(mkdtempSync(join(tmpdir(),'local-process-remote-'))),directory=join(root,'instance'),container=join(root,'credentials');
const mode=Number(process.argv[2]),unitMode=true,host=join(root,'host.sqlite');mkdirSync(container,{mode});chmodSync(container,mode);mkdirSync(join(container,'chatgpt'),{mode:0o700});
const credential=join(container,'chatgpt','fictional.json');writeFileSync(credential,'DO NOT READ PROVIDER MATERIAL',{mode:0o600});
const info=(()=>{const f=createUnitEngine(directory,'Finance','create');f.engine.close();return {memoir:f.unit.memoir};})();
fundLocalUnit(directory,100000,'fund');localAdmin(['host-resource',host,fixtureConfig.resource,'available']);
const {engine:source,unit:companyUnit}=createUnitEngine(join(root,'source'),'Company','found');const company={memoir:companyUnit.memoir,index:companyUnit.ordinary.root};
const sourcePage=source.store.get(company.index)!;sourcePage.data.body='FICTIONAL COMPANY READY';source.store.put(sourcePage);
const key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
const grant=grantDelegatedReading(source,company.memoir,info.memoir,'finance',publicSigningKey(key));
const delegated={endpoint:'',issuers:[]};const server=createMemoryService(source,{delegated});server.listen(0,'127.0.0.1');await once(server,'listening');
delegated.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;let requests=0,resolutions=0,calls=0,delivered=false;
server.on('request',()=>requests++);
const actualFetch=globalThis.fetch;mock.method(globalThis,'fetch',async(input:any,init:any)=>{assert.equal(new URL(String(input)).origin,new URL(delegated.endpoint).origin,'Only fictional source HTTP is allowed');return actualFetch(input,init);});
const authority=join(root,'authority.json'),reading=join(root,'reading.json'),runtime=join(root,'runtime.json'),processing=join(root,'processing.json');
writeFileSync(authority,JSON.stringify({format:'memoir-authority-1',memoir:info.memoir,kid:'finance',privateJwk:key,routes:[{target:company.memoir,grant}]}),{mode:0o600});
writeFileSync(reading,JSON.stringify({connections:[{from:info.memoir,name:'company',target:company.memoir,grant}],addresses:{[company.memoir]:delegated.endpoint},delegated:{endpoint:'https://fictional.invalid/v1/commands',issuers:[{authority}]}}),{mode:0o600});
const selection={connection:'subscription',model:'fixture',thinkingLevel:'off'};
writeFileSync(runtime,JSON.stringify({version:1,connections:{subscription:{adapter:'chatgpt-subscription',provider:'openai',credentialRef:'chatgpt'}},workloads:{scribe:selection,editor:selection,'system-test':selection}}),{mode:0o600});
writeFileSync(processing,JSON.stringify({...fixtureConfig,runtime,privateStateRoot:container}),{mode:0o600});
process.env.MEMOIR_REMOTE_WORKER_CONNECTIONS=reading;delete process.env.MEMOIR_FEEDBACK_CONFIGURATION;
const model:Model<Api>={id:'fixture',name:'Fictional provider',api:'openai-responses',provider:'openai',baseUrl:'https://fictional.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
const queue:any[]=[{name:'read',arguments:{memoir:'company',page:'index'}}];
mock.module(new URL('../../src/chatgpt-connection.ts',import.meta.url).href,{namedExports:{chatgptSubscriptionConnection:(path:string)=>{
  assert.equal(path,join(container,'chatgpt'),'Production localConnections resolves the configured credential child');
  return {resolve:async()=>{resolutions++;return {model,stream:async(_model:any,context:any)=>{
    const last=context.messages.findLast((m:any)=>m.role==='toolResult');
    if(last){assert.equal(last.isError,false,JSON.stringify(last));const output=JSON.parse(last.content[0].text),result=output.result??output;
      if(result.status==='withheld')queue.unshift(...result.missing.map((p:any)=>({name:'read',arguments:{memoir:p.memoir??'company',page:p.id??p.page}})));
      else {const completed=queue.shift();if(completed?.arguments.memoir==='company'&&completed.arguments.page==='index'){assert.match(result.markdown,/FICTIONAL COMPANY READY/);delivered=true;}}
    }
    const action=queue[0]??{name:'task_finish',arguments:{outcome:'success',completion:'Inspected the fictional Company index through the sealed worker tool.'}};
    const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'fixture-'+calls++,...action}],api:model.api,provider:model.provider,model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};
    const stream=createAssistantMessageEventStream();stream.push({type:'done',reason:'toolUse',message});return stream;
  }}}};
}}});
try{
  const {localProcess}=await import('../../src/local-process.ts');
  const args=['drain','--unit',directory,processing,'--host-state',host];
  const idle=await localProcess(args);assert.equal(idle.calls,0);assert.equal(resolutions,0);assert.equal(requests,0);assert.equal(existsSync(join(container,'worker-read-holders')),false);
  const local=openUnitEngine(directory),hostState=openHostStateFile(host);
  try{if(hostState)local.attachResourceState(hostState);local.configureInternalExecution(info.memoir,fixtureConfig.resource);fixtureScribe(local,info.memoir,{assignment:'Read the optional Company index and finish without edits.'});}finally{local.close();hostState?.close();}
  const result=await localProcess(args);assert.deepEqual(result.errors,[]);assert.equal(result.reason,'drained');assert.ok(delivered);assert.ok(requests>0);
  const holderRoot=directory;
  assert.equal(statSync(container).mode&0o777,mode);assert.equal(statSync(join(directory)).mode&0o777,0o700);assert.equal(statSync(join(holderRoot,'worker-read-holders')).mode&0o777,0o700);
  const holders=readdirSync(join(holderRoot,'worker-read-holders'));assert.equal(holders.length,1);assert.equal(statSync(join(holderRoot,'worker-read-holders',holders[0])).mode&0o777,0o600);
  if(unitMode)assert.equal(existsSync(join(container,'worker-read-holders')),false,'Unit reading state must stay with the unit, outside provider credential custody');
  const before={requests,resolutions,calls};await localProcess(args);assert.deepEqual({requests,resolutions,calls},before);
  assert.deepEqual(readdirSync(join(container,'chatgpt')),['fictional.json']);assert.equal(readFileSync(credential,'utf8'),'DO NOT READ PROVIDER MATERIAL');assert.equal(statSync(credential).mode&0o777,0o600);assert.equal(statSync(join(container,'chatgpt')).mode&0o777,0o700);
  console.log(JSON.stringify({verified:true,unitMode,mode:mode.toString(8),requests,resolutions,calls,providerRequests:0}));
}finally{mock.restoreAll();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});source.close();rmSync(root,{recursive:true,force:true});}
