import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,realpathSync,writeFileSync,chmodSync,readFileSync,statSync,symlinkSync,mkdirSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {prepareService,loadService,lifecycle,saveLifecycle,rearmService,renderPlist,label,serviceCommand} from '../src/macos-service.ts';
import {processorOutcome,runService} from '../src/macos-service-run.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';

function fixture(t:test.TestContext){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-service-')));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'runtime.json'),readFileSync('runtime.json'),{mode:0o600});
  writeFileSync(join(dir,'processing.json'),JSON.stringify({...fixtureConfig,runtime:join(dir,'runtime.json')}),{mode:0o600});
  const spec=join(dir,'spec.json'),service=join(dir,'service');
  return nativeSpec({dir,spec,service});
}
test('file-only prepare pins exact argv, private files and cleanup policy without registration',t=>{
  const f=fixture(t);prepareService(f.spec,f.service);const config=loadService(f.service);
  assert.equal(config.release,realpathSync(resolve('.')));assert.equal(config.node,realpathSync(process.execPath));
  assert.equal(statSync(f.service).mode&0o777,0o700);
  const plist=readFileSync(join(f.service,label(config,'reader')+'.plist'),'utf8');
  for(const text of ['<integer>63</integer>','<key>AbandonProcessGroup</key><false/>','<key>SuccessfulExit</key><false/>',config.node,'macos-service-run.ts'])assert.ok(plist.includes(text));
  const processor=readFileSync(join(f.service,label(config,'processor')+'.plist'),'utf8');
  const timeout='--network-family-autoselection-attempt-timeout=2000';
  assert.ok(processor.includes(`<string>${config.node}</string><string>${timeout}</string><string>`));
  assert.ok(!plist.includes(timeout));
  assert.equal(statSync(join(f.service,'service.json')).mode&0o777,0o600);
  assert.equal(lifecycle(f.service,'processor').state,'ready');
  assert.throws(()=>prepareService(f.spec,f.service));
  const escaped=renderPlist(config,f.service+'/a&<"\'>','reader');assert.ok(escaped.includes('a&amp;&lt;&quot;&apos;&gt;'));
  if(process.platform==='darwin')assert.equal(spawnSync('plutil',['-lint',join(f.service,label(config,'reader')+'.plist')]).status,0);
});
test('strict configuration refuses unknown fields, relative or symlinked files and public permissions',t=>{
  const f=fixture(t),value=JSON.parse(readFileSync(f.spec,'utf8'));
  for(const patch of [{command:'arbitrary'},{instance:'relative'},{files:{PATH:'/tmp'}},{port:0}]){
    writeFileSync(f.spec,JSON.stringify({...value,...patch}));assert.throws(()=>prepareService(f.spec,f.service));
  }
  writeFileSync(f.spec,JSON.stringify(value));chmodSync(join(f.dir,'processing.json'),0o644);assert.throws(()=>prepareService(f.spec,f.service));
  chmodSync(join(f.dir,'processing.json'),0o600);symlinkSync(join(f.dir,'processing.json'),join(f.dir,'linked.json'));
  writeFileSync(f.spec,JSON.stringify({...value,processing:join(f.dir,'linked.json')}));assert.throws(()=>prepareService(f.spec,f.service));
});
test('local services accept file-backed API keys without embedding credentials or inheriting shell keys',t=>{
  const f=fixture(t),path=join(f.dir,'runtime.json'),runtime=JSON.parse(readFileSync(path,'utf8'));
  for(const credentialRef of ['env:OPENAI_API_KEY','file:../openai.json','file:/private/openai.json']){
    runtime.connections['personal-plan']={adapter:'api-key',provider:'openai',credentialRef};
    writeFileSync(path,JSON.stringify(runtime));
    assert.throws(()=>prepareService(f.spec,f.service));
    assert.equal(existsSync(f.service),false);
  }
  runtime.connections['personal-plan'].credentialRef='file:openai.json';
  writeFileSync(path,JSON.stringify(runtime));
  prepareService(f.spec,f.service);
  assert.ok(loadService(f.service,'processor'));
  for(const name of readdirSync(f.service).filter(name=>name.endsWith('.plist')||name==='service.json')){
    assert.doesNotMatch(readFileSync(join(f.service,name),'utf8'),/OPENAI_API_KEY|openai\.json|EnvironmentVariables/);
  }
});
function nativeSpec(f:{dir:string;spec:string;service:string}){
  const unit=join(f.dir,'unit'),hostState=join(f.dir,'host.sqlite');mkdirSync(unit,{mode:0o700});
  const memoir='m_'+'1'.repeat(32);
  writeFileSync(join(unit,'unit.json'),JSON.stringify({format:'memoir-unit-2',memoir,ordinary:{scope:memoir,root:'p_'+'1'.repeat(32)},editor:{scope:'m_'+'2'.repeat(32),root:'p_'+'2'.repeat(32)},archivalScopes:[],generation:1,lifecycle:'active'}),{mode:0o600});
  // Opaque files and no catalog: preparation cannot SQLite-open or certify admission.
  writeFileSync(join(unit,'unit.sqlite'),'fictional opaque unit database',{mode:0o600});writeFileSync(hostState,'fictional opaque host database',{mode:0o600});
  const value={unit,hostState,processing:join(f.dir,'processing.json'),port:4319};writeFileSync(f.spec,JSON.stringify(value),{mode:0o600});
  return {...f,unit,hostState,value};
}
test('unit preparation and status are filesystem-only; continuous operation retains finite call ceilings',t=>{
  const f=fixture(t),processing=JSON.parse(readFileSync(f.value.processing,'utf8'));
  processing.limits.maxRuns=null;processing.limits.durationMs=null;writeFileSync(f.value.processing,JSON.stringify(processing));
  const unitBefore=readdirSync(f.unit).map(name=>[name,readFileSync(join(f.unit,name))]),hostBefore=readFileSync(f.hostState);
  prepareService(f.spec,f.service);const config=loadService(f.service);
  assert.equal(config.unit,f.unit);assert.equal(config.hostState,f.hostState);assert.equal(config.instance,undefined);
  assert.notEqual(label(config,'reader'),label(config,'processor'));assert.notEqual(label(config,'reader'),label({...config,unit:f.unit+'-other'},'reader'));
  assert.deepEqual(readdirSync(f.unit).map(name=>[name,readFileSync(join(f.unit,name))]),unitBefore);assert.deepEqual(readFileSync(f.hostState),hostBefore);
  assert.equal(existsSync(join(f.dir,'.memoir-placements')),false);assert.equal(existsSync(f.hostState+'-wal'),false);
  rmSync(f.hostState);writeFileSync(f.value.processing,'{}');assert.ok(serviceCommand(['status',f.service]));assert.ok(loadService(f.service,'reader'));
  assert.throws(()=>loadService(f.service,'processor'));
});
test('unit spec refuses ambiguous targets, missing state, feedback, unsafe paths and unbounded calls before creating service files',t=>{
  const f=fixture(t);
  const invalid=[{...f.value,instance:join(f.dir,'instance')},{...f.value,hostState:undefined},{...f.value,unit:undefined},
    {...f.value,hostState:join(f.dir,'missing.sqlite')},{...f.value,hostState:join(f.unit,'unit.sqlite')},{...f.value,files:{feedback:join(f.dir,'processing.json')}},
    {...f.value,unit:'relative'},{...f.value,files:{unknown:'value'}},{instance:join(f.dir,'instance'),hostState:f.hostState,processing:f.value.processing,port:4319}];
  for(const value of invalid){writeFileSync(f.spec,JSON.stringify(value));assert.throws(()=>prepareService(f.spec,f.service));assert.equal(existsSync(f.service),false);}
  writeFileSync(f.spec,JSON.stringify(f.value));
  for(const key of ['maxCalls','maxCallsPerRun']){
    const config={...fixtureConfig,runtime:join(f.dir,'runtime.json'),limits:{...fixtureConfig.limits,[key]:null}};
    writeFileSync(f.value.processing,JSON.stringify(config));assert.throws(()=>prepareService(f.spec,f.service));assert.equal(existsSync(f.service),false);
  }
  writeFileSync(f.value.processing,JSON.stringify({...fixtureConfig,runtime:join(f.dir,'runtime.json')}));
  chmodSync(f.hostState,0o644);assert.throws(()=>prepareService(f.spec,f.service));chmodSync(f.hostState,0o600);
  symlinkSync(f.hostState,join(f.dir,'linked-host.sqlite'));writeFileSync(f.spec,JSON.stringify({...f.value,hostState:join(f.dir,'linked-host.sqlite')}));assert.throws(()=>prepareService(f.spec,f.service));
  writeFileSync(f.spec,JSON.stringify(f.value));
  for(const destination of [f.unit,join(f.unit,'service'),f.dir])assert.throws(()=>prepareService(f.spec,destination));
  assert.equal(existsSync(f.service),false);assert.equal(existsSync(join(f.dir,'missing.sqlite')),false);
});
test('only proven clean duration renews; holds and stale admission survive repeated starts',async t=>{
  const f=fixture(t);prepareService(f.spec,f.service);
  for(const reason of ['call_limit','run_limit','per_run_call_limit','needs_attention','no_memoirs','drained','operator_stop'])assert.equal(processorOutcome({reason,errors:[]},false).state,'held');
  assert.equal(processorOutcome({reason:'duration_limit',errors:[]},false).exit,1);
  assert.equal(processorOutcome({reason:'duration_limit',errors:['error']},false).state,'held');
  assert.deepEqual(processorOutcome({reason:'operator_stop',errors:[]},true),{state:'ready',reason:'operator_stop',exit:0});
  saveLifecycle(f.service,'processor',{state:'running',reason:'admitted',pid:process.pid});
  for(let i=0;i<2;i++)assert.equal(await runService(f.service,'processor'),0);
  assert.equal(lifecycle(f.service,'processor').state,'running');assert.throws(()=>rearmService(f.service,'processor'));
  saveLifecycle(f.service,'processor',{state:'held',reason:'processor_hold',pid:0});mkdirSync(join(f.service,'processor.lock'));
  rearmService(f.service,'processor');assert.equal(lifecycle(f.service,'processor').reason,'reviewed');
  rmSync(join(f.service,'processor.json'));await assert.rejects(runService(f.service,'processor'));
});
