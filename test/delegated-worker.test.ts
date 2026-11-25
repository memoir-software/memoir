import {scriptedNames} from '../tools/scripted-names.ts';
import {scriptedRead} from './helpers.ts';
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,decodeJwt,SignJWT} from 'jose';
import {mkdtempSync,rmSync,realpathSync,readdirSync,readFileSync,writeFileSync,statSync,chmodSync,symlinkSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {RemoteWorkerReads,loadRemoteWorkerReads,type RemoteWorkerConnection} from '../src/remote-worker-client.ts';
import {workerTools} from '../src/runner.ts';
import {worker,markdown} from './helpers.ts';
import {bindUnitPlacementAuthority,reserveUnitHandoverDestination,issuePrivateChallenge,answerPrivateChallenge,preparePrivateHandover,confirmPrivateStage,activatePrivateHandover,stageUnitHandover,retireUnitHandoverSource} from '../src/unit-handover.ts';
import {digest,row,MemoirError} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {WorkerReadHolders} from '../src/worker-read-holder.ts';
const id=()=>crypto.randomUUID();
async function fixture(holdersInUnit=false){
  let clock=holdersInUnit?Date.now()-3600_000:Date.parse('2026-10-25T12:00:00Z');
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-delegated-worker-')));
  chmodSync(dir,0o755); // Supported credential container; its holder child stays private.
  const make=(name:string)=>{const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional owner',true);e.fund(m.memoir,100000,id());return {e,m,a};};
  const local=make('Finance'),source=make('Company'),issuerKey=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const grant=grantDelegatedReading(source.e,source.m.memoir,local.m.memoir,'finance-key',publicSigningKey(issuerKey));
  const sourceConfig:DelegatedConfiguration={endpoint:'',issuers:[]};
  const server=createMemoryService(source.e,{delegated:sourceConfig});server.listen(0,'127.0.0.1');await once(server,'listening');
  sourceConfig.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
  let issues=0,requests=0;
  // Count actual authorization signatures, not private-key property reads:
  // current configuration checks may inspect the key without issuing a token.
  const sign=SignJWT.prototype.sign,signing=mock.method(SignJWT.prototype,'sign',async function(this:SignJWT,...args:Parameters<typeof sign>){
    const token=await sign.apply(this,args);if(decodeJwt(token).aud===source.m.memoir)issues++;return token;
  });
  const signingKey={...issuerKey};
  const config:DelegatedConfiguration={endpoint:'https://unused-local-issuer.invalid/v1/commands',issuers:[{memoir:local.m.memoir,kid:'finance-key',privateJwk:signingKey,routes:[{target:source.m.memoir,endpoint:sourceConfig.endpoint,grant}]}]};
  const routes:RemoteWorkerConnection[]=[{from:local.m.memoir,name:'company',target:source.m.memoir,endpoint:sourceConfig.endpoint,grant}];
  server.on('request',()=>requests++);
  const holderRoot=holdersInUnit?join(dir,'Finance'):dir;
  const options={privateStateRoot:holderRoot,configuration:()=>config};
  const connect=()=>local.e.remoteReads=new RemoteWorkerReads(local.e,()=>routes,options);connect();
  const holderFiles=()=>readdirSync(join(holderRoot,'worker-read-holders')).filter(f=>f.endsWith('.json')).map(f=>join(holderRoot,'worker-read-holders',f));
  const holders=()=>holderFiles().map(f=>JSON.parse(readFileSync(f,'utf8')));
  return {dir,local,source,config,sourceConfig,routes,grant,connect,issues:()=>issues,requests:()=>requests,advance:(seconds:number)=>clock+=seconds*1000,holderFiles,holders,
    close:async()=>{signing.mock.restore();await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});if(local.e.store.db.isOpen)local.e.close();source.e.close();rmSync(dir,{recursive:true,force:true});}};
}
function page(f:Awaited<ReturnType<typeof fixture>>,name:string,body:string,requires:string[]=[],parent=f.source.m.index){const {e,m}=f.source;const p={id:'p_'+id().replaceAll('-',''),memoir:m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:e.now()};p.revision=contentRevision(p);e.store.put(row('page',p.id,m.memoir,p));const ancestor=e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);e.store.put(ancestor);return p.id;}
function calls(e:Engine,w:ReturnType<typeof worker>,delivery?:any){
  const all=workerTools(e,w.token,'report',delivery);
  const raw=async(name:string,args:any,key:string=id())=>{args=scriptedNames(e,e.session(w.token).memoir,args);const tool=all.find(t=>t.name===name)!;assert.ok(tool,name);const given=tool.prepareArguments?await tool.prepareArguments(args):args;return JSON.parse((await tool.execute(key,given as any) as any).content[0].text);};
  return (name:string,args:any,key?:string)=>name==='read'&&key===undefined?scriptedRead(raw,args):raw(name,args,key);
}
test('assigned worker investigates optionally, then publishes local supported knowledge through ordinary tools',async()=>{
  const f=await fixture();try{
    const {local:a,source:b}=f,pre=page(f,'principles','Company uses baseline forecasts.'),target=page(f,'forecast','Company baseline method.',[],pre);
    const source=a.e.admitSource(a.m.memoir,a.a.account,'Finance instruction','Finance adds a stress-test before sign-off.');
    const w=worker(a.e,a.m.memoir),call=calls(a.e,w),accounts=b.e.store.list('account').length;
    assert.equal(f.issues(),0);assert.equal(f.requests(),0);
    const read=await call('read',{memoir:'company',page:'forecast'});
    assert.equal(read.result.page,'forecast');assert.equal(read.result.deliveredPreparation,undefined);
    assert.doesNotMatch(JSON.stringify(read.result),/openingCharacters|openingMinimumCharacters/);
    assert.equal(b.e.store.list('account').length,accounts);assert.equal(b.e.store.list('task').length,0);assert.equal(b.e.store.list('remote-read-credential').length,0);
    assert.equal(a.e.store.get(target),undefined);assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
    const observed=await call('preparation',{memoir:'company',page:'forecast'});assert.ok(observed.result.every((p:any)=>p.delivered));
    assert.equal(f.issues(),1,'valid reads do not call the local issuer');
    await call('read',{page:a.m.index});await call('source_read',{source});
    await call('edit_prepare',{page:a.m.index});await call('draft_write',{page:a.m.index,markdown:markdown('Index',`Finance keeps its own forecasting instruction separate from the Company baseline that a worker may inspect through the reading connection. The local instruction adds a stress-test before sign-off.[^finance] This page records that additional step without inventing a test threshold, an approval decision or evidence that anyone has completed it. Reading the Company method gives context for the distinction; it does not enroll Finance’s worker in Company or authorize changes there. The retained local source supports the Finance instruction, while the optional remote investigation remains a separate observation. Future readers can use the citation to check exactly what was requested before drawing a stronger conclusion.\n\n[^finance]: ${source}`)});
    const review=await call('publication_review',{summary:'Finance stress-test',explanation:'Retain the local instruction; the optional Company investigation distinguishes its baseline from this local addition.',sources:[source]});
    await call('publication_commit',{token:review.token});
    await call('task_finish',{outcome:'success',completion:'Saved Finance’s supported stress-test rule after inspecting the Company baseline; no Company changes.'});
    assert.match(a.e.store.get(a.m.index)!.data.body,/stress-test/);assert.equal(a.e.store.get(w.task)!.state,'finished');
    assert.equal(b.e.store.list('publication').length,0);assert.equal(b.e.store.list('unsent-item').length,0);
    const holder=f.holders()[0],claims=decodeJwt(holder.authorization.token);assert.equal(claims.role,'report');assert.equal(claims.role,a.e.store.get(w.session)!.data.role);assert.equal(claims.exp!-claims.iat!,1800);
    const ordinary=JSON.stringify(a.e.store.list('worker-remote'));assert.ok(!ordinary.includes(holder.key.d));assert.ok(!ordinary.includes(holder.authorization.token));
    assert.ok(!JSON.stringify(read).includes(holder.authorization.token));
  }finally{await f.close();}
});
test('expiry renews lazily with stable context, key, namespace and rejected pending output across restart',{timeout:60_000},async t=>{
  const f=await fixture();try{
    // This exercises identity/restart semantics, not wall-clock availability.
    // Explicit deadline tests advance their own clocks; the real test timeout guards hangs.
    t.mock.method(performance,'now',()=>0);t.mock.timers.enable({apis:['setTimeout']});
    const a=f.local,w=worker(a.e,a.m.memoir),target=page(f,'method','RETAIN THIS EXACT OUTPUT'),later=page(f,'later','LATER OUTPUT');let reject=true,rejected:any;
    await calls(a.e,w)('read',{memoir:'company',page:'index'});
    let call=calls(a.e,w,(_name:any,_call:any,output:any)=>{if(reject){rejected=JSON.parse(output.content[0].text);throw new MemoirError('delivery_too_large','fixture rejected');}});
    await assert.rejects(()=>call('read',{memoir:'company',page:'method'}),/fixture rejected/);
    const pending=structuredClone(a.e.store.list('worker-remote')[0].data),first=f.holders()[0];
    assert.equal(pending.acknowledge,undefined);assert.equal(pending.packet,undefined);assert.equal(f.source.e.store.list('worker-page-delivery').filter(r=>r.data.page===target).length,0);
    assert.equal(statSync(f.holderFiles()[0]).mode&0o777,0o600);assert.equal(statSync(join(f.dir,'worker-read-holders')).mode&0o777,0o700);
    // Reopen the actual local database and reload private configuration, keeping the intact session.
    const db=a.e.databasePath,now=a.e.now.bind(a.e);a.e.close();a.e=openUnitEngine(join(db,'..'),{now});f.connect();reject=false;call=calls(a.e,w);
    const updated=f.source.e.store.get(target)!;updated.data.body='LATEST SIGNED WORKER CONTENT';updated.data.revision=contentRevision(updated.data);f.source.e.store.put(updated);
    f.advance(1800);assert.equal(f.issues(),1,'clock advance and restart do no renewal work');
    const recovered=await call('read',{memoir:'company',page:'later'});
    assert.equal(recovered.result.page,'method');assert.match(recovered.recovered,/did not run/);
    assert.match(recovered.result.markdown,/LATEST SIGNED WORKER CONTENT/);assert.notEqual(recovered.result.revision,rejected.result.revision);assert.notEqual(recovered.result.readAt,rejected.result.readAt);assert.equal(f.issues(),2);
    const next=f.holders()[0];assert.equal(next.key.d,first.key.d);assert.equal(next.authorization.context,first.authorization.context);
    assert.notEqual(next.authorization.token,first.authorization.token);assert.equal(f.source.e.store.list('remote-reader').length,1);
    assert.equal((await call('read',{memoir:'company',page:'later'})).result.page,'later');assert.equal(f.issues(),2);
    assert.equal(f.source.e.store.list('worker-page-delivery').length,0);
    const fresh=worker(a.e,a.m.memoir),freshRead=await calls(a.e,fresh)('read',{memoir:'company',page:'method'});assert.equal(freshRead.result.deliveredPreparation,undefined);
    assert.equal(f.source.e.store.list('remote-reader').length,2);assert.equal(new Set(f.holders().map(h=>h.thumbprint)).size,2);
  }finally{t.mock.timers.reset();await f.close();}
});
test('valid authorization survives loader restart and secrets never enter transfer packages',async()=>{
  const f=await fixture();try{
    const a=f.local,w=worker(a.e,a.m.memoir),file=join(f.dir,'connections.json');
    const issuer=f.config.issuers[0],authority=join(f.dir,'authority.json');
    writeFileSync(authority,JSON.stringify({format:'memoir-authority-1',...issuer,routes:issuer.routes.map(({endpoint,...r})=>r)}),{mode:0o600});
    writeFileSync(file,JSON.stringify({connections:f.routes.map(({endpoint,...c})=>c),addresses:Object.fromEntries(issuer.routes.map(r=>[r.target,r.endpoint])),delegated:{endpoint:f.config.endpoint,issuers:[{authority}]}}),{mode:0o600});
    loadRemoteWorkerReads(a.e,file,f.dir);await calls(a.e,w)('read',{memoir:'company',page:'index'});
    const first=f.holders()[0];loadRemoteWorkerReads(a.e,file,f.dir);await calls(a.e,w)('preparation',{memoir:'company',page:'index'});
    assert.deepEqual(f.holders()[0],first,'restart retains the valid token without renewal');
    await calls(a.e,w)('draft_list',{});
    await calls(a.e,w)('task_finish',{outcome:'success',completion:'Inspected the optional Company context.'});
    chmodSync(a.e.databasePath,0o600);
    // Native portable storage contains no host-private holder state.
    a.e.remoteReads=undefined;
    const all=JSON.stringify(a.e.store.db.prepare('SELECT * FROM records').all());assert.ok(!all.includes(first.key.d));assert.ok(!all.includes(first.authorization.token));
  }finally{await f.close();}
});
test('missing, corrupt, nonprivate and symlinked holder refuse without replacing retained context',async()=>{
  for(const mode of ['missing','missing-directory','corrupt','permissions','directory-permissions','symlink']){
    const f=await fixture();try{
      const a=f.local,w=worker(a.e,a.m.memoir);await calls(a.e,w)('read',{memoir:'company',page:'index'});
      const file=f.holderFiles()[0],original=readFileSync(file,'utf8'),state=structuredClone(a.e.store.list('worker-remote')[0]);
      const requests=f.requests();
      if(mode==='missing')renameSync(file,file+'.preserved');
      if(mode==='missing-directory')rmSync(join(f.dir,'worker-read-holders'),{recursive:true});
      if(mode==='directory-permissions')chmodSync(join(f.dir,'worker-read-holders'),0o755);
      if(mode==='corrupt')writeFileSync(file,'{ corrupt');
      if(mode==='permissions')chmodSync(file,0o644);
      if(mode==='symlink'){renameSync(file,file+'.preserved');symlinkSync(file+'.preserved',file);}
      f.connect();await assert.rejects(()=>calls(a.e,w)('read',{memoir:'company',page:'index'}),/remote_worker_context_lost|private_directory_required/);
      assert.deepEqual(a.e.store.list('worker-remote')[0],state);assert.equal(f.issues(),1);assert.equal(f.requests(),requests);
      if(mode==='missing'||mode==='missing-directory')assert.equal(existsSync(file),false,'Missing expected holder must never regenerate');
      if(mode==='corrupt')assert.notEqual(readFileSync(file,'utf8'),original);
    }finally{await f.close();}
  }
});
test('typed expiry recovery retries once, while stop and local route removal prevent renewal or output',async()=>{
  const f=await fixture();try{
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);await call('read',{memoir:'company',page:'index'});
    const actual=globalThis.fetch;let requests=0;
    try{
      globalThis.fetch=async()=>{requests++;return new Response(JSON.stringify({error:'delegated_expired'}),{status:403});};
      await assert.rejects(()=>call('preparation',{memoir:'company',page:'index'}),/connection unavailable/);
      assert.equal(requests,2);assert.equal(f.issues(),2);
    }finally{globalThis.fetch=actual;}
    const task=a.e.store.get(w.task)!;task.state='stopped';a.e.store.put(task);f.advance(1800);
    await assert.rejects(()=>call('read',{memoir:'company',page:'index'}),/task_not_running/);assert.equal(f.issues(),2);
  }finally{await f.close();}
});
test('grant denial and outages preserve pending state and unrelated local work',async()=>{
  const f=await fixture();try{
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);await call('read',{memoir:'company',page:'index'});
    revokeDelegatedReading(f.source.e,f.grant);
    await assert.rejects(()=>call('find',{memoir:'company',query:'company'}),/connection unavailable/);assert.equal(f.issues(),1);
    assert.ok(a.e.store.list('worker-remote')[0].data.pending);
    assert.equal((await call('read',{page:a.m.index})).status,'delivered');
    const actual=globalThis.fetch;try{globalThis.fetch=async()=>{throw Error('fixture offline');};await assert.rejects(()=>call('read',{memoir:'company',page:'index'}),/connection unavailable/);}finally{globalThis.fetch=actual;}
    assert.equal((await call('read',{page:a.m.index})).status,'delivered');
  }finally{await f.close();}
});
test('private sources, scope, forbidden operations and malformed packets cannot gain admission',async()=>{
  const f=await fixture();try{
    const a=f.local,b=f.source,w=worker(a.e,a.m.memoir),call=calls(a.e,w);
    const secret=b.e.admitSource(b.m.editor,b.a.account,'Private editor source','SECRET CANARY');
    assert.equal((await call('source_read',{memoir:'company',source:secret})).result.error,'unavailable');
    await assert.rejects(()=>a.e.remoteReads!.call(w.token,'memory',{memoir:'company',text:'NO'},id(),()=>{}),/remote_read_only/);
    const source=b.e.admitSource(b.m.memoir,b.a.account,'Shared source','ORIGINAL EVIDENCE');
    const remote=await call('source_read',{memoir:'company',source});assert.match(remote.result.id,/^company\/[a-f0-9]{16}\/s-/);
    await assert.rejects(()=>call('source_read',{source:remote.result.id}),/unavailable/);
    const actual=globalThis.fetch,previous=a.e.store.list('worker-remote')[0].data.acknowledge;
    try{
      globalThis.fetch=async(...args:any[])=>{const r=await actual(args[0],args[1]),body=await r.json() as any;body.result.teaching=[{page:'sys_fake',revision:'bad',presentation:'bad'}];return new Response(JSON.stringify(body),{status:r.status});};
      await assert.rejects(()=>call('read',{memoir:'company',page:'index'}),/remote_read_response/);
    }finally{globalThis.fetch=actual;}
    assert.equal(a.e.store.list('worker-remote')[0].data.acknowledge,previous);
    const recovered=await call('read',{memoir:'company',page:'index'});assert.equal(recovered.result.status,'delivered');
    const key=id(),args={memoir:'company',page:'index'},admitted=await call('read',args,key);
    a.e.remoteReads=undefined;assert.deepEqual(await calls(a.e,w)('read',args,key),admitted);
    assert.deepEqual(a.e.store.receipt('instruction-delivery:'+digest(w.token),key)!.output,admitted);
  }finally{await f.close();}
});
test('operator issuer route/key changes and async role/config changes cannot release cached output',async()=>{
  for(const change of ['remove','key','role','connection'] as const){
    const f=await fixture();try{
      const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);await call('read',{memoir:'company',page:'index'});
      const actual=globalThis.fetch,request=id(),state=a.e.store.list('worker-remote')[0];let pending:any;
      const observations=()=>['foreign-read','foreign-observed','foreign-validation','worker-remote-preparation'].map(kind=>a.e.store.list(kind,{actor:w.session}));
      const before=observations();
      try{
        globalThis.fetch=async(...args:any[])=>{const response=await actual(args[0],args[1]);
          pending=structuredClone(a.e.store.get(state.id)!.data.pending);const packet=(await response.clone().json()).result;
          assert.equal(packet.target,f.source.m.memoir);assert.equal(packet.requestId,pending.requestId);assert.equal(packet.preparation.target.page,f.source.m.index);
          if(change==='remove')f.config.issuers[0].routes=[];
          if(change==='key')f.config.issuers[0].kid='replacement-key';
          if(change==='role'){const s=a.e.store.get(w.session)!;s.data.role='editor';a.e.store.put(s);}
          if(change==='connection')f.routes[0].endpoint+='changed';
          return response;
        };
        const code={remove:'remote_read_configuration',key:'foreign_route_changed',role:'unavailable',connection:'foreign_route_changed'}[change];
        await assert.rejects(()=>call('preparation',{memoir:'company',page:'index'},request),{code});
      }finally{globalThis.fetch=actual;}
      assert.ok(pending);assert.deepEqual(a.e.store.get(state.id)!.data.pending,pending);assert.deepEqual(observations(),before);
      assert.equal(a.e.store.receipt('instruction-delivery:'+digest(w.token),request),undefined);assert.deepEqual(a.e.store.list('incident'),[]);
      assert.equal(a.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(f.source.m.index)!.n,0);
      assert.equal(a.e.store.list('worker-remote-preparation').length,0);
      assert.equal(f.issues(),1);
    }finally{await f.close();}
  }
});
test('timed-out private holder loading starts no late issuance or remote request',async t=>{
  const f=await fixture();try{
    const a=f.local,w=worker(a.e,a.m.memoir),call=calls(a.e,w);await call('read',{memoir:'company',page:'index'});
    const holder=f.holders()[0],requests=f.requests();f.advance(1800);
    let release!:(value:any)=>void,entered!:()=>void;
    const started=new Promise<void>(resolve=>entered=resolve),gate=new Promise<any>(resolve=>release=resolve);
    t.mock.method(WorkerReadHolders.prototype,'load',async()=>{entered();return gate;});
    t.mock.timers.enable({apis:['setTimeout']});
    const pending=call('preparation',{memoir:'company',page:'index'});await started;
    t.mock.timers.tick(5001);await assert.rejects(()=>pending,/connection_timeout/);
    release(holder);await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(f.issues(),1);assert.equal(f.requests(),requests);assert.deepEqual(f.holders()[0],holder);
  }finally{t.mock.timers.reset();await f.close();}
});

test('private pull retains a finished signed read as history over two moves, with its expired holder left at origin',async t=>{
  const f=await fixture(true);
  try{
    const source=join(f.dir,'Finance'),a=f.local,w=worker(a.e,a.m.memoir);
    await calls(a.e,w)('read',{memoir:'company',page:'index'});
    await calls(a.e,w)('draft_list',{});
    await calls(a.e,w)('task_finish',{outcome:'success',completion:'Checked the fictional Company index.'});
    const history=()=>['worker-remote','worker-reading-route','worker-read-authority'].flatMap(kind=>a.e.store.list(kind));
    const original=history(),holderFile=f.holderFiles()[0],holder=readFileSync(holderFile);
    const signKey=async()=>exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
    let from=source,predecessor=bindUnitPlacementAuthority(source,{memoir:a.m.memoir,generation:1,privateKey:await signKey()});
    a.e.close();
    for(const generation of [2,3]){
      const parent=join(f.dir,'host-'+generation);mkdirSync(parent,{mode:0o700});
      const to=join(parent,'Finance'),privateKey=await signKey(),endpoint='http://127.0.0.1:4327/v1/commands';
      const reservation=reserveUnitHandoverDestination(to,{mode:'private-pull',memoir:a.m.memoir,operation:id(),predecessor,
        successor:{generation,publicKey:publicSigningKey(privateKey),endpoint},privateKey});
      const request={memoir:a.m.memoir,generation:generation-1,operation:reservation.operation,successor:reservation.successor,processesStopped:true as const};
      const answer=(phase:'reserved'|'staged')=>answerPrivateChallenge(to,issuePrivateChallenge(from,request,phase));
      if(generation===2){
        const held=JSON.parse(holder.toString());
        const live=t.mock.method(Date,'now',()=>held.authorization.expiresAt*1000-1000);
        try{await assert.rejects(preparePrivateHandover(from,request,answer('reserved')),{code:'handover_runtime_unsupported'});}
        finally{live.mock.restore();}
        const active=openUnitEngine(from);
        try{
          const read=active.store.list('worker-remote')[0],route=active.store.list('worker-reading-route')[0];
          for(const [original,changed] of [[read,{...read,data:{...read.data,pending:{}}}],[route,{...route,parent:'another-task'}]]){
            active.store.put(changed);
            try{await assert.rejects(preparePrivateHandover(from,request,answer('reserved')),{code:'handover_runtime_unsupported'});}
            finally{active.store.put(original);}
          }
        }finally{active.close();}
        writeFileSync(holderFile,JSON.stringify({...held,authorization:{...held.authorization,expiresAt:Math.floor(Date.now()/1000)+900}}));
        await assert.rejects(preparePrivateHandover(from,request,answer('reserved')),{code:'handover_runtime_unsupported'});
        writeFileSync(holderFile,holder);
        renameSync(holderFile,holderFile+'.orphan');
        await assert.rejects(preparePrivateHandover(from,request,answer('reserved')),{code:'handover_runtime_unsupported'});
        renameSync(holderFile+'.orphan',holderFile);
      }
      const pkg=await preparePrivateHandover(from,request,answer('reserved'));
      assert.ok(pkg.signed.document.files.every(x=>!x.path.includes('holder')));
      stageUnitHandover(to,pkg);
      const activated=await activatePrivateHandover(to,{memoir:a.m.memoir,operation:request.operation,
        commitment:pkg.signed.document.commitment,processesStopped:true},confirmPrivateStage(from,request,answer('staged')));
      retireUnitHandoverSource(from,activated.receipt);
      assert.throws(()=>openUnitEngine(from),{code:'unit_fenced'});
      assert.equal(existsSync(join(to,'worker-read-holders')),false);
      assert.deepEqual(readFileSync(holderFile),holder);
      a.e=openUnitEngine(to);
      assert.deepEqual(history(),original);assert.throws(()=>a.e.session(w.token),{code:'unavailable'});
      if(generation===2)a.e.close();
      from=to;predecessor={memoir:a.m.memoir,generation,publicKey:publicSigningKey(privateKey)};
    }
  }finally{await f.close();}
});
