import {fixtureScribe} from '../tools/fixture-scribe.ts';
import {fixtureEditor} from '../tools/fixture-editor.ts';
import {setupUnit as setup} from './native-helpers.ts';
/** Several reorganizations of one memoir run at once within the dispatcher's
 * capacity; per-page protection serializes only overlapping pages (#719). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {proseLength} from '../src/pages.ts';
import {worker,prepare,markdown} from './helpers.ts';
const key=()=>crypto.randomUUID();
const checks={original:'Checked the fictional original against retained supplied evidence; no outside claims.',preservation:'Compared all retained material and its qualifications.',connections:'Checked canonical placement and incoming local dependencies.'};
const indexContext='The fictional workshop keeps a numbered record of observations so volunteers can compare later changes with what was previously recorded. These entries are testimony about the workshop, not instructions for outside activity or a claim that every possible observation has been collected. Each number identifies a separate retained entry, even when several entries use the same description. The garden has its own route because planting work is consulted separately from the general workshop records. A shorter presentation must preserve those identities and their stated limitations.';
const privateContext='The workshop editor keeps numbered observations in its private memory so later tasks can understand what earlier work encountered. These records preserve the identity of each observation even where several use the same description. They are fictional testimony about earlier editorial work, not instructions to exclude future contributions or proof that a current problem has been repaired. A future editor can compare new evidence with these entries before choosing whether to revise a decision. Their organization may change, but the useful observations and their stated limitations must remain available.';
const gardenContext='The fictional garden log preserves planting observations for volunteers comparing successive visits. A numbered observation is retained evidence of its particular entry, not a recommendation to plant a certain crop or a guarantee about a future harvest. Entries can have the same description while remaining separately identifiable. The log supplies a focused route for garden work within the workshop, and any revision should retain both the observations and their qualifications. No season, species, yield or causal explanation is inferred from the numbering alone.';
const shedContext='The fictional tool shed holds the rakes used in the workshop garden. Its place in the workshop gives volunteers a separate route to the equipment context before they plan planting work. This record does not claim that all tools are present, that a particular rake is available today, or that someone has checked its condition. Those details would need their own observations. Keeping the equipment route separate lets the planting log remain about garden observations while preserving the limited fact supplied here: the shed holds rakes.';
const lines=(subject:string,n:number)=>Array.from({length:n},(_,i)=>`${subject} ${i}: a retained fictional workshop observation with its own context.`).join('\n\n');
const compact=(subject:string)=>'Each of the following entries is a retained fictional workshop observation with its own context: '+Array.from({length:130},(_,i)=>`${subject} ${i}`).join('; ')+'.';
/** An oversized index linking an oversized garden log: two size works. */
function twoOversized(f:ReturnType<typeof setup>){
  const {e,m}=f,w=worker(e,m.memoir);prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);
  const garden=e.draft(w.token,null,markdown('Garden log',gardenContext),key()).page;
  e.draft(w.token,m.index,markdown('Index',`${indexContext}\n\n[[${garden}]] keeps the garden log.\n\n`+lines('Record',130),e.store.get(m.index)!.data.requires),key());
  e.prepareEdit(w.token,garden);
  const r=e.review(w.token,'Retain records','Fixture contributes records.',[],key());e.publish(w.token,r.token,key());e.tasks.finish(w.token,'success','Saved records.',key());
  const grow=worker(e,m.memoir);prepare(e,grow.token,garden);e.prepareEdit(grow.token,garden);
  e.draft(grow.token,garden,markdown('Garden log',gardenContext+'\n\n'+lines('Planting',130)),key());
  e.publish(grow.token,e.review(grow.token,'Grow garden log','Retain the fictional planting records.',[],key()).token,key());e.tasks.finish(grow.token,'success','Saved planting records.',key());
  assert.equal(e.store.list('maintenance',{memoir:m.memoir,state:'pending'}).length,2);
  return garden;
}
const admissions=new Map<string,any>();
function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);admissions.set(task,{...s,task});return {...s,task};}
function plan(e:Engine,s:ReturnType<typeof start>,page:string){prepare(e,s.token,page);e.tasks.scratchpad(s.token,'Shorten the fictional page while preserving its route.',key());e.reorganizationCheck(s.token,checks,key());return e.reorganizationProtect(s.token,[page],false,key());}
function readSnapshot(e:Engine,token:string,version:'old'|'proposed',page:string){let r=e.reviewPage(token,version,page);if(r.status==='withheld'){for(const p of r.missing!)readSnapshot(e,token,version,p.id);r=e.reviewPage(token,version,page);}assert.ok(['delivered','already_delivered'].includes(r.status));}
/** One reviewer round reading exactly what review_stage requires. */
function assess(e:Engine,r:{reviewers?:string[];token:string}){
  const task=r.reviewers![0],v=e.store.get(task)!.data.activeSession?admissions.get(task):start(e,task),packet=e.reviewStage(v.token);
  for(const version of ['old','proposed'] as const)for(const page of packet.readingRequired[version])readSnapshot(e,v.token,version,page);
  e.reviewVerdict(v.token,r.token,true,checks,key());e.tasks.finish(v.token,'success','Checked the fictional stage.',key());
}
const sizeWork=(e:Engine,memoir:string)=>e.work.pending([memoir],[memoir]).pending.filter(w=>w.kind==='editor');

test('two automatic reorganizations of different pages in one memoir run and publish concurrently',()=>{
  const f=setup(),{e,m}=f;try{
    const garden=twoOversized(f);
    assert.equal(sizeWork(e,m.memoir).length,2,'both size works are ready at once');
    const launched=[0,1].map(()=>start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!));
    const [a0,b0]=launched;
    const targets=new Map([a0,b0].map(s=>[e.editor.attention(s.token).work!.page,s]));
    assert.deepEqual([...targets.keys()].sort(),[m.index,garden].sort());
    const a=targets.get(m.index)!,b=targets.get(garden)!;
    assert.equal(sizeWork(e,m.memoir).length,0);
    plan(e,a,m.index);plan(e,b,garden);
    e.prepareEdit(a.token,m.index);e.prepareEdit(b.token,garden);
    e.draft(a.token,m.index,markdown('Index',`${indexContext}\n\n[[${garden}]] keeps the garden log.\n\n${compact('Record')}`,e.store.get(m.index)!.data.requires),key());
    e.draft(b.token,garden,markdown('Garden log',gardenContext+'\n\n'+compact('Planting')),key());
    // The garden log's stage depends on its parent, which the other stage changes.
    const ra=e.review(a.token,'Shorten index','Keep the route to the garden log.',[],key()),rb=e.review(b.token,'Shorten garden log','Keep the planting summary.',[],key());
    assess(e,ra);assess(e,rb);
    const heldPage=e.store.get(garden),heldDrafts=e.store.list('draft',{actor:b.task});
    assert.equal(e.publish(a.token,ra.token,key()).status,'published');
    assert.throws(()=>e.publish(b.token,rb.token,key()),/task_preparation/);
    prepare(e,b.token,m.index);assert.throws(()=>e.publish(b.token,rb.token,key()),/stale_review/);
    assert.deepEqual(e.store.get(garden),heldPage,'both refusals preserve the exact published page');
    assert.deepEqual(e.store.list('draft',{actor:b.task}),heldDrafts,'both refusals retain the exact pending draft');
    e.prepareEdit(b.token,garden);
    const again=e.review(b.token,'Shorten garden log','Keep the planting summary under the shortened index.',[],key());assess(e,again);
    assert.equal(e.publish(b.token,again.token,key()).status,'published');
    for(const s of [a,b]){for(const child of e.store.list('task',{parent:s.task}))e.tasks.inspectResult(s.token,child.id);e.tasks.finish(s.token,'success','Shortened the fictional page.',key());}
    for(const [page,subject,context] of [[m.index,'Record',indexContext],[garden,'Planting',gardenContext]]){
      const body=e.store.get(page)!.data.body;assert.equal(body,context+'\n\n'+(page===m.index?'[[garden-log]] keeps the garden log.\n\n':'')+compact(subject));
      assert.ok(proseLength(body)<=4000);assert.deepEqual([...body.matchAll(new RegExp(subject+' (\\d+)', 'g'))].map(m=>Number(m[1])),Array.from({length:130},(_,i)=>i));
    }
  }finally{e.close();}
});

test('overlapping reorganizations meet per-page protection: the later one is refused on that page, and size work on it waits',()=>{
  const f=setup(),{e,m,s}=f;try{
    const garden=twoOversized(f);
    // A distinct synthetic rules condition starts a direct editor beside size work.
    const fixtureEdit1=fixtureEditor(e,e.session(s.token).memoir,'Group the garden log by season.',[],key());
    const deliberate=start(e,fixtureEdit1.task!);
    assert.deepEqual(plan(e,deliberate,garden).pages,[garden]);
    // Size work on the protected garden log waits; the index's does not.
    assert.deepEqual(sizeWork(e,m.memoir).map(w=>e.store.get(w.id)!.data.page),[m.index]);
    const held=e.store.list('maintenance',{memoir:m.memoir,state:'pending'}).find(r=>r.data.page===garden&&r.data.reason==='size')!;
    const tasksBefore=e.store.list('task').length;
    assert.throws(()=>e.editor.launch(m.memoir,{trigger:held.id},key()),{code:'editor_ineligible'});
    assert.equal(e.store.list('task').length,tasksBefore);assert.deepEqual(e.store.get(held.id),held);
    const automatic=start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!);
    assert.equal(e.editor.attention(automatic.token).work!.page,m.index);
    assert.deepEqual(e.editor.launch(m.memoir,{},key()),{task:null,status:'no_qualifying_activity'});
    assert.equal(e.store.list('task').length,tasksBefore+1);assert.deepEqual(e.store.get(held.id),held);
    // Overlap is refused page by page, naming the holding task.
    plan(e,automatic,m.index);
    assert.throws(()=>e.reorganizationProtect(automatic.token,[garden],false,key()),(error:any)=>error.code==='under_maintenance'&&JSON.parse(error.message).task===deliberate.task);
    assert.throws(()=>e.reorganizationProtect(deliberate.token,[m.index],false,key()),(error:any)=>error.code==='under_maintenance'&&JSON.parse(error.message).task===automatic.task);
    // Releasing the garden log lets its size work start.
    e.reorganizationAbandon(deliberate.token,'Seasons are not yet distinguishable.',key());
    assert.deepEqual(sizeWork(e,m.memoir).map(w=>w.id),[held.id]);
    const resumed=start(e,e.editor.launch(m.memoir,{trigger:held.id},key()).task!);assert.equal(e.editor.attention(resumed.token).work!.page,garden);
    assert.equal(e.store.get(held.id)!.data.editorTask,resumed.task);
  }finally{e.close();}
});

test('a stranded protection holds new reorganizations for recovery, naming its task',()=>{
  const f=setup(),{e,m,s}=f;try{
    const garden=twoOversized(f);
    const a=start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!);plan(e,a,m.index);
    e.tasks.failTask(a.task,'Simulated lost context.');
    assert.equal(sizeWork(e,m.memoir).length,0);
    assert.equal(e.editor.eligibility(m.memoir).eligible,false);
    assert.equal(e.editor.launch(m.memoir,{},key()).task,null);
    assert.ok(garden);
  }finally{e.close();}
});

test('the dispatcher starts concurrent reorganizations of one memoir only within its global capacity',async()=>{
  for(const capacity of [1,8]){
    const f=setup(),{e,m}=f;const held:(()=>void)[]=[],errors:unknown[]=[];
    try{
      twoOversized(f);
      const roles:string[]=[];
      const d=new Dispatcher(e,{memoirs:[m.memoir,m.editor],ordinary:[m.memoir],capacity,run:task=>{e.tasks.start(task,key(),key());roles.push(e.store.get(task)!.data.role);return new Promise<void>(resolve=>held.push(resolve));},onError:(_,error)=>errors.push(error)});
      try{
        await d.reconcile();
        assert.ok(held.length<=capacity);assert.deepEqual(errors,[]);
        assert.equal(roles.filter(r=>r==='editor').length,Math.min(capacity,2));
      }finally{d.dispose();for(const resolve of held)resolve();await d.idle();}
    }finally{e.close();}
  }
});

/** Two reorganizations, each holding the page the other next needs. */
function crossed(f:ReturnType<typeof setup>,before=()=>{}){
  const {e,m,s}=f,garden=twoOversized(f);before();
  const fixtureEdit2=fixtureEditor(e,e.session(s.token).memoir,'Group the garden log by season.',[],key());
  const deliberate=start(e,fixtureEdit2.task!);plan(e,deliberate,garden);
  const automatic=start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!);plan(e,automatic,m.index);
  return {garden,deliberate,automatic};
}
const refusal=(run:()=>unknown)=>{try{run();}catch(error:any){assert.equal(error.code,'under_maintenance');return JSON.parse(error.message);}assert.fail('Expected protection refusal');};

test('an editor waits on accessible work and refused protection holders, never itself or into a protection cycle (#765)',{timeout:60000},async t=>{
  const f=setup(),{e,m}=f;try{
    const {garden,deliberate,automatic}=crossed(f);
    await assert.rejects(e.tasks.childWait(automatic.token,automatic.task),/unavailable/);
    const independent=setup();try{const other=fixtureEditor(independent.e,independent.m.memoir,'Independent private work.',[],key());
      await assert.rejects(e.tasks.childWait(automatic.token,other.task),{code:'unavailable'});
    }finally{independent.e.close();}
    // Same-editor work is inspectable even before a protection refusal. Bound the probe.
    const cancel=new AbortController(),reason=new Error('End accessible-task probe');
    let earlySettled=false;const accessible=e.tasks.childWait(automatic.token,deliberate.task,read=>read(),cancel.signal).finally(()=>{earlySettled=true;});
    const aborted=assert.rejects(accessible,error=>error===reason);
    await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(earlySettled,false);cancel.abort(reason);await aborted;
    const refused=refusal(()=>e.reorganizationProtect(automatic.token,[garden],false,key()));
    assert.equal(refused.task,deliberate.task);assert.match(refused.next,/task_wait/);
    assert.deepEqual(refused.waitForMaintenance,[{page:garden,task:deliberate.task,revision:e.store.get(`freeze:${garden}`)!.data.revision}]);
    let settled:any;const waiting=e.tasks.childWait(automatic.token,deliberate.task,undefined,t.signal).then(r=>settled=r);
    await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(settled,undefined);
    // The holder, refused in turn, cannot wait back on the waiting task.
    const back=refusal(()=>e.reorganizationProtect(deliberate.token,[m.index],false,key()));
    await assert.rejects(e.tasks.childWait(deliberate.token,automatic.task),/maintenance_wait_cycle/);
    prepare(e,deliberate.token,m.index);
    assert.throws(()=>e.tasks.handoff(deliberate.token,'Wait for the index.',key(),back.waitForMaintenance),/maintenance_wait_cycle/);
    e.reorganizationAbandon(deliberate.token,'Seasons are not yet distinguishable.',key());
    e.tasks.finish(deliberate.token,'unable','Left the garden log unchanged.',key());
    assert.equal((await waiting as any).state,'finished');
    prepare(e,automatic.token,garden);assert.deepEqual(e.reorganizationProtect(automatic.token,[garden],false,key()).pages,[garden]);
  }finally{e.close();}
});

test('one protection refusal names every blocker, and a reorganization hands off waiting for them (#765)',()=>{
  const f=setup(),{e,m}=f;try{
    const w=worker(e,m.memoir);let extra='',unheld='';
    const {garden,deliberate,automatic}=crossed(f,()=>{
      prepare(e,w.token,m.index);e.prepareEdit(w.token,m.index);extra=e.draft(w.token,null,markdown('Tool shed',shedContext),key()).page;
      unheld=e.draft(w.token,null,markdown('Spare shed',shedContext.replaceAll('tool shed','spare shed').replaceAll('rakes','spades')),key()).page;
      e.draft(w.token,m.index,markdown('Index',e.store.get(m.index)!.data.body+`\n\n[[${extra}]] holds the tools.\n\n[[${unheld}]] holds spare spades.`,e.store.get(m.index)!.data.requires),key());
      e.prepareEdit(w.token,extra);e.prepareEdit(w.token,unheld);
      e.publish(w.token,e.review(w.token,'Shed','Add a fictional page.',[],key()).token,key());e.tasks.finish(w.token,'success','Added.',key());
    });
    // A third native editor holds the further page; no fabricated terminal owner.
    const third=start(e,fixtureEditor(e,m.memoir,'Inspect the tool shed.',[],key()).task);plan(e,third,extra);
    prepare(e,automatic.token,extra);prepare(e,automatic.token,garden);prepare(e,automatic.token,unheld);

    const refused=refusal(()=>e.reorganizationProtect(automatic.token,[unheld,garden,extra],false,key()));
    const waits=[{page:garden,task:deliberate.task,revision:e.store.get(`freeze:${garden}`)!.data.revision},{page:extra,task:third.task,revision:e.store.get(`freeze:${extra}`)!.data.revision}];
    assert.deepEqual(refused.waitForMaintenance,waits);
    assert.equal(e.store.get(`freeze:${unheld}`),undefined,'the refused call acquired no earlier free page');
    assert.equal(e.store.get(`freeze:${garden}`)!.actor,deliberate.task);assert.equal(e.store.get(`freeze:${extra}`)!.actor,third.task);
    e.tasks.handoff(automatic.token,'Protect the garden log and shed once released.',key(),refused.waitForMaintenance);
    assert.deepEqual(e.store.get(automatic.task)!.data.maintenanceWait,waits);
    assert.equal(e.tasks.status(automatic.task).waitingForMaintenance!.length,2);assert.ok(!e.tasks.runnable().includes(automatic.task));
    e.reorganizationAbandon(deliberate.token,'Seasons are not yet distinguishable.',key());
    assert.deepEqual(e.tasks.status(automatic.task).waitingForMaintenance!.map(w=>w.task),[third.task]);
    assert.ok(!e.tasks.runnable().includes(automatic.task));
    e.reorganizationAbandon(third.token,'Keep the supplied shed context unchanged.',key());
    assert.ok(e.tasks.runnable().includes(automatic.task));
  }finally{e.close();}
});

test('private size work stays pending behind a different editor protection, while distinct rules work can start',()=>{
  const f=setup(),{m,unit}=f;let e=f.e;try{
    const page=unit.editor.root,w=start(e,fixtureScribe(e,m.editor,{assignment:'Retain fictional numbered observations in editor memory.'}).task);
    prepare(e,w.token,page);e.prepareEdit(w.token,page);
    e.draft(w.token,page,markdown('Index',privateContext+'\n\n'+lines('Record',130)),key());
    e.publish(w.token,e.review(w.token,'Retain private observations','Keep their fictional scope and numbering.',[],key()).token,key());e.tasks.finish(w.token,'success','Retained.',key());
    const size=e.editor.candidates(m.memoir).find(w=>w.kind==='size')!;assert.equal(size.memoir,m.editor);assert.equal(size.page,page);
    const protector=start(e,fixtureEditor(e,m.editor,'Inspect retained private observations.',[],key()).task);plan(e,protector,page);
    const pending=e.store.get(size.id)!,freeze=e.store.get(`freeze:${page}`)!,taskCount=e.store.list('task').length,changes=e.store.db.prepare('SELECT total_changes() AS n').get()!.n;
    assert.deepEqual(e.editor.candidates(m.memoir),[]);assert.equal(e.editor.eligibility(m.memoir).eligible,false);
    assert.equal(sizeWork(e,m.memoir).length,0);assert.deepEqual(e.editor.launch(m.memoir,{trigger:size.id},key()),{task:null,status:'no_qualifying_activity'});
    assert.equal(e.store.db.prepare('SELECT total_changes() AS n').get()!.n,changes);assert.equal(e.store.list('task').length,taskCount);
    assert.deepEqual(e.store.get(size.id),pending);assert.deepEqual(e.store.get(`freeze:${page}`),freeze);
    e.close();e=openUnitEngine(f.directory);
    assert.deepEqual(e.editor.candidates(m.memoir),[]);assert.deepEqual(e.store.get(size.id),pending);assert.deepEqual(e.store.get(`freeze:${page}`),freeze);
    // Protection blocks size admission, not every editorial condition on this page.
    const rules=start(e,fixtureEditor(e,m.editor,'Consider a distinct private rules condition.',[],key()).task);
    assert.equal(e.editor.attention(rules.token).work!.kind,'rules');assert.equal(e.editor.attention(rules.token).work!.page,page);
    assert.equal(sizeWork(e,m.memoir).length,0);
    e.reorganizationAbandon(protector.token,'Keep private observations while reconsidering their arrangement.',key());
    assert.deepEqual(e.editor.candidates(m.memoir),[size]);assert.deepEqual(e.store.get(size.id),pending);
    const launched=start(e,e.editor.launch(m.memoir,{trigger:size.id},key()).task!);assert.equal(e.editor.attention(launched.token).work!.id,size.id);
    assert.equal(e.store.get(launched.task)!.memoir,m.editor);assert.notEqual(launched.task,protector.task);assert.equal(sizeWork(e,m.memoir).length,0);
  }finally{e.close();}
});
