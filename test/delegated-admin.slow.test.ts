import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,realpathSync,readFileSync,writeFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPair,exportJWK} from 'jose';
import {openUnitEngine} from '../src/unit-engine.ts';
import {signDelegatedProof} from '../src/delegated-read-auth.ts';
const env=()=>{const e:NodeJS.ProcessEnv={...process.env,NODE_NO_WARNINGS:'1'};delete e.MEMOIR_DELEGATED_CONFIGURATION;return e;};
const cli=(file:string,...args:string[])=>JSON.parse(execFileSync(process.execPath,[`src/${file}.ts`,...args],{encoding:'utf8',env:env(),timeout:120000}));
const write=(path:string,v:unknown)=>writeFileSync(path,JSON.stringify(v),{mode:0o600});
const fixtureRoot=(prefix:string)=>realpathSync(mkdtempSync(join(process.env.MEMOIR_DELEGATED_EVIDENCE_DIR??tmpdir(),prefix)));
function nativeUnit(root:string,name:string){
  const directory=join(root,name),request=join(root,name+'-create.json');
  write(request,{name,account:name+' owner',endpoint:'http://127.0.0.1:9/v1/commands'});
  const created=cli('local-admin','unit-create',directory,name,request);
  assert.equal(created.state,'complete');
  const connection=JSON.parse(readFileSync(created.connection,'utf8'));
  assert.equal(connection.identity,created.memoir);assert.equal(connection.name,name);
  return {directory,...created,token:connection.token};
}
async function service(database:string,configuration?:string){
  const child=spawn(process.execPath,['src/memory-service.ts','--unit',database,'0'],{env:{...env(),...(configuration?{MEMOIR_DELEGATED_CONFIGURATION:configuration}:{})},stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
  const port=await new Promise<string>((resolve,reject)=>{
    const timeout=setTimeout(()=>{child.kill();reject(Error('service startup timeout'));},60000);
    child.stderr.on('data',()=>{const m=/listening on 127.0.0.1:(\d+)/.exec(output);if(m){clearTimeout(timeout);resolve(m[1]);}});
    child.once('exit',()=>{clearTimeout(timeout);reject(Error('service startup refused'));});
  });
  return {url:`http://127.0.0.1:${port}/v1/commands`,output:()=>output,stop:async()=>{if(child.exitCode!==null||child.signalCode!==null)return;const exited=once(child,'exit');child.kill('SIGTERM');await exited;}};
}
test('native private setup, route discovery, direct signed reads, restart and explicit new-key/new-grant rotation',{timeout:120000},async()=>{
  const root=fixtureRoot('memoir-delegated-native-'),f=nativeUnit(root,'finance'),c=nativeUnit(root,'company'),finance=f.directory,company=c.directory;
  const account=f.token;
  const fc=join(root,'finance.json'),cc=join(root,'company.json'),descriptor=join(root,'descriptor.json');
  const fe='https://finance.example/v1/commands',ce='https://company.example/v1/commands';
  const fa=join(root,'finance-authority.json');const firstKey=cli('delegated-admin','key-new',fa,f.memoir,'key-one');
  const desc=cli('delegated-admin','descriptor',fa,f.memoir);write(descriptor,desc);
  const denied=spawnSync(process.execPath,['src/delegated-admin.ts','grant',company,c.memoir,descriptor,'--authenticated-fingerprint','wrong'],{env:env(),encoding:'utf8'});assert.equal(denied.status,1);
  const grant=cli('delegated-admin','grant',company,c.memoir,descriptor,'--authenticated-fingerprint',desc.fingerprint).grant;
  let authority=JSON.parse(readFileSync(fa,'utf8'));authority.routes=[{target:c.memoir,grant,name:'company'}];write(fa,authority);
  let config={addresses:{[c.memoir]:ce},delegated:{endpoint:fe,issuers:[{authority:fa}]}};write(fc,config);write(cc,{delegated:{endpoint:ce,issuers:[]}});
  let fs=await service(finance,fc),cs:Awaited<ReturnType<typeof service>>|undefined;
  const holder=await exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
  const request=async(url:string,endpoint:string,token:string,body:any)=>{
    const dpop=await signDelegatedProof(holder,token,endpoint,body,Math.floor(Date.now()/1000));
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,dpop},body:JSON.stringify(body)});return await response.json() as any;
  };
  const proofless=async(url:string,body:any)=>{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${account}`},body:JSON.stringify(body)});return await r.json() as any;};
  try{
    cs=await service(company,cc);
    const contract=(await proofless(fs.url,{operation:'contract'})).result;assert.equal(contract.routes[0].grant,grant);
    const started=(await proofless(fs.url,{operation:'command',contract:{api:contract.api,teaching:contract.teaching},alias:'finance',input:{command:'startup',arguments:{indexes:false}}})).result;
    const discovered=(await request(fs.url,fe,account,{operation:'delegated_discover',contract:{api:contract.api,teaching:contract.teaching},context:started.context,target:f.memoir})).result;
    assert.equal(discovered.root,f.memoir);assert.equal(discovered.routes[0].grant,grant);assert.equal(discovered.routes[0].target,c.memoir);
    const authorize=async(selected=grant)=>(await request(fs.url,fe,account,{operation:'delegated_authorize',issuer:f.memoir,target:c.memoir,grant:selected,context:started.context})).result;
    const auth=await authorize();assert.ok(auth.token);assert.ok(auth.expiresAt<=Math.floor(Date.now()/1000)+1800);
    const read={operation:'delegated_read',contract:{api:contract.api,teaching:contract.teaching},target:c.memoir,context:auth.context,role:auth.role,requestId:crypto.randomUUID(),command:'read',arguments:{page:'index'},received:started.teaching,maxBytes:1024*1024,handleScope:'company/0123456789abcdef'};
    const result=await request(cs.url,ce,auth.token,read);assert.ok(result.result);assert.match(result.result.result.markdown,/# company \/ index/);
    await cs.stop();cs=await service(company,cc);
    assert.equal((await request(cs.url,ce,auth.token,read)).result.result.markdown,result.result.result.markdown);
    await fs.stop();fs=await service(finance,fc);assert.equal((await authorize()).context,auth.context);
    const fc2=join(root,'finance-new.json'),fa2=join(root,'finance-authority-new.json');cli('delegated-admin','key-new',fa2,f.memoir,'key-two');const desc2=cli('delegated-admin','descriptor',fa2,f.memoir);write(descriptor,desc2);
    const grant2=cli('delegated-admin','grant',company,c.memoir,descriptor,'--authenticated-fingerprint',desc2.fingerprint).grant;assert.notEqual(grant2,grant);
    authority=JSON.parse(readFileSync(fa2,'utf8'));authority.routes=[{target:c.memoir,grant:grant2,name:'company'}];write(fa2,authority);config={addresses:{[c.memoir]:ce},delegated:{endpoint:fe,issuers:[{authority:fa2}]}};write(fc2,config);
    await fs.stop();fs=await service(finance,fc2);const auth2=await authorize(grant2);assert.ok(auth2.token);assert.notEqual(auth2.context,auth.context);
    assert.equal((await request(cs.url,ce,auth.token,read)).result.result.markdown,result.result.result.markdown); // explicit overlap
    cli('delegated-admin','revoke',company,grant);
    assert.equal((await request(cs.url,ce,auth.token,read)).error,'delegated_denied');
    const read2={...read,context:auth2.context,requestId:crypto.randomUUID()};assert.ok((await request(cs.url,ce,auth2.token,read2)).result);
    await cs.stop();cs=await service(company,cc);assert.equal((await request(cs.url,ce,auth.token,read)).error,'delegated_denied');
    const selected=openUnitEngine(company,{readOnly:true}),store=selected.store;try{assert.equal(store.list('account').length,1);assert.equal(store.list('task').length,0);assert.equal(store.list('allocation').length,0);assert.equal(store.list('run').length,0);assert.equal(store.list('inference-call').length,0);assert.equal(store.list('delegated-read-grant').length,2);assert.ok(store.list('delegated-read-grant').every(g=>g.memoir===c.memoir));}finally{selected.close();}
    for(const value of [firstKey,desc,result,fs.output(),cs.output()]){const out=JSON.stringify(value);assert.ok(!out.includes(account));assert.ok(!out.includes(auth.token));assert.ok(!out.includes(JSON.parse(readFileSync(fa,'utf8')).privateJwk.d));}
  }finally{await fs.stop();await cs?.stop();}
});
test('native reader no-config compatibility and malformed/unsafe configuration fails before listening',{timeout:120000},async()=>{
  const root=fixtureRoot('memoir-delegated-refusals-'),unit=nativeUnit(root,'fixture'),database=unit.directory,account=unit.token;
  const s=await service(database);try{const r=await fetch(s.url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${account}`},body:'{"operation":"contract"}'});assert.equal(r.status,200);}finally{await s.stop();}
  const path=join(root,'unsafe.json');
  for(const scenario of ['malformed','unsafe','missing-delegated']){
    writeFileSync(path,scenario==='malformed'?'PRIVATE-CONTENT-DO-NOT-ECHO':scenario==='missing-delegated'?'{"connections":[]}':'{"delegated":{"endpoint":"https://source.example/v1/commands","issuers":[]}}',{mode:0o600});chmodSync(path,scenario==='unsafe'?0o644:0o600);
    const child=spawnSync(process.execPath,['src/memory-service.ts','--unit',database,'0'],{env:{...env(),MEMOIR_DELEGATED_CONFIGURATION:path},encoding:'utf8',timeout:60000});assert.equal(child.status,1);assert.doesNotMatch(child.stderr,/listening|PRIVATE-CONTENT-DO-NOT-ECHO/);
  }
});

// The legacy shared-database export/import plus reader-restart journey is
// retired with positional reader launch. Its exact assertions remain at d22c9d27.
// Native grant/rotation/restart checks above and unit movement tests exercise
// the supported lifecycle; they do not claim old workflow continuity.
