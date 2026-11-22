import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,mkdirSync,chmodSync,writeFileSync,readFileSync,readdirSync,existsSync,statSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WorkerReadHolders} from '../src/worker-read-holder.ts';
import {stateContainerDirectory} from '../src/private-files.ts';
import {Store} from '../src/store.ts';
import {digest,row} from '../src/store.ts';
import {previewLocalRemoval,confirmLocalRemoval} from '../src/local-remove.ts';
import {makeRemovalFixture,backUp} from './removal-fixture.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';

function fixture(t:any){const root=realpathSync(mkdtempSync(join(tmpdir(),'holder-container-')));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
for(const mode of [0o700,0o755])test(`operator container ${mode.toString(8)} keeps lazy private holders and stable keys`,async t=>{
  const root=fixture(t);chmodSync(root,mode);const holders=new WorkerReadHolders(root);
  assert.deepEqual(readdirSync(root),[]);
  const first=await holders.load('fictional-session');
  assert.equal(statSync(root).mode&0o777,mode);assert.equal(statSync(join(root,'worker-read-holders')).mode&0o777,0o700);
  const file=join(root,'worker-read-holders',readdirSync(join(root,'worker-read-holders'))[0]);assert.equal(statSync(file).mode&0o777,0o600);
  assert.deepEqual(await new WorkerReadHolders(root).load('fictional-session',first.thumbprint),first);
});
for(const bad of ['writable-group','writable-world','nonowner','file','symlink-root','symlink-ancestor','loose-holder','symlink-holder'])test(`unsafe ${bad} refuses before holder generation`,async t=>{
  const base=fixture(t),container=join(base,'container');mkdirSync(container,{mode:0o755});let root=container;
  if(bad==='writable-group')chmodSync(container,0o775);
  if(bad==='writable-world')chmodSync(container,0o757);
  // Model an operator with a different uid without privileged chown or changing a real file owner.
  if(bad==='nonowner')t.mock.method(process as NodeJS.Process & {getuid:()=>number},'getuid',()=>statSync(container).uid+1);
  if(bad==='file'){root=join(base,'file');writeFileSync(root,'fictional',{mode:0o600});}
  if(bad==='symlink-root'){root=join(base,'link');symlinkSync(container,root);}
  if(bad==='symlink-ancestor'){mkdirSync(join(container,'nested'),{mode:0o755});symlinkSync(container,join(base,'link'));root=join(base,'link','nested');}
  if(bad==='loose-holder'){
    const holderDir=join(container,'worker-read-holders');
    mkdirSync(holderDir,{mode:0o700});
    chmodSync(holderDir,0o755);
    assert.equal(statSync(holderDir).mode&0o777,0o755);
  }
  if(bad==='symlink-holder'){mkdirSync(join(base,'elsewhere'),{mode:0o700});symlinkSync(join(base,'elsewhere'),join(container,'worker-read-holders'));}
  await assert.rejects(()=>new WorkerReadHolders(root).load('fictional'),/state_container_required|private_directory_required|symlink_refused/);
  if(existsSync(join(container,'worker-read-holders')))assert.deepEqual(readdirSync(join(container,'worker-read-holders')),[]);
  else assert.equal(existsSync(join(container,'worker-read-holders')),false);
});
test('an absent container is not created and validation does not repair its mode',t=>{
  const root=fixture(t);assert.throws(()=>stateContainerDirectory(join(root,'absent')),{code:'ENOENT'});
  chmodSync(root,0o777);assert.throws(()=>stateContainerDirectory(root),/state_container_required/);assert.equal(statSync(root).mode&0o777,0o777);
});
test('removal previews and applies only selected holders in a readable credential container',async t=>{
  const f=await makeRemovalFixture();t.after(()=>rmSync(f.parent,{recursive:true,force:true}));
  const container=join(f.parent,'credentials');mkdirSync(container,{mode:0o755});chmodSync(container,0o755);
  const provider=join(container,'chatgpt');mkdirSync(provider,{mode:0o700});writeFileSync(join(provider,'fictional.json'),'FICTIONAL PROVIDER MATERIAL',{mode:0o600});
  const holders=new WorkerReadHolders(container),selected='selected-session-route',surviving='surviving-session-route';
  await holders.load(selected);await holders.load(surviving);
  const holderDir=join(container,'worker-read-holders'),selectedPath=join(holderDir,digest(selected)+'.json'),survivingPath=join(holderDir,digest(surviving)+'.json'),survivor=readFileSync(survivingPath);
  // Inventory covers both supported record families, with explicit memoir ownership.
  const store=new Store(f.database);try{store.put(row('worker-remote',selected,f.a.memoir,{holder:'fictional-selected'}));store.put(row('worker-reading-route','surviving-route',f.b.memoir,{holderKey:surviving}));}finally{store.close();}
  const processing=join(f.parent,'processing.json');writeFileSync(processing,JSON.stringify({...fixtureConfig,ordinaryMemoirs:[f.a.memoir,f.b.memoir],privateStateRoot:container}),{mode:0o600});
  const preview=()=>previewLocalRemoval(f.directory,f.a.memoir,f.a.token,{processing,reading:null,authority:null});
  chmodSync(container,0o775);assert.throws(preview,/state_container_required/);chmodSync(container,0o755);
  chmodSync(survivingPath,0o644);assert.throws(preview,/private_file_required/);chmodSync(survivingPath,0o600);
  const orphan=join(holderDir,'unknown.json');writeFileSync(orphan,'fictional orphan',{mode:0o600});assert.throws(preview,/removal_orphan_holder/);rmSync(orphan);
  const p=preview();assert.equal(existsSync(selectedPath),true);assert.deepEqual(readFileSync(survivingPath),survivor);
  assert.equal(confirmLocalRemoval(f.directory,f.a.token,p.token,f.name,backUp(f.directory),true).status,'complete');
  assert.equal(existsSync(selectedPath),false);assert.deepEqual(readFileSync(survivingPath),survivor);
  assert.equal(readFileSync(join(provider,'fictional.json'),'utf8'),'FICTIONAL PROVIDER MATERIAL');assert.deepEqual(readdirSync(provider),['fictional.json']);
  assert.equal(statSync(container).mode&0o777,0o755);assert.equal(statSync(provider).mode&0o777,0o700);assert.equal(statSync(join(provider,'fictional.json')).mode&0o777,0o600);
  assert.deepEqual(JSON.parse(readFileSync(processing,'utf8')).ordinaryMemoirs,[f.b.memoir]);
});
