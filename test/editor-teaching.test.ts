import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {loadSystem} from '../src/system.ts';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {workerTools} from '../src/runner.ts';
const key=()=>crypto.randomUUID();
const pages=[['sys_reorganization-work','stages'],['sys_structural-identity','retire']] as const;
function start(e:ReturnType<typeof setupUnit>['e'],task:string){const w=e.tasks.start(task,key(),key());prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);return w;}

test('direct editors find and read shared structural mechanisms without a wrong-role warning',async()=>{
 const {e,m,s}=setupUnit(undefined,{systemPages:loadSystem()});try{
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Review the equipment route.'},key());e.unsent.send(s.token,m.memoir,key());
  const w=start(e,e.editor.launch(m.memoir,{},key()).task!);
  const read=workerTools(e,w.token,'editor').find(t=>t.name==='read')!;
  for(const [page,query] of pages){
   assert.ok(e.find(w.token,'system',query).matches.some(p=>p.id===page));prepare(e,w.token,page);
   const result=await read.execute(key(),{page});assert.doesNotMatch(JSON.stringify(result),/You are not one of them/);
  }
  assert.equal(e.store.get('sys_reorganization'),undefined,'No retired writer entry is installed.');
  assert.throws(()=>e.read(w.token,'sys_reorganization'),{code:'unavailable'});
 }finally{e.close();}
});

test('ordinary scribes keep the outside-view warning and gain no structural powers from reading the mechanisms',async()=>{
 const {e,m}=setupUnit(undefined,{systemPages:loadSystem()});try{
  const w=start(e,fixtureScribe(e,m.memoir,{assignment:'Ordinary report writing.'}).task),tools=workerTools(e,w.token,'report'),read=tools.find(t=>t.name==='read')!;
  for(const [page,query] of pages){
   assert.equal(e.find(w.token,'system',query).matches.some(p=>p.id===page),false);prepare(e,w.token,page);
   const result=await read.execute(key(),{page});assert.match(JSON.stringify(result),/You are not one of them/);
  }
  assert.equal(tools.some(t=>t.name==='page_retire'||t.name==='reorganization_protect'),false);
  prepare(e,w.token,m.index);assert.throws(()=>e.reorganizationProtect(w.token,[m.index],false,key()),{code:'reorganization_required'});
 }finally{e.close();}
});

test('editor clarity observations can reach each memoir without mixing audiences',()=>{
 const {e,m,s}=setupUnit(undefined,{systemPages:loadSystem()});try{
  prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Review the equipment route.'},key());e.unsent.send(s.token,m.memoir,key());
  const w=start(e,e.editor.launch(m.memoir,{},key()).task!);prepare(e,w.token,m.index);prepare(e,w.token,e.memoir(m.editor).data.index);
  const first=e.tasks.closingSteps(e.session(w.token))![0];assert.equal(first.operation,'contribute');assert.match(first.step,/every ordinary and private page/);
  assert.equal(workerTools(e,w.token,'editor').some(t=>t.name==='curation_issue'),false);
  e.unsent.add(w.token,m.memoir,{kind:'report',text:'The ordinary index mixes unrelated routes without explaining their organization.',pages:['index']},key());
  e.unsent.add(w.token,m.editor,{kind:'report',text:'Keep the reasons for the assigned equipment review in editorial memory.'},key());
  const sent=e.unsent.sendInternal(e.session(w.token))!;
  assert.equal(sent.batches.length,2);
  assert.equal(e.unsent.list(w.token,m.memoir).items.length,0);assert.equal(e.unsent.list(w.token,m.editor).items.length,0);
  const ordinary=e.store.list('batch',{memoir:m.memoir}).filter(b=>b.data.items.some((i:{text:string})=>i.text.includes('ordinary index')));
  const privateBatches=e.store.list('batch',{memoir:m.editor});
  assert.equal(ordinary.length,1);assert.equal(privateBatches.length,1);
  assert.doesNotMatch(JSON.stringify(ordinary[0].data.items),/reasons for the assigned equipment review/);
 }finally{e.close();}
});
