/** Synchronous shared-Store catch-up is retired with the old runtime. Native
 * independent-server reading does not start a historical alignment scan. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,dispatcher} from './helpers.ts';
test('native units with no local foreign graph arm no alignment timer or scan',async()=>{
 let now='2026-11-04T12:00:00.000Z';const f=setup(()=>now),{e,m}=f;let host:ReturnType<typeof dispatcher>|undefined;
 try{
  let runs=0;const errors:unknown[]=[];host=dispatcher(e,m.memoir,async()=>{runs++;},(_,error)=>errors.push(error));
  await host.reconcile();await host.idle();const writes=e.store.writes;
  for(let day=0;day<3;day++){now=new Date(Date.parse(now)+86400000).toISOString();await host.reconcile();await host.idle();}
  assert.equal(e.store.writes,writes);assert.equal((host as any).timer,undefined);assert.equal(runs,0);assert.deepEqual(errors,[]);assert.equal(e.store.list('alignment-batch').length,0);assert.equal(e.store.list('alignment-state').length,0);
 }finally{host?.dispose();e.close();}
});
