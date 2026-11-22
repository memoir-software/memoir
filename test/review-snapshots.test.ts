/** Historical pre-#172 storage and offline compaction. Ordinary native storage
 * and delivery are owned by native-review-snapshots and stage-snapshot-scope. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {RecoveryInspection} from '../src/recovery-inspection.ts';
import {inlineSnapshots,snapshotPages} from '../src/review-snapshots.ts';
import {compactReviewSnapshots} from '../tools/compact-review-snapshots.ts';
import {resolveJson} from '../src/content.ts';
import {stage as nativeStage,clock,checks} from './snapshot-fixture.ts';
const stage=()=>nativeStage(3);
function inspectEvidence(path:string,id:string){const inspector=new RecoveryInspection(path);try{return inspector.evidence(id);}finally{inspector.close();}}
/** The same instance as inline rows written before #172, with no kept snapshot records. */
function legacyCopy(path:string,target:string){
  copyFileSync(path,target);const db=new DatabaseSync(target);
  try{
    // Synthetic historical input: copied native work is never executed here.
    for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'unit_%'").all())db.exec(`DROP TRIGGER ${t.name}`);
    // Inline rows predate the content store too: their text stays in the row.
    for(const r of db.prepare("SELECT id,data,refs FROM records WHERE kind IN ('review','publication')").all())
      db.prepare('UPDATE records SET data=?,refs=NULL WHERE id=?').run(JSON.stringify(inlineSnapshots(db,resolveJson(db,r))),r.id);
    db.exec("DELETE FROM records WHERE kind IN ('review-snapshot','review-snapshot-page')");
  }finally{db.close();}
}
/** Random record IDs differ between separately run copies; name them by first appearance. */
function normalized(value:unknown){const names=new Map<string,string>();
  return JSON.parse(JSON.stringify(value).replace(/\b[a-z]+_[0-9a-f]{32}\b/g,id=>{if(!names.has(id))names.set(id,`id${names.size}`);return names.get(id)!;}));}
function flow(s:ReturnType<typeof stage>){
  const e=openUnitEngine(s.f.directory,{now:clock}),{v,w,r,f}=s,out:unknown[]=[];
  try{
    const packet=e.reviewStage(v.token);out.push(packet);
    const read=(version:'old'|'proposed',page:string)=>{let x=e.reviewPage(v.token,version,page);out.push(x);
      if(x.status==='withheld'){for(const p of x.missing!)read(version,p.id);x=e.reviewPage(v.token,version,page);out.push(x);}};
    for(const version of ['old','proposed'] as const)for(const p of packet[version])read(version,p.id);
    out.push(e.reviewVerdict(v.token,r.token,true,checks,'verdict'),e.tasks.finish(v.token,'success','No defect found in this fictional stage.','finish'));
    const pub=e.publish(w.token,r.token,'publish');out.push(pub,e.publicationRead(f.s.token,pub.publication),e.exportMemoir(f.s.token,f.m.memoir));
    return {out,publication:pub.publication};
  }finally{e.close();}
}

test('native stage execution refuses inline snapshots while offline compaction preserves their referenced meaning (#172)',()=>{
  const s=stage(),{f}=s,e=f.e;
  const review=e.store.get(s.r.token)!;
  assert.equal(review.data.snapshots.old.format,'review-snapshot-1');
  const frozen=snapshotPages(e.store.db,review.data.snapshots.old);
  assert.ok(frozen.length>=4&&frozen.some(p=>p.id===f.m.index));
  for(const p of frozen)assert.deepEqual(p,e.store.get(p.id)!.data,'old is the published page as it was at review');
  e.close();
  const legacy=join(f.dir,'legacy.sqlite');legacyCopy(f.path,legacy);
  const old=new DatabaseSync(legacy);assert.ok(Array.isArray(resolveJson(old,old.prepare('SELECT data,refs FROM records WHERE id=?').get(s.r.token)!).snapshots.old));old.close();
  // Refusal executes only at its own admitted placement. A copied database
  // is never made authoritative to reproduce this old representation.
  const rejectedStage=stage();rejectedStage.f.e.close();
  const rejectedCopy=join(rejectedStage.f.dir,'inline-source.sqlite');legacyCopy(rejectedStage.f.path,rejectedCopy);
  copyFileSync(rejectedCopy,rejectedStage.f.path);
  const runtime=openUnitEngine(rejectedStage.f.directory,{now:clock});
  try{assert.throws(()=>runtime.reviewStage(rejectedStage.v.token),{code:'review_snapshot_integrity'});}finally{runtime.close();}
  const held=openUnitEngine(rejectedStage.f.directory,{now:clock});
  try{assert.throws(()=>held.reviewStage(rejectedStage.v.token),{code:'memoir_unavailable'});}finally{held.close();}
  const before=inspectEvidence(legacy,s.r.token).record.data;
  assert.equal(compactReviewSnapshots(legacy).rows,1);
  assert.deepEqual(inspectEvidence(legacy,s.r.token).record.data,before);
  const current=flow(s);
  assert.deepEqual(inspectEvidence(legacy,s.r.token).record.data,before,'raw compaction preserves exact review without claiming copied writer authority');
  assert.equal(checkUnitDatabase(legacy).integrity,'ok');
});

test('offline compaction converts inline rows to the same references, verified and resumable, and refuses a database in use (#172)',()=>{
  const s=stage(),{f}=s;f.e.close();
  const legacy=join(f.dir,'legacy.sqlite');legacyCopy(f.path,legacy);
  const current=flow(s);
  // Produce historical publication arrays without executing an old inline stage.
  legacyCopy(f.path,legacy);
  const rows=(path:string)=>{const db=new DatabaseSync(path);try{return db.prepare("SELECT id,kind,data,refs FROM records WHERE kind IN ('review','publication') ORDER BY rowid").all().map(r=>({id:r.id,kind:r.kind,data:JSON.stringify(resolveJson(db,r))}));}finally{db.close();}};
  const original=rows(legacy);
  const dry=compactReviewSnapshots(legacy,{dryRun:true}) as any;
  assert.equal(dry.rows,2);assert.ok(dry.inlineSnapshotBytes>dry.newPageBytes*2&&dry.newDistinctPages>=8);
  assert.deepEqual(Object.keys(dry).sort(),['inlineSnapshotBytes','newDistinctPages','newPageBytes','rows','state']);
  assert.deepEqual(rows(legacy),original,'a dry run writes nothing');
  const service=new DatabaseSync(legacy);service.prepare('SELECT count(*) FROM records').get();
  try{assert.throws(()=>compactReviewSnapshots(legacy),{code:'compaction_database_in_use'});}finally{service.close();}
  assert.deepEqual(rows(legacy),original);
  const result=compactReviewSnapshots(legacy,{batch:1}) as any;
  assert.deepEqual([result.rows,result.remaining],[2,0]);assert.ok(result.rowBytesAfter<result.rowBytesBefore-dry.inlineSnapshotBytes+1000,JSON.stringify(result));
  assert.deepEqual(compactReviewSnapshots(legacy),{state:'compacted',rows:0,rowBytesBefore:0,rowBytesAfter:0,remaining:0},'a second run finds nothing left');
  // Each row reconstructs to its original, and matches what new writes store.
  const db=new DatabaseSync(legacy);
  try{for(const [i,r] of rows(legacy).entries())assert.equal(JSON.stringify(inlineSnapshots(db,JSON.parse(String(r.data)))),original[i].data);}finally{db.close();}
  assert.deepEqual(normalized(rows(legacy)),normalized(rows(f.path)));
  assert.equal(checkUnitDatabase(legacy).integrity,'ok');
  assert.deepEqual(normalized(inspectEvidence(legacy,current.publication).record),normalized(inspectEvidence(f.path,current.publication).record));
});
