import {commandHost} from './direct-client.ts';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,cpSync,symlinkSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {githubTagAdapter,updateLimits,UpdateAvailability,updateConfiguration,inspectUpdateAvailability} from '../src/update-availability.ts';
function fixture(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-update-process-'))),bin=join(dir,'bin');mkdirSync(bin,{mode:0o700});
  const script=join(bin,'gh'),trace=join(dir,'request.json'),response=join(dir,'response.json');
  writeFileSync(response,JSON.stringify([{ref:'refs/tags/v0.3.0',object:{type:'tag',sha:'2'.repeat(40)}}]),{mode:0o600});
  writeFileSync(script,`#!${process.execPath}\nimport fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(trace)},JSON.stringify({args:process.argv.slice(2),prompt:process.env.GH_PROMPT_DISABLED}));\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(response)}));\n`,{mode:0o700});
  const env:NodeJS.ProcessEnv={...process.env,PATH:bin+':'+process.env.PATH,NODE_NO_WARNINGS:'1'};delete env.MEMOIR_DELEGATED_CONFIGURATION;delete env.MEMOIR_UPDATE_CONFIGURATION;
  return {dir,bin,script,trace,response,env};
}
test('production metadata adapter issues only bounded tag GET and sanitizes subprocess failures',{timeout:120000},async()=>{
  const f=fixture(),old=process.env.PATH;process.env.PATH=f.env.PATH;
  try{
    const adapter=githubTagAdapter('fictional/memoir');assert.deepEqual(await adapter(),['v0.3.0']);
    assert.deepEqual(JSON.parse(readFileSync(f.trace,'utf8')),{args:['api','--hostname','github.com','--method','GET','repos/fictional/memoir/git/matching-refs/tags/v','--header','Accept: application/vnd.github+json'],prompt:'1'});
    writeFileSync(f.response,'[{"ref":"refs/heads/unrelated"}]');await assert.rejects(adapter(),{message:'upstream_unavailable'});
    writeFileSync(f.script,`#!${process.execPath}\nprocess.stderr.write('HTTP 401 PRIVATE TOKEN');process.exit(1);\n`);await assert.rejects(adapter(),{message:'upstream_unavailable'});
    writeFileSync(f.script,`#!${process.execPath}\nprocess.stdout.write('X'.repeat(${updateLimits.maxBytes+1}));\n`);await assert.rejects(adapter(),{message:'upstream_unavailable'});
    writeFileSync(f.script,`#!${process.execPath}\nsetInterval(()=>{},1000);\n`);const started=Date.now();await assert.rejects(adapter(),{message:'upstream_unavailable'});assert.ok(Date.now()-started<60000);
  }finally{process.env.PATH=old;}
});
test('released reader loads optional config, reports installed identity, preserves notices across process restart',{timeout:120000},async()=>{
  const f=fixture(),release=join(f.dir,'release'),instance=join(f.dir,'instance');mkdirSync(release,{mode:0o700});
  for(const folder of ['src','instructions','public'])cpSync(resolve(folder),join(release,folder),{recursive:true});
  symlinkSync(resolve('node_modules'),join(release,'node_modules'),'dir');writeFileSync(join(release,'package.json'),'{"type":"module"}',{mode:0o600});
  writeFileSync(join(release,'RELEASE'),'v0.2.10 '+'1'.repeat(40),{mode:0o600});
  const cli=(name:string,args:string[],env=f.env)=>spawnSync(process.execPath,[join(release,'src',name+'.ts'),...args],{env,encoding:'utf8',timeout:60000});
  const request=join(f.dir,'create.json');writeFileSync(request,JSON.stringify({name:'Fixture',account:'Owner',endpoint:'http://127.0.0.1:9/v1/commands'}),{mode:0o600});
  const init=cli('local-admin',['unit-create',instance,'fixture',request]);assert.equal(init.status,0,init.stderr);
  const database=join(instance,'unit.sqlite'),config=join(instance,'updates.json');writeFileSync(config,'{"repository":"fictional/memoir"}',{mode:0o600});
  const token=JSON.parse(readFileSync(join(instance,'connection.json'),'utf8')).token;
  const inspect=cli('update-availability',['status',database,config]);assert.equal(inspect.status,0,inspect.stderr);assert.equal(JSON.parse(inspect.stdout).status,'unchecked');assert.equal(existsSync(database+'.updates.sqlite'),false);
  async function service(){
    const child=spawn(process.execPath,[join(release,'src/memory-service.ts'),'--unit',instance,'0'],{env:{...f.env,MEMOIR_UPDATE_CONFIGURATION:config},stdio:['ignore','pipe','pipe']});let out='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>out+=c);
    const port=await new Promise<string>((accept,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('startup timeout'));},60000);child.stderr.on('data',()=>{const p=/listening on 127.0.0.1:(\d+)/.exec(out);if(p){clearTimeout(timer);accept(p[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error('startup refused: '+out));});});
    const host=commandHost(`http://127.0.0.1:${port}/v1/commands`,token);
    return {call:(command:string,args?:unknown,context?:string)=>host.call(command,args,context),stop:async()=>{child.kill();await once(child,'exit');},output:()=>out};
  }
  let s=await service();
  try{
    const start=await s.call('startup'),context=start.issued!;
    await s.stop(); // close waits for the bounded background request to settle
    const status=cli('update-availability',['status',database,config]);assert.equal(status.status,0,status.stderr);
    const metadata=JSON.parse(status.stdout);assert.equal(metadata.installed.version,'v0.2.10');assert.equal(metadata.available,'v0.3.0');assert.equal(metadata.status,'available');
    s=await service();const read=await s.call('read',{memoir:'memoir',page:'index'},context);assert.match(JSON.stringify(read),/installed v0.2.10, available v0.3.0/);assert.doesNotMatch(s.output(),new RegExp(token));
    await s.stop();s=await service();assert.doesNotMatch(JSON.stringify(await s.call('startup')),/update available/);
  }finally{await s.stop();}
  writeFileSync(config,'{"repository":"fictional/memoir","secret":"PRIVATE-DO-NOT-ECHO"}');
  const bad=cli('memory-service',['--unit',instance,'0'],{...f.env,MEMOIR_UPDATE_CONFIGURATION:config});assert.equal(bad.status,1);assert.doesNotMatch(bad.stderr,/PRIVATE-DO-NOT-ECHO|listening/);
});

test('killed metadata check keeps cadence but restart status is unavailable, never a live checking claim',{timeout:120000},async()=>{
  const f=fixture(),database=join(f.dir,'instance.sqlite');writeFileSync(database,'',{mode:0o600});
  const config=updateConfiguration({repository:'fictional/memoir'}),installed={version:'v0.2.10',commit:'1'.repeat(40)};
  const script=join(f.dir,'killed.mjs');writeFileSync(script,`import {UpdateAvailability} from ${JSON.stringify(pathToFileURL(resolve('src/update-availability.ts')).href)};
const c=new UpdateAvailability(${JSON.stringify(database)},${JSON.stringify(config)},${JSON.stringify(installed)},()=>new Promise(()=>{}));
void c.check();console.log('claimed');setInterval(()=>{},1000);`);
  const child=spawn(process.execPath,[script],{env:f.env,stdio:['ignore','pipe','pipe']});
  await new Promise<void>((accept,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('claim timeout'));},60000);child.stdout.once('data',()=>{clearTimeout(timer);accept();});child.once('exit',()=>{clearTimeout(timer);reject(Error('claim failed'));});});
  child.kill('SIGKILL');await once(child,'exit');
  const before=inspectUpdateAvailability(database,config,installed);assert.equal(before.status,'unavailable');assert.equal(before.lastSuccess,null);
  let calls=0;const c=new UpdateAvailability(database,config,installed,async()=>{calls++;return ['v0.3.0'];});
  try{await c.check();assert.equal(calls,0);assert.equal(c.status().lastAttempt,before.lastAttempt);assert.equal(c.status().status,'unavailable');}finally{await c.close();}
});
