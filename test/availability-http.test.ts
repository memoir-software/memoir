import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {connect} from 'node:net';
import {setImmediate} from 'node:timers/promises';
import {mkdtempSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {setupUnit} from './native-helpers.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {memoirAvailability,recordAvailabilityIncident} from '../src/availability.ts';
import {updatingNotice} from '../src/development-pause.ts';
import {MemoirError} from '../src/store.ts';

function fixture(){const f=setupUnit(undefined,{systemPages:loadSystem()});return {...f,a:{...f.a,account:f.a.credential}};}

for(const route of ['/v1/commands'])test(`client disconnect during ${route} body delivery creates no service incident`,{timeout:30000},async()=>{
 const {e,a,m}=fixture(),server=createMemoryService(e);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const port=(server.address() as {port:number}).port;
 try{
  const incoming=once(server,'request');
  const socket=connect(port,'127.0.0.1');await once(socket,'connect');
  socket.write(`POST ${route} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${a.token}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"partial":`);
  const [req]=await incoming;
  const aborted=once(req,'aborted');socket.destroy();await aborted;await setImmediate();
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  assert.equal(e.store.list('incident').length,0);
  const healthy=await fetch(`http://127.0.0.1:${port}/v1/commands`,{method:'POST',headers:{authorization:`Bearer ${a.token}`,'content-type':'application/json'},body:JSON.stringify({operation:'current_pages'})});
  assert.equal(healthy.status,200);await healthy.arrayBuffer();
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));e.close();}
});

test('typed corruption during command authentication is a persistent failure, not a rejected credential',{timeout:30000},async t=>{
 const {e,a,m}=fixture(),server=createMemoryService(e);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  t.mock.method(e,'accountCredential',()=>{throw new MemoirError('content_integrity','Private corrupt record detail');});
  const response=await fetch(`http://127.0.0.1:${(server.address() as {port:number}).port}/v1/commands`,{method:'POST',headers:{authorization:`Bearer ${a.token}`,'content-type':'application/json'},body:JSON.stringify({operation:'contract'})});
  assert.equal(response.status,503);
  const body=await response.json() as any;assert.equal(body.error,'memoir_unavailable');assert.doesNotMatch(JSON.stringify(body),/Private corrupt/);
  assert.equal(memoirAvailability(e.store,m.memoir)?.state,'unavailable');
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));e.close();}
});

 test('deployment maintenance remains separate from error recovery and invalid configuration refuses',()=>{
 const {e,m}=fixture();try{
  const file=join(dirname(e.databasePath),'development-pause.json');
  writeFileSync(file,JSON.stringify({updating:true}));
  assert.match(updatingNotice(e.store)!,/being updated/);
  assert.equal(memoirAvailability(e.store,m.memoir),null);
  unlinkSync(file);assert.equal(updatingNotice(e.store),null);
  writeFileSync(file,'[]');assert.throws(()=>updatingNotice(e.store),/JSON object/);
  assert.equal(memoirAvailability(e.store,m.memoir),null);
 }finally{e.close();}
});

test('native account inspection conceals another unit and its unavailable home',()=>{
 const {e,a,m}=fixture(),hidden=fixture();try{
  for(const inspect of [()=>e.currentPagesForAccount(a.token,hidden.m.memoir),()=>e.exportForAccount(a.token,hidden.m.memoir)])assert.throws(inspect,{code:'unavailable'});
  recordAvailabilityIncident(hidden.e.store,{memoir:hidden.m.memoir,state:'unavailable',code:'fixture',origin:'fixture',at:hidden.e.now()});
  for(const inspect of [()=>e.currentPagesForAccount(a.token,hidden.m.memoir),()=>e.exportForAccount(a.token,hidden.m.memoir)])assert.throws(inspect,{code:'unavailable'});
  recordAvailabilityIncident(e.store,{memoir:m.memoir,state:'unavailable',code:'fixture',origin:'fixture',at:e.now()});
  for(const inspect of [()=>e.currentPagesForAccount(a.token,m.memoir),()=>e.exportForAccount(a.token,m.memoir)])assert.throws(inspect,{code:'memoir_unavailable'});
 }finally{e.close();hidden.e.close();}
});
