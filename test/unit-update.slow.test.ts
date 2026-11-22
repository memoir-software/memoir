import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createLocalUnit} from '../src/unit-creation.ts';
import {loadSystem} from '../src/system.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {digest} from '../src/store.ts';
const command=fileURLToPath(new URL('../src/local-update.ts',import.meta.url));
const run=(args:string[])=>spawnSync(process.execPath,['--no-warnings',command,...args],{encoding:'utf8',timeout:120_000});
test('released explicit unit updater installs checkout teaching without legacy files or service activation',()=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-update-command-')),directory=join(root,'Workshop');
 const old=loadSystem().map(p=>({...p,body:p.body+(p.name==='purpose'?' Earlier fictional release.':'')}));
 createLocalUnit(directory,'workshop',{name:'Workshop',account:'Owner',endpoint:'http://127.0.0.1:8199/v1/commands'},{systemPages:old});
 const result=run(['update','--unit',directory,'--keep','2']);assert.equal(result.status,0,result.stderr);const updated=JSON.parse(result.stdout);
 assert.equal(updated.state,'updated');assert.deepEqual(updated.changedPages,['sys_purpose']);assert.equal(updated.newRelease,digest(JSON.stringify(loadSystem())));assert.equal(existsSync(updated.backup.file),true);
 assert.equal(existsSync(join(directory,'instance.sqlite')),false);assert.equal(existsSync(join(directory,'admin.json')),false);assert.equal(existsSync(join(directory,'processing-owner.json')),false);
 const e=openUnitEngine(directory,{readOnly:true});try{assert.equal(e.store.get('system')!.data.fingerprint,updated.newRelease);assert.equal(e.store.list('unit-teaching-update').length,1);}finally{e.close();}
 const again=run(['update','--unit',directory]);assert.equal(again.status,0,again.stderr);assert.deepEqual(JSON.parse(again.stdout).changedPages,[]);
});
test('unit selector refuses unsupported maintenance actions and invalid retention before target access',()=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-unit-update-usage-')),missing=join(root,'Missing');
 for(const args of [['backup','--unit',missing],['compress','--unit',missing],['pack','--unit',missing],['update','--unit',missing,'--keep','0'],['update','--unit',missing,'--keep','100'],['update','--unit']]){
  const result=run(args);assert.equal(result.status,1);assert.equal(JSON.parse(result.stderr).error,'update_usage');assert.equal(existsSync(missing),false);
 }
});
