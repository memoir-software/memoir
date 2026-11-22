import test from 'node:test';
import {releasedLocalStorage} from './released-local-storage.ts';
import {delegatedAdmin} from '../src/delegated-admin.ts';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {chmodSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {Engine} from '../src/engine/core.ts';
import {openUnitEngine} from '../src/unit-engine.ts';
import {digest,Store} from '../src/store.ts';
import {instanceSnapshot} from '../src/backup.ts';
import {activateLocalBackup,exportLocalBackup,inspectLocalBackup,restoreLocalBackup} from '../src/local-backup.ts';
import {inspectLocalInstance} from '../src/local-admin.ts';
import {prepare} from './helpers.ts';
const root=fileURLToPath(new URL('../',import.meta.url)),cli=join(root,'src/local-backup.ts'),admin=join(root,'src/local-admin.ts');
const key=()=>crypto.randomUUID(),hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function run(file:string,args:string[],prefix:string[]=[],env=process.env){return spawnSync(process.execPath,[...prefix,file,...args],{cwd:tmpdir(),env,encoding:'utf8',timeout:120_000});}
function success(result:ReturnType<typeof run>){assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);}
function fixture(){
 const dir=mkdtempSync(join(realpathSync(process.env.MEMOIR_LOCAL_BACKUP_EVIDENCE??tmpdir()),'local-restore-'));
 const source=join(dir,'Original memoir'),bundle=join(dir,'Private bundle'),target=join(dir,'Recovered memoir');
 const raw=releasedLocalStorage(source),info={...raw.info,connection:raw.connection};
 const connection=JSON.parse(readFileSync(info.connection,'utf8'));
 return {dir,source,bundle,target,info,connection};
}
function snapshot(directory:string){const db=new DatabaseSync(join(directory,'instance.sqlite'),{readOnly:true});try{db.exec('BEGIN');return instanceSnapshot(db).tables;}finally{db.close();}}
function originalRows(before:ReturnType<typeof snapshot>,after:ReturnType<typeof snapshot>){
 for(const [name,rows] of Object.entries(before))if(name!=='config')assert.deepEqual(after[name as keyof typeof after],rows,name);
 const config=new Map(after.config.map(r=>[r[0],r[1]]));for(const [name,value] of before.config)assert.equal(config.get(name),value,String(name));
 assert.ok([...config.keys()].filter(k=>!before.config.some(r=>r[0]===k)).every(k=>String(k).startsWith('restore-')));
}
function localBytes(directory:string){return Object.fromEntries(['admin.json','connection.json','initialization.json'].map(name=>[name,readFileSync(join(directory,name))]));}
function resign(bundle:string){
 const path=join(bundle,'bundle.json'),p=JSON.parse(readFileSync(path,'utf8'));
 for(const name of Object.keys(p.bundle.files))p.bundle.files[name]=hash(readFileSync(join(bundle,name)));
 p.checksum=digest(JSON.stringify(p.bundle));writeFileSync(path,JSON.stringify(p),{mode:0o600});
}
function mutateJSON(path:string,mutate:(v:any)=>void){const value=JSON.parse(readFileSync(path,'utf8'));mutate(value);writeFileSync(path,JSON.stringify(value),{mode:0o600});}

test('released batch commands preserve all durable rows, local files, private modes and explicit hold',()=>{
 const f=fixture(),before=snapshot(f.source),locals=localBytes(f.source);
 const exported=success(run(cli,['export',f.source,f.bundle]));
 const inspected=success(run(cli,['inspect',f.bundle]));assert.deepEqual(inspected,exported);
 const restored=success(run(cli,['restore',f.bundle,f.target]));assert.equal(restored.validation,'restored-database');assert.equal(restored.state,'held_for_host_review');
 assert.equal(restored.databaseChecksum,exported.databaseChecksum);assert.equal(restored.bundleChecksum,exported.bundleChecksum);
 assert.deepEqual(localBytes(f.target),locals);originalRows(before,snapshot(f.target));originalRows(before,snapshot(f.source));
 for(const directory of [f.bundle,f.target]){assert.equal(lstatSync(directory).mode&0o777,0o700);for(const name of readdirSync(directory))assert.equal(lstatSync(join(directory,name)).mode&0o777,0o600,name);}
 const status=success(run(admin,['inspect',f.target]));assert.equal(status.restoreHeld,true);assert.equal(status.memoir,f.info.memoir);
 const held=new DatabaseSync(join(f.target,'instance.sqlite'),{readOnly:true});try{assert.ok(held.prepare("SELECT value FROM config WHERE key='restore-hold'").get());}finally{held.close();}
 for(const args of [['activate',f.target,restored.databaseChecksum],['activate',f.target,restored.databaseChecksum,'--source-stopped'],['activate',f.target,'wrong','--source-stopped','--recovery-reviewed']])assert.equal(run(cli,args).status,1);
 assert.equal(inspectLocalInstance(f.target).initialization,'complete');
 const activated=success(run(cli,['activate',f.target,restored.databaseChecksum,'--recovery-reviewed','--source-stopped']));assert.equal(activated.workersStarted,false);
 originalRows(before,snapshot(f.target));assert.equal((inspectLocalInstance(f.target) as any).restoreHeld,false);
 const store=new Store(join(f.target,'instance.sqlite'),{readOnly:true});try{assert.equal(store.get(digest(f.connection.credential))?.data.account,f.info.account);}finally{store.close();}
 assert.throws(()=>new (Engine as any)(join(f.target,'instance.sqlite')),{code:'unit_descriptor_required'});
 assert.ok(!JSON.stringify({exported,inspected,restored,status,activated}).includes(f.connection.credential));
});

test('original teaching provenance and optional ownership survive without weakening other holds',()=>{
 const f=fixture();mutateJSON(join(f.source,'admin.json'),m=>m.teaching='historical-teaching-fingerprint');
 const owner=Buffer.from('malformed ownership must remain\n');writeFileSync(join(f.source,'processing-owner.json'),owner,{mode:0o600});unlinkSync(join(f.source,'initialization.json'));
 const db=new DatabaseSync(join(f.source,'instance.sqlite'));db.prepare("INSERT INTO config VALUES('integrity-halt',?)").run('{"retained":"fault"}');db.close();
 const result=exportLocalBackup(f.source,f.bundle);assert.equal(result.ownershipRetained,true);restoreLocalBackup(f.bundle,f.target);
 assert.deepEqual(readFileSync(join(f.target,'processing-owner.json')),owner);assert.equal(existsSync(join(f.target,'initialization.json')),false);
 assert.equal((inspectLocalInstance(f.target) as any).teachingMatchesCheckout,true);
 activateLocalBackup(f.target,result.databaseChecksum,{sourceStopped:true,recoveryReviewed:true});
 assert.equal((inspectLocalInstance(f.target) as any).integrityHeld,true);
 const clean=fixture();writeFileSync(join(clean.source,'processing-owner.json'),owner,{mode:0o600});
 const saved=exportLocalBackup(clean.source,clean.bundle);restoreLocalBackup(clean.bundle,clean.target);activateLocalBackup(clean.target,saved.databaseChecksum,{sourceStopped:true,recoveryReviewed:true});
});

test('database-only archives and incomplete, changed or unknown bundle files are refused honestly',()=>{
 const f=fixture();exportLocalBackup(f.source,f.bundle);
 const legacy=run(cli,['restore',join(f.bundle,'database.json'),f.target]);assert.equal(legacy.status,1);assert.match(legacy.stderr,/Database-only archives lack local connection credentials/);assert.equal(existsSync(f.target),false);
 writeFileSync(join(f.bundle,'unexpected.json'),'outside file',{mode:0o600});assert.throws(()=>inspectLocalBackup(f.bundle),{code:'local_backup_files'});unlinkSync(join(f.bundle,'unexpected.json'));
 mutateJSON(join(f.bundle,'connection.json'),c=>c.credential='DO_NOT_PRINT_SECRET');assert.throws(()=>inspectLocalBackup(f.bundle),{code:'local_backup_file_checksum'});
 const refused=run(cli,['restore',f.bundle,f.target]);assert.equal(refused.status,1);assert.doesNotMatch(refused.stdout+refused.stderr,/DO_NOT_PRINT_SECRET/);assert.equal(existsSync(f.target),false);
 resign(f.bundle);assert.throws(()=>inspectLocalBackup(f.bundle),{code:'instance_manifest_mismatch'});
 unlinkSync(join(f.bundle,'connection.json'));assert.throws(()=>inspectLocalBackup(f.bundle),{code:'local_backup_files'});
});

test('recomputed file hashes do not accept a different valid account or misleading database path',()=>{
 const f=fixture(),other=JSON.parse(readFileSync(new URL('./fixtures/v0325-founded.json',import.meta.url),'utf8')).scenario.replacement.token;
 exportLocalBackup(f.source,f.bundle);const path=join(f.bundle,'connection.json'),original=readFileSync(path);
 for(const change of [(c:any)=>c.credential=other,(c:any)=>c.database='../instance.sqlite',(c:any)=>c.providerSecret='DO_NOT_PRINT_PROVIDER']){
  writeFileSync(path,original);mutateJSON(path,change);resign(f.bundle);
  const result=run(cli,['restore',f.bundle,f.target]);assert.equal(result.status,1);assert.equal(existsSync(f.target),false);assert.doesNotMatch(result.stdout+result.stderr,/DO_NOT_PRINT_PROVIDER/);
 }
 writeFileSync(path,original);mutateJSON(join(f.bundle,'admin.json'),m=>m.index='p_different');resign(f.bundle);
 assert.throws(()=>inspectLocalBackup(f.bundle),{code:'instance_manifest_mismatch'});
 const manifest=join(f.bundle,'admin.json'),founded=readFileSync(join(f.source,'admin.json'));
 for(const [change,code] of [[(m:any)=>m.writing=m.guidance,'instance_manifest_mismatch'],[(m:any)=>m.writing='m_missing','instance_manifest_mismatch'],[(m:any)=>m.extra='unexpected','invalid_private_manifest']] as const){
  writeFileSync(manifest,founded);mutateJSON(manifest,change);resign(f.bundle);assert.throws(()=>inspectLocalBackup(f.bundle),{code});
 }
 // Instances initialized before writing guidance (#790) have no writing key.
 writeFileSync(manifest,founded);mutateJSON(manifest,m=>{assert.equal(typeof m.writing,'string');delete m.writing;});resign(f.bundle);
 assert.equal(inspectLocalBackup(f.bundle).memoir,f.info.memoir);
});

test('format, checksum, directory privacy and occupied destinations fail without overwrite',()=>{
 const f=fixture();exportLocalBackup(f.source,f.bundle);const record=join(f.bundle,'bundle.json'),original=readFileSync(record);
 mutateJSON(record,p=>p.bundle.state='partial');assert.throws(()=>inspectLocalBackup(f.bundle),{code:'local_backup_format'});
 writeFileSync(record,original);mutateJSON(record,p=>p.checksum='wrong');assert.throws(()=>inspectLocalBackup(f.bundle),{code:'local_backup_checksum'});writeFileSync(record,original);
 chmodSync(record,0o644);assert.throws(()=>inspectLocalBackup(f.bundle),{code:'private_file_required'});chmodSync(record,0o600);
 chmodSync(f.bundle,0o755);assert.throws(()=>inspectLocalBackup(f.bundle),{code:'private_directory_required'});chmodSync(f.bundle,0o700);
 mkdirSync(f.target,{mode:0o700});assert.equal(run(cli,['restore',f.bundle,f.target]).status,1);assert.deepEqual(readdirSync(f.target),[]);
 assert.equal(run(cli,['export',f.source,f.bundle]).status,1);assert.deepEqual(readFileSync(record),original);
 const occupied=join(f.dir,'existing file');writeFileSync(occupied,'keep this',{mode:0o600});assert.equal(run(cli,['restore',f.bundle,occupied]).status,1);assert.equal(readFileSync(occupied,'utf8'),'keep this');
});

test('source, bundle, destination and ancestor symlinks are refused',()=>{
 const f=fixture();exportLocalBackup(f.source,f.bundle);
 const alias=join(f.dir,'alias');symlinkSync(f.dir,alias);assert.throws(()=>exportLocalBackup(join(alias,'Original memoir'),join(f.dir,'unused')),{code:'symlink_refused'});
 assert.throws(()=>restoreLocalBackup(f.bundle,join(alias,'recovered')),{code:'symlink_refused'});
 symlinkSync(join(f.dir,'absent'),f.target);assert.throws(()=>restoreLocalBackup(f.bundle,f.target),{code:'symlink_refused'});
 const name=join(f.bundle,'connection.json'),saved=join(f.dir,'saved-connection.json');renameSync(name,saved);symlinkSync(saved,name);
 assert.throws(()=>inspectLocalBackup(f.bundle),{code:'symlink_refused'});
 const sourceConnection=join(f.source,'connection.json');unlinkSync(sourceConnection);symlinkSync(saved,sourceConnection);
 assert.throws(()=>exportLocalBackup(f.source,join(f.dir,'another')),{code:'symlink_refused'});
});

function preload(f:ReturnType<typeof fixture>,text:string){const path=join(f.dir,'inject.mjs');writeFileSync(path,text,{mode:0o600});return ['--import',pathToFileURL(path).href];}
test('changed source metadata cannot receive a completed batch marker',()=>{
 const f=fixture(),before=snapshot(f.source),prefix=preload(f,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const old=fs.readFileSync;let n=0;fs.readFileSync=(p,...args)=>{const out=old(p,...args);if(String(p)===${JSON.stringify(join(f.source,'connection.json'))}&&++n===2)return Buffer.from(JSON.stringify({database:'instance.sqlite',credential:'FICTIONAL_CHANGED_SECRET'}));return out;};syncBuiltinESMExports();`);
 const result=run(cli,['export',f.source,f.bundle],prefix);assert.equal(result.status,1);assert.match(result.stderr,/local_backup_source_changed/);assert.doesNotMatch(result.stderr,/FICTIONAL_CHANGED_SECRET/);
 assert.equal(existsSync(join(f.bundle,'database.json')),true);assert.equal(existsSync(join(f.bundle,'bundle.json')),false);originalRows(before,snapshot(f.source));
});

test('actual file-write failures retain held partial restores and partial batches',()=>{
 for(const action of ['export','restore']){
  const f=fixture();if(action==='restore')exportLocalBackup(f.source,f.bundle);const target=action==='export'?f.bundle:f.target;
  const prefix=preload(f,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const old=fs.openSync;fs.openSync=(p,...args)=>{if(String(p)===${JSON.stringify(join(target,'connection.json'))})throw Object.assign(new Error('PRIVATE_FAILURE_CONTENT'),{code:'EIO'});return old(p,...args);};syncBuiltinESMExports();`);
  const result=run(cli,action==='export'?['export',f.source,f.bundle]:['restore',f.bundle,f.target],prefix);assert.equal(result.status,1);assert.match(result.stderr,/EIO/);assert.doesNotMatch(result.stderr,/PRIVATE_FAILURE_CONTENT/);
  assert.equal(existsSync(join(target,action==='export'?'bundle.json':'admin.json')),false);
  assert.ok(readdirSync(target).length>0);
  if(action==='restore'){assert.equal(inspectLocalInstance(f.target).initialization,'incomplete');assert.throws(()=>new (Engine as any)(join(f.target,'instance.sqlite')),{code:'unit_descriptor_required'});}
  assert.equal(run(cli,action==='export'?['export',f.source,f.bundle]:['restore',f.bundle,f.target]).status,1);
 }
});

test('post-publication sync failure leaves inspectable complete output without overwrite',()=>{
 const f=fixture(),prefix=preload(f,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const old=fs.openSync;fs.openSync=(p,...args)=>{if(String(p)===${JSON.stringify(f.bundle)}&&fs.existsSync(${JSON.stringify(join(f.bundle,'bundle.json'))}))throw Object.assign(new Error('sync failed'),{code:'EIO'});return old(p,...args);};syncBuiltinESMExports();`);
 assert.equal(run(cli,['export',f.source,f.bundle],prefix).status,1);assert.equal(inspectLocalBackup(f.bundle).state,'complete');assert.equal(run(cli,['export',f.source,f.bundle]).status,1);
});

test('raw backup does not infer writer authority or a native descriptor from legacy files',()=>{
 const f=fixture(),result=exportLocalBackup(f.source,f.bundle);restoreLocalBackup(f.bundle,f.target);
 activateLocalBackup(f.target,result.databaseChecksum,{sourceStopped:true,recoveryReviewed:true});
 assert.equal(existsSync(join(f.target,'unit.json')),false);
 assert.throws(()=>new (Engine as any)(join(f.target,'instance.sqlite')),{code:'unit_descriptor_required'});
});
