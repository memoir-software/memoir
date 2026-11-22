import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createLocalUnit} from '../src/unit-creation.ts';
import {unitHostDirectory} from '../src/unit.ts';
import {installationInventory} from '../src/installation-capture.ts';
import {fixtureTeaching} from './helpers.ts';

const cli=fileURLToPath(new URL('../src/installation-capture-cli.ts',import.meta.url));
function fixture(){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-capture-cli-'))),source=join(root,'source');
 mkdirSync(source,{mode:0o700});const rootsFile=join(root,'roots.json');
 writeFileSync(rootsFile,JSON.stringify({selected:source}),{mode:0o600});
 return {root,source,rootsFile,destination:join(root,'capture')};
}
function command(args:string[],guard?:string){
 const result=spawnSync(process.execPath,[...(guard?['--import',guard]:[]),cli,...args],{encoding:'utf8',timeout:120_000});
 assert.ifError(result.error);return result;
}
function success(args:string[],guard?:string){const r=command(args,guard);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
function refusal(args:string[],code:string){const r=command(args);assert.equal(r.status,1,r.stderr);assert.equal(r.stdout,'');assert.ok(r.stderr.includes(`"error":"${code}"`),r.stderr);return r;}

test('private CLI preserves a selected new unit, host catalog and stopped runtime WAL family, leaving sibling content unopened',()=>{
 const f=fixture(),unit=join(f.source,'workshop'),sibling=join(f.source,'sibling');
 const created=createLocalUnit(unit,'workshop',{name:'Fictional workshop',account:'Fictional owner',endpoint:'http://127.0.0.1:8199/v1/commands'},{systemPages:fixtureTeaching});
 const other=createLocalUnit(sibling,'sibling',{name:'Fictional sibling',account:'Other owner',endpoint:'http://127.0.0.1:8198/v1/commands'},{systemPages:fixtureTeaching});
 assert.notEqual(created.memoir,other.memoir);
 // Outside declared roots: even a corrupt sibling cannot make capture open it.
 writeFileSync(join(sibling,'unit.sqlite'),'corrupt sibling content');
 const runtime=join(f.root,'runtime');mkdirSync(runtime,{mode:0o700});
 const database=join(runtime,'retained.sqlite');
 const producer=spawnSync(process.execPath,['--input-type=module','-e',`import {DatabaseSync} from 'node:sqlite'; process.umask(0o077); const db=new DatabaseSync(process.argv[1]); db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE retained (value TEXT); INSERT INTO retained VALUES ('fictional pending output')"); process.exit(0);`,database],{encoding:'utf8',timeout:120_000});
 assert.ifError(producer.error);assert.equal(producer.status,0,producer.stderr);
 for(const suffix of ['','-wal','-shm'])assert.ok(existsSync(database+suffix));
 writeFileSync(join(runtime,'unknown.bin'),Buffer.from([0,255,4,7]),{mode:0o600});
 writeFileSync(join(runtime,'pending.json'),'fictional held input and undelivered output',{mode:0o600});
 mkdirSync(join(runtime,'empty'),{mode:0o700});
 const roots={workshop:unit,'host-catalog':unitHostDirectory(unit),runtime};
 writeFileSync(f.rootsFile,JSON.stringify(roots));
 const before=installationInventory(roots),siblingBefore=installationInventory({sibling});
 // Any attempt to inspect/open sibling paths fails the subprocess, including
 // traversal that never reaches SQLite. Capture otherwise uses its real IO.
 const guard=join(f.root,'guard.mjs'),quarantine=join(f.root,'quarantine');
 writeFileSync(guard,`import fs from 'node:fs'; import {syncBuiltinESMExports,registerHooks} from 'node:module';
const denied=${JSON.stringify(sibling)};
for(const key of ['openSync','readFileSync','readdirSync','lstatSync','statSync','realpathSync']){const original=fs[key];fs[key]=function(path,...args){if(String(path)===denied||String(path).startsWith(denied+'/'))throw Error('unexpected sibling access');return original.call(this,path,...args);};}syncBuiltinESMExports();
const forbidden=${JSON.stringify([...Object.values(roots),f.destination,quarantine])};
globalThis.captureSQLiteOpen=path=>{if(forbidden.some(root=>String(path)===root||String(path).startsWith(root+'/')))throw Error('unexpected retained SQLite open');};
const wrapper='data:text/javascript,'+encodeURIComponent('import * as sqlite from "node:sqlite"; export * from "node:sqlite"; export class DatabaseSync extends sqlite.DatabaseSync {constructor(path,options={}){globalThis.captureSQLiteOpen(path);super(path,options);}}');
registerHooks({resolve(specifier,context,next){return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);}});`,{mode:0o600});
 const made=success(['capture',f.rootsFile,f.destination,'--processes-stopped'],guard);
 assert.equal(made.format,'memoir-fictional-installation-capture-1');assert.equal(made.roots,3);assert.ok(made.sqliteSnapshots>=3);
 assert.equal(made.captureComplete,true);assert.equal(made.artifactMappingComplete,false);assert.equal(made.conversionReady,false);assert.equal(made.placementAuthorityVerified,false);
 assert.deepEqual(installationInventory(roots),before);assert.deepEqual(installationInventory({sibling}),siblingBefore);
 const manifest=JSON.parse(readFileSync(join(f.destination,'manifest.json'),'utf8')).manifest;
 for(const suffix of ['','-wal','-shm']){
  const captured=manifest.files.find((file:any)=>file.root==='runtime'&&file.path==='retained.sqlite'+suffix);
  assert.ok(captured);assert.deepEqual(readFileSync(join(f.destination,captured.blob)),readFileSync(database+suffix));
 }
 const token=JSON.parse(readFileSync(created.connection!,'utf8')).token;
 const output=JSON.stringify(made);for(const secret of [token,f.root,'pending.json','unknown.bin','Fictional owner'])assert.equal(output.includes(secret),false);
 // Original paths no longer exist: inspect/quarantine must use retained bytes.
 const moved={workshop:join(f.root,'workshop-unavailable'),'host-catalog':join(f.root,'catalog-unavailable'),runtime:join(f.root,'runtime-unavailable')};
 for(const key of Object.keys(roots) as (keyof typeof roots)[])renameSync(roots[key],moved[key]);
 const retainedBefore=installationInventory({capture:f.destination});
 const inspected=success(['inspect',f.destination],guard),restored=success(['quarantine',f.destination,quarantine],guard);
 assert.equal(inspected.checksum,made.checksum);assert.equal(restored.checksum,made.checksum);assert.equal(restored.state,'quarantined-unactivated');
 assert.equal(restored.originalPathsRecreated,false);assert.equal(restored.servicesStarted,false);
 assert.deepEqual(readdirSync(quarantine).sort(),['blobs','manifest.json','snapshots']);
 assert.deepEqual(installationInventory({capture:f.destination}),retainedBefore);
 for(const path of Object.values(roots))assert.equal(existsSync(path),false);
 assert.deepEqual(installationInventory(moved),before);assert.deepEqual(installationInventory({sibling}),siblingBefore);
});

test('CLI requires stopped assertion before reading roots and rejects unsupported argument shapes',()=>{
 const f=fixture();
 refusal(['capture',join(f.root,'missing.json'),f.destination],'capture_source_stop_required');assert.equal(existsSync(f.destination),false);
 for(const args of [[],['restore',f.source,f.destination],['capture',f.rootsFile,f.destination,'--force'],['inspect',f.source,'--processes-stopped'],['quarantine',f.source,f.destination,'--activate']])refusal(args,'capture_cli_arguments');
 assert.equal(existsSync(f.destination),false);
 const help=command(['--help']);assert.equal(help.status,0);assert.match(help.stdout,/experimental|Experimental/);assert.match(help.stdout,/stops nothing/);
});

test('CLI roots file is private, unambiguous JSON and an explicit named-root object',()=>{
 const f=fixture();
 for(const value of ['null','[]','{"selected":42}','{}']){
  writeFileSync(f.rootsFile,value);refusal(['capture',f.rootsFile,f.destination,'--processes-stopped'],'capture_roots');assert.equal(existsSync(f.destination),false);
 }
 for(const value of ['not json',`{"selected":${JSON.stringify(f.source)},"selected":${JSON.stringify(f.source)}}`]){
  writeFileSync(f.rootsFile,value);refusal(['capture',f.rootsFile,f.destination,'--processes-stopped'],'capture_roots_file');
 }
 writeFileSync(f.rootsFile,JSON.stringify({selected:f.source}));chmodSync(f.rootsFile,0o644);
 refusal(['capture',f.rootsFile,f.destination,'--processes-stopped'],'capture_roots_file');chmodSync(f.rootsFile,0o600);
 const alias=join(f.root,'roots-alias.json');symlinkSync(f.rootsFile,alias);
 refusal(['capture',alias,f.destination,'--processes-stopped'],'capture_roots_file');assert.equal(existsSync(f.destination),false);
});

test('CLI retains corrupt SQLite partial output without complete manifest or private diagnostic disclosure',()=>{
 const f=fixture(),database=join(f.source,'private-sensitive-name.sqlite');
 writeFileSync(database,Buffer.concat([Buffer.from('SQLite format 3\0'),Buffer.alloc(512)]),{mode:0o600});
 const before=installationInventory({selected:f.source}),result=refusal(['capture',f.rootsFile,f.destination,'--processes-stopped'],'capture_failed');
 assert.equal(result.stderr.includes(f.source),false);assert.equal(result.stderr.includes('private-sensitive-name'),false);
 assert.equal(existsSync(join(f.destination,'manifest.json')),false);assert.ok(readdirSync(join(f.destination,'blobs')).length>0);
 refusal(['inspect',f.destination],'ENOENT');const target=join(f.root,'quarantine');refusal(['quarantine',f.destination,target],'ENOENT');assert.equal(existsSync(target),false);
 assert.deepEqual(installationInventory({selected:f.source}),before);
});

test('CLI snapshot count distinguishes recognized SQLite from opaque headerless database-named files',()=>{
 const f=fixture();writeFileSync(join(f.source,'damaged.sqlite'),'headerless opaque bytes',{mode:0o600});
 const made=success(['capture',f.rootsFile,f.destination,'--processes-stopped']);
 assert.equal(made.files,1);assert.equal(made.sqliteSnapshots,0);assert.equal(made.captureComplete,true);assert.equal(made.conversionReady,false);
 const packet=JSON.parse(readFileSync(join(f.destination,'manifest.json'),'utf8'));
 assert.equal(packet.manifest.files[0].sqlite,undefined);
 assert.equal(readFileSync(join(f.destination,packet.manifest.files[0].blob),'utf8'),'headerless opaque bytes');
});
