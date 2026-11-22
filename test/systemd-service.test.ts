import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {prepareSystemdService,renderSystemd,systemdCommand,systemdName} from '../src/systemd-service.ts';
import {serviceArguments} from '../src/local-service-config.ts';
import {prepareService,loadService} from '../src/macos-service.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';

function fixture(t:test.TestContext){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-systemd-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const unit=join(root,'workshop'),hostState=join(root,'host.sqlite'),processing=join(root,'processing.json'),spec=join(root,'spec.json'),output=join(root,'service');
  mkdirSync(unit,{mode:0o700});
  const memoir='m_'+'1'.repeat(32);
  writeFileSync(join(unit,'unit.json'),JSON.stringify({format:'memoir-unit-2',memoir,ordinary:{scope:memoir,root:'p_'+'1'.repeat(32)},editor:{scope:'m_'+'2'.repeat(32),root:'p_'+'2'.repeat(32)},archivalScopes:[],generation:1,lifecycle:'active'}),{mode:0o600});
  // Opaque files deliberately prove preparation cannot inspect SQLite or confer admission.
  writeFileSync(join(unit,'unit.sqlite'),'fictional opaque unit',{mode:0o600});writeFileSync(hostState,'fictional opaque host',{mode:0o600});
  writeFileSync(join(root,'runtime.json'),readFileSync('runtime.json'),{mode:0o600});
  writeFileSync(processing,JSON.stringify({...fixtureConfig,runtime:join(root,'runtime.json'),limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null}}),{mode:0o600});
  const value={unit,hostState,processing,port:4319,files:{}};
  writeFileSync(spec,JSON.stringify(value),{mode:0o600});return {root,unit,hostState,processing,spec,output,value};
}
test('systemd preparation writes private inert profiles with native unit argv and the existing Linux hold policy',t=>{
  const f=fixture(t),before=[readFileSync(join(f.unit,'unit.sqlite')),readFileSync(f.hostState)];
  const result=prepareSystemdService(f.spec,f.output),manifest=JSON.parse(readFileSync(join(f.output,'service.json'),'utf8'));
  assert.equal(manifest.format,'memoir-systemd-files-1');assert.equal(manifest.uid,process.getuid!());assert.equal(manifest.gid,process.getgid!());
  assert.equal(manifest.config.node,realpathSync(process.execPath));assert.equal(manifest.config.release,realpathSync(resolve('.')));
  assert.equal(manifest.config.instance,undefined);assert.equal(manifest.config.ordinaryMemoirs,undefined);
  assert.deepEqual(manifest.files,result.files);assert.equal(statSync(f.output).mode&0o777,0o700);
  for(const role of ['reader','processor'] as const){
    const name=systemdName(manifest.config,role),body=readFileSync(join(f.output,name),'utf8');
    assert.equal(statSync(join(f.output,name)).mode&0o777,0o600);
    const actual=body.split('\n').find(line=>line.startsWith('ExecStart='))!.slice(10).split(' ');
    assert.deepEqual(actual,[manifest.config.node,...serviceArguments(manifest.config,role)]);
    for(const line of ['StartLimitIntervalSec=600','StartLimitBurst=5','Restart=always','RestartSec=10','KillSignal=SIGTERM','TimeoutStopSec=infinity','SendSIGKILL=no','UMask=0077','WantedBy=multi-user.target'])assert.ok(body.split('\n').includes(line),line);
    assert.equal(body.includes('RestartPreventExitStatus=20'),role==='processor');
    assert.ok(body.includes('UnsetEnvironment='));assert.doesNotMatch(body,/test-mode|instance\.sqlite|macos-service-run/);
  }
  assert.equal(statSync(join(f.output,'service.json')).mode&0o777,0o600);
  assert.deepEqual([readFileSync(join(f.unit,'unit.sqlite')),readFileSync(f.hostState)],before);
  assert.deepEqual(readdirSync(f.unit).sort(),['unit.json','unit.sqlite']);assert.equal(existsSync(f.hostState+'-shm'),false);
  assert.equal(existsSync(join(f.root,'.memoir-placements')),false);
  const saved=readFileSync(join(f.output,'service.json'));assert.throws(()=>prepareSystemdService(f.spec,f.output));assert.deepEqual(readFileSync(join(f.output,'service.json')),saved);
});

test('explicit trial mode renders both native roles against the existing host feedback store',t=>{
 const f=fixture(t);writeFileSync(f.spec,JSON.stringify({...f.value,testMode:true}),{mode:0o600});
 prepareSystemdService(f.spec,f.output);const {config}=JSON.parse(readFileSync(join(f.output,'service.json'),'utf8'));
 assert.deepEqual(serviceArguments(config,'reader'),[join(config.release,'src/memory-service.ts'),'--unit',f.unit,'4319','--host-state',f.hostState,'--test-mode']);
 assert.deepEqual(serviceArguments(config,'processor'),[join(config.release,'src/local-process.ts'),'watch','--unit',f.unit,f.processing,'--host-state',f.hostState,'--test-mode']);
 for(const role of ['reader','processor'] as const){const body=readFileSync(join(f.output,systemdName(config,role)),'utf8');assert.match(body,/--test-mode/);assert.doesNotMatch(body,/Environment=MEMOIR_FEEDBACK_CONFIGURATION=/);}
});
test('file selectors reach only their native role and never become a free-form environment map',t=>{
  const f=fixture(t),files={delegated:join(f.root,'delegated.json'),updates:join(f.root,'updates.json'),remoteWorkers:join(f.root,'workers.json')};
  for(const file of Object.values(files))writeFileSync(file,'{}',{mode:0o600});
  writeFileSync(f.spec,JSON.stringify({...f.value,files}));prepareSystemdService(f.spec,f.output);
  const config=JSON.parse(readFileSync(join(f.output,'service.json'),'utf8')).config;
  const reader=readFileSync(join(f.output,systemdName(config,'reader')),'utf8'),processor=readFileSync(join(f.output,systemdName(config,'processor')),'utf8');
  assert.ok(reader.includes('Environment=MEMOIR_DELEGATED_CONFIGURATION='+files.delegated));assert.ok(reader.includes('Environment=MEMOIR_UPDATE_CONFIGURATION='+files.updates));
  assert.doesNotMatch(reader,/\nEnvironment=MEMOIR_REMOTE_WORKER_CONNECTIONS=/);
  assert.ok(processor.includes('Environment=MEMOIR_REMOTE_WORKER_CONNECTIONS='+files.remoteWorkers));assert.doesNotMatch(processor,/\nEnvironment=MEMOIR_DELEGATED_CONFIGURATION=/);
});
test('ambiguous targets, implicit host creation, feedback and unsafe files refuse before output publication',t=>{
  const f=fixture(t);
  const invalid=[{...f.value,instance:f.unit},{instance:f.unit,processing:f.processing,port:4319},{...f.value,hostState:undefined},{...f.value,hostState:join(f.root,'missing.sqlite')},{...f.value,hostState:join(f.unit,'unit.sqlite')},{...f.value,files:{feedback:f.processing}},{...f.value,files:{PATH:f.processing}},{...f.value,command:'anything'},{...f.value,unit:'relative'},{...f.value,port:0}];
  for(const value of invalid){writeFileSync(f.spec,JSON.stringify(value));assert.throws(()=>prepareSystemdService(f.spec,f.output));assert.equal(existsSync(f.output),false);}
  writeFileSync(f.spec,JSON.stringify(f.value));chmodSync(f.hostState,0o644);assert.throws(()=>prepareSystemdService(f.spec,f.output));chmodSync(f.hostState,0o600);
  symlinkSync(f.hostState,join(f.root,'linked.sqlite'));writeFileSync(f.spec,JSON.stringify({...f.value,hostState:join(f.root,'linked.sqlite')}));assert.throws(()=>prepareSystemdService(f.spec,f.output));
  assert.equal(existsSync(f.output),false);assert.equal(existsSync(join(f.root,'missing.sqlite')),false);
  writeFileSync(f.spec,JSON.stringify(f.value));for(const destination of [f.unit,join(f.unit,'service'),f.root])assert.throws(()=>prepareSystemdService(f.spec,destination));
});
test('Linux literal-path subset and non-root identity reject substitutions without changing macOS path policy',t=>{
  const f=fixture(t);
  for(const segment of ['space here','percent%','dollar$']){
    const path=join(f.root,segment);writeFileSync(path,'fictional',{mode:0o600});writeFileSync(f.spec,JSON.stringify({...f.value,hostState:path}));
    assert.throws(()=>prepareSystemdService(f.spec,f.output));assert.equal(existsSync(f.output),false);
  }
  const macPath=join(f.root,'space here');writeFileSync(f.spec,JSON.stringify({...f.value,hostState:macPath}));
  const macOutput=join(f.root,'mac-service');prepareService(f.spec,macOutput);assert.equal(loadService(macOutput).hostState,macPath);
  writeFileSync(f.spec,JSON.stringify(f.value));prepareSystemdService(f.spec,f.output);
  const config=JSON.parse(readFileSync(join(f.output,'service.json'),'utf8')).config;
  for(const identity of [{uid:0,gid:1},{uid:1,gid:0},{uid:-1,gid:1}])assert.throws(()=>renderSystemd(config,'reader',identity));
  assert.throws(()=>systemdCommand(['status',f.output]));
});
test('unit preparation retains finite call ceilings and never changes the processing configuration',t=>{
  const f=fixture(t),original=readFileSync(f.processing),processing=JSON.parse(original.toString());
  for(const key of ['maxCalls','maxCallsPerRun']){
    writeFileSync(f.processing,JSON.stringify({...processing,limits:{...processing.limits,[key]:null}}));
    const before=readFileSync(f.processing);assert.throws(()=>prepareSystemdService(f.spec,f.output));assert.deepEqual(readFileSync(f.processing),before);assert.equal(existsSync(f.output),false);
  }
});
