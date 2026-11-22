/** Regenerate inert fictional source evidence with the immutable released producer.
 * Usage: node tools/v0325-manager-saving-fixture.ts /absolute/new-output.json [variant]
 * Requires the named Git object and pinned dependencies already installed. No fetch.
 * Random producer identities make each generation distinct; review, do not overwrite,
 * an accepted fixture. The SQLite and drivers remain beside the output, outside the checkout; the source
 * extraction is removed on exit and is reproducible from the named commit. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
const commit='af668edc56183c67a9be5a41c38fac7499872d5c';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),output=process.argv[2],variant=process.argv[3];
if(!output||process.argv.length>4||(variant!==undefined&&!['two-saves','nonmonotone-clock'].includes(variant)))throw Error('Pass one new output JSON path and optional two-saves variant.');
const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{maxBuffer:32*1024*1024});
if(git('rev-parse',`${commit}^{commit}`).toString().trim()!==commit)throw Error('Immutable producer commit missing.');
const scratch=realpathSync(mkdtempSync(join(dirname(resolve(output)),'v0325-source-'))),source=join(scratch,'source');
mkdirSync(source,{mode:0o700});
// The extraction equals the pinned commit, which the fixture records: never retain it.
process.on('exit',()=>rmSync(source,{recursive:true,force:true}));
execFileSync('tar',['-xf','-','-C',source],{input:git('archive',commit)});
const tracked=git('ls-tree','-rz',commit).toString().split('\0').filter(Boolean).map(line=>{const [metadata,path]=line.split('\t');const [,kind,hash]=metadata.split(' ');if(kind!=='blob')throw Error('Unexpected source-tree entry.');return {path,hash};});
function verifySource(){for(const entry of tracked){const bytes=readFileSync(join(source,entry.path));const hash=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');if(hash!==entry.hash)throw Error(`Released source changed: ${entry.path}`);}}
verifySource();
const lock=readFileSync(join(source,'package-lock.json')),currentLock=readFileSync(join(root,'package-lock.json'));
if(!lock.equals(currentLock))throw Error('Install the old release lockfile separately before regeneration; dependencies differ.');
if(!readFileSync(join(source,'package.json')).equals(readFileSync(join(root,'package.json'))))throw Error('Producer package differs.');
const pinned=join(process.env.MEMOIR_DEPS??join(process.env.XDG_CACHE_HOME??join(homedir(),'.cache'),'memoir-deps'),createHash('sha256').update(lock).digest('hex').slice(0,16));
if(!readFileSync(join(pinned,'package-lock.json')).equals(lock)||!readFileSync(join(pinned,'package.json')).equals(readFileSync(join(source,'package.json'))))throw Error('Pinned cache differs.');
symlinkSync(realpathSync(join(pinned,'node_modules')),join(source,'node_modules'),'dir');
const baseName='report';
const baseDriver=readFileSync(join(root,'test/fixtures/v0325-report-history/producer.mjs'),'utf8');
writeFileSync(join(scratch,'base-producer.mjs'),baseDriver,{flag:'wx',mode:0o600});
const originalDriver=readFileSync(join(root,'test/fixtures/v0325-manager-saving/producer.mjs'),'utf8');
let driver=originalDriver;
if(variant==='nonmonotone-clock'){
 const marker="save.received=call('batches.held',()=>e.batches.held(manager.token,batch,read=>read()));";
 if(driver.split(marker).length!==2)throw Error('Manager receipt control boundary changed.');
 driver=driver.replace("let clock=Date.parse(","let receiptClock;\nlet clock=Date.parse(")
 .replace("()=>new Date(clock++).toISOString()","()=>receiptClock??new Date(clock++).toISOString()")
 .replace(marker,"receiptClock=n===0?'2027-01-01T00:00:00.000Z':'2026-11-09T00:00:00.000Z';\n  "+marker+"\n  receiptClock=undefined;");
}

writeFileSync(join(scratch,'producer.mjs'),driver,{flag:'wx',mode:0o600});
const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',driver,source,join(scratch,'fictional.sqlite'),'two-saves',join(scratch,'base-producer.mjs')],
  {cwd:source,maxBuffer:128*1024*1024,timeout:120_000,encoding:'utf8'}));
verifySource();
const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const fixture={format:'memoir-v0325-drafts-fixture-1',producer:{release:'v0.3.25',commit,
  tree:git('rev-parse',`${commit}^{tree}`).toString().trim(),srcTree:git('rev-parse',`${commit}:src`).toString().trim(),
  instructionsTree:git('rev-parse',`${commit}:instructions`).toString().trim(),lockfileDigest:digest(lock),driverDigest:digest(driver),...(variant==='nonmonotone-clock'?{clockControl:'nonmonotone-receipt-clock',originalDriverDigest:digest(originalDriver)}:{}),baseDriver:{name:baseName,digest:digest(baseDriver)},node:process.version},...result};
writeFileSync(resolve(output),JSON.stringify(fixture,null,2)+'\n',{flag:'wx',mode:0o600});
for(const name of ['unsent','unfinished','unread']){const diagnostic=JSON.parse(readFileSync(join(scratch,name+'.json'),'utf8'));writeFileSync(resolve(output).replace(/\.json$/, '')+'-'+name+'.json',JSON.stringify({format:fixture.format,producer:fixture.producer,...diagnostic},null,2)+'\n',{flag:'wx',mode:0o600});}
process.stdout.write(JSON.stringify({output:resolve(output),scratch,commit,digest:result.digest})+'\n');
