import {scriptedNames} from '../tools/scripted-names.ts';
import {scriptedRead} from './helpers.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK} from 'jose';
import {mkdtempSync,rmSync,realpathSync,readdirSync,readFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {MemoryBridge} from '../src/memory-bridge.ts';
import type {Engine} from '../src/engine/core.ts';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {attachFixtureResources} from './helpers.ts';
import {loadSystem} from '../src/system.ts';
import {createCommandApi} from '../src/command-api.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads,type RemoteWorkerConnection} from '../src/remote-worker-client.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import {editorHealth} from '../src/editor-inspection.ts';
import {worker,markdown,prepare} from './helpers.ts';
import {digest,row,MemoirError} from '../src/store.ts';
import {foreignDoorAliasId,routeReservationId} from '../src/foreign-references.ts';
import {contentRevision} from '../src/pages.ts';
const id=()=>crypto.randomUUID();
const financeIntroduction='Finance specializes the company method for the financial questions its readers need to answer. A forecast connects assumptions about future activity with estimates of the resources that activity will require. Understanding the baseline matters because a local estimate is easier to interpret when its reader can distinguish a shared assumption from a department-specific judgment. The company method supplies that wider point of comparison; the Finance account explains its local use. The invitation below lets a reader investigate the baseline itself without treating the source as part of Finance or assuming that access to one memoir grants authority over the other.';
const localIntroduction='Finance also uses independent local procedures to interpret forecasts and plan its work. A local procedure can explain how a department applies an estimate without changing the company method from which that estimate began. Keeping the two accounts distinct helps readers tell whether a question concerns the shared baseline or a local judgment. The Finance account remains useful for its own procedures even when the company source is unavailable. Its retained invitation identifies where the baseline was discussed; following that invitation still depends on present access, and the local account cannot promise what the source currently says.';
function localPublicationState(f:Awaited<ReturnType<typeof fixture>>){
 const {e,m}=f.local;return {page:e.page(m.index),drafts:e.store.list('draft',{state:'active'}),publications:e.store.list('publication')};
}
async function clientRead(client:MemoirClient,input:any):Promise<any>{
 let out=await client.call(input);
 const missing=out.content.map((p:any)=>{try{return JSON.parse(p.text);}catch{return null;}}).find((p:any)=>p?.status==='withheld')?.missing;
 if(missing){for(const p of missing)await clientRead(client,{...input,arguments:{memoir:p.memoir??input.arguments.memoir,page:p.page??p.id}});out=await client.call(input);}
 return out;
}
async function fixture(){
  let clock=Date.parse('2026-10-25T12:00:00Z');
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-delegated-worker-')));
  const make=(name:string)=>{const {engine:e,unit}=createUnitInstallation(join(dir,name),name,id(),null,{now:()=>new Date(clock).toISOString(),systemPages:loadSystem()});
    attachFixtureResources(e,join(dir,name+'-host.sqlite'));e.setResource('simulation',true);
    const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional owner',true);e.fund(m.memoir,100000,id());return {e,m,a};};
  const local=make('Finance'),source=make('Company'),issuerKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const grant=grantDelegatedReading(source.e,source.m.memoir,local.m.memoir,'finance-key',publicSigningKey(issuerKey));
  const sourceConfig:DelegatedConfiguration={endpoint:'',issuers:[]};
  const server=createMemoryService(source.e,{delegated:sourceConfig});server.listen(0,'127.0.0.1');await once(server,'listening');
  sourceConfig.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  let issues=0,requests=0;
  const signingKey={...issuerKey};Object.defineProperty(signingKey,'d',{enumerable:true,get:()=>{issues++;return issuerKey.d;}});
  const config:DelegatedConfiguration={endpoint:'https://unused-local-issuer.invalid/v1/commands',issuers:[{memoir:local.m.memoir,kid:'finance-key',privateJwk:signingKey,routes:[{target:source.m.memoir,endpoint:sourceConfig.endpoint,grant}]}]};
  const routes:RemoteWorkerConnection[]=[{from:local.m.memoir,name:'company',target:source.m.memoir,endpoint:sourceConfig.endpoint,grant}];
  server.on('request',()=>requests++);
  const options={privateStateRoot:dir,configuration:()=>config};
  const connect=()=>local.e.remoteReads=new RemoteWorkerReads(local.e,()=>routes,options);connect();
  const holderFiles=()=>readdirSync(join(dir,'worker-read-holders')).filter(f=>f.endsWith('.json')).map(f=>join(dir,'worker-read-holders',f));
  const holders=()=>holderFiles().map(f=>JSON.parse(readFileSync(f,'utf8')));
  return {dir,local,source,config,sourceConfig,routes,grant,connect,issues:()=>issues,requests:()=>requests,advance:(seconds:number)=>clock+=seconds*1000,holderFiles,holders,
    close:async()=>{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});local.e.close();source.e.close();rmSync(dir,{recursive:true,force:true});}};
}
function page(f:Awaited<ReturnType<typeof fixture>>,name:string,body:string,requires:string[]=[]){
 const {e,m}=f.source,p={id:'p_'+id().replaceAll('-',''),memoir:m.memoir,name,title:name,parent:m.index,requires,links:[],body,revision:'',updated:e.now()};
 p.revision=contentRevision(p);e.store.put(row('page',p.id,m.memoir,p));
 const parent=e.store.get(m.index)!;parent.data.links.push({target:p.id,door:false});parent.data.body+=`\n\n[[${name}]] supplies source context.`;parent.data.revision=contentRevision(parent.data);e.store.put(parent);
 return p.id;
}
function calls(e:Engine,w:ReturnType<typeof worker>,delivery?:any){
  const all=workerTools(e,w.token,'report',delivery);
  const raw=async(name:string,args:any,key:string=id())=>{args=scriptedNames(e,e.session(w.token).memoir,args);const tool=all.find(t=>t.name===name)!;assert.ok(tool,name);const given=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key,given as any) as any).content[0].text);};
  return (name:string,args:any,key?:string)=>name==='read'&&key===undefined?scriptedRead(raw,args):raw(name,args,key);
}

async function inspectedPage(call:ReturnType<typeof calls>,token:string,page:string){
  let part=await call('publication_review_part',{token,page}),text=part.text;
  while(part.next){part=await call(part.next.operation,part.next.arguments);text+=part.text;}
  assert.equal(part.complete,true);return text;
}

test('ordinary worker authors and publishes a stored optional foreign door',async()=>{
 const f=await fixture();try{
  const {local:a}=f,target=page(f,'forecast','The Company baseline method.'),w=worker(a.e,a.m.memoir),call=calls(a.e,w);
  assert.equal((await call('read',{memoir:'company',page:'forecast'})).result.status,'delivered');await call('read',{page:a.m.index});
  await call('edit_prepare',{page:a.m.index});const draft=await call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nFor its baseline, open → [[company:forecast]].')});
  assert.ok(!draft.unresolved);const ref=a.e.store.list('foreign-reference').find(r=>r.data.page===target)!;assert.equal(ref.data.page,target);assert.equal(ref.kind,'foreign-reference');
  assert.equal(a.e.store.get(target),undefined);assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
  const review=await call('publication_review',{summary:'A useful Company route',explanation:'The assigned worker read the Company baseline before inviting Finance readers.',sources:[]});
  await call('publication_commit',{token:review.token});
  assert.equal(a.e.store.get(a.m.index)!.data.links[0].target,ref.id);
  assert.equal(a.e.store.list('publication').length,1);
 }finally{await f.close();}
});
async function draftDoor(f:Awaited<ReturnType<typeof fixture>>){
 const a=f.local,target=page(f,'forecast','Company baseline method.'),w=worker(a.e,a.m.memoir),call=calls(a.e,w);
 assert.equal((await call('read',{memoir:'company',page:'forecast'})).result.status,'delivered');await call('read',{page:a.m.index});
 await call('edit_prepare',{page:a.m.index});await call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nFor its baseline, open → [[company:forecast]].')});
 return {target,w,call};
}
const reviewArgs={summary:'A useful route',explanation:'The assigned worker inspected the source before authoring this optional invitation.',sources:[]};
test('retained unavailable identity allows independent local edit; extra occurrence needs current authorization',async()=>{
 const f=await fixture();try{
  const a=f.local,{call,target}=await draftDoor(f),r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
  revokeDelegatedReading(f.source.e,f.grant);
  const w=worker(a.e,a.m.memoir),edit=calls(a.e,w);await edit('read',{page:a.m.index});const before=f.requests();
  await edit('edit_prepare',{page:a.m.index});await edit('draft_write',{page:a.m.index,markdown:markdown('Index',localIntroduction+'\n\nFor its baseline, open → [[company:forecast]].')});
  const next=await edit('publication_review',reviewArgs);await edit('publication_commit',{token:next.token});assert.equal(f.requests(),before);
  const dup=worker(a.e,a.m.memoir),double=calls(a.e,dup);await double('read',{page:a.m.index});
  await double('edit_prepare',{page:a.m.index});await double('draft_write',{page:a.m.index,markdown:markdown('Index',localIntroduction+'\n\nFor its baseline, open → [[company:forecast]].\n\nAnother invitation → [[company:forecast]].')});
  const retained=localPublicationState(f);
  await assert.rejects(()=>double('publication_review',reviewArgs),{code:'remote_read_unavailable'});assert.equal(a.e.store.list('publication').length,2);
  assert.deepEqual(localPublicationState(f),retained,'refusing an added foreign occurrence preserves the published page and exact pending draft');
 }finally{await f.close();}
});
test('a fresh read of changed source does not validate an older publication review',async()=>{
 const f=await fixture();try{
  const {call,target}=await draftDoor(f),r=await call('publication_review',reviewArgs);
  const p=f.source.e.store.get(target)!;p.data.body='Changed Company policy.';p.data.revision=contentRevision(p.data);f.source.e.store.put(p);
  await call('read',{memoir:'company',page:'forecast'});
  const retained=localPublicationState(f);
  await assert.rejects(()=>call('publication_commit',{token:r.token}),{code:'stale_review',message:/Foreign source observations changed/});
  assert.deepEqual(localPublicationState(f),retained,'a stale source observation cannot publish or discard the local draft');
  const fresh=await call('publication_review',reviewArgs);await call('publication_commit',{token:fresh.token});
  assert.equal(f.local.e.store.list('publication').length,1);
 }finally{await f.close();}
});
test('source revocation after review refuses new publication and preserves the local draft',async()=>{
 const f=await fixture();try{
  const {call}=await draftDoor(f),r=await call('publication_review',reviewArgs),retained=localPublicationState(f);revokeDelegatedReading(f.source.e,f.grant);
  await assert.rejects(()=>call('publication_commit',{token:r.token}),{code:'remote_read_unavailable'});
  assert.equal(f.local.e.store.list('publication').length,0);assert.equal(f.local.e.store.list('draft',{state:'active'}).length,1);
  assert.deepEqual(localPublicationState(f),retained,'revocation preserves the exact pending draft and prior published page');
 }finally{await f.close();}
});
test('worker named reads follow current names while stored doors keep identity',async()=>{
 const f=await fixture();try{
  const a=f.local,{call,target}=await draftDoor(f),r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
  const renamed=f.source.e.store.get(target)!;renamed.data.name='renamed';renamed.data.title='Renamed';renamed.data.revision=contentRevision(renamed.data);f.source.e.store.put(renamed);
  const replacement=page(f,'forecast','A DIFFERENT PAGE.');
  const w=worker(a.e,a.m.memoir),follow=calls(a.e,w);await follow('read',{page:a.m.index});
  const opened=await follow('read',{memoir:'company',page:'forecast'});assert.equal(opened.result.page,f.source.e.store.get(replacement)!.data.name);assert.equal(a.e.store.list('foreign-reference').find(r=>r.data.page===target)!.data.page,target);
  renamed.state='retired';f.source.e.store.put(renamed);
  const unavailable=await follow('read',{memoir:'company',page:'forecast'});assert.match(unavailable.result.markdown,/A DIFFERENT PAGE/);
 }finally{await f.close();}
});
test('canonical foreign edges refuse while foreign recommendations keep their observed identity without a fake Page',async()=>{
 const f=await fixture();try{
  const a=f.local,{call,target}=await draftDoor(f);
  const before=localPublicationState(f);
  await assert.rejects(()=>call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nCanonical [[company:forecast]].')}),{code:'foreign_optional_only'});
  assert.deepEqual(localPublicationState(f),before,'a foreign canonical edge cannot replace the valid local draft');
  await call('edit_prepare',{page:a.m.index});const recommended=await call('draft_write',{page:a.m.index,markdown:'---\nrequires: [company:forecast]\n---\n# Index\n\n'+financeIntroduction});
  assert.equal(recommended.status,'draft');
  const draft=a.e.store.list('draft',{state:'active'}).find(d=>d.parent===a.m.index)!;
  const reference=a.e.store.list('foreign-reference').find(r=>r.data.page===target)!;
  assert.deepEqual(draft.data.requires,[reference.id]);assert.deepEqual(draft.data.links,[]);
  assert.deepEqual(reference.data,{memoir:f.source.m.memoir,page:target,name:'forecast',route:'company'});
  assert.equal(a.e.store.get(target),undefined);
  const reviewed=await call('publication_review',reviewArgs);await call('publication_commit',{token:reviewed.token});
  assert.deepEqual(a.e.page(a.m.index).requires,[reference.id]);
  const reader=calls(a.e,worker(a.e,a.m.memoir)),requests=f.requests();
  assert.equal((await reader('read',{page:a.m.index})).status,'delivered');
  assert.equal(f.requests(),requests,'an advisory foreign recommendation does not fetch its target');
 }finally{await f.close();}
});
test('client reads current names with inherited access and destination-account precedence',async()=>{
 const f=await fixture();let server:ReturnType<typeof createMemoryService>|undefined;try{
  const a=f.local,{call,target}=await draftDoor(f),r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
  f.config.issuers[0].routes[0].name='company';server=createMemoryService(a.e,{delegated:f.config});server.listen(0,'127.0.0.1');await once(server,'listening');
  f.config.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const backend=new HttpCommandBackend(f.config.endpoint,a.a.token),text=(r:any)=>r.content.map((c:any)=>c.text).join('\n');
  const inherited=new MemoirClient([{name:'finance',backend}],{now:()=>Math.floor(Date.parse(a.e.now())/1000)});
  const startup=await inherited.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];assert.match(text(startup),/company:forecast/);
  const renamed=f.source.e.store.get(target)!;renamed.data.name='renamed';renamed.data.title='Renamed';renamed.data.revision=contentRevision(renamed.data);f.source.e.store.put(renamed);page(f,'forecast','WRONG REUSED NAME');
  const read=()=>clientRead(inherited,{command:'read',context,arguments:{memoir:'company',page:'forecast'}});
  for(const page of ['forecast','company:forecast','[[forecast]]','[[company:forecast]]']){const current=await clientRead(inherited,{command:'read',context,arguments:{memoir:'company',page}});assert.match(text(current),/WRONG REUSED NAME/);assert.doesNotMatch(text(current),/Company baseline method/);}
  const explicit=new MemoirClient([{name:'finance',backend},{name:'company-account',backend:new HttpCommandBackend(f.sourceConfig.endpoint,f.source.a.token),startup:false}],{now:()=>Math.floor(Date.parse(a.e.now())/1000)});
  const c=/Context ID: (c-[a-z0-9]+)/.exec(text(await explicit.call({command:'startup'})))![1];
  await clientRead(explicit,{command:'read',context:c,arguments:{memoir:'company',page:'forecast'}});
  const direct=await clientRead(explicit,{command:'read',context:c,arguments:{memoir:'company',page:'forecast'}});assert.match(text(direct),/WRONG REUSED NAME/);
  f.source.e.revokeCredential(f.source.a.account);assert.equal((await clientRead(explicit,{command:'read',context:c,arguments:{memoir:'company',page:'forecast'}})).isError,true);
  revokeDelegatedReading(f.source.e,f.grant);const before=f.requests();
  assert.match(text(await clientRead(inherited,{command:'read',context,arguments:{memoir:'finance',page:'index'}})),/Finance specializes/);assert.equal(f.requests(),before);
 }finally{if(server)await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});await f.close();}
});
test('export retains foreign identities and health does not mistake them for broken local pages',async()=>{
 const f=await fixture();try{
  const a=f.local,{call,target}=await draftDoor(f),r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});await call('task_finish',{outcome:'success',completion:'Published the optional route.'});
  const ref=a.e.store.list('foreign-reference').find(r=>r.data.page===target)!,health=editorHealth(a.e.store,a.m.memoir);assert.equal(health.integrityFailureCount,0);assert.ok(health.findings.some(x=>x.code==='foreign_door_unchecked'));
  const snapshot=exportSnapshot(a.e.store,a.m.memoir,()=>true);assert.ok(snapshot.foreignReferences.some(x=>x.id===ref.id));
  const text=JSON.stringify(snapshot);for(const h of f.holders()){assert.ok(!text.includes(h.key.d));assert.ok(!text.includes(h.authorization.token));}
 }finally{await f.close();}
});
test('fixed worker teaching is reused while source recommendations remain advisory',async()=>{
 const f=await fixture();try{
  const a=f.local,target=page(f,'method','Company method.',['sys_purpose']),w=worker(a.e,a.m.memoir),call=calls(a.e,w);
  const purpose=a.e.systemReceipts(w.token).find(p=>p.page==='sys_purpose');assert.ok(purpose);
  const opened=await call('read',{memoir:'company',page:'method'});assert.equal(opened.result.status,'delivered');
  const proxy=f.source.e.store.list('session').find(s=>s.data.delegatedAuthorization)!;
  assert.equal(proxy.data.entry,'sys_purpose');assert.ok(proxy.data.workerTeaching);
  assert.deepEqual(proxy.data.workerTeaching.pages.find((p:any)=>p.page==='sys_purpose'),purpose);
  await call('read',{page:a.m.index});
  await call('edit_prepare',{page:a.m.index});await call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nExplore → [[company:method]].')});
  const r=await call('publication_review',reviewArgs);
  const observations=a.e.store.list('worker-remote-preparation').map(r=>r.data.observation);
  assert.equal(observations.length,1);const observed=observations[0];
  assert.deepEqual(observed.target,{memoir:f.source.m.memoir,page:target});
  assert.deepEqual(observed.pages.map((p:any)=>p.reference.page),[f.source.m.index,target],
    'the editable recommendation does not join the mandatory canonical source path');
  assert.ok(observed.pages.every((p:any)=>p.revision===p.deliveredRevision));
  assert.equal(a.e.store.get(target),undefined);
  await call('publication_commit',{token:r.token});assert.equal(a.e.store.list('publication').length,1);
 }finally{await f.close();}
});
test('current presentation changes stale review while sent revision credit remains valid',async()=>{
 const f=await fixture();try{
  const {call,target}=await draftDoor(f),p=f.source.e.store.get(target)!;
  const old=await call('publication_review',reviewArgs);
  p.data.body='Mechanically changed text under the same semantic revision.';f.source.e.store.put(p);
  await assert.rejects(()=>call('publication_commit',{token:old.token}));
  const r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
  assert.equal(f.source.e.store.list('worker-page-delivery').length,0);
 }finally{await f.close();}
});
test('local candidate mutation during source validation refuses the operation',async()=>{
 const f=await fixture(),original=globalThis.fetch;try{
  const {call}=await draftDoor(f),before=localPublicationState(f);
  let attempted=false,injectionError:unknown,injected:ReturnType<typeof localPublicationState>|undefined,draftResult:any;
  globalThis.fetch=async(input,init)=>{const response=await original(input,init);const body=JSON.parse(String(init?.body));
    if(!attempted&&body.command==='preparation'){
      attempted=true;
      try{
        await call('edit_prepare',{page:f.local.m.index});
        draftResult=await call('draft_write',{page:f.local.m.index,markdown:markdown('Index',localIntroduction+'\n\nFor its baseline, open → [[company:forecast]].')});
        injected=localPublicationState(f);
      }catch(error){injectionError=error;throw error;}
    }
    return response;};
  const refusal=await call('publication_review',reviewArgs).then(()=>undefined,(error:unknown)=>error);
  // A fixture exception inside fetch is otherwise normalized as a transport failure.
  if(injectionError)throw injectionError;
  assert.ok(injected,'the native draft mutation completed during source validation');assert.equal(draftResult.status,'draft');
  assert.notEqual(injected.drafts[0].data.revision,before.drafts[0].data.revision);
  assert.ok(refusal instanceof MemoirError);assert.equal(refusal.code,'stale_foreign_validation');
  assert.equal(f.local.e.store.list('review').length,0);
  assert.deepEqual(injected.page,before.page);assert.deepEqual(injected.publications,before.publications);
  assert.deepEqual(localPublicationState(f),injected,'refusal preserves the exact successful mutation without publishing it');
  globalThis.fetch=original;
  const fresh=await call('publication_review',reviewArgs),candidate=f.local.e.store.list('review',{state:'active'})[0].data.candidate[0];
  assert.deepEqual(candidate,injected.drafts[0].data);
  assert.equal(await inspectedPage(call,fresh.token,'index'),(await call('draft_read',{page:f.local.m.index})).markdown);
  await call('publication_commit',{token:fresh.token});
  assert.deepEqual(f.local.e.page(f.local.m.index),candidate);
  assert.equal(f.local.e.store.list('publication').length,1);assert.equal(f.local.e.store.list('draft',{state:'active'}).length,0);
 }finally{globalThis.fetch=original;await f.close();}
});
test('pending old source output is recovered before fresh publication validation',async()=>{
 const f=await fixture();try{
  const {call,w}=await draftDoor(f),other=page(f,'other','OLD RETAINED SOURCE RESULT');let reject=true;
  assert.equal((await call('read',{memoir:'company',page:'index'})).result.status,'delivered');
  const interrupted=calls(f.local.e,w,()=>{if(reject)throw new MemoirError('delivery_too_large','fixture admission refused');});
  await assert.rejects(()=>interrupted('read',{memoir:'company',page:'other'}),/fixture admission refused/);reject=false;
  const recovered=await call('publication_review',reviewArgs);assert.equal(recovered.result.page,f.source.e.store.get(other)!.data.name);assert.match(recovered.recovered,/did not run/);assert.equal(recovered.token,undefined);assert.equal(f.local.e.store.list('review').length,0);
  const r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
 }finally{await f.close();}
});
test('retired source guidance and private editor memory are unavailable through a foreign route',async()=>{
 const f=await fixture();try{
  const w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w),editor=f.source.m.editor;
  const privateIndex=f.source.e.memoir(editor).data.index,secret=f.source.e.store.get(privateIndex)!;
  secret.data.title='Private editor title canary';secret.data.body='PRIVATE EDITOR BODY CANARY';secret.data.revision=contentRevision(secret.data);f.source.e.store.put(secret);
  const opened=await call('read',{memoir:'company',page:'workshop-report-guidance:index'});assert.equal(opened.result.error,'unavailable');assert.equal(f.local.e.store.list('foreign-reference').length,0);
  assert.equal((await call('read',{memoir:'company',page:'index'})).result.status,'delivered');
  const references=f.local.e.store.list('foreign-reference'),observations=f.local.e.store.list('foreign-observed'),requests=f.requests();
  const hidden=await call('read',{memoir:'company',page:f.source.e.memoirLabel(f.source.m.memoir,editor)+':index'});assert.equal(hidden.result.error,'unavailable');
  const missing=await call('read',{memoir:'company',page:'unknown-editor-memory:index'});
  assert.deepEqual(hidden,missing,'a real private scope and an unknown scope have the same complete refusal');
  assert.equal(f.requests(),requests+2,'both named lookups reach the signed source route');
  for(const value of [secret.data.title,secret.data.body,privateIndex,editor])assert.ok(!JSON.stringify([hidden,missing]).includes(value));
  assert.deepEqual(f.local.e.store.list('foreign-reference'),references);assert.deepEqual(f.local.e.store.list('foreign-observed'),observations);
  assert.deepEqual(f.source.e.store.get(privateIndex),secret);
  for(const e of [f.local.e,f.source.e])assert.equal(e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(privateIndex)!.n,0);
  assert.equal(f.source.e.store.list('task').length,0);
 }finally{await f.close();}
});

// Same-Store cohost grant/export workflow retired with that operating model.
test('regression: retained foreign route survives local memoir retitle collision',async()=>{
 const f=await fixture();try {
  const a=f.local,target=page(f,'forecast','Company method.'),w=worker(a.e,a.m.memoir),call=calls(a.e,w);
  await call('read',{memoir:'company',page:'forecast'});await call('read',{page:a.m.index});
  await call('edit_prepare',{page:a.m.index});await call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nOpen → [[company:forecast]].')});
  const review=await call('publication_review',{summary:'Door',explanation:'Source method opened.',sources:[]});await call('publication_commit',{token:review.token});
  const home=a.e.store.get(a.m.memoir)!;home.data.name='Company';a.e.store.put(home);
  const next=worker(a.e,a.m.memoir),nextcall=calls(a.e,next);
  const local=await nextcall('read',{page:a.m.index});assert.equal(local.status,'delivered');
  const opened=await nextcall('read',{memoir:'company',page:'forecast'});assert.equal(opened.result.page,f.source.e.store.get(target)!.data.name);
 }finally{await f.close();}
});

// Same-Store cohost grant/export workflow retired with that operating model.
test('regression: historical foreign door supplies memoir discovery without sticky page lookup',async()=>{
 const f=await fixture();let server:ReturnType<typeof createMemoryService>|undefined;try {
  const a=f.local,target=page(f,'forecast','ORIGINAL HISTORY TARGET.'),w=worker(a.e,a.m.memoir),call=calls(a.e,w),reviewArgs={summary:'Door',explanation:'Source method opened.',sources:[]};
  await call('read',{memoir:'company',page:'forecast'});await call('read',{page:a.m.index});
  await call('edit_prepare',{page:a.m.index});await call('draft_write',{page:a.m.index,markdown:markdown('Index',financeIntroduction+'\n\nOpen → [[company:forecast]].')});
  const review=await call('publication_review',reviewArgs);await call('publication_commit',{token:review.token});
  const snapshot=a.e.store.list('revision',{parent:a.m.index}).find(r=>r.data.page.links.length)!.id;
  const next=worker(a.e,a.m.memoir),nextcall=calls(a.e,next);await nextcall('read',{page:a.m.index});
  await nextcall('edit_prepare',{page:a.m.index});await nextcall('draft_write',{page:a.m.index,markdown:markdown('Index','Finance now maintains its own local forecast, with assumptions and procedures chosen for the questions its readers need to answer. Its earlier invitation to the company baseline remains in the history of this page, where readers can investigate how the work was described at that time. Historical context explains the origin of the local account without making that earlier source the authority for every later estimate. The current page concerns Finance’s own work. A reader consulting an old invitation must still distinguish the page that was originally referenced from a different page that later uses its name.')});const r=await nextcall('publication_review',reviewArgs);await nextcall('publication_commit',{token:r.token});
  const original=f.source.e.store.get(target)!;original.data.name='renamed';original.data.title='Renamed';original.data.revision=contentRevision(original.data);f.source.e.store.put(original);page(f,'forecast','WRONG REUSED HISTORY NAME.');
  f.config.issuers[0].routes[0].name='corp';server=createMemoryService(a.e,{delegated:f.config});server.listen(0,'127.0.0.1');await once(server,'listening');f.config.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  const client=new MemoirClient([{name:'finance',backend:new HttpCommandBackend(f.config.endpoint,a.a.token)}],{now:()=>Math.floor(Date.parse(a.e.now())/1000)}),text=(r:any)=>r.content.map((c:any)=>c.text).join('\n');
  const startup=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];assert.doesNotMatch(text(startup),/company:forecast/);
  const beforeHistory=f.requests(),unknown=await client.call({command:'read',context,arguments:{memoir:'company',page:'forecast'}});
  assert.equal(unknown.isError,true);assert.match(text(unknown),/memoir_required/);
  assert.equal(f.requests(),beforeHistory,'startup advertises corp, so company cannot reach the source before its historical door is read');
  const historical=await client.call({command:'history_read',context,arguments:{memoir:'finance',page:'index',snapshot}});assert.match(text(historical),/company:forecast/);
  const followed=await clientRead(client,{command:'read',context,arguments:{memoir:'company',page:'forecast'}});
  assert.match(text(followed),/WRONG REUSED HISTORY NAME/);assert.doesNotMatch(text(followed),/ORIGINAL HISTORY TARGET/);
 }finally{if(server)await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});await f.close();}
});
test('publication validation has one aggregate deadline across foreign targets',async t=>{
 const f=await fixture(),original=globalThis.fetch;try{
  const {call,target}=await draftDoor(f),second=page(f,'second','A second source page.');await call('read',{memoir:'company',page:'second'});
  await call('edit_prepare',{page:f.local.m.index});await call('draft_write',{page:f.local.m.index,markdown:markdown('Index',localIntroduction+'\n\nFor the shared baseline, open → [[company:forecast]]. For the additional source account, open → [[company:second]].')});
  const retained=localPublicationState(f),priorPreparations=new Set(f.local.e.store.list('worker-remote-preparation').map(r=>r.id));
  const started=Math.ceil(performance.now()),checks:{page:string;requestId:string;elapsed:number}[]=[];let now=started;t.mock.method(performance,'now',()=>now);
  globalThis.fetch=async(input,init)=>{const response=await original(input,init),body=JSON.parse(String(init?.body));
    if(body.command==='preparation'){now+=3000;checks.push({page:body.pageIdentity.page,requestId:body.requestId,elapsed:now-started});}return response;};
  await assert.rejects(()=>call('publication_review',reviewArgs),{code:'remote_read_unavailable'});
  assert.deepEqual(checks.map(c=>({page:c.page,elapsed:c.elapsed})),[{page:target,elapsed:3000},{page:second,elapsed:6000}]);
  assert.notEqual(checks[0].requestId,checks[1].requestId);assert.equal(f.local.e.store.list('review').length,0);
  assert.deepEqual(localPublicationState(f),retained,'the aggregate timeout cannot publish or discard the candidate');
  const admitted=f.local.e.store.list('worker-remote-preparation').filter(r=>!priorPreparations.has(r.id));
  assert.deepEqual(admitted.map(r=>r.data.observation.target.page),[target]);
  const pending=f.local.e.store.list('worker-remote').filter(r=>r.data.pending);
  assert.equal(pending.length,1);assert.equal(pending[0].data.pending.pageIdentity.page,second);assert.equal(pending[0].data.pending.requestId,checks[1].requestId);
  globalThis.fetch=original;t.mock.restoreAll();
  const recovered=await call('publication_review',reviewArgs);
  assert.match(recovered.recovered,/newly requested operation did not run/);assert.equal(recovered.token,undefined);
  const recoveredPreparation=f.local.e.store.get(`${pending[0].id}:preparation:${checks[1].requestId}`);
  assert.ok(recoveredPreparation);assert.equal(recoveredPreparation.data.observation.target.page,second);
  assert.equal(f.local.e.store.list('worker-remote').filter(r=>r.data.pending).length,0);assert.equal(f.local.e.store.list('review').length,0);
  assert.deepEqual(localPublicationState(f),retained,'recovering the old source response is not a publication review');
  const fresh=await call('publication_review',reviewArgs),candidate=f.local.e.store.list('review',{state:'active'})[0].data.candidate[0];
  assert.deepEqual(candidate,retained.drafts[0].data);
  assert.equal(await inspectedPage(call,fresh.token,'index'),(await call('draft_read',{page:f.local.m.index})).markdown);
  await call('publication_commit',{token:fresh.token});
  assert.deepEqual(f.local.e.page(f.local.m.index),candidate);
  assert.equal(f.local.e.store.list('publication').length,1);assert.equal(f.local.e.store.list('draft',{state:'active'}).length,0);
 }finally{globalThis.fetch=original;t.mock.restoreAll();await f.close();}
});

// Same-Store cohost grant/export workflow retired with that operating model.
test('worker displayed identity cannot override explicit route or choose among multiple own routes',async()=>{
 const f=await fixture();try{
  const {call}=await draftDoor(f),r=await call('publication_review',reviewArgs);await call('publication_commit',{token:r.token});
  f.routes[0].name='corp';const w=worker(f.local.e,f.local.m.memoir),follow=calls(f.local.e,w);
  await follow('read',{page:f.local.m.index});const before=f.requests();
  f.routes.push({...f.routes[0],name:'company',target:'different-memoir'});
  await assert.rejects(()=>follow('read',{memoir:'company',page:'forecast'}),{code:'remote_read_configuration'});assert.equal(f.requests(),before);
  f.routes.pop();f.routes.push({...f.routes[0],name:'alternate'});
  await assert.rejects(()=>follow('read',{memoir:'company',page:'forecast'}),{code:'foreign_door_unavailable'});assert.equal(f.requests(),before);
  assert.equal((await follow('read',{page:f.local.m.index})).status,'delivered');assert.ok(await follow('draft_list',{}));
 }finally{await f.close();}
});

test('retained raw alias uses canonical source observations and fingerprints actual alias metadata',async()=>{
 const f=await fixture(),originalFetch=globalThis.fetch;try{
  const a=f.local,{call,target}=await draftDoor(f),review=await call('publication_review',reviewArgs);await call('publication_commit',{token:review.token});await call('task_finish',{outcome:'success',completion:'Published the route.'});
  a.e.store.put(row('foreign-door-alias',foreignDoorAliasId(a.m.memoir,target),a.m.memoir,{binding:target,memoir:f.source.m.memoir,page:target,name:'forecast',route:'company'},'','','retained'));
  const p=a.e.store.get(a.m.index)!;p.data.links=[{target,door:true}];p.data.body=`Finance local method.\n\nOpen → [[${target}]].`;p.data.revision=contentRevision(p.data);a.e.store.put(p);a.e.store.put(row('revision','legacy-alias-fixture',a.m.memoir,{page:p.data,reason:'fixture'},'',p.id));
  // Explicit retained-metadata fixture inside an admitted unit, no import runtime.
  const e=a.e;
  const w=worker(e,a.m.memoir),follow=calls(e,w);await follow('read',{page:a.m.index});
  const opened=await follow('read',{memoir:'company',page:'forecast'});assert.equal(opened.result.page,f.source.e.store.get(target)!.data.name);
  await follow('edit_prepare',{page:a.m.index});await follow('draft_write',{page:a.m.index,markdown:markdown('Index',localIntroduction+'\n\nOpen → [[company:forecast]].')});
  assert.deepEqual(e.foreignPlan(w.token).references,[target]);
  const first=await follow('publication_review',reviewArgs);assert.ok(first.token,'Canonical preparation observation must validate the raw binding');
  const before=localPublicationState(f);
  let changed=false;globalThis.fetch=async(input,init)=>{const response=await originalFetch(input,init);if(!changed&&JSON.parse(String(init?.body)).command==='preparation'){changed=true;const alias=e.store.list('foreign-door-alias')[0];alias.data.name='changed-label';e.store.put(alias);}return response;};
  await assert.rejects(()=>follow('publication_commit',{token:first.token}),{code:'stale_foreign_validation'});assert.equal(e.store.list('publication').length,1);
  assert.ok(changed,'the source validation reached the alias mutation');
  assert.deepEqual(localPublicationState(f),before,'changed alias metadata cannot publish or discard the local draft');
 }finally{globalThis.fetch=originalFetch;await f.close();}
});

test('retained raw legacy doors retain identity without reserving source page names',async()=>{
 const f=await fixture();try{
  const a=f.local, source=f.source,imported=a.e,out={directory:f.dir},connection={credential:a.a.token};
  imported.store.put(row('foreign-door-alias',foreignDoorAliasId(a.m.memoir,source.m.index),a.m.memoir,{binding:source.m.index,memoir:source.m.memoir,page:source.m.index,name:'index',route:'company'},'','','retained'));
  const original=imported.store.get(a.m.index)!;original.data.body='Local knowledge.\n\nOpen → [[company:index]].';original.data.links=[{target:source.m.index,door:true}];original.data.revision=contentRevision(original.data);imported.store.put(original);
  const bridge=new MemoryBridge(imported,connection.credential);
  bridge.call('startup',{},'outside',id());
  const outside=bridge.hostReadPage('outside',a.m.index);assert.equal(outside.status,'delivered');assert.ok('doorBindings' in outside&&outside.doorBindings&&typeof outside.markdown==='string');
  assert.match(outside.markdown,/company:index/);
  const service=createMemoryService(imported);service.listen(0,'127.0.0.1');await once(service,'listening');
  try{const endpoint=`http://127.0.0.1:${(service.address() as any).port}/v1/commands`,client=new MemoirClient([{name:'finance',backend:new HttpCommandBackend(endpoint,connection.credential)}]);const started=await client.call({command:'startup'});assert.equal(started.isError,undefined);assert.doesNotMatch(JSON.stringify(started),/invalid_backend_response|Startup partially complete/);}
  finally{await new Promise<void>(resolve=>{service.close(()=>resolve());service.closeAllConnections();});}
  assert.equal(outside.doorBindings[0].spelling,'company:index');
  imported.remoteReads=new RemoteWorkerReads(imported,()=>f.routes,{privateStateRoot:out.directory,configuration:()=>f.config});
  const oldSource=source.e.store.get(source.m.index)!;oldSource.data.name='renamed';oldSource.data.title='Renamed';oldSource.data.revision=contentRevision(oldSource.data);source.e.store.put(oldSource);
  const replacement=page(f,'index','New replacement source page.');
  const w=worker(imported,a.m.memoir),call=calls(imported,w);
  const read=await call('read',{memoir:'company',page:f.source.e.store.get(replacement)!.data.name});assert.equal(read.result.page,f.source.e.store.get(replacement)!.data.name);
  await call('task_finish',{outcome:'success',completion:'Inspected replacement.'});
  const canonical=imported.store.list('foreign-reference').find(r=>r.data.page===replacement)!,alias=imported.store.list('foreign-door-alias')[0];
  assert.equal(canonical.data.name,alias.data.name,'Current page labels are not reserved aliases');
  const active=worker(imported,a.m.memoir),edit=calls(imported,active);await edit('read',{page:a.m.index});
  assert.equal((await edit('read',{memoir:'company',page:'index'})).result.page,'index');
  await edit('read',{memoir:'company',page:'renamed'});
  await edit('edit_prepare',{page:a.m.index});await edit('draft_write',{page:a.m.index,markdown:markdown('Index',localIntroduction+'\n\nOpen → [[company:renamed]].')});
  assert.deepEqual(imported.foreignPlan(active.token).references,[source.m.index]);
  const before=localPublicationState(f),fetchBefore=globalThis.fetch;let injected=false;
  try{globalThis.fetch=async(input,init)=>{const response=await fetchBefore(input,init);if(!injected&&JSON.parse(String(init?.body)).command==='preparation'){injected=true;const changed=structuredClone(alias);changed.data.name='renamed-alias';imported!.store.put(changed);}return response;};
   await assert.rejects(()=>edit('publication_review',{summary:'Local',explanation:'Local prose',sources:[]}),{code:'stale_foreign_validation'});assert.ok(injected);
   assert.deepEqual(localPublicationState(f),before,'alias mutation during review preserves the local page and pending draft');
  }finally{globalThis.fetch=fetchBefore;imported.store.put(alias);}
  const review=await edit('publication_review',{summary:'Local',explanation:'Local prose',sources:[]});
  revokeDelegatedReading(source.e,f.grant);
  await assert.rejects(()=>edit('publication_commit',{token:review.token}),{code:'remote_read_unavailable'});
  assert.deepEqual(localPublicationState(f),before,'revoked source access cannot publish or discard the local draft');
 }finally{await f.close();}
});

for(const sameTarget of [false,true])test(`retained reservation enforces reserved remote name (same target: ${sameTarget})`,async()=>{
 const f=await fixture();try{
  const a=f.local,former={memoir:sameTarget?f.source.m.memoir:'m_retained_former_company'},imported=a.e,out={directory:f.dir};
  imported.store.put(row('reading-reservation',routeReservationId(a.m.memoir,'company'),a.m.memoir,{name:'company',target:former.memoir},'','','retained'));
  assert.equal(imported.store.list('foreign-door-alias').length,0);assert.equal(imported.store.list('reading-reservation')[0].data.target,former.memoir);
  imported.remoteReads=new RemoteWorkerReads(imported,()=>f.routes,{privateStateRoot:out.directory,configuration:()=>f.config});
  f.config.issuers[0].routes[0].name='company';const connection={credential:a.a.token},service=createMemoryService(imported,{delegated:f.config});service.listen(0,'127.0.0.1');await once(service,'listening');
  const beforeClient=f.requests(),beforeIssued=f.issues();
  try{const endpoint=`http://127.0.0.1:${(service.address() as any).port}/v1/commands`;f.config.endpoint=endpoint;
    const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n'),client=new MemoirClient([{name:'finance',backend:new HttpCommandBackend(endpoint,connection.credential)}],{now:()=>Math.floor(Date.parse(f.source.e.now())/1000)});
    const started=await client.call({command:'startup'}),context=/Context ID: (c-[a-z0-9]+)/.exec(text(started))![1];
    const opened=await clientRead(client,{command:'read',context,arguments:{memoir:'company',page:'index'}});
    if(sameTarget){assert.equal(opened.isError,undefined);assert.doesNotMatch(text(started),/invalid_backend_response|Startup partially complete/);}
    else{assert.equal(opened.isError,true);assert.equal(f.requests(),beforeClient);assert.equal(f.issues(),beforeIssued);
      f.config.issuers[0].routes[0].name='new-company';const fresh=new MemoirClient([{name:'finance',backend:new HttpCommandBackend(endpoint,connection.credential)}],{now:()=>Math.floor(Date.parse(f.source.e.now())/1000)});
      const next=await fresh.call({command:'startup'}),freshContext=/Context ID: (c-[a-z0-9]+)/.exec(text(next))![1];assert.doesNotMatch(text(next),/invalid_backend_response|Startup partially complete/);assert.equal((await fresh.call({command:'read',context:freshContext,arguments:{memoir:'new-company',page:'index'}})).isError,undefined);}
  }finally{await new Promise<void>(resolve=>{service.close(()=>resolve());service.closeAllConnections();});}
  const w=worker(imported,a.m.memoir),before=f.requests(),issued=f.issues();
  if(!sameTarget){assert.throws(()=>calls(imported!,w),{code:'remote_read_configuration'});assert.equal(f.requests(),before);assert.equal(f.issues(),issued);assert.equal(imported.store.list('foreign-reference').length,0);f.routes[0].name='new-company';}
  const call=calls(imported,w);assert.equal((await call('read',{memoir:f.routes[0].name,page:'index'})).result.page,'index');assert.ok(f.requests()>before);
  await call('task_finish',{outcome:'success',completion:'Checked source configuration.'});
 }finally{await f.close();}
});


test('namesake reading cannot validate the original stored foreign publication target',async()=>{
 const f=await fixture();try{
  const {call,target,w}=await draftDoor(f),original=f.source.e.store.get(target)!;
  original.data.name='delivery';original.data.title='Delivery';original.data.revision=contentRevision(original.data);f.source.e.store.put(original);
  const replacement=page(f,'forecast','Distinct current forecast.');
  for(const name of ['forecast','company:forecast','[[forecast]]','[[company:forecast]]']){
    const read=await call('read',{memoir:'company',page:name});assert.match(read.result.markdown,/Distinct current forecast/);
  }
  const stored=f.local.e.store.list('draft',{actor:w.session,state:'active'})[0];
  assert.equal(f.local.e.store.get(stored.data.links[0].target)!.data.page,target);
  const beforeReview=localPublicationState(f);
  await assert.rejects(()=>call('publication_review',reviewArgs),{code:'foreign_source_changed'});
  assert.deepEqual(localPublicationState(f),beforeReview);
  const observation=f.local.e.store.list('worker-remote-preparation').at(-1)!.data.observation;
  assert.deepEqual(observation.target,{memoir:f.source.m.memoir,page:target},'validation still checks the original page, not its namesake');
  await call('read',{memoir:'company',page:'delivery'});
  const review=await call('publication_review',reviewArgs);
  assert.match(await inspectedPage(call,review.token,'index'),/company:delivery/);
  await call('publication_commit',{token:review.token});
  const before=f.requests(),shown=await call('read',{page:f.local.m.index});
  assert.match(shown.markdown,/company:delivery/);assert.equal(f.requests(),before);
  assert.equal(f.local.e.store.get(f.local.e.store.get(f.local.m.index)!.data.links[0].target)!.data.page,target);
  const next=worker(f.local.e,f.local.m.memoir),create=calls(f.local.e,next);await create('read',{memoir:'company',page:'forecast'});
  await create('read',{page:f.local.m.index});await create('edit_prepare',{page:f.local.m.index});const fresh=await create('draft_write',{page:null,markdown:markdown('New forecast invitation','The current forecast is a separate company account from the baseline previously consulted by Finance. Reusing a familiar page name does not establish that the new account continues the earlier method or makes the same assumptions. A reader choosing between them needs to distinguish the current forecast from the earlier baseline now called Delivery. This page introduces the current forecast for new investigations, while the Finance index retains its invitation to the earlier account. The invitation below provides that distinct route without asserting that either company account has superseded the other.\n\nOpen → [[company:forecast]].')});
  assert.ok(fresh);const added=f.local.e.store.list('draft',{actor:next.session,state:'active'}).find(r=>r.data.name==='new-forecast-invitation')!;
  assert.equal(f.local.e.store.get(added.data.links[0].target)!.data.page,replacement);
  await create('draft_write',{page:f.local.m.index,markdown:markdown('Index',financeIntroduction+'\n\nFor its baseline, open → [[company:delivery]].\n\nFor the distinct current forecast, open [[new-forecast-invitation]].')});
  await create('edit_prepare',{page:f.local.m.index});await create('edit_prepare',{page:'new-forecast-invitation'});
  const newReview=await create('publication_review',reviewArgs);
  for(const p of newReview.candidate.filter((p:any)=>p.inspectionRequired))await inspectedPage(create,newReview.token,p.openAs??p.page);
  await create('publication_commit',{token:newReview.token});
  const published=f.local.e.page(added.parent),index=f.local.e.page(f.local.m.index);
  assert.equal(published.parent,index.id);
  assert.equal(f.local.e.store.get(published.links[0].target)!.data.page,replacement);
  assert.equal(f.local.e.store.get(index.links.find(l=>l.door)!.target)!.data.page,target);
  assert.equal(f.local.e.store.list('publication').length,2);
  assert.equal(f.local.e.store.list('draft',{actor:next.session,state:'active'}).length,0);
 }finally{await f.close();}
});


for(const cause of ['retired','retired-preparation'])test(`old ${cause} target cannot block current named remote reading`,async()=>{
 const f=await fixture();try{
  const pre={index:page(f,'other-preparation','Optional local source context.')};
  const target=page(f,'shipping','OLD',[pre.index]),w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);
  await call('read',{memoir:'company',page:'shipping'});
  const old=f.source.e.store.get(target)!;
  if(cause==='retired')old.state='retired';else{old.data.name='delivery';old.data.title='Delivery';old.data.revision=contentRevision(old.data);}
  f.source.e.store.put(old);page(f,'shipping','NEW LIVE NAMESAKE');
  if(cause==='retired-preparation'){const p=f.source.e.store.get(pre.index)!;p.state='retired';f.source.e.store.put(p);}
  for(const name of ['shipping','company:shipping','[[shipping]]','[[company:shipping]]'])
    assert.match((await call('read',{memoir:'company',page:name})).result.markdown,/NEW LIVE NAMESAKE/);
 }finally{await f.close();}
});


test('old unavailable remote preparation does not gate system teaching; retired guidance remains unavailable',async()=>{
 const f=await fixture();try{
  const pre={index:page(f,'other-preparation','Optional local source context.')};
  page(f,'shipping','OLD',[pre.index]);const w=worker(f.local.e,f.local.m.memoir),call=calls(f.local.e,w);
  await call('read',{memoir:'company',page:'shipping'});
  const p=f.source.e.store.get(pre.index)!;p.state='retired';f.source.e.store.put(p);
  assert.equal((await call('read',{memoir:'company',page:'system:reading'})).result.status,'delivered');
  assert.equal((await call('read',{memoir:'company',page:'company-writing-guidance:index'})).result.error,'unavailable');
  assert.equal((await call('read',{memoir:'company',page:'other-preparation:index'})).result.error,'unavailable');
 }finally{await f.close();}
});
