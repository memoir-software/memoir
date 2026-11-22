import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,worker} from './helpers.ts';

test('nothing to send: closing lists no unsent-item step and the finish sends nothing (#269)',()=>{
 const f=setup(),{e,m}=f;try{
 const w=worker(e,m.memoir),closing=e.tasks.draftList(w.token).closing!;
 assert.deepEqual(closing.map(step=>step.operation),['task_finish','task_finish']);
 assert.match(closing[0].step,/reflect on the writing and organization/i);
 assert.match(closing[1].step,/finish against the assignment/i);
 const finished=e.tasks.finish(w.token,'success','Already represented; nothing changed.','finish');
 // Absence of work: no unsent items, batch or delivered message.
 assert.equal('sent' in finished,false);
 assert.deepEqual(e.store.list('unsent_items',{memoir:m.memoir}),[]);
 assert.equal(e.store.db.prepare("SELECT count(*) n FROM events WHERE type IN ('batch_sent','message_delivered')").get()!.n,0);
 }finally{e.close();}
});
