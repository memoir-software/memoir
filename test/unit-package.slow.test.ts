import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {closeSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {installationInventory,sqliteLogicalDigest} from '../src/installation-capture.ts';

const source=fileURLToPath(new URL('../',import.meta.url));
const text=(r:any)=>r.content.map((c:any)=>c.text??'').join('\n');
test('the actual extracted candidate operates a native unit and checks its captured schema without Git or providers',async t=>{
  const retained=process.env.MEMOIR_PACKAGE_EVIDENCE_DIR;
  const root=mkdtempSync(join(retained?realpathSync(retained):realpathSync(tmpdir()),'memoir-unit-package-'));
  const events:unknown[]=[];
  const record=(value:unknown)=>{events.push(value);writeFileSync(join(root,'trace.json'),JSON.stringify(events,null,2),{mode:0o600});};
  if(retained)console.error('Retained fictional package fixture: '+root);else t.after(()=>rmSync(root,{recursive:true,force:true}));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('MEMOIR_')));
  const run=(file:string,args:string[],cwd=source,stdio?:any)=>{
    const r=spawnSync(file,args,{cwd,env,encoding:'utf8',timeout:120000,stdio});
    record({file,args,cwd,status:r.status,signal:r.signal,stderr:r.stderr,error:r.error?.message});
    assert.equal(r.status,0,r.stderr??r.error?.message);assert.equal(r.signal,null);return r.stdout;
  };
  const children:{process:ReturnType<typeof spawn>;stop():Promise<void>}[]=[];
  function child(script:string,args:string[],cwd:string,shutdown:'signal'|'stdin'='signal'){
    const processChild=spawn(process.execPath,['--no-warnings',script,...args],{cwd,env,stdio:['pipe','pipe','pipe']});
    let output='';processChild.stdout.on('data',b=>output+=b);processChild.stderr.on('data',b=>output+=b);
    const closed=once(processChild,'exit');
    const result={process:processChild,output:()=>output,closed,stop:async()=>{
      if(processChild.exitCode===null&&processChild.signalCode===null){
        if(shutdown==='stdin')processChild.stdin.end();else processChild.kill('SIGTERM');
      }
      const timer=setTimeout(()=>processChild.kill('SIGKILL'),120000);
      try{const [code,signal]=await closed;record({script,code,signal,output});assert.equal(code,0,output);assert.equal(signal,null);}finally{clearTimeout(timer);}
    }};children.push(result);return result;
  }
  async function ready(p:ReturnType<typeof child>,pattern:RegExp){
    return new Promise<RegExpExecArray>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Readiness deadline: '+p.output())),60000);
      const check=()=>{const found=pattern.exec(p.output());if(found){clearTimeout(timer);resolve(found);}};
      p.process.stdout.on('data',check);p.process.stderr.on('data',check);
      p.process.once('error',e=>{clearTimeout(timer);reject(e);});p.process.once('exit',()=>{clearTimeout(timer);reject(Error('Exited before ready: '+p.output()));});check();
    });
  }
  let rpcId=0;
  function stdio(config:string,pkg:string){
    const p=child('src/client-main.ts',[config],pkg,'stdin'),lines=createInterface({input:p.process.stdout}),pending=new Map<number,(v:any)=>void>();
    lines.on('line',line=>{const packet=JSON.parse(line);pending.get(packet.id)?.(packet);pending.delete(packet.id);});
    return {p,call:async(command:string,context?:string,args?:object)=>{
      const id=++rpcId;
      const response=new Promise<any>((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('Client response deadline'));},60000);pending.set(id,value=>{clearTimeout(timer);resolve(value);});});
      p.process.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name:'memoir',arguments:{command,...(context?{context}:{}),...(args?{arguments:args}:{})}}})+'\n');
      const packet=await response;assert.equal(packet.error,undefined,JSON.stringify(packet));assert.equal(packet.result.isError,undefined,JSON.stringify(packet));return packet.result;
    },close:async()=>{
      try{await p.stop();}finally{lines.close();}
    }};
  }
  const failures:unknown[]=[];
  try{
    const commit=run('git',['rev-parse','HEAD']).trim(),archive=join(root,'candidate.tar'),extracted=join(root,'extracted');mkdirSync(extracted,{mode:0o700});
    // The real archive exceeds a subprocess output buffer. Stream to a file;
    // producer and extraction completion remain separate checked facts.
    const fd=openSync(archive,'wx',0o600);try{run('bash',['deploy/release-archive.sh',source,commit,commit],source,['ignore',fd,'pipe']);}finally{closeSync(fd);}
    run('tar',['-xf',archive,'-C',extracted]);const pkg=join(extracted,'next');
    assert.equal(existsSync(join(pkg,'.git')),false);assert.notEqual(spawnSync('git',['rev-parse','--is-inside-work-tree'],{cwd:pkg,env}).status,0);
    run('bash',['tools/install-deps.sh'],pkg);assert.equal(readFileSync(join(pkg,'RELEASE'),'utf8'),commit);
    const admin=(...args:string[])=>JSON.parse(run(process.execPath,['--no-warnings','src/local-admin.ts',...args],pkg));
    const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value),{mode:0o600,flag:'wx'});
    const privateRoot=join(root,'private');mkdirSync(privateRoot,{mode:0o700});const unit=join(privateRoot,'unit'),request=join(privateRoot,'create.json');
    save(request,{name:'Fictional packaged workshop',account:'Fictional owner',endpoint:'http://127.0.0.1:9/v1/commands'});
    const created=admin('unit-create',unit,'create',request);assert.deepEqual(admin('unit-create',unit,'create',request),created);
    let reader=child('src/memory-service.ts',['--unit',unit,'0'],pkg);const port=(await ready(reader,/listening on 127\.0\.0\.1:(\d+)\./))[1];assert.match(reader.output(),new RegExp(commit));
    const endpoint=`http://127.0.0.1:${port}/v1/commands`,connection=JSON.parse(readFileSync(created.connection,'utf8'));
    const clientDir=join(privateRoot,'client');mkdirSync(clientDir,{mode:0o700});const config=join(clientDir,'client.json'),install=join(clientDir,'install.json');
    save(install,{mode:'stdio',expectedHash:null,configuration:{connections:[{...connection,endpoint}]}});admin('client-config',config,'install',install);
    let client=stdio(config,pkg);let started=await client.call('startup');const context=/Context ID: (c-[a-z0-9]+)/.exec(text(started))![1];
    assert.match(text(await client.call('read',context,{memoir:connection.name,page:'index'})),/preserves useful knowledge/);
    await client.call('contribute',context,{memoir:connection.name,text:'Fictional packaged intake survives both foreground restarts.',sources:'own account'});
    const unsent=await client.call('unsent',context,{memoir:connection.name});
    assert.match(text(unsent),/Fictional packaged intake survives both foreground restarts\./);
    await client.close();await reader.stop();
    reader=child('src/memory-service.ts',['--unit',unit,port],pkg);await ready(reader,/listening on/);client=stdio(config,pkg);
    assert.deepEqual(await client.call('unsent',context,{memoir:connection.name}),unsent,'the same context retains the complete unsent response across both restarts');
    const sent=await client.call('send',context,{memoir:connection.name});assert.match(text(sent),/b-[a-z0-9]+/);await client.close();
    const wrong=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer fictional-wrong'},body:JSON.stringify({operation:'contract'})});assert.equal(wrong.status,401);
    const host=join(privateRoot,'host.sqlite');admin('host-resource',host,'fictional-resource','paused');const processing=join(privateRoot,'processing.json'),provider=join(privateRoot,'provider-absent');
    save(processing,{version:1,parallelTurns:1,runtime:join(pkg,'runtime.json'),privateStateRoot:provider,resource:'fictional-resource',accounting:{kind:'configured-per-call',microdollars:1},
      limits:{maxRuns:null,maxCalls:1000,maxCallsPerRun:100,contextCeiling:100000,responseReserve:4096,durationMs:null,recoveryIntervalMs:500}});
    const processor=child('src/local-process.ts',['watch','--unit',unit,processing,'--host-state',host],pkg);await ready(processor,/"processing":"ready"/);
    assert.equal(existsSync(join(unit,'processing-owner.json')),true);await processor.stop();assert.equal(existsSync(join(unit,'processing-owner.json')),false);
    assert.equal(existsSync(provider),false);assert.match(processor.output(),/"calls": 0/);await reader.stop();
    const history=JSON.parse(run(process.execPath,['--no-warnings','test/fixtures/unit-package-history.ts',unit],pkg));
    assert.equal(history.privateEditorRefused,true);assert.equal(history.modelCalls,0);assert.ok(history.counts.source>=4);record({history});
    const capture=join(privateRoot,'capture');run(process.execPath,['--no-warnings','src/unit-database-capture.ts','capture',join(unit,'unit.sqlite'),capture],pkg);
    const kept=join(capture,'database.sqlite'),before=readFileSync(kept),copy=join(privateRoot,'disposable.sqlite');copyFileSync(kept,copy);
    const checked=JSON.parse(run(process.execPath,['--no-warnings','src/unit-backup.ts','check-schema',copy],pkg));assert.equal(checked.executableSchema,'matches-checkout');assert.equal(checked.activation,'not-authorized');
    const logicalBefore=sqliteLogicalDigest(copy);
    const db=new DatabaseSync(copy);try{db.exec('CREATE INDEX fictional_extra ON records(parent)');}finally{db.close();}
    assert.equal(JSON.parse(run(process.execPath,['--no-warnings','src/unit-backup.ts','check',copy],pkg)).executableSchema,'not-checked');
    const mismatch=spawnSync(process.execPath,['--no-warnings','src/unit-backup.ts','check-schema',copy],{cwd:pkg,env,encoding:'utf8',timeout:120000});assert.equal(mismatch.status,1);assert.deepEqual(JSON.parse(mismatch.stderr),{error:'unit_backup_schema'});
    assert.deepEqual(readFileSync(kept),before);assert.equal(existsSync(provider),false);assert.equal(reader.output().includes(connection.token),false);
    // Explicit stopped roots preserve the complete unit and client state without
    // inventing serving restoration or discovering provider/historical paths.
    const runtime=join(privateRoot,'runtime'),configuration=join(privateRoot,'configuration');
    mkdirSync(runtime,{mode:0o700});mkdirSync(configuration,{mode:0o700});mkdirSync(join(runtime,'empty'),{mode:0o700});
    save(join(runtime,'held-conversation.json'),{input:'Fictional retained input',output:'Fictional undelivered output'});
    writeFileSync(join(runtime,'unknown.bin'),Buffer.from([0,255,1,4]),{mode:0o600});
    copyFileSync(processing,join(configuration,'processing.json'));
    for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(host+suffix))copyFileSync(host+suffix,join(configuration,'host.sqlite'+suffix));
    const roots={workshop:unit,'host-catalog':join(privateRoot,'.memoir-placements'),client:clientDir,runtime,configuration};
    const rootsFile=join(privateRoot,'roots.json'),fullCapture=join(privateRoot,'full-capture'),quarantine=join(privateRoot,'quarantine');save(rootsFile,roots);
    const inventory=installationInventory(roots),guard=join(privateRoot,'capture-guard.mjs');
    writeFileSync(guard,`import {registerHooks} from 'node:module';
const denied=${JSON.stringify([...Object.values(roots),fullCapture,quarantine])};
globalThis.captureOpen=path=>{if(denied.some(root=>String(path)===root||String(path).startsWith(root+'/')))throw Error('retained SQLite open');};
const wrapper='data:text/javascript,'+encodeURIComponent('import * as sqlite from "node:sqlite"; export * from "node:sqlite"; export class DatabaseSync extends sqlite.DatabaseSync {constructor(path,options={}){globalThis.captureOpen(path);super(path,options);}}');
registerHooks({resolve(specifier,context,next){return specifier==='node:sqlite'&&context.parentURL!==wrapper?{url:wrapper,shortCircuit:true}:next(specifier,context);}});`,{mode:0o600});
    const preservation=(...args:string[])=>JSON.parse(run(process.execPath,['--no-warnings','--import',guard,'src/installation-capture-cli.ts',...args],pkg));
    const complete=preservation('capture',rootsFile,fullCapture,'--processes-stopped');
    assert.equal(complete.captureComplete,true);assert.equal(complete.roots,5);assert.equal(complete.conversionReady,false);assert.equal(complete.placementAuthorityVerified,false);
    assert.deepEqual(installationInventory(roots),inventory);
    const packet=JSON.parse(readFileSync(join(fullCapture,'manifest.json'),'utf8'));
    const selected=packet.manifest.files.find((f:any)=>f.root==='workshop'&&f.path==='unit.sqlite');assert.ok(selected?.sqlite);
    const snapshotCopy=join(privateRoot,'captured-disposable.sqlite');copyFileSync(join(fullCapture,selected.sqlite.snapshot),snapshotCopy);
    assert.equal(sqliteLogicalDigest(snapshotCopy),logicalBefore,'all typed tables, exact evidence/history and private editor state survive');
    assert.equal(JSON.parse(run(process.execPath,['--no-warnings','src/unit-backup.ts','check-schema',snapshotCopy],pkg)).executableSchema,'matches-checkout');
    const retainedInventory=installationInventory({capture:fullCapture});
    // Lose every original selected path. No command may reconstruct it or use it
    // to interpret the retained package or its historical runtime selectors.
    for(const [name,path] of Object.entries(roots))renameSync(path,join(privateRoot,name+'-unavailable'));
    const inspected=preservation('inspect',fullCapture),restored=preservation('quarantine',fullCapture,quarantine);
    assert.equal(inspected.checksum,complete.checksum);assert.equal(restored.checksum,complete.checksum);assert.equal(restored.state,'quarantined-unactivated');
    assert.equal(restored.originalPathsRecreated,false);assert.equal(restored.servicesStarted,false);assert.equal(restored.placementAuthorityVerified,false);
    assert.deepEqual(readdirSync(quarantine).sort(),['blobs','manifest.json','snapshots']);
    assert.deepEqual(installationInventory({capture:fullCapture}),retainedInventory);
    assert.deepEqual(installationInventory({capture:quarantine}),retainedInventory);
    for(const path of Object.values(roots))assert.equal(existsSync(path),false);
    assert.equal(existsSync(provider),false);assert.equal(children.every(p=>p.process.exitCode===0),true);
    record({pass:true,commit,capture:complete,quarantine:restored,typedSnapshotEqual:true,retainedSQLiteOpened:false,scope:'actual extracted native commands and stdio client; scripted ordinary/private editor history; exact stopped named-root capture and inert quarantine; no provider/Linux/installed/model/serving-restoration claim'});
  }catch(error){failures.push(error);}finally{
    const cleanup=await Promise.allSettled(children.map(p=>p.stop()));
    for(const result of cleanup)if(result.status==='rejected')failures.push(result.reason);
    if(failures.length===1)throw failures[0];
    if(failures.length>1)throw new AggregateError(failures,'Package fixture and cleanup failures');
  }
});
