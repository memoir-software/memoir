/** Actual private commands and controlled foreground processes; no inference. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {copyFileSync,chmodSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {privateDirectory,checkedPath} from '../src/private-files.ts';
import {tmpdir} from 'node:os';
import {openUnitEngine} from '../src/unit.ts';
import {sqliteLogicalDigest} from '../src/installation-capture.ts';
import {publicSigningKey} from '../src/private-configuration.ts';
import {fixtureConfig} from './fixtures/local-processing-script.ts';
import {prepare} from './helpers.ts';
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const key=()=>generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});
const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>!['MEMOIR_DELEGATED_CONFIGURATION','MEMOIR_UPDATE_CONFIGURATION','MEMOIR_FEEDBACK_CONFIGURATION','MEMOIR_REMOTE_WORKER_CONNECTIONS'].includes(k)));
function inventory(directory:string,prefix=''):unknown[]{
  return readdirSync(directory).sort().flatMap(name=>{const path=join(directory,name),stat=lstatSync(path),entry={path:prefix+name,kind:stat.isDirectory()?'directory':'file',mode:stat.mode&0o777};
    assert.equal(stat.isSymbolicLink(),false);return stat.isDirectory()?[entry,...inventory(path,prefix+name+'/')]:[{...entry,bytes:stat.size,sha256:sha(path)}];});
}
async function freePort(){const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));return port;}
type Running={child:ReturnType<typeof spawn>;output:()=>string;closed:Promise<{code:number|null;signal:NodeJS.Signals|null}>;stop:()=>Promise<void>};

test('exact restore preserves used private state and sibling files, then old retries respect real moves and deletion',async()=>{
  const retained=process.env.MEMOIR_RESTORE_EVIDENCE_DIR;
  if(retained){assert.ok(isAbsolute(retained));assert.equal(checkedPath(retained),retained);privateDirectory(retained);for(const parent of [realpathSync(tmpdir()),resolve('.')])assert.ok(retained!==parent&&!retained.startsWith(parent+'/'),'retained evidence must be outside checkout and runner TMPDIR');}
  const root=mkdtempSync(join(realpathSync(retained??tmpdir()),'memoir-restore-operator-'));
  if(retained)console.error('Retained fictional restore story: '+root);
  const events:unknown[]=[],children:Running[]=[];
  const record=(value:unknown)=>{events.push(value);save(join(root,'commands.json'),events);};
  const request=(name:string,value:unknown)=>{const path=join(root,name+'.json');save(path,value);return path;};
  const cli=(script:string,args:string[],extra:Record<string,string>={},success=true)=>{
    const result=spawnSync(process.execPath,['--no-warnings',script,...args],{env:{...cleanEnv(),...extra},encoding:'utf8',timeout:120_000});
    record({script,args,status:result.status,signal:result.signal,stdout:result.stdout,stderr:result.stderr});assert.equal(result.error,undefined);assert.equal(result.signal,null,result.stderr);assert.equal(result.status,success?0:1,result.stderr);
    return JSON.parse(success?result.stdout:result.stderr);
  };
  const admin=(...args:string[])=>cli('src/local-admin.ts',args);
  async function start(script:string,args:string[],ready:RegExp):Promise<Running>{
    const child=spawn(process.execPath,['--no-warnings',script,...args],{env:cleanEnv(),stdio:['ignore','pipe','pipe']});let output='',exited=false;
    child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
    const closed=once(child,'close').then(([code,signal])=>{exited=true;record({process:script,pid:child.pid,code,signal,output});return {code,signal};});
    const waitReady=new Promise<void>((done,reject)=>{const timer=setTimeout(()=>reject(Error('Readiness deadline: '+output)),60_000),check=()=>{if(ready.test(output)){clearTimeout(timer);done();}};
      child.stdout.on('data',check);child.stderr.on('data',check);child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('exit',()=>{clearTimeout(timer);reject(Error('Exited before readiness: '+output));});});
    const running={child,closed,output:()=>output,async stop(){if(!exited)child.kill('SIGTERM');let timer:ReturnType<typeof setTimeout>|undefined;
      try{const result=await Promise.race([closed,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Cessation deadline: '+output)),120_000);})]);assert.deepEqual(result,{code:0,signal:null});
        assert.throws(()=>process.kill(child.pid!,0),{code:'ESRCH'});record({ceased:script,pid:child.pid,scope:'this controlled foreground child only'});
      }finally{clearTimeout(timer);}}};children.push(running);await waitReady;record({ready:script,pid:child.pid});return running;
  }
  let copyNumber=0;
  function logical(directory:string){
    const target=join(root,'disposable-'+(++copyNumber));mkdirSync(target,{mode:0o700});const family=['unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.sqlite-journal'].filter(name=>existsSync(join(directory,name))),before=family.map(name=>({name,sha256:sha(join(directory,name))}));
    for(const {name,sha256} of before){copyFileSync(join(directory,name),join(target,name));chmodSync(join(target,name),0o600);assert.equal(sha(join(target,name)),sha256);}
    assert.deepEqual(family.map(name=>({name,sha256:sha(join(directory,name))})),before,'complete family copied and checked before SQL opening');
    const digest=sqliteLogicalDigest(join(target,'unit.sqlite'));assert.deepEqual(family.map(name=>({name,sha256:sha(join(directory,name))})),before);return digest;
  }
  const host=join(root,'host');mkdirSync(host,{mode:0o700});const source=join(host,'generation-1'),moved=join(host,'generation-2'),sibling=join(host,'unrelated');
  const opens=join(root,'restore-opens.jsonl'),family=['unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.sqlite-journal'];let attempt=0;
  function restore(command:string,directory:string,input:unknown,forbidden:string[],success=true){
    const path=request('restore-'+(++attempt),input),start=existsSync(opens)?readFileSync(opens,'utf8').length:0;
    const result=spawnSync(process.execPath,['--no-warnings','--import','./test/fixtures/unit-restore-observe.ts','src/unit-restore.ts',command,directory,path],{env:{...cleanEnv(),MEMOIR_RESTORE_OPEN_LOG:opens,MEMOIR_RESTORE_DENY_DATABASES:JSON.stringify(forbidden)},encoding:'utf8',timeout:120_000});
    const observed=existsSync(opens)?readFileSync(opens,'utf8').slice(start).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s).path as string):[];
    record({restore:command,directory,input,status:result.status,signal:result.signal,stdout:result.stdout,stderr:result.stderr,observed});assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,success?0:1,result.stderr);
    assert.ok(observed.length,'constructor witness must observe the real catalog opens');assert.ok(observed.some(path=>path.endsWith('/catalog.sqlite')));
    const destination=(input as {destination:string}).destination,allowed=[join(directory,'unit.sqlite'),join(dirname(directory),'.memoir-placements','catalog.sqlite'),join(destination,'capture-check.sqlite'),join(destination,'working.sqlite'),':memory:'];
    for(const path of observed){assert.ok(allowed.includes(path),'unexpected DatabaseSync construction: '+path);assert.ok(!forbidden.some(no=>path===no||path.startsWith(no+'/')),path);}return JSON.parse(success?result.stdout:result.stderr);
  }
  async function move(from:string,to:string,generation:number,authority:any,endpoint:string){
    const secret=key(),operation='move-to-'+generation,reservation=admin('unit-reserve',to,request('reserve-'+generation,{memoir:authority.memoir,operation,predecessor:authority,successor:{generation,publicKey:publicSigningKey(secret),endpoint},privateKey:secret}));
    const responder=await start('src/unit-handover-service.ts',[to,endpoint],/listening/);
    try{const pkg=admin('unit-prepare',from,request('move-'+generation,{memoir:authority.memoir,generation:generation-1,operation,successor:reservation.successor,processesStopped:true})),packet=request('package-'+generation,pkg),transport=join(root,'transport-'+generation);mkdirSync(transport,{mode:0o700});
      for(const file of pkg.signed.document.files){const target=join(transport,file.path);if(file.path.startsWith('durable/'))mkdirSync(dirname(target),{mode:0o700,recursive:true});copyFileSync(join(pkg.directory,file.path),target);chmodSync(target,0o600);}
      admin('unit-stage',to,packet,transport);const result=admin('unit-activate',to,request('activate-'+generation,{memoir:authority.memoir,operation,commitment:pkg.signed.document.commitment,processesStopped:true}));
      assert.equal(result.state,'active');assert.equal(result.generation,generation);assert.equal(admin('unit-retire',from,request('receipt-'+generation,result.receipt)).state,'retired');return {memoir:authority.memoir,generation,publicKey:publicSigningKey(secret)};
    }finally{await responder.stop();}
  }
  async function observe(directory:string,port:number,owner:string,member:string,revoked:string,replaced:string){
    const reader=await start('src/memory-service.ts',['--unit',directory,String(port)],/listening on 127\.0\.0\.1/),url=`http://127.0.0.1:${port}/v1/commands`;
    try{const current=async(token:string,memoir?:string)=>{const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({operation:'current_pages',...(memoir?{memoir}:{})}),signal:AbortSignal.timeout(60_000)});const result={status:response.status,body:await response.json() as any};record({accountObservation:{directory,memoir:memoir??'ordinary',status:result.status,body:result.body}});return result;};
      const ordinary=await current(member);assert.equal(ordinary.status,200);assert.match(JSON.stringify(ordinary.body),/Ordinary fictional knowledge revision 2/);assert.doesNotMatch(JSON.stringify(ordinary.body),/Private editor/);
      const privateName=read(join(directory,'unit.json')).editor.scope,hidden=await current(member,privateName),unknown=await current(member,'m_'+'0'.repeat(32)),ownerView=await current(owner,privateName);assert.equal(hidden.status,403);assert.deepEqual(hidden,unknown);assert.doesNotMatch(JSON.stringify(hidden.body),/Private editor/);assert.equal(ownerView.status,200);assert.match(JSON.stringify(ownerView.body),/Private editor fictional knowledge revision 2/);
      for(const token of [revoked,replaced])assert.equal((await current(token)).status,401);
      const engine=openUnitEngine(directory);try{const unit=engine.store.unit!,privateSource=engine.store.list('source').find(r=>r.memoir===unit.editor.scope&&r.data.content==='Private editor exact evidence 2.')!,privateTask=engine.store.list('task').find(r=>r.memoir===unit.editor.scope)!;assert.ok(privateSource);assert.ok(privateTask);
        const ordinaryContext=engine.contexts.open(member,crypto.randomUUID());prepare(engine,ordinaryContext.token,ordinaryContext.entry);
        const refusal=(action:()=>unknown)=>{let caught:any;try{action();}catch(error){caught=error;}assert.equal(caught?.code,'unavailable');const value={code:caught.code,message:caught.message};assert.doesNotMatch(JSON.stringify(value),/Private editor|exact evidence/);return value;};
        const privateRefusals=[()=>engine.read(ordinaryContext.token,unit.editor.root),()=>engine.sourceRead(ordinaryContext.token,privateSource.id),()=>engine.pageHistory(ordinaryContext.token,unit.editor.root),()=>engine.tasks.inspect(ordinaryContext.token,privateTask.id,true)].map(refusal);
        const unknownRefusals=[()=>engine.read(ordinaryContext.token,'p_'+'0'.repeat(32)),()=>engine.sourceRead(ordinaryContext.token,'s_'+'0'.repeat(32)),()=>engine.pageHistory(ordinaryContext.token,'p_'+'0'.repeat(32)),()=>engine.tasks.inspect(ordinaryContext.token,'task_'+'0'.repeat(32),true)].map(refusal);assert.deepEqual(privateRefusals,unknownRefusals);
        const ownerContext=engine.contexts.open(owner,crypto.randomUUID());prepare(engine,ownerContext.token,ownerContext.entry);prepare(engine,ownerContext.token,unit.editor.root);assert.match(JSON.stringify(engine.sourceRead(ownerContext.token,privateSource.id)),/Private editor exact evidence 2/);assert.ok(engine.pageHistory(ownerContext.token,unit.editor.root).revisions.length>=2);assert.equal(engine.tasks.inspect(ownerContext.token,privateTask.id,true).id,privateTask.id);
      }finally{engine.close();}
      record({privacy:{ordinary:true,privateEditorRefused:true,knownPrivatePageSourceHistoryTaskRefused:true,unknownEquivalent:true,ownerPrivatePositive:true,revokedAndReplaced401:true},directory});
    }finally{await reader.stop();}
  }
  try{
    const port=await freePort(),endpoint=`http://127.0.0.1:${port}/v1/commands`;
    const created=admin('unit-create',source,'workshop',request('create',{name:'Fictional workshop',account:'Fictional owner',endpoint}));
    admin('unit-create',sibling,'unrelated',request('sibling',{name:'Fictional unrelated',account:'Fictional sibling owner',endpoint:'http://127.0.0.1:9/v1/commands'}));
    cli('test/fixtures/unit-package-history.ts',[source]);
    const granted=admin('unit-access',source,'member',request('member',{operation:'grant',memoir:created.memoir,name:'Fictional participant',scope:null,endpoint,connection:'workshop'}));
    const revoked=admin('unit-access',source,'revoked',request('revoked',{operation:'grant',memoir:created.memoir,name:'Revoked participant',scope:null,endpoint,connection:'workshop'}));admin('unit-access',source,'revoke',request('revoke',{operation:'revoke',credential:revoked.credential}));
    const replacement=admin('unit-access',source,'replacement',request('replacement',{operation:'replace',credential:granted.credential,scope:null,endpoint,connection:'workshop'}));
    const owner=read(created.connection).token,member=read(replacement.connection).token,old=read(revoked.connection).token,replaced=read(granted.connection).token;
    const authority=admin('unit-bind',source,request('bind',{memoir:created.memoir,generation:1,privateKey:key()})),siblingBefore=inventory(sibling);
    await observe(source,port,owner,member,old,replaced);
    const hostState=join(root,'resource.sqlite');admin('host-resource',hostState,fixtureConfig.resource,'paused');const configuration=request('processing',{...fixtureConfig,runtime:resolve('runtime.json'),privateStateRoot:join(root,'absent-provider-state'),limits:{...fixtureConfig.limits,maxRuns:null,durationMs:null}});
    const processor=await start('src/local-process.ts',['watch','--unit',source,configuration,'--host-state',hostState],/"processing":"ready"/);assert.equal(existsSync(join(source,'processing-owner.json')),true);await processor.stop();assert.equal(existsSync(join(source,'processing-owner.json')),false);assert.equal(existsSync(join(root,'absent-provider-state')),false);const processorSummary=JSON.parse(processor.output().slice(processor.output().indexOf('\n')+1));assert.equal(processorSummary.calls,0);assert.equal(processorSummary.runs,0);assert.equal(processorSummary.reason,'operator_stop');assert.deepEqual(processorSummary.errors,[]);record({processorSummary});
    const before=logical(source),capture={memoir:created.memoir,generation:1,operation:'exact-one',processesStopped:true,destination:join(root,'recovery-one')};
    save(join(root,'baselines.json'),{ordinaryAndPrivateHistoryProducer:'test/fixtures/unit-package-history.ts',generation1Logical:before,sibling:siblingBefore});
    const prepared=restore('prepare',source,capture,[sibling,join(capture.destination,'snapshot.sqlite')]);assert.equal(prepared.state,'held');assert.throws(()=>openUnitEngine(source),{code:'unit_fenced'});
    const input={...capture,commitment:prepared.commitment},snapshot=sha(join(capture.destination,'snapshot.sqlite'));
    for(const name of family)writeFileSync(join(source,name),'Fictional damaged '+name,{mode:0o600});
    assert.equal(restore('restore',source,input,[sibling,join(capture.destination,'snapshot.sqlite')]).state,'active');const restoredLogical=logical(source);assert.equal(restoredLogical,before);record({logicalPreservation:{generation:1,before,after:restoredLogical}});
    for(const name of family)for(const area of ['preserved','displaced'])assert.equal(readFileSync(join(capture.destination,area,name),'utf8'),'Fictional damaged '+name);
    assert.equal(sha(join(capture.destination,'snapshot.sqlite')),snapshot);assert.deepEqual(inventory(sibling),siblingBefore);await observe(source,port,owner,member,old,replaced);
    await move(source,moved,2,authority,`http://127.0.0.1:${await freePort()}/v1/commands`);assert.equal(read(join(moved,'unit.json')).generation,2);
    const oldSource=inventory(source),firstHost=inventory(host),firstArchive=inventory(capture.destination);assert.equal(restore('restore',source,input,[source,moved,sibling,capture.destination]).state,'superseded');assert.deepEqual(inventory(source),oldSource);assert.deepEqual(inventory(host),firstHost);assert.deepEqual(inventory(capture.destination),firstArchive);
    const second={...capture,generation:2,operation:'exact-two',destination:join(root,'recovery-two')},movedBefore=logical(moved),secondPrepared=restore('prepare',moved,second,[source,sibling,join(second.destination,'snapshot.sqlite')]);
    record({generation2LogicalBefore:movedBefore});assert.equal(secondPrepared.state,'held');writeFileSync(join(moved,'unit.sqlite'),'Fictional moved-generation damage',{mode:0o600});const secondInput={...second,commitment:secondPrepared.commitment};
    assert.equal(restore('restore',moved,secondInput,[source,sibling,join(second.destination,'snapshot.sqlite')]).state,'active');const movedAfter=logical(moved);assert.equal(movedAfter,movedBefore);record({logicalPreservation:{generation:2,before:movedBefore,after:movedAfter}});await observe(moved,await freePort(),owner,member,old,replaced);
    const later=openUnitEngine(moved);later.fund(created.memoir,3,'after-restore');later.close();const laterBytes=inventory(moved),laterHost=inventory(host),secondArchive=inventory(second.destination);assert.equal(restore('restore',moved,secondInput,[source,moved,sibling,second.destination]).state,'active');assert.deepEqual(inventory(moved),laterBytes);assert.deepEqual(inventory(host),laterHost);assert.deepEqual(inventory(second.destination),secondArchive);
    const movedEndpoint=read(join(moved,'handover-in','reservation.json')).successor.endpoint;
    admin('unit-delete',moved,request('delete',{memoir:created.memoir,generation:2,operation:'terminal',processesStopped:true}));assert.throws(()=>openUnitEngine(moved),{code:'unit_fenced'});
    const deleted=inventory(moved),terminalHost=inventory(host);assert.equal(restore('restore',moved,secondInput,[source,moved,sibling,second.destination]).state,'deleted');assert.deepEqual(inventory(moved),deleted);assert.deepEqual(inventory(host),terminalHost);assert.deepEqual(inventory(second.destination),secondArchive);
    const changed=restore('restore',moved,{...secondInput,operation:'different'},[source,moved,sibling,second.destination],false);assert.equal(changed.error,'unit_restore_binding');
    assert.deepEqual(inventory(sibling),siblingBefore);record({result:'pass',productionTeaching:true,providerCalls:0,scope:'source CLI/foreground processes only; no installed/global cessation/power-loss/older-backup claim'});
  }finally{
    for(const child of children)if(child.child.exitCode===null&&child.child.signalCode===null)try{await child.stop();}catch(error){record({cleanupFailure:String(error)});child.child.kill('SIGKILL');await child.closed;}
    await Promise.all(children.map(child=>child.closed));
    save(join(root,'closed-manifest.json'),{closed:true,files:inventory(root)});if(!retained)rmSync(root,{recursive:true,force:true});
  }
});
