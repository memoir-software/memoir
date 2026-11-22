/** Run `node --test` with a private TMPDIR removed afterwards, whatever the
 * result, so the fixtures that tests leave in their temporary directories do
 * not accumulate in the system one. The exit code is the test run's. A direct
 * `node --test test/NAME.test.ts` still works and keeps its fixtures.
 * Usage: node tools/run-tests.ts [node --test options] PATTERN... */
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {availableParallelism,constants,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

/** Resource defaults change execution cost, never test selection or assertions. */
export function testRunOptions(args:string[],environment:NodeJS.ProcessEnv,dir:string,parallelism=availableParallelism()) {
  const concurrency=args.some(a=>a==='--test-concurrency'||a.startsWith('--test-concurrency='))?[]:
    [`--test-concurrency=${Math.max(1,Math.min(4,parallelism-1))}`];
  return {args:['--test',...concurrency,...args],env:{...environment,TMPDIR:dir} as NodeJS.ProcessEnv};
}

/** Node 24 accepts separate values for these test options. They are not
 * selectors, even when a name pattern happens to look like a filename. */
const valueOptions = ['test-concurrency','test-name-pattern','test-skip-pattern',
  'test-reporter','test-reporter-destination','test-shard','test-timeout',
  'test-coverage-branches','test-coverage-functions','test-coverage-lines',
  'test-coverage-include','test-coverage-exclude','test-isolation',
  'experimental-test-isolation','test-global-setup','import','loader',
  'experimental-loader'];
export function missingTestFiles(args:string[]) {
  const {positionals}=parseArgs({args,strict:false,allowPositionals:true,
    options:{...Object.fromEntries(valueOptions.map(name=>[name,{type:'string' as const,multiple:true}])),
      require:{type:'string',multiple:true,short:'r'},conditions:{type:'string',multiple:true,short:'C'}}});
  // Node expands quoted globs. Keep that selection with Node; check literal
  // operands so a misspelled file cannot silently disappear from a mixed run.
  return positionals.filter(path=>!/[?*\[\]{}()!]/.test(path)&&!existsSync(path));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2),missing=missingTestFiles(args);
  if(missing.length){console.error('Test files not found:\n'+missing.map(path=>'  '+path).join('\n'));process.exit(1);}
  const dir=mkdtempSync(join(tmpdir(),'memoir-run-'));
  const options=testRunOptions(args,process.env,dir);
  const child=spawn(process.execPath,options.args,{stdio:'inherit',env:options.env});
  // Ctrl-C reaches the whole foreground group; forward a signal sent to this
  // process alone, then clean up once the tests have stopped.
  for(const signal of ['SIGINT','SIGTERM','SIGHUP'] as const)process.on(signal,()=>child.kill(signal));
  const remove=()=>rmSync(dir,{recursive:true,force:true,maxRetries:3});
  child.on('error',error=>{remove();console.error(error);process.exitCode=1;});
  child.on('exit',(code,signal)=>{remove();process.exitCode=code??128+(signal?constants.signals[signal]:0);});
}
