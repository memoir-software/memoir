/** Destructive only to its own fictional services on a disposable hosted VM.
 * Never run on an installed Memoir host. This is an opt-in acceptance driver,
 * deliberately outside the ordinary suite; it needs native systemd and sudo. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync,copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,readdirSync,realpathSync,renameSync,statSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

assert.equal(process.argv[2],'--disposable-github-vm');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.platform,'linux');
assert.ok(process.getuid!()>0&&process.getgid!()>0);
assert.equal(readFileSync('/proc/1/comm','utf8').trim(),'systemd');
const parent=realpathSync(process.env.RUNNER_TEMP!);
assert.match(parent,/^\/[A-Za-z0-9_./-]+$/);
const root=mkdtempSync(join(parent,'memoir-linux-'));
const evidence=join(root,'evidence');mkdirSync(evidence,{mode:0o700});
const source=fileURLToPath(new URL('../',import.meta.url));
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('MEMOIR_')));
const events:unknown[]=[];
const record=(event:unknown)=>{events.push(event);writeFileSync(join(evidence,'trace.json'),JSON.stringify(events,null,2),{mode:0o600});};
const run=(file:string,args:string[],options:{cwd?:string;ok?:boolean;stdio?:any}={})=>{
  const r=spawnSync(file,args,{cwd:options.cwd??source,env,encoding:'utf8',timeout:120000,stdio:options.stdio});
  record({file,args,status:r.status,signal:r.signal,error:r.error?.message,stdout:r.stdout,stderr:r.stderr});
  if(options.ok!==false){assert.equal(r.status,0,r.stderr??r.error?.message);assert.equal(r.signal,null);}
  return r;
};
const sudo=(...args:string[])=>run('sudo',['-n',...args]).stdout;
const system=(...args:string[])=>sudo('systemctl',...args);
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value),{mode:0o600,flag:'wx'});
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
async function until(check:()=>boolean,label:string){
  const deadline=Date.now()+60000;
  for(;;){if(check())return;assert.ok(Date.now()<deadline,label);await new Promise(resolve=>setTimeout(resolve,250));}
}
const registered:string[]=[];
const observedPids=new Map<string,number>();
const show=(name:string)=>Object.fromEntries(system('show',name,
  '-p','MainPID','-p','ActiveState','-p','SubState','-p','User','-p','Group','-p','WorkingDirectory',
  '-p','ExecStart','-p','FragmentPath','-p','Restart','-p','RestartUSec','-p','RestartPreventExitStatus',
  '-p','TimeoutStopUSec','-p','SendSIGKILL','-p','ExecMainStatus','-p','NRestarts')
  .trim().split('\n').map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));
const journal=(name:string)=>sudo('journalctl','--no-pager','-o','cat','-u',name);
function stopped(name:string){
  system('stop',name);
  const status=show(name),pid=observedPids.get(name);
  assert.equal(status.MainPID,'0');assert.equal(status.ActiveState,'inactive');
  assert.equal(status.ExecMainStatus,'0');
  if(pid)assert.equal(existsSync(`/proc/${pid}`),false);
  record({stopped:name,status});
}
let failure:unknown;
try{
  sudo('true');record({platform:process.platform,node:process.version,uid:process.getuid!(),gid:process.getgid!(),
    kernel:run('uname',['-a']).stdout,systemd:run('systemctl',['--version']).stdout,os:readFileSync('/etc/os-release','utf8')});
  const commit=run('git',['rev-parse','HEAD']).stdout.trim();
  const archive=join(root,'candidate.tar'),extracted=join(root,'extracted');mkdirSync(extracted,{mode:0o700});
  const fd=openSync(archive,'wx',0o600);
  try{run('bash',['deploy/release-archive.sh',source,commit,commit],{stdio:['ignore',fd,'pipe']});}finally{closeSync(fd);}
  run('tar',['-xf',archive,'-C',extracted]);const pkg=join(extracted,'next');
  assert.equal(existsSync(join(pkg,'.git')),false);assert.equal(readFileSync(join(pkg,'RELEASE'),'utf8'),commit);
  record({commit,archiveSha256:createHash('sha256').update(readFileSync(archive)).digest('hex'),
    lockSha256:createHash('sha256').update(readFileSync(join(pkg,'package-lock.json'))).digest('hex')});
  run('bash',['tools/install-deps.sh'],{cwd:pkg});
  const admin=(...args:string[])=>JSON.parse(run(process.execPath,['--no-warnings','src/local-admin.ts',...args],{cwd:pkg}).stdout);
  const privateRoot=join(root,'private');mkdirSync(privateRoot,{mode:0o700});
  const unit=join(privateRoot,'unit'),request=join(privateRoot,'create.json');
  const server=createServer();await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=(server.address() as {port:number}).port;await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  const endpoint=`http://127.0.0.1:${port}/v1/commands`;
  save(request,{name:'Fictional Linux workshop',account:'Fictional Linux owner',endpoint});
  const created=admin('unit-create',unit,'create',request);assert.deepEqual(admin('unit-create',unit,'create',request),created);
  const connection=JSON.parse(readFileSync(created.connection,'utf8'));
  const hostState=join(privateRoot,'host.sqlite'),runtime=join(privateRoot,'runtime.json'),processing=join(privateRoot,'processing.json');
  const provider=join(privateRoot,'provider-absent');copyFileSync(join(pkg,'runtime.json'),runtime);run('chmod',['600',runtime]);
  admin('host-resource',hostState,'fictional-resource','paused');
  save(processing,{version:1,parallelTurns:1,runtime,privateStateRoot:provider,resource:'fictional-resource',accounting:{kind:'configured-per-call',microdollars:1},
    limits:{maxRuns:null,maxCalls:1000,maxCallsPerRun:100,contextCeiling:100000,responseReserve:4096,durationMs:null,recoveryIntervalMs:500}});
  const spec=join(privateRoot,'spec.json'),service=join(privateRoot,'service');save(spec,{unit,hostState,processing,port,files:{}});
  const prepared=JSON.parse(run(process.execPath,['--no-warnings','src/systemd-service.ts','prepare',spec,service],{cwd:pkg}).stdout);
  assert.equal(prepared.uid,process.getuid!());assert.equal(prepared.gid,process.getgid!());
  const [reader,processor]=prepared.files as string[];assert.match(reader,/^memoir-[a-f0-9]{16}-reader\.service$/);assert.match(processor,/^memoir-[a-f0-9]{16}-processor\.service$/);
  for(const name of [reader,processor]){
    const target=join('/etc/systemd/system',name);assert.equal(existsSync(target),false);
    // Register before mutation so failure cleanup also sees a partial install.
    registered.push(name);sudo('install','-o','root','-g','root','-m','600',join(service,name),target);
    copyFileSync(join(service,name),join(evidence,name));
  }
  sudo('systemd-analyze','verify',...registered.map(name=>join('/etc/systemd/system',name)));
  system('daemon-reload');system('enable',...registered);
  for(const name of registered)assert.equal(system('is-enabled',name).trim(),'enabled');
  system('start',reader);await until(()=>journal(reader).includes(`listening on 127.0.0.1:${port}.`),'reader readiness');
  system('start',processor);await until(()=>journal(processor).includes('"processing":"ready"'),'processor readiness');
  for(const [name,script] of [[reader,'memory-service.ts'],[processor,'local-process.ts']]){
    const status=show(name),pid=Number(status.MainPID);assert.ok(pid>0);observedPids.set(name,pid);
    assert.equal(status.ActiveState,'active');assert.equal(status.User,String(process.getuid!()));assert.equal(status.Group,String(process.getgid!()));
    assert.equal(status.WorkingDirectory,pkg);assert.equal(status.FragmentPath,join('/etc/systemd/system',name));
    assert.equal(status.Restart,'always');assert.equal(status.RestartUSec,'10s');assert.equal(status.TimeoutStopUSec,'infinity');assert.equal(status.SendSIGKILL,'no');assert.equal(status.NRestarts,'0');
    if(name===processor)assert.equal(status.RestartPreventExitStatus,'20');
    assert.equal(realpathSync(`/proc/${pid}/exe`),realpathSync(process.execPath));assert.equal(statSync(`/proc/${pid}`).uid,process.getuid!());
    const argv=readFileSync(`/proc/${pid}/cmdline`,'utf8').split('\0').filter(Boolean);
    assert.deepEqual(argv,[process.execPath,join(pkg,'src',script),...(name===reader?['--unit',unit,String(port)]:['watch','--unit',unit,processing,'--host-state',hostState])]);
    assert.match(journal(name),new RegExp(commit));record({loaded:name,status,pid,argv});
  }
  assert.ok(existsSync(join(unit,'processing-owner.json')));assert.equal(existsSync(provider),false);
  const {MemoirClient,HttpCommandBackend}=await import(pathToFileURL(join(pkg,'src/memoir-client.ts')).href);
  const client=new MemoirClient([{name:connection.name,backend:new HttpCommandBackend(endpoint,connection.token)}]);
  const call=async(command:string,context?:string,args?:object)=>{
    const result=await client.call({command,...(context?{context}:{}),...(args?{arguments:args}:{})});
    record({command,result});
    if(result.isError!==undefined){
      const message=`Memoir command ${command} failed; see the Linux acceptance trace`;
      console.error(message);
      assert.fail(message);
    }
    return result;
  };
  try{
    const context=/Context ID: (c-[a-z0-9]+)/.exec(text(await call('startup')))![1];
    assert.match(text(await call('read',context,{memoir:connection.name,page:'index'})),/preserves useful knowledge/);
    const contribution='Fictional Linux service intake survives native reader restart.';
    const {item}=JSON.parse(text(await call('contribute',context,{memoir:connection.name,text:contribution,sources:'own account'})));
    assert.equal(item,1);
    const wrong=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer fictional-wrong'},body:JSON.stringify({operation:'contract'}),signal:AbortSignal.timeout(60000)});assert.equal(wrong.status,401);
    stopped(processor);assert.equal(existsSync(join(unit,'processing-owner.json')),false);
    assert.match(journal(processor),/"calls":\s*0/);assert.equal(existsSync(provider),false);
    stopped(reader);
    // The reader must be restartable while processor configuration is absent.
    renameSync(processing,processing+'.preserved');renameSync(hostState,hostState+'.preserved');
    system('start',reader);await until(()=>show(reader).ActiveState==='active'&&Number(show(reader).MainPID)>0,'reader restart');
    // HTTP startup may lag Type=simple. A contract probe has no account effects.
    await until(()=>journal(reader).split(`listening on 127.0.0.1:${port}.`).length>=3,'second reader readiness');
    observedPids.set(reader,Number(show(reader).MainPID));
    const unsent=JSON.parse(text(await call('unsent',context,{memoir:connection.name})));
    assert.deepEqual(unsent.items,[{item,kind:'report',text:contribution,sources:'own account'}]);
    assert.match(text(await call('read',context,{memoir:connection.name,page:'index'})),/preserves useful knowledge/);
    const {batches}=JSON.parse(text(await call('send',context,{memoir:connection.name})));
    assert.equal(batches.length,1);
    assert.equal(batches[0].kind,'report');
    assert.deepEqual(batches[0].items,[item]);
    assert.match(batches[0].batch,/^b-[a-z0-9]{6}$/);
    assert.equal(show(processor).MainPID,'0');assert.equal(existsSync(provider),false);stopped(reader);
  }finally{client.close();}
  record({acceptance:'passed',commit,scope:'Linux parser, actual loaded services and process identity, account read/intake/restart, paused processor and graceful cessation; no boot, inference, restoration or live installation claim'});
}catch(error){failure=error;record({acceptance:'failed',error:error instanceof Error?error.stack:String(error)});}
finally{
  const cleanupErrors:unknown[]=[];
  for(const name of [...registered].reverse()){
    try{
      writeFileSync(join(evidence,name+'.journal'),journal(name),{mode:0o600});
      system('disable',name);stopped(name);
      // Only the exact files this run installed, after verified cessation.
      sudo('rm','--',join('/etc/systemd/system',name));
    }catch(error){cleanupErrors.push(String(error));}
  }
  if(registered.length)try{system('daemon-reload');}catch(error){cleanupErrors.push(String(error));}
  // Raw diagnostic families, never a consistent backup or restoration package.
  // They remain useful even if cessation itself failed; do not SQLite-open them.
  const privateRoot=join(root,'private'),captured=join(evidence,'diagnostic-private');
  if(existsSync(privateRoot))try{
    cpSync(privateRoot,captured,{recursive:true,errorOnExist:true,force:false});
    const hashes:Record<string,string>={};
    const walk=(path:string,prefix='')=>{for(const entry of readdirSync(path,{withFileTypes:true})){
      const name=prefix+entry.name,file=join(path,entry.name);
      if(entry.isDirectory())walk(file,name+'/');else if(entry.isFile())hashes[name]=createHash('sha256').update(readFileSync(file)).digest('hex');
      else throw Error('Unexpected diagnostic entry');
    }};walk(captured);save(join(evidence,'diagnostic-sha256.json'),hashes);
  }catch(error){cleanupErrors.push(String(error));}
  record({cleanupErrors});
  writeFileSync(join(evidence,'result.json'),JSON.stringify({pass:!failure&&!cleanupErrors.length,root,cleanupErrors,limits:['no real reboot/shutdown','no provider calls or model quality','no live deployment or restoration']},null,2),{mode:0o600});
  // The workflow uploads this bounded evidence directory even on failure.
  console.log('Linux acceptance evidence: '+evidence);
  if(failure||cleanupErrors.length)process.exitCode=1;
}
