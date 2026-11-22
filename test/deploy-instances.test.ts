import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';

const instances=fileURLToPath(new URL('../deploy/instances.sh',import.meta.url));
const serverDeploy=readFileSync(fileURLToPath(new URL('../deploy/server-deploy.sh',import.meta.url)),'utf8');

// A fictional server with two instances: Workshop holds the feedback command,
// Garden adopts a hand-made backup timer and has its own Mac folder and agent.
const workshop={name:'workshop',instance:'/var/lib/memoir/workshop',reader:'memoir-workshop-memory.service',processor:'memoir-workshop-process.service',feedback:true,
  verify:{port:4339,accounts:['~/accounts/workshop-owner.json']}};
const garden={name:'garden',instance:'/var/lib/memoir/garden',reader:'memoir-garden-memory.service',processor:'memoir-garden-process.service',
  backupUnit:'memoir-garden-backup',backupAt:'09:20',backups:'~/Library/Application Support/Memoir/garden-backups',agent:'memoir.garden.backup',
  verify:{port:4344,accounts:['~/accounts/garden-owner.json','~/accounts/garden-guest.json']}};
const server={releases:'/opt/memoir/releases',runtime:'/opt/memoir/runtime/node',user:'memoir'};
const local={releases:'~/Library/Application Support/Memoir/releases',node:'/opt/homebrew/bin/node'};
const two=(...entries:object[])=>({ssh:['ssh','admin@server.invalid'],server,instances:entries,local});

function resolver(t:any,config:object){
  const dir=mkdtempSync(join(tmpdir(),'memoir instances-')),path=join(dir,'deploy.json');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(path,JSON.stringify(config));
  return (...command:string[])=>spawnSync('bash',['-c',`set -euo pipefail\nconfig="$1"\n. "$2"\nshift 2\n"$@"`,'resolver',path,instances,...command],{encoding:'utf8',timeout:120_000});
}
const lines=(r:{status:number|null,stdout:string,stderr:string})=>{assert.equal(r.status,0,r.stderr);return r.stdout.trimEnd().split('\n');};

test('a two-instance configuration resolves in its order, each with its own timer, Mac folder and agent',t=>{
  const run=resolver(t,two(workshop,garden));
  assert.equal(run('deployable').status,0);
  assert.deepEqual(lines(run('instance_names')),['workshop','garden']);
  assert.deepEqual(lines(run('instance_names','garden')),['garden'],'--instance selects one');
  const of=(name:string,key:string)=>lines(run('instance_setting',name,key)).join('\n');
  assert.deepEqual(['backupUnit','backupAt','feedback','agent','user','releases'].map(k=>of('workshop',k)),
    ['memoir-workshop-memory-backup','09:00','true','memoir.backup','memoir','/opt/memoir/releases'],'unset fields keep the single deploy\'s names');
  assert.deepEqual(['backupUnit','backupAt','feedback','agent'].map(k=>of('garden',k)),['memoir-garden-backup','09:20','false','memoir.garden.backup']);
  assert.equal(of('workshop','backups'),join(homedir(),'Library/Application Support/Memoir/backups'));
  assert.equal(of('garden','backups'),join(homedir(),'Library/Application Support/Memoir/garden-backups'));
  assert.deepEqual(lines(run('ssh_command')),['ssh','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=4','admin@server.invalid'],
    'every session ends within a minute of its connection dying silently');
  assert.deepEqual(lines(resolver(t,{...two(workshop),ssh:['bash','-c']})('ssh_command')),['bash','-c'],'another command is left as it is');
  assert.deepEqual(JSON.parse(of('garden','verify')),{instance:'garden',ssh:['ssh','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=4','admin@server.invalid'],port:4344,
    accounts:[join(homedir(),'accounts/garden-owner.json'),join(homedir(),'accounts/garden-guest.json')]},'the deploy\'s own accounts, not the menu\'s');
  const unknown=run('instance_names','orchard');assert.equal(unknown.status,1);assert.match(unknown.stderr,/no instance named 'orchard'; configured: workshop, garden/);
});

test('a deploy refuses any top-level key it does not read, instead of ignoring it',t=>{
  for(const [extra,refusal] of [[{gateway:{unit:'memoir-mcp-client.service',port:4341}},/unknown top-level key 'gateway'; the known keys are ssh, server, instances, mcpClient, local/],
    [{mcp_client:{},menuSettings:{}},/unknown top-level keys 'mcp_client', 'menuSettings'; the known keys are/]] as const){
    const run=resolver(t,{...two(workshop,garden),...extra}),r=run('deployable');
    assert.equal(r.status,1,JSON.stringify(extra));assert.match(r.stderr,refusal);
    assert.deepEqual(lines(run('instance_names')),['workshop','garden'],'reading settings is unchanged; only a deploy refuses');
  }
  assert.equal(resolver(t,{...two(workshop),mcpClient:{unit:'memoir-mcp-client.service',port:4341}})('deployable').status,0);
});
test('the feedback command is bound to at most one instance',t=>{
  const both=resolver(t,two(workshop,{...garden,feedback:true}))('instance_names');
  assert.equal(both.status,1);assert.match(both.stderr,/"feedback" is set on workshop, garden: the developer feedback command reads exactly one instance/);
  assert.equal(resolver(t,two({...workshop,feedback:false},garden))('deployable').status,0,'none flagged leaves the command alone');
  assert.equal(resolver(t,two(workshop,{...garden,feedback:'yes'}))('instance_names').status,1);
});

test('an instance without accounts of its own cannot be deployed',t=>{
  for(const verify of [undefined,{port:4344},{port:4344,accounts:[]},{accounts:['~/a.json']}]){
    const run=resolver(t,two(workshop,{...garden,verify}));
    const r=run('deployable');assert.equal(r.status,1);assert.match(r.stderr,/instance garden (lists no "verify"|needs "verify")/);
    assert.equal(run('instance_names').status,0,'backup copies and inspection need no accounts');
  }
});

test('two instances cannot share a timer, a Mac folder, an agent or a name',t=>{
  for(const [entry,what] of [[{...garden,backupUnit:'memoir-workshop-memory-backup'},'backup unit'],[{...garden,backups:undefined},'Mac backups folder'],
    [{...garden,agent:'memoir.backup'},'Mac backup agent'],[{...garden,name:'workshop'},'name'],[{...garden,instance:workshop.instance},'instance directory']] as const){
    const r=resolver(t,two(workshop,entry))('instance_names');
    assert.equal(r.status,1,what);assert.match(r.stderr,new RegExp(`share the ${what}`));
  }
  for(const [entry,refusal] of [[{...garden,backupUnit:'memoir-garden-backup.timer'},/backupUnit/],[{...garden,backupAt:'9:20'},/backupAt/],[{...garden,name:'a b'},/"name"/]] as const){
    const r=resolver(t,two(workshop,entry))('instance_names');assert.equal(r.status,1);assert.match(r.stderr,refusal);
  }
  const mixed=resolver(t,{...two(workshop),server:{...server,instance:'/var/lib/memoir/old'}})('instance_names');
  assert.equal(mixed.status,1);assert.match(mixed.stderr,/move instance, reader and processor into the instance entries/);
});

test('a configuration from before instances is one instance with the single deploy\'s names',t=>{
  const legacy={ssh:['ssh','admin@server.invalid'],local:{...local,backups:'~/copies'},
    server:{...server,instance:'/var/lib/memoir/workshop/',reader:'memoir-workshop-memory.service',processor:'memoir-workshop-process.service'}};
  const run=resolver(t,legacy);
  assert.deepEqual(lines(run('instance_names')),['workshop']);
  const of=(key:string)=>lines(run('instance_setting','workshop',key)).join('\n');
  assert.deepEqual(['instance','backupUnit','backupAt','feedback','agent','backups','user','runtime'].map(of),
    ['/var/lib/memoir/workshop/','memoir-workshop-memory-backup','09:00','true','memoir.backup',join(homedir(),'copies'),'memoir','/opt/memoir/runtime/node']);
  const r=run('deployable');assert.equal(r.status,1,'its accounts are now the deploy\'s own');assert.match(r.stderr,/instance workshop lists no "verify"/);
  const verified=resolver(t,{...legacy,server:{...legacy.server,verify:{port:4339,accounts:['~/a.json']}}});
  assert.equal(verified('deployable').status,0);
  assert.equal(resolver(t,{ssh:[],local})('instance_names').status,1,'no instance at all');
});

// Runs one section of server-deploy.sh with its systemd directory in a scratch
// folder. Commands written with stub() come first on its PATH.
function section(t:any,from:string,to:string,vars:Record<string,string>){
  const dir=mkdtempSync(join(tmpdir(),'memoir-units-')),units=join(dir,'etc-systemd'),bin=join(dir,'bin');mkdirSync(units);mkdirSync(bin);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const start=serverDeploy.indexOf(from),end=serverDeploy.indexOf(to,start);assert.ok(start>=0&&end>start,from);
  const body=serverDeploy.slice(start,end).replaceAll('/etc/systemd/system',units);
  const assign=Object.entries(vars).map(([k,v])=>`${k}='${v}'`).join('\n');
  const stub=(name:string,script:string)=>writeFileSync(join(bin,name),`#!/bin/bash\n${script}\n`,{mode:0o755});
  return {units,stub,run:(env:Record<string,string>={},after='')=>spawnSync('bash',['-c',`set -euo pipefail\n${assign}\n${body}\n${after}`],
    {encoding:'utf8',timeout:120_000,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,...env}})};
}

test('the server half writes the configured backup timer and refuses a second one for the same instance',t=>{
  const vars={instance:'/var/lib/memoir/garden',user:'memoir',next:'/opt/memoir/releases/abc/next',runtime:'/opt/memoir/runtime/node',backup:'memoir-garden-backup',backup_at:'09:20'};
  const write=section(t,'# The scheduled backup (#276)','systemctl daemon-reload',vars);
  assert.equal(write.run().status,0);
  assert.match(readFileSync(join(write.units,'memoir-garden-backup.timer'),'utf8'),/OnCalendar=\*-\*-\* 09:20:00 UTC/);
  assert.match(readFileSync(join(write.units,'memoir-garden-backup.service'),'utf8'),/ExecStart=\/bin\/bash \/opt\/memoir\/releases\/abc\/next\/deploy\/scheduled-backup\.sh \/opt\/memoir\/runtime\/node \/var\/lib\/memoir\/garden memoir\n/);

  const guard=section(t,'# One scheduled backup per instance','# The scheduled backup and the compression',vars);
  const unit=(name:string,instance:string)=>writeFileSync(join(guard.units,name+'.service'),`[Service]\nExecStart=/bin/bash /opt/memoir/releases/old/next/deploy/scheduled-backup.sh /opt/node ${instance} memoir\n`);
  unit('memoir-garden-backup','/var/lib/memoir/garden');unit('memoir-workshop-memory-backup','/var/lib/memoir/workshop');unit('memoir-gardens-backup','/var/lib/memoir/gardens');
  assert.equal(guard.run().status,0,'its own unit and other instances\' are fine');
  unit('memoir-garden-memory-backup','/var/lib/memoir/garden');
  const r=guard.run();assert.equal(r.status,1);
  assert.match(r.stderr,/memoir-garden-memory-backup already backs up \/var\/lib\/memoir\/garden: set this instance's backupUnit to that name to adopt it/);
});

test('the server half installs the feedback command only when its instance is flagged',()=>{
  const start=serverDeploy.indexOf('feedback=/usr/local/bin/memoir-feedback');
  assert.match(serverDeploy.slice(start),/^feedback=\/usr\/local\/bin\/memoir-feedback\nif \[ "\$feedback_command" = feedback \]; then\n  step "installing/);
  assert.match(serverDeploy,/feedback_command=\$\{10:-feedback\}/,'an older caller\'s seven arguments keep today\'s behavior');
  assert.doesNotMatch(serverDeploy,/prune-releases\.sh/,'pruning waits until every instance is updated');
});

test('the service account\'s update and compression keep the step lock open: runuser, unlike sudo, passes fd 7 on',()=>{
  assert.match(serverDeploy,/runuser -u "\$user" -- "\$runtime" --no-warnings src\/local-update\.ts update "\$instance"/);
  assert.match(serverDeploy,/runuser -u "\$user" -- "\$runtime" --no-warnings src\/local-update\.ts compress "\$instance"/);
  assert.doesNotMatch(serverDeploy,/sudo -u "\$user" "\$runtime"/);
});

test('the server half refuses, before stopping anything, unit settings that would select a release besides its own',t=>{
  const vars={releases:'/opt/memoir/releases',reader:'memoir-garden-memory.service',processor:'memoir-garden-process.service',backup:'memoir-garden-backup'};
  const guard=section(t,'# Only the deploy selects a release','# One scheduled backup per instance',vars);
  // systemctl show prints TEST_READER or TEST_PROCESSOR for the unit asked about.
  guard.stub('systemctl','case ${@: -1} in *memory*) printf "%b" "${TEST_READER-}";; *process*) printf "%b" "${TEST_PROCESSOR-}";; esac');
  const node='{ path=/opt/memoir/runtime/node ; argv[]=/opt/memoir/runtime/node src/memory-service.ts /var/lib/memoir/garden/instance.sqlite 4344 ; ignore_errors=no }';
  const fine=guard.run({TEST_READER:`${node}\nMEMOIR_UPDATE_CONFIGURATION=/var/lib/memoir/garden/updates.json`,TEST_PROCESSOR:node});
  assert.equal(fine.status,0,fine.stderr);
  for(const env of [{TEST_READER:node.replace('src/memory-service.ts','/opt/memoir/releases/7d117fb1/next/src/memory-service.ts')},
    {TEST_PROCESSOR:`${node}\nNODE_OPTIONS=--import=/opt/memoir/releases/7d117fb1/next/src/preload.ts`}] as Record<string,string>[]){
    const r=guard.run(env);
    assert.equal(r.status,1);assert.match(r.stderr,/names a release under \/opt\/memoir\/releases\/ in its ExecStart or Environment.*Nothing was stopped/);
  }
  for(const kind of ['service','timer']){
    const d=join(guard.units,`memoir-garden-backup.${kind}.d`);mkdirSync(d);
    assert.equal(guard.run().status,0,'an empty drop-in directory changes nothing');
    writeFileSync(join(d,'override.conf'),kind==='timer'?'[Timer]\nOnCalendar=*-*-* 21:00:00 UTC\n':'[Service]\nExecStart=\nExecStart=/bin/bash /opt/memoir/releases/7d117fb1/next/deploy/scheduled-backup.sh\n');
    const r=guard.run();assert.equal(r.status,1);assert.match(r.stderr,new RegExp(`memoir-garden-backup\\.${kind}\\.d holds drop-ins, which the deploy does not rewrite.*Nothing was stopped`));
    rmSync(d,{recursive:true});
  }
});

test('after rewriting them, the server half checks the backup service runs the release alone and the timer fires only at backupAt',t=>{
  const check=section(t,'execs=$(systemctl show -p ExecStart --value "$backup.service")','# The TCP ports the reader',{next:'/opt/memoir/releases/abc/next',backup:'memoir-garden-backup',backup_at:'09:20'});
  check.stub('systemctl','case $3 in ExecStart) printf "%b" "$TEST_EXEC";; TimersCalendar) printf "%b" "$TEST_CALENDAR";; esac');
  const exec=(release:string)=>`{ path=/bin/bash ; argv[]=/bin/bash /opt/memoir/releases/${release}/next/deploy/scheduled-backup.sh /opt/node /var/lib/memoir/garden memoir ; ignore_errors=no ; start_time=[n/a] }\n`;
  const at=(time:string)=>`{ OnCalendar=*-*-* ${time}:00 UTC ; next_elapse=Thu 2026-10-29 ${time}:00 UTC }\n`;
  const ok=check.run({TEST_EXEC:exec('abc'),TEST_CALENDAR:at('09:20')});assert.equal(ok.status,0,ok.stderr);
  for(const [execs,calendar,refusal] of [[exec('7d117fb1'),at('09:20'),/memoir-garden-backup\.service does not run \/opt\/memoir\/releases\/abc\/next\/deploy\/scheduled-backup\.sh alone: a drop-in overrides it/],
    [exec('abc')+exec('7d117fb1'),at('09:20'),/does not run .* alone/],[exec('abc'),at('09:20')+at('21:00'),/memoir-garden-backup\.timer does not run only at 09:20 UTC/],
    [exec('abc'),at('21:00'),/does not run only at 09:20 UTC/],[exec('abc'),'',/does not run only at/]] as const){
    const r=check.run({TEST_EXEC:execs,TEST_CALENDAR:calendar});assert.equal(r.status,1,String(calendar));assert.match(r.stderr,refusal);
  }
});

test('the server half reports the ports its reader\'s main process listens on',t=>{
  const ports=section(t,'listen_ports() {','reader_ports=$(listen_ports',{});
  ports.stub('systemctl','[ "$*" = "show -p MainPID --value memoir-garden-memory.service" ] && echo "$TEST_PID"');
  ports.stub('ss',`[ "$*" = -Hltnp ] || exit 1
cat <<'EOF'
LISTEN 0      511        127.0.0.1:4339       0.0.0.0:*    users:(("node",pid=812,fd=21))
LISTEN 0      511        127.0.0.1:4344       0.0.0.0:*    users:(("node",pid=1812,fd=21))
LISTEN 0      511            [::1]:4345          [::]:*    users:(("node",pid=1812,fd=22))
LISTEN 0      4096   127.0.0.53%lo:53         0.0.0.0:*    users:(("systemd-resolve",pid=18,fd=14))
EOF`);
  const of=(pid:string)=>{const r=ports.run({TEST_PID:pid},'listen_ports memoir-garden-memory.service');assert.equal(r.status,0,r.stderr);return r.stdout;};
  assert.equal(of('1812'),'[4344,4345]');
  assert.equal(of('812'),'[4339]','another process\'s ports are not its own');
  assert.equal(of('0'),'[]','a reader that is not running listens on nothing');
});


test('legacy server updater refuses a native package before any service or storage work',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-native-deploy-refusal-'));
  try{
    const commit='a'.repeat(40),releases=join(dir,'releases'),next=join(releases,commit,'next');mkdirSync(next,{recursive:true});
    writeFileSync(join(next,'RELEASE'),'v0.4.0 '+commit+'\n');
    writeFileSync(join(next,'package.json'),JSON.stringify({memoirRuntime:'unit'}));
    const before=readFileSync(join(next,'package.json'));
    const result=spawnSync('bash',[fileURLToPath(new URL('../deploy/server-deploy.sh',import.meta.url)),commit,releases,process.execPath,join(dir,'absent-instance'),'fictional','fictional-reader','fictional-processor'],{encoding:'utf8',timeout:60000});
    assert.equal(result.status,1);assert.match(result.stderr,/Native unit package refused.*no services or data were changed/);
    assert.deepEqual(readFileSync(join(next,'package.json')),before);
    assert.equal(existsSync(join(dir,'absent-instance')),false);assert.equal(existsSync(join(releases,commit,'next','node_modules')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
