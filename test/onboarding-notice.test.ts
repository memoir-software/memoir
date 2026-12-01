import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {ConnectionBridge} from '../src/connection-bridge.ts';
import {onboardingNotice,setOnboardingOffers} from '../src/onboarding-notice.ts';
import {validateRemovalRow} from '../src/removal-shapes.ts';
import {loadSystem} from '../src/system.ts';
import {setupUnit} from './native-helpers.ts';
const key=()=>crypto.randomUUID();
const texts=(r:any)=>r.content.map((c:any)=>c.text).join('\n\n') as string;
const pointer=/Onboarding: in a conversation with the owner, read → \[\[system:onboarding\]\] and end your first reply, and only that one, with a sentence or two offering the one next step/;

test('the owner\'s startup points to progressive onboarding on both startup paths until the owner turns the offers off, with no time limit',async()=>{
  let clock='2026-12-01T09:00:00.000Z';
  const f=setupUnit(()=>clock,{systemPages:loadSystem()}),{e,m}=f;
  try{
    const reader=e.createAccount(m.memoir,'Fictional reader');
    const single=async(token:string)=>texts(await new MemoryBridge(e,token).callAsync('startup',{},key(),key()));
    const connected=async(token:string)=>texts(await new ConnectionBridge(e,{name:'fern',credential:token}).callAsync('startup',{},key(),key()));
    // Owner: both bridges carry the line, and it names the stop command with the connection's own memoir name.
    assert.match(await single(f.owner.token),pointer);assert.match(await single(f.owner.token),/call onboarding\(\{memoir:"memoir",offers:"off"\}\)/);
    assert.match(await connected(f.owner.token),pointer);assert.match(await connected(f.owner.token),/call onboarding\(\{memoir:"fern",offers:"off"\}\)/);
    // Another account of the same memoir is offered neither the line nor the command.
    assert.doesNotMatch(await single(reader.token),/onboarding/i);assert.doesNotMatch(await connected(reader.token),/onboarding/i);
    assert.ok(new MemoryBridge(e,f.owner.token).list().some(t=>t.name==='onboarding'));
    assert.ok(!new MemoryBridge(e,reader.token).list().some(t=>t.name==='onboarding'));
    // No time limit: a year later the line is still there.
    clock='2027-12-01T09:00:00.000Z';
    assert.match(await single(f.owner.token),pointer);
    // The owner says stop: the line leaves both paths and the choice is one event.
    const bridge=new MemoryBridge(e,f.owner.token),context='owner-stop';
    await bridge.callAsync('startup',{},context,key());
    const off=JSON.parse(texts(await bridge.callAsync('onboarding',{memoir:'memoir',offers:'off'},context,key())));
    assert.equal(off.offers,'off');assert.match(off.message,/startup no longer asks/);
    assert.equal(e.store.get(m.memoir)!.data.onboardingOffers,false);
    const later=await single(f.owner.token);
    assert.match(later,/has owner permission/);assert.doesNotMatch(later,/Onboarding:/);assert.doesNotMatch(await connected(f.owner.token),/Onboarding:/);
    // Repeating the choice records nothing more; turning the offers on again restores the line.
    await bridge.callAsync('onboarding',{memoir:'memoir',offers:'off'},context,key());
    const events=()=>e.store.db.prepare("SELECT actor,subject,audience,data FROM events WHERE type='onboarding_offers' ORDER BY seq").all().map((r:any)=>({...r,data:JSON.parse(r.data)}));
    assert.deepEqual(events(),[{actor:e.accountCredential(f.owner.token).id,subject:m.memoir,audience:'memoir',data:{offers:'off'}}]);
    assert.equal(JSON.parse(texts(await bridge.callAsync('onboarding',{memoir:'memoir',offers:'on'},context,key()))).offers,'on');
    assert.equal(e.store.get(m.memoir)!.data.onboardingOffers,undefined);assert.equal(events().length,2);
    assert.match(await single(f.owner.token),pointer);
    // Invalid choices change nothing.
    assert.equal(JSON.parse(texts(await bridge.callAsync('onboarding',{memoir:'memoir',offers:'later'},context,key()))).error,'invalid_arguments');
    assert.equal(events().length,2);
  }finally{e.close();}
});

test('only the designated owner of an ordinary memoir sets the onboarding choice, and removal accepts the stored choice',()=>{
  const f=setupUnit(()=>'2026-12-01T09:00:00.000Z'),{e,m}=f;
  try{
    const reader=e.createAccount(m.memoir,'Fictional reader');
    assert.match(onboardingNotice(e.store,m.memoir,'memoir')!,/^Onboarding: /);
    assert.equal(onboardingNotice(e.store,'missing-memoir','memoir'),undefined);
    const account=(token:string)=>e.accountCredential(token).id;
    assert.throws(()=>setOnboardingOffers(e,account(reader.token),m.memoir,'off'),(error:any)=>error.code==='owner_required');
    assert.throws(()=>setOnboardingOffers(e,account(f.owner.token),m.editor,'off'),(error:any)=>error.code==='owner_required');
    assert.equal(e.store.get(m.memoir)!.data.onboardingOffers,undefined);
    setOnboardingOffers(e,account(f.owner.token),m.memoir,'off');
    assert.equal(onboardingNotice(e.store,m.memoir,'memoir'),undefined);
    // Removal on a released shared store reads memoir records strictly: it accepts the stored choice and nothing else in that field.
    const lookup={get:(id:any)=>e.store.get(id),hasContext:()=>false};
    const released=(onboardingOffers:unknown)=>({...e.store.get(m.memoir)!,data:{name:'Fictional',index:'p_1',kind:'ordinary',budget:'b_1',manager:'m_1',guidance:'m_2',writing:'m_3',epoch:0,created:'2026-12-01T09:00:00.000Z',onboardingOffers}});
    assert.doesNotThrow(()=>validateRemovalRow(released(false) as any,lookup));
    assert.throws(()=>validateRemovalRow(released(true) as any,lookup),(error:any)=>error.code==='removal_unsupported');
  }finally{e.close();}
});
