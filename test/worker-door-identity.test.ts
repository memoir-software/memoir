import {scriptedNames} from '../tools/scripted-names.ts';
import {scriptedRead} from './helpers.ts';
import {ConnectionEvidence,connectionTool} from './connection-evidence.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK} from 'jose';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads,type RemoteWorkerConnection} from '../src/remote-worker-client.ts';
import {retainForeignReference,foreignReferenceId} from '../src/foreign-references.ts';
import {contentRevision} from '../src/pages.ts';
import {row,MemoirError} from '../src/store.ts';
import {workerTools} from '../src/runner.ts';
import {worker,markdown} from './helpers.ts';
const id=()=>crypto.randomUUID();
const departmentContext='Department maintains its own specialization within this fictional organization. Its local guidance provides context for departmental work while shared company methods remain in the company’s own collection. Finance points readers toward methods that may help them understand the wider organization. A reader can use those routes to investigate further without treating another collection as part of the department’s editable material. Keeping those responsibilities separate lets local guidance explain its purpose while preserving the company’s account of its method, including the qualifications a reader finds there.';
async function fixture(alias='corporate'){
  const evidence=new ConnectionEvidence('memoir-worker-doors-'),dir=evidence.root;
  const make=(name:string)=>{const {engine:e,unit}=createUnitEngine(join(dir,name),name,id());const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};e.fund(m.memoir,100000,id());return {e,m};};
  const local=make('Department'),finance=make('Finance'),company=make('Company');
  const key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const config:DelegatedConfiguration={endpoint:'https://department.invalid/v1/commands',issuers:[{memoir:local.m.memoir,kid:'department-key',privateJwk:key,routes:[]}]};
  const routes:RemoteWorkerConnection[]=[],servers:ReturnType<typeof createMemoryService>[]=[];
  for(const [source,name] of [[finance,'finance'],[company,alias]] as const){
    const remote:DelegatedConfiguration={endpoint:'',issuers:[]},server=createMemoryService(source.e,{delegated:remote});servers.push(server);
    server.listen(0,'127.0.0.1');await once(server,'listening');remote.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
    const grant=grantDelegatedReading(source.e,source.m.memoir,local.m.memoir,'department-key',publicSigningKey(key));
    config.issuers[0].routes.push({target:source.m.memoir,endpoint:remote.endpoint,grant});
    routes.push({from:local.m.memoir,name,target:source.m.memoir,endpoint:remote.endpoint,grant});
  }
  const connect=()=>local.e.remoteReads=new RemoteWorkerReads(local.e,()=>routes,{privateStateRoot:dir,configuration:()=>config});connect();
  const page=(source:typeof company,name:string,body:string,parent=source.m.index)=>{const p={id:'p_'+id().replaceAll('-',''),memoir:source.m.memoir,name,title:name,parent,requires:[],links:[],body,revision:'',updated:source.e.now()};p.revision=contentRevision(p);source.e.store.put(row('page',p.id,source.m.memoir,p));const parentRow=source.e.store.get(parent)!;parentRow.data.links.push({target:p.id,door:false});parentRow.data.body+=`\n\n[[${p.id}]] introduces ${name}.`;parentRow.data.revision=contentRevision(parentRow.data);source.e.store.put(parentRow);return p.id;};
  const door=(containing:string,target:string,spelling='corporate:method')=>{
    const ref=retainForeignReference(finance.e.store,finance.m.memoir,{memoir:company.m.memoir,page:target,route:'corporate',name:company.e.store.get(target)!.data.name});
    const p=finance.e.store.get(containing)!;p.data.body+=`\n\nFor the method, open → [[${spelling}]].`;p.data.links.push({target:ref.id,door:true});p.data.revision=contentRevision(p.data);finance.e.store.put(p);
  };
  const target=page(company,'method','ORIGINAL METHOD');door(finance.m.index,target);
  evidence.observe([local.e,finance.e,company.e]);
  return {dir,local,finance,company,config,routes,connect,page,door,target,close:async()=>{
    evidence.beforeClose();
    for(const server of servers)await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    for(const source of [local,finance,company])source.e.close();evidence.cleanup();
  }};
}
function calls(e:Engine,w:ReturnType<typeof worker>,delivery?:any){
  const tools=workerTools(e,w.token,'report',delivery);
  const raw=async(name:string,args:any,key:string=id())=>{args=scriptedNames(e,e.session(w.token).memoir,args);const tool=tools.find(t=>t.name===name)!;assert.ok(tool);return connectionTool(e,name,args,async()=>{const prepared=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key,prepared) as any).content[0].text);});};
  return (name:string,args:any,key?:string)=>name==='read'&&key===undefined?scriptedRead(raw,args):raw(name,args,key);
}
function rename(f:Awaited<ReturnType<typeof fixture>>){const old=f.company.e.store.get(f.target)!;old.data.name='renamed-method';old.data.title='Renamed method';old.data.revision=contentRevision(old.data);f.company.e.store.put(old);return f.page(f.company,'method','REPLACEMENT METHOD');}
function observation(f:Awaited<ReturnType<typeof fixture>>,token:string,spelling='corporate:method'){return f.local.e.foreignTarget(token,spelling)?.data;}

test('sealed worker resolves current page names after reuse through same or different own alias',async()=>{
  for(const alias of ['corporate','corp']){
    const f=await fixture(alias);try{
      const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);
      const read=await call('read',{memoir:'finance',page:'index'});
      assert.equal(read.result.doorBindings,undefined);assert.doesNotMatch(JSON.stringify(read),/\b[pm]_[0-9a-f]{32}\b/);
      assert.deepEqual(observation(f,w.token),{memoir:f.company.m.memoir,page:f.target});
      assert.equal(a.e.store.get(f.target),undefined);
      assert.equal(a.e.store.get(foreignReferenceId(a.m.memoir,f.company.m.memoir,f.target)),undefined,'a link is not a retained publishable target');
      assert.equal(a.e.store.list('foreign-read',{actor:a.e.session(w.token).id}).length,1,'only Finance was actually opened');
      assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(f.target)!.n,0);
      assert.equal(f.company.e.store.list('remote-reader').length,0,'no target read or preparation request');
      await call('read',{page:a.m.index});
      await call('edit_prepare',{page:a.m.index});await assert.rejects(()=>call('draft_write',{page:a.m.index,markdown:markdown('Index',departmentContext+'\n\nFor the method, open → [[corporate:method]].')}),/Open this foreign target/);
      const replacement=rename(f),followed=await call('read',{memoir:'corporate',page:'method'});
      assert.equal(followed.result.page,f.company.e.store.get(replacement)!.data.name);assert.match(followed.result.markdown,/REPLACEMENT METHOD/);
      assert.equal(f.company.e.store.list('task').length,0);assert.equal(f.company.e.store.list('unsent_items').length,0);
      assert.equal(a.e.store.list('source').length,0,'door/read is not local evidence');
      const fresh=worker(a.e,a.m.memoir);assert.equal(observation(f,fresh.token),undefined);
    }finally{await f.close();}
  }
});

test('whole delivered prerequisites admit multiple exact door spellings outside local route syntax',async()=>{
  const f=await fixture('corp');try{
    const other=f.page(f.company,'other','OTHER METHOD'),pre=f.page(f.finance,'prerequisite','PREREQUISITE'),leaf=f.page(f.finance,'leaf','LEAF',pre);
    f.door(pre,other,'Corporate methods:other');
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w),read=await call('read',{memoir:'finance',page:'leaf'});
    assert.equal(read.result.page,'leaf');assert.equal(read.result.deliveredPreparation,undefined);assert.ok(f.finance.e.store.db.prepare('SELECT 1 FROM credits WHERE page=?').get(pre));
    assert.equal(observation(f,w.token)?.page,f.target);assert.equal(observation(f,w.token,'Corporate methods:other')?.page,other);
    assert.equal((await call('read',{memoir:'Corporate methods',page:'other'})).result.page,'other');
    const old=f.company.e.store.get(f.target)!;old.state='retired';f.company.e.store.put(old);f.page(f.company,'method','REPLACEMENT');
    const refused=await call('read',{memoir:'corporate',page:'method'});assert.match(refused.result.markdown,/REPLACEMENT/);
  }finally{await f.close();}
});

test('rejected output admits nothing; current retry, durable restart and local receipt replay preserve identities',async()=>{
  const f=await fixture();try{
    const a=f.local,w=worker(a.e,a.m.memoir);let reject=true,rejected:any;
    let call=calls(a.e,w,(_name:any,_call:any,output:any)=>{if(reject){rejected=JSON.parse(output.content[0].text);throw new MemoirError('delivery_too_large','fixture rejected');}});
    await assert.rejects(()=>call('read',{memoir:'finance',page:'index'}),/fixture rejected/);
    assert.equal(observation(f,w.token),undefined);assert.equal(a.e.store.list('worker-remote')[0].data.acknowledge,undefined);
    assert.equal(a.e.store.list('worker-remote')[0].data.packet,undefined);
    const db=a.e.databasePath;a.e.close();a.e=openUnitEngine(join(db,'..'));f.connect();reject=false;call=calls(a.e,w);
    const callId=id(),args={memoir:'finance',page:'missing'},recovered=await call('read',args,callId);
    assert.equal(recovered.result.markdown,rejected.result.markdown);assert.deepEqual(recovered.result.doorBindings,rejected.result.doorBindings);assert.match(recovered.recovered,/did not run/);
    assert.equal(observation(f,w.token)?.page,f.target);assert.equal(a.e.store.list('foreign-door-observed').length,1);
    a.e.close();a.e=openUnitEngine(join(db,'..'));f.connect();call=calls(a.e,w);assert.equal(observation(f,w.token)?.page,f.target);
    f.routes.splice(0);assert.deepEqual(await call('read',args,callId),recovered,'already admitted receipt replays after route removal');
    await assert.rejects(()=>call('read',{memoir:'corporate',page:'method'}),/foreign_route_changed/);
    assert.equal((await call('read',{page:a.m.index})).status,'delivered');
  }finally{await f.close();}
});

test('lost response preserves pending request and admits exact identities only on recovery',async()=>{
  const f=await fixture();const fetch=globalThis.fetch;try{
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);let lost=true;
    globalThis.fetch=async(...args)=>{const response=await fetch(...args);if(lost){lost=false;await response.text();throw Error('fixture lost response');}return response;};
    await assert.rejects(()=>call('read',{memoir:'finance',page:'index'}),/connection unavailable/);
    assert.equal(observation(f,w.token),undefined);assert.equal(a.e.store.list('worker-remote')[0].data.acknowledge,undefined);
    rename(f);const recovered=await call('read',{memoir:'finance',page:'missing'});assert.match(recovered.recovered,/did not run/);
    assert.equal((await call('read',{memoir:'corporate',page:'method'})).result.page,'method');
  }finally{globalThis.fetch=fetch;await f.close();}
});

test('conflicting memoir routes refuse while multiple old page observations allow current lookup',async()=>{
  const f=await fixture('corp');try{
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);await call('read',{memoir:'finance',page:'index'});
    f.routes.push({...f.routes[0],name:'corporate'});
    await assert.rejects(()=>call('read',{memoir:'corporate',page:'method'}),/foreign_route_changed/);f.routes.pop();
    const other=f.page(f.company,'other','OTHER'),containing=f.page(f.finance,'another','ANOTHER');f.door(containing,other);
    await call('read',{memoir:'finance',page:'another'});
    assert.match((await call('read',{memoir:'corporate',page:'method'})).result.markdown,/ORIGINAL METHOD/);
    assert.equal((await call('read',{memoir:'corp',page:'method'})).result.page,f.company.e.store.get(f.target)!.data.name);
  }finally{await f.close();}
});

test('aggregate-only, malformed and withheld door metadata cannot become observations',async()=>{
  for(const mode of ['aggregate-only','malformed','withheld','missing-aggregate']){
    const f=await fixture(),fetch=globalThis.fetch;try{
      const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);
      globalThis.fetch=async(...args)=>{const response=await fetch(...args),envelope=await response.json(),packet=envelope.result;assert.equal(packet.result.status,'delivered');
        if(mode==='aggregate-only')delete packet.result.doorBindings;
        if(mode==='malformed')packet.result.doorBindings[0].spelling='invalid';
        if(mode==='withheld'){packet.result.status='withheld';delete packet.result.markdown;delete packet.reference;}
        if(mode==='missing-aggregate')delete packet.doors;
        return new Response(JSON.stringify(envelope),{status:response.status});};
      await assert.rejects(()=>call('read',{memoir:'finance',page:'index'}),/remote_read_response/);
      assert.equal(observation(f,w.token),undefined);assert.equal(a.e.store.list('worker-remote')[0].data.acknowledge,undefined);
    }finally{globalThis.fetch=fetch;await f.close();}
  }
});


test('sealed local reads use current names with omitted or explicit memoir and every spelling',async()=>{
 const f=await fixture();try{
  const original=f.page(f.local,'method','LOCAL ORIGINAL'),w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);
  await call('read',{page:'method'});
  const old=f.local.e.store.get(original)!;old.data.name='delivery';old.data.title='Delivery';old.data.revision=contentRevision(old.data);f.local.e.store.put(old);
  f.page(f.local,'method','LOCAL REPLACEMENT');
  for(const memoir of [undefined,'department'])for(const page of ['method','department:method','[[method]]','[[department:method]]']){
    const read=await call('read',{...(memoir?{memoir}:{}),page});assert.match(read.markdown,/LOCAL REPLACEMENT/);
  }
  assert.match((await call('read',{page:'delivery'})).markdown,/LOCAL ORIGINAL/);
 }finally{await f.close();}
});
