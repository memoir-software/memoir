import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {restoreV0325Fixture} from './v0325-fixture.ts';
import {fixtureTeaching} from './helpers.ts';
import {installationInventory} from '../tools/installation-capture.ts';
import {captureFictionalInstallationAdmission,recheckFictionalInstallationAdmission,fictionalAdmissionSourceFiles,type FictionalAdmissionRequest} from '../tools/legacy-installation-admission.ts';
const now=()=> '2026-10-31T12:00:00.000Z';
function fixture(used=false){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'memoir-admission-')));chmodSync(root,0o700);
  const installation=join(root,'installation'),client=join(root,'client');for(const dir of [installation,client])mkdirSync(dir,{mode:0o700});
  const database=join(installation,'instance.sqlite'),scenario=restoreV0325Fixture(database,{siblingSession:used}),m=scenario.memoir;
  writeFileSync(join(installation,'unknown.bin'),Buffer.from([0,255,1]),{mode:0o600});
  writeFileSync(join(client,'bundle.json'),'fictional private output',{mode:0o600});
  const request:FictionalAdmissionRequest={
    roots:{installation,client},backend:{root:'installation',path:'instance.sqlite'},
    mapping:{format:'memoir-memory-import-1',memoir:m.memoir,reviewedBy:'Fictional test reviewer',reviewedAt:now(),
      rationale:'Inspect preservation of this fictional workshop memory.',
      history:{mode:'preserve',rationale:'The released fictional fixture retains compatible page history.'},
      guidanceDisposition:'Retire the fixture’s old generic teaching and supply current unit teaching.',
      companions:[],owner:{name:'New fictional owner',endpoint:'http://127.0.0.1:4321/v1/commands'}},
  };
  return {root,installation,client,database,request,out:join(root,'evidence')};
}
const options={sourceStopped:true,systemPages:fixtureTeaching};
function sourceFixture(){
  const directory=realpathSync(mkdtempSync(join(tmpdir(),'memoir-admission-source-')));
  const git=(...args:string[])=>execFileSync('git',args,{cwd:directory,encoding:'utf8'});
  git('init','--quiet');writeFileSync(join(directory,'tracked.ts'),'export const old = 1;');
  writeFileSync(join(directory,'.gitignore'),'ignored/\n');git('add','tracked.ts','.gitignore');
  return {directory,git};
}
test('source binding detects changes to newly imported untracked modules despite unchanged Git status',()=>{
  const f=sourceFixture();writeFileSync(join(f.directory,'new-module.ts'),'export const value = 1;');
  mkdirSync(join(f.directory,'ignored'));writeFileSync(join(f.directory,'ignored','not-source'),'outside the source binding');
  const first=fictionalAdmissionSourceFiles(f.directory),status=f.git('status','--porcelain');
  assert.deepEqual(first.files.map(file=>file.path),['.gitignore','new-module.ts','tracked.ts']);
  writeFileSync(join(f.directory,'new-module.ts'),'export const value = 2;');
  assert.equal(f.git('status','--porcelain'),status);
  const changed=fictionalAdmissionSourceFiles(f.directory);assert.notEqual(changed.sourceDigest,first.sourceDigest);
  assert.notEqual(changed.files.find(file=>file.path==='new-module.ts')!.sha256,first.files.find(file=>file.path==='new-module.ts')!.sha256);
});
test('source binding refuses symlinks and tracked files replaced by nonregular objects',()=>{
  const f=sourceFixture(),outside=join(f.directory,'ignored-target');writeFileSync(outside,'outside source');
  symlinkSync(outside,join(f.directory,'new-module.ts'));
  assert.throws(()=>fictionalAdmissionSourceFiles(f.directory),/symlink/);
  const g=sourceFixture();renameSync(join(g.directory,'tracked.ts'),join(g.directory,'retained.ts'));mkdirSync(join(g.directory,'tracked.ts'));
  assert.throws(()=>fictionalAdmissionSourceFiles(g.directory),/admission_source_file/);
});
test('backend admission retains all files without treating acceptance as installation or artifact ownership',()=>{
  const f=fixture(),before=installationInventory(f.request.roots),r=captureFictionalInstallationAdmission(f.request,f.out,options);
  assert.equal(r.attempt.state,'backend-profile-accepted');assert.equal(r.artifactMappingComplete,false);assert.equal(r.conversionReady,false);assert.equal(r.installed,false);assert.equal(r.placementReserved,false);
  assert.deepEqual(installationInventory(f.request.roots),before);assert.deepEqual(r.retiredArtifacts,[]);
  assert.equal(r.artifacts.length,before.filter(i=>i.kind==='file').length);
  const unknown=r.artifacts.find(a=>a.path==='unknown.bin')!;assert.equal(unknown.candidateBoundary,'unclassified');assert.equal(unknown.disposition,'preserved-awaiting-review');
  assert.ok(r.artifacts.every(a=>a.certifiedOwnership===false));assert.equal(existsSync(join(f.root,'.memoir-placements')),false);
  assert.deepEqual(JSON.parse(readFileSync(join(f.out,'source-before.json'),'utf8')),JSON.parse(readFileSync(join(f.out,'source-after.json'),'utf8')));
});
test('accepted protected profile preserves the exact input and repeats from capture after original roots become unavailable',()=>{
  const f=fixture(true),before=installationInventory(f.request.roots),r=captureFictionalInstallationAdmission(f.request,f.out,options),report=readFileSync(join(f.out,'report.json'));
  assert.equal(r.attempt.state,'backend-profile-accepted');assert.deepEqual(installationInventory(f.request.roots),before);
  renameSync(f.installation,join(f.root,'held-installation'));renameSync(f.client,join(f.root,'held-client'));
  const next=join(f.root,'recheck'),repeat=recheckFictionalInstallationAdmission(f.out,next);
  assert.deepEqual(repeat.attempt,r.attempt);assert.equal(repeat.inputDigest,r.inputDigest);assert.equal(repeat.captureChecksum,r.captureChecksum);assert.deepEqual(readFileSync(join(f.out,'report.json')),report);
  assert.equal(existsSync(f.installation),false);assert.equal(existsSync(f.client),false);assert.equal(existsSync(join(next,'unit.sqlite')),false);assert.equal(existsSync(join(next,'.memoir-placements')),false);
});
test('missing stop assertion, overlapping output, aliased roots and aliased output refuse before capture',()=>{
  const f=fixture();assert.throws(()=>captureFictionalInstallationAdmission(f.request,f.out,{...options,sourceStopped:false}),/admission_source_stop_required/);assert.equal(existsSync(f.out),false);
  assert.throws(()=>captureFictionalInstallationAdmission(f.request,join(f.installation,'evidence'),options),/admission_target_overlap/);assert.equal(existsSync(join(f.installation,'evidence')),false);
  symlinkSync(f.installation,join(f.root,'alias'));
  assert.throws(()=>captureFictionalInstallationAdmission({...f.request,roots:{installation:join(f.root,'alias')}},f.out,options),/symlink/);
  assert.throws(()=>captureFictionalInstallationAdmission(f.request,join(f.root,'alias','nested'),options),/symlink/);assert.equal(existsSync(f.out),false);
});
test('recheck refuses modified capture, changed mapping and reused output while keeping prior evidence',()=>{
  for(const change of ['mapping','capture','output']){
    const f=fixture(),r=captureFictionalInstallationAdmission(f.request,f.out,options),next=join(f.root,'next');
    assert.equal(r.attempt.state,'backend-profile-accepted');
    if(change==='mapping'){const path=join(f.out,'input.json'),v=JSON.parse(readFileSync(path,'utf8'));v.mapping.rationale='changed';writeFileSync(path,JSON.stringify(v));}
    if(change==='capture'){const dir=join(f.out,'capture','blobs');writeFileSync(join(dir,readdirSync(dir)[0]!),Buffer.from('changed'));}
    if(change==='output')mkdirSync(next,{mode:0o700});
    assert.throws(()=>recheckFictionalInstallationAdmission(f.out,next),new RegExp(change==='mapping'?'admission_input_changed':change==='capture'?'capture_artifact_changed':'admission_target_exists'));
    assert.equal(JSON.parse(readFileSync(join(f.out,'report.json'),'utf8')).inputDigest,r.inputDigest);
    if(change!=='output')assert.equal(existsSync(next),false);
  }
});
