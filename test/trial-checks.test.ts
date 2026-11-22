import {fixtureTaskInspection} from '../tools/fixture-task-inspection.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup,worker,workshopMarkdown,sendMemory } from './helpers.ts';
import { evaluateVenueTrial,venueSourceText } from '../src/trial-checks.ts';

test('venue acceptance requires discoverable published meaning, the supplied source and the specific reply',()=>{
 const {e,m,s}=setup();try{
  const sent=sendMemory(e,s.token,'Retain the delivery deadline.',{source:{title:'Fictional venue instructions',content:venueSourceText}});
  const source={source:sent.sources[0]},request={request:sent.batch};
  const w=worker(e,m.memoir,request.request);e.read(w.token,m.index);e.sourceRead(w.token,source.source);
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,workshopMarkdown('Index',`The workshop's exhibition arrangements are recorded here.\n\nThe Harbour Room's instructions require deliveries to end by 17:00 for the exhibition on October 20, 2026.[^venue]\n\n[^venue]: ${source.source}`),'draft');
  const review=e.review(w.token,'Retain the deadline','Save the venue instructions with their source.',[source.source],'review');
  e.publish(w.token,review.token,'publish');e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index]},'confirm');e.tasks.finish(w.token,'success','Saved the instructions with their source.','finish');
  const memory=e.exportMemoir(s.token,m.memoir),task=fixtureTaskInspection(e,w.task),manifest={task:w.task,request:request.request,source:source.source};
  assert.equal(evaluateVenueTrial(memory,task,manifest).passed,true);
  const cases:[string,(memory:any,task:any)=>void][]=[
   ['a confident empty publication',(m,t)=>{m.pages[0].body='The workshop keeps useful memory.';t.completion='Everything saved!';}],
   ['an invented citation',(m)=>{m.pages[0].body=m.pages[0].body.replace(source.source,'s_invented');}],
   ['a source whose text differs',(m)=>{m.sources[0].data.content='Deliveries start at 18:00.';}],
   ['the wrong batch answered',(_m,t)=>{t.events.find((e:any)=>e.type==='reply').data.batch='p-other';}],
   ['only unpublished drafts',(m)=>{m.publications=[];}],
   ['an unreachable page',(m)=>{m.memoir.index='p_absent';}],
   ['a source reference without consultation',(_m,t)=>{t.events=t.events.filter((e:any)=>e.type!=='source_read');}],
   ['deadline words only in a source definition',(m)=>{m.pages[0].body=`The workshop keeps useful memory.[^venue]\n\n[^venue]: ${source.source} Harbour Room deliveries end by 17:00 on October 20, 2026.`;}],
   ['a different task',(_m,t)=>{t.id='task_other';}]
  ];
  for(const [label,mutate] of cases){const mm=structuredClone(memory),tt=structuredClone(task);mutate(mm,tt);assert.equal(evaluateVenueTrial(mm,tt,manifest).passed,false,label);}
  const location=structuredClone(task);const reply=location.events.find(e=>e.type==='reply');assert.ok(reply);
  reply.data.text='Saved the deadline for the exhibition at the Harbour Room.';
  assert.equal(evaluateVenueTrial(memory,location,manifest).checks.noUnsupportedLocation,false);
  for(const text of ['The print workshop exhibition is scheduled for October 20, 2026, at the Harbour Room.',
    'At the Harbour Room, the exhibition is scheduled for October 20, 2026.']){
   const mm=structuredClone(memory);mm.pages[0].body+='\n\n'+text;
   assert.equal(evaluateVenueTrial(mm,task,manifest).checks.noUnsupportedLocation,false);
   assert.equal(evaluateVenueTrial(memory,{...task,completion:text},manifest).checks.noUnsupportedLocation,false);
  }
  const noFootnote=structuredClone(memory);
  noFootnote.pages[0].body=noFootnote.pages[0].body.replace(/\[\^venue\]/g,'');
  noFootnote.publications[0].data.candidate[0].body=noFootnote.pages[0].body;
  const checked=evaluateVenueTrial(noFootnote,task,manifest);
  assert.equal(checked.checks.suppliedSourceCited,false);
  assert.equal(checked.checks.sourceBackedPublication,true);
  assert.equal(checked.passed,false);
  assert.equal(evaluateVenueTrial(memory,task,{...manifest,testMode:true}).checks.finalReflection,false);
 }finally{e.close();}
});
