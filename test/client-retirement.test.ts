import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createUnitEngine} from '../src/unit.ts';
import {loadAccountConnection} from '../src/account-connection.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {commandsClient,hostedClient} from './direct-client.ts';

test('retired AI methods create no readers; the Memoir MCP client and human observation work',async()=>{
 const root=join(realpathSync(mkdtempSync(join(tmpdir(),'memoir-retirement-'))),'instance');
 const {engine:e,unit}=createUnitEngine(root,'Fictional workshop','found'),a=e.createAccount(unit.memoir,'Owner',true);
 const server=createMemoryService(e);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const commands=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`,ui=commandsClient(commands,a.token);
 try{
  const before=e.store.list('session').map(s=>s.id);
  for(const operation of ['initialize','tools/list','tools/call','ping','close','export','monitor']){
   const response=await ui.post({operation,connection:'old-connection',params:{name:'startup',arguments:{}}});
   assert.equal(response.status,400,operation);assert.equal((await response.json() as any).error,'invalid_request');
  }
  assert.equal((await ui.post({operation:'contract'},{'x-memoir-multi-context':'1'})).status,200,'the retired header changes nothing');
  assert.deepEqual(e.store.list('session').map(s=>s.id),before);
  assert.equal((await ui.command('monitor',{view:'open'})).isError,false);
  assert.deepEqual(e.store.list('session').map(s=>s.id),before);
  for(let n=0;n<2;n++){
   const host=await hostedClient(commands,a.token);
   try{
    assert.match((await host.startup()).content[0].text,/Context ID: c-/);
    const page=await host.call('read',{memoir:'memoir',page:'index'});
    assert.equal(page.isError,undefined);assert.match(page.content[0].text,/preserves useful knowledge/);
   }finally{await host.close();}
  }
  assert.equal(e.store.list('session').length,before.length+2);
 }finally{await new Promise<void>(done=>{server.close(()=>done());server.closeAllConnections();});e.close();}
});

test('human account configuration rejects unsafe endpoints without disclosing credentials',()=>{
 const root=mkdtempSync(join(tmpdir(),'memoir-account-config-')),path=join(root,'connection.json');
 for(const endpoint of ['http://example.com/v1/commands','https://example.com/v1/mcp','https://example.com/v1/memory','https://user:secret@example.com/v1/commands','https://example.com/v1/commands?token=secret','https://example.com/xv1/commands']){
  writeFileSync(path,JSON.stringify({endpoint,credential:'FICTIONAL_SECRET'}));
  assert.throws(()=>loadAccountConnection(path),error=>!String(error).includes('FICTIONAL_SECRET')&&!String(error).includes('token=secret'),endpoint);
 }
 for(const endpoint of ['https://example.com/v1/commands','https://example.com/m/workshop/v1/commands','http://127.0.0.1:4319/v1/commands']){
  writeFileSync(path,JSON.stringify({endpoint,credential:'fictional'}));assert.equal(loadAccountConnection(path).endpoint,endpoint);
 }
});
