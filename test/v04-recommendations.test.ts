import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK} from 'jose';
import {mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads} from '../src/remote-worker-client.ts';
import {workerTools} from '../src/runner.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import {editorHealth} from '../src/editor-inspection.ts';
import {worker,markdown as pageMarkdown} from './helpers.ts';
import {contentRevision} from '../src/pages.ts';
const key=()=>crypto.randomUUID();
const localContext='Alpha keeps the workshop’s local calibration decisions separate from the methods maintained by its collaborators. A reader can use the local account without opening every related source, then choose additional context when a particular question makes that useful. The explanation records why a comparison matters while leaving the other workshop responsible for its own method. This separation helps volunteers distinguish a local observation from a borrowed procedure and keeps the account understandable when the collaborator is unavailable or its reading permission changes.';
const sourceContext='Beta maintains a cobalt calibration method for volunteers comparing measurements across pottery sessions. Its record explains the conditions under which an observation was made and distinguishes those conditions from a conclusion about the material. Collaborating workshops can consult the method to interpret their own observations, but their local accounts remain independently maintained. Reading this explanation supplies context for a comparison; it does not certify a measurement taken elsewhere or give another workshop authority to change Beta’s retained account.';
function markdown(title:string,body:string,requires:string[]=[]){return pageMarkdown(title,localContext+'\n\n'+body,requires);}
const reviewArgs={summary:'Useful advisory context',explanation:'The writer opened the source before recommending its context.',sources:[]};
async function fixture(){
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-v04-recommendations-')));
 const a=createUnitEngine(join(dir,'alpha'),'Alpha',key()),b=createUnitEngine(join(dir,'beta'),'Beta',key());
 const owner=a.engine.createCredential(a.unit.memoir,'Fictional owner','owner');b.engine.createCredential(b.unit.memoir,'Fictional owner','owner');
 a.engine.fund(a.unit.memoir,100000,key());b.engine.fund(b.unit.memoir,100000,key());
 const issuerKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
 const grant=grantDelegatedReading(b.engine,b.unit.memoir,a.unit.memoir,'alpha-key',publicSigningKey(issuerKey));
 const sourceConfig:DelegatedConfiguration={endpoint:'',issuers:[]};
 const source=createMemoryService(b.engine,{delegated:sourceConfig});source.listen(0,'127.0.0.1');await once(source,'listening');
 sourceConfig.endpoint=`http://127.0.0.1:${(source.address() as any).port}/v1/commands`;
 const config:DelegatedConfiguration={endpoint:'https://unused-alpha.invalid/v1/commands',issuers:[{memoir:a.unit.memoir,kid:'alpha-key',privateJwk:issuerKey,routes:[{target:b.unit.memoir,endpoint:sourceConfig.endpoint,grant,name:'beta'}]}]};
 a.engine.remoteReads=new RemoteWorkerReads(a.engine,()=>[{from:a.unit.memoir,name:'beta',target:b.unit.memoir,endpoint:sourceConfig.endpoint,grant}],{privateStateRoot:dir,configuration:()=>config});
 let requests=0;source.on('request',()=>requests++);
 const local=createMemoryService(a.engine,{delegated:config});local.listen(0,'127.0.0.1');await once(local,'listening');
 const endpoint=`http://127.0.0.1:${(local.address() as any).port}/v1/commands`;
 config.endpoint=endpoint;
 const start=(engine=a.engine,memoir=a.unit.memoir)=>{
  const w=worker(engine,memoir),all=workerTools(engine,w.token,'report');
  const call=async(name:string,args:any)=>{const tool=all.find(t=>t.name===name)!;const prepared=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key(),prepared as any) as any).content[0].text);};
  return {w,call};
 };
 const close=async()=>{for(const server of [local,source])await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});a.engine.close();b.engine.close();rmSync(dir,{recursive:true,force:true});};
 try{
 const sourceWriter=start(b.engine,b.unit.memoir);await sourceWriter.call('read',{page:'index'});await sourceWriter.call('edit_prepare',{page:'index'});
 await sourceWriter.call('draft_write',{page:'index',markdown:pageMarkdown('Index',sourceContext+'\n\nBeta retains the fictional cobalt calibration method.')});await publish(sourceWriter.call);
 return {a,b,owner,endpoint,grant,start,requests:()=>requests,close};
 }catch(error){await close();throw error;}
}
async function draft(f:Awaited<ReturnType<typeof fixture>>,body='Alpha retains its own useful context.',requires=['beta:index']){
 const actor=f.start();await actor.call('read',{memoir:'beta',page:'index'});await actor.call('read',{page:'index'});await actor.call('edit_prepare',{page:'index'});
 await actor.call('draft_write',{page:'index',markdown:markdown('Index',body,requires)});return actor;
}
async function publish(call:ReturnType<Awaited<ReturnType<typeof fixture>>['start']>['call']){const r=await call('publication_review',reviewArgs);assert.ok(r.token,JSON.stringify(r));await call('publication_commit',{token:r.token});return r;}

test('recommendation-only real worker publication is visible to a fresh HTTP client, discoverable and exportable',async()=>{
 const f=await fixture();try{
  const {call}=await draft(f);await publish(call);
  const p=f.a.engine.page(f.a.unit.ordinary.root),ref=f.a.engine.store.list('foreign-reference')[0];
  assert.equal(p.body,localContext+'\n\nAlpha retains its own useful context.');
  assert.deepEqual(p.requires,[ref.id]);assert.deepEqual(p.links,[]);assert.equal(f.a.engine.store.get(f.b.unit.ordinary.root),undefined);
  assert.equal(f.a.engine.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(f.b.unit.ordinary.root)!.n,0);
  const before=f.requests();const client=new MemoirClient([{name:'alpha',backend:new HttpCommandBackend(f.endpoint,f.owner.token)}]);
  const result=await client.call({command:'startup'});const text=result.content.map((c:any)=>c.text??'').join('\n');
  assert.match(text,/Recommended context \(optional\): → \[\[beta:index\]\]/);assert.doesNotMatch(text,/foreign:[a-f0-9]+/);assert.equal(f.requests(),before,'reading A never follows its recommendation');
  const fresh=f.start(),read=await fresh.call('read',{page:'index'});assert.match(read.markdown,/requires:\n  - beta:index/);
  assert.equal(f.a.engine.foreignMemoir(fresh.w.token,'beta'),f.b.unit.memoir);assert.equal(f.a.engine.localForeignDoor(fresh.w.token,'beta',f.b.unit.memoir),true);
  const raw=f.a.engine.read(fresh.w.token,f.a.unit.ordinary.root);assert.ok('doorBindings' in raw);assert.deepEqual(raw.doorBindings,[{spelling:'beta:index',memoir:f.b.unit.memoir,page:f.b.unit.ordinary.root}]);
  const followed=await fresh.call('read',{memoir:'beta',page:'index'});assert.match(followed.result.markdown,/cobalt calibration/);
  const context=/Context ID: (c-[a-z0-9]+)/.exec(text)![1];
  const externalFollow=await client.call({command:'read',context,arguments:{memoir:'beta',page:'index'}});
  assert.equal(externalFollow.isError,undefined,JSON.stringify(externalFollow));assert.match(externalFollow.content.map((c:any)=>c.text??'').join('\n'),/cobalt calibration/);
  client.close();
  const health=editorHealth(f.a.engine.store,f.a.unit.memoir);assert.equal(health.integrityFailureCount,0);assert.ok(health.findings.some(x=>x.code==='foreign_recommendation_unchecked'));
  const snapshot=exportSnapshot(f.a.engine.store,f.a.unit.memoir,()=>true);assert.equal(snapshot.additionalReading,'advisory');assert.ok(snapshot.foreignReferences.some(x=>x.id===ref.id));
  assert.deepEqual(snapshot.pages[0].requires,[ref.id]);
  assert.equal(snapshot.pages[0].body,p.body);
 }finally{await f.close();}
});
test('foreign recommendation revalidates source freshness and revocation at commit',async()=>{
 const f=await fixture();try{
  const {call}=await draft(f),r=await call('publication_review',reviewArgs);
  const source=f.b.engine.store.get(f.b.unit.ordinary.root)!;source.data.body+=' Newly qualified context.';source.data.revision=contentRevision(source.data);f.b.engine.store.put(source);
  await call('read',{memoir:'beta',page:'index'});
  const held=f.a.engine.store.list('draft',{state:'active'}),original=f.a.engine.page(f.a.unit.ordinary.root);
  await assert.rejects(()=>call('publication_commit',{token:r.token}),/Foreign source observations changed/);
  assert.deepEqual(f.a.engine.store.list('draft',{state:'active'}),held);assert.deepEqual(f.a.engine.page(f.a.unit.ordinary.root),original);assert.equal(f.a.engine.store.list('publication').length,0);
  const next=await call('publication_review',reviewArgs);revokeDelegatedReading(f.b.engine,f.grant);
  await assert.rejects(()=>call('publication_commit',{token:next.token}),{code:'remote_read_unavailable'});
  assert.deepEqual(f.a.engine.store.list('draft',{state:'active'}),held);assert.deepEqual(f.a.engine.page(f.a.unit.ordinary.root),original);
  assert.equal(f.a.engine.store.list('publication').length,0);assert.equal(f.a.engine.store.list('draft',{state:'active'}).length,1);
 }finally{await f.close();}
});
test('unopened retained recommendation survives revocation; recommendation-to-door conversion needs current access',async()=>{
 const f=await fixture();try{
  const first=await draft(f);await publish(first.call);revokeDelegatedReading(f.b.engine,f.grant);
  const edit=f.start();await edit.call('read',{page:'index'});await edit.call('edit_prepare',{page:'index'});const before=f.requests();
  await edit.call('draft_write',{page:'index',markdown:markdown('Index','Alpha adds independent local context.',['beta:index'])});await publish(edit.call);assert.equal(f.requests(),before);
  const change=f.start();await change.call('read',{page:'index'});await change.call('edit_prepare',{page:'index'});
  await change.call('draft_write',{page:'index',markdown:markdown('Index','Alpha has its own context.\n\nFor other context open → [[beta:index]].')});
  const held=f.a.engine.store.list('draft',{state:'active'}),published=f.a.engine.page(f.a.unit.ordinary.root);
  await assert.rejects(()=>change.call('publication_review',reviewArgs),{code:'remote_read_unavailable'});assert.equal(f.a.engine.store.list('publication').length,2);
  assert.deepEqual(f.a.engine.store.list('draft',{state:'active'}),held);assert.deepEqual(f.a.engine.page(f.a.unit.ordinary.root),published);
 }finally{await f.close();}
});
test('retained door does not authorize a new recommendation and foreign canonical child still refuses',async()=>{
 const f=await fixture();try{
  const first=await draft(f,'Alpha owns its context.\n\nOther context → [[beta:index]].',[]);await publish(first.call);
  const canonical=f.start();await canonical.call('read',{page:'index'});await canonical.call('edit_prepare',{page:'index'});
  await assert.rejects(()=>canonical.call('draft_write',{page:'index',markdown:markdown('Index','Alpha owns its context.\n\nCanonical [[beta:index]].')}),{code:'foreign_optional_only'});
  assert.equal(f.a.engine.store.list('draft',{state:'active'}).length,0);assert.equal(f.a.engine.store.list('publication').length,1);
  revokeDelegatedReading(f.b.engine,f.grant);const edit=f.start();await edit.call('read',{page:'index'});await edit.call('edit_prepare',{page:'index'});
  await edit.call('draft_write',{page:'index',markdown:markdown('Index','Alpha owns its context.',['beta:index'])});
  const held=f.a.engine.store.list('draft',{state:'active'}),published=f.a.engine.page(f.a.unit.ordinary.root);
  await assert.rejects(()=>edit.call('publication_review',reviewArgs),{code:'remote_read_unavailable'});
  assert.deepEqual(f.a.engine.store.list('draft',{state:'active'}),held);assert.deepEqual(f.a.engine.page(f.a.unit.ordinary.root),published);assert.equal(f.a.engine.store.list('publication').length,1);
 }finally{await f.close();}
});
