import {fixtureEditor} from '../tools/fixture-editor.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {shortHandles,longIds} from '../src/handles.ts';
import { setup, prepare, worker ,fixtureScribe,sendMemory,markdown} from './helpers.ts';
import { MemoirError, row } from '../src/store.ts';
import { workerTools } from '../src/runner.ts';

test('missing system preparation returns readable page identities without granting credit',()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Fictional preparation test.'},'worker');
  const s=e.tasks.start(t.task,'context','start');
  assert.throws(()=>e.read(s.token,m.index),error=>{
   assert.ok(error instanceof MemoirError);assert.equal(error.code,'system_preparation');
   const data=JSON.parse(error.message);assert.deepEqual(data.missing.map((p:any)=>p.id),['sys_index','sys_report']);
   assert.deepEqual(data.nextRead,{operation:'read',arguments:{page:'sys_index'}});return true;
  });
  assert.equal(e.preparationStatus(s.token,s.entry).every(p=>!p.delivered),true);
  e.read(s.token,'sys_index');e.read(s.token,'sys_report');assert.equal(e.read(s.token,m.index).status,'delivered');
 }finally{e.close();}
});

test('worker task inspection stays small as retained evidence grows',async()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Fictional status test.'},'worker');
  const s=e.tasks.start(t.task,'context','start');
  const tool=workerTools(e,s.token).find(t=>t.name==='task_inspect')!;
  const inspect=()=>tool.execute('inspection',{task:t.task});
  const before=await inspect();
  for(let i=0;i<100;i++)e.store.event(m.memoir,'worker','memoir',t.task,'test_evidence',{body:'x'.repeat(1000)},e.now());
  const after=await inspect();assert.deepEqual(after,before);
  const body=after.content.find(c=>c.type==='text');assert.ok(body&&body.type==='text');assert.equal('events' in JSON.parse(body.text),false);
  prepare(e,s.token,s.entry);
  assert.equal(e.tasks.inspect(s.token,t.task).events!.filter(ev=>ev.type==='test_evidence').length,100);
 }finally{e.close();}
});

test('worker result omits working text, preserves the complete outcome and offers explicit details',async()=>{
 const {e,m}=setup();try{
  const assignment='Investigate the fictional workshop. '.repeat(300);
  const t=fixtureScribe(e,m.memoir,{assignment},'worker');
  const s=e.tasks.start(t.task,'context','start');prepare(e,s.token,s.entry);
  const observer=worker(e,m.memoir);
  const tool=workerTools(e,observer.token).find(t=>t.name==='task_inspect')!;
  const inspect=async(full=false)=>{const r=await tool.execute(crypto.randomUUID(),{task:t.task,full});return JSON.parse((r.content[0] as any).text);};
  const before=await inspect(),scratchpad='Supported finding; follow-up remains. '.repeat(300);
  e.tasks.scratchpad(s.token,scratchpad,'scratchpad');
  assert.deepEqual(await inspect(),before);
  const completion='No page change was needed. The workshop date remains unverified; ask its coordinator before making plans.';
  e.tasks.finish(s.token,'partial',completion,'finish');
  const result=await inspect();
  assert.equal(result.outcome,'partial');assert.equal(result.completion,completion);
  // A no-change finish publishes nothing; its completion is the record (#808).
  assert.deepEqual(result.publications,[]);
  for(const field of ['assignment','scratchpad','handoff','events'])assert.equal(field in result,false);
  assert.deepEqual(result.moreDetails,{operation:'task_inspect',arguments:{task:shortHandles(e.store,t.task),full:true},adds:'assignment, scratchpad, handoff and funding'});
  const full=await inspect(true);assert.equal(full.assignment,assignment);assert.equal(full.scratchpad,scratchpad);
  assert.equal(full.completion,completion);assert.equal('events' in full,false);
  assert.ok(JSON.stringify(result).length<1000);
  assert.ok(JSON.stringify(full).length>20000);
 }finally{e.close();}
});

test('result publication discovery is bounded and leaves full evidence on demand',()=>{
 const {e,m}=setup();try{
  const t=fixtureScribe(e,m.memoir,{assignment:'Inspect fictional history.'},'worker');
  const s=e.tasks.start(t.task,'context','start');prepare(e,s.token,s.entry);
  for(let i=0;i<25;i++)e.store.put(row('publication',`pub-${String(i).padStart(2,'0')}`,m.memoir,{candidate:'x'.repeat(50000)},'memory',t.task));
  const r=e.tasks.inspectResult(s.token,t.task);
  assert.equal(r.publications.length,20);
  assert.deepEqual(r.morePublications,{operation:'task_history',arguments:{task:t.task,type:'publication'}});
  assert.ok(JSON.stringify(r).length<1500);
 }finally{e.close();}
});

// #764: an assignment can gate on a batch ID; task_inspect resolves it to its
// handling task, progress and publications in the scribe's own memoir only.
test('task_inspect resolves a batch of its own memoir to its handling and publications',async()=>{
 const {e,m,s}=setup();try{
  const item='Fictional testimony: the kiln cools overnight.';
  const {batch,sources:[source]}=sendMemory(e,s.token,item);
  const later=fixtureEditor(e,m.memoir,`Inspect handling of batch ${batch}.`);
  const r=e.tasks.start(later.task,crypto.randomUUID(),crypto.randomUUID());prepare(e,r.token,r.entry);for(const p of r.required)prepare(e,r.token,p);
  const tool=workerTools(e,r.token,'editor').find(t=>t.name==='task_inspect')!;
  const inspect=async(task:string)=>JSON.parse(((await tool.execute(crypto.randomUUID(),{task})).content[0] as any).text);
  const queued=await inspect(batch);
  assert.equal(queued.batch,batch);assert.equal(queued.kind,'report');assert.equal(queued.progress,'queued');assert.equal('task' in queued,false);
  const w=worker(e,m.memoir,batch);
  const packet=e.batches.read(w.token);assert.equal(packet.complete,true);
  const report=longIds(e.store,JSON.parse(packet.text));
  assert.equal(report.kind,'report');assert.equal(report.items[0].text,item);
  assert.equal(e.sourceRead(w.token,source).content,item);
  prepare(e,w.token,m.index);
  assert.deepEqual([(await inspect(batch)).progress,(await inspect(batch)).task],['processing',shortHandles(e.store,w.task)]);
  const opening='This workshop record helps volunteers distinguish equipment observations from instructions to operate it. A report about cooling describes what someone has observed or been told; it does not establish a safe temperature or grant permission to open a kiln. Keeping the source beside the observation lets later readers check the testimony before using it in a plan. The record separates that attributed account from any conditions that still need verification, so a future contributor can add a measured temperature or a revised instruction without silently changing what the original witness said.';
  const body=`${opening}\n\nThe supplied testimony says the kiln cools overnight.[^1]\n\n[^1]: ${source} Statement.`;
  e.prepareEdit(w.token,m.index);e.draft(w.token,m.index,markdown('Index',body),crypto.randomUUID());
  const published=e.publish(w.token,e.review(w.token,'Save kiln','Preserve supplied testimony.',[source],crypto.randomUUID()).token,crypto.randomUUID()).publication;
  assert.equal(e.page(m.index).body,body);
  assert.deepEqual(e.publicationRead(w.token,published).sources,[source]);
  e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index]},crypto.randomUUID());
  const reply='Saved the kiln note. REPLY-ONLY-MARKER';
  e.tasks.finish(w.token,'success',reply,crypto.randomUUID());
  assert.ok(e.batches.wait(s.token,batch).reply!.includes(reply));
  assert.equal(e.store.list('publication',{parent:w.task}).length,1);
  assert.equal(Number(e.store.db.prepare("SELECT count(*) AS n FROM events WHERE subject=? AND type='reply'").get(w.task)!.n),1);
  assert.equal(e.credited(e.session(r.token),e.page(m.index)),false);
  const done=await inspect(batch);
  assert.equal(e.credited(e.session(r.token),e.page(m.index)),false,'Status inspection supplies no current-page credit.');
  assert.deepEqual(done,{batch,kind:'report',sent:done.sent,task:shortHandles(e.store,w.task),progress:'completed',outcome:'success',published:[{publication:shortHandles(e.store,published),pages:['index']}]});
  // Neither the sender's items nor the reply addressed to the sender.
  assert.doesNotMatch(JSON.stringify(done),/kiln|REPLY-ONLY-MARKER/);
  assert.ok(JSON.stringify(done).length<1000);
  // A known private batch in this same unit must be indistinguishable from missing.
  prepare(e,r.token,m.index);
  const privateText='PRIVATE-EDITOR-ITEM';
  e.unsent.add(r.token,m.editor,{kind:'report',text:privateText},crypto.randomUUID());
  const privateBatch=e.unsent.sendNow(r.token,crypto.randomUUID(),m.editor).batches[0].batch;
  assert.equal(e.store.get(privateBatch)!.memoir,m.editor);
  assert.equal(e.store.get(privateBatch)!.data.items[0].text,privateText);
  const ordinary=worker(e,m.memoir),ordinaryTool=workerTools(e,ordinary.token).find(t=>t.name==='task_inspect')!;
  const denied=async(task:string)=>{try{await ordinaryTool.execute(crypto.randomUUID(),{task});assert.fail('Expected unavailable');}catch(error:any){assert.equal(error.code,'unavailable');return error.message;}};
  assert.equal(await denied(privateBatch),await denied('b-missing'));
  // A separate unit also cannot resolve it.
  const independent=setup(),foreign=worker(independent.e,independent.m.memoir);
  const outside=workerTools(independent.e,foreign.token).find(t=>t.name==='task_inspect')!;
  try{
   const refusal=async(task:string)=>{try{await outside.execute(crypto.randomUUID(),{task});assert.fail('Expected unavailable');}catch(error:any){assert.equal(error.code,'unavailable');return error.message;}};
   assert.equal(await refusal(batch),await refusal('b-missing'));
  }finally{independent.e.close();}
 }finally{e.close();}
});
