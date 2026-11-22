import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {digest} from '../src/store.ts';
import {loadSystem} from '../src/system.ts';
test('operator can identify fresh destination teaching without a legacy corpus mapping',()=>{
  const r=spawnSync(process.execPath,['tools/legacy-unit-conversion.ts','--teaching'],{encoding:'utf8',timeout:120000});
  assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{target:{fingerprint:digest(JSON.stringify(loadSystem()))},mode:'fresh'});
});
