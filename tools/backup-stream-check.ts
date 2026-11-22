/** Fictional normal-path export/inspect benchmark. Never opens live storage. */
import {createBackupMemoryFixture} from './backup-memory-check.ts';
import {backupInstance,inspectInstanceBackup} from '../src/backup.ts';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {getHeapStatistics} from 'node:v8';
const [action,path,size]=process.argv.slice(2);
if(!path||!['create','export','inspect'].includes(action)||size&&(action!=='create'||!Number.isSafeInteger(Number(size))||Number(size)<4))throw Error('create NEW_FICTIONAL_DIR [MiB] | export FICTIONAL_DIR | inspect FICTIONAL_DIR');
const directory=resolve(path);
if(action==='create')console.log(JSON.stringify(createBackupMemoryFixture(directory,Number(size??432)),null,2));
else {
  const fixture=JSON.parse(readFileSync(join(directory,'fixture.json'),'utf8'));
  if(fixture.fictional!==true)throw Error('fictional_fixture_required');
  const start=performance.now(),archive=join(directory,'normal-backup.json');
  const summary=action==='export'?backupInstance(join(directory,'instance','instance.sqlite'),archive):inspectInstanceBackup(archive);
  if(JSON.stringify(summary.counts)!==JSON.stringify(fixture.counts)||summary.pages!==fixture.pages)throw Error('fixture_counts');
  if(action==='inspect'&&summary.checksum!==JSON.parse(readFileSync(join(directory,'normal-export-result.json'),'utf8')).summary.checksum)throw Error('fixture_checksum');
  const result={fictional:true,action,node:process.version,heapLimit:getHeapStatistics().heap_size_limit,elapsedMs:performance.now()-start,
    bytes:statSync(archive).size,memory:process.memoryUsage(),maxRSSKiB:process.resourceUsage().maxRSS,resources:process.resourceUsage(),summary};
  writeFileSync(join(directory,`normal-${action}-result.json`),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result,null,2));
}
