import test from 'node:test';
import assert from 'node:assert/strict';
import {testRunOptions,missingTestFiles} from '../tools/run-tests.ts';

test('test runner limits default file concurrency and keeps every selector',()=>{
  const args=['--test-name-pattern','keeps.*coverage','test/*.test.ts'];
  assert.deepEqual(testRunOptions(args,{},'/fixture',16).args,['--test','--test-concurrency=4',...args]);
  assert.equal(testRunOptions(args,{},'/fixture',1).args[1],'--test-concurrency=1');
  assert.equal(testRunOptions(args,{},'/fixture',3).args[1],'--test-concurrency=2');
  for(const explicit of [['--test-concurrency=1'],['--test-concurrency','8']])
    assert.deepEqual(testRunOptions([...explicit,...args],{},'/fixture',16).args,['--test',...explicit,...args]);
});

test('runner preserves caller environment and coverage options without mutation',()=>{
  const original={EXAMPLE:'kept',NODE_V8_COVERAGE:'/coverage',NODE_DISABLE_COMPILE_CACHE:'1'};
  const options=testRunOptions(['--experimental-test-coverage'],original,'/fixture');
  assert.deepEqual(options.env,{...original,TMPDIR:'/fixture'});
  assert.deepEqual(original,{EXAMPLE:'kept',NODE_V8_COVERAGE:'/coverage',NODE_DISABLE_COMPILE_CACHE:'1'});
  assert.ok(options.args.includes('--experimental-test-coverage'));
});

test('literal selection refuses every missing file without mistaking option values or globs for files',()=>{
  const missing=['test/missing-one.test.ts','test/missing-two.test.ts'];
  assert.deepEqual(missingTestFiles(['--test-name-pattern','literal.test.ts','--test-skip-pattern','other.test.ts',
    '--test-reporter','spec','--test-concurrency','1','--test-shard=1/2',
    '--import','node:assert','-r','fictional-package','-C','development',
    'test/native-history.test.ts','test/!(*.slow).test.ts',...missing]),missing);
  assert.deepEqual(missingTestFiles(['--',...missing]),missing);
});
