import assert from 'node:assert/strict';
import {spawn, execFile} from 'node:child_process';
import {once} from 'node:events';
import {access, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createUnitEngine} from '../../src/unit.ts';
import {createMemoryService} from '../../src/memory-service.ts';

const exec = promisify(execFile);
const builder = fileURLToPath(new URL('../build.mjs', import.meta.url));

test('independent MCP and Atlas packages select different accounts from the same file', {timeout: 30000}, async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'independent-memoir-')));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const accounts=[];
  for(const name of ['north','south']) {
    const {engine,unit}=createUnitEngine(join(dir,name), 'Fictional '+name, crypto.randomUUID());
    t.after(()=>engine.close());
    const member=engine.createAccount(unit.memoir,'Member',false);
    const server=createMemoryService(engine);
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    accounts.push({name,endpoint:'http://127.0.0.1:'+server.address().port+'/v1/commands',token:member.token});
  }
  async function config(file,value) {
    await writeFile(join(dir,file),JSON.stringify(value),{mode:0o600});
    return join(dir,file);
  }
  await config('accounts.json',{connections:accounts});
  const mcpSettings=await config('mcp.json',{accountsFile:'accounts.json',accounts:['south']});
  const atlasSettings=await config('atlas.json',{accountsFile:'accounts.json',accounts:['north']});
  for(const name of ['mcp','atlas']) await exec(process.execPath,[builder,name,join(dir,name+'-pkg')]);
  const call={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'memoir',arguments:{command:'startup'}}};
  const priorSettings=await config('prior.json',{connections:[accounts[1]]});
  const mcp=spawn(process.execPath,['bin/memoir-mcp.mjs',mcpSettings,'--state-for',priorSettings],{cwd:join(dir,'mcp-pkg')});
  t.after(()=>mcp.kill());
  const lines=createInterface({input:mcp.stdout})[Symbol.asyncIterator]();
  mcp.stdin.write(JSON.stringify(call)+'\n');
  const reply=JSON.parse((await lines.next()).value);
  const text=reply.result.content.map(c=>c.text).join('\n');
  assert.match(text,/^# south \/ index$/m);
  assert.doesNotMatch(text,/north/);
  const exited=once(mcp,'exit'); mcp.stdin.end();
  assert.equal((await exited)[0],0);
  await access(priorSettings+'.state/contexts.sqlite');
  await assert.rejects(access(mcpSettings+'.state/contexts.sqlite'),{code:'ENOENT'});
  const context=text.match(/Context ID: ([^ .]+)/)[1];
  const resumed=await exec(process.execPath,['--input-type=module','-e',`
    import {loadClientConfiguration} from './src/client-config.ts';
    const {client}=loadClientConfiguration(process.argv[1],false);
    try {
      const reply=await client.call({command:'read',context:process.argv[2],arguments:{memoir:'south',page:'index'}});
      if(reply.isError||!reply.content.some(p=>p.text?.includes('# south / index')))process.exitCode=1;
    }finally{client.close();}
  `,priorSettings,context],{cwd:fileURLToPath(new URL('../../',import.meta.url))});
  assert.equal(resumed.stdout,'');
  const atlas=spawn(process.execPath,['visualizations/atlas/server.mjs','--settings',atlasSettings],{cwd:join(dir,'atlas-pkg')});
  t.after(()=>atlas.kill());
  const output=createInterface({input:atlas.stdout})[Symbol.asyncIterator]();
  const address=(await output.next()).value.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  assert.ok((await (await fetch(address)).text()).includes('Atlas'));
  assert.ok((await (await fetch(address+'/app.js')).text()).length>1000);
  const cfg=await (await fetch(address+'/api/config')).json();
  assert.deepEqual(cfg.memoirs,[{name:'north',label:'north'}]);
  const query=memoir=>fetch(address+'/api/command',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({command:'structure',arguments:{memoir,depth:1}})});
  assert.equal((await (await query('north')).json()).format,'memoir-structure-1');
  assert.equal((await query('south')).status,400);
  const monitor=await fetch(address+'/api/command',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({command:'monitor',arguments:{memoir:'north',view:'open'}})});
  assert.equal(monitor.status,200);
  assert.equal((await monitor.json()).format,'memoir-monitor-1');
});
