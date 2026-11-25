import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, mkdir, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createUnitEngine} from '../../src/unit.ts';
import {createMemoryService} from '../../src/memory-service.ts';

const exec = promisify(execFile);
const builder = fileURLToPath(new URL('../build.mjs', import.meta.url));

test('on-demand Obsidian package refreshes two selected memoirs and preserves edited and unrelated notes', async t => {
  const dir=await realpath(await mkdtemp(join(tmpdir(),'memoir-mirror-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const entries=[], vault=join(dir,'vault');
  await mkdir(vault,{mode:0o700});
  for (const name of ['east','west']){
    const {engine,unit}=createUnitEngine(join(dir,name),name,crypto.randomUUID());
    t.after(()=>engine.close());
    const member=engine.createAccount(unit.memoir,'Reader',false);
    const server=createMemoryService(engine);
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    entries.push({name,endpoint:'http://127.0.0.1:'+server.address().port+'/v1/commands',token:member.token});
  }
  await writeFile(join(dir,'accounts.json'),JSON.stringify({connections:entries}),{mode:0o600});
  const settings=join(dir,'export.json');
  await writeFile(settings,JSON.stringify({vault:'vault',accountsFile:'accounts.json',accounts:['east','west']}),{mode:0o600});
  const pkg=join(dir,'export');
  await exec(process.execPath,[builder,'obsidian',pkg]);
  const run=()=>exec('npm',['--silent','start','--','--settings',settings],{cwd:pkg});
  const first=await run();
  assert.match(first.stdout,/Updated 2 memoir/);
  for(const name of ['east','west'])assert.ok((await readFile(join(vault,name,'Index.md'),'utf8')).length>0);
  const home=await readFile(join(vault,'Index.md'),'utf8');
  assert.match(home,/east\/Index/);
  assert.match(home,/west\/Index/);
  const edited=join(vault,'east','Index.md'),own=join(vault,'west','Meeting.md');
  await writeFile(edited,'My edited index.');await writeFile(own,'My own note.');
  await assert.rejects(run(),err=>err.code===1 && /Updated 1 memoir/.test(err.stdout) && /changed or added/.test(err.stderr));
  assert.equal(await readFile(edited,'utf8'),'My edited index.');
  assert.equal(await readFile(own,'utf8'),'My own note.');
});
