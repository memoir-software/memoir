/** Fictional evidence only: recover known client/admin duties on an exact copy.
 * Explicit candidate mode separately resumes one copied worker. Neither mode
 * treats copied credentials as a current placement or performs conversion. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,cpSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {checkedPath,privateDirectory} from '../src/private-files.ts';
const commit='af668edc56183c67a9be5a41c38fac7499872d5c',checkout=resolve(import.meta.dirname,'..');
const [input,destination,mode,candidate]=process.argv.slice(2);
if(!input||!destination||!(process.argv.length===4||process.argv.length===6&&mode==='--candidate-worker'&&/^[a-f0-9]{40}$/.test(candidate!)))throw Error('Pass an authentic fictional installation and a NEW private evidence directory, optionally --candidate-worker EXACT_COMMITTED_SHA.');
const original=privateDirectory(input),output=checkedPath(destination,true);
privateDirectory(dirname(output));checkedPath(checkout);checkedPath(join(original,'source'));
if(output===checkout||output.startsWith(checkout+'/')||output===original||output.startsWith(original+'/'))throw Error('Evidence must be separate from original and checkout.');
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const json=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const roots=['installation','client','host'];
function inventory(root:string){
  const result:{path:string;kind:'directory'|'file';sha256?:string;mode:number}[]=[];
  const visit=(relative:string)=>{const path=join(root,relative),s=lstatSync(path);if(s.isSymbolicLink())throw Error('Symlink in fictional artifact roots');
    if(s.isDirectory()){result.push({path:relative,kind:'directory',mode:s.mode&0o777});for(const name of readdirSync(path).sort())visit(join(relative,name));}
    else if(s.isFile())result.push({path:relative,kind:'file',sha256:sha(readFileSync(path)),mode:s.mode&0o777});else throw Error('Special file in fictional artifact roots');};
  for(const name of roots)visit(name);return result;
}
const binding=JSON.parse(readFileSync(join(original,'producer-binding.json'),'utf8')),
  scenario=JSON.parse(readFileSync(join(original,'scenario.json'),'utf8'));
if(binding.commit!==commit||binding.status!==0||scenario.format!=='memoir-fictional-installation-scenario-1'||scenario.sourceStopped!==true||
  scenario.coverage?.normalBatchAdmission!==true||scenario.coverage?.clientUndeliveredResult!==true)throw Error('Authentic completed fictional producer required.');
if(sha(readFileSync(join(original,'executed-producer.mjs')))!==binding.driver)throw Error('Original driver binding differs');
const before=inventory(original);
mkdirSync(output,{mode:0o700});json(join(output,'original-before.json'),before);
json(join(output,'original-binding.json'),{path:original,binding,scenario});
const source=join(output,'source');mkdirSync(source,{mode:0o700});
const git=(...args:string[])=>execFileSync('git',['-C',checkout,...args],{maxBuffer:32*1024*1024});
const releasedArchive=join(output,'released-source.tar');git('archive','--output='+releasedArchive,commit);
execFileSync('tar',['-xf',releasedArchive,'-C',source]);
const tracked=git('ls-tree','-rz',commit).toString().split('\0').filter(Boolean).map(line=>{const [meta,path]=line.split('\t');const [,kind,hash]=meta!.split(' ');if(kind!=='blob')throw Error('Nonblob source');return {path:path!,hash};});
function verifySource(){for(const entry of tracked){for(const root of [source,join(original,'source')]){const bytes=readFileSync(join(root,entry.path));if(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')!==entry.hash)throw Error('Released source changed: '+entry.path);}}}
verifySource();const lock=readFileSync(join(source,'package-lock.json'));
if(sha(lock)!==binding.lock||!lock.equals(readFileSync(join(checkout,'package-lock.json'))))throw Error('Dependency lock differs');
const cache=join(process.env.MEMOIR_DEPS??join(process.env.XDG_CACHE_HOME??join(homedir(),'.cache'),'memoir-deps'),sha(lock).slice(0,16));
for(const name of ['package.json','package-lock.json'])if(!readFileSync(join(cache,name)).equals(readFileSync(join(source,name))))throw Error('Pinned cache differs');
symlinkSync(realpathSync(join(cache,'node_modules')),join(source,'node_modules'),'dir');
for(const variant of ['recovery','supersession']){
  const target=join(output,variant);mkdirSync(target,{mode:0o700});
  for(const name of roots)cpSync(join(original,name),join(target,name),{recursive:true,preserveTimestamps:true});
  // Node cp preserves file modes but creates directories through the process
  // umask. Restore the recorded privacy of this NEW fictional copy explicitly.
  for(const entry of before)chmodSync(join(target,entry.path),entry.mode);
  if(JSON.stringify(inventory(target))!==JSON.stringify(before))throw Error('Copy differs before execution');
}
const driver=readFileSync(join(checkout,'test/fixtures/v0325-installation/recovery.mjs'));
writeFileSync(join(output,'executed-recovery.mjs'),driver,{flag:'wx',mode:0o600});
let status:number|null=null;
let clientAdminStatus:number|null=null,phase='client-admin';
try{
  const stdout=execFileSync(process.execPath,[join(output,'executed-recovery.mjs'),source,output],{cwd:source,timeout:120000,maxBuffer:8*1024*1024,encoding:'utf8'});
  writeFileSync(join(output,'stdout.log'),stdout,{flag:'wx',mode:0o600});clientAdminStatus=0;
  if(candidate){
    phase='candidate-worker';
    if(git('rev-parse',`${candidate}^{commit}`).toString().trim()!==candidate)throw Error('Exact candidate commit missing');
    const candidateSource=join(output,'candidate-source');mkdirSync(candidateSource,{mode:0o700});
    const archive=join(output,'candidate-source.tar');git('archive','--output='+archive,candidate);
    execFileSync('tar',['-xf',archive,'-C',candidateSource]);
    const entries=git('ls-tree','-rz',candidate).toString().split('\0').filter(Boolean).map(line=>{const [meta,path]=line.split('\t');const [,kind,hash]=meta!.split(' ');if(kind!=='blob')throw Error('Nonblob candidate source');return {path:path!,hash};});
    const verify=()=>{for(const entry of entries){const bytes=readFileSync(join(candidateSource,entry.path));if(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')!==entry.hash)throw Error('Candidate source changed: '+entry.path);}};
    verify();for(const name of ['package.json','package-lock.json'])if(!readFileSync(join(candidateSource,name)).equals(readFileSync(join(source,name))))throw Error('Candidate dependencies differ');
    symlinkSync(realpathSync(join(cache,'node_modules')),join(candidateSource,'node_modules'),'dir');
    const workerDriver=readFileSync(join(checkout,'test/fixtures/v0325-installation/worker-recovery.mjs'));
    writeFileSync(join(output,'executed-worker-recovery.mjs'),workerDriver,{flag:'wx',mode:0o600});
    let workerStatus:number|null=null;
    try{
      const workerOut=execFileSync(process.execPath,[join(output,'executed-worker-recovery.mjs'),candidateSource,output],{cwd:candidateSource,timeout:120000,maxBuffer:8*1024*1024,encoding:'utf8'});
      writeFileSync(join(output,'worker-stdout.log'),workerOut,{flag:'wx',mode:0o600});workerStatus=0;
    }finally{
      verify();json(join(output,'candidate-binding.json'),{format:'memoir-candidate-worker-recovery-1',producerCommit:commit,runtimeCommit:candidate,
        runtimeTree:git('rev-parse',`${candidate}^{tree}`).toString().trim(),trackedBlobsVerified:entries.length,driver:sha(workerDriver),
        scriptedHelper:sha(readFileSync(join(candidateSource,'test/fixtures/local-processing-script.ts'))),lock:sha(lock),node:process.version,status:workerStatus,
        source:candidateSource,dependencyCache:realpathSync(join(cache,'node_modules')),boundary:'Current candidate code resuming copied legacy state; not unchanged-release restoration or v0.4 conversion.'});
    }
  }
  status=0;
}catch(error){
  const e=error as any;
  for(const name of ['stdout','stderr'])if(e[name]?.length)writeFileSync(join(output,'failed-'+name+'.log'),e[name],{flag:'wx',mode:0o600});
  json(join(output,'failed-process.json'),{phase,status:e.status,signal:e.signal,message:String(e.message).slice(0,4000),
    stdoutFile:e.stdout?.length?'failed-stdout.log':null,stderrFile:e.stderr?.length?'failed-stderr.log':null});
  throw Error('Fictional '+phase+' failed; inspect the retained failure files at '+output);
}
finally{
  verifySource();const after=inventory(original);json(join(output,'original-after.json'),after);
  const unchanged=JSON.stringify(before)===JSON.stringify(after);
  json(join(output,'recovery-binding.json'),{format:'memoir-v0325-duty-recovery-1',commit,tree:git('rev-parse',`${commit}^{tree}`).toString().trim(),trackedBlobsVerified:tracked.length,
    lock:sha(lock),driver:sha(driver),node:process.version,status,clientAdminStatus,source,dependencyCache:realpathSync(join(cache,'node_modules')),originalUnchanged:unchanged,
    ...(candidate?{candidateWorkerRuntime:candidate,candidateWorkerBinding:'candidate-binding.json'}:{})});
  if(!unchanged)throw Error('Original artifacts changed');
}
console.log(JSON.stringify({output,status,originalUnchanged:true,workerStarted:!!candidate,conversionReady:false}));
