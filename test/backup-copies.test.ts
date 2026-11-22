import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../deploy/memoir-backup.sh',import.meta.url));
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');

// A fictional server reached through `bash -c`, with sudo as a pass-through,
// and copies that are only names: the rotation never reads them.
function copies(t:any){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir copies-')),server=join(dir,"fictional server's instance"),bin=join(dir,'bin'),local=join(dir,'Application Support','copies');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(server,'backups'),{recursive:true});mkdirSync(bin);mkdirSync(local,{recursive:true});
  writeFileSync(join(bin,'sudo'),'#!/bin/bash\nexec "$@"\n',{mode:0o755});
  const config=join(dir,'deploy.json');
  writeFileSync(config,JSON.stringify({ssh:['bash','-c'],server:{instance:server},local:{releases:join(dir,'releases'),node:process.execPath,backups:local}}));
  const run=(...args:string[])=>spawnSync('bash',[script,...args],{encoding:'utf8',timeout:120_000,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPLOY_CONFIG:config}});
  const serverBackup=(name:string,text:string)=>{writeFileSync(join(server,'backups',name),text);writeFileSync(join(server,'backups',name+'.sha256'),`${sha(text)}  ${name}\n`);};
  const copy=(name:string,hold?:string)=>{writeFileSync(join(local,name+'.zst'),'');writeFileSync(join(local,name+'.sha256'),'');if(hold)writeFileSync(join(local,name+'.hold'),hold+'\n');};
  const kept=()=>readdirSync(local).filter(f=>!f.endsWith('.sha256')).sort();
  return {server,local,run,serverBackup,copy,kept};
}
const at=(day:string,hour:string)=>`2026-03-${day}T${hour}-00-00-000Z.sqlite`;

test('a pull keeps the newest three copies, the newest of each of the seven days before, and held copies until their date',{skip:spawnSync('zstd',['--version']).status!==0&&'needs zstd'},t=>{
  const c=copies(t);
  c.serverBackup(at('20','09'),'fictional newest backup');
  for(const hour of ['08','07','06'])c.copy(at('20',hour));
  c.copy(at('19','20'));c.copy(at('19','10'));
  c.copy(at('15','10'),'2000-01-01 an ended hold on a copy the rotation keeps anyway');
  c.copy(at('13','10'));c.copy(at('12','10'));
  c.copy(at('01','10'),'2999-12-31 before a fictional compaction');
  c.copy(at('02','10'),'2000-01-01 before an earlier fictional operation');
  c.copy('earlier-instance.sqlite','2000-01-01 an ended hold on a copied server file');
  c.copy('older-instance.sqlite','2999-12-31 the last copy of a fictional history');
  c.copy('unreadable-hold.sqlite','someday');
  const r=c.run('pull');assert.equal(r.status,0,r.stderr);
  assert.match(r.stderr,/copied 2026-03-20T09/);
  assert.deepEqual(c.kept(),[
    `${at('01','10')}.hold`,`${at('01','10')}.zst`,
    `${at('13','10')}.zst`,`${at('15','10')}.zst`,`${at('19','20')}.zst`,
    `${at('20','07')}.zst`,`${at('20','08')}.zst`,`${at('20','09')}.zst`,
    'older-instance.sqlite.hold','older-instance.sqlite.zst','unreadable-hold.sqlite.hold','unreadable-hold.sqlite.zst'].sort(),
    'gone: the fourth copy of the newest day, an older copy of a day, the eighth day before, ended holds and what they alone kept');
  assert.equal(existsSync(join(c.local,`${at('20','06')}.sha256`)),false,'a removed copy takes its checksum along');
  assert.match(r.stderr,/hold on earlier-instance\.sqlite ended \(2000-01-01\)/);assert.match(r.stderr,/kept unreadable-hold\.sqlite\.hold: it names no date/);
  // Nothing new on the server: the rotation still runs, so holds end on time.
  writeFileSync(join(c.local,`${at('01','10')}.hold`),'2000-01-02 ended since\n');
  const again=c.run('pull');assert.equal(again.status,0,again.stderr);assert.match(again.stderr,/already copied/);
  assert.equal(existsSync(join(c.local,`${at('01','10')}.zst`)),false);
  assert.match(c.run('list').stdout,/held: older-instance\.sqlite until 2999-12-31 the last copy of a fictional history/);
});

test('hold marks a copy, pulling a named server backup first; fetch-hold copies any server file with its checksum',{skip:spawnSync('zstd',['--version']).status!==0&&'needs zstd'},t=>{
  const c=copies(t),name=at('10','09');
  c.serverBackup(name,'fictional pre-operation backup');
  for(const [args,refusal] of [
    [['hold','missing.sqlite','2999-12-31','fictional'],/no copy named missing\.sqlite here/],
    [['hold',name,'2999-02-30','fictional'],/UNTIL must be a date/],
    [['hold',name,'2000-01-01','fictional'],/2000-01-01 has passed/],
    [['hold',name,'2999-12-31',''],/PURPOSE must be one non-empty line/],
    [['hold',name,'2999-12-31'],/usage/]] as [string[],RegExp][]){
    const r=c.run(...args);assert.notEqual(r.status,0);assert.match(r.stderr,refusal);
  }
  assert.deepEqual(readdirSync(c.local),[],'a refused hold copies nothing');
  const held=c.run('hold',name,'2999-12-31','before a fictional live compaction');assert.equal(held.status,0,held.stderr);
  assert.equal(readFileSync(join(c.local,name+'.hold'),'utf8'),'2999-12-31 before a fictional live compaction\n');
  assert.equal(spawnSync('zstd',['-dqc',join(c.local,name+'.zst')],{encoding:'utf8'}).stdout,'fictional pre-operation backup');
  // A newer pull keeps the held copy although the rotation would drop it.
  for(const hour of ['11','12','13','14'])c.serverBackup(at('20',hour),`fictional ${hour}`);
  for(const hour of ['11','12','13','14']){const r=c.run('pull',at('20',hour));assert.equal(r.status,0,r.stderr);}
  assert.ok(existsSync(join(c.local,name+'.zst')));assert.equal(existsSync(join(c.local,`${at('20','11')}.zst`)),false);

  const old=join(c.server,'pre-0.2');mkdirSync(old);writeFileSync(join(old,'instance.sqlite'),'fictional 0.1 database');
  const fetched=c.run('fetch-hold',join(old,'instance.sqlite'),'pre-0.2-instance.sqlite','2999-12-31','the 0.1 history 0.2 dropped');
  assert.equal(fetched.status,0,fetched.stderr);
  assert.equal(spawnSync('zstd',['-dqc',join(c.local,'pre-0.2-instance.sqlite.zst')],{encoding:'utf8'}).stdout,'fictional 0.1 database');
  assert.equal(readFileSync(join(c.local,'pre-0.2-instance.sqlite.sha256'),'utf8'),`${sha('fictional 0.1 database')}  pre-0.2-instance.sqlite\n`);
  assert.equal(readFileSync(join(c.local,'pre-0.2-instance.sqlite.hold'),'utf8'),'2999-12-31 the 0.1 history 0.2 dropped\n');
  writeFileSync(join(old,'other.sqlite'),'fictional');writeFileSync(join(old,'other.sqlite-wal'),'uncheckpointed commits');
  for(const [args,refusal] of [
    [['fetch-hold',join(old,'instance.sqlite'),'pre-0.2-instance.sqlite','2999-12-31','again'],/already here/],
    [['fetch-hold',join(old,'instance.sqlite'),name,'2999-12-31','fictional'],/plain file name other than a routine backup's/],
    [['fetch-hold',join(old,'instance.sqlite'),'../escape','2999-12-31','fictional'],/plain file name/],
    [['fetch-hold',join(old,'other.sqlite'),'other.sqlite','2999-12-31','fictional'],/other\.sqlite-wal is not empty/],
    [['fetch-hold',join(old,'missing.sqlite'),'missing.sqlite','2999-12-31','fictional'],/cannot read/]] as [string[],RegExp][]){
    const r=c.run(...args);assert.notEqual(r.status,0);assert.match(r.stderr,refusal);
  }
  assert.equal(existsSync(join(c.local,'other.sqlite.zst')),false);assert.equal(existsSync(join(c.local,'missing.sqlite.zst')),false);
});
