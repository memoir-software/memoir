import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'";
test('the literal installation guide refuses invalid selectors before fetch on system Bash and prepares a valid release',t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir guide-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'source'),origin=join(dir,'origin.git'),releases=join(dir,'releases'),bin=join(dir,'bin'),calls=join(dir,'git-calls');
  for(const p of [join(repo,'deploy'),join(repo,'src'),releases,bin])mkdirSync(p,{recursive:true});
  const gitPath=spawnSync('which',['git'],{encoding:'utf8'}).stdout.trim();
  const git=(...args:string[])=>{const r=spawnSync(gitPath,['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  assert.equal(spawnSync(gitPath,['init','-q','--bare',origin]).status,0);
  git('init','-q');git('config','user.name','Fictional guide test');git('config','user.email','guide@example.invalid');git('remote','add','origin',origin);
  const pkg={name:'fictional-guide-fixture',version:'0.0.0',type:'module'};
  writeFileSync(join(repo,'package.json'),JSON.stringify(pkg));
  writeFileSync(join(repo,'package-lock.json'),JSON.stringify({name:pkg.name,version:pkg.version,lockfileVersion:3,requires:true,packages:{'':pkg}}));
  copyFileSync(join(root,'src/release.ts'),join(repo,'src/release.ts'));
  copyFileSync(join(root,'deploy/release-archive.sh'),join(repo,'deploy/release-archive.sh'));
  git('add','.');git('commit','-qm','fictional release');const commit=git('rev-parse','HEAD');
  for(const tag of ['v9.8.7','v9.8.7-rc.1'])git('tag',tag);
  git('push','-q','origin','--tags');
  writeFileSync(join(bin,'git'),`#!/bin/bash\nprintf '%s\\n' "$*" >> ${quote(calls)}\nexec ${quote(gitPath)} "$@"\n`,{mode:0o755});
  const guide=readFileSync(join(root,'docs/release-install.md'),'utf8').match(/```bash\n([\s\S]*?)\n```/)![1];
  function run(tag:string,sha:string){
    writeFileSync(calls,'');
    const script=guide.replace('REPO=/absolute/source/memoir',`REPO=${quote(repo)}`)
      .replace('TAG=vMAJOR.MINOR.PATCH',`TAG=${quote(tag)}`)
      .replace('EXPECTED_COMMIT=FULL_40_CHARACTER_REVIEWED_COMMIT',`EXPECTED_COMMIT=${quote(sha)}`)
      .replace('RELEASE_PARENT=/absolute/memoir-releases',`RELEASE_PARENT=${quote(releases)}`);
    return spawnSync('/bin/bash',['-c',script],{encoding:'utf8',timeout:120_000,env:{...process.env,PATH:bin+':'+process.env.PATH}});
  }
  // The invalid tag actually exists upstream: a later failed fetch must not
  // conceal a broken input guard (notably set -e with [[ ]] on Bash 3.2).
  for(const [tag,sha,error] of [['v9.8.7-rc.1',commit,/TAG must/],['v9.8.7','short',/EXPECTED_COMMIT must/]] as const){
    const r=run(tag,sha);assert.equal(r.status,1,r.stderr);assert.match(r.stderr,error);
    assert.equal(readFileSync(calls,'utf8'),'','no fetch before selector validation');
    assert.deepEqual(readdirSync(releases),[],'no partial release from invalid selectors');
  }
  const valid=run('v9.8.7',commit);assert.equal(valid.status,0,valid.stderr);
  assert.match(valid.stdout,new RegExp(`"version":"v9.8.7","release":"${commit}"`));
  assert.equal(readFileSync(join(releases,`v9.8.7-${commit}`,'next/RELEASE'),'utf8'),`v9.8.7 ${commit}`);
});
