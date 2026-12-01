import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {onboardingNotice,onboardingDays} from '../src/onboarding-notice.ts';
import {loadSystem} from '../src/system.ts';
import {setupUnit} from './native-helpers.ts';
const key=()=>crypto.randomUUID();
const texts=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n') as string;

test('a young memoir\'s owner is pointed to progressive onboarding at startup, on both startup paths',async()=>{
  let clock='2026-12-01T09:00:00.000Z';
  const f=setupUnit(()=>clock,{systemPages:loadSystem()}),{e,m}=f;
  try{
    const reader=e.createAccount(m.memoir,'Fictional reader');
    const pointer=/This memoir is new\. Until 2026-12-31, when you have helped with the owner's request, read → \[\[system:onboarding\]\]/;
    // Owner: both the single-memoir bridge and the connection bridge carry the line.
    assert.match(texts(await new MemoryBridge(e,f.owner.token).callAsync('startup',{},'owner-start',key())),pointer);
    assert.match(texts(await new ConnectionBridge(e,{name:'memoir',credential:f.owner.token}).callAsync('startup',{},key(),key())),pointer);
    // An ordinary participant is not the one who sets the memoir up.
    assert.doesNotMatch(texts(await new MemoryBridge(e,reader.token).callAsync('startup',{},'reader-start',key())),/system:onboarding/);
    assert.doesNotMatch(texts(await new ConnectionBridge(e,{name:'memoir',credential:reader.token}).callAsync('startup',{},key(),key())),/system:onboarding/);
    // After the window the owner's startup returns to its ordinary line.
    clock=new Date(Date.parse('2026-12-01T09:00:00.000Z')+onboardingDays*86400000).toISOString();
    const later=texts(await new MemoryBridge(e,f.owner.token).callAsync('startup',{},'owner-later',key()));
    assert.match(later,/has owner permission/);assert.doesNotMatch(later,/system:onboarding/);
  }finally{e.close();}
});

test('the onboarding notice needs a known creation time and stays silent without one',()=>{
  const f=setupUnit(()=>'2026-12-01T09:00:00.000Z'),{e,m}=f;
  try{
    assert.match(onboardingNotice(e.store,m.memoir,'2026-12-02T00:00:00.000Z')!,/^This memoir is new\./);
    const record=e.store.get(m.memoir)!;delete record.data.created;e.store.put(record);
    assert.equal(onboardingNotice(e.store,m.memoir,'2026-12-02T00:00:00.000Z'),undefined);
    assert.equal(onboardingNotice(e.store,'missing-memoir','2026-12-02T00:00:00.000Z'),undefined);
  }finally{e.close();}
});
