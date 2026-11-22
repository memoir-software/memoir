import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,decodeJwt,SignJWT,importJWK} from 'jose';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createCommandApi} from '../src/command-api.ts';
import {grantDelegatedReading,revokeDelegatedReading,publicSigningKey,signDelegatedProof,verifyDelegatedAuthorization,createDelegatedIssuer,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {row} from '../src/store.ts';
import {contentRevision} from '../src/pages.ts';
import {worker} from './helpers.ts';
const id=()=>crypto.randomUUID();
const key=async()=>exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
async function fixture(){
  let clock=Date.parse('2026-10-25T12:00:00Z');
  const dir=mkdtempSync(join(tmpdir(),'memoir-delegated-'));
  const make=(name:string)=>{const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional Owner',true);e.fund(m.memoir,100000,id());return {e,m,a};};
  const finance=make('Finance'),company=make('Company'),issuerKey=await key(),clientKey=await key();
  const grant=grantDelegatedReading(company.e,company.m.memoir,finance.m.memoir,'finance-key',publicSigningKey(issuerKey));
  const fconfig:DelegatedConfiguration={endpoint:'',issuers:[{memoir:finance.m.memoir,kid:'finance-key',privateJwk:issuerKey,routes:[]}]};
  const cconfig:DelegatedConfiguration={endpoint:'',issuers:[]};
  const fs=createMemoryService(finance.e,{delegated:fconfig}),cs=createMemoryService(company.e,{delegated:cconfig});
  let issuerRequests=0;fs.on('request',()=>issuerRequests++);
  fs.listen(0,'127.0.0.1');cs.listen(0,'127.0.0.1');await Promise.all([once(fs,'listening'),once(cs,'listening')]);
  fconfig.endpoint=`http://127.0.0.1:${(fs.address() as any).port}/v1/commands`;cconfig.endpoint=`http://127.0.0.1:${(cs.address() as any).port}/v1/commands`;
  fconfig.issuers[0].routes=[{target:company.m.memoir,endpoint:cconfig.endpoint,grant}];
  const contract={api:'0.4' as const,teaching:finance.e.store.get('system')!.data.fingerprint};
  const startup=await createCommandApi(finance.e).command(finance.a.token,{contract,alias:'finance',input:{command:'startup',arguments:{indexes:false}}});
  const context=startup.context!;
  const call=async(endpoint:string,token:string,request:any,k=clientKey,proof?:string)=>{
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,dpop:proof??await signDelegatedProof(k,token,endpoint,request,Math.floor(clock/1000))},body:JSON.stringify(request)});return {status:response.status,...await response.json() as any};
  };
  const authorize=()=>call(fconfig.endpoint,finance.a.token,{operation:'delegated_authorize',issuer:finance.m.memoir,target:company.m.memoir,context});
  const request=(authorization:any,command='read',args:any={page:'index'},extra:any={})=>({operation:'delegated_read',contract,target:company.m.memoir,context:authorization.context,role:authorization.role,requestId:id(),command,arguments:args,received:startup.teaching,maxBytes:1024*1024,handleScope:'company/0123456789abcdef',...extra});
  return {finance,company,issuerKey,clientKey,grant,fconfig,cconfig,contract,context,call,authorize,request,issuerRequests:()=>issuerRequests,clock:()=>clock,advance:(seconds:number)=>clock+=seconds*1000,close:async()=>{for(const s of [fs,cs])await new Promise<void>(resolve=>{s.close(()=>resolve());s.closeAllConnections();});finance.e.close();company.e.close();rmSync(dir,{recursive:true,force:true});}};
}
function page(e:Engine,m:any,name:string,body:string,requires:string[]=[],parent=m.index){const p={id:'p_'+id().replaceAll('-',''),memoir:m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:e.now()};p.revision=contentRevision(p);e.store.put(row('page',p.id,m.memoir,p));const ancestor=e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);e.store.put(ancestor);return p.id;}
async function selectedRead(f:Awaited<ReturnType<typeof fixture>>,auth:any,page:string){
 page=f.company.e.page(page).name;
 let req=f.request(auth,'read',{page}),first=await f.call(f.cconfig.endpoint,auth.token,req);
 const replies=[first];
 if(first.result.result.status==='withheld'){
  const names=first.result.names.pages;
  for(const missing of first.result.result.missing){req=f.request(auth,'read',{page:names[missing.id]??(missing.id.startsWith('sys_')?missing.id:assert.fail('Missing public prerequisite name'))});first=await f.call(f.cconfig.endpoint,auth.token,req);assert.equal(first.result.result.status,'delivered',JSON.stringify(first));replies.push(first);}
  req=f.request(auth,'read',{page});first=await f.call(f.cconfig.endpoint,auth.token,req);
 }
 return {req,first,replies};
}
test('two source HTTP read: source preparation, no participant, no issuer roundtrip, stable renewed context and repeated reading',async()=>{
  const f=await fixture();try{
    const pre=page(f.company.e,f.company.m,'principle','SOURCE PRINCIPLE'),target=page(f.company.e,f.company.m,'method','SOURCE METHOD',[],pre);
    const auth=(await f.authorize()).result;assert.ok(auth.token);assert.equal(auth.expiresAt,Math.floor(f.clock()/1000)+1800);
    const accounts=f.company.e.store.list('account').length,issuerCalls=f.issuerRequests();
    const {req,first,replies}=await selectedRead(f,auth,target);
    assert.equal(first.status,200);assert.match(JSON.stringify(replies),/SOURCE PRINCIPLE/);assert.doesNotMatch(JSON.stringify(first.result.result),/SOURCE PRINCIPLE/);assert.match(JSON.stringify(first.result.result),/SOURCE METHOD/);
    assert.doesNotMatch(JSON.stringify(first.result),new RegExp(auth.token.replace(/[.]/g,'\\.')));
    assert.equal(f.company.e.store.list('account').length,accounts);
    assert.equal(f.finance.e.store.list('remote-reader').length,0);assert.equal(f.issuerRequests(),issuerCalls);
    const sessions=f.company.e.store.list('remote-reader').map(r=>r.data.session);
    f.advance(1799);const next=(await f.authorize()).result;assert.equal(next.context,auth.context);
    assert.equal((await f.call(f.cconfig.endpoint,next.token,req)).result.result.markdown,first.result.result.markdown);
    assert.equal(f.company.e.store.list('remote-read-call').length,0);
    assert.deepEqual(f.company.e.store.list('remote-reader').map(r=>r.data.session),sessions);
    const revised=f.company.e.store.get(target)!;revised.data.body='LATEST SIGNED SOURCE CONTENT';revised.data.revision=contentRevision(revised.data);f.company.e.store.put(revised);
    assert.match((await f.call(f.cconfig.endpoint,next.token,req)).result.result.markdown,/LATEST SIGNED SOURCE CONTENT/);
    assert.equal(f.company.e.store.list('remote-reader')[0].data.pending,undefined);
    f.advance(1);const expired=await f.call(f.cconfig.endpoint,auth.token,req);assert.equal(expired.error,'delegated_expired');
    assert.match((await f.call(f.cconfig.endpoint,next.token,req)).result.result.markdown,/LATEST SIGNED SOURCE CONTENT/);
    assert.equal(f.company.e.store.list('remote-read-call').length,0);
    revokeDelegatedReading(f.company.e,f.grant);assert.equal((await f.call(f.cconfig.endpoint,next.token,req)).error,'delegated_denied');
  }finally{await f.close();}
});
test('expiry, issuer, identity audience, key, algorithm and strict claims fail closed',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result,claims=decodeJwt(auth.token);
    // The pass names the source memoir, never an address; no separate source claim remains.
    assert.equal(claims.aud,f.company.m.memoir);assert.equal(Object.hasOwn(claims,'source'),false);
    const altered=async(p:any,h:any={alg:'ES256',typ:'memoir-read+jwt',kid:'finance-key'},k=f.issuerKey)=>new SignJWT(p).setProtectedHeader(h).sign(await importJWK(k,h.alg));
    for(const change of [{iss:'other'},{aud:'other'},{aud:f.finance.m.memoir},{aud:f.cconfig.endpoint},{aud:[f.company.m.memoir,f.cconfig.endpoint]},{source:f.company.m.memoir},{ctx:[]},{role:'owner'},{cnf:{jkt:5}},{iat:'today'},{exp:claims.exp!+1},{root_iat:claims.iat!+1},{nbf:claims.iat!-1},{extra:true}]){
      const token=await altered({...claims,...change});await assert.rejects(()=>verifyDelegatedAuthorization(f.company.e,token));
    }
    for(const h of [{alg:'ES256',typ:'JWT',kid:'finance-key'},{alg:'ES256',typ:'memoir-read+jwt',kid:'other'},{alg:'ES256',typ:'memoir-read+jwt',kid:'finance-key',jku:'https://evil.invalid'}]){const token=await altered(claims,h);await assert.rejects(()=>verifyDelegatedAuthorization(f.company.e,token));}
    const symmetric=await new SignJWT(claims).setProtectedHeader({alg:'HS256',typ:'memoir-read+jwt',kid:'finance-key'}).sign(new Uint8Array(32));await assert.rejects(()=>verifyDelegatedAuthorization(f.company.e,symmetric));
    const wrongKey=await altered(claims,undefined,await key());await assert.rejects(()=>verifyDelegatedAuthorization(f.company.e,wrongKey));
    f.advance(1800);await assert.rejects(()=>verifyDelegatedAuthorization(f.company.e,auth.token),{code:'delegated_expired'});
  }finally{await f.close();}
});
test('possession binds exact request, token, endpoint, key and single-use proof; guessed context and role refuse',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result,req=f.request(auth),at=Math.floor(f.clock()/1000);
    for(const [token,endpoint,request,k] of [[auth.token,f.cconfig.endpoint,{...req,command:'find'},f.clientKey],[auth.token,f.fconfig.endpoint,req,f.clientKey],['wrong',f.cconfig.endpoint,req,f.clientKey],[auth.token,f.cconfig.endpoint,req,await key()]] as const){
      const proof=await signDelegatedProof(k,token,endpoint,request,at);assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).error,'delegated_proof');
    }
    const proof=await signDelegatedProof(f.clientKey,auth.token,f.cconfig.endpoint,req,at);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).status,200);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).error,'delegated_proof_replay');
    for(const change of [{context:id()},{role:'editor'}])assert.equal((await f.call(f.cconfig.endpoint,auth.token,{...req,...change})).error,'delegated_context');
    const changed=await f.call(f.cconfig.endpoint,auth.token,{...req,arguments:{page:'other'}});assert.equal(changed.result.result.error,'unavailable');
    const wrongContext=await f.call(f.fconfig.endpoint,f.finance.a.token,{operation:'delegated_authorize',issuer:f.finance.m.memoir,target:f.company.m.memoir,context:id()});assert.equal(wrongContext.error,'context_unknown');
    const freshKey=await key(),request={operation:'delegated_authorize',issuer:f.finance.m.memoir,target:f.company.m.memoir,context:f.context};
    const changedKey=(await f.call(f.fconfig.endpoint,f.finance.a.token,request,freshKey)).result;assert.notEqual(changedKey.context,auth.context);
  }finally{await f.close();}
});
test('every non-read command refuses, private editor and outside origin/session metadata stay private',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result;
    for(const command of ['memory','report','source','send','wait','feedback','message','draft_write','publication','task_launch','task_history','task_history_event','editor_status','owner_discussion','owner_editor_save','monitor','inbox','page_view','structure','startup','help']){
      const result=await f.call(f.cconfig.endpoint,auth.token,f.request(auth,command,{}));assert.equal(result.error,'remote_read_only',command);
    }
    const privateIndex=f.company.e.memoir(f.company.m.memoir).data.editor;
    const req=f.request(auth,'read',{page:f.company.e.memoir(privateIndex).data.index});
    const denied=await f.call(f.cconfig.endpoint,auth.token,req);assert.equal(denied.result.result.error,'page_name_required');assert.doesNotMatch(JSON.stringify(denied),/company-editor-memory/);
    const namedDenied=await f.call(f.cconfig.endpoint,auth.token,f.request(auth,'read',{page:'company-editor-memory:index'}));assert.equal(namedDenied.result.result.error,'unavailable');
    const source=f.company.e.admitSource(f.company.m.memoir,f.company.a.account,'Fictional source','Public source text.');
    const privateSource=f.company.e.admitSource(privateIndex,f.company.a.account,'Secret','EDITOR CANARY');
    const readReq=f.request(auth,'read',{page:'index'}),read=await f.call(f.cconfig.endpoint,auth.token,readReq);assert.equal(read.status,200);
    const srcReq=f.request(auth,'source_read',{source:source}),src=await f.call(f.cconfig.endpoint,auth.token,srcReq);
    assert.equal(src.result.result.origin,undefined);assert.match(JSON.stringify(src.result.result),/Public source text/);
    const deniedSource=await f.call(f.cconfig.endpoint,auth.token,f.request(auth,'source_read',{source:privateSource}));assert.doesNotMatch(JSON.stringify(deniedSource),/EDITOR CANARY/);assert.equal(deniedSource.result.result.error,'unavailable');
    assert.equal(f.company.e.store.list('task').length,0);assert.equal(f.company.e.store.list('remote-read-credential').length,0);
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.

test('root revocation blocks renewal but valid reads stay local; inherited issue caps authority age',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result;
    f.finance.e.revokeCredential(f.finance.a.account);
    assert.notEqual((await f.authorize()).status,200);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,f.request(auth))).status,200);
    const parent=await verifyDelegatedAuthorization(f.company.e,auth.token),secondKey=await key();
    f.cconfig.issuers.push({memoir:f.company.m.memoir,kid:'company-key',privateJwk:secondKey,routes:[{target:'third-source',endpoint:'https://third.invalid/v1/commands',grant:id()}]});
    f.advance(1790);
    const request={operation:'delegated_authorize',issuer:f.company.m.memoir,target:'third-source',context:parent.ctx};
    const child=await f.call(f.cconfig.endpoint,auth.token,request);assert.equal(child.status,200);assert.equal(child.result.expiresAt,parent.exp);assert.equal(decodeJwt(child.result.token).root_iat,parent.root_iat);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,request,await key())).error,'delegated_proof');
    f.advance(10);assert.equal((await f.call(f.cconfig.endpoint,auth.token,request)).error,'delegated_expired');
  }finally{await f.close();}
});
test('sealed worker derives role from active local assignment, never external role input',async()=>{
  const f=await fixture();try{
    const w=worker(f.finance.e,f.finance.m.memoir),issuer=createDelegatedIssuer(f.finance.e,f.fconfig);
    const result=await issuer.worker(w.token,{issuer:f.finance.m.memoir,target:f.company.m.memoir,context:w.session},'fictional-thumbprint');assert.equal(result.role,'report');
    await assert.rejects(()=>issuer.worker(f.finance.a.token,{issuer:f.finance.m.memoir,target:f.company.m.memoir,context:w.session},'fictional-thumbprint'));
    const task=f.finance.e.record(w.task,'task');task.state='finished';f.finance.e.store.put(task);
    await assert.rejects(()=>issuer.worker(w.token,{issuer:f.finance.m.memoir,target:f.company.m.memoir,context:w.session},'fictional-thumbprint'));
  }finally{await f.close();}
});
test('expiry and grant revocation during async search withhold result; expiry refuses before new session',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result,req=f.request(auth);await f.call(f.cconfig.endpoint,auth.token,req);
    const original=f.company.e.pageFind.bind(f.company.e);
    f.company.e.pageFind=async(...args:any[])=>{const result=await (original as any)(...args);f.advance(1800);return result;};
    const search=f.request(auth,'find',{query:'company'});assert.equal((await f.call(f.cconfig.endpoint,auth.token,search)).error,'delegated_expired');
    const count=f.company.e.store.list('remote-read-call').length;
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,f.request(auth))).error,'delegated_expired');assert.equal(f.company.e.store.list('remote-read-call').length,count);
    const next=(await f.authorize()).result;f.company.e.pageFind=async(...args:any[])=>{const result=await (original as any)(...args);revokeDelegatedReading(f.company.e,f.grant);return result;};
    assert.equal((await f.call(f.cconfig.endpoint,next.token,f.request(next,'find',{query:'company'}))).error,'delegated_denied');
  }finally{await f.close();}
});
test('proof cleanup is bounded, demand-driven and keeps the equality boundary protected',async()=>{
  const f=await fixture();try{
    const auth=(await f.authorize()).result,req=f.request(auth),proof=await signDelegatedProof(f.clientKey,auth.token,f.cconfig.endpoint,req,Math.floor(f.clock()/1000));
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).status,200);
    f.advance(60);assert.equal((await f.call(f.cconfig.endpoint,auth.token,req)).status,200);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).error,'delegated_proof_replay');
    for(let i=0;i<100;i++)f.company.e.store.put(row('delegated-proof',`expired-${i}`,f.company.e.store.localScope,{},'host','2020-01-01T00:00:00.000Z'));
    f.advance(1);assert.equal(f.company.e.store.list('delegated-proof').filter(r=>r.id.startsWith('expired-')).length,100);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req)).status,200);
    assert.equal(f.company.e.store.list('delegated-proof').filter(r=>r.id.startsWith('expired-')).length,36);
    assert.equal((await f.call(f.cconfig.endpoint,auth.token,req,f.clientKey,proof)).error,'delegated_proof');
  }finally{await f.close();}
});
// Retired shared-Store workflow; native unit owners retain current protection assertions.

test('oversized Unicode source output never grants target credit and private keys never enter store',async()=>{
  const f=await fixture();try{
    const target=page(f.company.e,f.company.m,'large','資格🙂'.repeat(3000)),auth=(await f.authorize()).result;
    const response=await f.call(f.cconfig.endpoint,auth.token,f.request(auth,'read',{page:target},{maxBytes:1024}));
    assert.ok(response.error==='remote_delivery_too_large'||response.result?.result.status==='withheld'||response.result?.result.error);
    assert.equal(f.company.e.store.db.prepare('SELECT count(*) n FROM credits WHERE page=?').get(target)!.n,0);
    for(const e of [f.finance.e,f.company.e])assert.ok(!JSON.stringify(e.store.db.prepare('SELECT * FROM records').all()).includes(f.issuerKey.d!));
  }finally{await f.close();}
});
