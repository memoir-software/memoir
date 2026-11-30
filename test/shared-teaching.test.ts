import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {HostState} from '../src/host-state.ts';
import {loadSystem} from '../src/system.ts';
import {createCommandApi,type CommandRequest} from '../src/command-api.ts';
import {commandHttp} from '../src/command-http.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {contentRevision} from '../src/pages.ts';
import {digest,row} from '../src/store.ts';
import {encodeJson,refsCell} from '../src/content.ts';
const text=(r:any)=>r.content.map((p:any)=>p.text).join('\n');
const context=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];
/** Synthetic in-process release projection for protocol tests; native guards stay enabled. */
function updateFixed(e:Engine,record:ReturnType<Engine['store']['get']>){const encoded=encodeJson(e.store.db,record!.data);e.store.db.prepare('UPDATE records SET data=?,refs=? WHERE id=?').run(encoded.json,refsCell(encoded.refs),record!.id);}
function fixture(t:any,name:string,patch:number,owner=false,testing=false,omitTesting=false){
 const dir=mkdtempSync(join(tmpdir(),'memoir-shared-teaching-'));
 const pages=loadSystem().filter(p=>!omitTesting||p.name!=='testing').map(p=>({...p,body:omitTesting?p.body.replaceAll('→ [[sys_testing]]','the optional testing guide'):p.body})),entry=pages.find(p=>p.name==='external')!;
 entry.body=`Fictional ${name} common instructions.\n`+entry.body;
 entry.requires=[...(entry.requires??[]),'shared-rule']; // Fixed startup teaching, independently of editable recommendations.
 pages.push({name:'shared-rule',title:'Shared rule',body:`Fictional ${name} rule: contributor text.`,parent:null,requires:[patch<2?'old-rule':'new-rule'],views:[{readers:['owner'],replace:'contributor text',with:'owner text'}]},
  {name:'old-rule',title:'Old rule',body:'Fictional obsolete prerequisite.',parent:null,requires:[]},
  {name:'new-rule',title:'New rule',body:'Fictional current prerequisite.',parent:null,requires:[]},
  {name:'later-rule',title:'Later rule',body:`Fictional ${name} later contributor rule.`,parent:null,requires:[patch<2?'old-rule':'new-rule'],views:[{readers:['owner'],replace:'contributor rule',with:'owner rule'}]});
 const {engine:e,unit}=createUnitInstallation(join(dir,'unit'),name,crypto.randomUUID(),null,{systemPages:pages});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,name,owner);
 const p=e.store.get(m.index)!;p.data.body=`Fictional ${name} ordinary index.`;p.data.requires=['sys_shared-rule'];p.data.revision=contentRevision(p.data);e.store.put(p);
 if(testing){const feedback=new HostState(join(dir,'feedback.sqlite'));e.attachFeedbackState(feedback);t.after(()=>feedback.close());}
 const api=createCommandApi(e,{version:`v0.4.${patch}`,testMode:testing}),requests:CommandRequest[]=[];
 const backend:CommandBackend={contract:async()=>api.discover(a.token),command:async r=>{requests.push(structuredClone(r));return api.command(a.token,r);}};
 t.after(()=>{if(e.store.db.isOpen)e.close();rmSync(dir,{recursive:true,force:true});});return {e,m,a,api,backend,requests,dir};
}
for(const reversed of [false,true])test(`newest source uses real changed graph, independent of order (${reversed})`,async t=>{
 // These in-process backends answer immediately in the scenario. Time spent
 // scheduling other test files must not turn a version comparison into an outage.
 t.mock.method(performance,'now',()=>0);
 const old=fixture(t,'Old',1),latest=fixture(t,'Latest',2),connections=[{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}];
 const client=new MemoirClient(reversed?connections.reverse():connections),started=await client.call({command:'startup'}),out=text(started),c=context(started);
 assert.doesNotMatch(out,/Fictional Old common instructions|Fictional Old rule|Fictional obsolete prerequisite/);
 assert.match(out,/Fictional Latest common instructions/);assert.match(out,/Fictional current prerequisite/);assert.match(out,/Fictional Latest rule/);
 assert.match(out,/Fictional Old ordinary index/);assert.match(out,/Fictional Latest ordinary index/);
 const session=old.e.store.list('session')[0];
 assert.equal(old.e.store.db.prepare('SELECT COUNT(*) n FROM credits WHERE session=? AND page=?').get(session.id,'sys_shared-rule')!.n,0);
 assert.equal(session.data.sharedTeaching[0].pages.find((p:any)=>p.page==='sys_shared-rule').revision,latest.e.store.get('sys_shared-rule')!.data.revision);
 const read=await client.call({command:'read',context:c,arguments:{memoir:'system',page:'shared-rule'}});assert.match(text(read),/Fictional Latest rule/);
 const fresh=await client.call({command:'startup',arguments:{indexes:false}});assert.match(text(fresh),/Fictional Latest common instructions/);assert.doesNotMatch(text(fresh),/ordinary index/);
});
test('newest advertised source that cannot deliver teaching falls back to available source',async t=>{
 const old=fixture(t,'Available',1),latest=fixture(t,'Unavailable',9);
 const unavailable:CommandBackend={contract:latest.backend.contract,command:async()=>{throw Error('offline');}};
 const client=new MemoirClient([{name:'unavailable',backend:unavailable},{name:'available',backend:old.backend}]);
 const result=await client.call({command:'startup'});assert.match(text(result),/Fictional Available common instructions/);assert.match(text(result),/Fictional Available ordinary index/);assert.doesNotMatch(text(result),/Fictional Unavailable common/);
});
test('source renders both needed views while accounts retain their own tools and ordinary credit',async t=>{
 const old=fixture(t,'Old',1,true),latest=fixture(t,'Latest',2,false,true);
 const client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 const result=await client.call({command:'startup'}),out=text(result),c=context(result);
 assert.match(out,/Fictional Latest rule: owner text/);assert.match(out,/Fictional Latest rule: contributor text/);
 assert.equal((out.match(/# system \/ purpose/g)??[]).length,1);assert.equal((out.match(/# system \/ testing/g)??[]).length,1);
 assert.equal((await client.call({command:'editor_inbox',context:c,arguments:{memoir:'latest'}})).isError,true);
 assert.equal((await client.call({command:'editor_inbox',context:c,arguments:{memoir:'old'}})).isError,undefined);
 const injected=await client.call({command:'read',context:c,arguments:{memoir:'old',page:'index',teachingView:'owner'}});assert.equal(injected.isError,true);
 const session=old.e.store.list('session')[0],local=old.e.store.get('sys_shared-rule')!;
 assert.equal(old.e.credited(session as any,local.data),false);
});
test('protected replay retains original request and result across actual teaching update',async t=>{
 const f=fixture(t,'Original',1),start=await f.api.command(f.a.token,{contract:f.api.contract(),alias:'sample',requestId:'start',input:{command:'startup'}});
 const request={contract:f.api.contract(),alias:'sample',requestId:'effect',acknowledge:start.requestId,input:{command:'contribute',context:start.context,arguments:{memoir:'sample',text:'Fictional retained contribution.',sources:'own account'}}};
 const packet=await f.api.command(f.a.token,request),p=f.e.store.get('sys_external')!,system=f.e.store.get('system')!;
 f.e.store.updateCorpus(()=>{p.data.body='Fictional updated instruction body.';p.data.revision=contentRevision(p.data);updateFixed(f.e,p);system.data.fingerprint=digest('fictional updated release');updateFixed(f.e,system);});
 assert.equal(JSON.stringify(await f.api.command(f.a.token,request)),JSON.stringify(packet));
 await assert.rejects(f.api.command(f.a.token,{...request,contract:f.api.contract()}),{code:'request_conflict'});
});

test('later system reads use selected source views while canonical ordinary preparation remains exact',async t=>{
 const old=fixture(t,'Old',1,true),latest=fixture(t,'Latest',2),client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 const started=await client.call({command:'startup'}),c=context(started);
 function page(name:string,requires:string[]=[],parent=old.m.index){const p={id:`p_${crypto.randomUUID().replaceAll('-','')}`,memoir:old.m.memoir,name,title:name,body:`Fictional ${name} body.`,parent,requires,links:[],revision:'',updated:old.e.now()};p.revision=contentRevision(p);old.e.store.put(row('page',p.id,p.memoir,p));const ancestor=old.e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);old.e.store.put(ancestor);return p;}
 const sibling=page('sibling'),target=page('target',['sys_later-rule',sibling.id],sibling.id);
 const index=await client.call({command:'read',context:c,arguments:{memoir:'old',page:'index'}});assert.equal(index.isError,undefined,text(index));assert.match(text(index),/explains sibling/);
 const before=await client.call({command:'read',context:c,arguments:{memoir:'old',page:'target'}});assert.doesNotMatch(text(before),/later-rule/);assert.match(text(before),/sibling/);assert.doesNotMatch(text(before),/Fictional target body/);
 const system=await client.call({command:'read',context:c,arguments:{memoir:'system',page:'later-rule'}});assert.match(text(system),/Fictional Latest later owner rule/);assert.match(text(system),/Fictional Latest later contributor rule/);assert.doesNotMatch(text(system),/Fictional Old/);assert.equal((latest.e as any).teachingViews.size,0);assert.equal((latest.e as any).teachingTests.size,0);
 const withheld=await client.call({command:'read',context:c,arguments:{memoir:'old',page:'target'}});assert.match(text(withheld),/sibling/);assert.doesNotMatch(text(withheld),/later-rule|Fictional target body/);
 await client.call({command:'read',context:c,arguments:{memoir:'old',page:'sibling'}});
 assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'old',page:'target'}})),/Fictional target body/);
 const session=old.e.store.list('session')[0];assert.equal(old.e.credited(session as any,old.e.store.get('sys_later-rule')!.data),false);
 const bad={source:latest.api.contract(),view:'owner' as const,pages:[{page:target.id,revision:target.revision,presentation:digest(target.body)}]};
 await assert.rejects(old.api.command(old.a.token,{contract:old.api.contract(),alias:'old',input:{command:'startup'},sharedTeaching:[bad]}),{code:'invalid_teaching_receipt'});
 await assert.rejects(old.api.command(old.a.token,{contract:old.api.contract(),alias:'old',input:{command:'startup'},sharedTeaching:[{source:{...latest.api.contract(),unknown:'hidden data'},view:'owner',pages:[]} as any]}),{code:'invalid_teaching_receipt'});
});
test('server restart retains compatible provenance while a fresh context has none',async t=>{
 const old=fixture(t,'Old',1),latest=fixture(t,'Latest',2),client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 await client.call({command:'startup'});const session=old.e.store.list('session')[0],saved=structuredClone(session.data.sharedTeaching),backendContext=session.data.context;
 old.e.close();const reopened=openUnitEngine(join(old.dir,'unit'));
 try{
  const reader=reopened.contexts.open(old.a.token,backendContext);assert.deepEqual(reopened.session(reader.token).data.sharedTeaching,saved);
  assert.equal(reopened.read(reader.token,old.m.index).status,'delivered');
  const fresh=reopened.contexts.open(old.a.token,'fresh-fictional');assert.equal(reopened.session(fresh.token).data.sharedTeaching,undefined);assert.throws(()=>reopened.read(fresh.token,old.m.index),{code:'system_preparation'});
 }finally{reopened.close();}
});
test('ordinary operations reuse authenticated metadata and emit one notice after observed teaching change',async t=>{
 const f=fixture(t,'Original',1),original=f.backend.contract;let probes=0;f.backend.contract=async(...args)=>{probes++;return original(...args);};
 const client=new MemoirClient([{name:'sample',backend:f.backend}]),c=context(await client.call({command:'startup'}));assert.equal(probes,1);
 const p=f.e.store.get('sys_external')!,system=f.e.store.get('system')!;f.e.store.updateCorpus(()=>{p.data.body='Fictional changed installed common instructions.';p.data.revision=contentRevision(p.data);updateFixed(f.e,p);system.data.fingerprint=digest('updated common');updateFixed(f.e,system);});
 const first=await client.call({command:'read',context:c,arguments:{memoir:'sample',page:'index'}});assert.match(text(first),/Memoir was updated/);assert.doesNotMatch(text(first),/changed installed common instructions/);
 assert.doesNotMatch(text(await client.call({command:'read',context:c,arguments:{memoir:'sample',page:'index'}})),/Memoir was updated/);assert.equal(probes,1);
 assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'system',page:'external'}})),/changed installed common instructions/);
});

test('missing optional testing guide is explicit and cannot select older common teaching',async t=>{
 const old=fixture(t,'Dogfood',1,false,true),latest=fixture(t,'Production',2,false,false,true),client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 const result=await client.call({command:'startup'});assert.match(text(result),/Fictional Production common instructions/);assert.doesNotMatch(text(result),/Fictional Dogfood common instructions/);assert.match(text(result),/partially complete|unavailable/);
 const source=latest.e.store.list('session')[0];assert.equal(source.data.sharedTeaching?.flatMap((t:any)=>t.pages).some((p:any)=>p.page==='sys_testing'),false);
});

test('explicit intact startup reselects an accessible source after the newest goes offline',async t=>{
 const old=fixture(t,'Available',1),latest=fixture(t,'Newest',2),client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 const initial=await client.call({command:'startup'}),c=context(initial);assert.match(text(initial),/Fictional Newest common/);
 latest.backend.contract=async()=>{throw Error('offline');};latest.backend.command=async()=>{throw Error('offline');};
 const resumed=await client.call({command:'startup',context:c});assert.match(text(resumed),/Fictional Available common/);assert.match(text(resumed),/partially complete/);
 assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'system',page:'later-rule'}})),/Fictional Available later/);
});
test('malformed system read keeps normal model argument diagnostics',async t=>{
 const f=fixture(t,'Sample',1),client=new MemoirClient([{name:'sample',backend:f.backend}]),c=context(await client.call({command:'startup'}));
 const result=await client.call({command:'read',context:c,arguments:{memoir:'system'}});assert.equal(result.isError,true);assert.match(text(result),/invalid_arguments/);assert.doesNotMatch(text(result),/connection_unavailable/);
});

test('intact startup falls back when newest metadata answers but teaching delivery fails',async t=>{
 const old=fixture(t,'Available',1),latest=fixture(t,'Newest',2),client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]);
 const c=context(await client.call({command:'startup'}));latest.backend.command=async()=>{throw Error('offline');};
 const resumed=await client.call({command:'startup',context:c});assert.match(text(resumed),/Fictional Available common/);
 assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'system',page:'later-rule'}})),/Fictional Available later/);
});
test('unsupported request reports the safe rejection code instead of network unavailability',async t=>{
 const old=fixture(t,'OldBinary',3),available=fixture(t,'Available',2);
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({error:'invalid_arguments',message:'PRIVATE SERVER DETAIL'}),{status:400}));
 old.backend.command=request=>commandHttp('http://127.0.0.1:1/v1/commands','fictional-only',request);
 const client=new MemoirClient([{name:'old',backend:old.backend},{name:'available',backend:available.backend}]);
 const result=await client.call({command:'startup'});assert.match(text(result),/invalid_arguments/);assert.doesNotMatch(text(result),/connection_unavailable|PRIVATE SERVER DETAIL/);assert.match(text(result),/Fictional Available common/);
});

test('startup delivers an interrupted protected mutation before new work across a teaching update',async t=>{
 const f=fixture(t,'Sample',1),client=new MemoirClient([{name:'sample',backend:f.backend}]),c=context(await client.call({command:'startup'}));
 const command=f.backend.command;let lost=true;
 f.backend.command=async request=>{const packet=await command(request);if(lost&&request.input.command==='contribute'){lost=false;throw Error('lost response');}return packet;};
 assert.equal((await client.call({command:'contribute',context:c,arguments:{memoir:'sample',text:'Fictional protected item retained once.',sources:'own account'}})).isError,true);
 const before=f.requests.filter(r=>r.input.command==='startup').length,p=f.e.store.get('sys_external')!,system=f.e.store.get('system')!;
 f.e.store.updateCorpus(()=>{p.data.body='Fictional updated instructions after uncertain contribution.';p.data.revision=contentRevision(p.data);updateFixed(f.e,p);system.data.fingerprint=digest('updated after contribution');updateFixed(f.e,system);});
 const recovered=await client.prepare({command:'startup',context:c});assert.match(text(recovered.result),/"item":1/);assert.match(text(recovered.result),/Recovered the earlier contribute/);assert.match(text(recovered.result),/Startup partially complete/);assert.doesNotMatch(text(recovered.result),/updated instructions after uncertain/);
 assert.equal(f.requests.filter(r=>r.input.command==='startup').length,before,'the requested startup did not run behind recovery');
 const mutations=f.requests.filter(r=>r.input.command==='contribute');assert.equal(mutations.length,2);assert.deepEqual(mutations[0],mutations[1]);
 const again=await client.prepare({command:'startup',context:c});assert.equal(again.delivery,recovered.delivery);assert.match(text(again.result),/"item":1/);assert.equal(f.requests.filter(r=>r.input.command==='contribute').length,2);
 client.delivered(recovered.delivery);assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'sample',page:'index'}})),/Memoir was updated/);
 assert.match(text(await client.call({command:'startup',context:c})),/updated instructions after uncertain contribution/);
 assert.equal(f.e.store.list('client-call').filter(r=>r.data.command==='contribute').length,1);
});

test('recovered teaching source receives no follower-driven reads before the recovered output is delivered',async t=>{
 const old=fixture(t,'Old',1,true),latest=fixture(t,'Latest',2),command=latest.backend.command;let lost=true;
 latest.backend.command=async request=>{const packet=await command(request);if(lost){lost=false;throw Error('lost teaching response');}return packet;};
 const client=new MemoirClient([{name:'old',backend:old.backend},{name:'latest',backend:latest.backend}]),c=context(await client.call({command:'startup'}));
 const index=old.e.store.get(old.m.index)!;index.data.requires.push('sys_new-rule','sys_later-rule');index.data.revision=contentRevision(index.data);old.e.store.put(index);
 const before=latest.requests.length,recovered=await client.prepare({command:'startup',context:c});
 assert.match(text(recovered.result),/Recovered the earlier startup/);assert.match(text(recovered.result),/Startup partially complete/);
 assert.equal(latest.requests.length,before+1,'only the original protected startup is recovered; no source reads or view setup follow it');
 assert.deepEqual(latest.requests.at(-1),latest.requests[0]);assert.doesNotMatch(text(recovered.result),/Fictional Latest later/);
 client.delivered(recovered.delivery);assert.doesNotMatch(text(await client.call({command:'startup',context:c})),/Fictional Latest later owner rule/);
 assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'system',page:'later-rule'}})),/Fictional Latest later owner rule/);
});
