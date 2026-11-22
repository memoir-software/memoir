import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runtimeCustodyFixture} from './fixtures/legacy-runtime-custody.ts';
import {createLegacyHostCustody,legacyHostCustodyDisposition} from '../src/legacy-host-custody.ts';
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {inventoryHandoverFiles} from '../src/unit-handover-files.ts';
import {openUnitEngine} from '../src/unit.ts';
import {reconcileDurableRunners} from '../src/durable-runner.ts';
import {captureInstallation} from '../src/installation-capture.ts';
import {fileDigest} from '../src/snapshot-files.ts';
import {DatabaseSync} from 'node:sqlite';
import {validateDurableFile} from '../src/runtime-artifacts.ts';
import {loadSystem} from '../src/system.ts';

const directory=()=>realpathSync(mkdtempSync(join(tmpdir(),'memoir-runtime-custody-')));
type Fixture=Awaited<ReturnType<typeof runtimeCustodyFixture>>;
const custody=(x:Fixture)=>createLegacyHostCustody(x.capture.directory,x.selection);
test('reviewed origin, source binding, exact row and closed runtime inventory cannot be substituted',async()=>{
  const x=await runtimeCustodyFixture(directory(),true);
  for(const runtime of [{...x.selection.runtime!,sourceRoot:x.installation+'/different'},{...x.selection.runtime!,root:'other'},{...x.selection.runtime!,reviewedBy:''}])assert.throws(()=>createLegacyHostCustody(x.capture.directory,{...x.selection,runtime}),{code:'legacy_runtime_custody'});
  const token=custody(x);assert.throws(()=>legacyHostCustodyDisposition(token,join(x.capture.directory,x.capture.manifest.files.find(f=>f.path.startsWith('durable/'))!.sqlite!.snapshot)),/backend changed/);
  copyFileSync(join(x.installation,'durable',x.run+'.sqlite'),join(x.installation,'durable','run_'+'a'.repeat(32)+'.sqlite'));
  const altered=captureInstallation({installation:x.installation},join(x.root,'altered-capture'),{sourceStopped:true});
  assert.throws(()=>createLegacyHostCustody(altered.directory,{...x.selection,captureChecksum:altered.checksum}),/Unknown, nested or orphan/);
});
test('real Pi encoded runtime identities refuse raw, malformed, nonstring, foreign and contradictory records',async()=>{
  const x=await runtimeCustodyFixture(directory(),true),f=x.capture.manifest.files.find(f=>f.path.startsWith('durable/'))!,source=join(x.capture.directory,f.sqlite!.snapshot);
  validateDurableFile(source,x.run);
  for(const [name,value] of [['raw',x.run+':start'],['malformed','"'],['nonstring','3'],['foreign',JSON.stringify('run_'+'b'.repeat(32)+':start')]] as const){
    const path=join(x.root,name+'.sqlite');copyFileSync(source,path);const db=new DatabaseSync(path);db.prepare('UPDATE submissions SET request_id=? WHERE request_id IS NOT NULL').run(value);db.close();assert.throws(()=>validateDurableFile(path,x.run),{code:'handover_runtime_mismatch'});
  }
  const path=join(x.root,'contradictory.sqlite');copyFileSync(source,path);const db=new DatabaseSync(path);db.exec("UPDATE submissions SET record=json_set(record,'$.requestId','another-run:start')");db.close();assert.throws(()=>validateDurableFile(path,x.run),{code:'handover_runtime_mismatch'});
});
