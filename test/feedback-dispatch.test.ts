import test from 'node:test';
import assert from 'node:assert/strict';
import type {Engine,Context} from '../src/engine/core.ts';
import {FeedbackDispatch,feedbackDispatchLimits} from '../src/feedback-dispatch.ts';
import {configuredFeedback,feedbackConfiguration,type FeedbackTransport} from '../src/feedback-transport.ts';
import {markRestoredFeedbackUncertain,type FeedbackPayload} from '../src/feedback-delivery.ts';
import {enrollDogfood,recordFeedback} from '../src/test-feedback.ts';
import {setup} from './helpers.ts';
const key=()=>crypto.randomUUID(),repository='fictional/private';
const issue=(p:FeedbackPayload,n=1)=>({number:n,title:p.title,body:p.body,html_url:`https://github.com/${repository}/issues/${n}`});
function transport(change:Partial<FeedbackTransport>={}):FeedbackTransport{return {privateRepository:async()=>true,create:async(_r,p)=>issue(p),lookup:async()=>[],...change};}
const queue=(e:Engine)=>e.feedbackStore.list('feedback-delivery');
function submit(e:Engine,session:string,text='Purpose-written fictional feedback'){enrollDogfood(e,session);return recordFeedback(e,e.store.get<Context>(session)!,text).feedback;}
const pause=()=>new Promise<void>(r=>setImmediate(r));
async function until(fn:()=>boolean){const start=Date.now();while(!fn()){if(Date.now()-start>60_000)throw Error('Fixture timeout');await pause();}}
test('claim precedes all requests; unknown POST never automatically recreates, and changed configuration cannot redirect',async()=>{
 const {e,s}=setup();let posts=0;const id=submit(e,s.session);
 let d=new FeedbackDispatch(e.feedbackStore,{repository},transport({privateRepository:async repo=>{
  const r=e.feedbackStore.get(`feedback-delivery:${id}`)!;assert.equal(r.state,'attempting');assert.equal(r.data.repository,repo);assert.equal(e.feedbackStore.db.isTransaction,false);return true;
 },create:async()=>{posts++;assert.equal(queue(e)[0].data.attempts,1);throw Error('SECRET remote timeout');}}));
 try{
  await d.wake();assert.equal(queue(e)[0].state,'uncertain');assert.equal(posts,1);d.stop();
  d=new FeedbackDispatch(e.feedbackStore,{repository:'fictional/changed'},transport({lookup:async repo=>{assert.equal(repo,repository);return [];},create:async()=>assert.fail('Never recreate')}));
  await d.wake();await d.wake();assert.equal(queue(e)[0].state,'uncertain');assert.equal(queue(e)[0].data.reason,'lookup_no_match');assert.equal(d.metrics.lookups,1);
  assert.doesNotMatch(JSON.stringify(queue(e)),/SECRET/);
  submit(e,s.session,'New independent report');await d.wake(); // new work can progress using new repo
  assert.equal(queue(e)[1].state,'uncertain'); // deliberate fake create throw, isolated
 }finally{d.stop();await d.idle();e.close();}
});

for(const scenario of ['exact','zero','edited','ambiguous','malformed'] as const)test(`interrupted create reconciliation: ${scenario}`,async()=>{
 const {e,s}=setup();submit(e,s.session);const r=queue(e)[0];r.state='attempting';r.data.repository=repository;r.data.attempts=1;e.feedbackStore.put(r);
 const exact=issue(r.data.payload),values=scenario==='exact'?[exact]:scenario==='zero'?[]:scenario==='edited'?[{...exact,body:'changed'}]:scenario==='ambiguous'?[exact,issue(r.data.payload,2)]:[{number:1}];
 const d=new FeedbackDispatch(e.feedbackStore,{repository},transport({lookup:async()=>values,create:async()=>assert.fail('No POST during recovery')}));
 try{await d.wake();assert.equal(queue(e)[0].state,scenario==='exact'?'delivered':'uncertain');assert.equal(d.metrics.creates,0);}finally{d.stop();e.close();}
});

test('preflight failures retry only at bounded due times, stop after three, and later pending work is independent',async()=>{
 const {e,s}=setup();let now=Date.now(),gets=0;submit(e,s.session);
 const d=new FeedbackDispatch(e.feedbackStore,{repository},transport({privateRepository:async()=>{gets++;throw Error('PRIVATE CREDENTIAL FAILURE');},create:async()=>assert.fail('No POST')}),()=>now);
 try{
  await d.wake();assert.equal(gets,1);assert.equal(queue(e)[0].state,'pending');await d.wake();assert.equal(gets,1);
  now+=feedbackDispatchLimits.retryMs;await d.wake();assert.equal(gets,2);
  now+=feedbackDispatchLimits.retryMs*2;await d.wake();assert.equal(gets,3);assert.equal(queue(e)[0].state,'blocked');assert.equal(queue(e)[0].data.attempts,0);
  submit(e,s.session,'Independent');await d.wake();assert.equal(gets,4);assert.equal(queue(e)[1].state,'pending');
 }finally{d.stop();e.close();}
});

test('restored host feedback stays uncertain until an exact existing issue is reconciled, without POST',async()=>{
 const {e,s}=setup();submit(e,s.session);const pending=queue(e)[0];
 e.feedbackStore.transaction(()=>assert.equal(markRestoredFeedbackUncertain(e.feedbackStore.db),1));
 assert.equal(queue(e)[0].state,'uncertain');assert.equal(queue(e)[0].data.reason,'restored');
 const d=new FeedbackDispatch(e.feedbackStore,{repository},transport({lookup:async()=>[issue(pending.data.payload)],create:async()=>assert.fail('Restore must not POST')}));
 try{await d.wake();assert.equal(queue(e)[0].state,'delivered');assert.equal(d.metrics.creates,0);}finally{d.stop();e.close();}
});

test('wake between empty pass completion and promise cleanup is not stranded',async()=>{
 const {e,s}=setup();let creates=0;
 const d=new FeedbackDispatch(e.feedbackStore,{repository},transport({create:async(_r,p)=>issue(p,++creates)}));
 try{
  queueMicrotask(()=>{submit(e,s.session);void d.wake();});
  await d.wake();await d.idle();assert.equal(creates,1);assert.equal(queue(e)[0].state,'delivered');
 }finally{d.stop();await d.idle();e.close();}
});


test('admission during batch completion is processed without an extra hint or poll',async()=>{
 const {e,s}=setup();for(let i=0;i<feedbackDispatchLimits.batch;i++)submit(e,s.session,`Batch item ${i}`);
 let creates=0;let d:FeedbackDispatch;
 d=new FeedbackDispatch(e.feedbackStore,{repository},transport({create:async(_r,p)=>{
  creates++;if(creates===feedbackDispatchLimits.batch)queueMicrotask(()=>{submit(e,s.session,'Arrived during batch end');void d.wake();});
  return issue(p,creates);
 }}));
 try{await d.wake();await d.idle();assert.equal(creates,feedbackDispatchLimits.batch+1);assert.ok(queue(e).every(r=>r.state==='delivered'));}finally{d.stop();e.close();}
});

test('feedback configuration stays disabled unless a valid private repository is selected',()=>{
 assert.deepEqual(configuredFeedback(undefined),{status:'disabled'});assert.equal(configuredFeedback('/no/such/private/config').status,'configuration_unavailable');
 for(const config of [{repository:'https://github.com/x/y'},{repository:'x/y',token:'SECRET'},null])assert.throws(()=>feedbackConfiguration(config));
});
