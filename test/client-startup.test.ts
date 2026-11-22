import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend,type CommandBackend} from '../src/memoir-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
import {clientTimeouts} from '../src/client-deadline.ts';
import {grantDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {DelegatedReadAuthority,DelegatedReadClient,readingOperation} from '../src/delegated-read-client.ts';
import type {CommandInput,CommandRequest} from '../src/command-api.ts';
import {preparedClientContext} from './client-startup.ts';

const text=(result:any)=>result.content.map((part:any)=>part.text??'').join('\n');
const context=(result:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(result))![1];
const errors=(result:any)=>result.content.flatMap((part:any)=>{try{const value=JSON.parse(part.text);return value.error?[value.error]:[];}catch{return [];}});
const result=(...parts:string[])=>({content:parts.map(text=>({type:'text',text}))});
const failure=(error:string)=>JSON.stringify({error,message:'Fictional '+error});

async function fixture(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-client-startup-')));
  const alpha=createUnitEngine(join(root,'alpha'),'Alpha',crypto.randomUUID());
  const beta=createUnitEngine(join(root,'beta'),'Beta',crypto.randomUUID());
  const alphaMember=alpha.engine.createCredential(alpha.unit.memoir,'Fictional Alpha reader');
  const betaMember=beta.engine.createCredential(beta.unit.memoir,'Fictional Beta reader');
  const signing=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
  const grant=grantDelegatedReading(beta.engine,beta.unit.memoir,alpha.unit.memoir,'alpha-key',publicSigningKey(signing));
  const aconfig:DelegatedConfiguration={endpoint:'',issuers:[{memoir:alpha.unit.memoir,kid:'alpha-key',privateJwk:signing,routes:[]}]};
  const bconfig:DelegatedConfiguration={endpoint:'',issuers:[]};
  const a=createMemoryService(alpha.engine,{delegated:aconfig}),b=createMemoryService(beta.engine,{delegated:bconfig});
  a.listen(0,'127.0.0.1');b.listen(0,'127.0.0.1');await Promise.all([once(a,'listening'),once(b,'listening')]);
  aconfig.endpoint=`http://127.0.0.1:${(a.address() as any).port}/v1/commands`;
  bconfig.endpoint=`http://127.0.0.1:${(b.address() as any).port}/v1/commands`;
  aconfig.issuers[0].routes=[{name:'beta',target:beta.unit.memoir,endpoint:bconfig.endpoint,grant}];
  const traffic:{endpoint:string;body:any}[]=[],originalFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(input:any,init:any)=>{
    traffic.push({endpoint:String(input),body:JSON.parse(String(init.body))});return originalFetch(input,init);
  });
  const backend=new HttpCommandBackend(aconfig.endpoint,alphaMember.token);
  const betaBackend=new HttpCommandBackend(bconfig.endpoint,betaMember.token);
  return {root,alpha,beta,backend,betaBackend,traffic,close:async()=>{
    for(const server of [a,b])await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    alpha.engine.close();beta.engine.close();rmSync(root,{recursive:true,force:true});
  }};
}
function snapshot(store:ClientStateStore,c:string){
  const lease=store.claim(c);assert.ok(lease);try{return structuredClone(lease.value);}finally{lease.release();}
}
function authority(saved:any){
  const s=saved.state;
  return Object.fromEntries(['contract','source','metadata','contexts','sharedTeaching','teaching','bindings','targets','chains','inflight'].map(key=>[key,s[key]]));
}

test('missing common teaching blocks every dependent route without traffic and resumes the same durable startup',async t=>{
  const f=await fixture(t),path=join(f.root,'client','contexts.sqlite');
  let store=new ClientStateStore(path,'alpha'),client:MemoirClient|undefined;
  const advertised=await f.backend.contract(),betaContract=await f.betaBackend.contract();
  assert.equal(advertised.api,'0.4');assert.equal(betaContract.api,'0.4');assert.equal(advertised.teaching,betaContract.teaching);
  const requests:CommandRequest[]=[];let now=0,first=true;
  const clock=t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});
  const backend:CommandBackend={contract:signal=>f.backend.contract(signal),authorize:(...args)=>f.backend.authorize(...args),discover:(...args)=>f.backend.discover(...args),
    command:async(request,signal)=>{
      requests.push(JSON.parse(JSON.stringify(request)));const packet=await f.backend.command(request,signal);
      if(first){first=false;assert.equal(request.teachingView,'external');now+=clientTimeouts.startupConnectionMs+1;}
      return packet;
    }};
  try{
    client=new MemoirClient([{name:'alpha',backend}],{store});
    const partial=await client.call({command:'startup'}),c=context(partial);
    assert.match(text(partial),/Startup partially complete/);assert.deepEqual(errors(partial),['connection_timeout']);
    const before=snapshot(store,c);assert.equal(before.state.contract,undefined);assert.equal(before.state.source,undefined);
    assert.deepEqual(before.state.contexts,[]);assert.deepEqual(before.state.sharedTeaching,[]);assert.deepEqual(before.state.teaching,[]);
    assert.deepEqual(before.state.metadata[0][1],advertised);assert.ok(before.state.chains.routes.some((route:any)=>route.name==='beta'));
    // A constructed retained-known-target control reaches the discovery shape
    // whose old missing-contract check differed from the advertised route path.
    // It adds no grant, route, teaching, backend context or page-reading credit.
    const lease=store.claim(c)!;lease.value.state.targets.push(['unresolved', ['fictional-unresolved']]);
    lease.value.state.chains.origins.push([JSON.stringify(['unresolved','fictional-unresolved']),['account:alpha']]);
    lease.save(lease.value);lease.release();
    const guarded=authority(snapshot(store,c)),trafficBefore=f.traffic.length;
    for(const input of [
      {command:'read',arguments:{memoir:'alpha',page:'index'}},
      {command:'read',arguments:{memoir:'beta',page:'index'}},
      {command:'read',arguments:{memoir:'unresolved',page:'index'}},
      {command:'read',arguments:{memoir:'system',page:'purpose'}},
      {command:'help'},
    ]){
      const blocked=await client.call({...input,context:c});
      assert.equal(blocked.isError,true);assert.deepEqual(errors(blocked),['startup_required']);
      assert.match(text(blocked),/startup.*same.*context/);assert.doesNotMatch(text(blocked),/unsupported API/);
      assert.equal(f.traffic.length,trafficBefore);assert.deepEqual(authority(snapshot(store,c)),guarded);
    }
    client.close();store=new ClientStateStore(path,'alpha');client=new MemoirClient([{name:'alpha',backend}],{store});
    const starts:any[]=[];
    const resumed=await preparedClientContext({call:async input=>{
      const output=await client!.call({...input,context:input.context??c});starts.push(output);return output;
    }},['alpha']);
    assert.equal(resumed,c);assert.equal(starts.length,2);assert.match(text(starts[0]),/Recovered the earlier startup/);
    assert.match(text(starts[0]),/Startup partially complete/);assert.match(text(starts[1]),/# alpha \/ index/);
    assert.deepEqual(requests[1],requests[0],'recovery uses exactly the timed-out wire request, including request ID');
    const ready=snapshot(store,c);assert.equal(ready.state.contract.api,'0.4');assert.equal(ready.state.contexts.length,1);
    const backendContexts=f.alpha.engine.store.list('session').filter(s=>s.data.role==='external');assert.equal(backendContexts.length,1);
    const read=await client.call({command:'read',context:c,arguments:{memoir:'beta',page:'index'}});
    assert.equal(read.isError,undefined,text(read));assert.match(text(read),/# beta \/ index/);
  }finally{client?.close();t.mock.timers.reset();clock.mock.restore();await f.close();}
});

test('actual unsupported direct and delegated contracts remain contract mismatches after common preparation',async t=>{
  const f=await fixture(t);let client:MemoirClient|undefined;
  try{
    const direct:CommandBackend={contract:async()=>({...await f.betaBackend.contract(),api:'99' as any}),command:async()=>{throw Error('unsupported direct backend must not run');}};
    client=new MemoirClient([{name:'alpha',backend:f.backend},{name:'wrong',backend:direct,identity:'fictional-unrelated'}]);
    const startup=await client.call({command:'startup'}),c=context(startup);
    assert.ok(errors(startup).includes('contract_mismatch'));assert.match(text(startup),/# alpha \/ index/);
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'alpha',page:'index'}})).isError,undefined);
    // Signed source traffic with an actually unsupported request contract tests
    // the source compatibility boundary, not a fabricated response field.
    const state=(client as any).contexts.get(c),route=(await f.backend.contract()).routes![0];
    const delegated=new DelegatedReadClient(new DelegatedReadAuthority(route,f.backend,state.contexts.get('alpha'),()=>Math.floor(Date.now()/1000)),route.target,'beta','unsupported-contract');
    const before=f.traffic.length;
    await assert.rejects(()=>delegated.command({command:'read',arguments:{memoir:'beta',page:'index'}},{...state.contract,api:'99'},[...state.teaching.values()],readingOperation(performance.now()+5000),state.sharedTeaching),/contract_mismatch/);
    assert.ok(f.traffic.slice(before).some(call=>call.body.operation==='delegated_read'&&call.body.contract.api==='99'));
    assert.equal(f.beta.engine.store.list('remote-reader').length,0,'incompatible request grants no source reading credit');
    const allowed=await client.call({command:'read',context:c,arguments:{memoir:'beta',page:'index'}});
    assert.equal(allowed.isError,undefined,text(allowed));assert.match(text(allowed),/# beta \/ index/);
  }finally{client?.close();await f.close();}
});

function scripted(outputs:any[]){
  const calls:CommandInput[]=[];
  return {calls,call:async(input:CommandInput)=>{calls.push(input);assert.ok(outputs.length,'unexpected startup attempt');return outputs.shift();}};
}
test('fixture startup retains recovered index delivery and keeps all continuations in one context',async()=>{
  const client=scripted([
    result('Context ID: c-first',failure('connection_timeout'),'Startup partially complete.'),
    result('Context ID: c-first','# alpha / index\nFictional index.','Recovered the earlier startup result. Startup partially complete.'),
    result('Context ID: c-first','Startup complete.'),
  ]);
  assert.equal(await preparedClientContext(client,['alpha']),'c-first');
  assert.deepEqual(client.calls,[{command:'startup'},{command:'startup',context:'c-first'},{command:'startup',context:'c-first'}]);
});
test('fixture startup rejects terminal errors, unexplained partial results, missing indexes and changed contexts',async()=>{
  for(const outputs of [
    [result('Context ID: c-first',failure('contract_mismatch'),'Startup partially complete.')],
    [result('Context ID: c-first','Startup partially complete.')],
    [result('Context ID: c-first','Startup complete.')],
    [result('Context ID: c-first',failure('connection_timeout'),'Startup partially complete.'),result('Context ID: c-other','# alpha / index\nFictional index.')],
  ]){
    const expected=outputs.length,client=scripted(outputs);
    await assert.rejects(()=>preparedClientContext(client,['alpha']),/Startup results:/);
    assert.equal(client.calls.length,expected,'terminal state is not blindly retried');
    assert.ok(client.calls.every(call=>call.command==='startup'));
  }
});
test('fixture startup is bounded and retains the actual partial packet when its deadline expires',async t=>{
  let now=0;t.mock.method(Date,'now',()=>now);
  const output=result('Context ID: c-first',failure('startup_deferred'),'Startup partially complete.');let calls=0;
  await assert.rejects(()=>preparedClientContext({call:async()=>{calls++;now=60_000;return output;}},['alpha']),error=>{
    assert.match((error as Error).message,/60 seconds/);assert.match((error as Error).message,/startup_deferred/);assert.match((error as Error).message,/Startup results:/);return true;
  });
  assert.equal(calls,1);
});
