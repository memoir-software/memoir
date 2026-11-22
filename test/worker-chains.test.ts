import {scriptedNames} from '../tools/scripted-names.ts';
import {scriptedRead} from './helpers.ts';
import {ConnectionEvidence,connectionTool} from './connection-evidence.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,decodeJwt} from 'jose';
import {readdirSync,readFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {WorkerReadHolders} from '../src/worker-read-holder.ts';
import {RemoteWorkerReads,type RemoteWorkerConnection} from '../src/remote-worker-client.ts';
import {retainForeignReference,routeReservationId} from '../src/foreign-references.ts';
import {contentRevision} from '../src/pages.ts';
import {row,MemoirError,digest} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
import {worker,markdown} from './helpers.ts';
const id=()=>crypto.randomUUID();
const departmentContext='In this fictional department, local procedures are maintained separately from methods shared by the wider company. The department’s guidance describes how its own work uses those methods rather than replacing the company’s account of them. Finance provides a route to the shared material, which readers may consult when they need the general background. This separation lets the department retain its local context while the company maintains its own method and qualifications. A link identifies useful further reading; it does not claim that the department has copied, verified or taken responsibility for every statement there.';
async function fixture(){
  let clock=Date.parse('2026-10-26T12:00:00Z');
  const evidence=new ConnectionEvidence('memoir-worker-chains-'),dir=evidence.root;
  const make=(name:string)=>{const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional owner',true);e.fund(m.memoir,100000,id());return {e,m,a};};
  const local=make('Department'),finance=make('Finance'),company=make('Company'),servers:ReturnType<typeof createMemoryService>[]=[],traffic:{source:string;operation:string}[]=[];
  const start=async(source:typeof company)=>{
    const config:DelegatedConfiguration={endpoint:'',issuers:[]},server=createMemoryService(source.e,{delegated:config});servers.push(server);
    server.listen(0,'127.0.0.1');await once(server,'listening');config.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;return config;
  };
  const financeConfig=await start(finance),companyConfig=await start(company),fetch=globalThis.fetch;
  globalThis.fetch=async(...args)=>{const endpoint=String(args[0]),source=endpoint===financeConfig.endpoint?finance.m.memoir:endpoint===companyConfig.endpoint?company.m.memoir:undefined;
    if(source)traffic.push({source,operation:JSON.parse(args[1]!.body as string).operation});return fetch(...args);};
  const key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey),nextKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const issuer=finance.m.memoir; // A native issuer owns only its own unit.
  const firstGrant=grantDelegatedReading(finance.e,finance.m.memoir,local.m.memoir,'department-key',publicSigningKey(key));
  const nextGrant=grantDelegatedReading(company.e,company.m.memoir,issuer,'finance-key',publicSigningKey(nextKey));
  const config:DelegatedConfiguration={endpoint:'https://department.invalid/v1/commands',issuers:[{memoir:local.m.memoir,kid:'department-key',privateJwk:key,routes:[{target:finance.m.memoir,endpoint:financeConfig.endpoint,grant:firstGrant,name:'finance'}]}]};
  financeConfig.issuers.push({memoir:issuer,kid:'finance-key',privateJwk:nextKey,routes:[{target:company.m.memoir,endpoint:companyConfig.endpoint,grant:nextGrant,name:'company'}]});
  const routes:RemoteWorkerConnection[]=[{from:local.m.memoir,name:'finance',target:finance.m.memoir,endpoint:financeConfig.endpoint,grant:firstGrant}];
  const connect=()=>local.e.remoteReads=new RemoteWorkerReads(local.e,()=>routes,{privateStateRoot:dir,configuration:()=>config});connect();
  const page=(source:typeof company,name:string,body:string,parent=source.m.index)=>{const p={id:'p_'+id().replaceAll('-',''),memoir:source.m.memoir,name,title:name,parent,requires:[],links:[],body,revision:'',updated:source.e.now()};p.revision=contentRevision(p);source.e.store.put(row('page',p.id,source.m.memoir,p));const parentRow=source.e.store.get(parent)!;parentRow.data.links.push({target:p.id,door:false});parentRow.data.body+=`\n\n[[${p.id}]] introduces ${name}.`;parentRow.data.revision=contentRevision(parentRow.data);source.e.store.put(parentRow);return p.id;};
  const pre=page(company,'principle','COMPANY PREPARATION'),target=page(company,'method','COMPANY METHOD',pre),later=page(company,'later','LATER METHOD');
  const door=(containing:string,targetPage=target,spelling='company:method')=>{
    const ref=retainForeignReference(finance.e.store,finance.m.memoir,{memoir:company.m.memoir,page:targetPage,route:'company',name:'method'});
    const p=finance.e.store.get(containing)!;p.data.body+=`\n\nFor the method, open → [[${spelling}]].`;p.data.links.push({target:ref.id,door:true});p.data.revision=contentRevision(p.data);finance.e.store.put(p);
  };door(finance.m.index);
  const holderFile=()=>join(dir,'worker-read-holders',readdirSync(join(dir,'worker-read-holders')).find(f=>f.endsWith('.json'))!);
  const holder=()=>JSON.parse(readFileSync(holderFile(),'utf8'));
  const reopen=()=>{const db=local.e.databasePath,now=local.e.now.bind(local.e);local.e.close();local.e=openUnitEngine(join(db,'..'),{now});connect();};
  evidence.observe([local.e,finance.e,company.e]);
  return {dir,local,finance,company,config,financeConfig,companyConfig,routes,connect,page,door,target,pre,later,traffic,holder,holderFile,reopen,nextGrant,advance:(n:number)=>clock+=n*1000,close:async()=>{
    evidence.beforeClose();
    globalThis.fetch=fetch;for(const server of servers)await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    for(const source of [local,finance,company])source.e.close();evidence.cleanup();
  }};
}
function calls(e:Engine,w:ReturnType<typeof worker>,delivery?:any){
  const tools=workerTools(e,w.token,e.session(w.token).data.role,delivery);
  const raw=async(name:string,args:any,key:string=id())=>{args=scriptedNames(e,e.session(w.token).memoir,args);const tool=tools.find(t=>t.name===name)!;assert.ok(tool);return connectionTool(e,name,args,async()=>{const prepared=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key,prepared) as any).content[0].text);});};
  return (name:string,args:any,key?:string)=>name==='read'&&key===undefined?scriptedRead(raw,args):raw(name,args,key);
}
async function arrive(f:Awaited<ReturnType<typeof fixture>>){
  const w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);await call('read',{memoir:'finance',page:'index'});return {w,call};
}

test('sealed task follows Finance door to Company through its own same-holder chain, with no source participation',async()=>{
  {
    const f=await fixture();try{
      const {w,call}=await arrive(f),accounts=f.company.e.store.list('account').length;
      assert.equal(f.traffic.filter(t=>t.source===f.company.m.memoir).length,0,'an unopened optional door does no work');
      const read=await call('read',{memoir:'company',page:'method'});
      assert.equal(read.result.page,'method');assert.equal(read.result.deliveredPreparation,undefined);
      const holder=f.holder(),root=decodeJwt(holder.authorization.token),child=decodeJwt((Object.values(holder.authorizations)[0] as any).token);
      assert.equal(root.role,'report');assert.equal(child.role,root.role);assert.deepEqual(child.cnf,root.cnf);assert.equal(child.root_iat,root.root_iat);assert.equal(child.exp,root.exp);
      assert.equal(f.company.e.store.list('account').length,accounts);assert.equal(f.company.e.store.list('task').length,0);
      assert.equal(f.company.e.store.list('unsent_items').length,0);assert.equal(f.local.e.store.get(f.target),undefined);
      assert.equal(f.local.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(f.target)!.n,0);
      assert.equal(f.local.e.store.list('source').length,0);
      const data=JSON.stringify(f.local.e.store.db.prepare('SELECT * FROM records').all());
      for(const secret of [holder.key.d,holder.authorization.token,...Object.values(holder.authorizations).map((a:any)=>a.token)])assert.ok(!data.includes(secret));
      const before=f.traffic.length;await call('preparation',{memoir:'company',page:'method'});
      assert.deepEqual(f.traffic.slice(before).map(t=>[t.source,t.operation]),[[f.company.m.memoir,'delegated_read']]);
      assert.equal(f.local.e.session(w.token).memoir,f.local.m.memoir);
    }finally{await f.close();}
  }
});

test('cached terminal read works with Finance offline and survives actual Store and transport reopen',async()=>{
  const f=await fixture(),fetch=globalThis.fetch;try{
    const {w,call}=await arrive(f);await call('read',{memoir:'company',page:'method'});const first=f.holder();f.reopen();
    globalThis.fetch=async(...args)=>{if(String(args[0])===f.financeConfig.endpoint)throw Error('finance offline');return fetch(...args);};
    const before=f.traffic.length,result=await calls(f.local.e,w)('read',{memoir:'company',page:'later'});assert.equal(result.result.page,'later');
    assert.deepEqual(f.holder(),first);assert.deepEqual(f.traffic.slice(before).map(t=>t.source),[f.company.m.memoir]);
    assert.equal(f.company.e.store.list('remote-reader').length,1);
  }finally{globalThis.fetch=fetch;await f.close();}
});

test('lost terminal response and rejected admission retry pending input across restart and lazy root renewal',async()=>{
  for(const failure of ['lost','rejected']){
    const f=await fixture(),fetch=globalThis.fetch;try{
      const {w,call}=await arrive(f);let reject=true;
      if(failure==='lost')globalThis.fetch=async(...args)=>{const response=await fetch(...args);if(String(args[0])===f.companyConfig.endpoint&&reject){reject=false;await response.text();throw Error('lost terminal response');}return response;};
      const firstCall=failure==='rejected'?calls(f.local.e,w,(name:string)=>{if(name==='read'&&reject)throw new MemoirError('delivery_too_large','fixture rejected');}):call;
      await assert.rejects(()=>firstCall('read',{memoir:'company',page:'method'}),/fixture rejected|connection unavailable/);
      const state=f.local.e.store.list('worker-remote').find(r=>r.data.pending?.target===f.company.m.memoir)!;
      const request=structuredClone(state.data.pending),privateBefore=f.holder();assert.equal(state.data.acknowledge,undefined);
      assert.equal(f.company.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page IN (?,?)').get(f.target,f.pre)!.n,0,'the withheld packet grants no target or canonical prerequisite reading credit');
      globalThis.fetch=fetch;reject=false;f.advance(1800);f.reopen();
      const received=await calls(f.local.e,w)('read',{memoir:'company',page:'later'});
      assert.match(received.recovered,/did not run/);assert.equal(received.result.status,'withheld');assert.equal(received.result.markdown,undefined);
      assert.equal(f.local.e.store.get(state.id)!.data.acknowledge,undefined);assert.equal(f.local.e.store.get(state.id)!.data.pending,undefined);
      const after=f.holder();assert.equal(after.key.d,privateBefore.key.d);assert.equal(after.authorization.context,privateBefore.authorization.context);
      assert.equal(Object.values(after.authorizations).length,1);assert.equal((Object.values(after.authorizations)[0] as any).context,(Object.values(privateBefore.authorizations)[0] as any).context);
      assert.equal(f.company.e.store.list('remote-reader').length,1);
      assert.equal((await calls(f.local.e,w)('read',{memoir:'company',page:'later'})).result.page,'later');
    }finally{globalThis.fetch=fetch;await f.close();}
  }
});

test('unknown names do not crawl; unresolved known doors refresh discovery after route addition',async()=>{
  const f=await fixture();try{
    const w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);await assert.rejects(()=>call('read',{memoir:'unknown',page:'method'}));assert.equal(f.traffic.length,0);
    await call('read',{memoir:'finance',page:'index'});const onward=f.financeConfig.issuers[0].routes.splice(0);
    await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/foreign_door_unavailable/);
    f.financeConfig.issuers[0].routes.push(...onward);
    assert.equal((await call('read',{memoir:'company',page:'method'})).result.page,'method');
    assert.equal(f.traffic.filter(t=>t.operation==='delegated_discover').length,2);
  }finally{await f.close();}
});

test('root removal and task stop block chains; admitted local receipt still replays without authority',async()=>{
  const f=await fixture();try{
    const {w,call}=await arrive(f),key=id(),args={memoir:'company',page:'method'},read=await call('read',args,key),before=f.traffic.length;
    f.routes.splice(0);assert.deepEqual(await call('read',args,key),read);await assert.rejects(()=>call('read',args),/foreign_route_changed/);assert.equal(f.traffic.length,before);
    assert.equal((await call('read',{page:f.local.m.index})).status,'delivered');
    const task=f.local.e.store.get(w.task)!;task.state='stopped';f.local.e.store.put(task);
    await assert.rejects(()=>call('read',args),/task_not_running/);
  }finally{await f.close();}
});

test('source revocation refuses unadmitted terminal retry and preserves pending packet',async()=>{
  const f=await fixture();try{
    const {w}=await arrive(f);await assert.rejects(()=>calls(f.local.e,w,()=>{throw new MemoirError('delivery_too_large','fixture rejected');})('read',{memoir:'company',page:'method'}),/fixture rejected/);
    const before=structuredClone(f.local.e.store.list('worker-remote').find(r=>r.data.pending?.target===f.company.m.memoir)!);
    revokeDelegatedReading(f.company.e,f.nextGrant);
    await assert.rejects(()=>calls(f.local.e,w)('read',{memoir:'company',page:'later'}),/connection unavailable/);
    assert.deepEqual(f.local.e.store.get(before.id),before);
    assert.deepEqual(f.local.e.store.list('incident'),[]);assert.equal((await calls(f.local.e,w)('read',{page:f.local.m.index})).status,'delivered');
  }finally{await f.close();}
});

const reviewArgs={summary:'Local specialization',explanation:'An optional Company method, inspected through the assigned route.',sources:[]};
async function draftCompanyDoor(f:Awaited<ReturnType<typeof fixture>>){
  const actor=await arrive(f);await actor.call('read',{memoir:'company',page:'method'});await actor.call('read',{page:f.local.m.index});
  await actor.call('edit_prepare',{page:f.local.m.index});await actor.call('draft_write',{page:f.local.m.index,markdown:markdown('Index',departmentContext+'\n\nFor the shared method, open → [[company:method]].')});
  return actor;
}
async function publishCompanyDoor(f:Awaited<ReturnType<typeof fixture>>){
  const actor=await draftCompanyDoor(f),review=await actor.call('publication_review',reviewArgs);await actor.call('publication_commit',{token:review.token});return actor;
}
test('worker publishes a chained door and a fresh worker follows the local door without intermediary pages',async()=>{
  const f=await fixture();try{
    await publishCompanyDoor(f);
    assert.equal(f.local.e.store.list('publication').length,1);assert.equal(f.company.e.store.list('publication').length,0);
    const currentReference=()=>{const link=f.local.e.store.get(f.local.m.index)!.data.links.find((link:any)=>link.door)!;return f.local.e.store.get(link.target)!;};
    const binding=()=>{const ref=currentReference();return {kind:ref.kind,memoir:ref.data.memoir,page:ref.data.page};};
    const identity={kind:'foreign-reference',memoir:f.company.m.memoir,page:f.target};assert.deepEqual(binding(),identity);
    const before=f.traffic.length,w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);
    await assert.rejects(()=>call('read',{memoir:'company',page:'method'}));assert.equal(f.traffic.length,before,'unobserved retained names do no discovery');
    await call('read',{page:f.local.m.index});assert.equal(f.traffic.length,before,'opening the local containing page does no remote work');
    const old=f.company.e.store.get(f.target)!;old.data.name='renamed';old.data.title='Renamed';old.data.revision=contentRevision(old.data);f.company.e.store.put(old);f.page(f.company,'method','CURRENT NAMESAKE METHOD');
    const opened=await call('read',{memoir:'company',page:'method'});assert.equal(opened.result.page,'method');assert.match(opened.result.markdown,/CURRENT NAMESAKE METHOD/);
    assert.deepEqual(f.traffic.slice(before).filter(t=>t.source===f.finance.m.memoir).map(t=>t.operation),['delegated_discover','delegated_authorize']);
    assert.equal(f.local.e.store.list('worker-reading-origin',{actor:w.session}).length,0);
    assert.equal(f.company.e.store.list('task').length,0);assert.equal(f.company.e.store.list('unsent_items').length,0);
    assert.deepEqual(binding(),identity,'a named lookup cannot retarget the stored door');
    const original=await call('read',{memoir:'company',page:'renamed'});assert.match(original.result.markdown,/COMPANY METHOD/);assert.doesNotMatch(original.result.markdown,/CURRENT NAMESAKE METHOD/);
    const beforeLocal=f.traffic.length,local=await call('read',{page:f.local.m.index});
    assert.match(local.markdown,/→ \[\[company:renamed\]\]/);assert.equal(f.traffic.length,beforeLocal,'rendering the authenticated name does no remote work');
    assert.deepEqual(binding(),identity);assert.equal(currentReference().data.name,'renamed');
  }finally{await f.close();}
});

test('changed chained target or prerequisite needs rereading and a new exact review',async()=>{
  for(const which of ['target','pre'] as const){
    const f=await fixture();try{
      const {call}=await draftCompanyDoor(f),review=await call('publication_review',reviewArgs);
      const published=f.local.e.store.get(f.local.m.index),drafts=f.local.e.store.list('draft',{state:'active'});
      const p=f.company.e.store.get(f[which])!;p.data.body+=' Updated qualification.';p.data.revision=contentRevision(p.data);f.company.e.store.put(p);
      await assert.rejects(()=>call('publication_commit',{token:review.token}),/Open the foreign target/);
      assert.deepEqual(f.local.e.store.get(f.local.m.index),published);assert.deepEqual(f.local.e.store.list('draft',{state:'active'}),drafts);
      await call('read',{memoir:'company',page:'method'});
      await assert.rejects(()=>call('publication_commit',{token:review.token}),/Foreign source observations changed/);
      assert.deepEqual(f.local.e.store.get(f.local.m.index),published);assert.deepEqual(f.local.e.store.list('draft',{state:'active'}),drafts);
      const fresh=await call('publication_review',reviewArgs);await call('publication_commit',{token:fresh.token});
      assert.equal(f.local.e.store.list('publication').length,1);
    }finally{await f.close();}
  }
});

test('chained publication refuses source denial, expired renewal denial and changed local routes without fallback',async()=>{
  for(const failure of ['source','renewal','route','stop']){
    const f=await fixture();try{
      const {w,call}=await draftCompanyDoor(f),review=await call('publication_review',reviewArgs),before=f.traffic.length;
      const published=f.local.e.store.get(f.local.m.index),drafts=f.local.e.store.list('draft',{state:'active'});
      if(failure==='source')revokeDelegatedReading(f.company.e,f.nextGrant);
      if(failure==='renewal'){f.advance(1800);f.financeConfig.issuers[0].routes=[];}
      if(failure==='route')f.routes[0].endpoint='http://127.0.0.1:1/v1/commands';
      if(failure==='stop'){const task=f.local.e.store.get(w.task)!;task.state='stopped';f.local.e.store.put(task);}
      await assert.rejects(()=>call('publication_commit',{token:review.token}));
      assert.equal(f.local.e.store.list('publication').length,0);assert.equal(f.local.e.store.list('draft',{state:'active'}).length,1);
      assert.deepEqual(f.local.e.store.get(f.local.m.index),published);assert.deepEqual(f.local.e.store.list('draft',{state:'active'}),drafts);
      if(failure==='source')assert.deepEqual(f.traffic.slice(before).map(t=>t.source),[f.company.m.memoir]);
      if(failure==='route'||failure==='stop')assert.equal(f.traffic.length,before);
    }finally{await f.close();}
  }
});

test('unopened retained chained door permits local edits offline; an added occurrence requires validation',async()=>{
  const f=await fixture(),fetch=globalThis.fetch;try{
    await publishCompanyDoor(f);globalThis.fetch=async()=>{throw Error('offline');};
    const w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);await call('read',{page:f.local.m.index});const before=f.traffic.length;
    await call('edit_prepare',{page:f.local.m.index});await call('draft_write',{page:f.local.m.index,markdown:markdown('Index',departmentContext+'\n\nThe department has revised its local specialization.\n\nFor the shared method, open → [[company:method]].')});
    const review=await call('publication_review',reviewArgs);await call('publication_commit',{token:review.token});assert.equal(f.traffic.length,before);
    const next=calls(f.local.e,worker(f.local.e,f.local.m.memoir));await next('read',{page:f.local.m.index});
    await next('edit_prepare',{page:f.local.m.index});await next('draft_write',{page:f.local.m.index,markdown:markdown('Index',departmentContext+'\n\nThe department has revised its local specialization.\n\nFor the shared method, open → [[company:method]].\n\nAlso open → [[company:method]].')});
    const published=f.local.e.store.get(f.local.m.index),drafts=f.local.e.store.list('draft',{state:'active'});
    await assert.rejects(()=>next('publication_review',reviewArgs),{code:'remote_read_unavailable'});assert.equal(f.local.e.store.list('publication').length,2);
    assert.deepEqual(f.local.e.store.get(f.local.m.index),published);assert.deepEqual(f.local.e.store.list('draft',{state:'active'}),drafts);
    assert.deepEqual(f.local.e.store.list('incident'),[]);assert.equal((await next('read',{page:f.local.m.index})).status,'delivered');
  }finally{globalThis.fetch=fetch;await f.close();}
});

test('missing lineage holder refuses after reopen and a fresh successor owes new source preparation',async()=>{
  const f=await fixture();try{
    const {w,call}=await arrive(f);await call('read',{memoir:'company',page:'method'});const state=JSON.stringify(f.local.e.store.list('worker-remote'));
    renameSync(f.holderFile(),f.holderFile()+'.preserved');f.reopen();
    await assert.rejects(()=>calls(f.local.e,w)('read',{memoir:'company',page:'method'}),/remote_worker_context_lost/);
    assert.equal(JSON.stringify(f.local.e.store.list('worker-remote')),state);
    const next=await arrive(f),fresh=await next.call('read',{memoir:'company',page:'method'});
    assert.equal(fresh.result.deliveredPreparation,undefined);assert.equal(f.company.e.store.list('remote-reader').length,2);
  }finally{await f.close();}
});

test('source name reuse selects the current target and an explicit conflicting local route refuses',async()=>{
  const f=await fixture();try{
    const {call}=await arrive(f),old=f.company.e.store.get(f.target)!;old.data.name='renamed';old.data.title='Renamed';old.data.revision=contentRevision(old.data);f.company.e.store.put(old);f.page(f.company,'method','REPLACEMENT');
    const read=await call('read',{memoir:'company',page:'method'});assert.equal(read.result.page,'method');assert.match(read.result.markdown,/REPLACEMENT/);
    f.routes.push({...f.routes[0],name:'company'});await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/remote_read_configuration/);
  }finally{await f.close();}
});

test('ambiguous source routes require an explicit advertised name and never fall back after denial',async()=>{
  const f=await fixture();try{
    const second=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'finance-key',publicSigningKey(f.financeConfig.issuers[0].privateJwk));
    f.financeConfig.issuers[0].routes[0].name='first';f.financeConfig.issuers[0].routes.push({...f.financeConfig.issuers[0].routes[0],grant:second,name:'second'});
    const {call}=await arrive(f);await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/foreign_door_unavailable/);
    const read=await call('read',{memoir:'first',page:'method'});assert.equal(read.result.page,'method');
    revokeDelegatedReading(f.company.e,f.nextGrant);const before=f.traffic.length;
    await assert.rejects(()=>call('read',{memoir:'first',page:'method'}),/connection unavailable/);
    assert.deepEqual(f.traffic.slice(before).map(t=>t.source),[f.company.m.memoir]);
  }finally{await f.close();}
});

test('typed terminal expiry spends one renewal budget and source-local denial spends none',async()=>{
  const f=await fixture(),fetch=globalThis.fetch;try{
    const {call}=await arrive(f);await call('read',{memoir:'company',page:'method'});let attempts=0;
    globalThis.fetch=async(...args)=>{if(String(args[0])===f.companyConfig.endpoint){attempts++;return new Response(JSON.stringify({error:'delegated_expired'}),{status:403});}return fetch(...args);};
    const before=f.traffic.filter(t=>t.operation==='delegated_authorize').length;
    await assert.rejects(()=>call('read',{memoir:'company',page:'later'}),{code:'remote_read_unavailable'});assert.equal(attempts,2);
    assert.deepEqual(f.local.e.store.list('incident'),[]);assert.equal((await call('read',{page:f.local.m.index})).status,'delivered');
    assert.equal(f.traffic.filter(t=>t.operation==='delegated_authorize').length,before+1);
  }finally{globalThis.fetch=fetch;await f.close();}
});

test('late discovery after operation timeout admits no route and starts no onward work',async t=>{
  const f=await fixture(),fetch=globalThis.fetch;try{
    const {w,call}=await arrive(f);let release!:()=>void,entered!:()=>void;
    const arrived=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
    globalThis.fetch=async(...args)=>{const response=await fetch(...args);if(JSON.parse(args[1]!.body as string).operation==='delegated_discover'){entered();await gate;}return response;};
    t.mock.timers.enable({apis:['setTimeout']});const operation=call('read',{memoir:'company',page:'method'});await arrived;t.mock.timers.tick(5001);
    await assert.rejects(()=>operation,/connection_timeout/);const count=f.traffic.length;release();await new Promise<void>(r=>setImmediate(r));
    assert.equal(f.traffic.length,count);assert.equal(f.local.e.store.list('worker-reading-route',{actor:w.session}).length,1);
    assert.equal(f.company.e.store.list('remote-reader').length,0);
  }finally{t.mock.timers.reset();globalThis.fetch=fetch;await f.close();}
});

test('an authenticated onward alias cannot shadow the assigned local memoir name',async()=>{
  const f=await fixture();try{
    f.financeConfig.issuers[0].routes[0].name='department';const {call}=await arrive(f);
    await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/foreign_route_changed/);
    assert.equal((await call('read',{memoir:'department',page:'index'})).page,'index');
  }finally{await f.close();}
});

test('an inert reserved name or later conflicting descriptor rejects the complete catalog before any route admission',async()=>{
  for(const inert of [false,true]){
    const f=await fixture();try{
      const {w,call}=await arrive(f),conflict=inert?'reserved':'department';
      if(inert){const record=row('reading-reservation',routeReservationId(f.local.m.memoir,conflict),f.local.m.memoir,{name:conflict,target:'another-memoir'});record.state='retained';f.local.e.store.put(record);}
      f.financeConfig.issuers[0].routes.push({...f.financeConfig.issuers[0].routes[0],target:'another-target',grant:id(),name:conflict});
      await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/foreign_route_changed/);
      assert.equal(f.local.e.store.list('worker-reading-route',{actor:w.session}).length,1);
      assert.equal(f.company.e.store.list('remote-reader').length,0);
    }finally{await f.close();}
  }
});

test('discovery frontier bound refuses before issuing authority for excessive candidates',async()=>{
  const f=await fixture();try{
    const {call}=await arrive(f);f.financeConfig.issuers[0].routes=Array.from({length:33},(_,n)=>({target:'target-'+n,name:'route'+n,grant:id(),endpoint:f.companyConfig.endpoint}));
    await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/reading_discovery_limit/);
    assert.equal(f.traffic.filter(t=>t.operation==='delegated_authorize').length,0);assert.equal(f.traffic.filter(t=>t.source===f.company.m.memoir).length,0);
  }finally{await f.close();}
});

test('late onward issuance cannot save child authority or start terminal reading',async t=>{
  const f=await fixture(),fetch=globalThis.fetch;try{
    const {call}=await arrive(f);let release!:()=>void,entered!:()=>void;
    const arrived=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
    globalThis.fetch=async(...args)=>{const response=await fetch(...args);if(JSON.parse(args[1]!.body as string).operation==='delegated_authorize'){entered();await gate;}return response;};
    t.mock.timers.enable({apis:['setTimeout']});const operation=call('read',{memoir:'company',page:'method'});await arrived;t.mock.timers.tick(5001);
    await assert.rejects(()=>operation,/connection_timeout/);release();await new Promise<void>(r=>setImmediate(r));
    assert.equal(f.holder().authorizations,undefined);assert.equal(f.company.e.store.list('remote-reader').length,0);
  }finally{t.mock.timers.reset();globalThis.fetch=fetch;await f.close();}
});

test('a local read without memoir cannot select a remote alias spelled undefined',async()=>{
  const f=await fixture();try{
    f.financeConfig.issuers[0].routes[0].name='undefined';f.door(f.finance.m.index,f.target,'undefined:method');
    const local=f.page(f.local,'method','LOCAL METHOD'),{call}=await arrive(f);await call('read',{memoir:'undefined',page:'method'});
    const before=f.traffic.length;assert.equal((await call('read',{page:'method'})).page,'method');assert.equal(f.traffic.length,before);
  }finally{await f.close();}
});


for(const operation of ['delegated_discover','delegated_authorize','delegated_read'])test(`a remote ${operation} outage leaves local work available and retries the same authority`,async()=>{
 const f=await fixture(),fetch=globalThis.fetch;try{
  const {w,call}=await arrive(f),before=f.holder(),page=f.local.e.store.get(f.local.m.index),traffic=f.traffic.length;let failed=false;
  globalThis.fetch=async(...args)=>{if(!failed&&String(args[0])===(operation==='delegated_read'?f.companyConfig.endpoint:f.financeConfig.endpoint)&&JSON.parse(args[1]!.body as string).operation===operation){failed=true;throw Error('FICTIONAL-PRIVATE-TRANSPORT-DETAIL');}return fetch(...args);};
  await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),(error:any)=>{assert.equal(error.code,'remote_read_unavailable');assert.doesNotMatch(error.message,/FICTIONAL-PRIVATE/);return true;});
  assert.equal(failed,true);assert.deepEqual(f.local.e.store.list('incident'),[]);assert.deepEqual(f.local.e.store.get(f.local.m.index),page);
  assert.equal((await call('read',{page:f.local.m.index})).status,'delivered');assert.equal(f.local.e.store.get(w.task)!.state,'running');
  assert.equal(f.holder().authorization.context,before.authorization.context);assert.equal(f.holder().key.d,before.key.d);
  assert.equal(Object.keys(f.holder().authorizations??{}).length,operation==='delegated_read'?1:0);
  assert.equal(f.company.e.store.list('remote-reader').length,0,'the failed phase starts no terminal reader');
  if(operation!=='delegated_read')assert.ok(f.traffic.slice(traffic).every(t=>t.source!==f.company.m.memoir),'failed discovery or issuance starts no onward request');
  if(operation==='delegated_discover')assert.equal(f.local.e.store.list('worker-reading-route',{actor:w.session}).length,1);
  globalThis.fetch=fetch;let retry=await call('read',{memoir:'company',page:'method'});
  if(operation==='delegated_read'){assert.match(retry.recovered,/did not run/);assert.equal(retry.result.status,'withheld');retry=await call('read',{memoir:'company',page:'method'});}
  assert.equal(retry.result.page,'method');assert.match(retry.result.markdown,/COMPANY METHOD/);
  assert.equal(f.holder().authorization.context,before.authorization.context);assert.deepEqual(f.local.e.store.list('incident'),[]);
  assert.equal(f.company.e.store.list('remote-reader').length,1);assert.equal(f.local.e.store.get(f.target),undefined);
 }finally{globalThis.fetch=fetch;await f.close();}
});

test('a local holder write failure during terminal expiry recovery retains the integrity halt',async()=>{
 const f=await fixture(),fetch=globalThis.fetch,save=WorkerReadHolders.prototype.save;try{
  const {call}=await arrive(f);await call('read',{memoir:'company',page:'method'});const holder=f.holder(),authority=f.local.e.store.list('worker-read-authority');let expired=false,saves=0;
  globalThis.fetch=async(...args)=>{if(!expired&&String(args[0])===f.companyConfig.endpoint&&JSON.parse(args[1]!.body as string).operation==='delegated_read'){expired=true;return new Response(JSON.stringify({error:'delegated_expired'}),{status:403});}return fetch(...args);};
  WorkerReadHolders.prototype.save=function(){saves++;throw Error('Fictional local holder write failed.');};
  await assert.rejects(()=>call('read',{memoir:'company',page:'later'}),{code:'memoir_unavailable'});
  assert.equal(expired,true);assert.equal(saves,1);assert.deepEqual(f.holder(),holder);assert.deepEqual(f.local.e.store.list('worker-read-authority'),authority);
  assert.deepEqual(f.local.e.store.list('incident').map(r=>({state:r.state,availability:r.data.availability,code:r.data.code,origin:r.data.origin})),[{state:'active',availability:'unavailable',code:'unexpected_error',origin:'worker_tool'}]);
  await assert.rejects(()=>call('read',{page:f.local.m.index}),{code:'memoir_unavailable'});
 }finally{WorkerReadHolders.prototype.save=save;globalThis.fetch=fetch;await f.close();}
});
