import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {generateKeyPairSync} from 'node:crypto';
import {cpSync,mkdtempSync,readFileSync,renameSync,rmSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUnitEngine,holdUnitForRestore} from '../src/unit.ts';
import {createLocalUnit} from '../src/unit-creation.ts';
import {inspectUnitHostReservation} from '../src/unit-placement.ts';
import {bindUnitPlacementAuthority} from '../src/unit-handover.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {releasedLocalStorage} from './released-local-storage.ts';
import {preparedClientContext} from './client-startup.ts';
import {fixtureTeaching} from './helpers.ts';
import {openHostStateFile} from '../src/host-state-file.ts';
import {inspectDeveloperFeedback} from '../src/developer-feedback.ts';
import {openUnitEngine} from '../src/unit-engine.ts';

const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
const env=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>!['MEMOIR_DELEGATED_CONFIGURATION','MEMOIR_UPDATE_CONFIGURATION'].includes(key)));
const fixture=()=>realpathSync(mkdtempSync(join(tmpdir(),'memoir-unit-service-')));
function bytes(path:string):unknown{return Object.fromEntries(readdirSync(path,{withFileTypes:true}).map(entry=>[entry.name,entry.isDirectory()?bytes(join(path,entry.name)):readFileSync(join(path,entry.name))]));}
async function start(args:string[],extra:Record<string,string>={}){
  const child=spawn(process.execPath,['src/memory-service.ts',...args],{env:{...env(),...extra},stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);
  const closed=once(child,'exit');
  const port=await new Promise<number>((resolve,reject)=>{
    const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('Service did not listen: '+output));},60_000);
    const data=()=>{const match=/listening on 127\.0\.0\.1:(\d+)\./.exec(output);if(match){clearTimeout(timer);child.stderr.off('data',data);resolve(Number(match[1]));}};
    child.stderr.on('data',data);child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',()=>{clearTimeout(timer);reject(Error('Service exited before listening: '+output));});
  });
  return {endpoint:`http://127.0.0.1:${port}/v1/commands`,port,output:()=>output,stop:async()=>{
    if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),120_000);
    try{const [code,signal]=await closed;assert.equal(code,0,output);assert.equal(signal,null,output);}finally{clearTimeout(timer);}
  }};
}
function refuses(args:string[],extra:Record<string,string>={}){
  const result=spawnSync(process.execPath,['src/memory-service.ts',...args],{env:{...env(),...extra},encoding:'utf8',timeout:120_000});
  assert.equal(result.status,1,result.stderr);assert.equal(result.signal,null);assert.doesNotMatch(result.stderr,/Memoir ordinary service listening on/);return result;
}

test('reader startup identifies mismatched teaching without exposing private paths or replacing it',()=>{
  const root=fixture(),directory=join(root,'fictional-sensitive-unit');
  const old=createUnitEngine(directory,'Fictional old teaching','stale',{systemPages:fixtureTeaching});
  const before=old.engine.store.get('system')!.data;old.engine.close();
  try{
    const result=refuses(['--unit',directory,'0']);
    assert.match(result.stderr,/\[teaching_mismatch\]/);
    assert.match(result.stderr,/compatible source version.*docs\/local-update\.md/);
    assert.doesNotMatch(result.stderr,/Usage:|fictional-sensitive-unit/);
    assert.equal(result.stdout,'');
    const reopened=openUnitEngine(directory);
    try{assert.deepEqual(reopened.store.get('system')!.data,before);}finally{reopened.close();}
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('reader startup distinguishes invalid arguments, storage and private configuration failures',()=>{
  const root=fixture(),directory=join(root,'fictional-sensitive-unit'),secret='fictional-sensitive-token';
  const {engine}=createUnitEngine(directory,'Fictional workshop','create');engine.close();
  const invalid=join(root,'fictional-sensitive-config.json'),host=join(root,'fictional-sensitive-host.sqlite');
  writeFileSync(invalid,`{"credential":"${secret}",`,{mode:0o600});
  writeFileSync(host,secret,{mode:0o600});
  const check=(args:string[],category:string,extra:Record<string,string>={})=>{
    const result=refuses(args,extra);
    assert.ok(result.stderr.includes(`[${category}]`),result.stderr);
    assert.equal(result.stdout,'');
    for(const value of [root,'fictional-sensitive',secret])assert.equal(result.stderr.includes(value),false,result.stderr);
    if(category==='arguments')assert.match(result.stderr,/Usage:/);
    else assert.doesNotMatch(result.stderr,/Usage:/);
  };
  try{
    const before=bytes(root);
    for(const args of [[],[directory,'0'],['--unit',directory,'0','--test-mode'],['--unit',directory,'-1'],['--unit',directory,'0','--unknown']])check(args,'arguments');
    assert.deepEqual(bytes(root),before,'invalid syntax does not open storage');
    check(['--unit',join(root,'fictional-sensitive-missing'),'0'],'unit_directory');
    check(['--unit',directory,'0','--host-state',join(root,'fictional-sensitive-missing.sqlite')],'host_state');
    check(['--unit',directory,'0','--host-state',host],'host_state');
    check(['--unit',directory,'0'],'reading_configuration',{MEMOIR_DELEGATED_CONFIGURATION:invalid});
    check(['--unit',directory,'0'],'update_configuration',{MEMOIR_UPDATE_CONFIGURATION:invalid});
    const descriptor=readFileSync(join(directory,'unit.json'));
    writeFileSync(join(directory,'unit.json'),`{"private":"${secret}",`);
    check(['--unit',directory,'0'],'unit_admission');writeFileSync(join(directory,'unit.json'),descriptor);
    const copy=join(root,'fictional-sensitive-copy');cpSync(directory,copy,{recursive:true});
    check(['--unit',copy,'0'],'unit_admission');
    holdUnitForRestore(directory,{memoir:JSON.parse(descriptor.toString()).memoir,generation:1,operation:'hold',processesStopped:true});
    check(['--unit',directory,'0'],'unit_admission');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('reader startup reports an occupied loopback port without leaking unit or configuration data',async()=>{
  const root=fixture(),directory=join(root,'fictional-sensitive-unit'),configuration=join(root,'fictional-sensitive-updates.json');
  const {engine}=createUnitEngine(directory,'Fictional workshop','create');engine.close();
  writeFileSync(configuration,JSON.stringify({repository:'fictional/workshop'}),{mode:0o600});
  const occupied=createServer();
  try{
    occupied.listen(0,'127.0.0.1');await once(occupied,'listening');
    const result=refuses(['--unit',directory,String((occupied.address() as {port:number}).port)],{MEMOIR_UPDATE_CONFIGURATION:configuration});
    assert.match(result.stderr,/\[port_in_use\].*already in use/);
    assert.doesNotMatch(result.stderr,/Usage:|fictional-sensitive|fictional\/workshop/);
    assert.equal(result.stdout,'');
  }finally{await new Promise<void>((resolve,reject)=>occupied.close(error=>error?reject(error):resolve()));rmSync(root,{recursive:true,force:true});}
});

test('unit reader process preserves authenticated reading and unsent input across SIGTERM/restart without its sibling',async()=>{
  const root=fixture(),directory=join(root,'workshop'),sibling=join(root,'sibling');
  const created=createLocalUnit(directory,'workshop',{name:'Fictional workshop',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  const connection=JSON.parse(readFileSync(created.connection!,'utf8'));
  const other=createUnitEngine(sibling,'Fictional absent sibling','sibling');other.engine.close();renameSync(sibling,join(root,'sibling-offline'));
  let service:Awaited<ReturnType<typeof start>>|undefined,client:MemoirClient|undefined;
  try{
    service=await start(['--unit',directory,'0']);
    client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(service.endpoint,connection.token)}]);
    const context=await preparedClientContext(client,['workshop']);
    assert.equal((await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}})).isError,undefined);
    assert.equal((await client.call({command:'contribute',context,arguments:{memoir:'workshop',text:'Fictional unsent observation retained across a reader restart.',sources:'own account'}})).isError,undefined);
    const before=await client.call({command:'unsent',context,arguments:{memoir:'workshop'}});assert.equal(before.isError,undefined);assert.match(text(before),/Fictional unsent observation/);
    const endpoint=service.endpoint;await assert.rejects(()=>new HttpCommandBackend(endpoint,'fictional-wrong-credential').contract());
    const port=service.port;await service.stop();service=undefined;
    service=await start(['--unit',directory,String(port)]);
    assert.equal((await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}})).isError,undefined);
    assert.deepEqual(await client.call({command:'unsent',context,arguments:{memoir:'workshop'}}),before);
    assert.equal((await new HttpCommandBackend(service.endpoint,connection.token).contract()).identity,created.memoir);
    assert.equal(service.output().includes(connection.token),false);
  }finally{client?.close();await service?.stop();rmSync(root,{recursive:true,force:true});}
});

test('native reader explicitly enrolls feedback and retains sent observations across restart in the host store',async()=>{
 const root=fixture(),directory=join(root,'workshop'),hostPath=join(root,'host.sqlite');
 const created=createLocalUnit(directory,'workshop',{name:'Fictional workshop',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'});
 const connection=JSON.parse(readFileSync(created.connection!,'utf8'));openHostStateFile(hostPath,{create:true}).close();
 let service:Awaited<ReturnType<typeof start>>|undefined,client:MemoirClient|undefined;
 try{
  service=await start(['--unit',directory,'0','--host-state',hostPath,'--test-mode']);
  const backend=new HttpCommandBackend(service.endpoint,connection.token);assert.equal((await backend.contract()).testMode,true);
  client=new MemoirClient([{name:'workshop',backend}]);const startup=await client.call({command:'startup'});
  const context=/Context ID: (c-[a-z0-9]+)/.exec(text(startup))![1];assert.match(text(startup),/Development test mode is on/);assert.match(text(startup),/system \/ testing/);
  const call=(command:string,args:any={})=>client!.call({command,context,arguments:{memoir:'workshop',...args}});
  assert.equal((await call('feedback',{text:'Fictional CLI reader feedback: the instruction was confusing; no private text included.'})).isError,undefined);
  assert.equal((await call('send')).isError,undefined);
  const first=inspectDeveloperFeedback(hostPath);assert.equal(first.items.length,1);assert.equal(first.items[0].role,'external');assert.match(first.items[0].text,/Fictional CLI reader feedback/);
  assert.doesNotMatch(JSON.stringify(first),new RegExp(connection.token));
  const port=service.port;await service.stop();service=undefined;
  service=await start(['--unit',directory,String(port),'--host-state',hostPath,'--test-mode']);
  assert.deepEqual(inspectDeveloperFeedback(hostPath).items,first.items);
  assert.equal((await call('feedback',{text:'Second fictional observation after reader restart.'})).isError,undefined);
  assert.equal((await call('send')).isError,undefined);assert.equal(inspectDeveloperFeedback(hostPath).items.length,2);
  await service.stop();service=undefined;
  service=await start(['--unit',directory,String(port),'--host-state',hostPath]);
  assert.equal((await new HttpCommandBackend(service.endpoint,connection.token).contract()).testMode,false);
  assert.equal(inspectDeveloperFeedback(hostPath).items.length,2,'disabling new enrollment preserves retained feedback');
 }finally{client?.close();await service?.stop();rmSync(root,{recursive:true,force:true});}
});

test('unit CLI offers placement proof only from explicit validated endpoint configuration',async()=>{
  const root=fixture(),directory=join(root,'workshop'),configuration=join(root,'reading.json');
  const {engine,unit}=createUnitEngine(directory,'Fictional guarded workshop','create'),credential=engine.createCredential(unit.memoir,'Fictional reader');engine.close();
  const authority=bindUnitPlacementAuthority(directory,{memoir:unit.memoir,generation:1,privateKey:generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'})});
  let service:Awaited<ReturnType<typeof start>>|undefined;
  try{
    service=await start(['--unit',directory,'0']);const {endpoint,port}=service;
    const identity={...authority,placement:inspectUnitHostReservation(directory,unit).placement.placement},route={...identity,address:{endpoint,sequence:1}};
    await assert.rejects(()=>new HttpCommandBackend(endpoint,credential.token,route).contract(),'no guessed placement endpoint');
    await service.stop();service=undefined;
    writeFileSync(configuration,JSON.stringify({delegated:{endpoint,issuers:[]}}),{mode:0o600});
    service=await start(['--unit',directory,String(port)],{MEMOIR_DELEGATED_CONFIGURATION:configuration});
    assert.equal((await new HttpCommandBackend(endpoint,credential.token,route).contract()).identity,unit.memoir);
    const challenge={operation:'unit_placement_proof',nonce:'a'.repeat(64),identity,endpoint};
    const proof=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(challenge)});assert.equal(proof.status,200);
    for(const body of [{...challenge,nonce:'bad'},{...challenge,identity:{...identity,memoir:'m_'+'0'.repeat(32)}},{...challenge,endpoint:endpoint+'/wrong'},{...challenge,identity:{...identity,endpoint}}]){
      assert.equal((await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).status,400);
    }
    await service.stop();service=undefined;
    writeFileSync(configuration,JSON.stringify({delegated:{endpoint:endpoint.replace('/v1/commands','/m/other/v1/commands'),issuers:[]}}),{mode:0o600});
    service=await start(['--unit',directory,String(port)],{MEMOIR_DELEGATED_CONFIGURATION:configuration});
    await assert.rejects(()=>new HttpCommandBackend(endpoint,credential.token,route).contract(),'configuration mismatch cannot prove another endpoint');
    await service.stop();service=undefined;
    holdUnitForRestore(directory,{memoir:unit.memoir,generation:1,operation:'hold',processesStopped:true});
    refuses(['--unit',directory,'0']);
  }finally{await service?.stop();rmSync(root,{recursive:true,force:true});}
});

test('unit reader refuses damage, portable copies, old syntax and malformed selection before listening',()=>{
  const root=fixture(),directory=join(root,'workshop');
  const {engine}=createUnitEngine(directory,'Fictional workshop','create');engine.close();
  try{
    const before=bytes(root);refuses(['--unit',directory,'0','--test-mode']);assert.deepEqual(bytes(root),before,'unsupported test mode refuses before opening unit or host storage');
    refuses([join(directory,'unit.sqlite'),'0']);
    for(const args of [['--unit'],['--unit',directory,'0','--unknown'],['--unit',directory,'0','--test-mode','extra'],['--unit',directory,'-1'],['--unit',join(root,'missing'),'0']])refuses(args);
    const copy=join(root,'copy');cpSync(directory,copy,{recursive:true});refuses(['--unit',copy,'0']);
    const descriptor=readFileSync(join(directory,'unit.json'));writeFileSync(join(directory,'unit.json'),'{}');refuses(['--unit',directory,'0']);writeFileSync(join(directory,'unit.json'),descriptor);
    renameSync(join(root,'.memoir-placements'),join(root,'catalog-preserved'));refuses(['--unit',directory,'0']);
    const stale=join(root,'stale'),old=createUnitEngine(stale,'Fictional old teaching','stale',{systemPages:fixtureTeaching});old.engine.close();refuses(['--unit',stale,'0']);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('legacy database syntax refuses before opening or changing the retained fixture',()=>{
  const root=fixture(),directory=join(root,'legacy');releasedLocalStorage(directory);
  try{
    const before=bytes(root);
    for(const args of [[join(directory,'instance.sqlite'),'0'],[join(directory,'instance.sqlite'),'0','--test-mode']])refuses(args);
    assert.deepEqual(bytes(root),before);
  }finally{rmSync(root,{recursive:true,force:true});}
});
