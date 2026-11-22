import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('runner executes changed source, preserves failures and cleans its temporary fixtures',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memoir-runner-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const fixture=join(dir,'fixture.test.mjs'),record=join(dir,'observed.json');
  writeFileSync(fixture,`import test from 'node:test';import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';
test('fixture',()=>{writeFileSync(process.env.OBSERVED,JSON.stringify({tmp:process.env.TMPDIR}));assert.equal(1,1);});`);
  // This fixture starts a new test runner, not another child of this runner.
  const env:NodeJS.ProcessEnv={...process.env,OBSERVED:record};delete env.NODE_TEST_CONTEXT;
  const run=()=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/run-tests.ts',import.meta.url)),'--test-concurrency=1',fixture],{env,encoding:'utf8',timeout:120_000});
  const missing=join(dir,'missing.test.ts'),alsoMissing=join(dir,'also-missing.test.ts');
  const incomplete=spawnSync(process.execPath,[fileURLToPath(new URL('../tools/run-tests.ts',import.meta.url)),fixture,missing,alsoMissing],{env,encoding:'utf8',timeout:120_000});
  assert.equal(incomplete.status,1,incomplete.stdout+incomplete.stderr);
  assert.ok(incomplete.stderr.includes(missing));assert.ok(incomplete.stderr.includes(alsoMissing));
  assert.equal(existsSync(record),false,'A partial selection must refuse before executing the existing fixture.');
  const passed=run();assert.equal(passed.status,0,passed.stdout+passed.stderr);
  assert.equal(existsSync(record),true,passed.stdout+passed.stderr);
  const first=JSON.parse(readFileSync(record,'utf8'));assert.equal(existsSync(first.tmp),false);
  writeFileSync(fixture,readFileSync(fixture,'utf8').replace('assert.equal(1,1)','assert.equal(1,2)'));
  const failed=run();assert.equal(failed.status,1,failed.stdout+failed.stderr);assert.match(failed.stdout,/fixture/);
  const second=JSON.parse(readFileSync(record,'utf8'));assert.notEqual(second.tmp,first.tmp);assert.equal(existsSync(second.tmp),false);
});
