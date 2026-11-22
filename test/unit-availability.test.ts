import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {setupUnit} from './native-helpers.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {EMERGENCY_HALT_FILE,memoirAvailability,recordUnexpectedFailure,requireProcessing,serviceFailure} from '../src/availability.ts';

test('an implicit native failure persists one unit-owned incident across reopen and stops both audiences only',()=>{
  const f=setupUnit(),sibling=setupUnit();
  try{
    const failure=serviceFailure(f.e.store,new Error('PRIVATE exception, path and credential sentinel'),'processor');
    assert.equal(failure.status,503);assert.doesNotMatch(JSON.stringify(failure),/PRIVATE|sentinel/);
    const incidents=f.e.store.list('incident');assert.equal(incidents.length,1);
    const incident=incidents[0];assert.equal(incident.memoir,f.unit.memoir);assert.equal(incident.data.scope,'memoir');
    assert.equal(recordUnexpectedFailure(f.e.store,'processor'),incident.id,'repeated detection retains the same cause');
    const events=f.e.store.db.prepare("SELECT memoir FROM events WHERE type='availability_stopped'").all();
    assert.deepEqual(events.map(e=>e.memoir),[f.unit.memoir]);
    assert.equal(existsSync(join(f.directory,EMERGENCY_HALT_FILE)),false,'writable incident storage needs no emergency marker');
    const reopened=openUnitEngine(f.directory);
    try{
      for(const memoir of [f.unit.memoir,f.unit.editor.scope]){
        assert.equal(memoirAvailability(reopened.store,memoir)?.state,'unavailable');
        assert.throws(()=>requireProcessing(reopened.store,memoir),{code:'memoir_unavailable'});
      }
      assert.equal(reopened.store.get(incident.id)!.memoir,f.unit.memoir);
    }finally{reopened.close();}
    assert.throws(()=>f.e.read(f.s.token,f.m.index),{code:'memoir_unavailable'});
    assert.equal(memoirAvailability(sibling.e.store,sibling.unit.memoir),null);
    assert.equal(sibling.e.read(sibling.s.token,sibling.m.index).status,'delivered');
  }finally{f.e.close();sibling.e.close();}
});

test('failed native incident persistence still stops every process through the emergency marker',t=>{
  const f=setupUnit();
  try{
    const transaction=t.mock.method(f.e.store,'transaction',()=>{throw Error('Fictional disk failure');});
    assert.equal(recordUnexpectedFailure(f.e.store,'processor'),null);transaction.mock.restore();
    assert.equal(existsSync(join(f.directory,EMERGENCY_HALT_FILE)),true);
    assert.deepEqual(f.e.store.list('incident'),[]);
    const reopened=openUnitEngine(f.directory);
    try{for(const memoir of [f.unit.memoir,f.unit.editor.scope])assert.equal(memoirAvailability(reopened.store,memoir)?.state,'unavailable');}
    finally{reopened.close();}
  }finally{f.e.close();}
});
