import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const root=fileURLToPath(new URL('../',import.meta.url));
const oldCommit='a'.repeat(40),newCommit='b'.repeat(40);
const oldName='2026-10-27T01-00-00-000Z.sqlite',newName='2026-10-27T02-00-00-000Z.sqlite';
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'";
function run(command:string,args:string[],options:object={}){
  return spawnSync(command,args,{encoding:'utf8',timeout:120_000,...options});
}
function section(text:string,start:string,end?:string){
  const from=text.indexOf(start),to=end?text.indexOf(end,from):text.length;
  assert.ok(from>=0&&to>from,`production script section ${start}`);return text.slice(from,to);
}

test('legacy raw backup scripts select the exact prior package and retain strict read-only validation',
  {skip:spawnSync('zstd',['--version']).status!==0&&'needs zstd'},async t=>{
  const retained=process.env.MEMOIR_BACKUP_RELEASE_EVIDENCE_DIR;
  const dir=mkdtempSync(join(realpathSync(retained??tmpdir()),'memoir backup release-'));
  if(retained)console.error('Retained fictional backup release fixture: '+dir);
  else t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const releases=join(dir,'cached releases'),old=join(releases,oldCommit,'next'),caller=join(dir,'caller');
  const copies=join(dir,'copies'),scratch=join(dir,'scratch'),bin=join(dir,'bin');
  for(const p of [old,caller,copies,scratch,bin])mkdirSync(p,{recursive:true});
  for(const code of [old,caller]){
    for(const part of ['src','instructions','deploy'])cpSync(join(root,part),join(code,part),{recursive:true});
    copyFileSync(join(root,'package.json'),join(code,'package.json'));
    symlinkSync(join(root,'node_modules'),join(code,'node_modules'));
  }
  // Two real schemas/checkers: the fictional predecessor lacks one derived
  // index. Each package's generic Store creates synthetic raw format data;
  // no Engine, historical custody or installed/native rollout is claimed. Both
  // use the actual strict backup validator; its expected schema is not mocked.
  const store=join(old,'src/store-schema.ts'),storeText=readFileSync(store,'utf8');
  const index="      CREATE INDEX IF NOT EXISTS records_feedback_delivery ON records(kind) WHERE kind='feedback-delivery';\n";
  assert.ok(storeText.includes(index));writeFileSync(store,storeText.replace(index,''));
  writeFileSync(join(old,'RELEASE'),`v0.2.76 ${oldCommit}\n`);
  writeFileSync(join(caller,'RELEASE'),`v0.3.0 ${newCommit}\n`);
  const database=join(dir,'pre-update.sqlite');
  const seed=run(process.execPath,['--input-type=module','-e',
    `import {Store,row} from './src/store.ts';const s=new Store(process.argv[1]);s.put(row('note','synthetic-raw-note','fictional',{body:'Fictional raw backup content. '.repeat(200)}));s.close();`,database],{cwd:old});
  assert.equal(seed.status,0,seed.stderr);
  function compress(db:string,name:string){
    const path=join(copies,name+'.zst');
    const r=run('zstd',['-q','-f','-o',path,db]);assert.equal(r.status,0,r.stderr);
    writeFileSync(join(copies,name+'.sha256'),`${digest(readFileSync(db))}  ${name}\n`);return path;
  }
  const copy=compress(database,oldName),before=digest(readFileSync(database)),compressedBefore=digest(readFileSync(copy));
  // A newer unrelated copy must not distract deployment from the named one.
  writeFileSync(join(copies,newName+'.zst'),'unrelated invalid compressed copy');
  writeFileSync(join(copies,newName+'.sha256'),'0'.repeat(64));
  // Local history is deliberately stale and points at the candidate.
  writeFileSync(join(dir,'deploy-log.jsonl'),JSON.stringify({commit:newCommit})+'\n');
  const config=join(dir,'deploy.json');
  writeFileSync(config,JSON.stringify({ssh:['/usr/bin/false'],server:{instance:'/fictional/instance'},local:{releases,backups:copies,node:process.execPath}}));
  const env={...process.env,PATH:bin+':'+process.env.PATH,MEMOIR_DEPLOY_CONFIG:config,TMPDIR:scratch};
  const check=(...args:string[])=>run('bash',[join(caller,'deploy/memoir-backup.sh'),'check',...args],{env});
  const clean=()=>assert.deepEqual(readdirSync(scratch),[],'restore scratch removed after success or refusal');

  await t.test('the same old database fails the new schema and passes only the explicitly selected old checker',()=>{
    const wrong=check(copy);assert.equal(wrong.status,1);assert.match(wrong.stderr,/backup_schema/);clean();
    const right=check(copy,'--release',oldCommit);assert.equal(right.status,0,right.stderr);
    assert.match(right.stderr,/checksum, schema, integrity and foreign keys ok/);clean();
    assert.equal(digest(readFileSync(database)),before);assert.equal(digest(readFileSync(copy)),compressedBefore);
  });

  // Run the production server identity/receipt blocks against a fake systemctl.
  // Do not execute service stops, /etc writes, pruning, or any real SSH command.
  const serverText=readFileSync(join(caller,'deploy/server-deploy.sh'),'utf8');
  const capture=section(serverText,'# memoir-deploy.sh holds the server deploy lock','# Dependencies are shared');
  const receipt=section(serverText,'"$runtime" --input-type=module - "$update" "$pre_update_release" "$reader_ports"');
  writeFileSync(join(bin,'systemctl'),'#!/bin/bash\n[ "$*" = "show -p WorkingDirectory --value reader.service" ] || exit 72\nprintf "%s\\n" "$TEST_PRIOR_DIRECTORY"\n',{mode:0o755});
  const update={backup:{file:'/fictional/instance/backups/'+oldName},oldRelease:'teaching-fingerprint-not-a-commit'};
  function serverReceipt(directory=old){
    const r=run('bash',['-c',`set -euo pipefail\nruntime=${quote(process.execPath)}\nnext=${quote(caller)}\nreader=reader.service\nstep(){ :; }\n${capture}\nupdate=${quote(JSON.stringify(update))}\nreader_ports='[4339]'\n${receipt}`],
      {env:{...env,TEST_PRIOR_DIRECTORY:directory}});
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  }
  const received=serverReceipt();
  assert.deepEqual(received.preUpdateRelease,{workingDirectory:old,commit:oldCommit,error:null});
  assert.equal(received.oldRelease,update.oldRelease,'the teaching identity is not rewritten or used as a commit');
  assert.deepEqual(received.readerPorts,[4339],'the reader\'s ports reach the deploy for its verify.port check');

  // Execute the actual post-start deploy block. pull is real but the named copy
  // is already local, and the false SSH command catches accidental remote use.
  const deployText=readFileSync(join(caller,'deploy/memoir-deploy.sh'),'utf8');
  const postStart=section(deployText,'# Off-server copy of that backup','# 4. Refresh');
  const driver=join(caller,'deploy/test-post-start.sh'),receiptDir=join(dir,'receipt');mkdirSync(receiptDir);
  writeFileSync(driver,`#!/bin/bash\nset -euo pipefail\nconfig=${quote(config)}\nlrel=${quote(releases)}\ndir=${quote(receiptDir)}\nname=instance update="$dir/server-update-instance.json"\nstep(){ :; }\n. ${quote(join(caller,'deploy/instances.sh'))}\n${postStart}\nprintf 'deployment continued\\n'\n`);
  function deploy(value:any){
    writeFileSync(join(receiptDir,'server-update-instance.json'),JSON.stringify(value));
    return run('bash',[driver],{env});
  }
  await t.test('server receipt overrides stale local history and checks the exact named copy despite a newer local file',()=>{
    const result=deploy(received);assert.equal(result.status,0,result.stderr);
    assert.match(result.stderr,new RegExp(`restored ${oldName.replaceAll('.','\\.')}`));
    assert.doesNotMatch(result.stderr,/WARNING|backup_schema/);assert.match(result.stdout,/deployment continued/);clean();
  });
  await t.test('missing or malformed prior identity remains unverified after services restart',()=>{
    for(const value of [{...received,preUpdateRelease:null},{...received,preUpdateRelease:{commit:'short'}},{...received,preUpdateRelease:'bad'}]){
      const result=deploy(value);assert.equal(result.status,0,result.stderr);
      assert.match(result.stderr,/WARNING:.*unverified/);assert.match(result.stderr,/full pre-update commit/);
      assert.doesNotMatch(result.stderr,/scratch copy removed/);clean();
    }
    for(const text of ['',`latest ${oldCommit}`,`v0.2.76 short`]){
      writeFileSync(join(old,'RELEASE'),text);const r=serverReceipt();
      assert.equal(r.preUpdateRelease.commit,null);assert.match(r.preUpdateRelease.error,/full commit/);
    }
    const missing=serverReceipt(join(dir,'absent package'));assert.equal(missing.preUpdateRelease.commit,null);assert.ok(missing.preUpdateRelease.error);
    const absent=serverReceipt('');assert.equal(absent.preUpdateRelease.commit,null);assert.match(absent.preUpdateRelease.error,/WorkingDirectory/);
    writeFileSync(join(old,'RELEASE'),`v0.2.76 ${oldCommit}\n`);
  });
  await t.test('missing packages, dependencies, checker and mismatched or malformed cached RELEASE never fall back',()=>{
    for(const commit of ['c'.repeat(40),'../escape','']){
      const result=check(copy,'--release',commit);assert.equal(result.status,1);assert.match(result.stderr,/unverified/);clean();
    }
    for(const text of [`v0.3.0 ${newCommit}`,`latest ${oldCommit}`,'']){
      writeFileSync(join(old,'RELEASE'),text);const r=check(copy,'--release',oldCommit);
      assert.equal(r.status,1);assert.match(r.stderr,/cached RELEASE.*does not match/);clean();
    }
    rmSync(join(old,'RELEASE'));assert.match(check(copy,'--release',oldCommit).stderr,/cached RELEASE.*does not match/);
    writeFileSync(join(old,'RELEASE'),oldCommit); // Historical bare-commit stamps are valid.
    unlinkSync(join(old,'node_modules'));assert.match(check(copy,'--release',oldCommit).stderr,/missing cached release\/dependencies/);
    symlinkSync(join(root,'node_modules'),join(old,'node_modules'));
    const checker=readFileSync(join(old,'src/backup.ts'),'utf8');writeFileSync(join(old,'src/backup.ts'),'');
    assert.match(check(copy,'--release',oldCommit).stderr,/no supported backup checker/);
    writeFileSync(join(old,'src/backup.ts'),checker);
    const result=check(copy,'--release',oldCommit);assert.equal(result.status,0,result.stderr);clean();
  });
  await t.test('checksum, schema and content corruption still refuse without changing retained copies',()=>{
    writeFileSync(join(copies,oldName+'.sha256'),'0'.repeat(64));
    assert.match(check(copy,'--release',oldCommit).stderr,/does not match its checksum/);clean();
    compress(database,oldName);
    for(const [kind,sql,refusal] of [
      ['schema','CREATE INDEX unexpected ON records(kind)',/backup_schema/],
      ['content',"UPDATE content SET body=CAST('corrupted fictional text' AS BLOB) WHERE hash=(SELECT hash FROM content LIMIT 1)",/content store is inconsistent/]
    ] as const){
      const corrupt=join(dir,kind+'.sqlite');copyFileSync(database,corrupt);
      const db=new DatabaseSync(corrupt);db.exec(sql);db.close();
      const path=compress(corrupt,oldName),hash=digest(readFileSync(path));
      const result=check(path,'--release',oldCommit);assert.equal(result.status,1,result.stderr);assert.match(result.stderr,refusal);
      assert.equal(digest(readFileSync(path)),hash);clean();
    }
    compress(database,oldName);
  });
  await t.test('same-release copies still pass, and changed shell scripts parse',()=>{
    const current=join(dir,'current.sqlite');
    const made=run(process.execPath,['--input-type=module','-e',`import {Store,row} from './src/store.ts';const s=new Store(process.argv[1]);s.put(row('note','synthetic-raw-note','fictional',{body:'Fictional raw backup content. '.repeat(200)}));s.close();`,current],{cwd:caller});
    assert.equal(made.status,0,made.stderr);
    const result=check(compress(current,newName));assert.equal(result.status,0,result.stderr);clean();
    for(const name of ['memoir-backup.sh','memoir-deploy.sh','server-deploy.sh']){
      const syntax=run('bash',['-n',join(caller,'deploy',name)]);assert.equal(syntax.status,0,syntax.stderr);
    }
    assert.equal(digest(readFileSync(database)),before);
    assert.equal(existsSync(join(database+'-wal')),false,'checker does not open retained database for writing');
  });
});
