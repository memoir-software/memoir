/** Regenerate inert fictional source evidence with the immutable released producer.
 * Usage: node tools/generate-v0325-completions-fixture.ts /absolute/new-output.json [already-saved|not-saved|mixed-handoff|mixed-publication|published-unable|not-saved-success|public-scopes|ambiguous-confirmations|no-inspection|system-only-handoff]
 * Requires the named Git object and pinned dependencies already installed. No fetch.
 * Random producer identities make each generation distinct; review, do not overwrite,
 * an accepted fixture. The SQLite remains in the reported scratch directory, outside the checkout; the source
 * extraction is removed on exit and is reproducible from the named commit. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const commit='af668edc56183c67a9be5a41c38fac7499872d5c';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),output=process.argv[2],variant=process.argv[3];
if(!output||process.argv.length>4||(variant!==undefined&&!['already-saved','not-saved','mixed-handoff','mixed-publication','published-unable','not-saved-success','public-scopes','ambiguous-confirmations','no-inspection','system-only-handoff'].includes(variant)))throw Error('Pass one new output JSON path and optional already-saved, not-saved, mixed-handoff, mixed-publication, published-unable not-saved-success public-scopes ambiguous-confirmations no-inspection or system-only-handoff.');
const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{maxBuffer:32*1024*1024});
if(git('rev-parse',`${commit}^{commit}`).toString().trim()!==commit)throw Error('Immutable producer commit missing.');
const scratch=realpathSync(mkdtempSync(join(tmpdir(),'memoir-v0325-producer-'))),source=join(scratch,'source');
mkdirSync(source,{mode:0o700});
// The extraction equals the pinned commit, which the fixture records: never retain it.
process.on('exit',()=>rmSync(source,{recursive:true,force:true}));
execFileSync('tar',['-xf','-','-C',source],{input:git('archive',commit)});
const lock=readFileSync(join(source,'package-lock.json')),currentLock=readFileSync(join(root,'package-lock.json'));
if(!lock.equals(currentLock))throw Error('Install the old release lockfile separately before regeneration; dependencies differ.');
symlinkSync(join(root,'node_modules'),join(source,'node_modules'),'dir');
const driver=readFileSync(join(root,'test/fixtures/v0325-completions-producer.mjs'),'utf8');
const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',driver,source,join(scratch,'fictional.sqlite'),...(variant?[variant]:[])],
  {cwd:source,maxBuffer:16*1024*1024,timeout:120_000,encoding:'utf8'}));
const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const fixture={format:'memoir-v0325-completions-fixture-1',producer:{release:'v0.3.25',commit,
  tree:git('rev-parse',`${commit}^{tree}`).toString().trim(),srcTree:git('rev-parse',`${commit}:src`).toString().trim(),
  instructionsTree:git('rev-parse',`${commit}:instructions`).toString().trim(),lockfileDigest:digest(lock),driverDigest:digest(driver),node:process.version},...result};
writeFileSync(resolve(output),JSON.stringify(fixture,null,2)+'\n',{flag:'wx',mode:0o600});
process.stdout.write(JSON.stringify({output:resolve(output),scratch,commit,digest:result.digest})+'\n');
