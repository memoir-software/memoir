import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync,readdirSync,unlinkSync} from 'node:fs';import {join} from 'node:path';import {hostname} from 'node:os';
import {previewLocalRemoval,confirmLocalRemoval,cancelLocalRemoval} from '../src/local-remove.ts';
import {inspectLocalInstance,listLocalMemoirs} from '../src/local-admin.ts';
import {exportLocalBackup,restoreLocalBackup} from '../src/local-backup.ts';
import {Store,digest,row} from '../src/store.ts';import {readText,validateContent} from '../src/content.ts';
import {makeRemovalFixture,selectedCanary,sharedCanary,backUp} from './removal-fixture.ts';
import {removalMarker} from '../src/removal-maintenance.ts';
const none={processing:null,reading:null,authority:null};
const open=(f:Awaited<ReturnType<typeof makeRemovalFixture>>)=>new Store(f.database);
const preview=(f:Awaited<ReturnType<typeof makeRemovalFixture>>)=>previewLocalRemoval(f.directory,f.a.memoir,f.a.token,none);
const confirm=(f:Awaited<ReturnType<typeof makeRemovalFixture>>,p:ReturnType<typeof preview>,backup=backUp(f.directory),hooks={})=>confirmLocalRemoval(f.directory,f.a.token,p.token,f.name,backup,true,hooks);

test('raw removal erases selected sources and unreferenced text while preserving the deliberate receiving copy exactly',async()=>{
 const f=await makeRemovalFixture(),s=open(f),survivor=s.list('source',{memoir:f.b.memoir}),history=s.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(f.b.memoir);s.close();
 assert.equal(confirm(f,preview(f)).status,'complete');const after=open(f);try{
  assert.equal(after.get(f.a.memoir),undefined);assert.deepEqual(after.list('source',{memoir:f.b.memoir}),survivor);assert.deepEqual(after.db.prepare('SELECT * FROM events WHERE memoir=? ORDER BY seq').all(f.b.memoir),history);
  assert.equal(after.get(f.sourceIds.copied)!.data.content,sharedCanary);const texts=after.db.prepare('SELECT hex(hash) hash FROM content').all().map(r=>readText(after.db,String(r.hash).toLowerCase()));assert.ok(!texts.includes(selectedCanary));assert.ok(texts.includes(sharedCanary));validateContent(after.db);
 }finally{after.close();}
 assert.equal(readFileSync(f.database).includes(Buffer.from(selectedCanary.slice(0,60))),false);assert.equal(listLocalMemoirs(f.directory).memoirs.length,1);
 const bundle=join(f.parent,'backup'),restored=join(f.parent,'restored');exportLocalBackup(f.directory,bundle);restoreLocalBackup(bundle,restored);assert.equal(inspectLocalInstance(restored).initialization,'complete');
});
test('confirmation binds current owner, exact name, unchanged state and stopped-process assertion',async()=>{
 const f=await makeRemovalFixture(),p=preview(f),backup=backUp(f.directory);
 assert.throws(()=>confirmLocalRemoval(f.directory,f.a.token,p.token,'Wrong',backup,true),{code:'removal_confirmation'});
 assert.throws(()=>confirmLocalRemoval(f.directory,'wrong',p.token,f.name,backup,true),{code:'removal_confirmation'});
 assert.throws(()=>confirmLocalRemoval(f.directory,f.a.token,p.token,f.name,backup,false),{code:'removal_processes_not_stopped'});
 const s=open(f);s.put(row('source','changed',f.b.memoir,{description:'Synthetic intervening source',content:'Changed state',captured:new Date().toISOString(),origin:'fictional'},f.ba.account));s.close();assert.throws(()=>confirm(f,p,backup),{code:'removal_state_changed'});
});
test('checked backup must have matching bytes and exactly the previewed state',async()=>{
 const f=await makeRemovalFixture(),p=preview(f);for(const name of ['missing.sqlite','../instance.sqlite'])assert.throws(()=>confirm(f,p,name),{code:'removal_backup_required'});
 const backup=backUp(f.directory),file=join(f.directory,'backups',backup),original=readFileSync(file+'.sha256','utf8');assert.equal(preview(f).backups.matchingCurrentState,backup);
 writeFileSync(file+'.sha256','0'.repeat(64)+'  '+backup+'\n');assert.throws(()=>confirm(f,preview(f),backup),{code:'removal_backup_checksum'});writeFileSync(file+'.sha256',original);
 const s=open(f);s.put(row('source','changed',f.b.memoir,{description:'Synthetic source',content:'Later raw state',captured:new Date().toISOString(),origin:'fictional'},f.ba.account));s.close();assert.throws(()=>confirm(f,preview(f),backup),{code:'removal_backup_stale'});assert.equal(confirm(f,preview(f)).status,'complete');
});
for(const [stage,hooks]of [['file',{beforeFile:()=>{throw Error('injected');}}],['checkpoint',{beforeCheckpoint:()=>{throw Error('injected');}}],['content',{beforeContentErase:()=>{throw Error('injected');}}]] as const)test(`raw removal ${stage} failure retains an authenticated resumable guard`,async()=>{
 const f=await makeRemovalFixture(),p=preview(f);assert.throws(()=>confirm(f,p,backUp(f.directory),hooks),/injected/);assert.equal(existsSync(join(f.directory,removalMarker)),true);assert.equal(confirm(f,p).status,'complete');assert.equal(existsSync(join(f.directory,removalMarker)),false);
});
test('changed postcommit plan cannot erase an unrelated target',async()=>{
 const f=await makeRemovalFixture(),p=preview(f),target=join(f.parent,'unrelated');writeFileSync(target,'keep',{mode:0o600});assert.throws(()=>confirm(f,p,backUp(f.directory),{beforeFile:()=>{throw Error('injected');}}),/injected/);
 const path=join(f.directory,removalMarker),original=readFileSync(path),marker=JSON.parse(original.toString());marker.files.push({path:target,before:digest(readFileSync(target).toString('base64')),after:null,kind:'delete'});writeFileSync(path,JSON.stringify(marker));assert.throws(()=>confirm(f,p),{code:'removal_confirmation'});assert.equal(readFileSync(target,'utf8'),'keep');writeFileSync(path,original);confirm(f,p);
});
test('expired uncommitted marker cancels safely; malformed ownership cannot be asserted away',async t=>{
 const f=await makeRemovalFixture(),p=preview(f),marker=join(f.directory,removalMarker);writeFileSync(marker,readFileSync(join(f.directory,'memoir-removal-preview.json')),{mode:0o600});
 const owner=join(f.directory,'processing-owner.json');writeFileSync(owner,JSON.stringify({operation:'recovery',host:hostname(),token:'fictional',pid:'not-a-pid',started:new Date().toISOString()}),{mode:0o600});assert.throws(()=>cancelLocalRemoval(f.directory,f.a.token,p.token,f.name),{code:'removal_owner_unknown'});unlinkSync(owner);
 t.mock.method(Date,'now',()=>Date.parse(p.expires)+1);assert.throws(()=>confirm(f,p),{code:'removal_confirmation_expired'});assert.equal(cancelLocalRemoval(f.directory,f.a.token,p.token,f.name).status,'cancelled_before_erasure');const s=open(f);assert.ok(s.get(f.a.memoir));s.close();
});
