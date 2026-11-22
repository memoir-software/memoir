import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {memoirAvailability,recordAvailabilityIncident} from '../src/availability.ts';

test('availability sees incident creation and resolution in the same transaction',()=>{
 const {e,m}=setup();try{e.store.transaction(()=>{
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  const incident=recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'unavailable',code:'fixture',origin:'fixture',at:e.now()});
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
  const r=e.store.get(incident)!;r.state='resolved';e.store.put(r);
  assert.equal(memoirAvailability(e.store,m.memoir),null);
 });}finally{e.close();}
});
