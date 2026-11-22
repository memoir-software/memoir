import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setupUnit} from './native-helpers.ts';
import {prepare,markdown as pageMarkdown,fixtureScribe,commissioned} from './helpers.ts';
import {stalledReviewPlan} from '../src/repair-state.ts';
import {memoirAvailability} from '../src/availability.ts';
import type {Engine} from '../src/engine/core.ts';
import {localRecovery} from '../src/local-recovery.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
const key=()=>crypto.randomUUID();
const ok={processesStopped:true,causeRepaired:true,evidence:'PRIVATE: stage packet now fits one reviewer session after the fix.'};
const prose='This page explains a subject of the fictional workshop record for volunteers preparing equipment sessions. It states what the subject contributes, which observations support it and where a reader should continue for more detail. A volunteer arriving here can decide whether this account answers the practical question at hand or whether a more detailed page is needed. The explanation keeps its own qualifications and does not repeat the material that the surrounding pages already provide for the same readers.';
const markdown=(title:string,body:string)=>pageMarkdown(title,prose+'\n\n'+body);
function start(e:Engine,task:string){const s=e.tasks.start(task,key(),key());prepare(e,s.token,s.entry);for(const p of s.required)prepare(e,s.token,p);return {...s,task};}
/** An editor stage whose reviewer halted with an alarm before any verdict. */
function stalled(){
  const {e,unit,s,directory}=setupUnit(),root=unit.ordinary.root;
  const w=start(e,fixtureScribe(e,unit.memoir,{assignment:'Set up a fictional route.'}).task);
  prepare(e,w.token,root);e.prepareEdit(w.token,root);
  const child=e.draft(w.token,null,markdown('Tools','It keeps the tool observations.'),key()).page;
  e.draft(w.token,root,markdown('Index',`The workshop record has one subject.\n\n[[${child}]] explains it.`),key());
  for(const p of [root,child])e.prepareEdit(w.token,p);
  const first=e.review(w.token,'Create route','Keep the fictional subject discoverable.',[],key());e.publish(w.token,first.token,key());e.tasks.finish(w.token,'success','Created route.',key());
  const editor=commissioned(e,unit.memoir,s.token,[root,child]);for(const p of [root,child]){prepare(e,editor.token,p);e.prepareEdit(editor.token,p);}
  e.draft(editor.token,child,markdown('Tools','It keeps the dated tool observations.'),key());e.prepareEdit(editor.token,child);
  const r=e.review(editor.token,'Date tools','Keep tool observations dated.',[],key()),reviewer=r.reviewers![0],v=start(e,reviewer);
  e.reviewStagePart(v.token,0,1000);
  const incident=e.tasks.alarm(reviewer,'Required packet could not be read whole in one session.').incident;
  return {e,unit,editor,r,reviewer,incident,directory};
}

test('a reviewer halted before any verdict is released by reviewed administrator recovery, keeping the writer\'s round',()=>{
  const f=stalled(),{e}=f;try{
    assert.equal(e.store.get(f.reviewer)!.state,'fault');assert.notEqual(memoirAvailability(e.store,f.unit.memoir),null);
    assert.equal(e.store.get(f.editor.task)!.data.publicationReview.round,1);
    const plan=stalledReviewPlan(e.store.db,f.reviewer,f.incident);
    assert.equal(plan.eligible,true,JSON.stringify(plan.blockers));assert.equal(plan.writerReviewAfter,null);
    assert.equal(plan.stage!.review,f.r.token);assert.doesNotMatch(JSON.stringify(plan),/dated tool observations/,'The plan names records, not page text.');
    assert.throws(()=>e.tasks.releaseStalledReview(f.reviewer,f.incident,'stale',ok,key()),/stale_release_review/);
    assert.throws(()=>e.tasks.releaseStalledReview(f.reviewer,f.incident,plan.review,{...ok,causeRepaired:false},key()),/release_acknowledgments/);
    const operation=key(),released=e.tasks.releaseStalledReview(f.reviewer,f.incident,plan.review,ok,operation);
    assert.equal(released.status,'stopped');assert.equal(released.relaunched,false);assert.equal(released.writerPublicationReview,null);
    assert.deepEqual(e.tasks.releaseStalledReview(f.reviewer,f.incident,plan.review,ok,operation),released,'The same key replays the receipt.');
    assert.equal(e.store.get(f.incident)!.state,'resolved');assert.equal(memoirAvailability(e.store,f.unit.memoir),null,'No incident keeps the memoir held.');assert.equal(e.store.get(f.reviewer)!.state,'stopped');
    assert.equal(e.store.get(f.r.token)!.state,'abandoned');
    assert.equal(e.store.list('session',{parent:f.reviewer}).filter(x=>x.state==='active').length,0);
    assert.ok(stalledReviewPlan(e.store.db,f.reviewer,f.incident).blockers.includes('release_incident_inactive'));
    assert.throws(()=>e.publish(f.editor.token,f.r.token,key()));
    const again=e.review(f.editor.token,'Date tools','Keep tool observations dated.',[],key());
    assert.equal(again.reviewRound,1,'A review with no verdict used no round.');assert.notEqual(again.reviewers![0],f.reviewer);
  }finally{e.close();}
});

test('a reviewer with a recorded verdict or a changed writer round is not eligible',()=>{
  const f=stalled(),{e}=f;try{
    const writer=e.store.get<any>(f.editor.task)!;writer.data.publicationReview={review:'review_other',round:1};e.store.put(writer);
    assert.ok(stalledReviewPlan(e.store.db,f.reviewer,f.incident).blockers.includes('review_release_cycle_changed'));
    writer.data.publicationReview={review:f.r.token,round:1};e.store.put(writer);
    e.store.put({id:`verdict:${f.reviewer}:${f.r.token}`,kind:'verdict',memoir:f.unit.memoir,actor:'x',parent:f.reviewer,state:'active',data:{review:f.r.token,approved:false},refs:''} as any);
    const plan=stalledReviewPlan(e.store.db,f.reviewer,f.incident);
    assert.ok(plan.blockers.includes('review_release_verdict_recorded'));
    assert.throws(()=>e.tasks.releaseStalledReview(f.reviewer,f.incident,plan.review,ok,key()),/review_release_verdict_recorded/);
  }finally{e.close();}
});

test('stalled review release is reachable only from the server administrator CLI',()=>{
  const src=new URL('../src/',import.meta.url).pathname;
  const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(join(dir,d.name)):d.name.endsWith('.ts')?[join(dir,d.name)]:[]);
  const users=files(src).filter(f=>/releaseStalledReview|stalledReviewPlan|review-release-/.test(readFileSync(f,'utf8'))).map(f=>f.slice(src.length)).sort();
  assert.deepEqual(users,['engine/tasks.ts','local-recovery.ts','repair-state.ts']);
});

test('the administrator CLI previews read-only and applies once with explicit acknowledgements',async()=>{
  const f=stalled();f.e.close();
  const preview:any=await localRecovery(['review-release-preview','--unit',f.directory,f.reviewer,f.incident]);
  assert.equal(preview.eligible,true,JSON.stringify(preview.blockers));
  const input=['review-release-apply','--unit',f.directory,f.reviewer,f.incident,preview.review,'PRIVATE: fixed packet size deployed.','op-1','--processes-stopped','--cause-repaired'];
  for(const flag of ['--processes-stopped','--cause-repaired'])await assert.rejects(()=>localRecovery(input.filter(x=>x!==flag)),{code:'recovery_usage'});
  const applied:any=await localRecovery(input);assert.equal(applied.status,'stopped');
  assert.deepEqual(await localRecovery(input),applied);
  const e=openUnitEngine(f.directory);try{assert.equal(e.store.get(f.incident)!.state,'resolved');assert.equal(e.store.list('review-release').length,1);}finally{e.close();}
});
