import {createCommandApi} from '../src/command-api.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,chmodSync,realpathSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {UpdateAvailability,stableVersion,eligibleUpdate,updateConfiguration,configuredUpdates,type TagAdapter,type InstalledRelease,inspectUpdateAvailability} from '../src/update-availability.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createUnitInstallation} from '../src/unit-creation.ts';
import {loadSystem} from '../src/system.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
const config=updateConfiguration({repository:'fictional/memoir'}),installed={version:'v0.2.10',commit:'1'.repeat(40)};
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n');
function state(adapter:TagAdapter,version:InstalledRelease=installed){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-updates-'))),database=join(dir,'instance.sqlite');writeFileSync(database,'',{mode:0o600});
  let now=1000000000;
  const open=()=>new UpdateAvailability(database,config,version,adapter,()=>now);
  return {dir,database,open,advance:(n=86400000)=>{now+=n;}};
}
test('strict numeric stable versions, every newer series, 7 patch default, sparse tags and no downgrade',async()=>{
  for(const tag of ['v0.2.1','v12.10.999','v0.0.0'])assert.ok(stableVersion(tag));
  for(const tag of ['0.2.1','v0.2','v01.2.3','v0.2.01','v0.2.7-beta','v0.2.7+build','v0.2.-1','v0.2.9007199254740992','refs/tags/v0.2.7','v0.2.7\n'])assert.equal(stableVersion(tag),undefined,tag);
  for(const [next,wanted] of [['v0.2.16',false],['v0.2.17',true],['v0.4.0',true],['v1.0.0',true],['v0.1.99',false],['v0.2.10',false]] as const)assert.equal(eligibleUpdate(installed.version,next,7),wanted,next);
  const f=state(async()=>['v0.2.9','v0.2.17','v0.2.100-beta','v0.2.10','v0.2.6']),c=f.open();
  try{await c.check();assert.equal(c.status().available,'v0.2.17');assert.match(c.interaction(['owner'])!,/installed v0.2.10, available v0.2.17/);}finally{await c.close();}
});
test('durable cadence, owner-specific suppression, threshold from last notice and installation restart',async()=>{
  let calls=0,tags=['v0.2.17'];const f=state(async()=>{calls++;return tags;});let c=f.open();
  await Promise.all([c.check(),c.check(),c.check()]);assert.equal(calls,1);
  assert.ok(c.interaction(['owner']));assert.equal(c.interaction(['owner']),undefined);
  assert.ok(c.interaction(['other-owner']));await c.close();c=f.open();
  try{
    assert.equal(c.interaction(['owner']),undefined);await c.check();assert.equal(calls,1);
    f.advance();tags=['v0.2.18'];await c.check();assert.equal(c.interaction(['owner']),undefined);
    f.advance();tags=['v0.2.24'];await c.check();assert.ok(c.interaction(['owner']));
    f.advance();tags=['v0.4.0'];await c.check();assert.ok(c.interaction(['owner']));
    f.advance();tags=['v0.2.99'];await c.check();assert.equal(c.interaction(['owner']),undefined);
    assert.equal(calls,5);
  }finally{await c.close();}
});
test('unknown installed release never treats package version as installed and makes no metadata request',async()=>{
  for(const release of [{version:null,commit:null},{version:'0.2.0',commit:'1'.repeat(40)},{version:'v0.2.10',commit:null}]){
    let calls=0;const f=state(async()=>{calls++;return ['v0.4.0'];},release),c=f.open();
    try{await c.check();assert.equal(c.status().status,'installed_unavailable');assert.equal(c.interaction(['owner']),undefined);assert.equal(calls,0);}finally{await c.close();}
  }
});
test('stale, offline, auth and rate-limit failures preserve last success without claiming current or repeating notices',async()=>{
  let outcome:any=['v0.2.17'],calls=0;const f=state(async()=>{calls++;if(outcome instanceof Error)throw outcome;return outcome;}),c=f.open();
  try{
    await c.check();const success=c.status().lastSuccess;
    for(const error of ['offline','HTTP 401 secret must not escape','HTTP 429 token secret']){
      f.advance();outcome=Error(error);assert.equal(c.interaction(['owner']),undefined);await c.check();
      const s=c.status();assert.equal(s.status,'unavailable');assert.equal(s.lastSuccess,success);assert.equal(s.stale,true);assert.equal(s.available,'v0.2.17');assert.ok(!JSON.stringify(s).includes('secret'));
      for(let n=0;n<10;n++)assert.equal(c.interaction(['owner']),undefined);
    }
    assert.equal(calls,4);f.advance();outcome=['v0.2.17'];await c.check();assert.ok(c.interaction(['owner']));
  }finally{await c.close();}
});
test('empty/invalid metadata is unavailable, newer installed version never prompts downgrade, config bounds stay small',async()=>{
  for(const tags of [[],['v0.4.0-beta'],Array(10001).fill('v0.2.17')]){
    const f=state(async()=>tags),c=f.open();try{await c.check();assert.equal(c.status().status,'unavailable');}finally{await c.close();}
  }
  const f=state(async()=>['v0.2.9']),c=f.open();try{await c.check();assert.equal(c.status().status,'current');assert.equal(c.interaction(['owner']),undefined);}finally{await c.close();}
  for(const bad of [{repository:'https://secret@host/repo'},{repository:'x/y',patchThreshold:4},{repository:'x/y',patchThreshold:11},{repository:'x/y',checkHours:1},{repository:'x/y',secret:'no'}])assert.throws(()=>updateConfiguration(bad));
  const path=join(f.dir,'updates.json');
  writeFileSync(path,JSON.stringify(config),{mode:0o600});
  chmodSync(path,0o644);
  assert.equal(statSync(path).mode&0o777,0o644);
  assert.throws(()=>configuredUpdates(f.database,path));
  chmodSync(path,0o600);
  assert.equal(statSync(path).mode&0o777,0o600);
  const restored=configuredUpdates(f.database,path);await restored.close();
  const other=updateConfiguration({repository:'different/repo'});assert.throws(()=>new UpdateAvailability(f.database,other,installed));
});
test('actual startup/read/intake through the Memoir MCP client: background metadata never blocks, owner only, other connection names and restart suppression',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-updates-http-'))),database=join(dir,'unit','unit.sqlite'),{engine:e,unit}=createUnitInstallation(join(dir,'unit'),'Fictional workshop','found',null),m={memoir:unit.memoir},owner=e.createAccount(m.memoir,'Owner',true),reader=e.createAccount(m.memoir,'Reader');
  let done!:(tags:string[])=>void,calls=0;
  const checker=new UpdateAvailability(database,config,installed,()=>{calls++;return new Promise(resolve=>{done=resolve;});});
  const server=createMemoryService(e,{updates:checker});server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,clients=new Map<string,MemoirClient>();
  const client=(token:string,name='memoir')=>{const key=name+'\n'+token;if(!clients.has(key))clients.set(key,new MemoirClient([{name,backend:new HttpCommandBackend(endpoint,token)}]));return clients.get(key)!;};
  const call=async(token:string,command:string,args?:unknown,context?:string,name='memoir')=>
    client(token,name).call({command,...(args?{arguments:args as Record<string,unknown>}:{}),...(context?{context}:{})});
  try{
    const nonOwner=await call(reader.token,'startup');assert.doesNotMatch(text(nonOwner),/update available/);assert.equal(calls,0);
    const start=await call(owner.token,'startup'),context=contextIdFromText(text(start))!;assert.equal(calls,1);assert.doesNotMatch(text(start),/update available/);
    const local=await call(owner.token,'read',{memoir:'memoir',page:'index'},context);assert.ok(!local.isError);assert.equal(calls,1);
    const intake=await call(owner.token,'contribute',{memoir:'memoir',text:'Fictional memory stays local.',sources:'own account'},context);
    assert.equal(intake.isError,undefined);assert.deepEqual(JSON.parse(text(intake)),{item:1,sources:'own account'});
    const unsent=JSON.parse(text(await call(owner.token,'unsent',{memoir:'memoir'},context)));
    assert.deepEqual(unsent.items,[{item:1,kind:'report',text:'Fictional memory stays local.',sources:'own account'}]);
    assert.deepEqual(unsent.sources,[]);assert.equal(e.store.list('batch').length,0);
    assert.equal(checker.status().status,'checking');assert.equal(calls,1);
    done(['v0.4.0']);await checker.check();
    const ordinary=await call(reader.token,'read',{memoir:'memoir',page:'index'},contextIdFromText(text(nonOwner))!);assert.doesNotMatch(text(ordinary),/update available/);
    const available=await call(owner.token,'read',{memoir:'memoir',page:'index'},context);assert.match(text(available),/installed v0.2.10, available v0.4.0/);assert.match(text(available),/Nothing was installed/);
    const retained=await call(owner.token,'unsent',{memoir:'memoir'},context);
    assert.doesNotMatch(text(retained),/update available/);assert.deepEqual(JSON.parse(text(retained)),unsent);
    assert.equal(e.store.list('batch').length,0);
    assert.doesNotMatch(text(await call(owner.token,'startup',undefined,undefined,'work')),/update available/);
    assert.equal(calls,1);
  }finally{for(const c of clients.values())c.close();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});e.close();}
  const restarted=new UpdateAvailability(database,config,installed,async()=>{throw Error('must not request');});
  try{assert.equal(restarted.interaction([owner.account]),undefined);}finally{await restarted.close();}
});

test('read-only observation is byte-stable, stale success is unavailable, and another installation has independent notices',async()=>{
  const f=state(async()=>['v0.2.17']),c=f.open();
  try{
    await c.check();assert.ok(c.interaction(['same-owner']));
    const before=readFileSync(f.database+'.updates.sqlite');
    const observed=inspectUpdateAvailability(f.database,config,installed,1000000000);assert.equal(observed.status,'available');
    assert.deepEqual(readFileSync(f.database+'.updates.sqlite'),before);
    f.advance();assert.equal(c.status().status,'unavailable');assert.equal(c.status().stale,true);
    const second=state(async()=>['v0.2.17']),other=second.open();
    try{await other.check();assert.ok(other.interaction(['same-owner']));}finally{await other.close();}
  }finally{await c.close();}
});
test('canonical command packets retain complete owner notice for exact pending-result replay',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-update-packet-'))),database=join(dir,'unit','unit.sqlite'),{engine:e,unit}=createUnitInstallation(join(dir,'unit'),'Packet fixture','found',null),m={memoir:unit.memoir},owner=e.createAccount(m.memoir,'Owner',true);
  const updates=new UpdateAvailability(database,config,installed,async()=>['v0.4.0']),api=createCommandApi(e,{updates});
  try{
    await updates.check();
    const request={contract:api.contract(),alias:'work',requestId:'one',input:{command:'startup'}};
    const first=await api.command(owner.token,request);assert.match(text(first.result),/update available/);
    assert.deepEqual(await api.command(owner.token,request),JSON.parse(JSON.stringify(first)));
    const pending=await api.command(owner.token,{...request,requestId:'two',input:{command:'read',context:first.context,arguments:{memoir:'work',page:'index'}}});
    assert.deepEqual(pending,JSON.parse(JSON.stringify(first)));
    const fresh=await api.command(owner.token,{...request,requestId:'three'});assert.doesNotMatch(text(fresh.result),/update available/);
  }finally{await updates.close();e.close();}
});

test('fresh cached tag is compared to the running release after update or rollback without another request',async()=>{
  let calls=0;const f=state(async()=>{calls++;return ['v0.4.0'];},{version:'v0.4.0',commit:'3'.repeat(40)});
  let c=f.open();await c.check();assert.equal(c.status().status,'current');await c.close();
  c=new UpdateAvailability(f.database,config,installed,async()=>{calls++;return ['v0.4.0'];},()=>1000000000);
  assert.equal(c.status().status,'available');assert.ok(c.interaction(['owner']));await c.check();assert.equal(calls,1);await c.close();
  c=new UpdateAvailability(f.database,config,{version:'v0.4.1',commit:'4'.repeat(40)},async()=>{throw Error('not due');},()=>1000000000);
  try{assert.equal(c.status().status,'current');assert.equal(c.interaction(['new-owner']),undefined);assert.equal(calls,1);}finally{await c.close();}
});
