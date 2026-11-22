import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {forwardCommand,forwarded} from '../deploy/verify-accounts.ts';

const script=fileURLToPath(new URL('../deploy/verify-accounts.ts',import.meta.url));
const commit='0'.repeat(40);

test('deploy verification forwards over the admin ssh command to the instance\'s own reader port',()=>{
  const [command,args]=forwardCommand(['ssh','-F','/dev/null','-i','ADMIN_KEY','admin@server.invalid'],50001,4344);
  assert.equal(command,'ssh');
  assert.deepEqual(args,['-N','-T','-o','ExitOnForwardFailure=yes','-L','127.0.0.1:50001:127.0.0.1:4344','-F','/dev/null','-i','ADMIN_KEY','admin@server.invalid'],'options precede the destination');
  assert.equal(forwarded('http://127.0.0.1:4344/v1/commands',50001),'http://127.0.0.1:50001/v1/commands');
  assert.equal(forwarded('https://memoir.example.invalid/v1/commands',50001),'http://127.0.0.1:50001/v1/commands','a public endpoint is reached at the reader itself');
  assert.equal(forwarded('https://memoir.example.invalid/m/personal/v1/commands',50001),'http://127.0.0.1:50001/v1/commands','a path-prefixed public address reaches the reader\'s own /v1/commands');
  for(const endpoint of ['https://memoir.example.invalid/v1/memory','https://memoir.example.invalid/m/personal/v1/mcp'])assert.throws(()=>forwarded(endpoint,50001),/v1\/commands/,endpoint);
});

// A fictional instance: a stand-in ssh that records its forward and serves a
// reader's /v1/commands on its local port, answering each account's contract
// and monitor command with the release its credential names.
function fixture(accounts:Record<string,{endpoint:string;credential:string}>,releases:Record<string,{release:string;version:string}>={}){
  const dir=mkdtempSync(join(tmpdir(),'memoir verify-')),files:string[]=[];
  for(const [name,account] of Object.entries(accounts)){const file=join(dir,`${name}.json`);writeFileSync(file,JSON.stringify(account));files.push(file);}
  const ssh=join(dir,'fake ssh'),seen=join(dir,'seen'),reader=join(dir,'reader.cjs');
  writeFileSync(reader,`const {appendFileSync}=require('node:fs'),releases=${JSON.stringify(releases)};
require('node:http').createServer((q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
  const body=JSON.parse(b),token=(q.headers.authorization??'').slice(7),send=(status,value)=>{r.writeHead(status,{'content-type':'application/json'});r.end(JSON.stringify(value));};
  if(body.operation==='contract')appendFileSync(${JSON.stringify(seen)},'http://'+q.headers.host+q.url+'\\n');
  if(q.url!=='/v1/commands'||!releases[token])return send(401,{error:'unauthorized'});
  if(body.operation==='contract')return send(200,{result:{api:'0.4',teaching:'0'.repeat(64),version:releases[token].version}});
  if(body.operation!=='command'||body.input.command!=='monitor'||body.input.context!==undefined)return send(400,{error:'invalid_request'});
  send(200,{result:{result:{content:[{type:'text',text:JSON.stringify({format:'memoir-monitor-1',...releases[token]})}]}}});
});}).listen(Number(process.argv[2]),'127.0.0.1');
`);
  writeFileSync(ssh,`#!/bin/bash\nprintf '%s\\n' "$*" >> '${seen}'\nfor a; do [ "\${prev-}" = -L ] && spec=$a; prev=$a; done; port=\${spec#127.0.0.1:}\n`+
    `exec '${process.execPath}' '${reader}' "\${port%%:*}"\n`,{mode:0o755});
  const run=(port=4344,list=files)=>spawnSync(process.execPath,[script,JSON.stringify({instance:'garden',ssh:[ssh,'admin@server.invalid'],port,accounts:list}),commit,'v0.3.1'],{encoding:'utf8',timeout:120_000});
  return {dir,run,seen:()=>readFileSync(seen,'utf8'),files};
}

test('deploy verification checks every account of the instance against the deployed release',t=>{
  const f=fixture({owner:{endpoint:'http://127.0.0.1:4344/v1/commands',credential:'owner'},guest:{endpoint:'https://memoir.example.invalid/m/garden/v1/commands',credential:'guest'}},
    {owner:{release:commit,version:'v0.3.1'},guest:{release:commit,version:'v0.3.1'}});
  t.after(()=>rmSync(f.dir,{recursive:true,force:true}));
  const r=f.run();assert.equal(r.status,0,r.stderr);
  assert.match(r.stderr,/garden\/owner: monitor ok, release v0\.3\.1 \(0000000\)/);assert.match(r.stderr,/garden\/guest: monitor ok/);
  const seen=f.seen();
  assert.match(seen,/-L 127\.0\.0\.1:(\d+):127\.0\.0\.1:4344 admin@server\.invalid/);
  const local=seen.match(/-L 127\.0\.0\.1:(\d+):/)![1];
  assert.equal(seen.split(`http://127.0.0.1:${local}/v1/commands`).length-1,2,'each account goes through the forward');
});

test('deploy verification fails on an old release, a failed monitor, an unreadable account or no account at all',t=>{
  const f=fixture({old:{endpoint:'http://127.0.0.1:4344/v1/commands',credential:'old'},broken:{endpoint:'http://127.0.0.1:4344/v1/commands',credential:'broken'}},
    {old:{release:'1'.repeat(40),version:'v0.3.0'}});
  t.after(()=>rmSync(f.dir,{recursive:true,force:true}));
  const r=f.run();assert.equal(r.status,1);
  assert.match(r.stderr,/garden\/old: monitor ok, release v0\.3\.0 \(1111111\)/);assert.match(r.stderr,/garden\/broken: monitor FAILED/);
  const missing=f.run(4344,[join(f.dir,'missing.json')]);assert.equal(missing.status,1);assert.match(missing.stderr,/garden\/missing: unreadable account file/);
  const none=f.run(4344,[]);assert.equal(none.status,1,'nothing verified is a failure, not a vacuous pass');
  assert.match(none.stderr,/garden: no verify\.accounts configured/);
});
