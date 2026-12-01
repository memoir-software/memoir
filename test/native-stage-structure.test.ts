import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {setupUnit} from './native-helpers.ts';
import {worker,prepare,markdown,seedRequires} from './helpers.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Checked the fictional workshop pages against their retained context.',preservation:'Every fictional method and note remains reachable.',connections:'Compared canonical parents, requirements and doors.'};
const filler='Retained workshop context. '.repeat(320);

const indexText='The workshop organizes its methods so volunteers can find practical guidance and understand the context of reported observations. Some pages explain a technique, others collect experience from using it, and a guide can help a newcomer choose what to investigate. Those subjects serve different purposes even when they point to the same method. The index introduces their relationship without turning a navigation link into a complete procedure. A structural change should leave every subject discoverable and make its new position clear, while preserving the distinction between an optional recommendation and context inherited from a parent.';
const methodsText='The method keeps a useful distinction between dry and wet glazing. This distinction gives workshop volunteers a subject to investigate before interpreting a particular practical note. An observation about one preparation does not automatically describe another, and a short label cannot replace the circumstances under which an observation was made. The page provides a home for the method’s explanation and any later qualifications, while separate records can preserve the experience of individual sessions. Moving the method within the workshop’s organization should keep its meaning and the routes readers use to find it intact.';
const notesText='Notes collect kiln observations in the context of the workshop’s practical methods. An individual observation records what happened in its particular circumstances; it does not by itself establish a general rule about every later session. Readers may need the relevant technique to interpret a note, while someone learning the technique may not need every recorded experience. Keeping those purposes distinct helps the workshop grow without making its shared orientation a log of every event. The notes offer a route to the method where useful and remain a separate subject until an editorial change preserves their useful meaning elsewhere.';
const guideText='The guide applies the workshop’s methods to the questions a beginner brings to a class. It helps distinguish choosing a subject to investigate from having read that subject’s complete explanation, since a recommendation is an invitation rather than a required step for every reader. A newcomer may need the context of a method before relying on a particular observation, while another task can proceed with the workshop’s general orientation. The guide makes that choice intelligible without duplicating the method or claiming that a short description establishes a tested procedure. Its recommendations remain useful navigation even when the surrounding organization changes.';
const practicesText='Workshop practices group explanations that help volunteers interpret practical observations. A shared setting can make related methods easier to discover without removing the distinctions that matter within each technique. This page introduces that relationship and gives a reader a reason to continue into a specific method, rather than presenting its own brief orientation as complete instructions. Grouping subjects adds context on the canonical path, so the grouping should preserve what readers need and avoid implying that every method applies in every circumstance. Detailed explanations retain their own homes and useful routes from elsewhere in the workshop.';

function publish(e:Engine,w:ReturnType<typeof worker>,why:string){const r=e.review(w.token,why,'Fictional fixture.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved fictional fixture.',key());}
/** A workshop whose oversized index has three children: Methods, Notes (a
 * door to Methods) and Guide (recommends Methods). Only this unit supplies
 * the local stage view. Foreign preparation and current authorization are
 * checked through actual source units in foreign-doors.test.ts. */
function fixture(){
 const f=setupUnit(),{e,m}=f;
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 const methods=e.draft(seed.token,null,markdown('Methods',methodsText),key()).page;
 e.draft(seed.token,m.index,markdown('Index',`${indexText}\n\n[[${methods}]] explains the method.\n\n${filler}`),key());
 for(const target of [m.index,methods])e.prepareEdit(seed.token,target);publish(e,seed,'Add methods');
 const more=worker(e,m.memoir);prepare(e,more.token,m.index);prepare(e,more.token,methods);e.prepareEdit(more.token,m.index);
 const notes=e.draft(more.token,null,markdown('Notes',`${notesText}\n\nFor the glazing distinction, → [[${methods}]] explains it.`),key()).page;
 const guide=e.draft(more.token,null,markdown('Guide',guideText),key()).page;
 e.draft(more.token,m.index,markdown('Index',`${indexText}\n\n[[${methods}]] explains the method.\n[[${notes}]] collects observations.\n[[${guide}]] applies the method.\n\n${filler}`),key());
 for(const target of [m.index,methods,notes,guide])e.prepareEdit(more.token,target);publish(e,more,'Add notes and guide');seedRequires(e,guide,[methods]);
 return {...f,methods,notes,guide};
}
function reorganize(f:ReturnType<typeof fixture>){
 const {e,m,methods}=f,task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());
 prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);prepare(e,w.token,methods);e.editor.attention(w.token);e.editor.consider(w.token,'Group the method while preserving its surrounding routes.',key());
 e.tasks.scratchpad(w.token,'Group the method under a new Practices page.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,methods],false,key());for(const target of [m.index,methods])e.prepareEdit(w.token,target);
 const practices=e.draft(w.token,null,markdown('Practices',`${practicesText}\n\n[[${methods}]] explains the method.`),key()).page;
 e.draft(w.token,m.index,markdown('Index',`${indexText}\n\n[[${practices}]] organizes practical methods.\n[[${f.notes}]] collects observations.\n[[${f.guide}]] applies the method.\n\n→ [[${methods}]] provides the familiar method directly.\n\n${filler}`),key());
 prepare(e,w.token,methods);
 for(const target of [m.index,methods,practices])e.prepareEdit(w.token,target);
 const r=e.review(w.token,'Group methods','Move Methods under Practices; keep its doors and requirements.',[],key());
 return {w:{...w,task},r,practices};
}

test('native structural review and review_stage carry a metadata map of parents, recommendations and links (#129)',()=>{
 const f=fixture(),{e,m,methods,notes,guide}=f;try{
  const {r,practices}=reorganize(f);
  const byId=new Map((r.structure as any).pages.map((p:any)=>[p.id,p]));
  assert.deepEqual(byId.get(methods),{id:methods,title:'Methods',body:'same',parent:{old:m.index,new:practices},requires:[],doorsIn:{kept:[notes]},requiredBy:{kept:[guide]}});
  assert.deepEqual(byId.get(practices),{id:practices,title:'Practices',body:'new',parent:m.index,requires:[],children:{added:[methods]}});
  assert.deepEqual(byId.get(m.index),{id:m.index,title:'Index',body:'changed',parent:null,requires:[],children:{kept:[notes,guide],added:[practices],removed:[methods]},doors:{added:[methods]}});
  assert.deepEqual((r.structure as any).outside,{[notes]:'Notes',[guide]:'Guide'});

  const v=e.tasks.start(r.reviewers![0],key(),key());prepare(e,v.token,v.entry);
  const credits=()=>e.store.db.prepare('SELECT count(*) AS n FROM credits').get()!.n;
  const before=credits(),packet=e.reviewStage(v.token);
  assert.deepEqual(packet.structure,r.structure);
  assert.ok(!JSON.stringify(packet.structure).includes('dry and wet glazing'),'The map carries no page text.');
  assert.equal(credits(),before,'The map grants no reading credit.');
  assert.deepEqual(new Set(packet.reads.filter(x=>x.version==='proposed').map(x=>x.page)),new Set([methods,practices,m.index]));
  assert.throws(()=>e.reviewVerdict(v.token,r.token,true,checks,key()),/review_pages_unread/);
  assert.equal(e.reviewPage(v.token,'proposed',methods).status,'withheld','Structure does not satisfy preparation either.');
 }finally{e.close();}
});

test('an ordinary publication review has no structural map',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',indexText),key());
  assert.equal('structure' in e.review(w.token,'Edit','Fixture.',[],key()),false);
 }finally{e.close();}
});

test('a retired page appears with its former connections removed',()=>{
 const f=fixture(),{e,m,methods,notes,guide}=f;try{
  const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!,w=e.tasks.start(task,key(),key());
  prepare(e,w.token,w.entry);for(const p of w.required)prepare(e,w.token,p);prepare(e,w.token,notes);prepare(e,w.token,methods);e.editor.attention(w.token);e.editor.consider(w.token,'Preserve the useful observation with its method.',key());
  e.tasks.scratchpad(w.token,'Fold Notes into Methods.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[m.index,notes,methods],false,key());for(const target of [m.index,notes,methods])e.prepareEdit(w.token,target);
  e.draft(w.token,methods,markdown('Methods',methodsText+'\n\nKiln observations are collected here.'),key());
  e.draft(w.token,m.index,markdown('Index',`${indexText}\n\n[[${methods}]] explains the method and observations.\n[[${guide}]] applies the method.\n\n${filler}`),key());
  e.prepareEdit(w.token,notes);e.retirePage(w.token,notes,key());
  for(const target of [m.index,methods,notes])e.prepareEdit(w.token,target);
  const r=e.review(w.token,'Fold notes','Keep observations in Methods.',[],key()),pages=(r.structure as any).pages;
  assert.deepEqual(pages.find((p:any)=>p.id===notes),{id:notes,title:'Notes',body:'retired',parent:m.index,requires:[],doors:{removed:[methods]}});
  assert.deepEqual(pages.find((p:any)=>p.id===m.index).children,{kept:[methods,guide],removed:[notes]});
 }finally{e.close();}
});
