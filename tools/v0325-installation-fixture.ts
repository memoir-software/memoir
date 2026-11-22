/** Generate a complete named-root fictional installation with unchanged v0.3.25.
 * No provider calls. Output and all private evidence must be outside the checkout. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {homedir} from 'node:os';
const commit='af668edc56183c67a9be5a41c38fac7499872d5c',root=resolve(import.meta.dirname,'..');
const destination=process.argv[2];
if(!destination||process.argv.length!==3)throw Error('Pass a new private evidence directory outside the checkout.');
const target=resolve(destination);if(target===root||target.startsWith(root+'/'))throw Error('Evidence must stay outside the checkout.');
mkdirSync(target,{mode:0o700});const output=realpathSync(target),source=join(output,'source');mkdirSync(source,{mode:0o700});
const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{maxBuffer:32*1024*1024});
if(git('rev-parse',`${commit}^{commit}`).toString().trim()!==commit)throw Error('Immutable producer source missing.');
execFileSync('tar',['-xf','-','-C',source],{input:git('archive',commit)});
const tracked=git('ls-tree','-rz',commit).toString().split('\0').filter(Boolean).map(line=>{const [meta,path]=line.split('\t');const [,kind,hash]=meta!.split(' ');if(kind!=='blob')throw Error('Nonblob source');return {path:path!,hash};});
function verify(){for(const entry of tracked){const bytes=readFileSync(join(source,entry.path));if(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')!==entry.hash)throw Error('Source changed: '+entry.path);}}
verify();const sha=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex'),lock=readFileSync(join(source,'package-lock.json'));
if(!lock.equals(readFileSync(join(root,'package-lock.json'))))throw Error('Producer dependencies differ.');
const cache=join(process.env.MEMOIR_DEPS??join(process.env.XDG_CACHE_HOME??join(homedir(),'.cache'),'memoir-deps'),sha(lock).slice(0,16));
for(const name of ['package.json','package-lock.json'])if(!readFileSync(join(cache,name)).equals(readFileSync(join(source,name))))throw Error('Pinned cache mismatch');
symlinkSync(realpathSync(join(cache,'node_modules')),join(source,'node_modules'),'dir');
const driver=readFileSync(join(root,'test/fixtures/v0325-installation/producer.mjs'));writeFileSync(join(output,'executed-producer.mjs'),driver,{flag:'wx',mode:0o600});
let status:number|null=null;
try{const stdout=execFileSync(process.execPath,[join(output,'executed-producer.mjs'),source,output],{cwd:source,maxBuffer:8*1024*1024,timeout:120000,encoding:'utf8'});writeFileSync(join(output,'stdout.log'),stdout,{flag:'wx',mode:0o600});status=0;}
catch(error){const e=error as any;writeFileSync(join(output,'failed-process.json'),JSON.stringify({status:e.status,signal:e.signal,stdout:String(e.stdout??''),stderr:String(e.stderr??'')},null,2),{flag:'wx',mode:0o600});throw error;}
finally{verify();writeFileSync(join(output,'producer-binding.json'),JSON.stringify({format:'memoir-v0325-installation-producer-1',commit,tree:git('rev-parse',`${commit}^{tree}`).toString().trim(),trackedBlobsVerified:tracked.length,lock:sha(lock),driver:sha(driver),node:process.version,status,source,dependencyCache:realpathSync(join(cache,'node_modules'))},null,2)+'\n',{flag:'wx',mode:0o600});}
console.log(JSON.stringify({output,commit,status}));
