/** Independent process interruption and operator-to-client acceptance; fictional data only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,existsSync,rmSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createLocalUnit} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit.ts';
import {changeUnitAccess} from '../src/unit-access.ts';
import {type AccessRequest,type AccessHooks} from '../src/access-operation.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {loadClientConfiguration} from '../src/client-config.ts';

const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
const stages:Parameters<NonNullable<AccessHooks['at']>>[0][]=['request','staged','committed','connection','complete','cleaned'];
for(const operation of ['grant','replace','revoke'] as const)for(const stage of stages)test(`independent SIGKILL at unit access ${operation}/${stage} commits once`,t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-access-kill-')),directory=join(root,'workshop');t.after(()=>rmSync(root,{recursive:true,force:true}));
  const endpoint='http://127.0.0.1:9/v1/commands',initial=createLocalUnit(directory,'workshop',{name:'Fictional interrupted workshop',account:'Fictional owner',endpoint});
  const delivery={scope:null,endpoint,connection:'workshop'},request:AccessRequest=operation==='grant'?{operation,memoir:initial.memoir,name:'Fictional participant',...delivery}:
    operation==='replace'?{operation,credential:initial.account!,...delivery}:{operation,credential:initial.account!};
  const requestPath=join(root,'request.json');save(requestPath,request);
  const child=spawnSync(process.execPath,['test/fixtures/unit-access-child.ts',directory,stage,requestPath],{encoding:'utf8',timeout:120_000});
  assert.equal(child.signal,'SIGKILL',child.stderr);assert.equal(existsSync(join(directory,'processing-owner.json')),true);
  const committed=stages.indexOf(stage)>=stages.indexOf('committed'),prepared=join(directory,'access','requested','prepared.json'),connection=join(directory,'access','requested','connection.json');
  const retained=operation==='revoke'||!committed?null:existsSync(connection)?read(connection):read(prepared).connection;
  const result=changeUnitAccess(directory,'requested',request);assert.deepEqual(changeUnitAccess(directory,'requested',request),result);
  assert.equal(result.state,'complete');assert.equal(existsSync(join(directory,'processing-owner.json')),false);
  const e=openUnitEngine(directory);try{
    assert.equal(e.store.list('account',{memoir:initial.memoir}).length,operation==='grant'?2:1);
    assert.equal(e.store.list('credential',{memoir:initial.memoir,state:'active'}).length,operation==='grant'?2:operation==='replace'?1:0);
    if(result.connection){const entry=read(result.connection);assert.equal(e.connectionAccess(entry.token).account,result.credential);if(retained)assert.deepEqual(entry,retained);}
    assert.equal(e.store.list('task').length,0);assert.equal(e.store.get(`budget:${initial.memoir}`)!.data.balance,0);
  }finally{e.close();}
});

test('independent access preview, change and replay never attempt sibling content opens, even with a pending sibling delivery',()=>{
  const script=String.raw`
    import assert from 'node:assert/strict';import {registerHooks} from 'node:module';
    import {mkdtempSync,renameSync,rmSync,realpathSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
    const wrapper='data:text/javascript,'+encodeURIComponent('import * as sqlite from "node:sqlite"; export * from "node:sqlite"; export class DatabaseSync extends sqlite.DatabaseSync {constructor(path,options={}){(globalThis.opens??=[]).push(String(path));super(path,options);}}');
    const hook=registerHooks({resolve(specifier,context,next){return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);}});
    const {createLocalUnit}=await import(process.argv[1]),{changeUnitAccess,previewUnitAccess}=await import(process.argv[2]);
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-unit-access-opens-'))),sibling=join(root,'sibling'),directory=join(root,'selected');
    try{
      const endpoint='http://127.0.0.1:9/v1/commands',s=createLocalUnit(sibling,'sibling',{name:'Fictional sibling',account:'Sibling owner',endpoint}),a=createLocalUnit(directory,'selected',{name:'Selected unit',account:'Selected owner',endpoint});
      const request={operation:'grant',memoir:a.memoir,name:'Selected participant',scope:null,endpoint,connection:'selected'};
      assert.throws(()=>changeUnitAccess(sibling,'unfinished',{...request,memoir:s.memoir},{at:stage=>{if(stage==='committed')throw Error('fictional pending sibling');}}),/fictional pending sibling/);
      renameSync(sibling,join(root,'sibling-absent'));globalThis.opens=[];
      assert.equal(previewUnitAccess(directory,request).applied,false);const first=changeUnitAccess(directory,'grant',request);assert.deepEqual(changeUnitAccess(directory,'grant',request),first);
      assert.deepEqual([...new Set(globalThis.opens)].sort(),[join(root,'.memoir-placements','catalog.sqlite'),join(directory,'unit.sqlite')].sort());
      console.log(JSON.stringify({opens:globalThis.opens.length,onlySelectedUnit:true}));
    }finally{hook.deregister();rmSync(root,{recursive:true,force:true});}
  `;
  const output=execFileSync(process.execPath,['--input-type=module','-e',script,new URL('../src/unit-creation.ts',import.meta.url).href,new URL('../src/unit-access.ts',import.meta.url).href],{encoding:'utf8',timeout:120_000});
  const result=JSON.parse(output.trim());assert.ok(result.opens>0);assert.equal(result.onlySelectedUnit,true);
});

test('real CLI grant loads in the standard client; replacement revokes old HTTP contexts while preserving participant history',async t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-access-cli-')),directory=join(root,'workshop');t.after(()=>rmSync(root,{recursive:true,force:true}));
  const initial=createLocalUnit(directory,'workshop',{name:'Fictional CLI workshop',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'}),e=openUnitEngine(directory),server=createMemoryService(e);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`,endpoint=base+'/v1/commands',requestPath=join(root,'request.json');
  const clients:NonNullable<ReturnType<typeof loadClientConfiguration>['client']>[]=[];
  const command=(key:string,request:AccessRequest,dry=false)=>{
    save(requestPath,request);const child=spawnSync(process.execPath,['src/local-admin.ts','unit-access',directory,key,requestPath,...(dry?['--dry-run']:[])],{encoding:'utf8',timeout:120_000});assert.equal(child.status,0,child.stderr);return {result:JSON.parse(child.stdout),stdout:child.stdout};
  };
  const load=(entry:unknown,name:string)=>{const path=join(root,name+'.json');save(path,{connections:[entry]});const client=loadClientConfiguration(path,false).client!;clients.push(client);return client;};
  const text=(result:any)=>result.content.map((block:{type?:string;text?:string})=>block.type==='text'?block.text:'').join('\n');
  try{
    const request:AccessRequest={operation:'grant',memoir:initial.memoir,name:'Fictional CLI participant',scope:null,endpoint,connection:'workshop'};
    assert.equal(command('grant',request,true).result.applied,false);assert.equal(existsSync(join(directory,'access')),false);
    const granted=command('grant',request),entry=read(granted.result.connection);assert.equal(granted.stdout.includes(entry.token),false);assert.equal(e.connectionAccess(entry.token).permission,'ordinary');
    const client=load(entry,'first'),started=await client.call({command:'startup'});assert.equal(started.isError,undefined,JSON.stringify(started));
    const context=/Context ID: (c-[a-z0-9]+)/.exec(text(started))?.[1];assert.ok(context);
    const page=await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}});assert.equal(page.isError,undefined,JSON.stringify(page));
    const privatePage=await client.call({command:'read',context,arguments:{memoir:'workshop-editor-memory',page:'index'}});assert.equal(privatePage.isError,true);
    const contribution='Fictional retained contribution before credential replacement.';
    const memory=await client.call({command:'contribute',context,arguments:{memoir:'workshop',text:contribution,sources:'own account'}});assert.equal(memory.isError,undefined,JSON.stringify(memory));
    const contributions=e.store.list('unsent_items',{memoir:initial.memoir});assert.equal(contributions.length,1);assert.equal(contributions[0].actor,granted.result.credential);
    assert.deepEqual(contributions[0].data.items.map((item:any)=>({kind:item.kind,text:item.text,pages:item.pages})),[{kind:'report',text:contribution,pages:[]}]);
    assert.equal(contributions[0].data.context,contributions[0].parent);
    assert.equal(e.store.get(contributions[0].parent)!.actor,granted.result.credential);
    const replacement:AccessRequest={operation:'replace',credential:granted.result.credential,scope:null,endpoint,connection:'workshop'};
    const replaced=command('replace',replacement),newEntry=read(replaced.result.connection);assert.equal(replaced.result.credential,granted.result.credential);
    assert.deepEqual(e.store.list('unsent_items',{memoir:initial.memoir}),contributions);assert.equal(e.connectionAccess(newEntry.token).account,granted.result.credential);
    assert.throws(()=>e.connectionAccess(entry.token),{code:'unavailable'});
    assert.equal((await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}})).isError,true);
    const fresh=load(newEntry,'fresh'),freshStartup=await fresh.call({command:'startup'});assert.equal(freshStartup.isError,undefined,JSON.stringify(freshStartup));
    const revoke:AccessRequest={operation:'revoke',credential:granted.result.credential};command('revoke',revoke);assert.throws(()=>e.connectionAccess(newEntry.token),{code:'unavailable'});
    assert.deepEqual(e.store.list('unsent_items',{memoir:initial.memoir}),contributions,'revocation retains the exact contribution and original author context');
    const restored=command('restore',replacement),current=read(restored.result.connection);assert.equal(command('revoke',revoke).result.access,'superseded');
    const replay=command('grant',request).result;assert.equal(replay.access,'superseded');assert.equal(replay.connection,null);
    assert.equal(e.connectionAccess(current.token).account,granted.result.credential);assert.equal(e.connectionAccess(read(initial.connection!).token).account,initial.account);
    for(const token of [entry.token,newEntry.token])assert.throws(()=>e.connectionAccess(token),{code:'unavailable'});
    assert.deepEqual(e.store.list('unsent_items',{memoir:initial.memoir}),contributions,'restoring access and replaying old keys cannot rewrite contribution history');
    assert.equal(e.store.list('task').length,0);assert.equal(e.store.list('resource').length,0);assert.equal(e.store.get(`budget:${initial.memoir}`)!.data.balance,0);
    assert.equal(existsSync(granted.result.connection+'.state'),false,'client state remains outside immutable access delivery');
  }finally{for(const client of clients)client.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));e.close();}
});
