import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

const root=fileURLToPath(new URL('../',import.meta.url));
const quote=(value:string)=>"'"+value.replaceAll("'","'\\''")+"'";
const executable=(name:string)=>{const r=spawnSync('which',[name],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const retained=(r:ReturnType<typeof spawnSync>)=>JSON.stringify({status:r.status,signal:r.signal,stdout:String(r.stdout),stderr:String(r.stderr)});
function directory(t:any,prefix:string){
  // An explicit external root survives both this hook and the suite's TMPDIR
  // cleanup. Default runs still remove their fictional fixtures.
  const evidence=process.env.MEMOIR_STREAM_EVIDENCE_DIR;
  const dir=mkdtempSync(join(realpathSync(evidence||tmpdir()),prefix));
  if(evidence)t.diagnostic(`retained stream fixture: ${dir}`);
  else t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
// This exact block runs in the generated producer and the lost-notification
// regression. The real completion marker is authoritative, not fs.watch events.
const extractorWait=`
await new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>{timeoutSnapshot();clearTimeout(poll);reject(Error('extractor did not finish'));},60000);
 let checks=0,poll;
 const check=()=>{const present=fs.existsSync(env.TEST_TAR_FINISHED);if(++checks===1||present)trace('check',{present,checks,marker:present?marker():null});if(present){clearTimeout(timer);clearTimeout(poll);resolve();}else poll=setTimeout(check,20);};
 check();
 trace('marker-wait-started',{marker:marker()});
});
`;

test('controlled extractor wait observes a later real marker without notification and retains its deadline',async t=>{
  const dir=directory(t,'memoir-stream-wait-'),path=join(dir,'tar-finished'),checks:boolean[]=[];let watches=0,snapshots=0,probes=0;
  t.mock.timers.enable({apis:['setTimeout']});
  const wait=()=>runInNewContext(`(async()=>{${extractorWait}})()`,{
    fs:{existsSync:(p:string)=>{probes++;return existsSync(p);},watch:()=>{watches++;return {close(){}};}},env:{TEST_TAR_FINISHED:path},
    trace:(phase:string,value:{present:boolean})=>{if(phase==='check')checks.push(value.present);},marker:()=>existsSync(path)?readFileSync(path,'utf8'):null,
    timeoutSnapshot:()=>{snapshots++;},setTimeout,clearTimeout
  }) as Promise<void>;
  const completed=wait();assert.deepEqual(checks,[false]);writeFileSync(path,'0');t.mock.timers.tick(20);await completed;
  assert.deepEqual(checks,[false,true]);assert.equal(watches,0);const afterSuccess=probes;t.mock.timers.tick(60000);
  assert.equal(probes,afterSuccess,'completed wait cleared its pending poll');assert.equal(snapshots,0,'completed wait cleared its deadline');
  rmSync(path);const absent=assert.rejects(wait(),/extractor did not finish/);t.mock.timers.tick(59999);assert.equal(snapshots,0);
  t.mock.timers.tick(1);await absent;assert.equal(snapshots,1,'missing marker retains the original 60-second deadline and pre-unwind snapshot');
  const afterTimeout=probes;t.mock.timers.tick(60000);assert.equal(probes,afterTimeout,'expired wait cleared its pending poll');assert.equal(snapshots,1);
});

// Keep the real archive and extractor under test. BSD tar can exit before the
// trailer arrives, so wait for its exit marker to make that case deterministic.
// GNU tar drains piped input before exiting, so its producer must finish first.
function guide(t:any){
  const dir=directory(t,'memoir-stream-guide-'),repo=join(dir,'repo'),bin=join(dir,'bin');
  for(const path of [join(repo,'deploy'),join(repo,'src'),bin])mkdirSync(path,{recursive:true});
  const gitPath=executable('git'),tarPath=executable('tar');
  const tarVersion=spawnSync(tarPath,['--version'],{encoding:'utf8'});
  const waitForEarlyExit=tarVersion.status===0&&tarVersion.stdout.startsWith('bsdtar ');
  const git=(...args:string[])=>{const r=spawnSync(gitPath,['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  git('init','-q');git('config','user.name','Fictional stream');git('config','user.email','stream@example.invalid');
  writeFileSync(join(repo,'package.json'),JSON.stringify({name:'fictional-stream',version:'0.0.0',type:'module'}));
  copyFileSync(join(root,'src/release.ts'),join(repo,'src/release.ts'));
  copyFileSync(join(root,'deploy/release-archive.sh'),join(repo,'deploy/release-archive.sh'));
  git('add','.');git('commit','-qm','finite stream');const commit=git('rev-parse','HEAD');git('tag','v9.8.7');
  const origin=join(dir,'origin.git');assert.equal(spawnSync(gitPath,['clone','-q','--bare',repo,origin]).status,0);git('remote','add','origin',origin);
  const second=join(dir,'second');mkdirSync(second);writeFileSync(join(second,'second-archive-sentinel'),'must not be extracted');
  const secondTar=join(dir,'second.tar');assert.equal(spawnSync(tarPath,['-cf',secondTar,'-C',second,'second-archive-sentinel']).status,0);
  const producer=join(bin,'archive-producer.cjs');
  writeFileSync(producer,`
const fs=require('node:fs'),cp=require('node:child_process');
const args=process.argv.slice(2),env=process.env;
if(!args.includes('archive')){const r=cp.spawnSync(${JSON.stringify(gitPath)},args,{stdio:'inherit'});process.exit(r.status??1);}
// Keep diagnostic files outside the scenario's marker and extraction state.
// Logging must not supply the completion condition being investigated.
const trace=(phase,detail={})=>{try{if(env.TEST_STREAM_TRACE)fs.appendFileSync(env.TEST_STREAM_TRACE,JSON.stringify({at:Date.now(),pid:process.pid,phase,...detail})+'\\n');}catch{}};
const marker=()=>{try{return env.TEST_STREAM_TRACE&&fs.existsSync(env.TEST_TAR_FINISHED)?fs.readFileSync(env.TEST_TAR_FINISHED,'utf8'):null;}catch(error){return {error:error.message};}};
const timeoutSnapshot=()=>{
 if(!env.TEST_STREAM_TRACE)return;
 try{
 trace('timeout-observed',{marker:marker()});
 const wrapper=fs.existsSync(env.TEST_TAR_STARTED)?JSON.parse(fs.readFileSync(env.TEST_TAR_STARTED,'utf8')):null;
 const ps=cp.spawnSync('ps',['-axo','pid=,ppid=,stat=,comm='],{encoding:'utf8',timeout:1000});
 const rows=(ps.stdout||'').trim().split('\\n').map(line=>{const m=line.trim().match(/^(\\d+)\\s+(\\d+)\\s+(\\S+)\\s+(.*)$/);return m?{pid:Number(m[1]),ppid:Number(m[2]),state:m[3],executable:m[4]}:null;}).filter(Boolean);
 const family=new Set([process.pid,process.ppid,...(wrapper?[wrapper.pid,wrapper.ppid]:[])]);
 for(let old=-1;old!==family.size;){old=family.size;for(const row of rows)if(family.has(row.ppid))family.add(row.pid);}
 trace('timeout',{marker:marker(),wrapper,processes:rows.filter(row=>family.has(row.pid)),psStatus:ps.status,psError:ps.error?.message});
 }catch(error){trace('snapshot-error',{error:error.message});}
};
const r=cp.spawnSync(${JSON.stringify(gitPath)},args,{maxBuffer:16*1024*1024});
if(r.status!==0){process.stderr.write(r.stderr);process.exit(r.status??1);}
try{if(env.TEST_STREAM_TRACE)fs.writeFileSync(env.TEST_NATIVE_ARCHIVE,r.stdout);}catch{}
const archive=r.stdout;
const tail=Buffer.concat([Buffer.alloc(1024*1024),fs.readFileSync(${JSON.stringify(secondTar)})]);
const write=buffer=>new Promise((resolve,reject)=>process.stdout.write(buffer,error=>error?reject(error):resolve()));
process.stdout.on('error',()=>{});
(async()=>{
 trace('first-write',{bytes:archive.length,nativeBytes:archive.length,tailBytes:tail.length,ppid:process.ppid});
 await write(archive);
 trace('first-written');
 if(${JSON.stringify(waitForEarlyExit)}){
  ${extractorWait}
  trace('extractor-observed',{marker:marker()});
 }
 for(let offset=0;offset<tail.length;offset+=8192)await write(tail.subarray(offset,offset+8192));
 fs.writeFileSync(env.TEST_PRODUCER_FINISHED,'complete');process.exit(Number(env.TEST_PRODUCER_STATUS||0));
})().catch(error=>{process.stderr.write('controlled archive producer: '+error.message+'\\n');process.exit(23);});
`);
  writeFileSync(join(bin,'git'),`#!/bin/bash\nexec ${quote(process.execPath)} ${quote(producer)} "$@"\n`,{mode:0o755});
  writeFileSync(join(bin,'tar'),`#!${process.execPath}
const fs=require('node:fs'),cp=require('node:child_process');
const args=process.argv.slice(2);if(process.env.TEST_BAD_EXTRACTION)args[args.indexOf('-C')+1]=process.env.TEST_BAD_EXTRACTION;
try{if(process.env.TEST_STREAM_TRACE)fs.writeFileSync(process.env.TEST_TAR_STARTED,JSON.stringify({at:Date.now(),pid:process.pid,ppid:process.ppid}));}catch{}
const r=cp.spawnSync(${JSON.stringify(tarPath)},args,{stdio:'inherit'});
try{if(process.env.TEST_STREAM_TRACE)fs.writeFileSync(process.env.TEST_TAR_EXIT,JSON.stringify({at:Date.now(),pid:r.pid,status:r.status,signal:r.signal,error:r.error?.message}));}catch{}
fs.closeSync(0);fs.writeFileSync(process.env.TEST_TAR_FINISHED,String(r.status));process.exit(r.status??1);
`,{mode:0o755});
  writeFileSync(join(bin,'npm'),`#!/bin/bash\nprintf 'npm\\n' >> "$TEST_NPM_CALLS"\n`,{mode:0o755});
  const literal=readFileSync(join(root,'docs/release-install.md'),'utf8').match(/```bash\n([\s\S]*?)\n```/)![1];
  const run=(name:string,extra:Record<string,string>={})=>{
    const scenario=join(dir,name),releases=join(scenario,'releases');mkdirSync(releases,{recursive:true});
    const badDestination=join(scenario,'not-a-directory');if(extra.TEST_BAD_EXTRACTION)writeFileSync(badDestination,'fictional file');
    const script=literal.replace('REPO=/absolute/source/memoir',`REPO=${quote(repo)}`)
      .replace('TAG=vMAJOR.MINOR.PATCH','TAG=v9.8.7').replace('EXPECTED_COMMIT=FULL_40_CHARACTER_REVIEWED_COMMIT',`EXPECTED_COMMIT=${commit}`)
      .replace('RELEASE_PARENT=/absolute/memoir-releases',`RELEASE_PARENT=${quote(releases)}`);
    const env={...process.env,PATH:bin+':'+process.env.PATH,TEST_TAR_FINISHED:join(scenario,'tar-finished'),TEST_PRODUCER_FINISHED:join(scenario,'producer-finished'),TEST_NPM_CALLS:join(scenario,'npm-calls'),...extra,TEST_BAD_EXTRACTION:extra.TEST_BAD_EXTRACTION?badDestination:''};
    if(process.env.MEMOIR_STREAM_EVIDENCE_DIR){
      Object.assign(env,{TEST_STREAM_TRACE:join(dir,`${name}-trace.jsonl`),TEST_TAR_STARTED:join(dir,`${name}-tar-start.json`),TEST_TAR_EXIT:join(dir,`${name}-tar-exit.json`),TEST_NATIVE_ARCHIVE:join(dir,`${name}-native.tar`)});
      writeFileSync(join(dir,`${name}-script.sh`),script);
    }
    const result=spawnSync('/bin/bash',['-c',script],{encoding:'utf8',timeout:120_000,env});
    if(process.env.MEMOIR_STREAM_EVIDENCE_DIR)writeFileSync(join(dir,`${name}-result.json`),retained(result));
    return {result,scenario,released:join(releases,`v9.8.7-${commit}`),env};
  };
  return {run,commit};
}

test('literal guide consumes finite archive trailers without interpreting a second archive',t=>{
  const f=guide(t),r=f.run('success');assert.equal(r.result.status,0,retained(r.result));
  assert.equal(readFileSync(r.env.TEST_TAR_FINISHED,'utf8'),'0');assert.equal(readFileSync(r.env.TEST_PRODUCER_FINISHED,'utf8'),'complete');
  assert.equal(readFileSync(r.env.TEST_NPM_CALLS,'utf8'),'npm\n');
  assert.equal(existsSync(join(r.released,'second-archive-sentinel')),false,'drain does not change tar interpretation to concatenated archives');
  assert.equal(readFileSync(join(r.released,'next/RELEASE'),'utf8'),`v9.8.7 ${f.commit}`);
  assert.match(r.result.stdout,new RegExp(`"release":"${f.commit}"`));
});
test('literal guide preserves a producer failure after valid extraction and does not continue installation',t=>{
  const f=guide(t),r=f.run('producer-failure',{TEST_PRODUCER_STATUS:'7'});
  assert.equal(r.result.status,7,retained(r.result));assert.equal(readFileSync(r.env.TEST_TAR_FINISHED,'utf8'),'0');
  assert.equal(readFileSync(r.env.TEST_PRODUCER_FINISHED,'utf8'),'complete');assert.equal(existsSync(r.env.TEST_NPM_CALLS),false);
});
test('literal guide preserves genuine extraction failure while accepting the finite remaining input',t=>{
  const f=guide(t),r=f.run('extract-failure',{TEST_BAD_EXTRACTION:'1'}),tarStatus=Number(readFileSync(r.env.TEST_TAR_FINISHED,'utf8'));
  assert.notEqual(tarStatus,0);assert.equal(r.result.status,tarStatus,retained(r.result));
  assert.equal(readFileSync(r.env.TEST_PRODUCER_FINISHED,'utf8'),'complete');assert.equal(existsSync(r.env.TEST_NPM_CALLS),false);
});

function notice(t:any){
  const dir=directory(t,'memoir-stream-notice-'),bin=join(dir,'bin'),instance=join(dir,'instance'),releases=join(dir,'releases'),release=join(releases,'next');
  for(const path of [bin,instance,release])mkdirSync(path,{recursive:true});
  const calls=join(dir,'calls'),runtime=join(bin,'runtime'),realCat=executable('cat'),adminStatus=join(dir,'admin-status');
  writeFileSync(runtime,`#!/bin/bash\nprintf 'notice\\n' >> ${quote(calls)}\nprintf '%s\\0' "$@" > ${quote(join(dir,'arguments'))}\necho '{"fictional":"notice"}'\nread -r status < ${quote(adminStatus)}\nexit "$status"\n`,{mode:0o755});
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\n[ "$1" = -u ] && shift 2\nexec "$@"\n',{mode:0o755});
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\necho ${quote(release)}\n`,{mode:0o755});
  // Only the original heredoc generator gets a large, finite late trailer.
  // Other cat calls, including the remote drain, keep ordinary stream behavior.
  writeFileSync(join(bin,'cat'),`#!${process.execPath}
const fs=require('node:fs'),cp=require('node:child_process');
if(process.argv.length>2){const r=cp.spawnSync(${JSON.stringify(realCat)},process.argv.slice(2),{stdio:'inherit'});process.exit(r.status??1);}
const chunks=[];process.stdin.on('data',chunk=>chunks.push(chunk));process.stdin.on('end',()=>{
 const body=Buffer.concat(chunks),generator=body.includes(Buffer.from('runtime=$1 instance=$2'));
 const input=generator?Buffer.concat([body,Buffer.from('# finite unused status trailer\\n'.repeat(65536))]):body;
 process.stdout.on('error',()=>{});
 const write=buffer=>new Promise((resolve,reject)=>process.stdout.write(buffer,error=>error?reject(error):resolve()));
 (async()=>{for(let offset=0;offset<input.length;offset+=8192)await write(input.subarray(offset,offset+8192));
   if(generator){fs.writeFileSync(process.env.TEST_SCRIPT_FINISHED,'complete');process.exit(Number(process.env.TEST_PRODUCER_STATUS||0));}
 })().catch(error=>{process.stderr.write('controlled script producer: '+error.message+'\\n');process.exit(23);});
});
`,{mode:0o755});
  const config=join(dir,'deploy.json'),message=join(dir,'notice.txt');writeFileSync(message,'Fictional release notice.\n');
  writeFileSync(config,JSON.stringify({ssh:['bash','-c'],server:{releases,runtime,instance,user:'memoir',reader:'reader.service',processor:'process.service'}}));
  const env={...process.env,PATH:bin+':'+process.env.PATH,MEMOIR_DEPLOY_CONFIG:config,TEST_SCRIPT_FINISHED:join(dir,'script-finished')};
  const run=(extra:Record<string,string>={})=>{writeFileSync(adminStatus,(extra.TEST_ADMIN_STATUS??'0')+'\n');return spawnSync('/bin/bash',[join(root,'deploy/memoir-server.sh'),'notice','fictional-key',message,'--dry-run'],{encoding:'utf8',timeout:120_000,env:{...env,...extra}});};
  return {run,calls,dir,runtime,release,instance,env};
}
test('actual notice consumes unused finite script once and preserves its exact command',t=>{
  const f=notice(t),r=f.run();assert.equal(r.status,0,retained(r));
  assert.equal(readFileSync(f.calls,'utf8'),'notice\n');assert.deepEqual(JSON.parse(r.stdout),{fictional:'notice'});
  assert.equal(readFileSync(f.env.TEST_SCRIPT_FINISHED,'utf8'),'complete');
  assert.deepEqual(readFileSync(join(f.dir,'arguments'),'utf8').split('\0').slice(0,-1),['--no-warnings',join(f.release,'src/local-admin.ts'),'notice',f.instance,'fictional-key','--text','Fictional release notice.','--dry-run']);
});
test('actual notice refuses producer failure before any remote effect without retrying it',t=>{
  const f=notice(t),r=f.run({TEST_PRODUCER_STATUS:'7'});assert.equal(r.status,7,retained(r));
  assert.equal(existsSync(f.calls),false);assert.equal(readFileSync(f.env.TEST_SCRIPT_FINISHED,'utf8'),'complete');
});
test('actual notice retains remote administration failure without retrying the command',t=>{
  const f=notice(t),r=f.run({TEST_ADMIN_STATUS:'19'});assert.equal(r.status,19,retained(r));assert.equal(readFileSync(f.calls,'utf8'),'notice\n');
});
