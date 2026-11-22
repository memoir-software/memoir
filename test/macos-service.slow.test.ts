import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,realpathSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createLocalUnit} from '../src/unit-creation.ts';
import {setHostResource} from '../src/host-state-file.ts';
import {fenceUnitSource} from '../src/unit.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {preparedClientContext} from './client-startup.ts';
import {prepareService,lifecycle,rearmService,serviceCommand} from '../src/macos-service.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';
const executable=resolve('src/macos-service-run.ts');
async function until(check:()=>boolean){const end=Date.now()+60_000;while(!check()){if(Date.now()>end)throw Error('fixture deadline');await new Promise(r=>setTimeout(r,20));}}
function fixture(t:test.TestContext){
  const parent=realpathSync(mkdtempSync(join(tmpdir(),'memoir-service-child-')));t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const instance=join(parent,'instance'),hostState=join(parent,'host.sqlite');
  const created=createLocalUnit(instance,'service-unit',{name:'Fictional workshop',account:'Owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  setHostResource(hostState,fixtureConfig.resource,false);
  const processing=join(parent,'processing.json'),runtime=join(parent,'runtime.json');
  writeFileSync(runtime,readFileSync('runtime.json'),{mode:0o600});
  writeFileSync(processing,JSON.stringify({...fixtureConfig,runtime,privateStateRoot:parent,limits:{...fixtureConfig.limits,durationMs:1000}}),{mode:0o600});
  const spec=join(parent,'spec.json'),service=join(parent,'service');
  writeFileSync(spec,JSON.stringify({unit:instance,hostState,processing,port:4319}),{mode:0o600});prepareService(spec,service);
  return {service,processing,instance,hostState,created};
}
function launch(t:test.TestContext,service:string,role:string){const child=spawn(process.execPath,[executable,service,role],{stdio:['ignore','pipe','pipe']});t.after(()=>child.kill('SIGKILL'));let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);return {child,done:once(child,'close'),output:()=>output};}
test('actual processor duration renews, TERM stops, fatal configuration holds across fresh processes', {timeout:120_000},async t=>{
  const f=fixture(t),first=launch(t,f.service,'processor');assert.equal((await first.done)[0],1,first.output());assert.equal(lifecycle(f.service,'processor').reason,'duration_limit');
  const config=JSON.parse(readFileSync(f.processing,'utf8'));config.limits.durationMs=60_000;writeFileSync(f.processing,JSON.stringify(config));
  const second=launch(t,f.service,'processor');await until(()=>second.output().includes('"processing":"ready"'));second.child.kill('SIGTERM');assert.equal((await second.done)[0],0,second.output());assert.equal(lifecycle(f.service,'processor').state,'ready');
  config.runtime='/nonexistent/fictional-runtime.json';writeFileSync(f.processing,JSON.stringify(config));
  const failed=launch(t,f.service,'processor');assert.equal((await failed.done)[0],0);assert.equal(lifecycle(f.service,'processor').state,'held');
  const retry=launch(t,f.service,'processor');assert.equal((await retry.done)[0],0);assert.ok(!retry.output().includes('"processing":"ready"'));
});
test('killed adapter retains unfinished admission until explicit stopped-job review',{timeout:120_000},async t=>{
  const f=fixture(t),config=JSON.parse(readFileSync(f.processing,'utf8'));config.limits.durationMs=60_000;writeFileSync(f.processing,JSON.stringify(config));
  const killed=launch(t,f.service,'processor');await until(()=>killed.output().includes('"processing":"ready"'));killed.child.kill('SIGKILL');await killed.done;
  assert.equal(lifecycle(f.service,'processor').state,'running');const retry=launch(t,f.service,'processor');assert.equal((await retry.done)[0],0);assert.ok(!retry.output().includes('"processing":"ready"'));
  rearmService(f.service,'processor');assert.equal(lifecycle(f.service,'processor').state,'ready');
});

test('reader TERM waits for child shutdown and leaves no listening reader',{timeout:120_000},async t=>{
  const f=fixture(t),server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));
  const path=join(f.service,'service.json'),config=JSON.parse(readFileSync(path,'utf8'));config.port=port;writeFileSync(path,JSON.stringify(config));
  // Broken processor-only inputs must not prevent reader intake or lifecycle status.
  writeFileSync(f.processing,'{}');
  config.files={remoteWorkers:join(f.service,'missing-workers.json')};
  writeFileSync(path,JSON.stringify(config));assert.ok(serviceCommand(['status',f.service]));
  const reader=launch(t,f.service,'reader');await until(()=>reader.output().includes('ordinary service listening'));
  reader.child.kill('SIGTERM');assert.equal((await reader.done)[0],0,reader.output());assert.equal(lifecycle(f.service,'reader').state,'ready');
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`,{signal:AbortSignal.timeout(1000)}));
});
test('TERM during reader startup is a deliberate stop, including before child signal handlers',{timeout:120_000},async t=>{
  const f=fixture(t),server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));
  const path=join(f.service,'service.json'),config=JSON.parse(readFileSync(path,'utf8'));config.port=port;writeFileSync(path,JSON.stringify(config));
  const reader=launch(t,f.service,'reader');await until(()=>lifecycle(f.service,'reader').state==='running');
  reader.child.kill('SIGTERM');assert.equal((await reader.done)[0],0,reader.output());assert.equal(lifecycle(f.service,'reader').state,'ready');
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`,{signal:AbortSignal.timeout(1000)}));
});
test('unit processor reuses native admission, continuous TERM and source-fence hold without provider work',{timeout:120_000},async t=>{
  const f=fixture(t),first=launch(t,f.service,'processor');
  assert.equal((await first.done)[0],1,first.output());assert.equal(lifecycle(f.service,'processor').reason,'duration_limit');assert.match(first.output(),/"calls": 0/);
  const config=JSON.parse(readFileSync(f.processing,'utf8'));config.limits.maxRuns=null;config.limits.durationMs=null;writeFileSync(f.processing,JSON.stringify(config));
  const continuous=launch(t,f.service,'processor');await until(()=>continuous.output().includes('"processing":"ready"'));
  continuous.child.kill('SIGTERM');assert.equal((await continuous.done)[0],0,continuous.output());assert.equal(lifecycle(f.service,'processor').reason,'operator_stop');
  assert.match(continuous.output(),/"calls": 0/);
  const fenced=launch(t,f.service,'processor');await until(()=>fenced.output().includes('"processing":"ready"'));
  fenceUnitSource(f.instance,{memoir:f.created!.memoir,generation:1,operation:'fictional-service-fence'});
  assert.equal((await fenced.done)[0],0,fenced.output());assert.match(fenced.output(),/"reason": "unit_fenced"/);assert.equal(lifecycle(f.service,'processor').state,'held');
  const retry=launch(t,f.service,'processor');assert.equal((await retry.done)[0],0);assert.doesNotMatch(retry.output(),/"processing":"ready"/);
});
test('unit reader authenticates and stops independently of missing processor state',{timeout:120_000},async t=>{
  const f=fixture(t),server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));
  const path=join(f.service,'service.json'),config=JSON.parse(readFileSync(path,'utf8'));config.port=port;writeFileSync(path,JSON.stringify(config));
  rmSync(f.hostState);writeFileSync(f.processing,'{}');assert.ok(serviceCommand(['status',f.service]));
  const reader=launch(t,f.service,'reader');await until(()=>reader.output().includes('ordinary service listening'));
  const endpoint=`http://127.0.0.1:${port}/v1/commands`,connection=JSON.parse(readFileSync(f.created!.connection!,'utf8'));
  await assert.rejects(()=>new HttpCommandBackend(endpoint,'fictional-invalid-credential').contract());
  const client=new MemoirClient([{name:'workshop',backend:new HttpCommandBackend(endpoint,connection.token)}]);
  try{
    const context=await preparedClientContext(client,['workshop']);
    assert.equal((await client.call({command:'read',context,arguments:{memoir:'workshop',page:'index'}})).isError,undefined);
  }finally{client.close();}
  assert.ok(!reader.output().includes(connection.token));reader.child.kill('SIGTERM');assert.equal((await reader.done)[0],0,reader.output());assert.equal(lifecycle(f.service,'reader').reason,'operator_stop');
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`,{signal:AbortSignal.timeout(1000)}));
});
