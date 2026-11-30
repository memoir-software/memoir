import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,writeFileSync,readFileSync,statSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import type {Server} from 'node:http';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createClientService,createClientMcp} from '../src/client-mcp.ts';
import {MemoirClient,HttpCommandBackend} from '../src/memoir-client.ts';
import {ClientStateStore} from '../src/client-state.ts';
import {loadClientConfiguration} from '../src/client-config.ts';
import {changeClientConfiguration} from '../src/local-client-config.ts';
import {connectorBinding,contextBinding} from '../src/mcp-protocol.ts';
import {connectorTool,contextTool} from '../src/memoir-tool.ts';
import {digest} from '../src/store.ts';
const issuer='https://mcp-client.example',redirect='https://claude.ai/api/mcp/auth_callback';
const text=(r:any)=>r.content.map((c:any)=>c.text).join('\n');
const context=(r:any)=>/Context ID: (c-[a-z0-9]+)/.exec(text(r))![1];
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
async function listen(server:Server){server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${(server.address() as any).port}`;}
async function backend(name:string){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-backend-'))),{engine:e,unit}=createUnitEngine(join(dir,'unit'),`Fictional ${name}`,crypto.randomUUID());
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,name,true);
  const server=createMemoryService(e),base=await listen(server),endpoint=base+'/v1/commands';
  return {e,m,a,endpoint,connection:{name,endpoint,token:a.token},stop:async()=>{await close(server);e.close();rmSync(dir,{recursive:true,force:true});}};
}
const client=(connections:{name:string;endpoint:string;token:string}[])=>new MemoirClient(connections.map(c=>({name:c.name,backend:new HttpCommandBackend(c.endpoint,c.token)})));
const rpc=(base:string,token:string,method:string,params?:any,origin?:string)=>fetch(base+'/v1/mcp',{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{ }),...(origin?{origin}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
async function call(base:string,token:string,input:any){const r=await rpc(base,token,'tools/call',{name:'memoir',arguments:input});assert.equal(r.status,200);return (await r.json() as any).result;}
/** Real HTTP registration, CSRF form, PKCE code exchange and rotating refresh. */
async function login(base:string,token:string){
  const registered=await fetch(base+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'Fictional MCP client connector',redirect_uris:[redirect]})});
  assert.equal(registered.status,201);const id=(await registered.json() as any).client_id;
  const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
  const query=new URLSearchParams({response_type:'code',client_id:id,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',resource:issuer+'/v1/mcp',state:'fictional-state'});
  const page=await (await fetch(base+'/oauth/authorize?'+query)).text();
  const hidden=Object.fromEntries([...page.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1],m[2].replace(/&#(\d+);/g,(_,c)=>String.fromCharCode(Number(c)))]));
  const submitted=await fetch(base+'/oauth/authorize',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',origin:issuer},body:new URLSearchParams({...hidden,token})});
  assert.equal(submitted.status,302);const code=new URL(submitted.headers.get('location')!).searchParams.get('code')!;
  const exchange=await fetch(base+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:id,redirect_uri:redirect,code,code_verifier:verifier})});
  assert.equal(exchange.status,200);return {id,...await exchange.json() as any};
}
const refresh=(base:string,id:string,token:string)=>fetch(base+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:id,refresh_token:token})});

test('private client configurations select startup pages per login and keep other connections available',async t=>{
  const alpha=await backend('alpha'),beta=await backend('beta');
  t.after(async()=>{await alpha.stop();await beta.stop();});
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-startup-config-')));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'local.json'),connections=[alpha.connection,beta.connection];
  const startupPages=[{memoir:'beta',page:'index'}];
  writeFileSync(path,JSON.stringify({connections,startupPages}),{mode:0o600});
  const local=loadClientConfiguration(path,false).client!;
  try{
    const call=createClientMcp(local);
    const request=(input:unknown)=>call({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'memoir',arguments:input}});
    const first=(await request({command:'startup'})).result;
    assert.match(text(first),/^# beta \/ index$/m);assert.doesNotMatch(text(first),/^# alpha \/ index$/m);
    const read=(await request({command:'read',context:context(first),arguments:{memoir:'alpha',page:'index'}})).result;
    assert.match(text(read),/^# alpha \/ index$/m);
  }finally{local.close();}
  const tokens=[randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
  const hostedPath=join(dir,'bundles.json');
  writeFileSync(hostedPath,JSON.stringify({bundles:[{token:tokens[0],connections,startupPages},{token:tokens[1],connections}]}),{mode:0o600});
  const bundles=loadClientConfiguration(hostedPath,true).bundles!;
  try{
    const selected=await bundles[0].client.call({command:'startup'});
    assert.doesNotMatch(text(selected),/^# alpha \/ index$/m);assert.match(text(selected),/^# beta \/ index$/m);
    const ordinary=await bundles[1].client.call({command:'startup'});
    assert.match(text(ordinary),/^# alpha \/ index$/m);assert.match(text(ordinary),/^# beta \/ index$/m);
  }finally{for(const bundle of bundles)bundle.client.close();}
});

test('MCP-client-only OAuth and bearer login isolate individual bundles without a cohost account',async()=>{
  const a=await backend('alpha'),b=await backend('beta'),dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-')));
  const alphaToken=randomBytes(32).toString('base64url'),betaToken=randomBytes(32).toString('base64url');
  const oauthDatabase=join(dir,'oauth.sqlite'),options={publicUrl:issuer,oauthDatabase};
  const path=join(dir,'mcp-client.json');let operation=0;
  const make=(token=alphaToken)=>{
    changeClientConfiguration(path,`change-${++operation}`,{mode:'hosted',expectedHash:existsSync(path)?digest(readFileSync(path,'utf8')):null,
      configuration:{...options,bundles:[{token,connections:[a.connection]},{token:betaToken,connections:[b.connection]}]}});
    const installed=loadClientConfiguration(path,true);return createClientService(installed.bundles!,installed);
  };
  let server=make(),base=await listen(server);
  try{
    const challenge=await rpc(base,'','initialize');assert.equal(challenge.status,401);assert.match(challenge.headers.get('www-authenticate')!,/oauth-protected-resource/);
    const metadata=await (await fetch(base+'/.well-known/oauth-protected-resource/v1/mcp')).json() as any;assert.equal(metadata.resource,issuer+'/v1/mcp');
    const alpha=await login(base,alphaToken),beta=await login(base,betaToken);
    const initialized=await (await rpc(base,alpha.access_token,'initialize',{protocolVersion:'2025-11-25'},'https://claude.ai')).json() as any;
    assert.equal(initialized.result.instructions,connectorBinding);assert.ok(initialized.result.serverInfo.icons.length);assert.notEqual(initialized.result.serverInfo.version,'0.3.0');
    assert.deepEqual((await (await rpc(base,alpha.access_token,'tools/list')).json() as any).result.tools,[connectorTool]);
    assert.equal((await (await rpc(base,alphaToken,'initialize')).json() as any).result.instructions,contextBinding);
    assert.deepEqual((await (await rpc(base,alphaToken,'tools/list')).json() as any).result.tools,[contextTool]);
    const started=await call(base,alpha.access_token,{command:'startup'}),ac=context(started),bc=context(await call(base,beta.access_token,{command:'startup'}));
    assert.match(text(started),/Memoir: alpha/);assert.doesNotMatch(text(started),/Memoir: beta/);
    // A newly installed single-memoir bundle needs no startup preference.
    assert.match(text(started),/^# alpha \/ index$/m);
    assert.match(text(started),/^# system \/ external$[\s\S]*^# alpha \/ index$/m);
    assert.match(text(started),/Startup complete\.$/);
    const cross=await call(base,beta.access_token,{command:'read',context:ac,arguments:{memoir:'beta',page:'index'}});
    assert.equal(JSON.parse(text(cross)).error,'context_unknown');
    const denied=await call(base,alpha.access_token,{command:'read',context:ac,arguments:{memoir:'beta',page:'index'}});assert.equal(denied.isError,true);
    const renewed=await (await refresh(base,alpha.id,alpha.refresh_token)).json() as any;
    assert.match(text(await call(base,renewed.access_token,{command:'read',context:ac,arguments:{memoir:'alpha',page:'index'}})),/# alpha \/ index/);
    // Existing OAuth refresh retry semantics remain shared with the direct endpoint.
    assert.equal((await (await refresh(base,alpha.id,alpha.refresh_token)).json() as any).access_token,renewed.access_token);
    const credential=a.e.store.get(digest(a.a.token))!;credential.state='revoked';a.e.store.put(credential);
    assert.equal((await call(base,renewed.access_token,{command:'read',context:ac,arguments:{memoir:'alpha',page:'index'}})).isError,true);
    assert.match(text(await call(base,beta.access_token,{command:'read',context:bc,arguments:{memoir:'beta',page:'index'}})),/# beta \/ index/);
    // Rotate only one MCP client login token through the same private configuration.
    // Its retained OAuth grant cannot reach the replacement bundle.
    await close(server);server=make(randomBytes(32).toString('base64url'));base=await listen(server);
    assert.equal((await rpc(base,alphaToken,'ping')).status,401);assert.equal((await rpc(base,renewed.access_token,'ping')).status,401);
    assert.equal((await refresh(base,alpha.id,renewed.refresh_token)).status,400);
    assert.equal((await rpc(base,beta.access_token,'ping')).status,200);
    assert.match(text(await call(base,beta.access_token,{command:'read',context:bc,arguments:{memoir:'beta',page:'index'}})),/# beta \/ index/);
    assert.match(text(await call(base,beta.access_token,{command:'startup'})),/Memoir: beta/);
    assert.equal(statSync(oauthDatabase).mode&0o077,0);
    const state=readFileSync(oauthDatabase);for(const secret of [alphaToken,betaToken,a.a.token,b.a.token])assert.equal(state.includes(Buffer.from(secret)),false);
  }finally{await close(server);await a.stop();await b.stop();rmSync(dir,{recursive:true,force:true});}
});

test('one MCP client bundle preserves independent backend availability and explicit preparation',async()=>{
  const a=await backend('alpha'),b=await backend('beta'),token=randomBytes(32).toString('base64url');
  const server=createClientService([{token,client:client([a.connection,b.connection])}]),base=await listen(server);
  try{
    const started=await call(base,token,{command:'startup',arguments:{indexes:false}}),c=context(started);
    assert.doesNotMatch(text(started),/# alpha \/ index/);assert.doesNotMatch(text(started),/# beta \/ index/);
    const unprepared=await call(base,token,{command:'contribute',context:c,arguments:{memoir:'alpha',text:'Fictional unsent knowledge',sources:'own account'}});
    assert.equal(JSON.parse(text(unprepared)).error,'memoir_preparation');
    for(const backend of [a,b]){assert.deepEqual(backend.e.store.list('unsent_items'),[]);assert.deepEqual(backend.e.store.list('batch'),[]);}
    assert.match(text(await call(base,token,{command:'read',context:c,arguments:{memoir:'beta',page:'index'}})),/# beta \/ index/);
    const credential=a.e.store.get(digest(a.a.token))!;credential.state='revoked';a.e.store.put(credential);
    assert.equal(JSON.parse(text(await call(base,token,{command:'read',context:c,arguments:{memoir:'alpha',page:'index'}}))).error,'connection_unavailable');
    assert.deepEqual(JSON.parse(text(await call(base,token,{command:'contribute',context:c,arguments:{memoir:'beta',text:'Prepared beta remains usable',sources:'own account'}}))),{item:1,sources:'own account'});
    assert.deepEqual(JSON.parse(text(await call(base,token,{command:'unsent',context:c,arguments:{memoir:'beta'}}))).items,[{item:1,kind:'report',text:'Prepared beta remains usable',sources:'own account'}]);
    assert.deepEqual(a.e.store.list('unsent_items'),[]);
    assert.equal(b.e.store.list('unsent_items').length,1);
    for(const backend of [a,b])assert.deepEqual(backend.e.store.list('batch'),[]);
    assert.equal((await rpc(base,token,'ping',undefined,'https://attacker.example')).status,403);
    assert.equal((await rpc(base,token,'ping',undefined,'https://chatgpt.com')).status,200);
    assert.equal((await fetch(base+'/v1/mcp',{method:'GET'})).status,405);
    assert.equal((await rpc(base,'wrong-secret','ping')).status,401);
    const old=await (await rpc(base,token,'initialize',{protocolVersion:'2024-11-05'})).json() as any;assert.equal(old.result.protocolVersion,'2024-11-05');assert.equal(old.result.serverInfo.icons,undefined);
    assert.equal((await fetch(base+'/v1/mcp',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})})).status,202);
    assert.equal((await fetch(base+'/icon.svg')).status,200);
  }finally{await close(server);await a.stop();await b.stop();}
});

test('MCP client membership changes preserve login but require a fresh reading context',async()=>{
  const a=await backend('alpha'),b=await backend('beta'),dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-membership-')));
  const token=randomBytes(32).toString('base64url'),path=join(dir,'mcp-client.json');
  const options={publicUrl:issuer,oauthDatabase:join(dir,'oauth.sqlite')};let operation=0;
  const make=(connections:typeof a.connection[])=>{
    changeClientConfiguration(path,`membership-${++operation}`,{mode:'hosted',expectedHash:existsSync(path)?digest(readFileSync(path,'utf8')):null,
      configuration:{...options,bundles:[{token,connections}]}});
    const installed=loadClientConfiguration(path,true);return createClientService(installed.bundles!,installed);
  };
  let server=make([a.connection]),base=await listen(server);
  try{
    const auth=await login(base,token),old=context(await call(base,auth.access_token,{command:'startup'}));
    await close(server);server=make([a.connection,b.connection]);base=await listen(server);
    assert.equal((await rpc(base,token,'ping')).status,200);
    const refreshed=await refresh(base,auth.id,auth.refresh_token);assert.equal(refreshed.status,200);
    const access=(await refreshed.json() as any).access_token;
    const stale=await call(base,access,{command:'read',context:old,arguments:{memoir:'alpha',page:'index'}});
    assert.equal(JSON.parse(text(stale)).error,'context_unknown');
    const expanded=await call(base,access,{command:'startup',arguments:{indexes:false}}),both=context(expanded);
    assert.match(text(expanded),/Memoir: alpha/);assert.match(text(expanded),/Memoir: beta/);
    const unprepared=await call(base,access,{command:'contribute',context:both,arguments:{memoir:'beta',text:'Fictional unprepared item',sources:'own account'}});
    assert.equal(JSON.parse(text(unprepared)).error,'memoir_preparation');
    for(const backend of [a,b]){assert.deepEqual(backend.e.store.list('unsent_items'),[]);assert.deepEqual(backend.e.store.list('batch'),[]);}
    assert.match(text(await call(base,access,{command:'read',context:both,arguments:{memoir:'beta',page:'index'}})),/# beta \/ index/);
    assert.deepEqual(JSON.parse(text(await call(base,access,{command:'contribute',context:both,arguments:{memoir:'beta',text:'Prepared expanded beta input',sources:'own account'}}))),{item:1,sources:'own account'});
    assert.deepEqual(JSON.parse(text(await call(base,access,{command:'unsent',context:both,arguments:{memoir:'beta'}}))).items,[{item:1,kind:'report',text:'Prepared expanded beta input',sources:'own account'}]);
    const retained=b.e.store.list('unsent_items');assert.equal(retained.length,1);
    // Removal changes the configured authority; neither the same login nor its
    // old context may retain access to the removed connection.
    await close(server);server=make([b.connection]);base=await listen(server);
    const reduced=await call(base,access,{command:'startup'}),onlyBeta=context(reduced);
    assert.doesNotMatch(text(reduced),/Memoir: alpha/);
    const removed=await call(base,access,{command:'read',context:onlyBeta,arguments:{memoir:'alpha',page:'index'}});
    assert.equal(JSON.parse(text(removed)).error,'memoir_required');
    assert.equal(JSON.parse(text(await call(base,access,{command:'read',context:both,arguments:{memoir:'beta',page:'index'}}))).error,'context_unknown');
    assert.deepEqual(b.e.store.list('unsent_items'),retained);
    assert.deepEqual(JSON.parse(text(await call(base,access,{command:'unsent',context:onlyBeta,arguments:{memoir:'beta'}}))).items,[]);
    assert.deepEqual(JSON.parse(text(await call(base,access,{command:'contribute',context:onlyBeta,arguments:{memoir:'beta',text:'Prepared reduced beta input',sources:'own account'}}))),{item:1,sources:'own account'});
    assert.deepEqual(JSON.parse(text(await call(base,access,{command:'unsent',context:onlyBeta,arguments:{memoir:'beta'}}))).items,[{item:1,kind:'report',text:'Prepared reduced beta input',sources:'own account'}]);
    assert.deepEqual(b.e.store.get(retained[0].id),retained[0]);
    assert.equal(b.e.store.list('unsent_items').length,2);
    assert.deepEqual(a.e.store.list('unsent_items'),[]);
    for(const backend of [a,b])assert.deepEqual(backend.e.store.list('batch'),[]);
    const credential=b.e.store.get(digest(b.a.token))!;credential.state='revoked';b.e.store.put(credential);
    const revoked=await call(base,access,{command:'read',context:onlyBeta,arguments:{memoir:'beta',page:'index'}});
    assert.equal(JSON.parse(text(revoked)).error,'connection_unavailable');
    const deniedBackend=await fetch(b.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${b.a.token}`},body:JSON.stringify({operation:'contract'})});
    assert.equal(deniedBackend.status,401);assert.equal((await deniedBackend.json() as any).error,'unauthorized');
    // Editing a bundle did not revoke the independent credential at alpha.
    assert.equal(a.e.store.get(digest(a.a.token))!.state,'active');
    const independentAlpha=await fetch(a.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${a.a.token}`},body:JSON.stringify({operation:'contract'})});
    assert.equal(independentAlpha.status,200);
  }finally{await close(server);await a.stop();await b.stop();rmSync(dir,{recursive:true,force:true});}
});

test('MCP client configuration is private, bounded and independent of installation location',()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-mcp-client-config-'))),path=join(dir,'client.json');
  const connections=[{name:'work',endpoint:'http://127.0.0.1:41001/v1/commands',token:'fictional-backend-token'}],token='fictional-mcp-client-token'.repeat(3);
  try{
    writeFileSync(path,JSON.stringify({bundles:[{token,connections}]}),{mode:0o600});
    const config=loadClientConfiguration(path,true);assert.equal(config.bundles!.length,1);assert.equal(config.bundles![0].client.connections[0].name,'work');
    assert.throws(()=>loadClientConfiguration(path,false));
    writeFileSync(path,JSON.stringify({connections}));assert.ok(loadClientConfiguration(path,false).client);
    writeFileSync(path,JSON.stringify({bundles:[{token,connections:[{...connections[0],endpoint:'http://untrusted.example/v1/commands'}]}]}));assert.throws(()=>loadClientConfiguration(path,true));
    writeFileSync(path,JSON.stringify({bundles:[{token,connections}],adapterToken:token}));assert.throws(()=>loadClientConfiguration(path,true));
    const c=client(connections);assert.throws(()=>createClientService([{token,client:c},{token:token+'other',client:c}]));
    assert.throws(()=>createClientService([{token,client:c}],{publicUrl:issuer}));
    assert.throws(()=>createClientService([{token,client:c}],{publicUrl:'http://unsafe.example',oauthDatabase:join(dir,'oauth.sqlite')}));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
