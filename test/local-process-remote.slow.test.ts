import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);
for(const mode of [0o755,0o700])test(`native local processor reads a loopback source with ${mode.toString(8)} credential container`,async()=>{
  const {stdout}=await execute(process.execPath,['--experimental-test-module-mocks','test/fixtures/local-process-remote.ts',String(mode),'unit'],{timeout:120_000});
  const result=JSON.parse(stdout.trim().split('\n').at(-1)!);assert.equal(result.verified,true);assert.equal(result.providerRequests,0);
});
