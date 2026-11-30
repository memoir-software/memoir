import test from 'node:test';
import assert from 'node:assert/strict';
import {mcpClient} from './direct-client.ts';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {MemoryBridge} from '../src/memory-bridge.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {contextIdFromText} from '../src/context-id.ts';
import {oldSavingSetting,setup,prepare,dispatcher,attachFixtureResources} from './helpers.ts';
import {enrollDogfood,dogfoodStatus} from '../src/test-feedback.ts';
import type {MessageInput} from '../src/engine/messages.ts';
import {unansweredMemoryLimit} from '../src/refusals.ts';
const key=()=>crypto.randomUUID(),minute=60_000;
/** A memoir on a clock the test sets, with one outside context. */
function fixture(start='2026-10-19T09:00:00.000Z'){
  const f=setup();f.e.close();let now=Date.parse(start);
  const open=()=>{const e=new Engine(f.path,()=>new Date(now).toISOString(),{unit:f.unit}),host=attachFixtureResources(e,f.hostPath);e.attachFeedbackState(host);return e;};
  return {...f,e:open(),open,advance:(ms:number)=>{now+=ms;}};
}
function fill(e:Engine,token:string,memoir:string){
  e.unsent.source(token,memoir,{title:'Fictional notice, 2026-10-19',content:'The workshop closes at five.'},key());
  return e.unsent.add(token,memoir,{kind:'report',text:'The workshop closes at five.'},key()).item;
}
const started=(e:Engine)=>async(task:string)=>{e.tasks.start(task,key(),key());};
const timer=(d:unknown)=>(d as any).timer;

test('Automatic and previously held sends stage testimony once, including replay, while denied sends stage nothing',()=>{
  for(const mode of ['auto','confirm'] as const){
    const f=fixture(),{e,m,s,a}=f;try{
      oldSavingSetting(e,a.account,mode,1);
      const testimony='I tested a fictional idle save and observed its result.';
      e.unsent.add(s.token,m.memoir,{kind:'report',text:testimony},key());
      e.unsent.migrateSavingModes();f.advance(2*minute);e.unsent.idleDue([m.memoir]);
      if(mode==='confirm'){
        assert.equal(e.store.list('report-source').length,0);assert.equal(e.store.list('batch').length,0);
        const held=e.store.list('held')[0],sent=e.unsent.heldSend(a.token,held.id);
        assert.deepEqual(e.unsent.heldSend(a.token,held.id),sent);
      }else e.unsent.idleDue([m.memoir]);
      assert.equal(e.store.list('batch').length,1);assert.equal(e.store.list('report-source').length,1);assert.equal(e.store.list('source').length,0);
      const batch=e.store.list('batch')[0],source=e.store.get(batch.data.sources[0])!;
      assert.equal(source.data.content,testimony);assert.match(source.data.description,/^AI testimony: report item 1 /);
      for(let n=1;n<unansweredMemoryLimit;n++){
        e.unsent.add(s.token,m.memoir,{kind:'report',text:`Fictional observation ${n}.`},key());
        const request=key(),sent=e.unsent.send(s.token,m.memoir,request);assert.deepEqual(e.unsent.send(s.token,m.memoir,request),sent);
      }
      const before=e.store.list('report-source');
      e.unsent.add(s.token,m.memoir,{kind:'report',text:'This must stay unsent.'},key());
      assert.throws(()=>e.unsent.send(s.token,m.memoir,key()),{code:'bulk_import_unsupported'});
      assert.deepEqual(e.store.list('report-source'),before);assert.equal(e.store.list('source').length,0);assert.equal(e.store.list('batch').length,unansweredMemoryLimit);
      assert.equal(e.unsent.list(s.token,m.memoir).items[0].text,'This must stay unsent.');
    }finally{e.close();}
  }
});

test('AUTO sends the idle unsent items at its deadline on a mocked clock and tells the context exactly once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),{e,m,s}=f,errors:unknown[]=[];
  const host=dispatcher(e,m.memoir,started(e),(_,error)=>errors.push(error),{ordinary:[]});
  try{
    fill(e,s.token,m.memoir);await host.reconcile();await host.idle();
    assert.ok(timer(host));assert.equal(e.store.list('batch').length,0);
    f.advance(29*minute);t.mock.timers.tick(29*minute);await host.idle();assert.equal(e.store.list('batch').length,0);
    f.advance(minute);t.mock.timers.tick(minute);await host.idle();
    const [batch]=e.store.list('batch');assert.ok(batch);assert.equal(batch.data.context,s.session);
    assert.equal(e.store.get(`unsent:${s.session}:${m.memoir}`)!.state,'empty');assert.equal(timer(host),undefined);
    const [notice,...more]=e.unsent.activity([s.session]);assert.deepEqual(more,[]);
    assert.match(notice,new RegExp(`sent this context's unsent items.*batch ${batch.id} \\(report item 1\\)`));
    assert.deepEqual(e.unsent.activity([s.session]),[]);assert.deepEqual(errors,[]);
  }finally{host.dispose();e.close();}
});

test('upgrade keeps old drafts in the account inbox until the person decides',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),{e,m,s,a}=f,errors:unknown[]=[];
  oldSavingSetting(e,m.memoir,'confirm',10);
  const host=dispatcher(e,m.memoir,started(e),(_,error)=>errors.push(error),{ordinary:[]});
  try{
    fill(e,s.token,m.memoir);e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.'},key());
    f.advance(10*minute);e.unsent.migrateSavingModes();await host.reconcile();t.mock.timers.tick(10*minute);await host.idle();
    assert.equal(e.store.list('batch').length,0);const [held]=e.store.list('held');assert.equal(held.state,'pending');assert.equal(held.actor,a.account);
    assert.match(e.unsent.activity([s.session])[0],new RegExp(`held batch ${held.id}`));
    // A helper's startup leaves it out: only the person can send or discard it (#526).
    const helper=new MemoryBridge(e,a.token).call('startup',{indexes:false},'a-helper-context',key()).content[0].text;
    assert.match(helper,/Index deferred/);assert.ok(!helper.includes(held.id)&&!helper.includes('held({'),helper);
    // A fresh context of the same account learns of it at startup.
    const bridge=new MemoryBridge(e,a.token),status=bridge.call('startup',{},'a-later-context',key()).content[0].text;
    assert.match(status,new RegExp(`held batch ${held.id} \\(2 items\\).*held\\(\\{send:"${held.id}"\\}\\)`));
    const box=e.inbox(bridge.hostReader('a-later-context').token);assert.equal(box.held.count,1);
    assert.deepEqual(box.held.items[0].items.map(i=>i.kind),['report','report']);assert.equal(box.held.items[0].sources[0].title,'Fictional notice, 2026-10-19');
    assert.throws(()=>e.unsent.heldSend(e.createAccount(m.memoir,'Other').token,held.id),{code:'unavailable'});
    const sent=e.unsent.heldSend(a.token,held.id) as any;assert.deepEqual(sent.batches.map((p:any)=>[p.kind,p.items]),[['report',[1,2]]]);
    assert.deepEqual(e.unsent.heldSend(a.token,held.id),sent);assert.equal(e.inbox(s.token).held.count,0);
    // Sent from any surface, it leaves a trace: held() names how it was
    // resolved, and its batches name the held batch they came from (#713).
    const ids=sent.batches.map((p:any)=>p.batch);
    assert.deepEqual(e.inbox(s.token).held.resolved,[{held:held.id,status:'sent',at:'2026-10-19T09:10:00.000Z',batches:ids}]);
    assert.deepEqual(e.batches.list(s.token).batches.map(p=>[p.batch,p.held]).sort(),ids.map((id:string)=>[id,held.id]).sort());
    assert.equal(e.batches.wait(s.token,ids[0]).held,held.id);
    assert.deepEqual(e.store.db.prepare(`SELECT json_extract(data,'$.held') AS held FROM events WHERE type='held_sent'`).all().map(r=>r.held),[held.id]);
    assert.ok(e.store.get(sent.batches[0].batch)!.data.context===s.session,'the batch keeps its one context');
    assert.throws(()=>e.unsent.heldDiscard(a.token,held.id),{code:'unavailable'});assert.deepEqual(errors,[]);
  }finally{host.dispose();e.close();}
});

/** A second account on the fixture's memoir with its own prepared context. */
function collector(e:Engine,memoir:string){
  const c=e.createAccount(memoir,'Fictional collector'),s=e.contexts.open(c.token,'collector');prepare(e,s.token,s.entry);
  return {...c,...s,token:c.token,context:s.token};
}
test('upgrade honors account overrides and isolates source-only material before the next report',()=>{
  const f=fixture(),{m,s,a}=f;let e=f.e;
  try{
    oldSavingSetting(e,m.memoir,'confirm',10);
    const c=collector(e,m.memoir);
    oldSavingSetting(e,c.account,'auto',5);
    e.unsent.source(s.token,m.memoir,{title:'Private draft',content:'Keep this excerpt private.'},key());
    fill(e,c.context,m.memoir);
    e.close();e=f.open();
    const [held]=e.store.list('held');assert.equal(held.actor,a.account);assert.equal(held.data.sources[0].content,'Keep this excerpt private.');
    assert.throws(()=>e.unsent.heldSend(a.token,held.id),{code:'nothing_unsent'});
    assert.equal(e.store.get(m.memoir)!.data.idleMinutes,10);assert.equal(e.store.get(c.account)!.data.idleMinutes,5);
    assert.equal(e.store.get(m.memoir)!.data.saving,undefined);assert.equal(e.store.get(c.account)!.data.saving,undefined);
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'Fresh public observation.'},key());
    f.advance(5*minute);assert.equal(e.unsent.idleDue([m.memoir]).length,1);assert.equal(e.store.list('batch')[0].actor,c.account);
    e.close();e=f.open();assert.deepEqual(e.store.list('held'),[held]);
    f.advance(5*minute);assert.equal(e.unsent.idleDue([m.memoir]).length,1);
    assert.equal(e.store.list('report-source').some(r=>r.data.content==='Keep this excerpt private.'),false);
    assert.equal(e.store.list('source').length,0);
  }finally{e.close();}
});

test('a held batch\'s send carries no test-mode reminder: the approver does not owe the original context\'s reflection (#874)',()=>{
  const f=fixture(),{e,m,s,a}=f;
  try{
    enrollDogfood(e,s.session,'reader');
    const hold=(...items:MessageInput[])=>{for(const item of items)e.unsent.add(s.token,m.memoir,item,key());oldSavingSetting(e,a.account);e.unsent.migrateSavingModes();return e.store.list('held').find(h=>h.state==='pending')!.id;};
    const first=hold({kind:'report',text:'The hours page seems stale.'}),sent=e.unsent.heldSend(a.token,first) as any;
    assert.deepEqual([dogfoodStatus(e,s.session).enabled,dogfoodStatus(e,s.session).reflected],[true,false],'the original context still owes its reflection');
    assert.deepEqual(Object.keys(sent),['held','batches','delivered']);
    assert.deepEqual(e.unsent.heldSend(a.token,first),sent,'a repeated send returns the same result');
    const second=hold({kind:'report',text:'Another concern.'},{kind:'feedback',text:'The held batch was clear.'});
    assert.deepEqual(Object.keys(e.unsent.heldSend(a.token,second) as any),['held','batches','delivered']);
  }finally{e.close();}
});

test('idle keeps a refused report whole while delivering developer feedback separately',async()=>{
  const f=fixture(),{e,m,s,a}=f;
  try{
    // The entire report is refused while ten earlier reports await replies.
    for(let i=0;i<unansweredMemoryLimit;i++){e.unsent.add(s.token,m.memoir,{kind:'report',text:`Fact ${i}.`},key());e.unsent.send(s.token,m.memoir,key());}
    const earlier=new Set(e.store.list('batch').map(b=>b.id));
    enrollDogfood(e,s.session,'idle-feedback');
    e.unsent.source(s.token,m.memoir,{title:'Fictional held notice',content:'The gate closes at six.'},key());
    e.unsent.add(s.token,m.memoir,{kind:'report',text:'One fact too many.'},key());e.unsent.add(s.token,m.memoir,{kind:'report',text:'The hours page seems stale.'},key());
    const feedback='The fictional idle interface was useful.';e.unsent.add(s.token,m.memoir,{kind:'feedback',text:feedback},key());
    f.advance(30*minute);assert.equal(e.unsent.idleDue([m.memoir]).length,1);
    assert.deepEqual(e.store.list('batch').filter(b=>!earlier.has(b.id)),[]);
    assert.deepEqual(e.feedbackStore.list('developer-feedback').map(r=>r.data.text),[feedback]);
    assert.equal(JSON.stringify(e.exportForAccount(e.createAccount(m.memoir,'Ordinary observer').token)).includes(feedback),false);
    const [held]=e.store.list('held');assert.equal(held.data.refusal.code,'bulk_import_unsupported');assert.deepEqual(held.data.items.map((i:any)=>[i.item,i.kind,i.text]),[[11,'report','One fact too many.'],[12,'report','The hours page seems stale.']]);
    assert.deepEqual(held.data.sources.map((source:any)=>[source.title,source.content]),[['Fictional held notice','The gate closes at six.']]);
    assert.match(e.unsent.activity([s.session])[0],new RegExp(`sent .*delivered item 13.*could not send items 11, 12 .*bulk memory import.*held batch ${held.id}`));
    assert.throws(()=>e.unsent.heldSend(a.token,held.id),{code:'bulk_import_unsupported'});
    assert.deepEqual(e.unsent.heldDiscard(a.token,held.id),{held:held.id,status:'discarded'});assert.equal(e.inbox(s.token).held.count,0);
    assert.deepEqual(e.inbox(s.token).held.resolved,[{held:held.id,status:'discarded',at:'2026-10-19T09:30:00.000Z'}]);
    assert.equal(e.batches.list(s.token).batches[0].held,undefined,'an idle send names no held batch');
  }finally{e.close();}
});

test('the idle deadline is re-armed after a restart from the retained unsent items',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),{m,s}=f;let e=f.e;const errors:unknown[]=[];
  let host=dispatcher(e,m.memoir,started(e),(_,error)=>errors.push(error),{ordinary:[]});
  try{
    fill(e,s.token,m.memoir);await host.reconcile();await host.idle();assert.ok(timer(host));
    host.dispose();e.close();f.advance(20*minute);t.mock.timers.tick(20*minute);
    e=f.open();host=dispatcher(e,m.memoir,started(e),(_,error)=>errors.push(error),{ordinary:[]});
    await host.reconcile();await host.idle();assert.equal(e.store.list('batch').length,0);
    f.advance(10*minute);t.mock.timers.tick(10*minute);await host.idle();
    assert.equal(e.store.list('batch').length,1);assert.deepEqual(errors,[]);
  }finally{host.dispose();e.close();}
});

test('absence of work: no timer and no writes without open unsent items; a call rewrites their last call at most once a minute',async()=>{
  const f=fixture(),{e,m,s}=f,errors:unknown[]=[];
  const host=dispatcher(e,m.memoir,started(e),(_,error)=>errors.push(error),{ordinary:[]});
  try{
    let writes=e.store.writes;
    for(let i=0;i<5;i++)await host.reconcile();await host.idle();
    assert.equal(timer(host),undefined);assert.equal(e.store.writes,writes);
    // Reads with no unsent items write nothing.
    assert.deepEqual(e.unsent.activity([s.session]),[]);assert.equal(e.store.writes,writes);
    fill(e,s.token,m.memoir);writes=e.store.writes;
    f.advance(59_000);assert.deepEqual(e.unsent.activity([s.session]),[]);assert.equal(e.store.writes,writes);
    f.advance(2_000);e.unsent.activity([s.session]);assert.equal(e.store.writes,writes+1);
    assert.equal(e.store.get(`unsent:${s.session}:${m.memoir}`)!.data.lastCall,new Date(Date.parse('2026-10-19T09:00:00.000Z')+61_000).toISOString());
    e.unsent.activity([s.session]);assert.equal(e.store.writes,writes+1);
    e.unsent.send(s.token,m.memoir,key());await new Promise(r=>setImmediate(r));await host.idle();
    assert.equal(timer(host),undefined);writes=e.store.writes;e.unsent.activity([s.session]);assert.equal(e.store.writes,writes);
    assert.deepEqual(errors,[]);
  }finally{host.dispose();e.close();}
});

test('every call with a context ID through the Memoir MCP client counts as activity and carries the notice once',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-idle-')),database=join(dir,'server.sqlite');let now=Date.parse('2026-10-19T09:00:00.000Z');
  const {e,m:team,a}=setup(()=>new Date(now).toISOString(),{systemPages:loadSystem(),title:'Fictional idle workshop'}),token=a.token;
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const mcp=await mcpClient(`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,token);let sequence=0;
  const rpc=async(method:string,params:unknown)=>(await (await fetch(mcp.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${mcp.token}`},body:JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})})).json() as any);
  const call=async(command:string,args:unknown,context?:string)=>{
    const result=(await rpc('tools/call',{name:'memoir',arguments:{command,...(context?{context}:{}),arguments:args}})).result;
    assert.notEqual(result.isError,true,`${command}: ${JSON.stringify(result)}`);return result;
  };
  const unsent=async(context:string)=>JSON.parse((await call('unsent',{memoir:'memoir'},context)).content[0].text);
  try{
    const context=contextIdFromText((await call('startup',{})).content[0].text)!;
    await call('read',{memoir:'memoir',page:'index'},context);
    await call('source',{memoir:'memoir',title:'Fictional owner note',excerpt:'Deliveries end at 17:00.'},context);
    await call('contribute',{memoir:'memoir',text:'Deliveries end at 17:00.',sources:[1]},context);
    const listed=await unsent(context);assert.deepEqual([listed.items.length,listed.sources.length],[1,1]);
    // An account command with the context ID counts as activity too.
    now+=20*minute;await call('inbox',{},context);now+=20*minute;
    assert.deepEqual(e.unsent.idleDue([team.memoir]),[],'the inbox call kept the context active');
    now+=10*minute;assert.equal(e.unsent.idleDue([team.memoir]).length,1);
    const result=await call('unsent',{memoir:'memoir'},context);
    assert.equal(result.content.length,2);assert.deepEqual(JSON.parse(result.content[0].text).items,[]);assert.match(result.content[1].text,/sent this context's unsent items/);
    assert.equal((await call('unsent',{memoir:'memoir'},context)).content.length,1);
    const after=await unsent(context);assert.deepEqual([after.items,after.sources,after.characters],[[],[],0]);
  }finally{await mcp.close();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});e.close();}
});
