import {encodeJson,refsCell} from '../src/content.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,decodeJwt} from 'jose';
import {mkdtempSync,chmodSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {retainForeignReference} from '../src/foreign-references.ts';
import {contentRevision} from '../src/pages.ts';
import {row,digest} from '../src/store.ts';
import {createHash} from 'node:crypto';
import {worker,prepare,markdown} from './helpers.ts';
import {createClientMcp,clientDelivery,createClientService} from '../src/client-mcp.ts';
import {UpdateAvailability,updateConfiguration} from '../src/update-availability.ts';
import {ClientReadingRoutes} from '../src/client-reading-routes.ts';
/** Synthetic in-process teaching projection through native offline UPDATE guards. */
function writeFixtureTeaching(e:Engine,p:{id:string;state:string;data:any}) {
 e.store.updateCorpus(()=>{const {json,refs}=encodeJson(e.store.db,p.data);e.store.db.prepare('UPDATE records SET state=?,data=?,refs=? WHERE id=?').run(p.state,json,refsCell(refs),p.id);e.store.generation++;});
}
const id=()=>crypto.randomUUID(),text=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n');
const context=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];
const readOne=(client:MemoirClient,c:string,memoir:string,page='index')=>client.call({command:'read',context:c,arguments:{memoir,page}});
/** Separate explicit page operations chosen by this scripted reader. */
async function read(client:MemoirClient,c:string,memoir:string,page='index'):Promise<any>{
  let result=await readOne(client,c,memoir,page);
  const detail=result.content.map((p:any)=>{try{return JSON.parse(p.text);}catch{return null;}}).find((p:any)=>p?.status==='withheld'||p?.error==='system_preparation');
  if(detail?.missing&&!text(result).includes('Recovered the earlier')){
    for(const p of detail.missing)await read(client,c,p.memoir??memoir,p.page??p.id);
    result=await readOne(client,c,memoir,page);
  }
  return result;
}
async function fixture(extraIssuer=false,updateAdapter?:(name:string)=>Promise<string[]>){
  let clock=Date.parse('2026-10-25T12:00:00Z'),clientClock=clock;
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-client-chains-'));
  const peers:{config:DelegatedConfiguration;group:string;server:ReturnType<typeof createMemoryService>;e:Engine}[]=[];
  const make=async(name:string,group='finance')=>{
    const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional Reader',false),key=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
    const updates=updateAdapter?new UpdateAvailability(e.databasePath,updateConfiguration({repository:'fictional/memoir'}),
      {version:'v0.2.10',commit:'1'.repeat(40)},()=>updateAdapter(name),()=>clock):undefined;
    const config:DelegatedConfiguration={endpoint:'',issuers:[]},server=createMemoryService(e,{delegated:config,updates});
    server.listen(0,'127.0.0.1');await once(server,'listening');config.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
    const peer={e,m,a,key,config,server,updates,group,backend:new HttpCommandBackend(config.endpoint,a.token)};peers.push(peer);return peer;
  };
  const department=await make('Department','department'),finance=await make('Finance','finance'),company=await make('Company','company');
  const regionalPeer=extraIssuer?await make('Regional','finance'):finance,regional=regionalPeer.m;
  const first=grantDelegatedReading(finance.e,finance.m.memoir,department.m.memoir,'d-key',publicSigningKey(department.key));
  const second=grantDelegatedReading(company.e,company.m.memoir,regional.memoir,'f-key',publicSigningKey(regionalPeer.key));
  department.config.issuers.push({memoir:department.m.memoir,kid:'d-key',privateJwk:department.key,routes:[{name:'finance',target:finance.m.memoir,grant:first,endpoint:finance.config.endpoint}]});
  if(extraIssuer){const regionalGrant=grantDelegatedReading(regionalPeer.e,regional.memoir,finance.m.memoir,'f-key',publicSigningKey(finance.key));finance.config.issuers.push({memoir:finance.m.memoir,kid:'f-key',privateJwk:finance.key,routes:[{name:'regional',target:regional.memoir,grant:regionalGrant,endpoint:regionalPeer.config.endpoint}]});}
  regionalPeer.config.issuers.push({memoir:regional.memoir,kid:'f-key',privateJwk:regionalPeer.key,routes:[{name:'company',target:company.m.memoir,grant:second,endpoint:company.config.endpoint}]});
  const page=(server:typeof company,m:any,name:string,body:string,requires:string[]=[],parent=m.index)=>{const p={id:'p_'+id().replaceAll('-',''),memoir:m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:server.e.now()};p.revision=contentRevision(p);server.e.store.put(row('page',p.id,m.memoir,p));const ancestor=server.e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);server.e.store.put(ancestor);return p.id;};
  const pre=page(company,company.m,'principle','COMPANY PRINCIPLE'),target=page(company,company.m,'method','COMPANY METHOD',[],pre);
  const door=(server:typeof company,m:any,destination:string,pageId:string,alias:string,name:string)=>{
    const ref=retainForeignReference(server.e.store,m.memoir,{memoir:destination,page:pageId,route:alias,name});
    const index=server.e.store.get(m.index)!;index.data.body+=`\n\nFor the method, open → [[${alias}:${name}]].`;index.data.links.push({target:ref.id,door:true});index.data.revision=contentRevision(index.data);server.e.store.put(index);server.e.store.put(row('revision','fixture-'+id(),m.memoir,{page:index.data,reason:'fixture'},'',index.id));
  };
  door(finance,finance.m,company.m.memoir,target,'corporate','method');
  const traffic:{server:string;body:any;token:string}[]=[],fetch=globalThis.fetch;
  globalThis.fetch=async(input,init)=>{const server=peers.find(s=>s.config.endpoint===String(input));if(server)traffic.push({server:server.group,body:JSON.parse(String(init?.body)),token:new Headers(init?.headers).get('authorization')!.slice(7)});return fetch(input,init);};
  const client=(extra:any[]=[])=>new MemoirClient([{name:'department',backend:department.backend},...extra],{now:()=>Math.floor(clientClock/1000)});
  return {dir,department,finance,company,regional,regionalPeer,first,second,target,pre,traffic,client,page,door,make,now:()=>Math.floor(clientClock/1000),advance:(n:number,both=true)=>{clock+=n*1000;if(both)clientClock=clock;},lag:(n:number)=>clientClock=clock-n*1000,
    count:(server:string,operation?:string)=>traffic.filter(t=>t.server===server&&(!operation||t.body.operation===operation)).length,
    close:async()=>{globalThis.fetch=fetch;for(const s of peers){await new Promise<void>(resolve=>{s.server.close(()=>resolve());s.server.closeAllConnections();});s.e.close();}}};
}
test('chained snapshot restores shared holders, aliases, pins and source reading after expiry',async()=>{
  const f=await fixture(true);try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    const state=(client as any).contexts.get(c),snapshot=JSON.parse(JSON.stringify(state.chains.snapshot()));
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session);
    assert.ok(snapshot.authorities.length>=2);
    const child=snapshot.authorities.find(([,v]:any)=>!v.source.startsWith('account:'));
    assert.ok(child);const parent=snapshot.authorities.find(([key]:any)=>key===child[1].source);
    assert.deepEqual(child[1].state.key,parent[1].state.key);
    state.chains=new ClientReadingRoutes(f.now,snapshot);
    assert.deepEqual(state.chains.snapshot(),snapshot);
    f.advance(1800);assert.match(text(await readOne(client,c,'corporate','method')),/COMPANY METHOD/);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
    const broken=structuredClone(snapshot);delete broken.authorities.find(([key]:any)=>key===child[0])[1].state.key;
    assert.throws(()=>new ClientReadingRoutes(f.now,broken),/invalid_client_reading_state/);
    const cycle=structuredClone(snapshot),route=cycle.routes.find((r:any)=>r.parent);route.parent=route.key;
    assert.throws(()=>new ClientReadingRoutes(f.now,cycle),/invalid_client_reading_state/);
  }finally{await f.close();}
});
test('sender testimony survives a recovered send and delegated chained evidence reading without participation',async()=>{
  const f=await fixture();try{
    const {e,m,a}=f.company;e.fund(m.memoir,100000,id());
    const author=new MemoirClient([{name:'company',backend:f.company.backend}]);
    const authorContext=context(await author.call({command:'startup'}));
    const testimony='I checked the fictional Company method and observed the expected result. IDs s_0123456789abcdef01234567 remain literal testimony. My check compared the method with the workshop record available during this session; it does not establish performance under other conditions or certify anyone else’s work. I kept the result separate from the procedure’s explanation so a future reader can distinguish an observed check from a standing instruction. The observation supports this account of what I did, while any wider conclusion would need its own evidence. The record preserves that limitation beside the result, including the literal identifier s_0123456789abcdef0123456789abcdef and the notation 漢字, “quoted”, and a backslash \\.';
    const indexOpening='This fictional Company memoir keeps its method and its governing principle in separate places so a reader can distinguish general context from a report about one application. A witnessed check belongs beside the method it concerns, with the author and the limits of that check made explicit. Its original testimony remains available through the citation rather than being replaced by a stronger interpretation. The index introduces both topics and their relationship; following a door does not grant permission to contribute to this memoir, and a reader should investigate the evidence before drawing conclusions beyond the recorded observation.';
    assert.ok(!(await author.call({command:'contribute',context:authorContext,arguments:{memoir:'company',text:testimony,sources:'own account'}})).isError);
    const sent=await author.prepare({command:'send',context:authorContext,arguments:{memoir:'company'}});
    assert.ok(!sent.result.isError);const batch=e.store.list('batch')[0],source=batch.data.sources[0];
    const original=e.store.get(source)!;assert.equal(original.data.content,testimony);
    const beforeReplay={batches:e.store.list('batch'),sources:e.store.list('source'),staged:e.store.list('report-source'),unsent:e.store.list('unsent_items')},trafficBeforeReplay=f.traffic.length;
    const sameSend=await author.prepare({command:'send',context:authorContext,arguments:{memoir:'company'}});
    assert.equal(sameSend.delivery,sent.delivery);assert.deepEqual(sameSend.result.content.slice(0,-1),sent.result.content);
    assert.deepEqual({batches:e.store.list('batch'),sources:e.store.list('source'),staged:e.store.list('report-source'),unsent:e.store.list('unsent_items')},beforeReplay);
    const replay=await author.prepare({command:'contribute',context:authorContext,arguments:{memoir:'company',text:'This new contribution must not run during recovery.',sources:'own account'}});
    assert.equal(replay.delivery,sent.delivery);assert.equal(f.traffic.length,trafficBeforeReplay);
    assert.deepEqual({batches:e.store.list('batch'),sources:e.store.list('source'),staged:e.store.list('report-source'),unsent:e.store.list('unsent_items')},beforeReplay);
    assert.deepEqual(replay.result.content.slice(0,-1),sent.result.content);author.delivered(replay.delivery);
    assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('report-source').length,1);assert.equal(e.store.list('source').length,0);
    const w=worker(e,m.memoir,batch.id);const packet=e.batches.read(w.token);assert.equal(packet.complete,true);
    assert.equal(JSON.parse(packet.text).items[0].text,testimony);
    prepare(e,w.token,f.target);assert.equal(e.sourceRead(w.token,source).content,testimony);
    prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',indexOpening+'\n\n'+e.page(m.index).body+'\n\n→ [[method]] records its application.'),id());
    e.prepareEdit(w.token,f.target);e.draft(w.token,f.target,markdown('method',"The fictional reader's AI gives this account of its own check: "+testimony+"[^work]\n\n[^work]: "+source+' Sender testimony.',[f.pre]),id());
    e.publish(w.token,e.review(w.token,'Retain witnessed check','Fictional sender testimony.',[source],id()).token,id());
    e.batches.confirm(w.token,{item:1,result:'saved',pages:['method']},id());e.tasks.finish(w.token,'success','Saved the witnessed check.',id());
    assert.equal(e.store.list('publication',{parent:w.task}).length,1);
    assert.deepEqual(e.store.list('publication',{parent:w.task})[0].data.sources,[source]);
    assert.equal(e.store.get(batch.id)!.state,'replied');assert.equal(e.store.get(batch.id)!.data.confirmations[1].result,'saved');
    assert.equal(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(w.task)!.n,1);
    assert.deepEqual(e.store.get(source),{...original,kind:'source',parent:''});
    const privateSource=e.admitSource(m.editor,a.account,'Private editor evidence','PRIVATE_EDITOR_TESTIMONY');

    const participation=()=>({accounts:e.store.list('account'),tasks:e.store.list('task'),sources:e.store.list('source'),staged:e.store.list('report-source'),unsent:e.store.list('unsent_items'),batches:e.store.list('batch')});
    const beforeReading=participation();
    const client=f.client(),c=context(await client.call({command:'startup',arguments:{indexes:false}}));await read(client,c,'finance');
    const page=await read(client,c,'corporate','method');assert.doesNotMatch(text(page),/COMPANY PRINCIPLE/);assert.match(text(page),/\[\^work\]/);
    const evidence=await client.call({command:'source_reference',context:c,arguments:{memoir:'corporate',page:'method',reference:'work'}});
    assert.ok(!evidence.isError,text(evidence));
    const result=JSON.parse(evidence.content.find((v:any)=>v.text.startsWith('{'))!.text).source;
    assert.equal(result.content,testimony);assert.equal(result.description,original.data.description);
    assert.equal(result.contentSha256,createHash('sha256').update(testimony).digest('hex'));assert.equal(result.origin,undefined);
    assert.match(result.id,/^company\/[a-f0-9]{16}\/s-[a-z0-9]+$/);
    const direct=await client.call({command:'source_read',context:c,arguments:{memoir:'corporate',source:result.id}});
    assert.ok(!direct.isError,text(direct));assert.equal(JSON.parse(direct.content.find((v:any)=>v.text.startsWith('{'))!.text).content,testimony);
    const denied=await client.call({command:'source_read',context:c,arguments:{memoir:'corporate',source:privateSource}});
    assert.equal(denied.isError,true);assert.doesNotMatch(text(denied),/PRIVATE_EDITOR_TESTIMONY/);
    const unknown=await client.call({command:'source_read',context:c,arguments:{memoir:'corporate',source:'unknown'}});
    assert.deepEqual(denied,unknown);assert.equal(JSON.parse(denied.content.find((part:any)=>part.text?.startsWith('{'))!.text).error,'unavailable');
    const state=()=>({records:e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),events:e.store.db.prepare('SELECT * FROM events ORDER BY seq').all(),receipts:e.store.db.prepare('SELECT * FROM receipts ORDER BY actor,key').all()});
    const beforeDenied=state(),trafficBeforeDenied=f.traffic.length;
    for(const [command,args] of [
      ['contribute',{text:'Forbidden contribution',sources:'own account'}],['source',{title:'Forbidden source',excerpt:'Forbidden evidence'}],['send',{}]
    ] as const){
      const refused=await client.call({command,context:c,arguments:{memoir:'corporate',...args}});
      assert.equal(refused.isError,true);assert.equal(JSON.parse(text(refused)).error,'remote_read_only');
      assert.deepEqual(state(),beforeDenied);assert.equal(f.traffic.length,trafficBeforeDenied);
    }
    assert.deepEqual(participation(),beforeReading);
    assert.deepEqual(e.store.get(source),{...original,kind:'source',parent:''});
  }finally{await f.close();}
});

test('owner availability notice preserves teaching and local interrupted output across a chain',async()=>{
  const checks:string[]=[],f=await fixture(false,async name=>{checks.push(name);return ['v0.3.0'];});
  try{
    await Promise.all([f.department,f.finance,f.company].map(s=>s.updates!.check()));
    const owner=f.department.e.createAccount(f.department.m.memoir,'Fictional Owner',true);
    const client=new MemoirClient([{name:'department',backend:new HttpCommandBackend(f.department.config.endpoint,owner.token)}],
      {now:()=>Math.floor(Date.parse(f.department.e.now())/1000)});
    const start=await client.prepare({command:'startup'}),c=context(start.result),before=f.traffic.length;
    assert.match(text(start.result),/installed v0.2.10, available v0.3.0/);
    assert.equal((text(start.result).match(/^# system \/ purpose$/gm)??[]).length,1);
    const call=f.department.e.store.list('client-call').find(r=>r.data.packet)!;
    assert.equal(call.data.deliveries,undefined);
    assert.ok(call.data.packet.teaching.some((r:any)=>r.page==='sys_purpose'));
    const replay=await client.prepare({command:'report',context:c,arguments:{memoir:'department',text:'Must not execute'}});
    assert.deepEqual(replay.result.content.slice(0,-1),start.result.content);
    assert.equal(replay.delivery,start.delivery);assert.equal(f.traffic.length,before);
    assert.equal(f.department.e.store.list('client-page-delivery').length,0);
    client.delivered(replay.delivery);
    assert.doesNotMatch(text(await read(client,c,'department')),/update available/);
    assert.equal(f.department.e.store.list('client-page-delivery').length,0);
    assert.doesNotMatch(text(await client.call({command:'unsent',context:c,arguments:{memoir:'department'}})),/Must not execute/);
    const middle=await read(client,c,'finance'),terminal=await read(client,c,'corporate','method');
    assert.doesNotMatch(text(terminal),/COMPANY PRINCIPLE/);assert.match(text(terminal),/COMPANY METHOD/);
    for(const output of [middle,terminal])assert.doesNotMatch(text(output),/update available|# system \/ purpose/);
    assert.ok(Number(f.company.e.store.db.prepare("SELECT COUNT(*) n FROM events WHERE type='system_delivery_acknowledged'").get()!.n)>0);
    assert.equal(f.company.e.store.db.prepare('SELECT COUNT(*) n FROM credits WHERE page=?').get(f.department.m.index)!.n,0);
    const contributors=new MemoirClient([{name:'finance',backend:f.finance.backend},{name:'company',backend:f.company.backend}]);
    assert.doesNotMatch(text(await contributors.call({command:'startup'})),/update available/);
    assert.deepEqual(checks.sort(),['Company','Department','Finance']);
  }finally{await f.close();}
});

test('delayed owner metadata leaves reads and intake usable and a lost read retries without source retention',async()=>{
  let complete!:()=>void;const checks:string[]=[],f=await fixture(false,name=>{
    checks.push(name);return new Promise(resolve=>{complete=()=>resolve(['v0.3.0']);});
  });
  try{
    const owner=f.department.e.createAccount(f.department.m.memoir,'Fictional Owner',true);
    const client=new MemoirClient([{name:'department',backend:new HttpCommandBackend(f.department.config.endpoint,owner.token)}],
      {now:()=>Math.floor(Date.parse(f.department.e.now())/1000)});
    const start=await client.call({command:'startup'}),c=context(start);
    assert.doesNotMatch(text(start),/update available/);assert.deepEqual(checks,['Department']);
    assert.equal(f.department.updates!.status().status,'checking');
    assert.ok(!(await read(client,c,'department')).isError);
    assert.ok(!(await client.call({command:'contribute',context:c,arguments:{memoir:'department',text:'Fictional intake during metadata delay.',sources:'own account'}})).isError);
    const retainedIntake=f.department.e.store.list('unsent_items');
    assert.ok(!(await read(client,c,'finance')).isError);
    assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
    assert.deepEqual(checks,['Department'],'inherited reads start no owner metadata requests');
    complete();await f.department.updates!.check();
    const fetch=globalThis.fetch;let packet:any,lost=false;
    globalThis.fetch=async(input,init)=>{
      const response=await fetch(input,init),body=JSON.parse(String(init?.body));
      if(!lost&&String(input)===f.department.config.endpoint&&body.operation==='command'){
        lost=true;packet=(await response.json() as any).result;
        assert.equal(typeof packet.requestId,'string');assert.ok(Array.isArray(packet.result.content));
        throw Error('fictional lost owner notice');
      }
      return response;
    };
    assert.equal((await read(client,c,'department')).isError,true);
    assert.match(text(packet.result),/update available/);
    assert.equal(f.department.e.store.list('client-call').some(r=>r.data.packet?.requestId===packet.requestId),false);
    const recovery=await client.call({command:'contribute',context:c,arguments:{memoir:'department',text:'Never execute on recovery',sources:'own account'}});
    assert.match(text(recovery),/# department \/ index/);
    assert.match(text(recovery),/Retried the earlier read/);
    assert.deepEqual(f.department.e.store.list('unsent_items'),retainedIntake);

    const requests=f.traffic.filter(t=>t.server==='department'&&t.body.operation==='command').slice(-2);
    assert.deepEqual(requests[0].body,requests[1].body);
    const unsent=text(await client.call({command:'unsent',context:c,arguments:{memoir:'department'}}));
    assert.match(unsent,/Fictional intake during metadata delay/);assert.doesNotMatch(unsent,/Never execute on recovery|update available/);
    assert.deepEqual(checks,['Department']);
  }finally{complete?.();await f.close();}
});
for(const extraIssuer of [false,true])test(`ordinary client follows remote${extraIssuer?' → native issuer':''} → remote with source preparation and one holder`,async()=>{
  const f=await fixture(extraIssuer);try{
    const client=f.client(),c=context(await client.call({command:'startup',arguments:{indexes:false}}));
    assert.equal(f.count('finance'),0);assert.equal(f.count('company'),0);
    const unknown=f.traffic.length;assert.equal((await read(client,c,'unknown')).isError,true);assert.equal(f.traffic.length,unknown);
    assert.match(text(await read(client,c,'finance')),/corporate:method/);assert.equal(f.count('company'),0);
    const output=text(await read(client,c,'corporate','method'));assert.doesNotMatch(output,/COMPANY PRINCIPLE/);assert.match(output,/COMPANY METHOD/);
    assert.doesNotMatch(output,/privateJwk|Bearer|dpop|token|renew/);
    const first=decodeJwt(f.traffic.find(t=>t.server==='finance'&&t.body.operation==='delegated_read')!.token),last=decodeJwt(f.traffic.find(t=>t.server==='company')!.token);
    assert.deepEqual(first.cnf,last.cnf);assert.equal(first.exp,last.exp);assert.equal(first.root_iat,last.root_iat);
    assert.equal(f.company.e.store.list('account').length,1);assert.equal(f.company.e.store.list('task').length,0);assert.equal(f.finance.e.store.list('task').length,0);
    const issued=f.count('department'),middle=f.count('finance');f.advance(1799);
    assert.match(text(await read(client,c,'company','method')),/COMPANY METHOD/);assert.equal(f.count('department'),issued);assert.equal(f.count('finance'),middle);
    f.advance(1);const contexts=f.company.e.store.list('remote-reader').map(r=>r.data.session);
    assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);assert.equal(f.count('department','delegated_authorize'),2);assert.equal(f.count('finance','delegated_authorize'),extraIssuer?4:2);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),contexts);
    for(const command of ['memory','report','source','send','owner_discussion','task_launch'])assert.equal((await client.call({command,context:c,arguments:{memoir:'corporate'}})).isError,true);
  }finally{await f.close();}
});
test('direct terminal traffic survives issuer revocation and sees it at expiry',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
    f.department.e.revokeCredential(f.department.a.account);const before=f.traffic.length;
    assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);assert.equal(f.traffic.length,before+1);
    f.advance(1800);const company=f.count('company');assert.equal((await read(client,c,'corporate','method')).isError,true);assert.equal(f.count('company'),company);
  }finally{await f.close();}
});
test('a separately routed native memoir has its own replay state under the same authority',async()=>{
  const f=await fixture(true);try{
    const p=f.page(f.regionalPeer,f.regional,'local-method','REGIONAL METHOD',[f.finance.m.index]);f.door(f.finance,f.finance.m,f.regional.memoir,p,'regional-door','local-method');
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'regional-door','local-method')),/REGIONAL METHOD/);
    assert.equal(f.count('department','delegated_authorize'),1);assert.equal(f.count('finance','delegated_discover'),1);
    const targets=[f.finance,f.regionalPeer].flatMap(peer=>peer.e.store.list('remote-reader').map(r=>r.memoir));assert.deepEqual(new Set(targets),new Set([f.finance.m.memoir,f.regional.memoir]));assert.equal(targets.length,2);
    const regional=f.traffic.filter(t=>t.body.operation==='delegated_read'&&t.body.target===f.regional.memoir);assert.equal(regional.length,3,'Recommendation targets add no prerequisite traffic.');
    assert.equal(regional[0].body.target,f.regional.memoir);assert.equal(f.count('company'),0);
  }finally{await f.close();}
});

test('one call shares its renewal budget between discovery and selected native reading',async()=>{
  const f=await fixture(true);try{
    const p=f.page(f.regionalPeer,f.regional,'local-method','REGIONAL METHOD');f.door(f.finance,f.finance.m,f.regional.memoir,p,'regional-door','local-method');
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    f.advance(1800);f.lag(1);
    const original=globalThis.fetch;
    globalThis.fetch=async(input,init)=>{
      const response=await original(input,init),body=JSON.parse(String(init?.body));
      if(body.operation==='delegated_discover'&&response.ok){f.advance(1800);f.lag(1);}
      return response;
    };
    const result=await read(client,c,'regional-door','local-method');
    assert.equal(result.isError,true,text(result));assert.match(text(result),/delegated_expired/);
    assert.equal(f.count('department','delegated_authorize'),2,'initial permission plus only one renewal for the entire call');
    assert.equal(f.finance.e.store.list('remote-reader').length,1,'expired selected read admits no new source reader');
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.

// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('cached terminal reading works while both ancestor HTTP servers are stopped',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    for(const server of [f.department.server,f.finance.server])await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    const before=f.traffic.length;assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);assert.equal(f.traffic.length,before+1);
    f.advance(1800);const terminal=f.count('company');assert.equal((await read(client,c,'corporate','method')).isError,true);assert.equal(f.count('company'),terminal);
  }finally{await f.close();}
});

test('deep delivered doors discover memoirs while current page names win without loading intermediary pages',async()=>{
  const f=await fixture();try{
    f.door(f.department,f.department.m,f.company.m.memoir,f.target,'remote-method','method');
    const client=f.client(),c=context(await client.call({command:'startup'}));
    const original=f.company.e.store.get(f.target)!;original.data.name='renamed';original.data.title='Renamed';original.data.revision=contentRevision(original.data);f.company.e.store.put(original);
    f.page(f.company,f.company.m,'method','WRONG REUSED NAME');
    const result=text(await read(client,c,'remote-method','method'));assert.match(result,/WRONG REUSED NAME/);assert.doesNotMatch(result,/COMPANY METHOD/);
    assert.equal(f.count('finance','delegated_read'),0);assert.equal(f.count('finance','delegated_discover'),1);
    assert.match(text(await read(client,c,'company','renamed')),/COMPANY METHOD/);
  }finally{await f.close();}
});
test('a door on a parent that read_with_preparation delivers reaches the client, and a read through it routes',async()=>{
  const f=await fixture();try{
    f.door(f.department,f.department.m,f.company.m.memoir,f.target,'bundled-door','method');
    f.page(f.department,f.department.m,'guide','DEPARTMENT GUIDE');
    const client=f.client(),c=context(await client.call({command:'startup',arguments:{indexes:false}}));
    // The door stands on the index, which this context receives only as the guide's required page.
    assert.equal((await readOne(client,c,'bundled-door','method')).isError,true);assert.equal(f.count('company'),0);
    const bundle=text(await client.call({command:'read_with_preparation',context:c,arguments:{memoir:'department',page:'guide'}}));
    assert.match(bundle,/Preparation read: read\(\{"memoir":"department","page":"index"\}\)[\s\S]*→ \[\[bundled-door:method\]\][\s\S]*Requested read: read\(\{"memoir":"department","page":"guide"\}\)[\s\S]*DEPARTMENT GUIDE/);
    assert.match(text(await read(client,c,'bundled-door','method')),/COMPANY METHOD/);
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('two routes to one stable target remain ambiguous before any terminal request',async()=>{
  const f=await fixture();try{
    const extra=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
    f.finance.config.issuers[0].routes.push({...f.finance.config.issuers[0].routes[0],grant:extra,name:'other-company'});
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'corporate','method')),/memoir_ambiguous/);assert.equal(f.count('company'),0);
  }finally{await f.close();}
});

test('cycles terminate with honest unavailability and unknown names never traverse',async()=>{
  const f=await fixture();try{
    const back=grantDelegatedReading(f.department.e,f.department.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
    f.finance.config.issuers[0].routes=[{name:'department',target:f.department.m.memoir,grant:back,endpoint:f.department.config.endpoint}];
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const result=await read(client,c,'corporate','method');assert.match(text(result),/reading_route_unavailable/);assert.equal(f.count('company'),0);assert.ok(f.count('finance','delegated_discover')<=2);
    const before=f.traffic.length;assert.equal((await read(client,c,'never-advertised')).isError,true);assert.equal(f.traffic.length,before);
  }finally{await f.close();}
});

for(const mode of ['terminal-unselected','intermediate-unselected','terminal-offline','intermediate-offline','unknown','two-terminal','two-intermediate'])test(`chain preserves loaded account precedence: ${mode}`,async()=>{
  const f=await fixture();try{
    const offline={contract:async()=>{throw Error('offline');},command:async()=>{throw Error('offline');}};
    const middle=mode.startsWith('intermediate')||mode==='two-intermediate',source=middle?f.finance:f.company;
    const extra:any={name:'loaded-alias',backend:mode.includes('offline')||mode==='unknown'?offline:source.backend,startup:false,...(mode.includes('offline')?{identity:source.m.memoir}:{})};
    const client=f.client([extra,...(mode.startsWith('two-')?[{...extra,name:'second-account'}]:[])]),c=context(await client.call({command:'startup'}));
    f.door(f.department,f.department.m,f.company.m.memoir,f.target,'deep-door','method');await read(client,c,'department');
    if(mode.includes('unselected')){
      assert.match(text(await read(client,c,'deep-door','method')),/COMPANY METHOD/);
      assert.match(text(await read(client,c,'deep-door','method')),/COMPANY METHOD/);
      source.e.revokeCredential(source.a.account);f.advance(1800);
    }
    assert.equal((await read(client,c,'deep-door','method')).isError,true);
    assert.equal(f.count('department','delegated_authorize'),0);
    if(!middle)assert.equal(f.count('finance','delegated_authorize'),0);
  }finally{await f.close();}
});

test('lost first terminal response recovers exact source request through chained renewal',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch;let lost=false;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(!lost&&String(input)===f.company.config.endpoint){lost=true;await response.text();throw Error('lost-response');}return response;};
    assert.equal((await read(client,c,'corporate','method')).isError,true);f.advance(1800);
    const result=await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'new-work'}});assert.match(text(result),/withheld/);assert.doesNotMatch(text(result),/COMPANY PRINCIPLE/);assert.match(text(result),/Retried the earlier read/);
    const terminal=f.traffic.filter(t=>t.server==='company');assert.equal(terminal.length,2);assert.deepEqual(terminal[0].body,terminal[1].body);
    assert.equal(f.company.e.store.list('remote-reader').length,1);
  }finally{await f.close();}
});

test('shared adapter interruption replays complete chain output locally after source revocation',async()=>{
  const f=await fixture();try{
    const client=f.client(),rpc=createClientMcp(client,false);const call=async(command:string,c?:string,args?:any)=>rpc({jsonrpc:'2.0',id:id(),method:'tools/call',params:{name:'memoir',arguments:{command,...(c?{context:c}:{}),...(args?{arguments:args}:{})}}});
    const start=await call('startup'),c=context(start.result);client.delivered(start[clientDelivery]);
    const middle=await call('read',c,{memoir:'finance',page:'index'});client.delivered(middle[clientDelivery]);
    const output=await call('read',c,{memoir:'corporate',page:'method'}),before=f.traffic.length;
    f.advance(1800);revokeDelegatedReading(f.company.e,f.second);
    const replay=await call('find',c,{memoir:'corporate',query:'new-work'});assert.deepEqual(replay.result.content.slice(0,-1),output.result.content);assert.equal(replay[clientDelivery],output[clientDelivery]);assert.equal(f.traffic.length,before);
    client.delivered(replay[clientDelivery]);assert.equal((await read(client,c,'corporate','method')).isError,true);
    assert.match(text(await read(client,c,'department')),/department/);
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


for(const change of ['context','target','root','teaching','oversized','malformed'])test(`entire continuation metadata is validated before binding: ${change}`,async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch;let tampered=false;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(!tampered&&JSON.parse(String(init?.body)).operation==='delegated_discover'){
      tampered=true;const packet:any=await response.json();
      if(change==='oversized')packet.result.memoirs.push({name:'x'.repeat(65536),memoir:f.finance.m.memoir});
      else if(change==='malformed')packet.result.routes.push({name:'injected'});
      else packet.result[change]='wrong';
      return new Response(JSON.stringify(packet),{status:200});
    }return response;};
    assert.equal((await read(client,c,'corporate','method')).isError,true);assert.equal(f.count('company'),0);
    const before=f.traffic.length;assert.match(text(await read(client,c,'company','method')),/memoir_required/);assert.equal(f.traffic.length,before);
    globalThis.fetch=original;assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
  }finally{await f.close();}
});

test('onward frontier has an explicit bound before candidate network work',async()=>{
  const f=await fixture();try{
    f.finance.config.issuers[0].routes=Array.from({length:33},(_,i)=>({name:`route${i}`,target:`target${i}`,grant:`grant${i}`,endpoint:f.company.config.endpoint}));
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'corporate','method')),/reading_discovery_limit/);assert.equal(f.count('company'),0);
    assert.equal(f.count('finance','delegated_authorize'),0);
  }finally{await f.close();}
});

test('deep remote authorization path stops at the hop bound',async()=>{
  const f=await fixture();try{
    const peers=[f.finance,...await Promise.all(Array.from({length:8},(_,i)=>f.make(`Hop ${i}`)))],nodes=peers.map(p=>p.m);
    f.finance.config.issuers=[];
    for(let i=0;i<nodes.length;i++){
      const target=i+1<nodes.length?nodes[i+1].memoir:f.company.m.memoir,source=i+1<nodes.length?peers[i+1]:f.company;
      const grant=grantDelegatedReading(source.e,target,nodes[i].memoir,'f-key',publicSigningKey(f.finance.key));
      peers[i].config.issuers.push({memoir:nodes[i].memoir,kid:'f-key',privateJwk:f.finance.key,routes:[{name:`next${i}`,target,grant,endpoint:source.config.endpoint}]});
    }
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'corporate','method')),/reading_discovery_limit/);assert.equal(f.count('company'),0);
    assert.equal(f.count('finance','delegated_discover'),8);assert.equal(f.count('finance','delegated_read'),1);
  }finally{await f.close();}
});

function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};}
function deadlineClock(t:any){let now=0;t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});return async(ms:number)=>{now+=ms;t.mock.timers.tick(ms);await nextTurn();};}
test('late discovery cannot admit routes or trigger a child after the global call deadline',async t=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch,held=deferred<Response>(),entered=deferred<void>();let late!:Response;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(JSON.parse(String(init?.body)).operation==='delegated_discover'){late=response;entered.resolve();return held.promise;}return response;};
    const advance=deadlineClock(t),pending=read(client,c,'corporate','method');await entered.promise;await advance(5000);assert.match(text(await pending),/connection_timeout/);
    held.resolve(late);await nextTurn();assert.equal(f.count('company'),0);assert.equal(f.count('finance','delegated_authorize'),0);
    const before=f.traffic.length;assert.match(text(await read(client,c,'company','method')),/memoir_required/);assert.equal(f.traffic.length,before);
    globalThis.fetch=original;assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);assert.equal(f.count('finance','delegated_discover'),2);
  }finally{await f.close();}
});

test('discovery and final source delivery share one total deadline and exact late-result recovery',async t=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch,discovery=deferred<Response>(),discovering=deferred<void>(),source=deferred<Response>(),reading=deferred<void>();let meta!:Response,packet!:Response;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init),body=JSON.parse(String(init?.body));if(body.operation==='delegated_discover'){meta=response;discovering.resolve();return discovery.promise;}if(String(input)===f.company.config.endpoint){packet=response;reading.resolve();return source.promise;}return response;};
    const advance=deadlineClock(t),pending=read(client,c,'corporate','method');await discovering.promise;await advance(4000);discovery.resolve(meta);await reading.promise;await advance(1000);
    assert.match(text(await pending),/connection_timeout/);source.resolve(packet);await nextTurn();globalThis.fetch=original;
    assert.match(text(await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'new'}})),/Retried the earlier read/);
    const attempts=f.traffic.filter(t=>t.server==='company');assert.equal(attempts.length,2);assert.deepEqual(attempts[0].body,attempts[1].body);
  }finally{await f.close();}
});

test('retried chain input rechecks grant revocation and does not execute a proposed replacement',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch;let invalid=true;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(invalid&&String(input)===f.company.config.endpoint){invalid=false;const packet:any=await response.json();packet.result.requestId='wrong';return new Response(JSON.stringify(packet),{status:200});}return response;};
    assert.match(text(await read(client,c,'corporate','method')),/invalid_backend_response/);revokeDelegatedReading(f.company.e,f.second);
    assert.equal((await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'new'}})).isError,true);
    const attempts=f.traffic.filter(t=>t.server==='company');assert.deepEqual(attempts[0].body,attempts[1].body);assert.equal(attempts[1].body.command,'read');
  }finally{await f.close();}
});

test('independent direct routes have separate holders and advertised alias reuse retains one path',async()=>{
  const f=await fixture();try{
    const g=grantDelegatedReading(f.company.e,f.company.m.memoir,f.department.m.memoir,'d-key',publicSigningKey(f.department.key));
    f.department.config.issuers[0].routes.push({name:'direct-company',target:f.company.m.memoir,grant:g,endpoint:f.company.config.endpoint});
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'direct-company','method');
    const tokens=f.traffic.filter(t=>t.body.operation==='delegated_read').map(t=>decodeJwt(t.token));assert.notDeepEqual(tokens[0].cnf,tokens[1].cnf);
    f.department.config.issuers[0].routes[1].name='advertised-alias';await read(client,c,'department');
    assert.match(text(await read(client,c,'advertised-alias','method')),/COMPANY METHOD/);assert.equal(f.company.e.store.list('remote-reader').length,1);
  }finally{await f.close();}
});

test('a newly delivered target remains discoverable after source route configuration restart',{timeout:60_000},async t=>{
 const f=await fixture();try{
    // This exercises identity/restart semantics, not wall-clock availability.
    // Explicit deadline tests advance their own clocks; the real test timeout guards hangs.
    deadlineClock(t);
  const client=f.client(),c=context(await client.call({command:'startup'}));
  await read(client,c,'finance');assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
  const newPeer=await f.make('NewTarget','company'),newMemoir=newPeer.m;
  const newPage=f.page(newPeer,newMemoir,'new-method','NEW TARGET METHOD');
  const newGrant=grantDelegatedReading(newPeer.e,newMemoir.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
  const nextConfig=structuredClone(f.finance.config);
  nextConfig.issuers[0].routes.push({name:'new-target',target:newMemoir.memoir,grant:newGrant,endpoint:newPeer.config.endpoint});
  const port=(f.finance.server.address() as any).port;
  await new Promise<void>(resolve=>{f.finance.server.close(()=>resolve());f.finance.server.closeAllConnections();});
  f.finance.server=createMemoryService(f.finance.e,{delegated:nextConfig});
  f.finance.server.listen(port,'127.0.0.1');await once(f.finance.server,'listening');
  f.door(f.finance,f.finance.m,newMemoir.memoir,newPage,'new-door','new-method');
  const delivered=await read(client,c,'finance');assert.match(text(delivered),/new-door:new-method/);
  const before=f.traffic.length;
  const actual=await read(client,c,'new-door','new-method');
  assert.equal(f.traffic.slice(before).filter(x=>x.server==='finance'&&x.body.operation==='delegated_discover').length,1);
  const fresh=f.client(),fc=context(await fresh.call({command:'startup'}));await read(fresh,fc,'finance');
  const control=await read(fresh,fc,'new-door','new-method');assert.match(text(control),/NEW TARGET METHOD/);
  assert.match(text(actual),/NEW TARGET METHOD/);
 }finally{t.mock.timers.reset();await f.close();}
});

for(const repeated of [false,true])test(`chain async search expiry renews once and preserves pending input: repeated=${repeated}`,async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    const original=f.company.e.pageFind.bind(f.company.e);let calls=0;
    f.company.e.pageFind=async(...args:any[])=>{const result=await (original as any)(...args);if(repeated||calls++===0)f.advance(1800);return result;};
    const result=await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'method'}});
    if(repeated)assert.match(text(result),/delegated_expired/);else assert.equal(result.isError,undefined,text(result));
    assert.equal(f.count('department','delegated_authorize'),2);assert.equal(f.count('finance','delegated_authorize'),2);
    const attempts=f.traffic.filter(x=>x.server==='company'&&x.body.command==='find');assert.equal(attempts.length,2);assert.deepEqual(attempts[0].body,attempts[1].body);
    f.company.e.pageFind=original;
    if(repeated){assert.match(text(await read(client,c,'corporate','method')),/Retried the earlier find/);assert.deepEqual(f.traffic.at(-1)!.body,attempts[0].body);}
  }finally{await f.close();}
});

test('hosted MCP writes complete chain preparation without ordinary-read acknowledgment',async()=>{
  const f=await fixture(),token='adapter'.repeat(8),server=createClientService([{client:f.client(),token}]);try{
    server.listen(0,'127.0.0.1');await once(server,'listening');const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/mcp`;
    const rpc=async(args:any)=>{const response=await fetch(endpoint,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:id(),method:'tools/call',params:{name:'memoir',arguments:args}})});return (await response.json() as any).result;};
    const c=context(await rpc({command:'startup'}));await rpc({command:'read',context:c,arguments:{memoir:'finance',page:'index'}});
    const blocked=await rpc({command:'read',context:c,arguments:{memoir:'corporate',page:'method'}});assert.match(text(blocked),/withheld/);assert.doesNotMatch(text(blocked),/COMPANY PRINCIPLE|COMPANY METHOD/);
    for(const page of ['index','principle','method'])assert.equal((await rpc({command:'read',context:c,arguments:{memoir:'corporate',page}})).isError,undefined);
    const prior=f.traffic.at(-1)!.body;await rpc({command:'read',context:c,arguments:{memoir:'corporate',page:'method'}});assert.equal(f.traffic.at(-1)!.body.acknowledge,undefined);
  }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});await f.close();}
});

test('oversized terminal packet preserves exact pending read and no accepted acknowledgment',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch;let oversized=true;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(oversized&&String(input)===f.company.config.endpoint){oversized=false;const packet:any=await response.json();packet.result.result.markdown='x'.repeat(1024*1024);return new Response(JSON.stringify(packet),{status:200});}return response;};
    assert.match(text(await read(client,c,'corporate','method')),/invalid_backend_response/);
    assert.match(text(await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'replacement'}})),/Retried the earlier read/);
    const attempts=f.traffic.filter(x=>x.server==='company');assert.deepEqual(attempts[0].body,attempts[1].body);assert.equal(attempts[1].body.acknowledge,undefined);
  }finally{await f.close();}
});

test('source capacity refusal admits no oversized page and a fresh context prepares independently',async t=>{
  const f=await fixture();try{
    // This checks byte admission, independently of machine load. Deadline
    // behavior is exercised by the explicit mocked-time cases above.
    deadlineClock(t);
    const huge=f.page(f.company,f.company.m,'huge','LARGE UNICODE 🪴'.repeat(100000));f.door(f.finance,f.finance.m,f.company.m.memoir,huge,'large-door','huge');
    const client=f.client(),c=context(await client.call({command:'startup'}));
    const prepared=await read(client,c,'finance');assert.ok(!prepared.isError,text(prepared));
    const refused=await read(client,c,'large-door','huge');assert.equal(refused.isError,true,text(refused));assert.match(text(refused),/remote_delivery_too_large/);assert.doesNotMatch(text(refused),/LARGE UNICODE/);
    assert.equal(f.company.e.store.list('worker-page-delivery').filter(x=>x.data.page===huge).length,0);
    const fresh=context(await client.call({command:'startup'}));
    const reentered=await read(client,fresh,'finance');assert.ok(!reentered.isError,text(reentered));
    assert.match(text(await readOne(client,fresh,'corporate','method')),/withheld/);
  }finally{t.mock.timers.reset();await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('new grant path cannot replace a pinned denied chain or transplant its context',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session),grant=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
    f.finance.config.issuers[0].routes[0].grant=grant;revokeDelegatedReading(f.company.e,f.second);f.advance(1800);
    const before=f.count('company');assert.equal((await read(client,c,'corporate','method')).isError,true);assert.equal(f.count('company'),before);
    assert.equal(f.traffic.at(-1)!.body.grant,f.second);assert.equal(f.company.e.store.list('remote-reader').length,1);
    f.finance.config.issuers[0].routes[0].grant=f.second;
    assert.equal((await read(client,c,'corporate','method')).isError,true);assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
  }finally{await f.close();}
});

test('idle client does no discovery, renewal or polling after source authority expires',async t=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    const before=f.traffic.length;f.advance(3600);t.mock.timers.enable({apis:['setTimeout','setInterval']});t.mock.timers.tick(3600000);await nextTurn();assert.equal(f.traffic.length,before);
    assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
  }finally{await f.close();}
});

test('aggregate descriptor budget counts valid envelopes across the entire continuation',async()=>{
  const f=await fixture();try{
    const peers=[f.finance,...await Promise.all(Array.from({length:7},(_,i)=>f.make(`Budget ${i}`)))],nodes=peers.map(p=>p.m);f.finance.config.issuers=[];
    for(let i=0;i<nodes.length;i++){
      const source=i+1<nodes.length?peers[i+1]:f.company,target=i+1<nodes.length?nodes[i+1].memoir:f.company.m.memoir;
      const grant=grantDelegatedReading(source.e,target,nodes[i].memoir,'f-key',publicSigningKey(f.finance.key));
      peers[i].config.issuers.push({memoir:nodes[i].memoir,kid:'f-key',privateJwk:f.finance.key,routes:[{name:`budget${i}`,target,grant,endpoint:source.config.endpoint}]});
    }
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    const original=globalThis.fetch;globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(JSON.parse(String(init?.body)).operation==='delegated_discover'){
      const packet:any=await response.json();packet.result.memoirs=Array.from({length:128},(_,i)=>({name:`alias${i}`,memoir:packet.result.root}));return new Response(JSON.stringify(packet),{status:200});
    }return response;};
    assert.match(text(await read(client,c,'corporate','method')),/reading_discovery_limit/);assert.equal(f.count('finance','delegated_discover'),8);assert.equal(f.count('company'),0);
    const before=f.traffic.length;assert.match(text(await read(client,c,'budget7','method')),/memoir_required/);assert.equal(f.traffic.length,before);
  }finally{await f.close();}
});

test('two distinct remote intermediates preserve both diamond paths',async()=>{
  const f=await fixture();try{
    const sides=[await f.make('East'),await f.make('West')];f.finance.config.issuers=[];
    for(const [i,side] of sides.entries()){
      const m=side.m,root=grantDelegatedReading(side.e,m.memoir,f.department.m.memoir,'d-key',publicSigningKey(f.department.key));
      f.department.config.issuers[0].routes.push({name:`branch${i}`,target:m.memoir,grant:root,endpoint:side.config.endpoint});
      const grant=grantDelegatedReading(f.company.e,f.company.m.memoir,m.memoir,'f-key',publicSigningKey(f.finance.key));
      side.config.issuers.push({memoir:m.memoir,kid:'f-key',privateJwk:f.finance.key,routes:[{name:`company${i}`,target:f.company.m.memoir,grant,endpoint:f.company.config.endpoint}]});
    }
    f.department.config.issuers[0].routes.shift();f.door(f.department,f.department.m,f.company.m.memoir,f.target,'deep-company','method');
    const client=f.client(),c=context(await client.call({command:'startup'}));assert.match(text(await read(client,c,'deep-company','method')),/memoir_ambiguous/);
    assert.equal(f.count('finance','delegated_discover'),2);assert.equal(f.count('finance','delegated_read'),0);assert.equal(f.count('company'),0);
  }finally{await f.close();}
});

for(const command of ['read','find'])test(`authenticated door memoir alias supports a new ${command} before following its exact page`,async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));assert.match(text(await read(client,c,'finance')),/corporate:method/);
    const result=await client.call({command,context:c,arguments:command==='read'?{memoir:'corporate',page:'index'}:{memoir:'corporate',query:'method'}});
    assert.equal(result.isError,undefined,text(result));assert.equal(f.count('finance','delegated_discover'),1);
    const request=f.traffic.at(-1)!.body;assert.equal(request.command,command);if(command==='read')assert.equal(request.arguments.page,'index');
    assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
  }finally{await f.close();}
});

test('known alias ambiguity refuses before discovery and loaded account refusal has no fallback',async()=>{
  const f=await fixture();try{
    const peer=await f.make('Other','company'),other=peer.m,p=f.page(peer,other,'other','OTHER');f.door(f.finance,f.finance.m,other.memoir,p,'corporate','other');
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');const before=f.traffic.length;
    assert.match(text(await read(client,c,'corporate','index')),/memoir_ambiguous/);assert.equal(f.traffic.length,before);
    const offline={contract:async()=>{throw Error('offline');},command:async()=>{throw Error('offline');}};
    const loaded=f.client([{name:'loaded',identity:f.company.m.memoir,backend:offline}]),lc=context(await loaded.call({command:'startup'}));
    // Use an unambiguous second alias to the same authenticated target.
    f.door(f.finance,f.finance.m,f.company.m.memoir,f.target,'known-company','method');await read(loaded,lc,'finance');const issued=f.count('finance','delegated_authorize');
    assert.equal((await read(loaded,lc,'known-company','index')).isError,true);assert.equal(f.count('finance','delegated_authorize'),issued);
  }finally{await f.close();}
});

test('changed authorization context cannot replace a chain reader during renewal',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');f.advance(1800);
    const original=globalThis.fetch;let changed=false;
    globalThis.fetch=async(input,init)=>{const response=await original(input,init);if(!changed&&String(input)===f.finance.config.endpoint&&JSON.parse(String(init?.body)).operation==='delegated_authorize'){
      changed=true;const packet:any=await response.json();packet.result.context='different-context';return new Response(JSON.stringify(packet),{status:200});
    }return response;};
    const before=f.count('company');assert.match(text(await read(client,c,'corporate','method')),/invalid_backend_response/);assert.equal(f.count('company'),before);
    assert.match(text(await client.call({command:'find',context:c,arguments:{memoir:'corporate',query:'replacement'}})),/Retried the earlier read/);assert.equal(f.company.e.store.list('remote-reader').length,1);
  }finally{await f.close();}
});

test('remote cycle back to an intermediate terminates without reading its pages',async()=>{
  const f=await fixture();try{
    const back=grantDelegatedReading(f.finance.e,f.finance.m.memoir,f.company.m.memoir,'c-key',publicSigningKey(f.company.key));
    f.company.config.issuers.push({memoir:f.company.m.memoir,kid:'c-key',privateJwk:f.company.key,routes:[{name:'finance-again',target:f.finance.m.memoir,grant:back,endpoint:f.finance.config.endpoint}]});
    f.door(f.finance,f.finance.m,'absent-memoir','absent-page','unavailable-door','page');
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'unavailable-door','page')),/reading_route_unavailable/);assert.equal(f.count('finance','delegated_discover'),1);assert.equal(f.count('company','delegated_discover'),1);assert.equal(f.count('company','delegated_read'),0);
  }finally{await f.close();}
});

test('distinct advertised route names select their exact path after a generic door refuses ambiguity',async()=>{
  const f=await fixture();try{
    const grant=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
    f.finance.config.issuers[0].routes.push({...f.finance.config.issuers[0].routes[0],name:'other-company',grant});
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');
    assert.match(text(await read(client,c,'corporate','method')),/memoir_ambiguous/);assert.equal(f.count('company'),0);
    const first=await read(client,c,'company','method'),other=await read(client,c,'other-company','method');
    assert.equal(first.isError,undefined,text(first));assert.equal(other.isError,undefined,text(other));
    assert.match(text(first),/COMPANY METHOD/);assert.match(text(other),/COMPANY METHOD/);
    const requests=f.traffic.filter(x=>x.server==='finance'&&x.body.operation==='delegated_authorize');assert.deepEqual(requests.map(x=>x.body.grant),[f.second,grant]);
    const sessions=f.company.e.store.list('remote-reader').map(x=>x.data.session);assert.equal(sessions.length,2);
    revokeDelegatedReading(f.company.e,f.second);const before=f.traffic.length;assert.equal((await read(client,c,'company','method')).isError,true);assert.equal(f.traffic.length,before+1);
    assert.match(text(await read(client,c,'other-company','method')),/COMPANY METHOD/);assert.deepEqual(f.company.e.store.list('remote-reader').map(x=>x.data.session),sessions);
  }finally{await f.close();}
});

test('new authenticated alias to an existing path reuses its reader despite another same-target path',async()=>{
  const f=await fixture();try{
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');await read(client,c,'corporate','method');
    const sessions=f.company.e.store.list('remote-reader').map(x=>x.data.session);let issued=f.count('finance','delegated_authorize');
    const grant=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));
    const config=structuredClone(f.finance.config);config.issuers[0].routes.push({...config.issuers[0].routes[0],name:'other-company',grant},{...config.issuers[0].routes[0],name:'company-again'});
    const port=(f.finance.server.address() as any).port;await new Promise<void>(resolve=>{f.finance.server.close(()=>resolve());f.finance.server.closeAllConnections();});
    f.finance.server=createMemoryService(f.finance.e,{delegated:config});f.finance.server.listen(port,'127.0.0.1');await once(f.finance.server,'listening');
    const added=await f.make('New Local'),local=added.m;const addedGrant=grantDelegatedReading(added.e,local.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));config.issuers[0].routes.push({name:'new-local',target:local.memoir,grant:addedGrant,endpoint:added.config.endpoint});f.door(f.finance,f.finance.m,local.memoir,local.index,'new-local-door','index');
    await read(client,c,'finance');assert.equal((await read(client,c,'new-local-door','index')).isError,undefined);issued=f.count('finance','delegated_authorize');
    assert.match(text(await read(client,c,'company-again','method')),/COMPANY METHOD/);assert.equal(f.count('finance','delegated_authorize'),issued);assert.deepEqual(f.company.e.store.list('remote-reader').map(x=>x.data.session),sessions);
    assert.match(text(await read(client,c,'other-company','method')),/COMPANY METHOD/);assert.equal(f.count('finance','delegated_authorize'),issued+1);assert.equal(f.company.e.store.list('remote-reader').length,2);
    revokeDelegatedReading(f.company.e,f.second);assert.equal((await read(client,c,'company-again','method')).isError,true);assert.equal((await read(client,c,'corporate','method')).isError,true);
    assert.match(text(await read(client,c,'other-company','method')),/COMPANY METHOD/);
  }finally{await f.close();}
});

test('several paths with the same advertised name still refuse ambiguity',async()=>{
  const f=await fixture();try{
    const grant=grantDelegatedReading(f.company.e,f.company.m.memoir,f.finance.m.memoir,'f-key',publicSigningKey(f.finance.key));f.finance.config.issuers[0].routes.push({...f.finance.config.issuers[0].routes[0],grant});
    const client=f.client(),c=context(await client.call({command:'startup'}));await read(client,c,'finance');assert.match(text(await read(client,c,'corporate','method')),/memoir_ambiguous/);
    assert.match(text(await read(client,c,'company','method')),/memoir_ambiguous/);assert.equal(f.count('company'),0);
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.


test('delegated chain admits differing instruction bodies and fingerprints without changing participant scope',async()=>{
 const f=await fixture();try{
  for(const [name,peer] of [['department',f.department],['finance',f.finance],['company',f.company]] as const){
   const p=peer.e.store.get('sys_purpose')!,system=peer.e.store.get('system')!;p.data.body=`Fictional ${name} release purpose.`;p.data.revision=contentRevision(p.data);writeFixtureTeaching(peer.e,p);system.data.fingerprint=digest(name+' mixed patch');writeFixtureTeaching(peer.e,system);
  }
  const client=f.client(),started=await client.call({command:'startup'}),c=context(started);assert.match(text(started),/Fictional department release purpose/);
  await read(client,c,'finance');const result=await read(client,c,'corporate','method');assert.match(text(result),/COMPANY METHOD/);assert.doesNotMatch(text(result),/Fictional (finance|company) release purpose/);
  assert.equal((await client.call({command:'report',context:c,arguments:{memoir:'corporate',text:'Must not contribute'}})).isError,true);
 }finally{await f.close();}
});

test('owner-only loaded account supplies external teaching for inherited mixed-patch reading',async()=>{
 const f=await fixture();try{
  const owner=f.department.e.createAccount(f.department.m.memoir,'Owner',true);
  for(const [name,peer] of [['department',f.department],['finance',f.finance],['company',f.company]] as const){
   const p=peer.e.store.get('sys_purpose')!,system=peer.e.store.get('system')!;p.data.body=`Fictional ${name} release purpose.`;p.data.revision=contentRevision(p.data);writeFixtureTeaching(peer.e,p);system.data.fingerprint=digest(name+' mixed patch');writeFixtureTeaching(peer.e,system);
  }
  const client=new MemoirClient([{name:'department',backend:new HttpCommandBackend(f.department.config.endpoint,owner.token)}],{now:()=>Math.floor(Date.parse(f.department.e.now())/1000)});
  const started=await client.call({command:'startup'}),c=context(started);assert.equal((text(started).match(/# system \/ purpose/g)??[]).length,1);
  assert.match(text(await readOne(client,c,'finance')),/# finance \/ index/);assert.match(text(await read(client,c,'corporate','method')),/COMPANY METHOD/);
  assert.equal((await client.call({command:'editor_inbox',context:c,arguments:{memoir:'corporate'}})).isError,true);
 }finally{await f.close();}
});
