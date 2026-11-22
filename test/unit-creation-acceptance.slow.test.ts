import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,existsSync,rmSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer,type RequestListener} from 'node:http';
import {once} from 'node:events';
import {createLocalUnit,type UnitCreationStage} from '../src/unit-creation.ts';
import {openUnitEngine} from '../src/unit.ts';
import {createCommandEndpoint} from '../src/command-endpoint.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {fixtureTeaching} from './helpers.ts';
const request={name:'Fictional interrupted workshop',account:'Fictional interrupted owner',endpoint:'http://127.0.0.1:9/v1/commands'};
const stages:UnitCreationStage[]=['host','staged','reserved','manifest','files','schema','prepared','data-committed','committed','delivered','descriptor','activation-committed','activated'];
for(const stage of stages)test(`independent SIGKILL at installation ${stage} resumes its bound identity`,t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-create-kill-')),directory=join(root,'workshop');t.after(()=>rmSync(root,{recursive:true,force:true}));
  const child=spawnSync(process.execPath,['test/fixtures/unit-creation-child.ts',directory,stage],{encoding:'utf8',timeout:120_000});assert.equal(child.signal,'SIGKILL',child.stderr);
  const staged=join(directory+'.creation','installation.json'),manifest=existsSync(join(directory,'installation.json'))?join(directory,'installation.json'):existsSync(staged)?staged:null;
  const unit=manifest?JSON.parse(readFileSync(manifest,'utf8')).unit:null;
  assert.equal(Boolean(unit),stage!=='host','every published manifest retains its allocated identity');
  const committed=stages.indexOf(stage)>=stages.indexOf('data-committed'),prepared=committed?readFileSync(join(directory,'connection.prepared.json')):null;
  if(stages.indexOf(stage)<stages.indexOf('activation-committed'))assert.throws(()=>openUnitEngine(directory),'no ordinary admission before activation');
  const result=createLocalUnit(directory,'workshop',request,{systemPages:fixtureTeaching});assert.equal(result.state,'complete');if(unit)assert.equal(result.memoir,unit.memoir);
  if(prepared)assert.deepEqual(readFileSync(result.connection!),prepared,'the committed private output survives restart exactly');
  assert.equal(existsSync(join(directory,'processing-owner.json')),false);
  const c=JSON.parse(readFileSync(result.connection!,'utf8')),e=openUnitEngine(directory);try{
    assert.equal(e.connectionAccess(c.token).permission,'owner');assert.equal(e.connectionAccess(c.token).account,result.account);
    assert.equal(e.store.list('memoir').filter(r=>r.data.kind==='ordinary').length,1);assert.equal(e.store.list('account',{memoir:result.memoir}).length,1);assert.equal(e.store.list('credential',{memoir:result.memoir,state:'active'}).length,1);
  }finally{e.close();}
});

test('independent creation and replay never attempt to open sibling content',()=>{
  const script=String.raw`
    import assert from 'node:assert/strict';
    import {registerHooks} from 'node:module';
    import {mkdtempSync,renameSync,rmSync,realpathSync} from 'node:fs';
    import {join} from 'node:path';import {tmpdir} from 'node:os';
    const wrapper='data:text/javascript,'+encodeURIComponent('import * as sqlite from "node:sqlite"; export * from "node:sqlite"; export class DatabaseSync extends sqlite.DatabaseSync {constructor(path,options={}){(globalThis.opens??=[]).push(String(path));super(path,options);}}');
    const hook=registerHooks({resolve(specifier,context,next){return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);}});
    const {createUnitEngine}=await import(process.argv[1]),{createLocalUnit}=await import(process.argv[2]),{fixtureTeaching}=await import(process.argv[3]);
    const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-unit-create-opens-'))),sibling=join(root,'sibling'),directory=join(root,'new-unit');
    const old=createUnitEngine(sibling,'Fictional sibling','sibling',{systemPages:fixtureTeaching});old.engine.close();renameSync(sibling,join(root,'sibling-absent'));globalThis.opens=[];
    try{const input={name:'Fictional new unit',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'};
      const first=createLocalUnit(directory,'new-unit',input,{systemPages:fixtureTeaching});assert.deepEqual(createLocalUnit(directory,'new-unit',input,{systemPages:fixtureTeaching}),first);
      assert.deepEqual([...new Set(globalThis.opens)].sort(),[join(root,'.memoir-placements','catalog.sqlite'),join(directory,'unit.sqlite')].sort());console.log(JSON.stringify({opens:globalThis.opens.length,onlySelectedUnit:true}));
    }finally{hook.deregister();rmSync(root,{recursive:true,force:true});}
  `;
  const output=execFileSync(process.execPath,['--input-type=module','-e',script,new URL('../src/unit.ts',import.meta.url).href,new URL('../src/unit-creation.ts',import.meta.url).href,new URL('./helpers.ts',import.meta.url).href],{encoding:'utf8',timeout:120_000});
  const result=JSON.parse(output.trim());assert.ok(result.opens>0);assert.equal(result.onlySelectedUnit,true);
});

test('operator CLI delivers a connection that the standard client loads for fresh HTTP startup',async t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-create-cli-')),directory=join(root,'workshop');t.after(()=>rmSync(root,{recursive:true,force:true}));
  let handler:RequestListener=(_req,res)=>{res.writeHead(503);res.end();};
  const server=createServer((req,res)=>handler(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/v1/commands`,requestFile=join(root,'private-request.json');
  writeFileSync(requestFile,JSON.stringify({...request,endpoint}),{mode:0o600});
  let engine:ReturnType<typeof openUnitEngine>|undefined,client:ReturnType<typeof loadClientConfiguration>['client'];
  try{
    const child=spawnSync(process.execPath,['src/local-admin.ts','unit-create',directory,'workshop',requestFile],{encoding:'utf8',timeout:120_000});assert.equal(child.status,0,child.stderr);
    const result=JSON.parse(child.stdout),connection=JSON.parse(readFileSync(result.connection,'utf8'));
    assert.equal(result.state,'complete');assert.equal(child.stdout.includes(connection.token),false);
    engine=openUnitEngine(directory);handler=createCommandEndpoint(engine);assert.equal(engine.connectionAccess(connection.token).permission,'owner');
    const configuration=join(root,'stdio.json');writeFileSync(configuration,JSON.stringify({connections:[connection]}),{mode:0o600});client=loadClientConfiguration(configuration,false).client;assert.ok(client);
    const started=await client.call({command:'startup'});assert.equal(started.isError,undefined,JSON.stringify(started));
    const context=/Context ID: (c-[a-z0-9]+)/.exec(started.content.map((c:{type?:string;text?:string})=>c.type==='text'?c.text:'').join('\n'))?.[1];assert.ok(context);
    const read=await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}});assert.equal(read.isError,undefined,JSON.stringify(read));
    const replay=spawnSync(process.execPath,['src/local-admin.ts','unit-create',directory,'workshop',requestFile],{encoding:'utf8',timeout:120_000});assert.equal(replay.status,0,replay.stderr);assert.deepEqual(JSON.parse(replay.stdout),result);
    assert.equal(engine.store.list('account').filter(a=>a.data.owner).length,1);
  }finally{client?.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));engine?.close();}
});
