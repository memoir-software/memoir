import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,chmodSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createRemovalScale} from '../tools/removal-scale.ts';

test('preview and confirmation keep deduplicated selected and unrelated histories out of the heap',()=>{
  const path=join(realpathSync(mkdtempSync(join(tmpdir(),'memoir-removal-scale-'))),'instance');
  const created=createRemovalScale(path);assert.ok(created.logicalTextBytes>350_000_000);
  // A real disposable cache also has to be hashed without base64 inflation.
  const cache=join(path,'instance.sqlite.search.sqlite'),db=new DatabaseSync(cache);
  db.exec("CREATE TABLE vectors(key TEXT PRIMARY KEY,data TEXT,used INTEGER); INSERT INTO vectors VALUES('fictional',CAST(zeroblob(160000000) AS TEXT),0)");db.close();chmodSync(cache,0o600);
  const run=spawnSync(process.execPath,['--max-old-space-size=128',fileURLToPath(new URL('../tools/removal-scale.ts',import.meta.url)),'run',path],{encoding:'utf8',timeout:120_000});
  assert.equal(run.status,0,run.stderr);const result=JSON.parse(run.stdout);
  assert.equal(result.status,'complete');assert.ok(result.maxRSSKiB<512*1024,JSON.stringify(result));assert.equal(result.survivingSources,6000);assert.equal(existsSync(cache),false);
});
