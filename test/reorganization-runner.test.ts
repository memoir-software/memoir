import {setup as nativeSetup} from './helpers.ts';
import {attachFixtureResources} from './helpers.ts';
import {modelInputEvent} from '../src/model-input.ts';
import test from 'node:test';
import type {Dispatcher} from '../src/dispatcher.ts';
import assert from 'node:assert/strict';
import {createAssistantMessageEventStream,type Model,type Api,type AssistantMessage} from '@earendil-works/pi-ai';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {setup,worker,prepare,markdown,runWorker,sendReport,source as sourceFixture,dispatcher,type WorkerOptions,answerReport} from './helpers.ts';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {scriptedNames} from '../tools/scripted-names.ts';
import {resolveHandle} from '../src/handles.ts';
/** The engine and memoir whose names scripted calls use, as an AI's would. */
let naming:{e:Engine;memoir:string}|undefined;
const model:Model<Api>={id:'mock-structure',name:'Simulation',api:'openai-responses',provider:'simulation',baseUrl:'https://invalid.invalid',input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},reasoning:false,contextWindow:200000,maxTokens:1000};
const key=()=>crypto.randomUUID();
const checks={original:'Checked the retained fictional instruction.',preservation:'Kept its wording and source.',connections:'The introduction retains the route to the detail.'};
const call=(name:string,args:any)=>({name,arguments:args});
function stream(actions:((c:any)=>any)[]){let n=0,step=0;return (_:any,c:any)=>{const last=c.messages.findLast((m:any)=>m.role==='toolResult'),waiting=last?.role==='toolResult'&&last.toolName==='task_wait'?JSON.parse(last.content[0].text):null;const action=waiting?.processing?call('task_wait',{task:waiting.id}):actions[step++]?.(c);n++;assert.ok(action,'Unexpected scripted turn');const message:AssistantMessage={role:'assistant',content:[{type:'toolCall',id:'op-'+n,...action,arguments:naming?scriptedNames(naming.e,naming.memoir,action.arguments):action.arguments}],api:'openai-responses',provider:'simulation',model:model.id,usage:{input:100,output:10,cacheRead:0,cacheWrite:0,totalTokens:110,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'toolUse',timestamp:Date.now()};const out=createAssistantMessageEventStream();out.push({type:'done',reason:'toolUse',message});return out;};}

for(const timing of ['reopen','before-yield','abandon-settled','abandon-before-yield'] as const)test(`mock reviewer retains its intact conversation across corrections (${timing})`,async()=>{
 const f=nativeSetup(undefined,{systemPages:loadSystem()}),path=f.path,m=f.m;let e=f.e;naming={e,memoir:m.memoir};
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);const original='Retained fictional teaching observations. '.repeat(220);e.prepareEdit(seed.token,m.index);e.draft(seed.token,m.index,markdown('Index',original),key());const seedReview=e.review(seed.token,'Seed','Fictional fixture.',[],key());e.publish(seed.token,seedReview.token,key());e.tasks.finish(seed.token,'success','Saved.',key());
 const task=e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!;const writer=e.tasks.start(task,key(),key());prepare(e,writer.token,writer.entry);for(const required of writer.required)prepare(e,writer.token,required);prepare(e,writer.token,m.index);e.tasks.scratchpad(writer.token,'Preserve the observations while reviewing a clarification.',key());e.reorganizationCheck(writer.token,checks,key());e.reorganizationProtect(writer.token,[m.index],false,key());e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',original+'\n\nA proposed clarification.'),key());const first=e.review(writer.token,'Clarify','Review clarification.',[],key());const reviewer=first.reviewers![0];let current=first.token;let resumeObserved=false;
 const actions=[...['sys_index','sys_evidence','sys_task-work','sys_reviewer'].map(page=>()=>call('read',{page})),()=>call('review_stage',{}),()=>call('review_page',{version:'old',page:m.index}),()=>call('review_page',{version:'proposed',page:m.index}),()=>call('review_verdict',{review:first.token,approved:false,findings:checks}),
 (c:any)=>{assert.ok(c.messages.some((x:any)=>x.role==='toolResult'&&x.toolName==='review_verdict'&&resolveHandle(e.store,JSON.parse(x.content[0].text).review)===first.token));resumeObserved=true;return call('review_stage',{});},()=>call('review_page',{version:'proposed',page:m.index}),()=>call('review_verdict',{review:current,approved:true,findings:checks}),()=>call('task_finish',{outcome:'success',completion:'Examined the revised clarification in the same conversation.'})];
 const options:WorkerOptions={model,thinkingLevel:'medium',stream:stream(actions),maxCalls:24,contextCeiling:100000,charge:()=>0};
 const revise=()=>{e.prepareEdit(writer.token,m.index);e.draft(writer.token,m.index,markdown('Index',original+'\n\nThe clarification remains a proposal.'),key());current=e.review(writer.token,'Clarify carefully','Preserve the qualification.',[],key()).token;};
 let race=false;const off=e.onWorkChange(()=>{if(timing.endsWith('before-yield')&&!race&&e.tasks.status(reviewer).state==='waiting_revision'){race=true;if(timing==='abandon-before-yield')e.reorganizationAbandon(writer.token,'Unable to repair the proposal.',key());else revise();}});
 let supervisor:Dispatcher|undefined;
 try{const continuedBeforeYield=timing==='before-yield';
 const firstRun=await runWorker(e,reviewer,options);assert.equal(firstRun.state,timing==='abandon-before-yield'?'stopped':'waiting_revision');assert.equal(firstRun.calls,continuedBeforeYield?12:8);off();
 if(timing.startsWith('abandon')){if(timing==='abandon-settled')e.reorganizationAbandon(writer.token,'Unable to repair the proposal.',key());assert.equal(e.tasks.status(reviewer).state,'stopped');assert.equal(e.store.list('runner',{parent:reviewer,state:'waiting_revision'}).length,0);assert.equal(e.store.get(firstRun.run)!.state,'stopped');assert.equal(e.store.get(reviewer)!.data.completion,null);return;}const session=e.tasks.status(reviewer).session;
 const inputs=()=>e.store.db.prepare("SELECT * FROM events WHERE subject=? AND type='model_request' ORDER BY seq").all(reviewer).map(ev=>modelInputEvent(e.store.db,{...ev,data:JSON.parse(String(ev.data))} as any).messages);
 if(timing==='reopen'){const snapshots=[e.store.reads,e.store.writes];await new Promise(r=>setTimeout(r,10));assert.deepEqual([e.store.reads,e.store.writes],snapshots);e.close();e=new Engine(path,undefined,{unit:f.unit});attachFixtureResources(e,e.databasePath+'.host.sqlite');naming={e,memoir:m.memoir};revise();}else assert.equal(race,true);
 const errors:unknown[]=[];let resumes=0;supervisor=dispatcher(e,undefined,async(t,r)=>{resumes++;return runWorker(e,t,{...options,resumeRun:r});},(_,error)=>errors.push(error));await supervisor.reconcile();await supervisor.idle();assert.deepEqual(errors,[]);assert.equal(resumes,continuedBeforeYield?0:1);assert.equal(resumeObserved,true);assert.equal(e.tasks.status(reviewer).state,'approved');assert.equal(e.store.list('session',{parent:reviewer}).length,1);assert.equal(e.store.list('runner',{parent:reviewer}).length,1);const completed=e.store.get(firstRun.run)!;assert.equal(completed.data.session,session);const sent=inputs();assert.deepEqual(sent[8]!.slice(0,sent[7]!.length),sent[7],'the resumed request continues the same conversation');assert.equal(completed.data.calls,12);assert.equal(e.store.list('verdict',{parent:reviewer}).length,2);
 e.publish(writer.token,current,key());assert.equal(e.tasks.status(reviewer).state,'finished');const counts=[e.store.reads,e.store.writes];await new Promise(r=>setImmediate(r));await supervisor.idle();const idle=[e.store.reads,e.store.writes];await new Promise(r=>setTimeout(r,10));assert.deepEqual([e.store.reads,e.store.writes],idle);assert.ok(idle[0]>=counts[0]);
 }finally{off();supervisor?.dispose();e.close();}
});
