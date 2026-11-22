import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runReportCase,reportCases,type TrialActors} from '../tools/report-loop.ts';
import type {Engine} from '../src/engine/core.ts';
import type {Batch} from '../src/engine/batches.ts';
import type {Page} from '../src/pages.ts';
import {enrollDogfood} from '../src/test-feedback.ts';
const key=()=>crypto.randomUUID();
const read=(root:string,name:string)=>JSON.parse(readFileSync(join(root,name),'utf8'));
function prepare(e:Engine,token:string,page:string){for(const p of e.preparationStatus(token,page))if(!p.delivered)e.read(token,p.id);}

/** Scripted oracle solely to verify the observer and normal engine lifecycle.
 * Model behavior is deliberately outside these tests' claim. */
function actors(options:{failAfterPublication?:boolean;readerFails?:boolean}={}):TrialActors{
  return {kind:'scripted',
    async scribe(e,task){
      assert.ok(e.store.get(task)!.data.required.includes('sys_testing'),'normal dispatch supplies test-mode preparation');
      const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);
      enrollDogfood(e,s.session);
      e.batches.read(s.token,0,16000);
      const batch=e.store.get<Batch>(e.store.get(task)!.data.batch)!,page=e.store.list<Page>('page',{memoir:e.session(s.token).memoir,state:'active'}).find(p=>p.data.title==='Exhibition')!;
      prepare(e,s.token,page.id);
      const repair=page.data.body.includes('is at Harbour Room');
      if(repair){
        e.prepareEdit(s.token,page.id);
        for(const source of batch.data.sources)e.sourceRead(s.token,source);
        e.draftEdit(s.token,page.id,undefined,[{old:'is at Harbour Room',new:'is at Cedar Gallery'}],key());
        const review=e.review(s.token,'Correct the venue','Fictional scripted source-aligned repair.',batch.data.sources,key());
        e.publish(s.token,review.token,key());
        if(options.failAfterPublication)throw Error('Injected interruption after publication, before confirmation');
      }
      if(repair)e.batches.issue(s.token,{page:page.id,items:[1],
        observation:'The reader found a delivery location presented as the venue.',
        outcome:'Corrected the venue and kept the delivery instructions.'},key());
      for(const item of batch.data.items)e.batches.confirm(s.token,{item:item.item,result:repair?'saved':'unchanged',pages:[page.id],reason:repair?'Coordinator clarifies the venue; delivery deadline unchanged.':'The current page is supported; the report establishes no further correction.'},key());
      e.unsent.add(s.token,e.session(s.token).memoir,{kind:'feedback',text:'Scripted harness check; no model judgment claimed.'},key());
      e.tasks.finish(s.token,'success',repair?'Corrected the venue.':'Explained the report without a page change.',key());
      return {state:'finished',scripted:true};
    },
    async reader(e,account,memoir,index){
      const s=e.contexts.open(account,key());prepare(e,s.token,s.entry);prepare(e,s.token,index);
      const page=e.store.list<Page>('page',{memoir,state:'active'}).find(p=>p.data.title==='Exhibition')!;prepare(e,s.token,page.id);
      return {complete:!options.readerFails,session:s.session,answer:page.data.body,scripted:true};
    },
  };
}
test('a source-aligned repair improves a fresh read; a delayed duplicate carries the old trail and makes no new edit',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-report-loop-')),result=await runReportCase(reportCases[0],root,actors());
  assert.equal(result.complete,true,result.failure??'');
  const out=join(root,reportCases[0].name),summary=read(out,'result.json');
  assert.equal(summary.mode,'scripted');assert.equal(summary.attempts.length,2);
  assert.equal(summary.attempts[0].changes.length,1);assert.deepEqual(summary.attempts[1].changes,[]);
  assert.equal(summary.attempts[0].publications.length,1);assert.deepEqual(summary.attempts[1].publications,[]);
  assert.match(read(out,'before-reader.json').answer,/is at Harbour Room/);
  assert.match(read(out,'after-1-reader.json').answer,/is at Cedar Gallery/);
  assert.match(read(out,'after-2-reader.json').answer,/17:00/);
  assert.notEqual(read(out,'before-reader.json').session,read(out,'after-1-reader.json').session);
  const first=read(out,'attempt-1/batch.json'),second=read(out,'attempt-2/batch.json');
  assert.notEqual(first.data.context,second.data.context);
  const page=summary.attempts[0].changes[0];
  assert.equal(first.data.trail.find((t:any)=>t.page===page).revision,second.data.trail.find((t:any)=>t.page===page).revision);
  assert.match(read(out,'attempt-2/after.json')[page].body,/is at Cedar Gallery/);
  const repaired=summary.attempts[0],duplicate=summary.attempts[1];
  assert.equal(repaired.editorialIssues.length,1);
  assert.deepEqual(repaired.editorialIssues.map(({page:target,batch,items}:any)=>({target,batch,items})),
    [{target:page,batch:repaired.batch,items:[1]}]);
  assert.match(repaired.editorialIssues[0].outcome,/Corrected the venue/);
  assert.deepEqual(duplicate.editorialIssues,[]);
  for(const attempt of summary.attempts){
    assert.equal(attempt.additionalReports,0);assert.ok(attempt.reply.text);
  }
  assert.deepEqual(summary.pendingReports,[]);
  assert.equal(summary.attempts[1].confirmations['1'].result,'unchanged');
});
test('mistaken and unsupported reports can finish unchanged with a reply and no automatically manufactured editorial issue',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-report-loop-'));
  for(const scenario of reportCases.slice(1)){
    const result=await runReportCase(scenario,root,actors());assert.equal(result.complete,true,result.failure??'');
    const summary=read(join(root,scenario.name),'result.json');
    assert.deepEqual(summary.changes,[]);assert.equal(summary.attempts[0].confirmations['1'].result,'unchanged');
    assert.deepEqual(summary.attempts[0].editorialIssues,[]);
    assert.match(summary.attempts[0].reply.text,/no change|without a page change/i);
    assert.deepEqual(summary.pendingReports,[]);
  }
});
test('a failed attempt retains published effects and no fabricated reply, and never runs the post-repair reader',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-report-loop-'));
  const result=await runReportCase(reportCases[0],root,actors({failAfterPublication:true}));
  assert.equal(result.complete,false);
  const out=join(root,reportCases[0].name),summary=read(out,'result.json');
  assert.match(summary.failure,/Injected interruption/);assert.equal(summary.attempts.length,1);
  assert.equal(summary.changes.length,1);assert.equal(summary.attempts[0].reply,null);
  assert.equal(summary.attempts[0].editorialIssues.length,0);assert.ok(summary.pendingReports.length);
  assert.throws(()=>read(out,'after-1-reader.json'),/ENOENT/);
});
test('an incomplete baseline reader stops the trial before dispatch, retaining its failure',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memoir-report-loop-'));
  const result=await runReportCase(reportCases[1],root,actors({readerFails:true}));
  assert.equal(result.complete,false);
  const out=join(root,reportCases[1].name),summary=read(out,'result.json');
  assert.equal(summary.attempts.length,0);assert.equal(read(out,'before-reader.json').complete,false);
  assert.match(read(out,'failure.json').error,/before reader did not complete/);
});
