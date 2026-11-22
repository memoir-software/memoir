import {openUnitEngine} from '../src/unit-engine.ts';
import {dirname} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/core.ts';
import { MemoirError } from '../src/store.ts';
import { setup,attachFixtureResources,prepare,worker,editor,workshopMarkdown,source as admit,sendMemory } from './helpers.ts';
const error=(code:string)=>(e:unknown)=>e instanceof MemoirError&&e.code===code;
test('one active session, durable handoff, fresh reading and terminal completion',()=>{
 const {e,m,path,hostPath}=setup();const t=worker(e,m.memoir);
 prepare(e,t.token,m.index);e.tasks.scratchpad(t.token,'The index is read; the next step is to report the scope.','scratch');
 assert.throws(()=>e.tasks.start(t.task,'second','second'),error('task_not_pending'));
 const handed=e.tasks.handoff(t.token,'Continue with the recorded scope.','handoff');assert.deepEqual(e.tasks.handoff(t.token,'Continue with the recorded scope.','handoff'),handed);
 e.close();const resumed=openUnitEngine(dirname(path));attachFixtureResources(resumed,hostPath);try{
 const next=resumed.tasks.start(t.task,'next','next');assert.match(next.scratchpad,/index is read/);assert.equal(next.assignment,'Integrate supplied fictional evidence and report the outcome.');
 assert.throws(()=>resumed.read(next.token,m.index),error('system_preparation'));prepare(resumed,next.token,next.entry);prepare(resumed,next.token,m.index);
 const finished=resumed.tasks.finish(next.token,'success','The workshop scope was inspected.','finish');assert.deepEqual(resumed.tasks.finish(next.token,'success','The workshop scope was inspected.','finish'),finished);
 assert.throws(()=>resumed.tasks.start(t.task,'later','later'),error('task_not_pending'));
 }finally{resumed.close();}
});
test('unknown usage pauses; replenishment does not clear an alarm',()=>{
 const {e,s,m}=setup();try{
 const t=worker(e,m.memoir);e.funding.recordUsage(t.task,'call',null);
 assert.throws(()=>e.funding.beforeCall(t.task),error('usage_unknown'));
 e.funding.recordUsage(t.task,'call',50);assert.ok(e.funding.beforeCall(t.task));e.funding.recordUsage(t.task,'call',50);
 assert.equal(e.store.get(t.task)!.data.spent,50);
 e.setResource('simulation',false);assert.throws(()=>e.funding.beforeCall(t.task),error('resource_pause'));
 // Ordinary page reading remains possible during a resource pause.
 prepare(e,s.token,m.index);e.setResource('simulation',true);assert.ok(e.funding.beforeCall(t.task));
 e.tasks.alarm(t.task,'Required context cannot be recovered.');e.fund(m.memoir,100,'topup');
 assert.throws(()=>e.funding.beforeCall(t.task),error('task_not_running'));
 }finally{e.close();}
});
test('publication, item confirmation and the finish with its reply are separate effects',()=>{
 const {e,m,s}=setup();try{
 const sent=sendMemory(e,s.token,'Retain the launch venue.',{source:{title:'Fictional owner statement',content:'The launch uses the Harbour Room.'}});
 const src={source:sent.sources[0]},req={request:sent.batch};const w=worker(e,m.memoir,req.request);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
 e.draft(w.token,m.index,workshopMarkdown('Index',`The launch uses the Harbour Room, according to the owner.[^1]\n\n[^1]: ${src.source} Statement.`),'d');
 const rev=e.review(w.token,'Save venue','Retain the supplied testimony.',[src.source],'r');e.publish(w.token,rev.token,'p');
 assert.equal(e.batches.wait(s.token,sent.batch).progress,'processing');
 e.batches.confirm(w.token,{item:1,result:'saved',pages:[m.index]},'confirm');
 assert.equal(e.tasks.status(w.task).state,'running');assert.equal(e.batches.wait(s.token,sent.batch).progress,'processing');
 e.tasks.finish(w.token,'success','Saved the supplied venue statement.','finish');assert.equal(e.batches.wait(s.token,sent.batch).progress,'completed');
 }finally{e.close();}
});
test('a relevant index page is a starting point: the scribe can place the memory deeper without editing the index (#402)',()=>{
 const {e,m,s}=setup();try{
 const seed=worker(e,m.memoir);prepare(e,seed.token,m.index);e.prepareEdit(seed.token,m.index);
 const setupPage=e.draft(seed.token,null,workshopMarkdown('Connection setup','Fictional notes on connecting assistants to this memoir.'),'seed-child').page;
 const opening=String((e.read(seed.token,m.index) as any).markdown).replace(/^---[\s\S]*?---\n#[^\n]*\n+/,'').trim();
 e.draft(seed.token,m.index,workshopMarkdown('Index',`${opening}\n\n[[connection-setup]] records how assistants were connected.`),'seed-index');
 e.prepareEdit(seed.token,setupPage);
 e.publish(seed.token,e.review(seed.token,'Seed','Fictional seed.',[],'seed-review').token,'seed-publish');
 e.tasks.finish(seed.token,'success','Seeded.','seed-finish');
 const indexRevision=e.store.get(m.index)!.data.revision;
 const sent=sendMemory(e,s.token,'A newly connected assistant completed a test save on 2026-10-17.',{source:{title:'Fictional connectivity check, 2026-10-17',content:'A test save from a newly connected assistant succeeded.'},pages:['index']});
 const src={source:sent.sources[0]},req={request:sent.batch};const w=worker(e,m.memoir,req.request);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);prepare(e,w.token,setupPage);e.prepareEdit(w.token,setupPage);
 e.draft(w.token,setupPage,workshopMarkdown('Connection setup',`Fictional notes on connecting assistants to this memoir.\n\nOn 2026-10-17 a newly connected assistant completed a test save.[^1]\n\n[^1]: ${src.source}`),'d');
 e.publish(w.token,e.review(w.token,'Record the test save','Placed below the index on the setup page.',[src.source],'r').token,'p');
 e.batches.confirm(w.token,{item:1,result:'saved',pages:[setupPage]},'confirm');
 e.tasks.finish(w.token,'success','Recorded on Connection setup rather than the index.','finish');
 assert.equal(e.store.get(m.index)!.data.revision,indexRevision);assert.equal(e.batches.wait(s.token,sent.batch).progress,'completed');
 }finally{e.close();}
});
test('a scribe\'s unsent items send nothing before its handoff or finish',()=>{
 const {e,m}=setup();try{
 const w=worker(e,m.memoir);e.unsent.add(w.token,m.memoir,{kind:'report',text:'The source leaves the frame date uncertain.'},'r');
 assert.deepEqual(e.store.list('batch'),[]);
 e.tasks.finish(w.token,'success','Reported the uncertain date.','finish');
 assert.deepEqual(e.store.list('batch').map(p=>[p.data.kind,p.data.items[0].text]),[['report','The source leaves the frame date uncertain.']]);
 }finally{e.close();}
});
test('editor continuation has no task allowance or last-funded session',()=>{
 const {e,m,s}=setup();try{const t=editor(e,m.memoir,s.token);assert.equal('lastSession' in t,false);e.tasks.scratchpad(t.token,'Investigate the fictional maintenance target before proposing changes.','plan');e.tasks.handoff(t.token,'Continue the unfinished investigation.','handoff');assert.equal(e.tasks.status(t.task).state,'pending');}finally{e.close();}
});
