import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,realpathSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {MemoirClient,HttpCommandBackend,type CommandBackend} from '../src/memoir-client.ts';
import {createClientMcp} from '../src/client-mcp.ts';
import {commandHttp} from '../src/command-http.ts';
import {EMERGENCY_HALT_FILE,memoirAvailability,recordAvailabilityIncident,unavailableMessage} from '../src/availability.ts';

const text=(result:any)=>result.content.map((part:any)=>part.text??'').join('\n');
const context=(result:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(result))![1];
const decode=(result:any)=>JSON.parse(text(result));
async function native(name:string){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-client-stop-'))),directory=join(root,'unit');
  const {engine,unit}=createUnitEngine(directory,name,crypto.randomUUID()),credential=engine.createCredential(unit.memoir,'Fictional reader');
  const server=createMemoryService(engine);server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/v1/commands`;
  return {root,directory,engine,unit,credential,backend:new HttpCommandBackend(endpoint,credential.token),close:async()=>{
    server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));engine.close();rmSync(root,{recursive:true,force:true});
  }};
}
function stop(peer:Awaited<ReturnType<typeof native>>,state:'unavailable'|'processing_paused'='unavailable'){
  return recordAvailabilityIncident(peer.engine.store,{memoir:peer.unit.memoir,state,code:'fictional_private_diagnostic',origin:'PRIVATE-fault-text',at:peer.engine.now()});
}
function safeStop(result:any,name:string){
  assert.equal(decode(result).error,'memoir_unavailable');
  assert.equal(decode(result).message,`${name}: ${unavailableMessage} Other prepared memoirs remain usable.`);
  assert.doesNotMatch(text(result),/PRIVATE|fictional_private_diagnostic|Inspect sent\/unsent/);
}

test('native startup safety stop keeps its safe diagnosis through MCP while a healthy peer prepares',async()=>{
  const stopped=await native('Stopped'),healthy=await native('Healthy');
  try{
    stop(stopped);const incidents=stopped.engine.store.list('incident');
    assert.equal((await stopped.backend.contract()).identity,stopped.unit.memoir);
    const client=new MemoirClient([{name:'stopped',backend:stopped.backend},{name:'healthy',backend:healthy.backend}]),rpc=createClientMcp(client);
    const output=(await rpc({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command:'startup'}}})).result;
    const refused=output.content.find((part:any)=>part.text?.startsWith('{')&&JSON.parse(part.text).error==='memoir_unavailable');
    assert.ok(refused);safeStop({content:[refused]},'stopped');assert.match(text(output),/Startup partially complete/);
    const c=context(output);assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})).isError,undefined);
    assert.equal(stopped.engine.store.list('session').filter(s=>s.data.role==='external').length,0);
    assert.deepEqual(stopped.engine.store.list('incident'),incidents);
    assert.equal(stopped.engine.store.list('client-call').filter(call=>!call.data.packet).length,0,'failed new startup rolls back its protected receipt atomically');
    assert.equal(decode(await client.call({command:'read',context:c,arguments:{memoir:'stopped',page:'index'}})).error,'startup_required');
    assert.equal(stopped.engine.store.list('client-call').length,0,'ordinary call does not invent startup');
  }finally{await stopped.close();await healthy.close();}
});

test('a prepared native backend and its emergency stop preserve safe diagnosis and independent reading',async()=>{
  const stopped=await native('Stopped'),healthy=await native('Healthy');
  try{
    const client=new MemoirClient([{name:'stopped',backend:stopped.backend},{name:'healthy',backend:healthy.backend}]),c=context(await client.call({command:'startup'}));
    stop(stopped);const incidents=stopped.engine.store.list('incident');
    safeStop(await client.call({command:'read',context:c,arguments:{memoir:'stopped',page:'index'}}),'stopped');
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})).isError,undefined);
    assert.deepEqual(stopped.engine.store.list('incident'),incidents);
    writeFileSync(join(stopped.directory,EMERGENCY_HALT_FILE),JSON.stringify({origin:'PRIVATE-emergency'}),{mode:0o600});
    safeStop(await client.call({command:'read',context:c,arguments:{memoir:'stopped',page:'index'}}),'stopped');
    const fresh=await new MemoirClient([{name:'stopped',backend:stopped.backend}]).call({command:'startup'});
    const refused=fresh.content.find((part:any)=>part.text?.startsWith('{')&&JSON.parse(part.text).error==='memoir_unavailable');
    assert.ok(refused);safeStop({content:[refused]},'stopped');
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})).isError,undefined);
    assert.deepEqual(stopped.engine.store.list('incident'),incidents);
    unlinkSync(join(stopped.directory,EMERGENCY_HALT_FILE));
    assert.equal(memoirAvailability(stopped.engine.store,stopped.unit.memoir)?.state,'unavailable','removing the fictional marker cannot release its incident');
  }finally{await stopped.close();await healthy.close();}
});

test('a contribution refused by a safety stop is saved once after the repair, and the session is told',async()=>{
  // Report of November 17, 2026: after a save failed during a stop, the
  // context answered "no complete result for the previous request yet" on a
  // healthy server until a fresh startup.
  const peer=await native('Stopped');
  try{
    const client=new MemoirClient([{name:'stopped',backend:peer.backend}]),c=context(await client.call({command:'startup'}));
    const incident=stop(peer)!;
    safeStop(await client.call({command:'contribute',context:c,arguments:{memoir:'stopped',text:'Fictional sent during the stop',sources:'own account'}}),'stopped');
    safeStop(await client.call({command:'unsent',context:c,arguments:{memoir:'stopped'}}),'stopped');
    assert.equal(peer.engine.store.list('client-call').filter(call=>!call.data.packet).length,0,'the stop leaves no request waiting for a result');
    assert.equal(peer.engine.store.list('unsent_items',{memoir:peer.unit.memoir}).length,0);
    assert.equal(memoirAvailability(peer.engine.store,peer.unit.memoir)?.state,'unavailable','no call from the session clears the stop');
    const record=peer.engine.store.get(incident)!;record.state='resolved';peer.engine.store.put(record);
    const recovered=await client.call({command:'unsent',context:c,arguments:{memoir:'stopped'}});
    assert.equal(recovered.isError,undefined,text(recovered));
    assert.match(text(recovered),/Recovered the earlier contribute result from stopped\. The newly requested operation has not run; read this result before deciding what to do next\./);
    assert.equal(JSON.parse(recovered.content[0].text).item,1);
    const unsent=text(await client.call({command:'unsent',context:c,arguments:{memoir:'stopped'}}));
    assert.equal((unsent.match(/Fictional sent during the stop/g)??[]).length,1);assert.doesNotMatch(unsent,/Recovered|has not run/);
    assert.equal(peer.engine.store.list('client-call').filter(call=>call.data.command==='contribute').length,1);
  }finally{await peer.close();}
});

test('native processing pause still permits startup, reading and durable intake',async()=>{
  const peer=await native('Paused');
  try{
    stop(peer,'processing_paused');const incidents=peer.engine.store.list('incident');
    const client=new MemoirClient([{name:'paused',backend:peer.backend}]),started=await client.call({command:'startup'}),c=context(started);
    assert.doesNotMatch(text(started),/"error":"memoir_unavailable"|PRIVATE/);
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'paused',page:'index'}})).isError,undefined);
    assert.equal((await client.call({command:'contribute',context:c,arguments:{memoir:'paused',text:'Fictional queued observation',sources:'own account'}})).isError,undefined);
    assert.match(text(await client.call({command:'unsent',context:c,arguments:{memoir:'paused'}})),/Fictional queued observation/);
    const queued=peer.engine.store.list('unsent_items',{memoir:peer.unit.memoir});assert.equal(queued.length,1);
    assert.equal(queued[0].actor,peer.credential.credential);
    assert.deepEqual(queued[0].data.items.map((item:any)=>({kind:item.kind,text:item.text})),[{kind:'report',text:'Fictional queued observation'}]);
    assert.equal(peer.engine.store.list('task').length,0);
    assert.deepEqual(peer.engine.store.list('incident'),incidents);
    assert.equal(memoirAvailability(peer.engine.store,peer.unit.memoir)?.state,'processing_paused');
  }finally{await peer.close();}
});

test('HTTP refusal recognition accepts only the expected safe stop boundary and never backend text',async()=>{
  let status=503,body:any={error:'memoir_unavailable',message:'PRIVATE-backend-message',stack:'PRIVATE-stack'};
  const server=createServer((_req,res)=>{res.writeHead(status,{'content-type':'application/json'});res.end(typeof body==='string'?body:JSON.stringify(body));});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/v1/commands`;
  try{
    await assert.rejects(commandHttp(endpoint,'fictional-token',{}),{message:'memoir_unavailable'});
    const result=await new MemoirClient([{name:'stopped',backend:new HttpCommandBackend(endpoint,'fictional-token')}]).call({command:'startup'});
    const refused=result.content.find((part:any)=>part.text?.startsWith('{'));
    assert.ok(refused);safeStop({content:[refused]},'stopped');
    for(const [nextStatus,nextBody,expected] of [
      [400,{error:'memoir_unavailable',message:'PRIVATE'},'backend_unavailable'],
      [503,{error:'unknown_private_code',message:'PRIVATE'},'backend_unavailable'],
      [503,{error:{code:'memoir_unavailable'},message:'PRIVATE'},'backend_unavailable'],
      [503,'PRIVATE-not-json','invalid_backend_response'],
    ] as const){status=nextStatus;body=nextBody;await assert.rejects(commandHttp(endpoint,'fictional-token',{}),{message:expected});}
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('a healthy HTTP command packet keeps unknown-selector guidance instead of a false safety stop',async()=>{
  const peer=await native('Healthy');
  try{
    const client=new MemoirClient([{name:'healthy',backend:peer.backend}]),c=context(await client.call({command:'startup'}));
    const result=await client.call({command:'read',context:c,arguments:{memoir:'misspelled',page:'index'}});
    assert.equal(decode(result).error,'memoir_required','client rejects an unknown route without contacting another destination');
    const start=await peer.backend.command({contract:await peer.backend.contract(),alias:'healthy',requestId:'selector-start',input:{command:'startup'}});
    const packet=await peer.backend.command({contract:await peer.backend.contract(),alias:'healthy',requestId:'selector-read',acknowledge:start.requestId,input:{command:'read',context:start.context,arguments:{memoir:'misspelled',page:'index'}}});
    assert.equal(decode(packet.result).error,'memoir_unavailable');assert.match(text(packet.result),/Use a memoir name supplied by startup/);
    assert.doesNotMatch(text(packet.result),/administrator/);assert.equal(peer.engine.store.list('incident').length,0);
  }finally{await peer.close();}
});

test('a safe-stop diagnosis does not replace or repeat an uncertain protected mutation',async()=>{
  const peer=await native('Protected'),healthy=await native('Healthy');
  try{
    const requests:any[]=[],packets:any[]=[];let lose=true;
    const backend:CommandBackend={contract:signal=>peer.backend.contract(signal),command:async(request,signal)=>{
      if(request.input.command==='contribute')requests.push(structuredClone(request));
      const packet=await peer.backend.command(request,signal);
      if(request.input.command==='contribute'){
        assert.equal(packet.result.isError,undefined,'the contribution must succeed before its response is lost');
        packets.push(structuredClone(packet));
        if(lose){lose=false;throw Error('memoir_unavailable');}
      }
      return packet;
    }};
    const client=new MemoirClient([{name:'protected',backend},{name:'healthy',backend:healthy.backend}]),c=context(await client.call({command:'startup'}));
    const stopped=await client.call({command:'contribute',context:c,arguments:{memoir:'protected',text:'Fictional retained once',sources:'own account'}});
    assert.equal(lose,false,'the successful contribution response must actually be withheld');
    assert.equal(requests.length,1);assert.equal(packets.length,1);safeStop(stopped,'protected');
    assert.equal(packets[0].requestId,requests[0].requestId);
    const retained=peer.engine.store.list('unsent_items',{memoir:peer.unit.memoir});assert.equal(retained.length,1);
    assert.equal(retained[0].actor,peer.credential.credential);assert.equal(retained[0].data.context,retained[0].parent);
    assert.deepEqual(retained[0].data.items.map((item:any)=>({kind:item.kind,text:item.text})),[{kind:'report',text:'Fictional retained once'}]);
    const calls=peer.engine.store.list('client-call').filter(call=>call.data.command==='contribute');assert.equal(calls.length,1);
    assert.deepEqual(calls[0].data.packet,packets[0]);
    assert.equal((await client.call({command:'read',context:c,arguments:{memoir:'healthy',page:'index'}})).isError,undefined);
    assert.equal(requests.length,1,'using a healthy peer must not retry the uncertain contribution');
    const recovered=await client.call({command:'contribute',context:c,arguments:{memoir:'protected',text:'Must not execute',sources:'own account'}});
    assert.deepEqual(recovered,{...packets[0].result,content:[...packets[0].result.content,{type:'text',text:'Recovered the earlier contribute result from protected. The newly requested operation has not run; read this result before deciding what to do next.'}]});
    assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.deepEqual(packets[0],packets[1]);
    assert.deepEqual(peer.engine.store.list('unsent_items',{memoir:peer.unit.memoir}),retained);
    assert.deepEqual(peer.engine.store.list('client-call').filter(call=>call.data.command==='contribute'),calls);
    const unsent=text(await client.call({command:'unsent',context:c,arguments:{memoir:'protected'}}));
    assert.equal((unsent.match(/Fictional retained once/g)??[]).length,1);assert.doesNotMatch(unsent,/Must not execute/);
  }finally{await peer.close();await healthy.close();}
});
