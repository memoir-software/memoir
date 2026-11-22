import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../tools/install-deps.sh',import.meta.url));

test('worktrees install dependencies from one shared store per lockfile, even at once',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'memoir-deps-')),store=join(dir,'store'),bin=join(dir,'bin'),log=join(dir,'npm.log');
  // A fictional npm: each `npm ci` is logged and installs one package, slowly
  // enough that two concurrent installs both build the store.
  mkdirSync(bin);
  writeFileSync(join(bin,'npm'),`#!/bin/bash\necho "$PWD $*" >> ${JSON.stringify(log)}\nsleep 1\nmkdir -p node_modules/fictional && echo installed > node_modules/fictional/index.js\n`,{mode:0o755});
  const checkout=(name:string)=>{
    const root=join(dir,name);mkdirSync(join(root,'tools'),{recursive:true});copyFileSync(script,join(root,'tools','install-deps.sh'));
    writeFileSync(join(root,'package.json'),'{"name":"fictional","private":true}\n');writeFileSync(join(root,'package-lock.json'),'{"lockfileVersion":3,"fictional":1}\n');
    return root;
  };
  const install=(root:string)=>new Promise<{code:number|null;stderr:string}>(resolve=>{
    const child=spawn('bash',[join(root,'tools','install-deps.sh')],{env:{...process.env,PATH:`${bin}:${process.env.PATH}`,MEMOIR_DEPS:store}});
    let stderr='';child.stderr.on('data',d=>stderr+=d);
    const guard=setTimeout(()=>child.kill('SIGKILL'),120_000);
    child.on('exit',code=>{clearTimeout(guard);resolve({code,stderr});});
  });
  const [a,b]=[checkout('a'),checkout('b')];
  writeFileSync(join(a,'node_modules'),'a stale install');
  for(const run of await Promise.all([install(a),install(b)]))assert.equal(run.code,0,run.stderr);
  const [lock]=readdirSync(store);
  assert.deepEqual(readdirSync(store),[lock],'one complete store; the slower install discarded its own');
  assert.match(lock,/^[0-9a-f]{16}$/);
  for(const root of [a,b])assert.equal(readFileSync(join(root,'node_modules','fictional','index.js'),'utf8'),'installed\n');
  // A clone is independent of the store and of other worktrees.
  writeFileSync(join(a,'node_modules','fictional','index.js'),'changed in a');
  assert.equal(readFileSync(join(store,lock,'node_modules','fictional','index.js'),'utf8'),'installed\n');
  assert.equal(readFileSync(join(b,'node_modules','fictional','index.js'),'utf8'),'installed\n');
  // A later worktree, or a reinstall, clones the store without running npm.
  const before=readFileSync(log,'utf8');
  const c=checkout('c'),later=await install(c);assert.equal(later.code,0,later.stderr);
  assert.equal(readFileSync(log,'utf8'),before);
  assert.equal(readFileSync(join(c,'node_modules','fictional','index.js'),'utf8'),'installed\n');
  assert.ok(!existsSync(join(c,'node_modules.incoming')));
  // A changed lockfile gets its own store.
  writeFileSync(join(c,'package-lock.json'),'{"lockfileVersion":3,"fictional":2}\n');
  assert.equal((await install(c)).code,0);
  assert.equal(readdirSync(store).length,2);
});
