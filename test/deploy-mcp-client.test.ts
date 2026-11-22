import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {dirname,join,relative,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {mcpClientCode,mcpClientEntry,mcpClientFiles} from '../deploy/mcp-client-code.ts';

const checkout=fileURLToPath(new URL('..',import.meta.url));
const deploy=fileURLToPath(new URL('../deploy/',import.meta.url));

test('the MCP client\'s code is its entry module\'s whole import closure, as TypeScript reads it, with the files those modules read beside them',()=>{
  // TypeScript's own reading of every import, followed from the entry module.
  const closure=new Set<string>(),queue=[resolve(checkout,mcpClientEntry)];
  while(queue.length){
    const file=queue.pop()!;if(closure.has(file))continue;closure.add(file);
    for(const {fileName} of ts.preProcessFile(readFileSync(file,'utf8'),true,true).importedFiles)
      if(fileName.startsWith('.'))queue.push(resolve(dirname(file),fileName));
  }
  const files=mcpClientFiles(checkout),modules=files.filter(f=>f.endsWith('.ts'));
  const expected=[...closure].map(f=>relative(checkout,f));
  for(const f of expected)assert.ok(modules.includes(f),`${f} is imported by the MCP client but not part of its code`);
  // Beyond TypeScript's list: only modules started beside one (a worker).
  assert.deepEqual(modules.filter(f=>!expected.includes(f)),['src/local-embedding-worker.ts']);
  for(const f of ['package.json','package-lock.json','public/icon.png'])assert.ok(files.includes(f),f);
  assert.ok(files.some(f=>f.startsWith('instructions/')),'the teaching system.ts reads beside itself');
  assert.ok(!files.includes('RELEASE'),'the deploy\'s stamp differs in every release');
  assert.ok(!files.includes('src/local-process.ts')&&!files.includes('src/memory-service.ts'),'the reader and processor are not the MCP client');
});

// A fictional release: the MCP client's entry imports one module, which reads
// icons beside it; the reader is not imported.
function release(root:string,name:string,files:Record<string,string>={}){
  const dir=join(root,name,'next');
  const all:Record<string,string>={'package.json':'{"type":"module"}','package-lock.json':'{}',RELEASE:`v0.3.${name.length} ${name.padEnd(40,'0')}`,
    'src/client-main.ts':`import {serve} from './client-mcp.ts';\nimport {x} from 'yaml';\nserve();\n`,
    'src/client-mcp.ts':`export {x} from './icons.ts';\nexport const serve=()=>{};\n`,
    'src/icons.ts':`import {readFileSync} from 'node:fs';\nexport const x=(n:string)=>readFileSync(new URL('../public/'+n,import.meta.url));\n`,
    'public/icon.png':'fictional icon','src/memory-service.ts':'export const reader=1;\n',...files};
  for(const [f,text] of Object.entries(all)){mkdirSync(dirname(join(dir,f)),{recursive:true});writeFileSync(join(dir,f),text);}
  mkdirSync(join(dir,'deploy'),{recursive:true});
  return dir;
}

test('only a change in the MCP client\'s own files, the files beside them or its packages changes its code',t=>{
  const root=mkdtempSync(join(tmpdir(),'memoir mcp-client-code-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const base=mcpClientCode(release(root,'a'));
  assert.deepEqual(mcpClientFiles(join(root,'a/next')),['package-lock.json','package.json','public/icon.png','src/client-main.ts','src/client-mcp.ts','src/icons.ts']);
  assert.equal(mcpClientCode(release(root,'bb',{'src/memory-service.ts':'export const reader=2;\n'})),base,'another release, the reader changed: the MCP client did not');
  for(const [name,files] of [['c',{'src/icons.ts':'import {readFileSync} from \'node:fs\';\nexport const x=(n:string)=>readFileSync(new URL(\'../public/\'+n,import.meta.url),\'utf8\');\n'}],
    ['d',{'public/icon.png':'another icon'}],['e',{'public/other.png':'a new icon'}],['f',{'package-lock.json':'{"lockfileVersion":3}'}]] as const)
    assert.notEqual(mcpClientCode(release(root,name,files)),base,`${name}: ${Object.keys(files)}`);
  const run=(dir:string)=>spawnSync(process.execPath,['--no-warnings',join(deploy,'mcp-client-code.ts'),dir],{encoding:'utf8'});
  const cli=run(join(root,'a/next'));assert.equal(cli.status,0,cli.stderr);assert.equal(cli.stdout.trim(),base);
  // What it cannot follow, it refuses, and the deploy then restarts the MCP client.
  for(const [name,text,refusal] of [['g','export const m=await import(process.env.M!);\n',/imports a module by a computed name/],
    ['h','export const d=import.meta.dirname;\n',/uses import\.meta in a way this cannot follow/],
    ['i','import \'../../outside.ts\';\n',/outside the release/],['j','import \'./missing.ts\';\n',/imports \.\/missing\.ts, which is missing/],
    ['k','export const x=new URL(\'../public/icon\'+\'.png\',import.meta.url);\n',/by a computed name/],
    ['l','import \'./old.js\';\n',/imports \.\/old\.js, which this does not follow/],
    ['m','import {fork} from \'node:child_process\';\nfork(\'src/worker.ts\');\n',/by a path relative to the working directory/]] as const){
    const r=run(release(root,name,{'src/client-mcp.ts':`export const serve=()=>{};\n${text}`}));
    assert.equal(r.status,1,name);assert.match(r.stderr,refusal);
  }
});

test('the MCP client entry of the deploy configuration names its unit and port, apart from every instance\'s units',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir mcp-client-config-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const instance={name:'workshop',instance:'/var/lib/memoir/workshop',reader:'memoir-workshop-memory.service',processor:'memoir-workshop-process.service',
    feedback:true,verify:{port:4339,accounts:['~/accounts/workshop-owner.json']}};
  const check=(client:unknown,...command:string[])=>{
    writeFileSync(join(dir,'deploy.json'),JSON.stringify({ssh:['ssh','admin@server.invalid'],server:{releases:'/opt/memoir/releases',runtime:'/opt/memoir/runtime/node',user:'memoir'},
      instances:[instance],...(client===undefined?{}:{mcpClient:client}),local:{releases:'~/releases',node:'/opt/node'}}));
    return spawnSync('bash',['-c','set -euo pipefail\nconfig="$1"\n. "$2"\nshift 2\n"$@"','check',join(dir,'deploy.json'),join(deploy,'instances.sh'),...(command.length?command:['deployable'])],{encoding:'utf8'});
  };
  assert.equal(check(undefined).status,0,'the MCP client is optional');
  const fine=check({unit:'memoir-mcp-client.service',port:4341});assert.equal(fine.status,0,fine.stderr);
  assert.equal(check({unit:'memoir-mcp-client.service',port:4341},'setting','mcpClient.unit').stdout,'memoir-mcp-client.service\n');
  for(const [client,refusal] of [[{port:4341},/"mcpClient" needs "unit"/],[{unit:'memoir-mcp-client',port:4341},/"mcpClient" needs "unit"/],
    [{unit:'memoir-mcp-client.service'},/"mcpClient" needs "port"/],[{unit:'memoir-mcp-client.service',port:'4341'},/"mcpClient" needs "port"/],
    [{unit:'memoir-workshop-memory.service',port:4341},/"mcpClient" names memoir-workshop-memory\.service, a unit of instance workshop/],
    [{unit:'memoir-mcp-client.service',port:4339},/"mcpClient" listens on 4339, the verify\.port of instance workshop/],[true,/"mcpClient" needs "unit"/]] as const){
    const r=check(client);assert.equal(r.status,1,JSON.stringify(client));assert.match(r.stderr,refusal);
    assert.equal(check(client,'instance_names').status,1,'every use of the configuration checks it');
  }
});

// The MCP client half against a fictional server: its systemd directory and
// /proc are folders here, and systemctl answers from them. The MCP client's
// stand-in answers on a real port with the 401 challenge.
async function mcpClientServer(t:any){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir mcp-client-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const releases=join(root,'releases'),units=join(root,'etc-systemd'),proc=join(root,'proc'),bin=join(root,'bin'),state=join(root,'state');
  for(const d of [units,proc,bin,state])mkdirSync(d,{recursive:true});
  const old=release(releases,'old'),script=readFileSync(join(deploy,'mcp-client-deploy.sh'),'utf8').replaceAll('/etc/systemd/system',units).replaceAll('/proc/',proc+'/');
  const stage=(name:string,files:Record<string,string>={})=>{const next=release(releases,name,files);mkdirSync(join(next,'node_modules'));
    writeFileSync(join(next,'deploy/mcp-client-deploy.sh'),script);writeFileSync(join(next,'deploy/mcp-client-code.ts'),readFileSync(join(deploy,'mcp-client-code.ts')));return next;};
  const unit='memoir-mcp-client.service',fragment=join(units,unit);
  writeFileSync(fragment,'[Service]\nUser=memoir\nExecStart=/opt/memoir/runtime/node src/client-main.ts /var/lib/memoir/mcp-client/mcp-client.json --listen 4341\n');
  // The MCP client runs the old release as process 100.
  const run=(pid:string,cwd:string)=>{rmSync(join(proc,pid),{recursive:true,force:true});mkdirSync(join(proc,pid));symlinkSync(cwd,join(proc,pid,'cwd'));writeFileSync(join(state,'pid'),pid);writeFileSync(join(state,'active'),'active');};
  run('100',old);writeFileSync(join(state,'wd'),old);
  writeFileSync(join(state,'exec'),'{ path=/opt/memoir/runtime/node ; argv[]=/opt/memoir/runtime/node src/client-main.ts /var/lib/memoir/mcp-client/mcp-client.json --listen 4341 ; ignore_errors=no }');
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash
printf 'systemctl %s\\n' "$*" >> "${state}/calls"
wd() { if [ -f "${units}/${unit}.d/release.conf" ]; then sed -n 's/^WorkingDirectory=//p' "${units}/${unit}.d/release.conf"; else cat "${state}/wd"; fi; }
case "$1 $2 $3" in
  "show -p LoadState") echo loaded;;
  "show -p DropInPaths") ls -1 "${units}/${unit}.d/"*.conf 2>/dev/null | paste -sd' ' - || echo;;
  "show -p FragmentPath") echo "${fragment}";;
  "show -p ExecStartPre") printf '%b\\n' "\${TEST_EXEC:-$(cat "${state}/exec")}";;
  "show -p MainPID") cat "${state}/pid";;
  "show -p WorkingDirectory") wd;;
  "daemon-reload "*) ;;
  "restart ${unit} ") if [ "\${TEST_START_FAIL-}" = all ] || [ "\${TEST_START_FAIL-}" = "$(wd)" ]; then echo 0 > "${state}/pid"; echo failed > "${state}/active"; exit 1; fi
    p=$(( $(cat "${state}/pid") + 100 )); mkdir -p "${proc}/$p"; ln -sfn "$(wd)" "${proc}/$p/cwd"; echo $p > "${state}/pid"; echo active > "${state}/active";;
  "is-active -q ${unit}") [ "$(cat "${state}/active")" = active ];;
  "is-active ${unit} ") cat "${state}/active"; [ "$(cat "${state}/active")" = active ];;
  *) echo "unexpected systemctl $*" >&2; exit 3;;
esac
`,{mode:0o755});
  writeFileSync(join(bin,'journalctl'),'#!/bin/bash\necho "fictional journal: Memoir client could not start."\n',{mode:0o755});
  const listener=spawn(process.execPath,['-e',`const s=require('node:http').createServer((q,r)=>{r.writeHead(q.url==='/v1/mcp'?401:404,{'www-authenticate':'Bearer realm="memoir"'});r.end();});
    s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`],{stdio:['ignore','pipe','inherit']});
  t.after(()=>listener.kill());
  const port=await new Promise<string>(r=>listener.stdout.once('data',d=>r(String(d).trim())));
  const half=(next:string,env:Record<string,string>={},flags:string[]=[])=>{
    rmSync(join(state,'calls'),{force:true});
    const r=spawnSync('bash',[join(next,'deploy/mcp-client-deploy.sh'),relative(releases,dirname(next)),releases,process.execPath,unit,port,...flags],
      {encoding:'utf8',timeout:120_000,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,...env}});
    const calls=existsSync(join(state,'calls'))?readFileSync(join(state,'calls'),'utf8'):'';
    return {...r,restarted:/^systemctl restart /m.test(calls),json:r.status===0?JSON.parse(r.stdout):null};
  };
  return {old,units,unit,fragment,stage,half,run,stop:()=>writeFileSync(join(state,'active'),'inactive'),dropin:join(units,`${unit}.d`,'release.conf')};
}

test('independent MCP client preflight and unchanged completion require a live MCP client without restarting it',async t=>{
  const g=await mcpClientServer(t),next=g.stage('patch');
  const checked=g.half(next,{},['--check']);assert.equal(checked.status,0,checked.stderr);assert.equal(checked.restarted,false);
  g.stop();
  for(const flag of ['--check','--independent']){
    const failed=g.half(next,{},[flag]);assert.equal(failed.status,1,failed.stderr);assert.equal(failed.restarted,false);
    assert.match(failed.stderr,flag==='--check'?/MCP client preflight/:/unchanged MCP client does not pass/);
  }
});

test('a deploy whose MCP client code is unchanged leaves the MCP client running, unrestarted, on its release',async t=>{
  const g=await mcpClientServer(t),next=g.stage('newer',{'src/memory-service.ts':'export const reader=2;\n'});
  const r=g.half(next);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stderr,/MCP client unchanged, left on v0\.3\.3 old0{37}/);
  assert.equal(r.restarted,false,'connected sessions keep their contexts');
  assert.ok(!existsSync(g.dropin),'its unit still selects the old release');
  assert.deepEqual(r.json,{mcpClient:'unchanged',previous:g.old});
});

test('a deploy that changes the MCP client\'s code points its unit at the release, restarts it and checks it answers there',async t=>{
  const g=await mcpClientServer(t),next=g.stage('newer',{'src/client-mcp.ts':'export {x} from \'./icons.ts\';\nexport const serve=()=>1;\n'});
  const r=g.half(next);
  assert.equal(r.status,0,r.stderr);
  assert.equal(readFileSync(g.dropin,'utf8'),`[Service]\nWorkingDirectory=${next}\n`);
  assert.ok(r.restarted);assert.doesNotMatch(r.stderr,/cannot compare/);
  assert.match(r.stderr,/MCP client changed: restarting memoir-mcp-client\.service on v0\.3\.5 newer0{35}; connected AI sessions reconnect/);
  assert.match(r.stderr,/MCP client runs v0\.3\.5 newer0{35} and answers on port \d+/);
  assert.deepEqual(r.json,{mcpClient:'updated',previous:g.old},'the release it ran before, for pruning to keep');
  // Repeated, the MCP client already runs the release.
  const again=g.half(next);assert.equal(again.status,0,again.stderr);assert.equal(again.restarted,false);assert.deepEqual(again.json,{mcpClient:'current',previous:next});
});

test('a restarted MCP client that does not answer fails the deploy and goes back to the release it ran',async t=>{
  const g=await mcpClientServer(t),next=g.stage('newer',{'package-lock.json':'{"lockfileVersion":3}'});
  mkdirSync(dirname(g.dropin));writeFileSync(g.dropin,`[Service]\nWorkingDirectory=${g.old}\n`);
  const r=g.half(next,{TEST_START_FAIL:next});
  assert.equal(r.status,1,r.stderr);assert.ok(r.restarted);
  assert.match(r.stderr,/fictional journal: Memoir client could not start\./);
  assert.match(r.stderr,/the MCP client failed its check after the restart: memoir-mcp-client\.service is failed and does not answer on port \d+ with v0\.3\.5 newer0{35}; going back to v0\.3\.3 old/);
  assert.match(r.stderr,/the MCP client runs v0\.3\.3 old0{37} again and answers on port \d+/);
  assert.equal(readFileSync(g.dropin,'utf8'),`[Service]\nWorkingDirectory=${g.old}\n`,'its selection is back as it was');
  // Neither release starts: the way back by hand.
  const down=g.half(next,{TEST_START_FAIL:'all'});
  assert.equal(down.status,1);
  assert.match(down.stderr,new RegExp(`does not answer on v0\\.3\\.3 old0{37} either: memoir-mcp-client\\.service is failed\\. It ran ${g.old} before this deploy`));
  assert.match(down.stderr,/sudo systemctl daemon-reload && sudo systemctl restart memoir-mcp-client\.service/);
  // Left down on the new release, a later deploy restarts it there and checks it.
  writeFileSync(g.dropin,`[Service]\nWorkingDirectory=${next}\n`);
  const retried=g.half(next);
  assert.equal(retried.status,0,retried.stderr);assert.ok(retried.restarted);
  assert.match(retried.stderr,/MCP client selects v0\.3\.5 newer0{35} but does not answer on port \d+: restarting/);
  assert.deepEqual(retried.json,{mcpClient:'updated',previous:''});
});

test('code that cannot be listed counts as changed even when both releases refuse alike',async t=>{
  const computed='export {x} from \'./icons.ts\';\nexport const serve=()=>{};\nexport const m=await import(process.env.M!);\n';
  const g=await mcpClientServer(t),first=g.stage('first',{'src/client-mcp.ts':computed}),second=g.stage('second',{'src/client-mcp.ts':computed,'src/icons.ts':'export const x=2;\n'});
  g.run('100',first);
  const r=g.half(second);
  assert.equal(r.status,0,r.stderr);assert.ok(r.restarted);
  assert.match(r.stderr,/cannot list the MCP client's code in .*first\/next \(src\/client-mcp\.ts imports a module by a computed name\): treating it as changed/);
  assert.deepEqual(r.json,{mcpClient:'updated',previous:first});
});

test('the MCP client half refuses, before restarting anything, unit settings that would select another release',async t=>{
  const g=await mcpClientServer(t),next=g.stage('newer',{'src/client-mcp.ts':'export {x} from \'./icons.ts\';\nexport const serve=()=>2;\n'});
  const refuse=(r:ReturnType<typeof g.half>,pattern:RegExp)=>{assert.equal(r.status,1);assert.match(r.stderr,pattern);assert.equal(r.restarted,false);};
  mkdirSync(dirname(g.dropin));writeFileSync(join(dirname(g.dropin),'override.conf'),'[Service]\nWorkingDirectory=/elsewhere\n');
  refuse(g.half(next),/has drop-ins the deploy does not write \(.*override\.conf\): fold them into the unit file.*left as it is/);
  rmSync(dirname(g.dropin),{recursive:true});
  // The hand-made unit selected its release in the unit file itself.
  writeFileSync(g.fragment,readFileSync(g.fragment,'utf8')+`WorkingDirectory=${g.old}\n`);
  refuse(g.half(next),/selects a release itself \(WorkingDirectory\): move that line to .*release\.conf/);
  writeFileSync(g.fragment,readFileSync(g.fragment,'utf8').replace(/WorkingDirectory=.*\n/,''));
  refuse(g.half(next,{TEST_EXEC:`{ path=/opt/memoir/runtime/node ; argv[]=/opt/memoir/runtime/node ${g.old}/src/client-main.ts }`}),/names a release under .* in its ExecStart or Environment/);
  assert.ok(!existsSync(g.dropin));
  const adopted=g.half(next);assert.equal(adopted.status,0,adopted.stderr);assert.ok(adopted.restarted,'adopted, it follows the release');
});

test('server pruning keeps the release the MCP client runs and the one it ran before',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir mcp-client-prune-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const releases=join(dir,'releases'),bin=join(dir,'bin');mkdirSync(bin);
  const rel=Array.from({length:9},(_,i)=>join(releases,String(i).repeat(40)));
  for(const r of rel)mkdirSync(join(r,'next'),{recursive:true});
  for(const [i,r] of rel.entries())spawnSync('touch',['-t',`2026102${i}0000`,r]);
  // The MCP client's drop-in selects the oldest release; it ran the second oldest before.
  writeFileSync(join(bin,'systemctl'),`#!/bin/bash\nprintf 'WorkingDirectory=${rel[0]}/next\\nExecStart={ path=/opt/node ; argv[]=/opt/node src/client-main.ts /var/lib/memoir/mcp-client/mcp-client.json --listen 4341 }\\n'\n`,{mode:0o755});
  writeFileSync(join(dir,'keep'),`${rel[1]}/next\n`);
  const r=spawnSync('bash',[join(deploy,'prune-releases.sh'),'--server',releases,rel[8]!,join(dir,'keep')],{encoding:'utf8',env:{...process.env,PATH:`${bin}:${process.env.PATH}`}});
  assert.equal(r.status,0,r.stderr);
  assert.equal(rel.map(r=>existsSync(r)?1:0).join(''),'110011111','the five newest stay, and both MCP client releases; the others go');
});
