import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';

const prune=fileURLToPath(new URL('../deploy/prune-releases.sh',import.meta.url));
const plist=(label:string,body:string)=>`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${label}</string>${body}</dict></plist>
`;

test('Mac pruning keeps an old release, and its dependencies, while a LaunchAgent names it (#1020)',()=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir agents-')),releases=join(dir,'Application Support/releases'),deps=join(dir,'Application Support/deps'),agents=join(dir,'LaunchAgents');
  const rel=Array.from({length:8},(_,i)=>join(releases,String(i).repeat(40))),dep=rel.map((_,i)=>`node-${i}`);
  const now=Date.now()/1000;mkdirSync(agents,{recursive:true});
  rel.forEach((r,i)=>{mkdirSync(join(r,'next'),{recursive:true});mkdirSync(join(deps,dep[i]!,'node_modules'),{recursive:true});
    symlinkSync(join(deps,dep[i]!,'node_modules'),join(r,'next/node_modules'));
    writeFileSync(join(r,'.verified'),'');utimesSync(join(r,'.verified'),now-3600*(8-i),now-3600*(8-i));});
  // A fictional independent server: its reader runs from the oldest release,
  // its processor from the second oldest. Neither is running now.
  writeFileSync(join(agents,'org.memoir.local.fictional.reader.plist'),plist('org.memoir.local.fictional.reader',
    `<key>ProgramArguments</key><array><string>/opt/fictional/node</string><string>${rel[0]}/next/src/memory-service.ts</string></array>`));
  writeFileSync(join(agents,'org.memoir.local.fictional.process.plist'),plist('org.memoir.local.fictional.process',
    `<key>WorkingDirectory</key><string>${rel[1]}/next</string>`));
  // An unrelated agent and a non-plist file name nothing that keeps a release.
  writeFileSync(join(agents,'org.example.other.plist'),plist('org.example.other','<key>Program</key><string>/usr/bin/true</string>'));
  writeFileSync(join(agents,'notes.txt'),`${rel[2]}/next`);
  const run=()=>{const r=spawnSync('bash',[prune,releases,rel[7]!],{encoding:'utf8',env:{...process.env,MEMOIR_LAUNCH_AGENTS:agents}});assert.equal(r.status,0,r.stderr);
    return [rel.map(r=>existsSync(r)?1:0).join(''),dep.map(d=>existsSync(join(deps,d))?1:0).join('')];};
  try{
    if(process.platform==='darwin'){
      const binary=spawnSync('plutil',['-convert','binary1',join(agents,'org.memoir.local.fictional.process.plist')]);assert.equal(binary.status,0,'a binary plist is read too');}
    assert.deepEqual(run(),['11011111','11011111'],'both releases the agents name stay with their dependencies; the unreferenced old one goes');
    rmSync(join(agents,'org.memoir.local.fictional.reader.plist'));
    assert.deepEqual(run(),['01011111','01011111'],'once its agent is removed, the release and its dependencies go');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
