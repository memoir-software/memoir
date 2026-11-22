import type {DatabaseSync} from 'node:sqlite';
import {hostname} from 'node:os';
import {digest,fail} from './store.ts';
import {resolveJson} from './content.ts';

/** Shared read-only projection used both by inspection and inside settlement's
 * write transaction. No transcript or whole event-history reconstruction. */
export function failurePlan(db:DatabaseSync,task:string) {
  const raw=db.prepare("SELECT * FROM records WHERE id=? AND kind='task'").get(task);
  if(!raw)fail('recovery_record_unavailable');
  const data=resolveJson(db,raw);
  const runners=db.prepare(`SELECT id,state,json_extract(data,'$.owner') AS owner,
    json_extract(data,'$.calls') AS calls
    FROM records WHERE kind='runner' AND parent=? ORDER BY rowid`).all(task)
    .map(r=>({...r,owner:r.owner?JSON.parse(r.owner as string):null}));
  // What the task answers for its sender: its batch.
  const requests=[data.batch].filter(Boolean).map((id:string)=>{
    const r=db.prepare("SELECT id,kind,state,data,refs FROM records WHERE id=? AND kind='batch'").get(id);
    if(!r)fail('recovery_record_unavailable');const d=resolveJson(db,r);
    return {id,kind:r.kind,state:r.state,task:d.task??null,reply:d.reply??null,executionFailure:d.executionFailure??null};
  });
  const children=db.prepare("SELECT id,state FROM records WHERE kind='task' AND parent=? ORDER BY rowid").all(task);
  const protections=db.prepare("SELECT id,state,data,refs FROM records WHERE kind='freeze' AND actor=? AND state='active' ORDER BY rowid").all(task);
  const lastEvent=db.prepare('SELECT coalesce(max(seq),0) AS seq FROM events').get()!.seq;
  // The global event head deliberately invalidates review after unrelated work.
  // It is an indexed tail lookup, not a history scan or a claim of fine locking.
  const review=digest(JSON.stringify({raw,runners,requests,children,protections,lastEvent}));
  return {boundary:'private-host-failure-review',task,state:raw.state,role:data.role,
    review,requests,children,runners,protectedPages:protections.map(p=>p.id),
    eligible:!['finished','failed','stopped'].includes(raw.state as string),
    failureRepliesEligible:raw.state==='failed',
    failureReplies:requests.filter(o=>o.state==='pending').map(o=>o.id),
    restoreHeld:!!db.prepare("SELECT value FROM config WHERE key='restore-hold'").get(),
    effects:'Records failure and returns responsibility. No replay, replacement, incident clearance or protection release.'};
}

/** Refuse known live or unverifiable runner owners. The host still has to
 * quiesce launchers and verify unrecorded/external processes separately. */
export function requireRunnerCessation(runners:ReturnType<typeof failurePlan>['runners']) {
  for(const run of runners) {
    const owner=run.owner;if(!owner)continue;
    if(owner.host!==hostname()||!Number.isSafeInteger(owner.pid)||owner.pid<=0)fail('runner_cessation_unverified');
    try {process.kill(owner.pid,0);}
    catch(error) {if((error as NodeJS.ErrnoException).code==='ESRCH')continue;fail('runner_cessation_unverified');}
    fail('runner_still_alive');
  }
}
