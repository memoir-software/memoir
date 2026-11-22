import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

for (const filename of ['native-release.py', 'native-release-host.py']) {
  test(`native release fictional service checks: ${filename}`, () => {
    const run = spawnSync('python3', ['-B', fileURLToPath(new URL(filename, import.meta.url))], {
      env: {...process.env, MEMOIR_TEST_NODE: process.execPath, PYTHONPATH: fileURLToPath(new URL('../deploy', import.meta.url))},
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr || run.stdout);
  });
}
