import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createCommandApi,type CommandPacket,type CommandRequest} from '../src/command-api.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {clientTimeouts} from '../src/client-deadline.ts';

const text=(result:any)=>result.content.map((part:any)=>part.text).join('\n');
const context=(result:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(result))![1];
const error=(result:any)=>JSON.parse(text(result)).error;
function deferred<T>() {
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(r=>resolve=r);
  return {promise,resolve};
}
function clock(t:any) {
  let now=0;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setTimeout']});
  return async(ms:number)=>{now+=ms;t.mock.timers.tick(ms);await nextTurn();};
}
function peer(t:any,name:string) {
  const dir=mkdtempSync(join(tmpdir(),'memoir-client-availability-'));
  const {engine,unit}=createUnitEngine(join(dir,'unit'),name,crypto.randomUUID());
  const memoir={memoir:unit.memoir,index:unit.ordinary.root},account=engine.createAccount(memoir.memoir,name);
  const api=createCommandApi(engine);
  const backend:CommandBackend={contract:async()=>api.contract(),command:async request=>{
    try{return await api.command(account.token,request);}
    catch(error){throw Error((error as Error&{code?:string}).code??(error as Error).message);}
  }};
  t.after(()=>{engine.close();rmSync(dir,{recursive:true,force:true});});
  return {engine,memoir,backend};
}

test('silent startup contract probes run together and release a healthy peer after one probe budget',async t=>{
  const healthy=peer(t,'Healthy'),advance=clock(t),called:string[]=[],signals:AbortSignal[]=[];
  const silent=(name:string):CommandBackend=>({
    contract:async signal=>{called.push(name);signals.push(signal!);return new Promise(()=>{});},
    command:async()=>{throw Error('unreachable');},
  });
  const client=new MemoirClient([{name:'first',backend:silent('first')},{name:'second',backend:silent('second')},{name:'healthy',backend:healthy.backend}]);
  const startup=client.call({command:'startup'});await nextTurn();
  assert.deepEqual(called,['first','second']);
  await advance(clientTimeouts.startupConnectionMs);
  const result=await startup,c=context(result);
  assert.match(text(result),/# healthy \/ index/);
  assert.equal((text(result).match(/connection_timeout/g)??[]).length,2);
  assert.ok(signals.every(signal=>signal.aborted));
  assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})),/# healthy \/ index/);
});

test('startup command deadlines preserve teaching order and do not admit a late startup packet',async t=>{
  const slow=peer(t,'Slow'),healthy=peer(t,'Healthy'),advance=clock(t),late=deferred<CommandPacket>();
  let held:CommandPacket|undefined,first=true;
  const backend:CommandBackend={contract:slow.backend.contract,command:async(request,signal)=>{
    const packet=await slow.backend.command(request);
    if(first){first=false;held=packet;return late.promise;}
    return packet;
  }};
  const client=new MemoirClient([{name:'slow',backend},{name:'healthy',backend:healthy.backend}]);
  const startup=client.call({command:'startup'});await nextTurn();assert.ok(held);
  await advance(clientTimeouts.startupConnectionMs);
  const result=await startup,c=context(result);
  assert.match(text(result),/connection_timeout/);assert.match(text(result),/# healthy \/ index/);
  assert.equal((text(result).match(/^# system \/ purpose$/gm)??[]).length,1);
  held!.memoirs.push('late-only-route');late.resolve(held!);await nextTurn();
  assert.equal(error(await client.call({command:'read',context:c,arguments:{memoir:'late-only-route',page:'index'}})),'memoir_required');
  assert.equal(error(await client.call({command:'read',context:c,arguments:{memoir:'slow',page:'index'}})),'startup_required');
  const recovered=await client.call({command:'startup',context:c});
  assert.match(text(recovered),/Recovered the earlier startup/);assert.match(text(recovered),/Startup partially complete/);
  assert.doesNotMatch(text(recovered),/# slow \/ index/,'recovery returns the original teaching-only startup');
  assert.match(text(await client.call({command:'startup',context:c})),/# slow \/ index/);
  assert.equal(slow.engine.store.list('session').filter(s=>s.data.role==='external').length,1);
});

test('startup has one aggregate budget and explicit startup recovers deferred selections',async t=>{
  const healthy=peer(t,'Healthy'),advance=clock(t);
  let commands=0;
  const blocked:CommandBackend={contract:healthy.backend.contract,command:async()=>{commands++;return new Promise(()=>{});}};
  const client=new MemoirClient([...Array.from({length:8},(_,i)=>({name:`slow${i}`,backend:blocked})),{name:'healthy',backend:healthy.backend}]);
  const startup=client.call({command:'startup'});await nextTurn();
  for(let i=0;i<clientTimeouts.startupMs/clientTimeouts.startupConnectionMs;i++)await advance(clientTimeouts.startupConnectionMs);
  const result=await startup,c=context(result);
  assert.equal(commands,5,'later commands are not dispatched after the total budget');
  assert.match(text(result),/healthy was not attempted/);
  const prepared=await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}});
  assert.equal(error(prepared),'startup_required');assert.doesNotMatch(text(prepared),/# healthy \/ index/);
  const retry=client.call({command:'startup',context:c});await nextTurn();
  for(let i=0;i<clientTimeouts.startupMs/clientTimeouts.startupConnectionMs;i++)await advance(clientTimeouts.startupConnectionMs);
  assert.match(text(await retry),/# healthy \/ index/);
  assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})),/# healthy \/ index/);
});

test('ordinary timeout retains exact mutation recovery and releases independent local work',async t=>{
  const slow=peer(t,'Slow'),healthy=peer(t,'Healthy'),late=deferred<CommandPacket>();
  let held:CommandPacket|undefined,first=true,signal:AbortSignal|undefined;
  const requests:CommandRequest[]=[];
  const backend:CommandBackend={contract:slow.backend.contract,command:async(request,s)=>{
    requests.push(request);
    const packet=await slow.backend.command(request);
    if(request.input.command==='contribute'&&first){first=false;held=packet;signal=s;return late.promise;}
    return packet;
  }};
  const client=new MemoirClient([{name:'slow',backend},{name:'healthy',backend:healthy.backend}]);
  const c=context(await client.call({command:'startup'})),advance=clock(t);
  const pending=client.call({command:'contribute',context:c,arguments:{memoir:'slow',text:'Fictional saved once',sources:'own account'}});
  await nextTurn();assert.ok(held);
  await advance(clientTimeouts.ordinaryMs);
  assert.equal(error(await pending),'connection_timeout');assert.ok(signal?.aborted);
  assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})),/# healthy \/ index/);
  late.resolve(held!);await nextTurn();
  const recovery=await client.prepare({command:'contribute',context:c,arguments:{memoir:'slow',text:'Must not be executed',sources:'own account'}});
  assert.match(text(recovery.result),/Recovered the earlier contribute/);
  const repeated=await client.prepare({command:'unsent',context:c,arguments:{memoir:'slow'}});
  assert.equal(repeated.delivery,recovery.delivery,'recovered output is still staged until actual adapter acceptance');
  client.delivered(recovery.delivery);
  const unsent=text(await client.call({command:'unsent',context:c,arguments:{memoir:'slow'}}));
  assert.equal((unsent.match(/Fictional saved once/g)??[]).length,1);assert.doesNotMatch(unsent,/Must not be executed/);
  const mutations=requests.filter(r=>r.input.command==='contribute');
  assert.equal(mutations.length,2);assert.deepEqual(mutations[0],mutations[1],'only the exact retained request is replayed');
});

test('ordinary contract and command share one deadline, even when a backend ignores abort',async t=>{
  const healthy=peer(t,'Healthy'),client=new MemoirClient([{name:'healthy',backend:healthy.backend}]);
  const c=context(await client.call({command:'startup'}));
  const advance=clock(t),contract=deferred<Awaited<ReturnType<CommandBackend['contract']>>>();
  const original=healthy.backend.contract;
  healthy.backend.contract=()=>contract.promise;
  let commandSignal:AbortSignal|undefined;
  healthy.backend.command=async(_request,signal)=>{commandSignal=signal;return new Promise(()=>{});};
  const pending=client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}});
  await advance(4_000);contract.resolve(await original());await nextTurn();assert.ok(commandSignal);
  await advance(1_000);assert.equal(error(await pending),'connection_timeout');assert.ok(commandSignal!.aborted);
});

test('intentional wait retains its long deadline and the existing context serialization rule',async t=>{
  const healthy=peer(t,'Healthy'),client=new MemoirClient([{name:'healthy',backend:healthy.backend}]);
  const started=await client.call({command:'startup'}),c=context(started),advance=clock(t),waiting=deferred<CommandPacket>();
  const command=healthy.backend.command;
  let signal:AbortSignal|undefined,settled=false;
  healthy.backend.command=async(request,s)=>{
    if(request.input.command==='wait'){signal=s;return waiting.promise;}
    return command(request,s);
  };
  const pending=client.call({command:'wait',context:c,arguments:{memoir:'healthy',batch:'b-fiction'}}).then(result=>{settled=true;return result;});
  await nextTurn();await advance(50_000);
  assert.equal(settled,false);assert.equal(signal!.aborted,false);
  assert.equal(error(await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})),'context_busy');
  await advance(clientTimeouts.waitMs-50_000);
  assert.equal(error(await pending),'connection_timeout');assert.ok(signal!.aborted);
});

test('a wait that misses its deadline is not retained: later calls run as asked',async t=>{
  // Reports of November 26 and 29, 2026: after one wait failed, every later
  // call to that memoir retried the wait first under its own five-second
  // deadline, which a fifty-second hold could never meet.
  const healthy=peer(t,'Healthy'),client=new MemoirClient([{name:'healthy',backend:healthy.backend}]);
  const c=context(await client.call({command:'startup'})),advance=clock(t),command=healthy.backend.command;
  const sent:CommandRequest[]=[];
  healthy.backend.command=async(request,s)=>{
    sent.push(request);
    return request.input.command==='wait'?new Promise<CommandPacket>(()=>{}):command(request,s);
  };
  const pending=client.call({command:'wait',context:c,arguments:{memoir:'healthy',batch:'b-fiction'}});
  await nextTurn();await advance(clientTimeouts.waitMs);
  const timedOut=await pending,message=JSON.parse(text(timedOut)).message;
  assert.equal(error(timedOut),'connection_timeout');
  assert.match(message,/^healthy did not answer this wait within the call's deadline\. A wait only observes a batch: nothing was changed or lost/);
  assert.match(message,/Call wait again with the same batch to keep waiting, or sent to check it without waiting\. Your next call to healthy runs as asked\./);
  assert.doesNotMatch(message,/retried first|recovers any pending result|fresh context/);
  const read=await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}});
  assert.equal(read.isError,undefined,text(read));assert.match(text(read),/# healthy \/ index/);assert.doesNotMatch(text(read),/Retried|Recovered|has not run/);
  const saved=await client.call({command:'contribute',context:c,arguments:{memoir:'healthy',text:'Fictional note after the wait.',sources:'own account'}});
  assert.equal(saved.isError,undefined,text(saved));
  assert.deepEqual(sent.map(r=>r.input.command),['wait','read','contribute'],'the failed wait was sent once and never again');
  // A second wait is a new request: it is not confused with the first.
  const again=client.call({command:'wait',context:c,arguments:{memoir:'healthy',batch:'b-fiction'}});
  await nextTurn();await advance(clientTimeouts.waitMs);assert.equal(error(await again),'connection_timeout');
  assert.notEqual(sent[3].requestId,sent[0].requestId);
  assert.equal(healthy.engine.store.list('unsent_items')[0].data.items.length,1);
});

test('a wait retained by an earlier client release is dropped, while a retained contribution is still recovered first',async t=>{
  const healthy=peer(t,'Healthy'),client=new MemoirClient([{name:'healthy',backend:healthy.backend}]);
  const c=context(await client.call({command:'startup'})),command=healthy.backend.command;
  const sent:CommandRequest[]=[];let lose=true;
  healthy.backend.command=async(request,s)=>{
    sent.push(request);const packet=await command(request,s);
    if(request.input.command==='contribute'&&lose){lose=false;throw Error('connection_timeout');}
    return packet;
  };
  const state=(client as any).contexts.get(c),backendContext=state.contexts.get('healthy');
  state.inflight.set('healthy',{contract:await healthy.backend.contract(),alias:'healthy',received:[],requestId:'wait-from-earlier-release',input:{command:'wait',context:backendContext,arguments:{memoir:'healthy',batch:'b-fiction'}}});
  const read=await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}});
  assert.equal(read.isError,undefined,text(read));assert.doesNotMatch(text(read),/Retried|has not run/);
  assert.deepEqual(sent.map(r=>r.input.command),['read']);assert.equal(state.inflight.size,0);
  // Unchanged: a protected request whose response was lost is recovered before new work, also by a wait.
  assert.equal(error(await client.call({command:'contribute',context:c,arguments:{memoir:'healthy',text:'Fictional retained once.',sources:'own account'}})),'connection_timeout');
  const recovered=await client.call({command:'wait',context:c,arguments:{memoir:'healthy',batch:'b-fiction'}});
  assert.match(text(recovered),/Recovered the earlier contribute result from healthy\. The newly requested operation has not run/);
  assert.deepEqual(sent.map(r=>r.input.command),['read','contribute','contribute']);assert.equal(sent[1].requestId,sent[2].requestId);
  assert.equal(healthy.engine.store.list('unsent_items')[0].data.items.length,1);
});

test('an executing source request remains recoverable after timeout and an early recovery attempt',async t=>{
  const source=peer(t,'Source'),client=new MemoirClient([{name:'source',backend:source.backend}]);
  const c=context(await client.call({command:'startup'})),advance=clock(t),release=deferred<void>();
  const original=source.engine.findSemantic.bind(source.engine);
  let searches=0;
  source.engine.findSemantic=async(...args)=>{searches++;await release.promise;return original(...args);};
  const pending=client.call({command:'find',context:c,arguments:{memoir:'source',query:'fictional'}});
  await nextTurn();assert.equal(searches,1);
  await advance(clientTimeouts.ordinaryMs);assert.equal(error(await pending),'connection_timeout');
  const early=client.call({command:'read',context:c,arguments:{memoir:'source',page:'index'}});
  await nextTurn();assert.equal(searches,2);
  await advance(clientTimeouts.ordinaryMs);const replayed=await early;assert.equal(error(replayed),'connection_timeout');
  const message=JSON.parse(text(replayed)).message;
  assert.match(message,/earlier find \(query "fictional"\), which was retried first/);assert.match(message,/requested read \(page index\) has not run/);
  release.resolve();await nextTurn();
  const recovered=await client.call({command:'read',context:c,arguments:{memoir:'source',page:'index'}});
  assert.match(text(recovered),/Retried the earlier find/);assert.equal(searches,3);
  assert.equal(source.engine.store.list('client-call').length,2,'teaching startup and ordinary startup are protected separately');
  assert.match(text(await client.call({command:'read',context:c,arguments:{memoir:'source',page:'index'}})),/# source \/ index/);
});
