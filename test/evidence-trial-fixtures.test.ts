import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fictionalSubscriptionTrial} from '../tools/fictional-subscription-trial.ts';
import {boundedEvidenceTrial} from '../tools/bounded-evidence-trial.ts';
import {sourcePassagesTrial} from '../tools/source-passages-trial.ts';
import {openUnitEngine} from '../src/unit.ts';
import {HostState} from '../src/host-state.ts';
import {digest} from '../src/store.ts';
import {venueSourceText} from '../src/trial-checks.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
import {prepare} from './preparation.ts';

const key=()=>crypto.randomUUID();
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
function configuration(root:string){
 const runtime=json(new URL('../runtime.json',import.meta.url).pathname);
 runtime.workloads.scribe.model='gpt-6.2-sol';
 writeFileSync(join(root,'runtime.json'),JSON.stringify(runtime));
 const path=join(root,'processing.json');
 writeFileSync(path,JSON.stringify({version:1,runtime:'runtime.json',privateStateRoot:'no-provider-state',resource:'simulation',accounting:{kind:'configured-per-call',microdollars:1},
  limits:{maxRuns:1,maxCalls:32,maxCallsPerRun:32,contextCeiling:100000,responseReserve:4096,durationMs:null,recoveryIntervalMs:1000}}));
 return path;
}
function inspect(output:string,check:(e:ReturnType<typeof openUnitEngine>,manifest:any)=>void){
 const e=openUnitEngine(join(output,'unit')),host=new HostState(join(output,'resources.sqlite'));
 try{
  e.attachResourceState(host);e.attachFeedbackState(host);
  const manifest=json(join(output,'manifest.json')),unit=e.store.unit!;
  assert.equal(existsSync(join(output,'source')),false,'Evidence must not copy the source checkout');
  assert.equal(manifest.memoir,unit.memoir);assert.equal(manifest.index,unit.ordinary.root);
  assert.deepEqual(e.store.list('memoir').filter(m=>m.id!=='system').map(m=>m.id).sort(),[unit.memoir,unit.editor.scope].sort());
  assert.equal(e.store.list('resource').length,0);assert.equal(e.resource('simulation')!.data.available,true);
  assert.equal(e.store.list('runner').length,0,'prepare must never launch inference');
  assert.equal(e.store.list('publication').length,0,'prepare retains intake/drafts without claiming a publication');
  const credential=e.store.list('credential').find(c=>c.memoir===unit.memoir&&e.store.get(c.data.account)?.data.owner===true);assert.ok(credential);
  const session=e.store.list('session').find(s=>s.data.role==='external')!;
  assert.equal(e.store.get(session.data.accountCredentialHash)!.memoir,unit.memoir);
  const reader=e.createCredential(unit.memoir,'Fresh ordinary reader'),outside=e.contexts.open(reader.token,key());prepare(e,outside.token,outside.entry);
  assert.throws(()=>e.read(outside.token,unit.editor.root),{code:'unavailable'});
  check(e,manifest);
 }finally{e.close();host.close();}
}

test('fictional venue preparation owns native intake without opening provider state',async()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-venue-seed-')),output=join(root,'trial');configuration(root);
 assert.equal(await fictionalSubscriptionTrial(join(root,'no-provider-state'),output,join(root,'runtime.json'),'prepare'),true);
 assert.equal(existsSync(join(root,'no-provider-state')),false);
 inspect(output,(e,m)=>{
  const batch=e.store.get(m.request)!;
  assert.equal(batch.data.sources[0],m.source);assert.deepEqual(batch.data.sources.map((id:string)=>e.store.get(id)!.data.content),[venueSourceText,batch.data.items[0].text]);
  assert.equal(e.store.get(m.task)!.data.batch,m.request);assert.equal(e.store.list('draft').length,0);
 });
});

test('bounded continuation prepares eight real provisional drafts and a fresh same-task successor',async()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-bounded-seed-')),output=join(root,'trial');
 await boundedEvidenceTrial('prepare',configuration(root),output);
 inspect(output,(e,m)=>{
  const original=json(join(output,'source.json')).content;
  assert.equal(e.store.get(m.source)!.data.content,original);assert.ok(original.length>23000);
  assert.match(e.store.get(m.request)!.data.items[0].text,new RegExp(m.source));
  assert.equal(e.store.get(m.request)!.state,'pending');assert.equal(e.store.get(m.task)!.state,'pending');
  const drafts=e.store.list('draft',{state:'active'});assert.equal(drafts.length,8);
  assert.ok(drafts.some(d=>d.data.body.includes('It certified the gauge for external use.')),'unsupported seed stays provisional');
  const next=e.tasks.start(m.task,key(),key());for(const p of [next.entry,...next.required])prepare(e,next.token,p);
  assert.equal(e.store.get(`${next.session}:source:${m.source}`),undefined,'no inherited full-source credit');
  prepare(e,next.token,m.index);assert.equal(e.draftRead(next.token,m.index).status,'delivered');
  const page=e.draftRead(next.token,m.children[0]);assert.equal(page.status,'delivered');assert.match(page.markdown!,/extension also applies on Saturday/);
  assert.equal(e.sourceRead(next.token,m.source).content,original);assert.ok(e.store.get(`${next.session}:source:${m.source}`));
  e.prepareEdit(next.token,m.index);
 });
});

test('passage trial retains one archive larger than context and fresh scoped delivery on a native task',async()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-passage-seed-')),output=join(root,'trial');
 await sourcePassagesTrial('prepare',configuration(root),output);
 inspect(output,(e,m)=>{
  const content=e.store.get(m.source)!.data.content;assert.equal(digest(content),m.contentSha256);assert.ok(m.sourceTokens>m.contextCeiling);
  const request=e.store.get(m.request)!;assert.match(request.data.items[0].text,new RegExp(m.source));assert.equal(request.state,'pending');
  const s=e.tasks.start(m.task,key(),key());for(const p of [s.entry,...s.required])prepare(e,s.token,p);
  const part=e.sourcePassage(s.token,m.source,m.contentSha256,0,1000);
  assert.equal(part.text,content.slice(0,1000));assert.equal(e.store.get(`${s.session}:source:${m.source}`),undefined);
  assert.equal(e.store.list('source-passage',{actor:s.session}).length,1);assert.equal(e.store.list('draft').length,0);
  enrollDogfood(e,s.session);e.unsent.add(s.token,m.memoir,{kind:'feedback',text:'Scripted fixture checks native source delivery and feedback retention; no model inference was used.'},key());
  e.tasks.handoff(s.token,'The scripted check read one bounded original passage. No facts were integrated or published.',key());
  assert.equal(e.feedbackStore.list('developer-feedback').length,1);assert.equal(e.store.list('developer-feedback').length,0);
  assert.equal(e.store.list('publication').length,0);
 });
});
