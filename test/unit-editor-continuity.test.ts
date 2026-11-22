/** Supported settled-work restore, not a promise to relocate live editorial work. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {setupUnit,prepare} from './native-helpers.ts';
import {attachFixtureResources,markdown} from './helpers.ts';
import {openUnitEngine} from '../src/unit.ts';
import {validateUnit} from '../src/unit-descriptor.ts';
import {prepareUnitRestore,restoreUnit} from '../src/unit-restore.ts';
import {inspectHandoverDatabase} from '../src/unit-handover-files.ts';
import {exportSnapshot} from '../src/export-snapshot.ts';
import type {Engine} from '../src/engine/core.ts';
const key=()=>crypto.randomUUID();
const lead='The workshop keeps its equipment guidance together so volunteers can prepare a shared session from a common understanding. This introduction explains the purpose of the record and distinguishes operating observations from editorial decisions about how to present them. Later contributions should preserve the dates, sources and uncertainty of the observations, while allowing the explanation to improve as readers use it. The sections below provide the practical details and their evidence; this opening supplies the context needed to interpret those details without assuming that an earlier arrangement is always the best one.';
const privateLead='The editor records its reasons for the workshop guidance here so later editorial tasks can recover the judgment without inheriting an earlier conversation. This private account distinguishes the changes actually made from claims about how readers will respond, which have not yet been tested. It keeps the ordinary workshop record separate from internal deliberation and supplies a place to reconsider the choice when new reader evidence arrives. Later sessions should use these reasons as context, preserve their uncertainty and compare fresh observations before changing the arrangement again.';
const checks={original:'Inspected the existing orientation.',preservation:'Retained its purpose and uncertainty.',connections:'Kept the index as the entry to practical guidance.'};
function start(e:Engine,task:string){const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);return {...w,task};}
function trigger(e:Engine,owner:string,memoir:string,index:string){const s=e.contexts.open(owner,key());prepare(e,s.token,s.entry);prepare(e,s.token,index);e.unsent.add(s.token,memoir,{kind:'message',text:'Clarify the workshop orientation and retain your reasoning.'},key());e.unsent.send(s.token,memoir,key());return e.editor.launch(memoir,{},key()).task!;}
const logical=(e:Engine)=>Object.fromEntries(e.store.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(r=>[String(r.name),e.store.db.prepare(`SELECT * FROM "${String(r.name)}" ORDER BY rowid`).all()]));

test('settled editor, reviewer and private saving survive exact restore with audiences and accounting intact',async()=>{
 const f=setupUnit(),host=join(f.root,'resources.sqlite');let e=f.e;
 try{
  attachFixtureResources(e,host);e.setResource('simulation',true);
  assert.equal(f.unit.format,'memoir-unit-2');
  const member=e.createCredential(f.m.memoir,'Ordinary participant');
  const w=start(e,trigger(e,f.owner.token,f.m.memoir,f.m.index));
  const message=e.editor.inbox(w.token).messages[0].id;e.editor.read(w.token,message);e.editor.consider(w.token,'Clarify context without claiming tested reader improvement.',key());
  e.tasks.scratchpad(w.token,'Preserve the workshop orientation and make its purpose explicit.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[f.m.index],false,key());e.prepareEdit(w.token,f.m.index);e.draft(w.token,f.m.index,markdown('Index',lead),key());
  const review=e.review(w.token,'Clarify orientation','Make the record useful to a new volunteer without asserting an unobserved outcome.',[],key()),v=start(e,review.reviewers![0]);
  assert.equal(e.store.get(v.task)!.data.role,'reviewer');
  assert.throws(()=>e.read(v.token,f.unit.editor.root),{code:'unavailable'});
  const packet=e.reviewStage(v.token),read=(version:'old'|'proposed',page:string)=>{const r=e.reviewPage(v.token,version,page);if(r.status==='withheld'){for(const p of r.missing!)read(version,p.id);e.reviewPage(v.token,version,page);}};
  for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
  e.funding.recordUsage(v.task,'scripted-review',3);e.reviewVerdict(v.token,review.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the proposed orientation.',key());
  e.publish(w.token,review.token,key());e.tasks.inspect(w.token,v.task,true);
  const evidence='PRIVATE EDITOR REASONING: I clarified the orientation; reader improvement remains untested.';
  e.unsent.source(w.token,f.m.editor,{title:'Fictional editorial testimony',content:evidence},key());e.unsent.add(w.token,f.m.editor,{kind:'report',text:evidence},key());
  const batch=(e.unsent.sendNow(w.token,key()) as any).batches[0].batch;
  assert.throws(()=>e.tasks.finish(w.token,'success','Premature.' ,key()),{code:'editor_saving_unfinished'});
  const s=start(e,e.tasks.launchBatch(batch,key()).task);prepare(e,s.token,f.unit.editor.root);e.batches.read(s.token);
  const source=e.store.get(batch)!.data.sources[0];e.sourceRead(s.token,source);e.prepareEdit(s.token,f.unit.editor.root);e.draft(s.token,f.unit.editor.root,markdown('Index',privateLead+`\n\n${evidence}[^1]\n\n[^1]: ${source}`),key());
  e.publish(s.token,e.review(s.token,'Retain reasons','Preserve the witnessed work and its limits.',[source],key()).token,key());
  for(const item of e.store.get(batch)!.data.items)e.batches.confirm(s.token,{item:item.item,result:'saved',pages:[f.unit.editor.root]},key());
  e.funding.recordUsage(s.task,'scripted-save',2);e.tasks.finish(s.token,'success','Saved private reasoning.',key());await e.tasks.childWait(w.token,batch);
  prepare(e,w.token,f.unit.editor.root);e.funding.recordUsage(w.task,'scripted-editor',7);e.tasks.finish(w.token,'success','Published and saved the reasoning.',key());
  assert.equal(e.store.list('task').every(t=>t.state==='finished'),true);assert.doesNotThrow(()=>inspectHandoverDatabase(e.store.db,f.unit));
  const before=logical(e),budget=e.store.get(`budget:${f.m.memoir}`),usage=e.store.list('usage');
  const request={memoir:f.m.memoir,generation:1,operation:'settled-editor-restore',processesStopped:true as const,destination:join(f.root,'restore')};e.close();
  const captured=prepareUnitRestore(f.directory,request);assert.equal(restoreUnit(f.directory,{...request,commitment:captured.commitment}).state,'active');
  e=openUnitEngine(f.directory);attachFixtureResources(e,host);assert.deepEqual(logical(e),before);assert.deepEqual(e.store.get(`budget:${f.m.memoir}`),budget);assert.deepEqual(e.store.list('usage'),usage);
  const reader=e.contexts.open(member.token,key());prepare(e,reader.token,reader.entry);prepare(e,reader.token,f.m.index);
  assert.throws(()=>e.read(reader.token,f.unit.editor.root),{code:'unavailable'});assert.throws(()=>e.sourceRead(reader.token,source),{code:'unavailable'});assert.throws(()=>e.tasks.inspect(reader.token,w.task,false),{code:'unavailable'});
  assert.doesNotMatch(JSON.stringify(exportSnapshot(e.store,f.m.memoir,scope=>scope===f.m.memoir)),/PRIVATE EDITOR REASONING/);
  const next=start(e,trigger(e,f.owner.token,f.m.memoir,f.m.index));assert.equal(e.store.get(next.task)!.data.role,'editor');assert.equal(e.editor.opening(next.task).editorMemory.memoir,'workshop-editor-memory');assert.match(e.read(next.token,f.unit.editor.root).markdown!,/PRIVATE EDITOR REASONING/);
  e.tasks.scratchpad(next.token,'Investigate the new direction with the retained reasoning.',key());e.tasks.handoff(next.token,'Continue this task here; administrative relocation is unsupported.',key());
  const unchanged=logical(e);for(const policy of ['terminal-only','restore-closed-handoff'] as const)assert.throws(()=>inspectHandoverDatabase(e.store.db,f.unit,undefined,policy),{code:'handover_unsettled'});assert.deepEqual(logical(e),unchanged);
 }finally{e.close();}
});

test('old experimental unit ownership is refused without rewriting its descriptor',()=>{
 const f=setupUnit();f.e.close();const file=join(f.directory,'unit.json'),{editor,...rest}=f.unit;
 const old={...rest,format:'memoir-unit-1',manager:editor};const bytes=JSON.stringify(old);writeFileSync(file,bytes);
 assert.throws(()=>validateUnit(old as any),/unit_descriptor_invalid_or_inactive/);assert.throws(()=>openUnitEngine(f.directory));assert.equal(readFileSync(file,'utf8'),bytes);
});
