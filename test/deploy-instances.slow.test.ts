import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';

const deploy=fileURLToPath(new URL('../deploy/',import.meta.url));
const zstd=spawnSync('zstd',['--version']).status===0;

// The whole deploy against a fictional server reached through a stand-in ssh
// that runs commands here. The deploy's own scripts, its lock session and
// staging wrapper are real; the fictional commit's server half and pruning
// only record their calls, and its server half makes a backup of the
// instance, points the instance's stand-in unit at the release and reports
// the reader ports the stand-in unit lists. Like ssh, the stand-in closes
// the descriptors it inherits, and each server session runs in a session of
// its own, as on a server, so ending the deploy's process group leaves it running.
function server(t:any){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir instances-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'repo'),bin=join(dir,'bin'),home=join(dir,'home'),support=join(home,'Library/Application Support/Memoir'),calls=join(dir,'calls'),units=join(dir,'units');
  for(const d of [join(repo,'deploy'),bin,support,units])mkdirSync(d,{recursive:true});
  for(const f of ['memoir-deploy.sh','instances.sh','memoir-backup.sh','deploy-lock.sh','release-version.sh','release-archive.sh','verify-accounts.ts'])copyFileSync(join(deploy,f),join(repo,'deploy',f));
  writeFileSync(join(repo,'package.json'),'{"name":"fictional","type":"module"}\n');
  // The server half takes BACKUP_UNIT BACKUP_AT FEEDBACK after the seven settings.
  writeFileSync(join(repo,'deploy/server-deploy.sh'),`#!/bin/bash
# Takes BACKUP_UNIT BACKUP_AT FEEDBACK after the seven settings.
set -euo pipefail
commit=$1 instance=$4 reader=$6
printf 'server %s\\n' "$*" >> "$TEST_CALLS"
[ "$(basename "$instance")" != "\${TEST_FAIL-}" ] || { echo "fictional refusal" >&2; exit 2; }
# TEST_HANG: wait here, as a long update would, until the test lets it go.
if [ "$(basename "$instance")" = "\${TEST_HANG-}" ]; then echo $$ > "$TEST_HANG_DIR/pid"; : > "$TEST_HANG_DIR/started"; for _ in $(seq 1200); do [ ! -e "$TEST_HANG_DIR/go" ] || break; sleep 0.1; done; fi
# Like the real server half, announce the next step before restarting services.
# A lost SSH connection must not turn this message into a fatal SIGPIPE.
printf 'starting %s\\n' "$reader" >&2
name=2026-10-28T09-00-00-000Z.sqlite; mkdir -p "$instance/backups"; printf 'fictional %s' "$instance" > "$instance/backups/$name"
sum=$(shasum -a 256 "$instance/backups/$name" | cut -d' ' -f1); printf '%s  %s\\n' "$sum" "$name" > "$instance/backups/$name.sha256"
prev=$(cat "$TEST_UNITS/$reader"); printf '%s\\n' "$2/$commit/next" > "$TEST_UNITS/$reader"
ports=$(cat "$TEST_UNITS/$reader.ports" 2>/dev/null || echo null)
# TEST_DROP: the instance is updated, but its connection is lost before the report arrives.
[ "$(basename "$instance")" != "\${TEST_DROP-}" ] || exit 255
printf '{"backup":{"file":"%s","bytes":1,"sha256":"%s"},"changedPages":[],"failedTasks":0,"preUpdateRelease":{"workingDirectory":"%s","commit":null,"error":"fictional"},"readerPorts":%s}\\n' "$instance/backups/$name" "$sum" "$prev" "$ports"
`);
  // The MCP client half records its call; TEST_MCP_CLIENT chooses its outcome.
  writeFileSync(join(repo,'deploy/mcp-client-deploy.sh'),`#!/bin/bash
set -euo pipefail
commit=$1 releases=$2 unit=$4
printf 'mcp-client %s\\n' "$*" >> "$TEST_CALLS"
if [ "\${TEST_HANG-}" = mcp-client ]; then echo $$ > "$TEST_HANG_DIR/pid"; : > "$TEST_HANG_DIR/started"; for _ in $(seq 1200); do [ ! -e "$TEST_HANG_DIR/go" ] || break; sleep 0.1; done; fi
printf 'restarting %s\\n' "$unit" >&2
prev=$(cat "$TEST_UNITS/$unit")
case \${TEST_MCP_CLIENT:-unchanged} in
  fail) echo "fictional MCP client failure" >&2; exit 1;;
  updated) printf '%s\\n' "$releases/$commit/next" > "$TEST_UNITS/$unit";;
esac
printf '{"mcpClient":"%s","previous":"%s"}\\n' "\${TEST_MCP_CLIENT:-unchanged}" "$prev"
`);
  // Pruning records its arguments and the releases a file it was given names.
  writeFileSync(join(repo,'deploy/prune-releases.sh'),'#!/bin/bash\n{ printf \'prune %s\' "$*"; for f in "${@:3}"; do [ ! -f "$f" ] || printf \' keeps %s\' "$(tr \'\\n\' \' \' < "$f")"; done; echo; } >> "$TEST_CALLS"\n',{mode:0o755});
  const git=(...args:string[])=>{const r=spawnSync('git',['-c','user.name=Fictional','-c','user.email=fictional@example.invalid','-c','init.defaultBranch=main',...args],{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  git('init','-q');git('add','.');git('commit','-qm','fictional release');
  spawnSync('git',['clone','-q','--bare',repo,join(dir,'origin.git')]);git('remote','add','origin',join(dir,'origin.git'));
  const commit=git('rev-parse','HEAD');
  // This Mac's checked release.
  const releases=join(support,'releases'),release=join(releases,commit,'next');
  mkdirSync(join(release,'src'),{recursive:true});mkdirSync(join(release,'deploy'));
  writeFileSync(join(releases,commit,'.verified'),'');writeFileSync(join(release,'RELEASE'),commit);
  copyFileSync(join(deploy,'memoir-backup.sh'),join(release,'deploy/memoir-backup.sh'));
  // The forwarded reader: /v1/commands answers each account's contract and
  // monitor command with the deployed release, and refuses a broken account.
  const reader=join(dir,'reader.cjs');
  writeFileSync(reader,`const {readFileSync,appendFileSync}=require('node:fs');
require('node:http').createServer((q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
  const body=JSON.parse(b),send=(status,value)=>{r.writeHead(status,{'content-type':'application/json'});r.end(JSON.stringify(value));};
  if(body.operation==='contract')appendFileSync(process.env.TEST_CALLS,'verify http://'+q.headers.host+q.url+'\\n');
  if(q.url!=='/v1/commands'||q.headers.authorization!=='Bearer fictional')return send(401,{error:'unauthorized'});
  if(body.operation==='contract')return send(200,{result:{api:'0.4',teaching:'0'.repeat(64),version:null}});
  const release=readFileSync(${JSON.stringify(join(release,'RELEASE'))},'utf8').trim();
  send(200,{result:{result:{content:[{type:'text',text:JSON.stringify({format:'memoir-monitor-1',release,version:null})}]}}});
});}).listen(Number(process.argv[2]),'127.0.0.1');
`);
  // Server commands run here: sudo passes through, flock locks through perl,
  // and systemctl answers from the stand-in units. Every session needs the
  // keepalives that end ssh when its connection dies silently.
  writeFileSync(join(bin,'ssh'),`#!/bin/bash
[[ " $* " = *" -o ServerAliveInterval=15 -o ServerAliveCountMax=4 "* ]] || { echo "ssh without keepalives: $*" >&2; exit 255; }
for a; do if [ "\${prev-}" = -L ]; then spec=$a; fi; prev=$a; done
if [ -n "\${spec-}" ]; then printf 'forward %s\\n' "$spec" >> "$TEST_CALLS"; port=\${spec#127.0.0.1:}
  exec '${process.execPath}' '${reader}' "\${port%%:*}"; fi
exec perl -MPOSIX -e 'POSIX::setsid(); POSIX::close($_) for 3..63; exec @ARGV or die "exec: $!"' bash -c "\${@: -1}"
`,{mode:0o755});
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\n[ "$1" = -u ] && shift 2\nexec "$@"\n',{mode:0o755});
  writeFileSync(join(bin,'flock'),`#!/usr/bin/perl
use Fcntl qw(:flock);my $nb=0;while(@ARGV>1){my $a=shift;$nb=1 if $a eq '-n';}
open(my $fh,'>&=',$ARGV[0]) or die "fd: $!";exit(flock($fh,LOCK_EX|($nb?LOCK_NB:0))?0:1);
`,{mode:0o755});
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\ncase $1 in show) cat "$TEST_UNITS/$5" 2>/dev/null || true;; is-active) echo active;; esac\n`,{mode:0o755});
  // caffeinate records its arguments and, like it, waits for the process -w names.
  writeFileSync(join(bin,'caffeinate'),'#!/bin/bash\nprintf \'%s\\n\' "$*" >> "$TEST_CALLS.caffeinate"\nwhile kill -0 "$4" 2>/dev/null; do sleep 0.1; done\n',{mode:0o755});
  writeFileSync(join(bin,'launchctl'),'#!/bin/bash\nprintf \'launchctl %s\\n\' "$*" >> "$TEST_CALLS"\n',{mode:0o755});
  // Both instances run an older release until a deploy reaches them.
  const old=join(dir,'server/releases/old/next');mkdirSync(old,{recursive:true});writeFileSync(join(old,'RELEASE'),`v0.3.0 ${'1'.repeat(40)}`);
  for(const reader of ['memoir-workshop-memory.service','memoir-garden-memory.service'])writeFileSync(join(units,reader),old+'\n');
  // The MCP client runs a release of its own.
  const client=join(dir,'server/releases/mcp-client/next');mkdirSync(client,{recursive:true});writeFileSync(join(client,'RELEASE'),`v0.3.9 ${'9'.repeat(40)}`);
  writeFileSync(join(units,'memoir-mcp-client.service'),client+'\n');
  writeFileSync(join(units,'memoir-workshop-memory.service.ports'),'[4339]');writeFileSync(join(units,'memoir-garden-memory.service.ports'),'[4344]');
  const account=(name:string,extra:object={})=>{const file=join(dir,'accounts',`${name}.json`);mkdirSync(join(dir,'accounts'),{recursive:true});
    writeFileSync(file,JSON.stringify({endpoint:'http://127.0.0.1:4339/v1/commands',credential:(extra as any).broken?'broken':'fictional'}));return file;};
  const instance=(name:string)=>({name,instance:join(dir,'server/var',name),reader:`memoir-${name}-memory.service`,processor:`memoir-${name}-process.service`,verify:{port:4339,accounts:[account(name)]}});
  const base={ssh:[join(bin,'ssh'),'admin@server.invalid'],server:{releases:join(dir,'server/releases'),runtime:process.execPath,user:'memoir'},
    local:{releases,node:process.execPath}};
  const prepare=(config:object,env:Record<string,string>)=>{
    writeFileSync(join(support,'deploy.json'),JSON.stringify(config));rmSync(calls,{force:true});rmSync(calls+'.caffeinate',{force:true});
    return {...process.env,HOME:home,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:join(support,'deploy.json'),MEMOIR_SERVER_LOCK:join(dir,'server.lock'),TEST_CALLS:calls,TEST_UNITS:units,...env};
  };
  // A deploy in a process group of its own, as a terminal runs it.
  const start=(config:object,env:Record<string,string>={})=>{
    const p=spawn('bash',[join(repo,'deploy/memoir-deploy.sh')],{detached:true,stdio:['ignore','pipe','pipe'],env:prepare(config,env)});
    p.stdout.resume();p.stderr.resume();return p;
  };
  const run=(config:object,args:string[]=[],env:Record<string,string>={})=>{
    const r=spawnSync('bash',[join(repo,'deploy/memoir-deploy.sh'),...args],{encoding:'utf8',timeout:120_000,env:prepare(config,env)});
    const seen=existsSync(calls)?readFileSync(calls,'utf8').trim().split('\n'):[];
    const awake=existsSync(calls+'.caffeinate')?readFileSync(calls+'.caffeinate','utf8').trim().split('\n'):[];
    return {...r,seen,awake,kinds:seen.map(l=>l.split(' ')[0]!)};
  };
  const log=()=>existsSync(join(support,'deploy-log.jsonl'))?readFileSync(join(support,'deploy-log.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l)):[];
  const records=()=>readdirSync(join(dir,'server/releases',commit)).filter(f=>f.startsWith('deploy-step.')).map(f=>join(dir,'server/releases',commit,f));
  return {dir,home,support,units,commit,instance,account,base,run,start,log,records};
}
const agent=(home:string,label:string)=>readFileSync(join(home,'Library/LaunchAgents',`${label}.plist`),'utf8');

test('a two-instance deploy updates each instance in order with its own timer, feedback setting, copies, agent and accounts',t=>{
  const s=server(t);
  const workshop={...s.instance('workshop'),feedback:true,verify:{port:4339,accounts:[s.account('workshop-owner')]}};
  const garden={...s.instance('garden'),backupUnit:'memoir-garden-backup',backupAt:'09:20',agent:'memoir.garden.backup',
    backups:join(s.support,'garden-backups'),verify:{port:4344,accounts:[s.account('garden-owner'),s.account('garden-guest')]}};
  const r=s.run({...s.base,instances:[workshop,garden]});
  assert.equal(r.status,0,r.stderr);
  assert.deepEqual(r.kinds,['server','launchctl','launchctl','forward','verify','server','launchctl','launchctl','forward','verify','verify','prune','prune'],
    'server half, agent and verification for each instance in turn, then one prune here and one on the server');
  assert.equal(r.awake.length,1);assert.match(r.awake[0]!,/^-i -s -w \d+$/,'this Mac stays awake until the deploy ends');
  const [first,second]=r.seen.filter(l=>l.startsWith('server '));
  assert.match(first!,/workshop memoir memoir-workshop-memory\.service memoir-workshop-process\.service memoir-workshop-memory-backup 09:00 feedback$/);
  assert.match(second!,/garden memoir memoir-garden-memory\.service memoir-garden-process\.service memoir-garden-backup 09:20 no-feedback$/,'only the flagged instance binds the feedback command');
  assert.deepEqual(r.seen.filter(l=>l.startsWith('forward ')).map(l=>l.split(':').at(-1)),['4339','4344'],'each instance is verified at its own reader port');
  assert.match(agent(s.home,'memoir.backup'),/<string>--instance<\/string>\s*<string>workshop<\/string>/);
  assert.match(agent(s.home,'memoir.garden.backup'),/<string>--instance<\/string>\s*<string>garden<\/string>/);
  assert.match(agent(s.home,'memoir.garden.backup'),/backup-copies-garden\.log/);
  assert.deepEqual(s.log().map(l=>[l.instance,l.commit]),[['workshop',s.commit],['garden',s.commit]],'one deploy-log line per instance');
  if(zstd){
    assert.deepEqual(readdirSync(join(s.support,'backups')).filter(f=>f.endsWith('.zst')),['2026-10-28T09-00-00-000Z.sqlite.zst']);
    assert.deepEqual(readdirSync(join(s.support,'garden-backups')).filter(f=>f.endsWith('.zst')),['2026-10-28T09-00-00-000Z.sqlite.zst'],'each instance\'s copy lands in its own folder');
  }
  assert.match(r.stderr,new RegExp(`releases now running:\\n  workshop: ${s.commit} \\(reader active\\)\\n  garden: ${s.commit} \\(reader active\\)`));
  const old=join(s.dir,'server/releases/old/next');
  assert.ok(r.seen.at(-1)!.endsWith(` keeps ${old} ${old}`),`the server keeps the release each instance ran before: ${r.seen.at(-1)}`);
  // --instance repeats one instance only, and the lock was released when the first run ended.
  const again=s.run({...s.base,instances:[workshop,garden]},['--instance','garden']);
  assert.equal(again.status,0,again.stderr);
  assert.deepEqual(again.seen.filter(l=>l.startsWith('server ')).length,1);assert.match(again.seen[0]!,/\/garden memoir /);
});

test('the first instance\'s failure stops the deploy before the second and says which release each runs',t=>{
  const s=server(t);
  const config={...s.base,instances:[{...s.instance('workshop'),feedback:true},s.instance('garden')].map((e,i)=>({...e,agent:i?'memoir.garden.backup':'memoir.backup',backups:join(s.support,`${e.name}-backups`)}))};
  const refused=s.run(config,[],{TEST_FAIL:'workshop'});
  assert.equal(refused.status,1);
  assert.deepEqual(refused.kinds,['server'],'nothing reaches the second instance, and nothing is pruned');
  assert.equal(readFileSync(join(s.records()[0]!,'status'),'utf8').trim(),'2','the real failure status is retained');
  assert.match(readFileSync(join(s.records()[0]!,'stderr.log'),'utf8'),/fictional refusal/);
  assert.match(refused.stderr,/deploy failed at workshop: server step failed with status 2/);
  assert.match(refused.stderr,new RegExp(`releases now running:\\n  workshop: v0\\.3\\.0 ${'1'.repeat(40)} \\(reader active\\)\\n  garden: v0\\.3\\.0 ${'1'.repeat(40)}`));
  assert.deepEqual(s.log(),[]);
  // An account that does not see the release stops it after that instance.
  const broken={...config,instances:[{...config.instances[0]!,verify:{port:4339,accounts:[s.account('workshop-broken',{broken:true})]}},config.instances[1]!]};
  const unverified=s.run(broken);
  assert.equal(unverified.status,1);assert.match(unverified.stderr,/deploy failed at workshop: account verification failed/);
  assert.equal(unverified.seen.filter(l=>l.startsWith('server ')).length,1);assert.ok(!unverified.kinds.includes('prune'));
  assert.match(unverified.stderr,new RegExp(`  workshop: ${s.commit} \\(reader active\\)\\n  garden: v0\\.3\\.0`));
});

test('a connection lost during the second instance\'s server half stops the deploy, which says to deploy again; the rerun completes that instance',t=>{
  const s=server(t);
  // 2026-10-28: the instance without feedback, then the feedback one, whose server half finished while this Mac slept.
  const config={...s.base,instances:[{...s.instance('garden'),verify:{port:4344,accounts:[s.account('garden')]}},{...s.instance('workshop'),feedback:true,agent:'memoir.workshop.backup',backups:join(s.support,'workshop-backups')}]};
  const lost=s.run(config,[],{TEST_DROP:'workshop'});
  assert.equal(lost.status,1);
  assert.match(lost.stderr,/deploy failed at workshop: the connection to the server failed or was lost \(ssh status 255\), so its server half may have finished or may still run; deploy again once the server lock is free \(--instance workshop repeats only this instance\)/);
  assert.deepEqual(lost.kinds,['server','launchctl','launchctl','forward','verify','server'],'nothing after the lost server half, and nothing pruned');
  assert.match(lost.stderr,new RegExp(`releases now running:\\n  garden: ${s.commit} \\(reader active\\)\\n  workshop: ${s.commit} \\(reader active\\)`),'the server says what each instance runs');
  assert.deepEqual(s.log().map(l=>l.instance),['garden']);
  const again=s.run(config,['--instance','workshop']);
  assert.equal(again.status,0,again.stderr);
  assert.deepEqual(again.kinds,['server','launchctl','launchctl','forward','verify','prune','prune'],'the lock was released; the rerun completes the instance\'s remaining steps');
  assert.deepEqual(s.log().map(l=>l.instance),['garden','workshop']);
});

test('a configuration from before instances still deploys its one instance, once it lists its accounts',t=>{
  const s=server(t);
  const {name:_,verify,...one}=s.instance('workshop');
  const without=s.run({...s.base,server:{...s.base.server,...one}});
  assert.equal(without.status,1);assert.match(without.stderr,/instance workshop lists no "verify"/);
  assert.deepEqual(without.seen,[],'refused before any server or Mac change');
  const two={...s.base,instances:[{...s.instance('workshop'),feedback:true},{...s.instance('garden'),feedback:true,agent:'memoir.garden.backup',backups:join(s.support,'garden-backups')}]};
  const twice=s.run(two);assert.equal(twice.status,1);assert.match(twice.stderr,/"feedback" is set on workshop, garden/);assert.deepEqual(twice.seen,[]);
  const r=s.run({...s.base,server:{...s.base.server,...one,verify}});
  assert.equal(r.status,0,r.stderr);
  assert.match(r.seen[0]!,/memoir-workshop-memory-backup 09:00 feedback$/,'today\'s timer name, time and feedback binding');
  assert.match(agent(s.home,'memoir.backup'),/backup-copies\.log/);
  assert.deepEqual(s.log().map(l=>l.instance),['workshop']);
});

test('the server lock: a deploy refuses while a backup holds it; a backup waits for another backup but not for a deploy',async t=>{
  const s=server(t),lock=join(s.dir,'server.lock'),bin=join(s.dir,'bin'),calls=join(s.dir,'backup-calls'),waiting=join(s.dir,'backup-waiting');
  writeFileSync(join(bin,'runuser'),'#!/bin/bash\nprintf \'backup %s\\n\' "$*" >> "$TEST_CALLS"\n',{mode:0o755});
  // Observe the real backup reaching its blocking flock, without changing when
  // that lock is acquired. The holder stays alive until this test releases it.
  const flock=join(bin,'flock');
  writeFileSync(flock,readFileSync(flock,'utf8').replace('exit(flock(',
    'if(!$nb && $ENV{TEST_LOCK_WAITING}){open(my $ready,">",$ENV{TEST_LOCK_WAITING}) or die;close $ready;}exit(flock('));
  const children:{process:ReturnType<typeof spawn>;done:Promise<{status:number|null;stdout:string;stderr:string}>}[]=[],running=new Set<ReturnType<typeof spawn>>();
  const start=(command:string,args:string[],env:NodeJS.ProcessEnv={})=>{
    const p=spawn(command,args,{detached:true,stdio:['pipe','pipe','pipe'],timeout:120_000,env:{...process.env,...env}});
    running.add(p);let stdout='',stderr='';p.stdout.on('data',c=>stdout+=c);p.stderr.on('data',c=>stderr+=c);
    const done=new Promise<{status:number|null;stdout:string;stderr:string}>((resolve,reject)=>{
      p.on('error',reject);p.on('close',status=>{running.delete(p);resolve({status,stdout,stderr});});
    });
    children.push({process:p,done});return {p,done};
  };
  const hold=async(text:string)=>{
    const child=start('perl',['-e','use Fcntl ":flock";open(F,">>",$ARGV[0]) or die;flock(F,LOCK_EX);truncate(F,0);select((select(F),$|=1)[0]);print F "$ARGV[1]\\n";close STDOUT;while(<STDIN>){}',lock,text]);
    await new Promise<void>(resolve=>child.p.stdout.on('close',resolve));
    assert.equal(child.p.exitCode,null,'the lock holder is still running');return child;
  };
  const backup=()=>start('bash',[join(deploy,'scheduled-backup.sh'),process.execPath,join(s.dir,'server/var/garden'),'memoir'],
    {PATH:`${bin}:${process.env.PATH}`,MEMOIR_SERVER_LOCK:lock,TEST_CALLS:calls,TEST_LOCK_WAITING:waiting});
  try{
    const other=await hold('pid 1, scheduled backup of /var/lib/memoir/workshop since 2026-10-28T09:00:00Z');
    const refused=s.run({...s.base,instances:[{...s.instance('workshop'),feedback:true}]});
    assert.equal(refused.status,1);assert.match(refused.stderr,/deploy refused: another deploy or a scheduled backup is running on the server \(pid 1, scheduled backup of/);
    assert.deepEqual(refused.kinds,[],'nothing staged or stopped');
    const next=backup(),deadline=Date.now()+60_000;
    while(!existsSync(waiting)){
      assert.equal(next.p.exitCode,null,'the backup must wait rather than exit');
      assert.ok(Date.now()<deadline,'timed out waiting for the backup to enter flock');
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(next.p.exitCode,null);assert.ok(!existsSync(calls),'no backup or packing before the held lock is released');
    other.p.stdin.end();assert.equal((await other.done).status,0);
    const waited=await next.done;assert.equal(waited.status,0,waited.stderr);
    assert.equal(readFileSync(calls,'utf8').match(/^backup /gm)?.length,2,'it waited for the other backup, then backed up and packed');
    assert.match(readFileSync(lock,'utf8'),/scheduled backup of .*garden/);
    const deploying=await hold('pid 2, v0.3.1 (abcdef0) by admin since 2026-10-28T10:00:00Z, run 2-1-1');
    const skipped=await backup().done;assert.equal(skipped.status,0,skipped.stderr);
    assert.match(skipped.stdout,/skipped: a deploy holds the server lock \(pid 2, v0\.3\.1/);assert.doesNotMatch(skipped.stdout,/a deploy is running and takes its own backup/);
    assert.equal(readFileSync(calls,'utf8').match(/^backup /gm)?.length,2,'a skipped backup did no work');
    deploying.p.stdin.end();assert.equal((await deploying.done).status,0);
  }finally{
    // A child that has exited can still have descendants holding its pipes.
    // Keep its group until close, but never signal an already-reaped group.
    for(const p of running){if(p.pid)try{process.kill(-p.pid,'SIGKILL');}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e;}}
    await Promise.allSettled(children.map(c=>c.done));
  }
});

test('an instance whose reader listens elsewhere than its verify.port stops before verification; a release that does not say is unchecked',t=>{
  const s=server(t);
  const garden={...s.instance('garden'),agent:'memoir.garden.backup',backups:join(s.support,'garden-backups')};
  const wrong=s.run({...s.base,instances:[{...s.instance('workshop'),feedback:true,verify:{port:4344,accounts:[s.account('workshop')]}},garden]});
  assert.equal(wrong.status,1);
  assert.match(wrong.stderr,/deploy failed at workshop: its reader listens on 4339, not verify\.port 4344/);
  assert.ok(!wrong.kinds.includes('forward')&&!wrong.kinds.includes('verify'),'no account is checked through another instance\'s reader');
  assert.equal(wrong.seen.filter(l=>l.startsWith('server ')).length,1,'the next instance is not reached');
  rmSync(join(s.units,'memoir-workshop-memory.service.ports'));
  const unreported=s.run({...s.base,instances:[{...s.instance('workshop'),feedback:true}]});
  assert.equal(unreported.status,0,unreported.stderr);assert.match(unreported.stderr,/does not report its reader port; verify\.port 4339 is unchecked/);
});

test('a failed extraction stops staging before the staged release is replaced',t=>{
  const s=server(t),staged=join(s.dir,'server/releases',s.commit,'next');
  mkdirSync(staged,{recursive:true});writeFileSync(join(staged,'RELEASE'),'v0.0.0 stale');writeFileSync(join(staged,'kept'),'');
  writeFileSync(join(s.dir,'bin/tar'),'#!/bin/bash\nif [ -n "${TEST_TAR_FAIL-}" ]; then cat >/dev/null; echo "tar: fictional write error" >&2; exit 2; fi\nexec /usr/bin/tar "$@"\n',{mode:0o755});
  const config={...s.base,instances:[{...s.instance('workshop'),feedback:true}]};
  const failed=s.run(config,[],{TEST_TAR_FAIL:'1'});
  assert.equal(failed.status,1);assert.match(failed.stderr,/tar: fictional write error/);
  assert.match(failed.stderr,/deploy failed at workshop: server step failed with status 2/);
  assert.deepEqual(failed.kinds,[],'no server half runs from a partial tree');
  assert.equal(readFileSync(join(staged,'RELEASE'),'utf8'),'v0.0.0 stale');assert.ok(existsSync(join(staged,'kept')),'the staged release is untouched');
  const r=s.run(config);assert.equal(r.status,0,r.stderr);
  assert.equal(readFileSync(join(staged,'RELEASE'),'utf8'),s.commit,'a working extraction replaces it');assert.ok(!existsSync(join(staged,'kept')));
});

for(const target of ['instance','mcp-client'])test(`an interrupted deploy keeps the server lock and completes its ${target} step after closed pipes and hangup`,async t=>{
  const s=server(t),hang=join(s.dir,'hang'),lock=join(s.dir,'server.lock'),bin=join(s.dir,'bin');mkdirSync(hang);
  t.after(()=>{try{writeFileSync(join(hang,'go'),'');}catch{}});
  writeFileSync(join(bin,'runuser'),'#!/bin/bash\nprintf \'backup %s\\n\' "$*" >> "$TEST_CALLS"\n',{mode:0o755});
  const until=async(what:string,ok:()=>boolean)=>{const end=Date.now()+60_000;while(!ok()){assert.ok(Date.now()<end,`timed out waiting: ${what}`);await new Promise(r=>setTimeout(r,100));}};
  const free=()=>spawnSync('perl',['-e','use Fcntl ":flock";open(F,">>",$ARGV[0]) or die;exit(flock(F,LOCK_EX|LOCK_NB)?0:1)',lock]).status===0;
  const config={...s.base,instances:[{...s.instance('workshop'),feedback:true}],...(target==='mcp-client'?{mcpClient:{unit:'memoir-mcp-client.service',port:4341}}:{})};
  const interrupted=s.start(config,{TEST_HANG:target==='mcp-client'?'mcp-client':'workshop',TEST_HANG_DIR:hang,TEST_MCP_CLIENT:'updated'});
  const ended=new Promise(r=>interrupted.on('exit',r));
  await until('the server half to start',()=>existsSync(join(hang,'started')));
  // The Mac side dies mid-instance (a closed laptop, Ctrl-C): its whole process group ends at once.
  process.kill(-interrupted.pid!,'SIGKILL');
  // The stand-in SSH command runs on a separate session, but its output pipes
  // still point here. Close their readers as a lost SSH transport would.
  interrupted.stdout.destroy();interrupted.stderr.destroy();await ended;
  await until('the holder to see its deploy end',()=>/its deploy ended at/.test(readFileSync(lock,'utf8')));
  process.kill(Number(readFileSync(join(hang,'pid'),'utf8').trim()),'SIGHUP');
  const rerun=s.run(config);
  assert.equal(rerun.status,1);assert.deepEqual(rerun.kinds,[],'nothing staged or stopped beside the orphan');
  assert.match(rerun.stderr,/deploy refused: another deploy or a scheduled backup is running on the server \(pid \d+, .* run [^;]+; its deploy ended at \S+ while its server step still runs, which keeps this lock\)\. A deploy releases the lock once it and the server step it started have ended/);
  const backup=spawnSync('bash',[join(deploy,'scheduled-backup.sh'),process.execPath,join(s.dir,'server/var/workshop'),'memoir'],{encoding:'utf8',timeout:120_000,
    env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_SERVER_LOCK:lock,TEST_CALLS:join(s.dir,'backup-calls')}});
  assert.equal(backup.status,0,backup.stderr);assert.match(backup.stdout,/skipped: a deploy holds the server lock/);assert.ok(!existsSync(join(s.dir,'backup-calls')));
  assert.ok(!free(),'the lock is still held');
  // The orphan finishes; only then is the lock released, and a rerun goes through.
  writeFileSync(join(hang,'go'),'');
  await until('the lock to be released',free);
  const unit=target==='mcp-client'?'memoir-mcp-client.service':'memoir-workshop-memory.service';
  assert.equal(readFileSync(join(s.units,unit),'utf8').trim(),join(s.dir,'server/releases',s.commit,'next'),'the orphan completed its update');
  const records=s.records();assert.equal(records.length,target==='mcp-client'?2:1);
  for(const dir of records){
    assert.equal(statSync(dir).mode&0o777,0o700,'server records stay private');
    assert.equal(readFileSync(join(dir,'status'),'utf8').trim(),'0');
    assert.ok(JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),'a receipt survives the lost connection');
    assert.match(readFileSync(join(dir,'stderr.log'),'utf8'),/starting/,'post-interruption progress is retained');
  }
  const after=s.run(config);assert.equal(after.status,0,after.stderr);
});

test('a scheduled backup is skipped while a deploy\'s server step runs, even once that deploy\'s holder of the server lock is gone',async t=>{
  const s=server(t),lock=join(s.dir,'server.lock'),bin=join(s.dir,'bin'),calls=join(s.dir,'backup-calls');
  writeFileSync(join(bin,'runuser'),'#!/bin/bash\nprintf \'backup %s\\n\' "$*" >> "$TEST_CALLS"\n',{mode:0o755});
  writeFileSync(lock,'pid 2, v0.3.1 (abcdef0) by admin since 2026-10-28T10:00:00Z, run 2-1-1\n');
  const step=spawn('perl',['-e','use Fcntl ":flock";open(F,">>",$ARGV[0]) or die;flock(F,LOCK_EX);close STDOUT;sleep 60;',lock+'.step'],{stdio:['ignore','pipe','inherit']});
  t.after(()=>step.kill());
  await new Promise(r=>step.stdout.on('close',r));
  const backup=()=>spawnSync('bash',[join(deploy,'scheduled-backup.sh'),process.execPath,join(s.dir,'server/var/garden'),'memoir'],{encoding:'utf8',timeout:120_000,
    env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_SERVER_LOCK:lock,TEST_CALLS:calls}});
  const skipped=backup();assert.equal(skipped.status,0,skipped.stderr);
  assert.match(skipped.stdout,/skipped: a deploy's server step still runs \(sudo fuser -v .*server\.lock\.step lists it\)/);assert.ok(!existsSync(calls));
  step.kill();await new Promise(r=>step.on('exit',r));
  const ran=backup();assert.equal(ran.status,0,ran.stderr);assert.equal(readFileSync(calls,'utf8').match(/^backup /gm)?.length,2,'backed up and packed once the step ended');
});

test('the MCP client follows a deploy of every instance, once they all run the release, and an --instance run only with --mcp-client',t=>{
  const s=server(t),client=join(s.dir,'server/releases/mcp-client/next');
  const config={...s.base,instances:[{...s.instance('workshop'),feedback:true},{...s.instance('garden'),agent:'memoir.garden.backup',backups:join(s.support,'garden-backups'),verify:{port:4344,accounts:[s.account('garden')]}}],
    mcpClient:{unit:'memoir-mcp-client.service',port:4341}};
  const unchanged=s.run(config);
  assert.equal(unchanged.status,0,unchanged.stderr);
  assert.deepEqual(unchanged.kinds.slice(-4),['verify','mcp-client','prune','prune'],'after the last instance\'s verification, before pruning');
  assert.match(unchanged.seen.find(l=>l.startsWith('mcp-client '))!,new RegExp(`^mcp-client ${s.commit} .*/server/releases ${process.execPath.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')} memoir-mcp-client\\.service 4341$`));
  assert.ok(unchanged.seen.at(-1)!.includes(` keeps ${client} `),`the server keeps the MCP client's release: ${unchanged.seen.at(-1)}`);
  assert.match(unchanged.stderr,new RegExp(`garden: ${s.commit} \\(reader active\\)\\n  MCP client: v0\\.3\\.9 9{40} \\(active\\)`));
  const one=s.run(config,['--instance','garden']);
  assert.equal(one.status,0,one.stderr);assert.ok(!one.kinds.includes('mcp-client'));assert.match(one.stderr,/MCP client left as it is: --instance without --mcp-client/);
  const asked=s.run(config,['--instance','garden','--mcp-client'],{TEST_MCP_CLIENT:'updated'});
  assert.equal(asked.status,0,asked.stderr);assert.deepEqual(asked.kinds.filter(k=>k==='server'||k==='mcp-client'),['server','mcp-client']);
  assert.ok(asked.seen.at(-1)!.includes(` keeps ${client} `),'the release the MCP client ran before stays for its rollback');
  assert.match(asked.stderr,new RegExp(`  MCP client: ${s.commit} \\(active\\)`));
  const alone=s.run(config,['--mcp-client']);assert.equal(alone.status,1);assert.match(alone.stderr,/--mcp-client goes with --instance/);assert.deepEqual(alone.seen,[]);
  const failed=s.run(config,[],{TEST_MCP_CLIENT:'fail'});
  assert.equal(failed.status,1);assert.match(failed.stderr,/fictional MCP client failure\n/);
  assert.match(failed.stderr,/deploy failed at MCP client: MCP client step failed with status 1/);
  assert.ok(!failed.kinds.includes('prune'),'nothing is pruned');
  assert.deepEqual(s.log().slice(-2).map(l=>l.instance),['workshop','garden'],'both instances were deployed and logged before the MCP client');
  const none=s.run({...config,mcpClient:undefined},['--instance','garden','--mcp-client']);assert.equal(none.status,1);assert.match(none.stderr,/the deploy configuration has no "mcpClient"/);
  // A stale or misspelled top-level key refuses before anything is fetched, staged or stopped.
  const {mcpClient,...rest}=config,stale=s.run({...rest,gateway:mcpClient});
  assert.equal(stale.status,1);assert.deepEqual(stale.seen,[]);
  assert.match(stale.stderr,/unknown top-level key 'gateway'; the known keys are ssh, server, instances, mcpClient, local/);
});
