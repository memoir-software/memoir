import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine} from '../src/engine/core.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {ruleDocument} from '../src/editorial-rule-document.ts';
import {setupUnit,prepare,worker,start,markdown,key,checks} from './snapshot-fixture.ts';

const subjects=[
 ['Index','The workshop record introduces the relationship between people, equipment and the observations retained from their sessions.'],
 ['Sessions','Workshop sessions group observations by the occasion on which volunteers checked the equipment.'],
 ['Autumn session','The autumn session records a fictional indoor equipment check carried out before the seasonal workshops began.'],
 ['Bench equipment','The bench equipment account explains which objects were examined together during that session.'],
 ['Inspection conditions','The inspection conditions explain the setting in which the individual equipment observations were made.'],
 ['Lamp observation','The lamp observation records the condition of one lamp at the time of this fictional check.'],
];
function opening(index:number){return subjects[index][1]+' A reader follows this part of the record to understand the scope of the account before interpreting the more specific information below. The account distinguishes an observed condition from permission for future use: a check made on one occasion cannot establish that equipment remains suitable under different conditions. Unrecorded details remain unknown, and a planned check is not a completed check. The retained context lets later readers compare observations without silently extending what the volunteers actually established.';}
type Version='old'|'proposed';
type Trace={version:Version;page:string;status:string;credited:string[]};

/** Native fictional tree with five ancestors. No historical storage or provider. */
function fixture(scope:'structural'|'rules'='structural',changedParent=false){
 const f=setupUnit(),{e,m}=f,seed=worker(e,m.memoir),path=[m.index];
 prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 let child:string|undefined;
 for(let i=subjects.length-1;i>0;i--){
  const p=e.draft(seed.token,null,markdown(subjects[i][0],opening(i)+(child?`\n\n[[${child}]] supplies the next level of detail.`:'')),key()).page;
  path.splice(1,0,p);child=p;
 }
 e.draft(seed.token,m.index,markdown('Index',opening(0)+`\n\n[[${child}]] introduces the sessions.`),key());
 for(const p of path)e.prepareEdit(seed.token,p);
 const seeded=e.review(seed.token,'Retain the workshop account','Keep each scope on its own canonical path.',[],key());
 e.publish(seed.token,seeded.token,key());e.tasks.finish(seed.token,'success','Saved the fictional tree.',key());
 const leaf=path.at(-1)!,parent=path[2];
 const editor=()=>{
  const w=start(e,fixtureEditor(e,m.memoir,'Clarify the fictional observation.').task);
  e.tasks.scratchpad(w.token,'Preserve the observation and its contextual qualifications.',key());e.reorganizationCheck(w.token,checks,key());
  return w;
 };
 if(scope==='rules'){
  const p=editor();prepare(e,p.token,leaf);e.prepareEdit(p.token,leaf);e.reorganizationProtect(p.token,[leaf],false,key());
  e.draft(p.token,leaf,ruleDocument({thisPage:'Preserve the distinction between an observation and permission for future use.',everythingBelow:''}),key(),'editorial-rules');
  e.prepareEdit(p.token,leaf);const r=e.review(p.token,'State the observation rule','Apply a local preservation rule.',[],key()),v=start(e,r.reviewers![0]);
  const packet=e.reviewStage(v.token),trace:Trace[]=[];
  for(const version of ['old','proposed'] as const)for(const page of packet[version])readTarget(e,v.token,version,page.id,trace);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the fictional rule.',key());
  e.publish(p.token,r.token,key());e.tasks.inspectResult(p.token,v.task);e.tasks.finish(p.token,'success','Published the local rule.',key());
 }
 const w=scope==='rules'?worker(e,m.memoir):editor(),changed=changedParent?[parent,leaf]:[leaf];
 for(const p of changed){prepare(e,w.token,p);e.prepareEdit(w.token,p);}
 if(scope==='structural')e.reorganizationProtect(w.token,changed,false,key());
 for(const p of changed){const page=e.page(p);e.draft(w.token,p,markdown(page.title,page.body+'\n\nThis clarification preserves the limits of the recorded check.'),key());}
 for(const p of changed)e.prepareEdit(w.token,p);
 const r=e.review(w.token,'Clarify the account','Keep the recorded observation within its original scope.',[],key()),v=start(e,r.reviewers![0]);
 const packet=e.reviewStage(v.token);assert.equal(packet.reviewScope,scope);
 return {...f,path,leaf,parent,w,r,v,packet};
}
function call(e:Engine,token:string,version:Version,page:string,trace:Trace[]){
 const result=e.reviewPage(token,version,page);
 trace.push({version,page:e.page(page).name,status:result.status,credited:('creditedPreparation' in result?result.creditedPreparation??[]:[]).map(p=>e.page(p.id).name)});
 return result;
}
function readTarget(e:Engine,token:string,version:Version,page:string,trace:Trace[]){
 let result=call(e,token,version,page,trace);
 if(result.status==='withheld'){
  for(const p of result.missing)readTarget(e,token,version,p.id,trace);
  result=call(e,token,version,page,trace);
 }
 assert.ok(['delivered','already_delivered'].includes(result.status));
 return result;
}

for(const scope of ['structural','rules'] as const)test(`${scope} review starts directly on the required path and credits unchanged ancestors`,t=>{
 const traces:{eager:Trace[];target:Trace[];guided:Trace[]}={eager:[],target:[],guided:[]};
 for(const route of ['eager','target','guided'] as const){
  const f=fixture(scope),{e,v,packet,path}=f,trace=traces[route];try{
   assert.deepEqual(packet.preparationRequired.old.map(p=>p.id),path.slice(0,-1));
   assert.deepEqual(packet.preparationRequired.proposed,packet.preparationRequired.old);
   assert.deepEqual(packet.firstReads,path.map(page=>({page,version:'old'})));
   assert.deepEqual(e.reviewStage(v.token).firstReads,packet.firstReads);
   assert.throws(()=>e.reviewVerdict(v.token,f.r.token,true,checks,key()),{code:'review_pages_unread'});
   if(route==='guided')for(const {version,page} of packet.firstReads)
    assert.equal(call(e,v.token,version,page,trace).status,'delivered');
   for(const version of ['old','proposed'] as const){
    if(route==='eager')for(const p of packet.preparationRequired[version])readTarget(e,v.token,version,p.id,trace);
    // Compare the full stage inventory, not only revision-based readingRequired.
    for(const p of packet[version]){
     if(route!=='guided'||!packet.firstReads.some(step=>step.version===version&&step.page===p.id))readTarget(e,v.token,version,p.id,trace);
    }
   }
   const settled=e.reviewStage(v.token);
   assert.deepEqual(settled.readingRequired,{old:[],proposed:[]});
   assert.equal('preparationNote' in settled,false);assert.deepEqual(settled.firstReads,[]);
   assert.equal(e.reviewVerdict(v.token,f.r.token,true,checks,key()).status,'awaiting_completion');
   e.tasks.finish(v.token,'success','Compared both fictional stage versions.',key());
   assert.equal(e.publish(f.w.token,f.r.token,key()).status,'published');
  }finally{e.close();}
 }
 assert.equal(traces.eager.length,12);assert.equal(traces.target.length,8);assert.equal(traces.guided.length,7);
 assert.equal(traces.eager.filter(p=>p.status==='already_delivered').length,5);
 assert.equal(traces.target.filter(p=>p.status==='already_delivered').length,0);
 for(const trace of Object.values(traces))assert.equal(trace.filter(p=>p.status==='delivered').length,7,'Both routes receive five ancestor bodies and both stage texts.');
 assert.deepEqual(traces.target.at(-1)?.credited,subjects.slice(0,-1).map(([title])=>title.toLowerCase().replaceAll(' ','-')));
 t.diagnostic(JSON.stringify({scope,traces}));
});

test('target-first reading still withholds an unchanged ancestor behind changed proposed preparation',()=>{
 const f=fixture('structural',true),{e,v,leaf,parent,path}=f,trace:Trace[]=[];try{
  readTarget(e,v.token,'old',leaf,trace);
  assert.deepEqual(e.reviewStage(v.token).firstReads,[{version:'proposed',page:parent}]);
  const blocked=call(e,v.token,'proposed',leaf,trace);assert.equal(blocked.status,'withheld');
  if(blocked.status!=='withheld')assert.fail('Changed preparation must block.');
  assert.deepEqual(blocked.missing.map(p=>p.id),path.slice(2,-1));
  assert.equal(blocked.nextRead.arguments.page,'autumn-session');
  assert.deepEqual(trace.at(-1)?.credited,['index','sessions']);
  const changed=readTarget(e,v.token,'proposed',parent,trace);assert.equal(changed.status,'delivered');
  const result=readTarget(e,v.token,'proposed',leaf,trace);assert.equal(result.status,'delivered');
  assert.deepEqual(trace.at(-1)?.credited,['bench-equipment','inspection-conditions']);
  assert.equal(e.reviewVerdict(v.token,f.r.token,true,checks,key()).status,'awaiting_completion');
 }finally{e.close();}
});

test('a fresh reviewer context must receive its own deep preparation',()=>{
 const f=fixture(),{e,v,leaf,path}=f,trace:Trace[]=[];try{
  readTarget(e,v.token,'old',leaf,trace);readTarget(e,v.token,'proposed',leaf,trace);
  e.tasks.handoff(v.token,'Continue the same review; prepare independently in the new context.',key());
  const fresh=start(e,v.task);assert.notEqual(fresh.session,v.session);e.reviewStage(fresh.token);
  const result=call(e,fresh.token,'proposed',leaf,trace);assert.equal(result.status,'withheld');
  if(result.status!=='withheld')assert.fail('Earlier context delivery supplies no fresh reading credit.');
  assert.deepEqual(result.missing.map(p=>p.id),path.slice(0,-1));assert.deepEqual(trace.at(-1)?.credited,[]);
  assert.throws(()=>e.reviewVerdict(fresh.token,f.r.token,true,checks,key()),{code:'review_pages_unread'});
 }finally{e.close();}
});
