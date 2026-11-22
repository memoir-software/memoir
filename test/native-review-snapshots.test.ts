import test from 'node:test';
import assert from 'node:assert/strict';
import {openUnitEngine} from '../src/unit-engine.ts';
import {snapshotPages} from '../src/review-snapshots.ts';
import {checkUnitDatabase} from '../src/unit-backup.ts';
import {snapshotDatabase} from '../src/snapshot-files.ts';
import {join} from 'node:path';
import {RecoveryInspection} from '../src/recovery-inspection.ts';
import {stage,clock,key,checks,reviewSequentially} from './snapshot-fixture.ts';

function evidence(path:string,id:string){const inspector=new RecoveryInspection(path);try{return inspector.evidence(id);}finally{inspector.close();}}
test('native stage publication shares exact frozen pages, expands host evidence and refuses damaged retained content (#172)',()=>{
  const s=stage(3),{f}=s,before=join(f.root,'before.sqlite'),after=join(f.root,'after.sqlite');
  try{
    const review=f.e.store.get(s.r.token)!;
    assert.equal(review.data.snapshots.old.format,'review-snapshot-1');
    const frozen=snapshotPages(f.e.store.db,review.data.snapshots.old);
    assert.ok(frozen.length>=4&&frozen.some(p=>p.id===f.m.index));
    for(const p of frozen)assert.deepEqual(p,f.e.store.get(p.id)!.data,'old is exactly the published page at review');
  }finally{f.e.close();}
  const e=openUnitEngine(f.directory,{now:clock});
  try{
    const packet=e.reviewStage(s.v.token);
    for(const version of ['old','proposed'] as const)for(const p of packet[version])reviewSequentially(e,s.v.token,version,p.id);
    e.reviewVerdict(s.v.token,s.r.token,true,checks,key());e.tasks.finish(s.v.token,'success','Checked the complete fictional stage.',key());
    const publication=e.publish(s.w.token,s.r.token,key()).publication;
    const result=e.tasks.inspectResult(s.w.token,s.v.task);
    assert.equal(result.state,'finished');assert.equal(result.resultDelivery?.status,'delivered');
    e.tasks.finish(s.w.token,'success','Published the organized fictional records.',key());
    const keptReview=e.store.get(s.r.token)!,keptPublication=e.store.get(publication)!;
    assert.deepEqual(keptPublication.data.snapshots,keptReview.data.snapshots,'publication reuses both review references');
    const db=e.store.db;
    const rows=[s.r.token,publication].map(id=>evidence(f.path,id).record.data);
    assert.ok(rows.every(d=>d.snapshots.old.length&&d.snapshots.proposed.length));
    // Exact logical inline JSON is the old representation's byte comparison,
    // not a claim that an old storage topology can execute as a native unit.
    const inlineBytes=rows.reduce((n,d)=>n+JSON.stringify(d).length,0);
    const bytes=(where:string)=>Number(db.prepare(`SELECT coalesce(sum(length(data)),0) AS n FROM records WHERE ${where}`).get()!.n);
    const referencedBytes=bytes(`id IN ('${s.r.token}','${publication}')`),keptBytes=bytes("kind IN ('review-snapshot','review-snapshot-page')");
    const pages=Number(db.prepare("SELECT count(*) AS n FROM records WHERE kind='review-snapshot-page'").get()!.n);
    assert.ok(pages>=8,'both versions retain changed pages and unchanged neighbors');
    assert.ok(referencedBytes+keptBytes<(inlineBytes-referencedBytes)/2+referencedBytes,`${referencedBytes}+${keptBytes} vs ${inlineBytes}`);
    snapshotDatabase(f.path,before);const checked=checkUnitDatabase(before);
    assert.equal(checked.integrity,'ok');assert.equal(checked.embedded.memoir,f.unit.memoir);
    // Simulate damaged retained bytes, bypassing only this fixture's SQL write guard.
    db.exec('DROP TRIGGER unit_evidence_update');
    db.prepare("UPDATE records SET data=json_set(data,'$.title','Altered') WHERE kind='review-snapshot-page' AND rowid=(SELECT min(rowid) FROM records WHERE kind='review-snapshot-page')").run();
    snapshotDatabase(f.path,after);
  }finally{e.close();}
  assert.throws(()=>checkUnitDatabase(after),{code:'unit_backup_data'});
  assert.throws(()=>evidence(f.path,s.r.token),{code:'review_snapshot_integrity'});
});
