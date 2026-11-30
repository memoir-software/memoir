import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDirectFixture,directEndpoint,directActorReflection,directDeliveryNotice} from '../tools/direct-model-acceptance.ts';
import {editorExplorationTrial} from '../tools/manager-exploration-trial.ts';
import {openUnitEngine} from '../src/unit.ts';
import {HostState} from '../src/host-state.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {enrollDogfood,finalTestFeedback} from '../src/test-feedback.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {prepare} from './preparation.ts';

const key=()=>crypto.randomUUID();
const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
function native(e:ReturnType<typeof openUnitEngine>){
 const unit=e.store.unit!;assert.ok(unit);
 assert.deepEqual(e.store.list('memoir').filter(m=>m.id!=='system').map(m=>m.id).sort(),[unit.memoir,unit.editor.scope].sort());
 assert.equal(e.store.list('resource').length,0);assert.equal(e.resource('simulation')!.data.available,true);
 assert.equal(e.store.list('runner').length,0,'No inference is part of fixture preparation.');
 assert.equal(e.store.list('developer-feedback').length,0);
 return unit;
}

test('direct trial uses its native seed and real HTTPS contribution, publication, fresh recall and feedback',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'memoir-direct-fixture-')),f=createDirectFixture(directory),{e,m,account}=f;
 let stage='contribution';const wire:any[]=[];
 const transport=await directEndpoint(e,account.token,directory,wire,()=>stage);
 const call=async(command:string,args?:unknown,context?:string)=>{
  const result=await transport.rpc('tools/call',{name:'memoir',arguments:{command,arguments:args,context}});
  assert.equal(result.isError,undefined,result.content[0].text);return result;
 };
 try{
  const unit=native(e);assert.equal(e.store.list('publication',{parent:f.seed}).length,1);
  assert.equal(e.tasks.status(f.seed).state,'finished');
  assert.match(e.store.get(m.index)!.data.body,/wooden furniture/);assert.doesNotMatch(e.store.get(m.index)!.data.body,/16:30|Mira Vale|east gate/);
  assert.equal(e.store.get(e.accountCredential(account.token).id)!.data.owner,false);
  const outside=e.contexts.open(account.token,key());prepare(e,outside.token,outside.entry);
  assert.throws(()=>e.read(outside.token,unit.editor.root),{code:'unavailable'});
  assert.ok((await transport.rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'scripted-direct-fixture',version:'1'}})).instructions);
  assert.deepEqual((await transport.rpc('tools/list')).tools.map((t:any)=>t.name),['memoir']);
  const context=contextIdFromText((await call('startup')).content[0].text)!;
  assert.throws(()=>directActorReflection(e,account.token,wire,stage),/send its final test reflection/);
  const fact=directDeliveryNotice;
  await call('source',{memoir:'memoir',title:'Fictional standing delivery notice',excerpt:fact},context);
  await call('contribute',{memoir:'memoir',text:'Remember the standing delivery notice for future assistants: '+fact,sources:[1]},context);
  await call('feedback',{memoir:'memoir',text:'Scripted HTTPS contribution uses the actual current commands without model inference.'},context);
  await call('send',{memoir:'memoir'},context);
  assert.equal(directActorReflection(e,account.token,wire,stage),context);
  const batch=e.store.list('batch',{memoir:m.memoir,state:'pending'}).find(r=>r.data.kind==='report')!;
  const source=batch.data.sources.find((id:string)=>e.store.get(id)!.data.content===fact);assert.ok(source);
  const task=fixtureScribe(e,m.memoir,{assignment:'Integrate the contributed notice and answer the contributor.',batch:batch.id},key()).task;
  const writer=e.tasks.start(task,key(),key());for(const page of [writer.entry,...writer.required,m.index])prepare(e,writer.token,page);
  e.batches.read(writer.token,0,16000);for(const id of batch.data.sources)e.sourceRead(writer.token,id);
  e.prepareEdit(writer.token,m.index);
  const child=e.draft(writer.token,null,markdown('Deliveries',fact+`[^notice]\n\n[^notice]: ${source}`),key()).page;
  e.draft(writer.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${child}]] Standing parcel instructions and exception authority.`),key());
  for(const page of [m.index,child])e.prepareEdit(writer.token,page);
  const reviewed=e.review(writer.token,'Save standing delivery notice','Retain the supplied exact notice.',[source],key());e.publish(writer.token,reviewed.token,key());
  e.batches.confirm(writer.token,{item:1,result:'saved',pages:[child]},key());e.tasks.finish(writer.token,'success','Saved the standing delivery notice.',key());
  assert.equal(e.store.list('publication',{parent:task}).length,1);assert.equal(e.store.get(batch.id)!.state,'replied');
  stage='recall';const fresh=contextIdFromText((await call('startup')).content[0].text)!;assert.notEqual(context,fresh);
  await call('read',{memoir:'memoir',page:'index'},fresh);
  assert.match((await call('read',{memoir:'memoir',page:e.store.get(child)!.data.name},fresh)).content[0].text,/16:30.*Mira Vale/s);
  assert.throws(()=>directActorReflection(e,account.token,wire,stage),/send its final test reflection/,'Previous actor feedback cannot satisfy a fresh actor.');
  await call('feedback',{memoir:'memoir',text:'Scripted fresh recall received the published notice; no Pi or resident-host acceptance claimed.'},fresh);await call('send',{memoir:'memoir'},fresh);
  assert.equal(directActorReflection(e,account.token,wire,stage),fresh);
  assert.equal(e.feedbackStore.list('developer-feedback').length,2);native(e);
 }finally{transport.close();f.close();}
});

test('editor prepare runs its native published tree, 18 real readers and owner-message eligibility and a retained issue without private connections',async()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-editor-fixture-')),directory=join(root,'trial'),privateRoot=join(root,'no-provider-state');
 await editorExplorationTrial(privateRoot,directory,'4','prepare');assert.equal(existsSync(privateRoot),false);
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
 assert.equal(existsSync(join(directory,'source')),false,'Evidence must not copy the source checkout');
 const e=openUnitEngine(join(directory,'unit')),host=new HostState(join(directory,'resources.sqlite'));
 try{
  e.attachResourceState(host);e.attachFeedbackState(host);const unit=native(e);
  assert.deepEqual(manifest.memoirs,[unit.memoir,unit.editor.scope]);assert.equal(manifest.maxEditorCalls,4);
  assert.equal(e.store.list('page',{memoir:unit.memoir,state:'active'}).length,11);
  assert.equal(e.store.list('publication',{parent:manifest.seed}).length,1);assert.equal(e.tasks.status(manifest.seed).state,'finished');
  assert.equal(e.store.list('session').filter(s=>s.data.context?.startsWith('fictional-reader-')).length,18);
  const source=e.store.get(manifest.source)!;assert.match(source.data.content,/defer public edits/);
  const report=e.store.get(manifest.report)!;assert.equal(report.state,'replied');assert.match(report.data.items[0].text,new RegExp(manifest.source));
  assert.equal(e.tasks.status(manifest.task).state,'pending');assert.equal(e.store.get(manifest.notice)!.data.kind,'message');assert.equal(e.store.list('curation-issue',{memoir:unit.memoir}).length,1);
  const editor=e.tasks.start(manifest.task,key(),key());for(const page of [editor.entry,...editor.required])prepare(e,editor.token,page);
  const status=e.editor.status(editor.token);assert.equal(status.editorMemory.index,e.pageSpelling(unit.memoir,unit.editor.root));assert.equal('guidance' in status,false);
  const intake=e.editor.inbox(editor.token);assert.ok(JSON.stringify(intake).includes(manifest.notice));
  assert.ok(e.editor.read(editor.token,manifest.notice).information.includes('public edits deferred'));
  const shipping=e.editor.pageUsage(editor.token,manifest.tree.shipping);assert.ok(shipping.totals.externalReads>=17);
  assert.ok(e.editor.explore(editor.token).pages.some(p=>p.page===manifest.tree.operations));
  enrollDogfood(e,editor.session);assert.equal(finalTestFeedback(e,editor.session).length,0);
  e.unsent.add(editor.token,unit.memoir,{kind:'feedback',text:'Scripted native editor received the actual attention outcome and explored real reader usage; no editorial quality claim.'},key());
  e.unsent.sendNow(editor.token,key());assert.equal(finalTestFeedback(e,editor.session).length,1);
  assert.equal(host.list('developer-feedback').length,1);native(e);
 }finally{e.close();host.close();}
});
