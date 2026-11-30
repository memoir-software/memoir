import {createUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createServer} from 'node:http';
import {createCommandApi} from '../src/command-api.ts';
import {DatabaseSync} from 'node:sqlite';
const text=(r:any)=>r.content.map((p:any)=>p.text).join('\n');
async function mcpClient(config:string,suppressSecondDelivery=false){
  // HTTP receipt in this parent does not prove the child recorded acceptance.
  // A test-only preload exposes that exact boundary and can leave the second
  // response unacknowledged. No production hook, sleep or timeout is changed.
  const preload=`import {MemoirClient} from ${JSON.stringify(new URL('../src/memoir-client.ts',import.meta.url).href)};
    const delivered=MemoirClient.prototype.delivered;let count=0;
    MemoirClient.prototype.delivered=function(id){const n=++count;
      if(${suppressSecondDelivery}&&n===2){process.stdout.write('suppressed:'+n+'\\n');return;}
      delivered.call(this,id);process.stdout.write('delivered:'+n+'\\n');};`;
  const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),'src/client-main.ts',config,'--listen','0'],{cwd:process.cwd(),stdio:['ignore','pipe','pipe']});
  const seen=new Map<number,string>(),waiting=new Map<number,{resolve:(kind:string)=>void;reject:(error:Error)=>void}>();let output='';
  child.stdout!.on('data',chunk=>{
    output+=chunk;let end:number;
    while((end=output.indexOf('\n'))>=0){const line=output.slice(0,end);output=output.slice(end+1);const match=/^(delivered|suppressed):(\d+)$/.exec(line);
      if(match){const n=Number(match[2]);seen.set(n,match[1]);waiting.get(n)?.resolve(match[1]);waiting.delete(n);}}
  });
  child.once('exit',()=>{for(const pending of waiting.values())pending.reject(Error('MCP client exited before delivery checkpoint'));});
  let log='';const base=await new Promise<string>((resolve,reject)=>{
    child.stderr!.on('data',chunk=>{log+=chunk;const m=/listening on 127\.0\.0\.1:(\d+)/.exec(log);if(m)resolve(`http://127.0.0.1:${m[1]}`);});
    child.once('error',reject);child.once('exit',code=>reject(Error(`MCP client exited ${code}: ${log}`)));
  });
  return {child,base,checkpoint:(n:number)=>seen.has(n)?Promise.resolve(seen.get(n)!):new Promise<string>((resolve,reject)=>waiting.set(n,{resolve,reject})),
    stop:async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGKILL');await exited;}}};
}
async function call(base:string,token:string,input:any){
  const response=await fetch(base+'/v1/mcp',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:input}})});
  assert.equal(response.status,200);return (await response.json() as any).result;
}

test('a crash during multi-backend startup retains earlier teaching before its acknowledgments',{timeout:120000},async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-startup-crash-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional workshop',crypto.randomUUID());
  const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createAccount(m.memoir,'Reader'),api=createCommandApi(e);
  let pause=true,reached:()=>void=()=>{};
  const blocked=new Promise<void>(r=>reached=r);
  const backend=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(chunk);
    const {operation,...request}=JSON.parse(Buffer.concat(chunks).toString());
    if(operation==='command'&&request.alias==='second'&&pause){reached();return;}
    const result=operation==='contract'?api.discover(a.token):await api.command(a.token,request);
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({result}));
  });backend.listen(0,'127.0.0.1');await once(backend,'listening');
  const token=randomBytes(32).toString('base64url'),config=join(dir,'mcp-client.json'),endpoint=`http://127.0.0.1:${(backend.address() as any).port}/v1/commands`;
  writeFileSync(config,JSON.stringify({bundles:[{token,connections:['first','second'].map(name=>({name,endpoint,token:a.token}))}]}),{mode:0o600});
  let running=await mcpClient(config);
  try{
    const lost=call(running.base,token,{command:'startup'}).catch(()=>undefined);await blocked;
    await running.stop();await lost;pause=false;
    const db=new DatabaseSync(join(dir,'mcp-client.json.state','contexts.sqlite'),{readOnly:true});
    const c=String(db.prepare('SELECT context FROM contexts').get()!.context);db.close();
    running=await mcpClient(config);
    const partial=await call(running.base,token,{command:'startup',context:c});
    assert.match(text(partial),/# system \/ purpose/);assert.match(text(partial),/Startup is incomplete/);
    const recovered=await call(running.base,token,{command:'startup',context:c});
    assert.doesNotMatch(text(recovered),/context_unknown/);
    // A retained pending startup can itself be recovered before the final pass.
    await call(running.base,token,{command:'startup',context:c});
    const first=await call(running.base,token,{command:'contribute',context:c,arguments:{memoir:'first',text:'Prepared first.',sources:'own account'}});
    const second=await call(running.base,token,{command:'contribute',context:c,arguments:{memoir:'second',text:'Prepared second.',sources:'own account'}});
    assert.deepEqual(JSON.parse(first.content[0].text),{item:1,sources:'own account'});assert.deepEqual(JSON.parse(second.content[0].text),{item:1,sources:'own account'});
    assert.equal(first.isError,undefined,text(first));assert.equal(second.isError,undefined,text(second));
    assert.deepEqual(e.store.list('unsent_items').flatMap(box=>box.data.items.map((item:any)=>item.text)).sort(),['Prepared first.','Prepared second.']);
    assert.equal(e.store.list('session').filter(s=>s.data.role==='external').length,2);
  }finally{await running.stop();await new Promise<void>(r=>{backend.close(()=>r());backend.closeAllConnections();});e.close();rmSync(dir,{recursive:true,force:true});}
});

for(const acceptance of ['recorded','unrecorded'])test(`SIGKILL with ${acceptance} response acceptance preserves context and recovers one contribution`,{timeout:120000},async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-crash-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional workshop',crypto.randomUUID());
  const m={memoir:unit.memoir,index:unit.ordinary.root},a=e.createAccount(m.memoir,'Reader'),api=createCommandApi(e);
  let killAfterCommit=false,committed:()=>void=()=>{};const effects:string[]=[];
  const backend=createServer(async(req,res)=>{
    try{
      const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(chunk);
      const {operation,...request}=JSON.parse(Buffer.concat(chunks).toString());
      const result=operation==='contract'?api.discover(a.token):await api.command(a.token,request);
      if(operation==='command'&&request.input.command==='contribute'){
        effects.push(request.requestId);
        if(killAfterCommit){killAfterCommit=false;committed();return;}
      }
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({result}));
    }catch{res.writeHead(500);res.end(JSON.stringify({error:'fixture_error'}));}
  });backend.listen(0,'127.0.0.1');await once(backend,'listening');
  const token=randomBytes(32).toString('base64url'),config=join(dir,'mcp-client.json');
  writeFileSync(config,JSON.stringify({bundles:[{token,connections:[{name:'work',endpoint:`http://127.0.0.1:${(backend.address() as any).port}/v1/commands`,token:a.token}]}]}),{mode:0o600});
  let running=await mcpClient(config,acceptance==='unrecorded');
  try{
    const started=await call(running.base,token,{command:'startup'}),c=/Context ID: (c-[a-z0-9]+)/.exec(text(started))![1];
    assert.equal(await running.checkpoint(1),'delivered');
    const first=await call(running.base,token,{command:'contribute',context:c,arguments:{memoir:'work',text:'Before crash.',sources:'own account'}});
    assert.deepEqual(JSON.parse(first.content[0].text),{item:1,sources:'own account'});
    assert.equal(await running.checkpoint(2),acceptance==='recorded'?'delivered':'suppressed');
    assert.equal(effects.length,1);
    const items=()=>e.store.list('unsent_items').flatMap(box=>box.data.items.map((item:any)=>({item:item.item,text:item.text})));
    assert.deepEqual(items(),[{item:1,text:'Before crash.'}],'the first response corresponds to one stored contribution');
    await running.stop();running=await mcpClient(config);
    let resumed=await call(running.base,token,{command:'unsent',context:c,arguments:{memoir:'work'}});
    assert.equal(await running.checkpoint(1),'delivered');
    if(acceptance==='unrecorded'){
      assert.deepEqual(JSON.parse(resumed.content[0].text),{item:1,sources:'own account'});
      assert.match(text(resumed),/previous complete result is being delivered again.*newly requested operation has not run/);
      assert.equal(effects.length,1,'replaying the response never repeats the contribution');
      resumed=await call(running.base,token,{command:'unsent',context:c,arguments:{memoir:'work'}});
      assert.equal(await running.checkpoint(2),'delivered');
    }
    assert.match(text(resumed),/Before crash/);assert.doesNotMatch(text(resumed),/Startup complete|context_unknown/);
    const reached=new Promise<void>(resolve=>committed=resolve);killAfterCommit=true;
    const lost=call(running.base,token,{command:'contribute',context:c,arguments:{memoir:'work',text:'Committed while the MCP client dies.',sources:'own account'}}).catch(()=>undefined);
    await reached;
    const expected=[{item:1,text:'Before crash.'},{item:2,text:'Committed while the MCP client dies.'}];
    assert.deepEqual(items(),expected,'the second contribution committed before the response was lost');
    await running.stop();await lost;running=await mcpClient(config);
    const recovered=await call(running.base,token,{command:'contribute',context:c,arguments:{memoir:'work',text:'Never execute this replacement.',sources:'own account'}});
    assert.equal(await running.checkpoint(1),'delivered');
    assert.match(text(recovered),/Recovered/);assert.equal(effects.at(-1),effects.at(-2));
    const unsent=await call(running.base,token,{command:'unsent',context:c,arguments:{memoir:'work'}});
    assert.match(text(unsent),/Before crash/);assert.match(text(unsent),/Committed while the MCP client dies/);assert.doesNotMatch(text(unsent),/Never execute/);
    assert.equal(new Set(effects).size,2,'exactly two independent contributions reached the backend');
    assert.deepEqual(items(),expected,'recovery neither repeats the committed effect nor executes the replacement');
    assert.equal(e.store.list('session').filter(s=>s.data.role==='external').length,1);
  }finally{await running.stop();await new Promise<void>(r=>{backend.close(()=>r());backend.closeAllConnections();});e.close();rmSync(dir,{recursive:true,force:true});}
});

test('released MCP client command runs from the same private bundle configuration with no memoir database',{timeout:120000},async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-process-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional remote workshop',crypto.randomUUID());
  const memoir={memoir:unit.memoir,index:unit.ordinary.root},account=e.createAccount(memoir.memoir,'Reader');
  const backend=createMemoryService(e);backend.listen(0,'127.0.0.1');await once(backend,'listening');
  const token=randomBytes(32).toString('base64url'),config=join(dir,'mcp-client.json');
  writeFileSync(config,JSON.stringify({bundles:[{token,connections:[{name:'work',endpoint:`http://127.0.0.1:${(backend.address() as any).port}/v1/commands`,token:account.token}]}],
    publicUrl:'https://mcp-client.example',oauthDatabase:join(dir,'mcp-client-oauth.sqlite')}),{mode:0o600});
  const child=spawn(process.execPath,['src/client-main.ts',config,'--listen','0'],{cwd:process.cwd(),stdio:['ignore','pipe','pipe']});
  try{
    let log='';const ready=new Promise<string>((resolve,reject)=>{
      child.stderr!.on('data',chunk=>{log+=chunk;const match=/listening on 127\.0\.0\.1:(\d+)/.exec(log);if(match)resolve(`http://127.0.0.1:${match[1]}`);});
      child.once('error',reject);child.once('exit',code=>reject(Error(`MCP client exited ${code}: ${log}`)));
    });
    const base=await ready;
    const metadata=await (await fetch(base+'/.well-known/oauth-authorization-server')).json() as any;assert.equal(metadata.issuer,'https://mcp-client.example');
    const started=await fetch(base+'/v1/mcp',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command:'startup'}}})});
    assert.equal(started.status,200);assert.match(JSON.stringify(await started.json()),/Memoir: work/);
    assert.doesNotMatch(log,new RegExp(token));assert.doesNotMatch(log,new RegExp(account.token));
  }finally{
    if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}
    await new Promise<void>(resolve=>{backend.close(()=>resolve());backend.closeAllConnections();});e.close();rmSync(dir,{recursive:true,force:true});
  }
});
