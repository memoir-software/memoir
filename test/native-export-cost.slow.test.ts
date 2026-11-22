import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,mkdirSync,readFileSync,writeFileSync,existsSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {prepareCurrentPages,prepareRetainedEvidence} from '../tools/current-pages-cost.ts';
import {prepareExportCost} from '../tools/readable-export-cost.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {holdUnitForRestore} from '../src/unit.ts';
import {exportReadable,fileDigest} from '../src/readable-export.ts';
import {digest,row,id} from '../src/store.ts';

const root=()=>realpathSync(mkdtempSync(join(tmpdir(),'memoir-native-export-')));
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const run=(tool:string,args:string[])=>{
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('../'+tool,import.meta.url)),...args],{encoding:'utf8',timeout:120_000});
  assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
};
test('actual current-page and retained-evidence cost producers reopen native units in their real workers',()=>{
  const dir=root(),pages=join(dir,'pages'),history=join(dir,'history');mkdirSync(pages);mkdirSync(history);
  prepareCurrentPages(pages,31);prepareRetainedEvidence(history,3/8);
  for(const path of [pages,history]){
    const f=json(join(path,'Fixture.json')),e=openUnitEngine(join(path,'unit'));
    try{
      assert.deepEqual(e.store.list('memoir').map(m=>m.data.kind).sort(),['editor','ordinary','system']);
      assert.equal(e.currentPagesForAccount(f.credential).pages.length,path===pages?31:1);
      assert.equal(e.store.list('source').length,path===pages?0:1);
      assert.equal(e.store.list('revision',{memoir:f.memoir}).length,path===pages?32:2);
    }finally{e.close();}
    const current=run('tools/current-pages-cost.ts',['--worker',path,'current']);assert.ok(current.jsonBytes>0);
    const complete=run('tools/current-pages-cost.ts',['--worker',path,'complete']);assert.ok(complete.files>0);
  }
});
test('native local export keeps exact history/evidence and rejects database selection, private scopes, revoked credentials and held placement',async()=>{
  const dir=root();prepareExportCost(dir,2,true);const f=json(join(dir,'Fixture.json')),unit=join(dir,'unit'),e=openUnitEngine(unit);
  const connection=join(dir,'Local.json');writeFileSync(connection,JSON.stringify({unit:'unit',credential:f.credential}),{mode:0o600});
  const hidden='PRIVATE-EDITOR-SENTINEL';let expected:any;
  try{
    e.store.put(row('source',id('s'),e.store.unit!.editor.scope,{description:hidden,content:hidden}));
    expected=JSON.parse(JSON.stringify(e.exportForAccount(f.credential)));assert.equal(expected.pages.length,101);assert.equal(expected.sources.length,213);
    const before={sessions:e.store.list('session'),credits:e.store.db.prepare('SELECT * FROM credits').all(),events:e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()},family=['unit.sqlite','unit.sqlite-wal'].filter(name=>existsSync(join(unit,name))).map(name=>[name,fileDigest(join(unit,name))]);
    const complete=await exportReadable(connection,join(dir,'local'));assert.equal(complete.snapshotSha256,fileDigest(join(dir,'local','Snapshot.json')));
    assert.deepEqual(json(join(dir,'local','Snapshot.json')),expected);assert.doesNotMatch(JSON.stringify(expected),new RegExp(hidden));
    assert.deepEqual({sessions:e.store.list('session'),credits:e.store.db.prepare('SELECT * FROM credits').all(),events:e.store.db.prepare('SELECT COUNT(*) AS n FROM events').get()},before);assert.deepEqual(family.map(([name])=>[name,fileDigest(join(unit,name))]),family);assert.equal(statSync(join(dir,'local')).mode&0o777,0o700);
    const cli=run('src/readable-export.ts',[connection,join(dir,'cli')]);assert.equal(cli.memoir,f.memoir);
    for(const [name,value] of Object.entries({database:{database:join(unit,'unit.sqlite'),credential:f.credential},mixed:{unit,credential:f.credential,database:join(unit,'unit.sqlite')},remoteMixed:{unit,credential:f.credential,endpoint:'http://127.0.0.1:1/v1/commands'},unknown:{unit,credential:f.credential,other:true},missing:{unit:join(dir,'absent'),credential:f.credential}})){
      const config=join(dir,name+'.json'),dest=join(dir,'failed-'+name);writeFileSync(config,JSON.stringify(value),{mode:0o600});
      await assert.rejects(exportReadable(config,dest));assert.ok(existsSync(join(dest,'Failed.txt')));assert.ok(!existsSync(join(dest,'Complete.json')));
    }
    await assert.rejects(exportReadable(connection,join(dir,'private'),e.store.unit!.editor.scope));
    const credential=e.store.get(digest(f.credential))!;credential.state='revoked';e.store.put(credential);
    await assert.rejects(exportReadable(connection,join(dir,'revoked')));credential.state='active';e.store.put(credential);
  }finally{e.close();}
  const descriptorPath=join(unit,'unit.json'),descriptor=json(descriptorPath),original=readFileSync(descriptorPath);writeFileSync(descriptorPath,JSON.stringify({...descriptor,generation:descriptor.generation+1}));
  await assert.rejects(exportReadable(connection,join(dir,'changed-descriptor')));assert.ok(!existsSync(join(dir,'changed-descriptor','Complete.json')));writeFileSync(descriptorPath,original);
  holdUnitForRestore(unit,{memoir:descriptor.memoir,generation:descriptor.generation,operation:'held-export',processesStopped:true});
  await assert.rejects(exportReadable(connection,join(dir,'held')));assert.ok(!existsSync(join(dir,'held','Complete.json')));
});
test('actual growing-evidence worker and transfer CLI export native fixtures locally',()=>{
  const dir=root(),growth=join(dir,'growth'),transfer=join(dir,'transfer');mkdirSync(growth);prepareExportCost(growth,2,false);
  const exported=run('tools/readable-export-cost.ts',['worker',growth,'local']);assert.equal(exported.checksumVerified,true);
  const prepared=run('tools/readable-transfer-cost.ts',['prepare',transfer,'1']);assert.equal(prepared.count,1);
  const local=run('tools/readable-transfer-cost.ts',['client',transfer,'local','local']);assert.equal(local.checksumVerified,true);
  const remote=run('tools/readable-transfer-cost.ts',['run',transfer,'gzip-small','0','gzip']);assert.equal(remote.status,0);assert.equal(remote.checksumVerified,true);assert.equal(remote.observation.failures,0);
});
