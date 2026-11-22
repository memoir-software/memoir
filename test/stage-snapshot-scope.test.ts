import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../src/engine/core.ts';
import {StageVersion} from '../src/review-snapshots.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {stage,setupUnit,worker,prepare,prepareDrafts,markdown,start,clock,key,checks,reviewSequentially,filedArchive} from './snapshot-fixture.ts';
/** Snapshot pages each reviewer operation decodes and verifies. */
function decodes(s:ReturnType<typeof stage>){
  const {e}=s.f,counted=<T>(fn:()=>T):[T,number]=>{const before=e.stagePagesDecoded;const out=fn();return [out,e.stagePagesDecoded-before];};
  const [packet,stageDecodes]=counted(()=>e.reviewStage(s.v.token));
  // A group page first withholds; each prerequisite is then read separately.
  const [first,firstDecodes]=counted(()=>e.reviewPage(s.v.token,'proposed',s.groups[0]));
  assert.equal(first.status,'withheld');
  const pages:{version:string;page:string;delivered:number;decoded:number}[]=[{version:'proposed',page:s.groups[0],delivered:0,decoded:firstDecodes}];
  if(first.status==='withheld')for(const p of first.missing){const [out,decoded]=counted(()=>e.reviewPage(s.v.token,'proposed',p.id));assert.notEqual(out.status,'withheld');pages.push({version:'proposed',page:p.id,delivered:1,decoded});}
  for(const version of ['old','proposed'] as const)for(const p of packet[version] as {id:string}[]){
    const [out,decoded]=counted(()=>e.reviewPage(s.v.token,version,p.id,true));
    pages.push({version,page:p.id,delivered:1+((out as any).deliveredPreparation?.length??0),decoded});
  }
  const [,verdict]=counted(()=>e.reviewVerdict(s.v.token,s.r.token,true,checks,'verdict'));
  return {stage:stageDecodes,pages,verdict};
}
/** A frozen page's preparation path in its version, itself included. */
function preparation(s:{f:{e:Engine};r:{token:string}},version:'old'|'proposed',page:string,seen=new Set<string>()):Set<string> {
  const p=new StageVersion(s.f.e.store.db,s.f.e.store.get(s.r.token)!.data.snapshots[version],()=>{}).get(page);
  if(!p||seen.has(page))return seen;
  seen.add(page);for(const id of [...(p.parent?[p.parent]:[]),...p.requires])preparation(s,version,id,seen);
  return seen;
}
test('stage review reads decode only the frozen pages they deliver, not the memoir (#877)',()=>{
  const small=stage(3),large=stage(300);
  try{
    const a=decodes(small),b=decodes(large);
    // The same reviewer reads in a memoir with 306 more unrelated pages decode exactly the same pages.
    assert.deepEqual(b.pages.map(p=>[p.version,p.decoded]),a.pages.map(p=>[p.version,p.decoded]));
    assert.equal(b.verdict,a.verdict);
    for(const p of b.pages){
      // A page and its preparation path in that version, each decoded once; diff adds the page in the other version.
      const path=preparation(large,p.version as 'old'|'proposed',p.page).size;
      assert.ok(path>=p.delivered&&p.decoded<=path+1,JSON.stringify({...p,path}));
    }
    assert.equal(b.pages[0].delivered,0,'the first group page waits for explicit preparation reads');
    // The stage map still scans both whole versions, each page decoded once per version in the operation.
    const count=(s:typeof small)=>{const d=s.f.e.store.get(s.r.token)!.data.snapshots;return d.old.count+d.proposed.count;};
    assert.equal(a.stage,count(small));assert.equal(b.stage,count(large));assert.equal(count(large)-count(small),2*(297+9));
  }finally{small.f.e.close();large.f.e.close();}
});
test('a frozen page is verified when delivered; an unread corrupted page does not stop the reviewer (#877)',()=>{
  const s=stage(3),{f}=s;f.e.close();
  const corrupt=(where:string)=>{const writer=openUnitEngine(f.directory,{now:clock}),db=writer.store.db;
    try{
      // Simulate damaged retained bytes, bypassing only this fixture's SQL write guard.
      db.exec('DROP TRIGGER IF EXISTS unit_evidence_update');db.prepare(`UPDATE records SET data=json_set(data,'$.title','Altered') WHERE kind='review-snapshot-page' AND parent IN (SELECT id FROM records WHERE kind='page' AND ${where})`).run();}finally{writer.close();}};
  corrupt("json_extract(data,'$.title')='Filed note 0'");
  let e=openUnitEngine(f.directory,{now:clock});
  try{assert.equal(reviewSequentially(e,s.v.token,'proposed',s.groups[1]).status,'delivered');}finally{e.close();}
  corrupt(`id='${f.m.index}'`);
  e=openUnitEngine(f.directory,{now:clock});
  try{assert.throws(()=>reviewSequentially(e,s.v.token,'old',f.m.index),{code:'review_snapshot_integrity'});}finally{e.close();}
});
/** test/rename.test.ts's fixture: Other links to Travel, which a
 * reorganization renames, so the stage's proposed Other differs from the
 * old one only in that link's name; `unrelated` pages sit under an archive. */
function renamed(unrelated:number){
  const f=setupUnit(clock),{e,m}=f,w0=worker(e,m.memoir);prepare(e,w0.token,m.index);e.prepareEdit(w0.token,m.index);
  const archive=filedArchive(e,w0.token,unrelated);
  const travel=e.draft(w0.token,null,markdown('Travel','Travel guidance preserves the workshop booking process for volunteers attending equipment sessions away from their usual location. A booking is part of preparing the visit rather than evidence that the session itself has taken place. Volunteers use this subject to distinguish arrangements made in advance from the observations retained after a session. Its title names the continuing subject, so choosing a clearer name should preserve that meaning and every route that points here. The practical guidance remains on this page, rather than being copied into the general workshop introduction or the archived session accounts.\n\nBefore reserving travel, confirm the session date and location with its organizer. Keep the booking confirmation with the visit arrangements so that another volunteer can check what was actually reserved.'),key()).page;
  const other=e.draft(w0.token,null,markdown('Other','Other guidance supports workshop work that crosses the practical subjects introduced by the main record. Volunteers sometimes need to connect the arrangements made before a session with the work they expect to do when they arrive. This page keeps that relationship visible without duplicating the booking process or turning archived observations into current instructions. A reader can follow the relevant subject for its own details and return here to understand how it fits the broader preparation. The connection remains useful when a subject receives a clearer title, because the underlying work and the bound page identity continue.\n\n→ [[travel]] explains bookings.'),key()).page;
  const guidanceLead='The practical workshop guide helps volunteers prepare equipment sessions away from their usual location. Its subjects distinguish arrangements made before a visit from the observations retained afterwards. Booking guidance has one continuing home, while related preparation explains how those arrangements support the session. Earlier session accounts remain in the archive, where readers can investigate them without treating them as current instructions. The preparation records below retain the working context for this guide; changing a subject title must keep those records and their routes available under the same page identities.';
  e.draft(w0.token,m.index,markdown('Index',guidanceLead+`\n\n[[travel]] explains travel.\n[[other]] explains other work.\n[[${archive}]] holds filed notes.\n\n`+Array.from({length:100},(_,i)=>`Preparation record ${i}: the volunteer session retained its booking arrangements separately from observations made during the visit.`).join('\n\n')),key());
  prepareDrafts(e,w0.token);e.publish(w0.token,e.review(w0.token,'Seed','Fictional initial pages.',[],key()).token,key());e.tasks.finish(w0.token,'success','Saved.',key());
  const w=start(e,e.editor.launch(e.budgetMemoir(m.memoir),{},key()).task!);for(const p of [m.index,travel,other])prepare(e,w.token,p);
  e.editor.consider(w.token,'Inspect the oversized record while clarifying the travel subject name.',key());
  e.tasks.scratchpad(w.token,'Rename Travel to Journeys; preserve the booking guidance and every bound reference.',key());e.reorganizationCheck(w.token,checks,key());
  e.reorganizationProtect(w.token,[m.index,travel,other],false,key());for(const p of [m.index,travel,other])e.prepareEdit(w.token,p);e.renamePage(w.token,travel,'Journeys',key());prepareDrafts(e,w.token);
  const r=e.review(w.token,'Rename travel','The subject is better described as journeys.',[],key()),v=start(e,r.reviewers![0]);e.reviewStage(v.token);
  return {f,r,v,other};
}
test('a page a rename rewrote is compared with its earlier delivery by one lookup, not a whole version (#873, #877)',()=>{
  const small=renamed(3),large=renamed(300);
  try{
    const counts=[small,large].map(s=>{const {e}=s.f;
      reviewSequentially(e,s.v.token,'old',s.other);reviewSequentially(e,s.v.token,'proposed',s.f.m.index);
      const before=e.stagePagesDecoded,out=reviewSequentially(e,s.v.token,'proposed',s.other,true) as any,decoded=e.stagePagesDecoded-before;
      // Same revision, different link names: delivered again, not withheld as already delivered.
      assert.equal(out.status,'delivered');assert.match(out.markdown,/\[\[journeys\]\]/);
      const path=preparation(s,'proposed',s.other).size;
      assert.ok(decoded<=path+1,JSON.stringify({decoded,path}));
      return decoded;});
    assert.equal(counts[1],counts[0],'297 more unrelated pages decode nothing more');
  }finally{small.f.e.close();large.f.e.close();}
});
