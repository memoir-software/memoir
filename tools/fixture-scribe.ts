/** Fixture only: a sealed scribe task as the dispatcher creates one, with the
 * fixture's own assignment and optionally the batch it answers, for tests
 * and scripted trial setups. Production creates ordinary scribe tasks from batches (Tasks.launchBatch). */
import {randomUUID} from 'node:crypto';
import {row} from '../src/store.ts';
import type {Engine,Launch} from '../src/engine/core.ts';

export function fixtureScribe(e:Engine,memoir:string,input:Pick<Launch,'assignment'|'required'|'batch'>,key:string=randomUUID()) {
  return e.store.effect('fixture-dispatcher',key,['scribe',memoir,input],()=>{
    const account=`report:${memoir}`;
    if(!e.store.get(account))e.store.put(row('account',account,memoir,{name:'report',owner:false}));
    return e.tasks.create(account,memoir,{...input,role:'report'},'simulation');
  });
}
