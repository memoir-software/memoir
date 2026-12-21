import {ruleDocument} from '../src/editorial-rule-document.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupUnit,prepare} from './native-helpers.ts';
import {attachFixtureResources} from './helpers.ts';
import {runDurableWorker} from '../src/durable-runner.ts';
import {createAssistantMessageEventStream,type AssistantMessage,type Model,type Api} from '@earendil-works/pi-ai';
import {join} from 'node:path';
import {fixtureScribe} from '../tools/fixture-scribe.ts';
const key=()=>crypto.randomUUID();
const lead='The workshop retains its equipment checks so volunteers can prepare shared sessions from a common record. Measurements belong with their dates because a later observation may reflect changed conditions rather than an error in the earlier test. The practical guidance separates what was observed from what the handbook permits, and keeps the reasons for those decisions available to a new volunteer. This introduction explains the role of the record while the sections below preserve the distinct operating details and their sources for later comparison.';
const md=(suffix='')=>`---\nrequires: []\n---\n# Index\n\n${lead}\n\n${suffix}`;
const checks={original:'Compared the retained workshop record.',preservation:'Preserved the observations and their qualifications.',connections:'The index still introduces equipment checks.'};
function start(e:any,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}
function editor(f:ReturnType<typeof setupUnit>){const {e,m,s}=f;prepare(e,s.token,m.index);e.unsent.add(s.token,m.memoir,{kind:'message',text:'Improve the workshop introduction while preserving its observations.'},key());e.unsent.send(s.token,m.memoir,key());return start(e,e.editor.launch(m.memoir,{},key()).task!);}
function draft(e:any,w:any,index:string,suffix=''){e.tasks.scratchpad(w.token,'Make the equipment context clear to a new volunteer. Preserve observations and dates.',key());e.reorganizationCheck(w.token,checks,key());e.reorganizationProtect(w.token,[index],false,key());e.prepareEdit(w.token,index);e.draft(w.token,index,md(suffix),key());}
function readReview(e:any,v:any){const packet=e.reviewStage(v.token);const read=(version:string,id:string)=>{const r=e.reviewPage(v.token,version,id);if(r.status==='withheld'){for(const p of r.missing)read(version,p.id);e.reviewPage(v.token,version,id);}};for(const version of ['old','proposed'])for(const p of packet[version])read(version,p.id);return packet;}

test('two rounds survive writer handoff; final corrections publish without a third reviewer and next publication resets',()=>{
 const f=setupUnit(),{e,m}=f;try{
  let w=editor(f);draft(e,w,m.index,'The first wording.');let r=e.review(w.token,'Clarify','Planned larger rewrite.',[],key(),[]);const v=start(e,r.reviewers![0]);
  assert.equal(readReview(e,v).reviewRound,1);e.reviewVerdict(v.token,r.token,false,checks,key());assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
  e.tasks.handoff(w.token,'Continue this coherent publication with the retained reviewer findings.',key());w=start(e,w.task);e.baseRead(w.token,m.index);e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md('The corrected wording.'),key());
  r=e.review(w.token,'Clarify','Corrected the first findings.',[],key(),[]);assert.deepEqual(r.reviewers,[v.task]);const packet=readReview(e,v);assert.equal(packet.lastReview,true);assert.equal(packet.reviewRound,2);
  const verdict=e.reviewVerdict(v.token,r.token,false,{...checks,preservation:'A newly noticed in-scope qualification still needs correction.'},key());assert.equal(verdict.status,'awaiting_completion');
  e.tasks.finish(v.token,'success','Final review complete; the writer must correct the remaining qualification.',key());assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md('The final wording retains the remaining qualification.'),key());
  r=e.review(w.token,'Clarify','Final judgment after two reviews.',[],key(),[]);assert.equal(r.reviewers?.length,0);assert.ok(r.finalJudgment);assert.equal(e.store.list('task',{parent:w.task}).length,1);
  e.publish(w.token,r.token,key());assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  prepare(e,w.token,m.index);draft(e,w,m.index,'A separate later coherent publication.');r=e.review(w.token,'Later work','New planned rewrite.',[],key(),[]);assert.equal(r.reviewRound,1);assert.equal(r.reviewers?.length,1);assert.notEqual(r.reviewers![0],v.task);
 }finally{e.close();}
});

test('second approval never purchases a third review after further edits; mechanical evidence checks remain',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const w=editor(f);draft(e,w,m.index);let r=e.review(w.token,'Clarify','Planned rewrite.',[],key(),[]);const v=start(e,r.reviewers![0]);readReview(e,v);e.reviewVerdict(v.token,r.token,false,checks,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md('A corrected explanation.'),key());r=e.review(w.token,'Clarify','Correction.',[],key(),[]);readReview(e,v);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Approved second candidate.',key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md('Final editorial correction after approval.'),key());assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});
  r=e.review(w.token,'Clarify','Final correction.',[],key(),[]);assert.equal(r.reviewers?.length,0);assert.ok(r.finalJudgment);
  assert.throws(()=>e.draft(w.token,m.index,md('Unsupported citation.[^x]\n\n[^x]: missing-source'),key()));
  e.publish(w.token,r.token,key());assert.equal(e.store.list('task',{parent:w.task}).length,1);
 }finally{e.close();}
});

test('every editor publication is verified even when small and unruled',()=>{
 const f=setupUnit(),{e,m}=f;try{const w=editor(f);draft(e,w,m.index);const r=e.review(w.token,'Clarify','Small local clarification.',[],key());assert.equal(r.reviewScope,'structural');assert.equal(r.reviewers?.length,1);assert.throws(()=>e.publish(w.token,r.token,key()),{code:'independent_review_required'});const v=start(e,r.reviewers![0]);const packet=readReview(e,v);assert.equal(packet.reviewScope,'structural');assert.ok('sources' in packet);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Verified the small edit against evidence, meaning and rules.',key());e.publish(w.token,r.token,key());assert.equal(e.store.list('task',{parent:w.task}).length,1);}finally{e.close();}
});
test('an old unscoped or narrow editor review cannot bypass mandatory verification',()=>{
 const f=setupUnit(),{e,m}=f;try{
  const w=editor(f);draft(e,w,m.index);const r=e.review(w.token,'Clarify','Small change needs verification.',[],key());
  const kept=e.store.get(r.token)!;
  for(const scope of [undefined,'rules']){
   kept.data.reviewScope=scope;e.store.put(kept);
   assert.throws(()=>e.publish(w.token,r.token,key()),{code:'stale_review'});
   assert.equal(e.store.list('publication',{parent:w.task}).length,0);
  }
 }finally{e.close();}
});
function seedRules(f:ReturnType<typeof setupUnit>,rules:{thisPage:string;everythingBelow:string}){
 const {e,m}=f,w=editor(f);draft(e,w,m.index);e.draft(w.token,m.index,ruleDocument(rules),key(),'editorial-rules');const r=e.review(w.token,'Set policy','Preserve dated observations for later readers.',[],key());const v=start(e,r.reviewers![0]);readReview(e,v);e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked policy and its intended reader result.',key());e.publish(w.token,r.token,key());return w;
}
function ordinary(f:ReturnType<typeof setupUnit>){const w=start(f.e,fixtureScribe(f.e,f.m.memoir,{assignment:'Clarify the equipment record.'}).task);prepare(f.e,w.token,f.m.index);f.e.prepareEdit(w.token,f.m.index);f.e.draft(w.token,f.m.index,md('A small ordinary clarification.'),key());return w;}

test('local rules trigger narrow ordinary review; inherited-only policy does not',()=>{
 for(const local of [true,false]){const f=setupUnit(),{e,m}=f;try{
  seedRules(f,{thisPage:local?'Keep the orientation useful to new volunteers.':'',everythingBelow:'Keep measurements dated.'});const w=ordinary(f),r=e.review(w.token,'Clarify','Small ordinary clarification.',[],key());
  if(!local){assert.equal(r.reviewers,undefined);e.publish(w.token,r.token,key());continue;}
  assert.equal(r.reviewScope,'rules');assert.equal(r.reviewers?.length,1);
  assert.throws(()=>e.publish(w.token,r.token,key()),(error:any)=>{
   assert.equal(error.code,'independent_review_required');assert.doesNotMatch(error.message,/reorganization/i);
   assert.match(error.message,/task_wait.*commitEligible/);return true;
  });
  const v=start(e,r.reviewers![0]),packet=readReview(e,v);assert.equal(packet.reviewScope,'rules');assert.equal('structure' in packet,false);assert.equal('sources' in packet,false);assert.deepEqual(packet.rulePages,[m.index]);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','The ordinary edit complies with the applicable rules.',key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved the ordinary clarification.',key());
 }finally{e.close();}}
});

test('withdrawing all ordinary drafts closes its sleeping rejected review as an honest no-change result',()=>{
 const f=setupUnit(),{e}=f;try{
  seedRules(f,{thisPage:'Preserve orientation for new volunteers.',everythingBelow:''});const w=ordinary(f),r=e.review(w.token,'Clarify','Small ordinary clarification.',[],key()),v=start(e,r.reviewers![0]);readReview(e,v);e.reviewVerdict(v.token,r.token,false,checks,key());e.revertDraft(w.token,f.m.index,key());
  e.tasks.finish(w.token,'success','The proposed change was withdrawn after review; the page remains unchanged.',key());assert.equal(e.store.get(v.task)?.state,'stopped');assert.equal(e.store.get(r.token)?.state,'abandoned');assert.equal(e.store.list('publication',{parent:w.task}).length,0);
 }finally{e.close();}
});

test('native durable reviewer continues from a final negative verdict to explicit completion',async()=>{
 const f=setupUnit(),{e,m}=f;attachFixtureResources(e,join(f.root,'host.sqlite'));e.setResource('simulation',true);
 try{
  const w=editor(f);draft(e,w,m.index);let r=e.review(w.token,'Clarify','Planned rewrite.',[],key(),[]),v=start(e,r.reviewers![0]);readReview(e,v);e.reviewVerdict(v.token,r.token,false,checks,key());
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,md('A corrected explanation.'),key());r=e.review(w.token,'Clarify','Correction.',[],key(),[]);e.tasks.handoff(v.token,'Complete the second and final review of the revised candidate.',key());
  const actions:{name:string;arguments:Record<string,any>}[]=[{name:'review_stage',arguments:{}},{name:'review_verdict',arguments:{review:r.token,approved:false,findings:checks}},{name:'task_finish',arguments:{outcome:'success',completion:'Final review completed with remaining corrections for the writer; no unrelated concerns.'}}];
  let calls=0;const model:Model<Api>={id:'fictional-model',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:100000,maxTokens:1000};
  const result=await runDurableWorker(e,v.task,{model,thinkingLevel:'medium',maxCalls:5,contextCeiling:20000,charge:()=>1,callAllocationBound:1,durable:{storageDir:join(f.root,'durable'),lostRequestCharge:1},stream:()=>{
   const action=actions[calls++];assert.ok(action,'No extra inference after completion');const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:`call-${calls}`,name:action.name,arguments:action.arguments}],api:'openai-responses',provider:'simulation',model:'fictional-model',stopReason:'toolUse',timestamp:Date.now(),usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;
  }});
  assert.equal(result.state,'finished');assert.equal(calls,3);assert.equal(e.store.get(v.task)?.data.outcome,'success');assert.equal(e.store.get(`verdict:${v.task}:${r.token}`)?.data.approved,false);
 }finally{e.close();}
});

for(const outcome of ['partial','unable'] as const)test(`a completed second ${outcome} verdict preserves uncertainty and returns final judgment`,()=>{
 const f=setupUnit(),{e,m}=f;try{
  const w=editor(f);draft(e,w,m.index);let r=e.review(w.token,'Clarify','Planned rewrite.',[],key(),[]),v=start(e,r.reviewers![0]);readReview(e,v);e.reviewVerdict(v.token,r.token,false,checks,key());
  r=e.review(w.token,'Clarify','Reconsider the first findings.',[],key(),[]);readReview(e,v);e.reviewVerdict(v.token,r.token,false,checks,key());e.tasks.finish(v.token,outcome,'Final findings retain uncertainty about the intended reader outcome.',key());
  r=e.review(w.token,'Clarify','Writer final judgment with uncertainty retained.',[],key(),[]);assert.ok(r.finalJudgment);e.publish(w.token,r.token,key());assert.equal(e.store.get(v.task)?.data.outcome,outcome);assert.equal(e.store.list('task',{parent:w.task}).length,1);
 }finally{e.close();}
});
