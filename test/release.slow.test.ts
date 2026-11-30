import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,lstatSync,mkdtempSync,mkdirSync,readlinkSync,realpathSync,rmSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseRelease} from '../src/release.ts';

const a='a'.repeat(40),script=fileURLToPath(new URL('../deploy/release-version.sh',import.meta.url));
const prune=fileURLToPath(new URL('../deploy/prune-releases.sh',import.meta.url));
const pruneDeps=fileURLToPath(new URL('../deploy/prune-deps.sh',import.meta.url));
const lockScript=fileURLToPath(new URL('../deploy/deploy-lock.sh',import.meta.url));
const archive=fileURLToPath(new URL('../deploy/release-archive.sh',import.meta.url));
const references=fileURLToPath(new URL('../deploy/references.sh',import.meta.url));

test('RELEASE carries version and commit; a bare commit from an older deploy shows its short hash',()=>{
  assert.deepEqual(parseRelease(`v0.1.1 ${a}`),{version:'v0.1.1',commit:a});
  assert.deepEqual(parseRelease(`${a}\n`),{version:'aaaaaaa',commit:a});
  for(const bad of ['','v0.1.1','x'.repeat(40),`latest ${a}`,`v0.1 extra ${a}`])assert.equal(parseRelease(bad),null);
});

test('deploy versions reuse a commit tag, otherwise take the next patch in the series and push it',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-version-')),repo=join(dir,'repo'),origin=join(dir,'origin.git');
  const git=(...args:string[])=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  const version=(commit:string,...args:string[])=>{const r=spawnSync('bash',[script,repo,commit,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  const commit=(series?:string)=>{if(series!==undefined)writeFileSync(join(repo,'next/VERSION_SERIES'),series);writeFileSync(join(repo,'next/file'),String(Math.random()));
    git('add','-A');git('commit','-qm','change');return git('rev-parse','HEAD');};
  try{
    spawnSync('git',['init','-q','--bare',origin]);mkdirSync(join(repo,'next'),{recursive:true});
    git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');git('remote','add','origin',origin);
    const old=commit();
    assert.equal(version(old),'','an untagged commit from before versions has none');
    git('tag','v0.1.0',old);
    assert.equal(version(old),'v0.1.0');
    const first=commit('0.1\n');
    assert.equal(version(first),'v0.1.1');
    version(first,'--push','v0.1.1');
    assert.equal(git('ls-remote','--tags','origin','v0.1.1^{}').split('\t')[0],first);
    assert.equal(version(first),'v0.1.1','a tagged commit keeps its version');
    version(first,'--push','v0.1.1');assert.equal(git('tag','-l','v0.1.*').split('\n').length,2,'repeating creates no tag');
    git('tag','v0.1.9',old);git('tag','v0.10.4',old);git('tag','v0.1.x',old);
    const second=commit();
    assert.equal(version(second),'v0.1.10','one more than the highest patch, compared as numbers');
    const third=commit('0.2');
    assert.equal(version(third),'v0.2.0','a new series starts at 0');
    commit('next');
    assert.notEqual(spawnSync('bash',[script,repo,git('rev-parse','HEAD')]).status,0,'a malformed series refuses');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('every release keeps its package in next/, from a root package or a commit from before D-561 (rollback)',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-archive-')),repo=join(dir,'repo');
  const git=(...args:string[])=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  const commit=(tree:Record<string,string>)=>{git('rm','-rqf','--ignore-unmatch','.');
    for(const [path,text] of Object.entries(tree)){mkdirSync(dirname(join(repo,path)),{recursive:true});writeFileSync(join(repo,path),text);}
    git('add','-A');git('commit','-qm','layout');return git('rev-parse','HEAD');};
  const release=(commit:string)=>{const out=join(dir,commit);mkdirSync(out);
    const tar=spawnSync('bash',[archive,repo,commit,`v0.1.0 ${commit}`]);assert.equal(tar.status,0,String(tar.stderr));
    assert.equal(spawnSync('tar',['-x','-C',out],{input:tar.stdout}).status,0);
    assert.equal(readFileSync(join(out,'next/RELEASE'),'utf8'),`v0.1.0 ${commit}`);
    return (readdirSync(out,{recursive:true,withFileTypes:true}) as any[]).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name).slice(out.length+1)).sort();};
  const version=(commit:string)=>{const r=spawnSync('bash',[script,repo,commit],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  try{
    mkdirSync(repo);git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');
    const old=commit({'next/package.json':'{}','next/VERSION_SERIES':'0.1\n','next/src/a.ts':'','next/system/index.md':'','DECISIONS.md':'','MANUAL.md':''});
    assert.deepEqual(release(old),['next/RELEASE','next/VERSION_SERIES','next/package.json','next/src/a.ts','next/system/index.md']);
    assert.equal(version(old),'v0.1.0');
    const current=commit({'package.json':'{}','VERSION_SERIES':'0.2\n','src/a.ts':'','instructions/index.md':'','docs/guide.md':'','public/README.md':'',
      'README.md':'','AGENTS.md':'','DECISIONS.md':'','.gitignore':'','.github/pull_request_template.md':'','manual/README.md':'','workspace/archive/probe.ts':''});
    assert.deepEqual(release(current),['next/RELEASE','next/VERSION_SERIES','next/docs/guide.md','next/instructions/index.md','next/package.json','next/public/README.md','next/src/a.ts'],
      'the workspace, Manual, decision log, top-level guides and GitHub templates stay out of the release');
    assert.equal(version(current),'v0.2.0','the series is read from the root package');
    const none=commit({'README.md':''});
    assert.notEqual(spawnSync('bash',[archive,repo,none,none]).status,0,'a commit without a batch refuses');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('pruning keeps the five newest releases, the current one and any a running session or the Codex configuration names, and the dependencies they use (#209, #213, #214)',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir prune-')),releases=join(dir,'Application Support/releases'),deps=join(dir,'Application Support/deps');
  const rel=Array.from({length:9},(_,i)=>join(releases,String(i).repeat(40)));
  const now=Date.now()/1000;
  rel.forEach((r,i)=>{mkdirSync(join(r,'next/src'),{recursive:true});mkdirSync(join(r,'apps/macos-menu'),{recursive:true});
    writeFileSync(join(r,'.verified'),'');utimesSync(join(r,'.verified'),now-3600*(9-i),now-3600*(9-i));});
  mkdirSync(`${rel[0]}.incoming`);
  // Shared dependencies as the deploy links them: node-old only by the oldest
  // release, node-mid by the MCP server's, menu-mid by the hook's; node-ps only
  // by a running process.
  const dep=['node-new','node-old','node-mid','node-ps','menu-new','menu-mid'];
  for(const d of dep)mkdirSync(join(deps,d,'node_modules'),{recursive:true});
  rel.forEach((r,i)=>{symlinkSync(join(deps,i===0?'node-old':i===2?'node-mid':'node-new','node_modules'),join(r,'next/node_modules'));
    symlinkSync(join(deps,i===3?'menu-mid':'menu-new'),join(r,'apps/macos-menu/.venv'));});
  // The MCP server names its release in argv; Claude names the hook inside --settings JSON.
  const hook=`'${rel[3]}/next/src/note-flush-hook.ts'`;
  const live=[[`${rel[2]}/next/src/memory-service.ts`,'connection.json'],['--settings',JSON.stringify({hooks:{Stop:[{hooks:[{type:'command',command:`'node' ${hook}`}]}]}})],
    [`${deps}/node-ps/node_modules/tool.js`]]
    .map(args=>spawn(process.execPath,['-e','setTimeout(()=>{},60000)','--',...args],{stdio:'ignore'}));
  const run=(...files:string[])=>{const r=spawnSync('bash',[prune,releases,rel[1],...files],{encoding:'utf8',env:{...process.env,MEMOIR_LAUNCH_AGENTS:join(dir,'LaunchAgents')}});assert.equal(r.status,0,r.stderr);
    return [rel.map(r=>existsSync(r)?1:0).join(''),dep.map(d=>existsSync(join(deps,d))?1:0).join('')];};
  try{
    await new Promise(r=>setTimeout(r,200));
    assert.deepEqual(run(),['011111111','101111'],'only the oldest unused release and the dependencies only it used go; the current (rolled-back) release, both in-use ones and their dependencies stay');
    assert.ok(existsSync(`${rel[0]}.incoming`),'an unverified build is left alone');
    for(const p of live){p.kill();await new Promise(r=>p.once('close',r));}
    // Codex Memoir mode names its release in the user configuration (#213).
    const codex=join(dir,'.codex/config.toml');mkdirSync(dirname(codex));
    writeFileSync(codex,`[[hooks.PreCompact.hooks]]\ncommand = "'/node' '${rel[3]}/next/src/task-context-hook.ts' '/c.json'"\n`);
    assert.deepEqual(run(join(dir,'missing.toml'),codex),['010111111','100011'],'a release the Codex configuration names stays, with its dependencies; a missing file is ignored');
    assert.deepEqual(run(),['010011111','100010'],'once their sessions close, the old releases and their dependencies go');
    rmSync(releases,{recursive:true,force:true});
    assert.equal(spawnSync('bash',[prune,releases,rel[1]],{env:{...process.env,MEMOIR_LAUNCH_AGENTS:join(dir,'LaunchAgents')}}).status,0,'no releases is not an error');
    assert.ok(existsSync(join(deps,'node-new')),'with no release linking anywhere, no dependencies are removed');
  }finally{for(const p of live)p.kill();rmSync(dir,{recursive:true,force:true});}
});

test('the server removes the shared dependencies no remaining release links to (#214)',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir deps-')),releases=join(dir,'d459-releases'),deps=join(dir,'d459-deps');
  const dep=['1111','2222','3333.incoming'];
  for(const d of dep)mkdirSync(join(deps,d,'node_modules'),{recursive:true});
  mkdirSync(join(releases,'a/next'),{recursive:true});mkdirSync(join(releases,'b/next/node_modules'),{recursive:true});
  symlinkSync(join(deps,'1111/node_modules'),join(releases,'a/next/node_modules'));
  try{
    const r=spawnSync('bash',[pruneDeps,releases,deps],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
    assert.equal(dep.map(d=>existsSync(join(deps,d))?1:0).join(''),'101','the linked one and an unfinished install stay; a release with its own node_modules uses none');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('the Mac deploy lock refuses while a deploy holds it and takes over from one that is gone (#167)',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir lock-')),lock=join(dir,'Application Support/Memoir/deploy.lock'),fake=join(dir,'memoir-deploy.sh');
  writeFileSync(fake,'sleep 60\n');
  const take=(pid:number,what:string)=>spawnSync('bash',[lockScript,lock,String(pid),what],{encoding:'utf8'});
  const deploy=spawn('bash',[fake],{stdio:'ignore'});
  try{
    await new Promise(r=>setTimeout(r,200));
    assert.equal(take(deploy.pid!,'v0.1.20 (aaaaaaa)').status,0);
    assert.ok(lstatSync(lock).isSymbolicLink());assert.equal(readlinkSync(lock),`${deploy.pid} v0.1.20 (aaaaaaa)`);
    const refused=take(process.pid,'v0.1.21 (bbbbbbb)');
    assert.equal(refused.status,1);
    assert.match(refused.stderr,new RegExp(`another deploy is running on this Mac \\(pid ${deploy.pid} v0\\.1\\.20 \\(aaaaaaa\\)\\)`));
    assert.match(refused.stderr,new RegExp(`kill ${deploy.pid}`),'the refusal says how to end a hung deploy');
    assert.equal(readlinkSync(lock),`${deploy.pid} v0.1.20 (aaaaaaa)`,'a refusal leaves the holder alone');
    deploy.kill('SIGKILL');await new Promise(r=>deploy.once('close',r));
    assert.equal(take(process.pid,'v0.1.21 (bbbbbbb)').status,0,'a crashed deploy\'s lock is taken over');
    assert.equal(readlinkSync(lock),`${process.pid} v0.1.21 (bbbbbbb)`);
    assert.equal(take(process.pid,'v0.1.22 (ccccccc)').status,0,'a live process that is not a deploy (a reused pid) does not hold it');
  }finally{deploy.kill();rmSync(dir,{recursive:true,force:true});}
});

test('a legacy host-source link refuses deployment before fetch, staging or service changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-external-migration-'));
  const config=join(dir,'deploy.json'),bin=join(dir,'bin'),calls=join(dir,'git-calls');
  mkdirSync(bin);
  // Only repository discovery may precede the migration guard. Any fetch or
  // later operation is recorded and fails, without reaching a real remote.
  writeFileSync(join(bin,'git'),'#!/bin/sh\nprintf "%s\\n" "$*" >> "$TEST_GIT_CALLS"\ncase "$*" in *rev-parse*) printf "%s\\n" "$TEST_REPO";; *) exit 73;; esac\n',{mode:0o755});
  writeFileSync(config,JSON.stringify({local:{codexSource:join(dir,'existing-hook-source'),releases:join(dir,'releases')}}));
  try{
    const result=spawnSync('bash',[fileURLToPath(new URL('../deploy/memoir-deploy.sh',import.meta.url))],
      {encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH,MEMOIR_DEPLOY_CONFIG:config,TEST_GIT_CALLS:calls,TEST_REPO:dir}});
    assert.equal(result.status,1);assert.match(result.stderr,/external integration migration required/);
    const invoked=readFileSync(calls,'utf8').trim().split('\n');assert.equal(invoked.length,1);assert.match(invoked[0],/rev-parse --show-toplevel$/);
    assert.equal(existsSync(join(dir,'releases')),false);
    assert.equal(existsSync(join(dir,'deploy.lock')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('the server keeps its five newest releases, the current one and any a unit, a process or the feedback command names; hand-staged ones go too',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir server prune-')),real=join(dir,'opt/d459-releases'),releases=join(dir,'opt/releases link'),deps=join(dir,'opt/d459-deps'),bin=join(dir,'bin');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(real,{recursive:true});symlinkSync(real,releases);mkdirSync(bin);
  const rel=Array.from({length:11},(_,i)=>join(releases,String(i%10).repeat(i<10?40:39)+'x'));
  for(const d of ['old','new'])mkdirSync(join(deps,d,'node_modules'),{recursive:true});
  // The oldest is hand-staged: no next/RELEASE, its own layout.
  rel.forEach((r,i)=>{mkdirSync(join(r,'next'),{recursive:true});if(i)writeFileSync(join(r,'next/RELEASE'),`v0.2.${i} ${r.slice(-40)}`);
    symlinkSync(join(deps,i===0?'old':'new','node_modules'),join(r,'next/node_modules'));});
  const now=Date.now()/1000;rel.forEach((r,i)=>utimesSync(r,now-3600*(11-i),now-3600*(11-i)));
  // Units as `systemctl show` prints them: one selects a release's next/, one
  // runs a file of another, one names a hand-made release directory itself.
  const units=[`WorkingDirectory=${rel[2]}/next`,`ExecStart={ path=/opt/node ; argv[]=/opt/node ${rel[3]}/next/src/local-process.ts ; ignore_errors=no }`,`WorkingDirectory=${rel[5]}`].join('\n');
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\n[ "$1" = show ] && cat "${join(dir,'units')}"\n`,{mode:0o755});writeFileSync(join(dir,'units'),units+'\n');
  // The feedback command names its release's physical path (render-feedback.sh resolves it).
  const feedback=join(dir,'memoir-feedback');
  writeFileSync(feedback,`exec /opt/node ${realpathSync(rel[4])}/next/src/developer-feedback.ts "$@"\n`);
  const run=()=>{const r=spawnSync('bash',[prune,'--server',releases,rel[1],feedback],{encoding:'utf8',env:{...process.env,PATH:`${bin}:${process.env.PATH}`}});assert.equal(r.status,0,r.stderr);
    return [rel.map(r=>existsSync(r)?1:0).join(''),['old','new'].map(d=>existsSync(join(deps,d))?1:0).join('')];};
  assert.deepEqual(run(),['01111111111','01'],'only the hand-staged release nothing names goes, with the dependencies only it used');
  writeFileSync(join(dir,'units'),'');writeFileSync(feedback,'');
  assert.deepEqual(run(),['01000011111','01'],'once nothing names them, the older releases go; the current one stays');
});

test('server status reports free disk and every unmanaged entry of at least 100 MB beside the instance and the releases',t=>{
  // A fictional server reached through `bash -c`: sudo and systemctl are
  // stubs, and the running release's inspector is a stub printing its JSON.
  const dir=mkdtempSync(join(tmpdir(),'memoir status-')),lib=join(dir,'var lib memoir'),instance=join(lib,'d459-real'),opt=join(dir,'opt'),releases=join(opt,'d459-releases'),bin=join(dir,'bin');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const release=join(releases,'a'.repeat(40),'next'),runtime=join(opt,'d459-runtime/node');
  for(const d of [join(instance,'backups/pre-compaction-20261020'),join(instance,'durable'),join(instance,'pre-0.2'),join(lib,'fictional-backup'),join(lib,'small'),release,join(opt,'d459-deps/1111'),dirname(runtime),join(opt,'releases'),bin])mkdirSync(d,{recursive:true});
  writeFileSync(join(release,'RELEASE'),`v0.2.9 ${'a'.repeat(40)}`);
  writeFileSync(runtime,'#!/bin/bash\necho \'{"fictional":"status"}\'\n',{mode:0o755});
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\n[ "$1" = -u ] && shift 2\nexec "$@"\n',{mode:0o755});
  // Every unit, as references.sh asks for them: one still runs from the old backup.
  const units=`Id=old-trial.service\nWorkingDirectory=${join(lib,'fictional-backup')}\n\nId=other.service\nExecStart={ path=/bin/true ; argv[]=/bin/true ${join(lib,'small')} }\n`;
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\ncase $1 in show) if [ "$2" = --all ]; then printf '%s' '${units}'; else echo '${release}'; fi;; is-active) echo active;; esac\n`,{mode:0o755});
  const big=Buffer.alloc(101*1024*1024,1);
  for(const f of ['instance.sqlite','instance.sqlite.search.sqlite','durable/session','backups/2026-10-24T09-00-00-000Z.sqlite','backups/2026-10-23T09-00-00-000Z.sqlite.zst','pre-0.2/instance.sqlite','backups/pre-compaction-20261020/instance.sqlite'])writeFileSync(join(instance,f),big);
  for(const f of [join(lib,'fictional-backup/instance.sqlite'),join(opt,'releases/old.tar'),join(opt,'d459-deps/1111/big'),join(release,'big')])writeFileSync(f,big);
  writeFileSync(join(lib,'small/file'),'small');
  const config=join(dir,'deploy.json');
  writeFileSync(config,JSON.stringify({ssh:['bash','-c'],server:{releases,runtime,instance,user:'memoir',reader:'reader.service',processor:'process.service'}}));
  // A process still reads the copy beside the instance.
  const reader=spawn(process.execPath,['-e','setTimeout(()=>{},120000)','--',join(instance,'pre-0.2/instance.sqlite')],{stdio:'ignore'});
  t.after(()=>reader.kill());
  const env={...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:config};
  const r=spawnSync('bash',[fileURLToPath(new URL('../deploy/memoir-server.sh',import.meta.url)),'status'],{encoding:'utf8',timeout:120_000,env});
  assert.equal(r.status,0,r.stderr);
  const status=JSON.parse(r.stdout);
  assert.deepEqual(status.instance,{fictional:'status'});assert.equal(status.release,`v0.2.9 ${'a'.repeat(40)}`);
  assert.deepEqual(status.disk.free.map((f:any)=>f.path),[lib,opt]);assert.ok(status.disk.free.every((f:any)=>Number.isInteger(f.freeMB)&&f.freeMB>0));
  assert.deepEqual(status.disk.unmanaged.map((e:any)=>e.path).sort(),[join(lib,'fictional-backup'),join(instance,'backups/pre-compaction-20261020'),join(instance,'pre-0.2'),join(opt,'releases')].sort(),
    'the live files, durable/, routine backups, releases, dependencies and runtime are managed; small entries are not listed');
  assert.ok(status.disk.unmanaged.every((e:any)=>e.mb>=100));
  assert.deepEqual(Object.fromEntries(status.disk.unmanaged.map((e:any)=>[e.path,e.namedBy])),{[join(lib,'fictional-backup')]:['unit old-trial.service'],
    [join(instance,'pre-0.2')]:[`process ${reader.pid} (node)`],[join(instance,'backups/pre-compaction-20261020')]:[],[join(opt,'releases')]:[]},
    'unmanaged is not unused: each entry says what still names it');
  const server=spawnSync('bash',[references,'--server',join(lib,'fictional-backup')],{encoding:'utf8',timeout:120_000,env});
  assert.equal(server.status,1,server.stderr);assert.equal(server.stdout,`unit old-trial.service\t${join(lib,'fictional-backup')}\n`,'--server checks the server over the configured ssh');
});

test('server notice passes its key, text and dry-run flag to the running release\'s local-admin as the service account',t=>{
  // Same fictional server as status: the inspector stub records its arguments.
  const dir=mkdtempSync(join(tmpdir(),'memoir notice-')),instance=join(dir,'var lib memoir/d459-real'),releases=join(dir,'opt/d459-releases'),bin=join(dir,'bin');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const release=join(releases,'next'),runtime=join(dir,'opt/d459-runtime/node'),seen=join(dir,'seen');
  for(const d of [instance,release,dirname(runtime),bin])mkdirSync(d,{recursive:true});
  writeFileSync(runtime,`#!/bin/bash\nprintf '%s\\0' "$@" > '${seen}'\necho '{"fictional":"notice"}'\n`,{mode:0o755});
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\n[ "$1" = -u ] && shift 2\nexec "$@"\n',{mode:0o755});
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\necho '${release}'\n`,{mode:0o755});
  const config=join(dir,'deploy.json'),text=join(dir,'notice text.txt');
  writeFileSync(config,JSON.stringify({ssh:['bash','-c'],server:{releases,runtime,instance,user:'memoir',reader:'reader.service',processor:'process.service'}}));
  writeFileSync(text,"The editor's instructions changed.\nReorganize your private memory if it no longer suits the job.\n");
  const env={...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:config};
  const server=(...args:string[])=>spawnSync('bash',[fileURLToPath(new URL('../deploy/memoir-server.sh',import.meta.url)),...args],{encoding:'utf8',timeout:120_000,env});
  const args=()=>readFileSync(seen,'utf8').split('\0').slice(0,-1);
  let r=server('notice','v0.3.9-report-first',text,'--dry-run');
  assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{fictional:'notice'});
  const body="The editor's instructions changed.\nReorganize your private memory if it no longer suits the job.";
  assert.deepEqual(args(),['--no-warnings',join(release,'src/local-admin.ts'),'notice',instance,'v0.3.9-report-first','--text',body,'--dry-run']);
  r=server('notice','v0.3.9-report-first',text);assert.equal(r.status,0,r.stderr);
  assert.deepEqual(args().slice(2),['notice',instance,'v0.3.9-report-first','--text',body]);
  for(const bad of [['notice','k'],['notice','k',join(dir,'missing')],['notice','k',text,'--dry'],['status','extra']])assert.equal(server(...bad).status,2);
  // Keep substantial unread script after the early notice return. This makes
  // closing the script pipe reproducible, independent of the host pipe buffer
  // and scheduler. The trailing comments have no administrative effect.
  const driver=join(dir,'driver');mkdirSync(driver);
  for(const name of ['instances.sh','named.sh','references.sh','memoir-server.sh']){
    let source=readFileSync(fileURLToPath(new URL('../deploy/'+name,import.meta.url)),'utf8');
    if(name==='memoir-server.sh')source=source.replace('\nREMOTE\n','\n'+'# fictional unread script tail\n'.repeat(32768)+'REMOTE\n');
    writeFileSync(join(driver,name),source);
  }
  const padded=()=>spawnSync('bash',[join(driver,'memoir-server.sh'),'notice','v0.3.9-report-first',text,'--dry-run'],{encoding:'utf8',timeout:120_000,env});
  r=padded();assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{fictional:'notice'});
  assert.deepEqual(args(),['--no-warnings',join(release,'src/local-admin.ts'),'notice',instance,'v0.3.9-report-first','--text',body,'--dry-run']);
  writeFileSync(runtime,'#!/bin/bash\necho "fictional administrator failure" >&2\nexit 7\n',{mode:0o755});
  r=padded();assert.equal(r.status,7,'a genuine administrator failure remains visible');assert.match(r.stderr,/fictional administrator failure/);
});

test('references.sh names every place on this Mac that still uses a path, never what the files say',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir references-')),home=join(dir,'home'),support=join(home,'Library/Application Support');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=(path:string,text:string)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text);};
  // The check reads every process on this Mac, whatever its HOME, and counts a literal "~/…" in a
  // command line. Another run of this test, or anything else on the machine, can name the same
  // home-relative path. So every path asked about sits under a name that only this run uses.
  const own=`run-${randomBytes(6).toString('hex')}`,base=join(home,own);
  const credentials=join(base,'Application Support/Memoir/credentials');
  for(const f of ['admin-key','tunnel-key','known_hosts'])file(join(credentials,f),'fictional-secret-material\n');
  // deploy.json names the menu settings, which name an account file, which names a runtime: two hops.
  file(join(support,'Memoir/deploy.json'),JSON.stringify({ssh:['ssh','-i',`~/${own}/Application Support/Memoir/credentials/admin-key`,'-o',`UserKnownHostsFile=~/${own}/Application Support/Memoir/credentials/known_hosts`,'admin@server.invalid'],
    local:{menuSettings:'~/Library/Application Support/Memoir Menu/hosted-settings.json'}}));
  file(join(support,'Memoir Menu/hosted-settings.json'),JSON.stringify({token:'fictional-token',connection:join(home,'accounts/personal.json'),tunnel:{key:join(credentials,'tunnel-key'),known_hosts:join(credentials,'known_hosts')}}));
  file(join(home,'accounts/personal.json'),JSON.stringify({token:'fictional-token',runtime:join(base,'old bundle/runtime')}));
  file(join(home,'Library/LaunchAgents/fictional.plist'),`<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>ProgramArguments</key><array><string>${join(base,'agent-tools/run.sh')}</string></array></dict></plist>\n`);
  file(join(base,'legacy client/Start.command'),'#!/bin/sh\n');mkdirSync(join(home,'.local/bin'),{recursive:true});symlinkSync(join(base,'legacy client/Start.command'),join(home,'.local/bin/tool'));
  file(join(home,'.claude.json'),JSON.stringify({projects:{[join(base,'history-only')]:{history:[join(base,'history-only')],mcpServers:{memoir:{command:join(base,'mcp server/run')}}}}}));
  file(join(home,'.ssh/config'),`Host fictional\n  IdentityFile ~/${own}/keys/id\n`);
  const running=spawn(process.execPath,['-e','setTimeout(()=>{},120000)','--',join(base,'running/thing.ts')],{stdio:'ignore'});
  t.after(()=>running.kill());
  const env:Record<string,string|undefined>={...process.env,HOME:home};delete env.MEMOIR_DEPLOY_CONFIG;
  const check=(path:string)=>{const r=spawnSync('bash',[references,path],{encoding:'utf8',timeout:120_000,env});
    assert.ok(r.status===0||r.status===1,r.stderr);assert.doesNotMatch(r.stdout,/fictional-(secret|token)/,'no file contents are printed');
    return {status:r.status,lines:r.stdout.trim().split('\n').sort()};};
  assert.deepEqual(check(credentials),{status:1,lines:[
    `~/Library/Application Support/Memoir Menu/hosted-settings.json\t~/${own}/Application Support/Memoir/credentials/known_hosts`,
    `~/Library/Application Support/Memoir Menu/hosted-settings.json\t~/${own}/Application Support/Memoir/credentials/tunnel-key`,
    `~/Library/Application Support/Memoir/deploy.json\t~/${own}/Application Support/Memoir/credentials/admin-key`,
    `~/Library/Application Support/Memoir/deploy.json\t~/${own}/Application Support/Memoir/credentials/known_hosts`]},
    'deploy.json, and the menu settings it names, use the credentials');
  assert.deepEqual(check(join(base,'old bundle')),{status:1,lines:[`~/accounts/personal.json\t~/${own}/old bundle/runtime`]},'a file named two hops from deploy.json counts');
  assert.deepEqual(check(`~/${own}/agent-tools/`),{status:1,lines:[`~/Library/LaunchAgents/fictional.plist\t~/${own}/agent-tools/run.sh`]});
  // ~/Library/LaunchAgents has the same name in every home, so other processes may name it: only its files are compared.
  assert.deepEqual(check(join(home,'Library/LaunchAgents')).lines.filter(line=>!line.startsWith('process ')),['~/Library/LaunchAgents/fictional.plist\t~/Library/LaunchAgents/fictional.plist'],'a launch agent inside the path counts');
  assert.deepEqual(check(join(base,'legacy client')).lines,[`~/.local/bin/tool\t~/${own}/legacy client/Start.command`],'a command linked into ~/.local/bin counts');
  assert.deepEqual(check(join(base,'mcp server')).lines,[`~/.claude.json\t~/${own}/mcp server/run`]);
  assert.deepEqual(check(join(base,'keys')).lines,[`~/.ssh/config\t~/${own}/keys/id`]);
  assert.deepEqual(check(join(base,'running')).lines,[`process ${running.pid} (node)\t~/${own}/running/thing.ts`]);
  for(const unused of [join(base,'history-only'),join(base,'agent'),join(base,'old bundle/run')])
    assert.deepEqual(check(unused),{status:0,lines:['no references']},`${unused}: history and longer names that share a prefix are not references`);
});
