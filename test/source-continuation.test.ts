import {createUnitEngine} from '../src/unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,decodeJwt,calculateJwkThumbprint,SignJWT} from 'jose';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {createCommandApi} from '../src/command-api.ts';
import {createDelegatedIssuer,grantDelegatedReading,revokeDelegatedReading,publicSigningKey,signDelegatedProof,verifyDelegatedAuthorization,type DelegatedConfiguration} from '../src/delegated-read-auth.ts';
import {validateReadingDiscovery} from '../src/delegated-discovery.ts';
import {contentRevision} from '../src/pages.ts';
import {row} from '../src/store.ts';
import {worker} from './helpers.ts';
const id=()=>crypto.randomUUID();
const key=async()=>exportJWK((await generateKeyPair('ES256',{extractable:true})).privateKey);
async function fixture(){
  let clock=Date.parse('2026-10-25T12:00:00Z');
  const dir=mkdtempSync(join(tmpdir(),'memoir-source-continuation-'));
  const make=async(name:string)=>{
    const {engine:e,unit}=createUnitEngine(join(dir,name),name,id(),{now:()=>new Date(clock).toISOString()});
    const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Fictional Owner',true);e.fund(m.memoir,100000,id());
    const config:DelegatedConfiguration={endpoint:'',issuers:[]},server=createMemoryService(e,{delegated:config});
    server.listen(0,'127.0.0.1');await once(server,'listening');config.endpoint=`http://127.0.0.1:${(server.address() as any).port}/v1/commands`;
    return {e,m,a,config,server};
  };
  const department=await make('Department'),finance=await make('Finance'),company=await make('Company'),holder=await key(),departmentKey=await key(),localKey=await key();
  const selected=finance.m;
  const firstGrant=grantDelegatedReading(finance.e,finance.m.memoir,department.m.memoir,'department-key',publicSigningKey(departmentKey));
  const nextGrant=grantDelegatedReading(company.e,company.m.memoir,selected.memoir,'regional-key',publicSigningKey(localKey));
  department.config.issuers.push({memoir:department.m.memoir,kid:'department-key',privateJwk:departmentKey,routes:[{target:finance.m.memoir,endpoint:finance.config.endpoint,grant:firstGrant,name:'finance'}]});
  finance.config.issuers.push({memoir:selected.memoir,kid:'regional-key',privateJwk:localKey,routes:[{target:company.m.memoir,endpoint:company.config.endpoint,grant:nextGrant,name:'company'}]});
  const contract={api:'0.4' as const,teaching:department.e.store.get('system')!.data.fingerprint};
  const start=await createCommandApi(department.e).command(department.a.token,{contract,alias:'department',input:{command:'startup',arguments:{indexes:false}}});
  const call=async(server:typeof finance,token:string,body:any,k=holder)=>{const response=await fetch(server.config.endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,dpop:await signDelegatedProof(k,token,server.config.endpoint,body,Math.floor(clock/1000))},body:JSON.stringify(body)});return {status:response.status,...await response.json() as any};};
  const auth=(await call(department,department.a.token,{operation:'delegated_authorize',issuer:department.m.memoir,target:finance.m.memoir,grant:firstGrant,context:start.context})).result;
  const discover=(target=finance.m.memoir)=>({operation:'delegated_discover',contract,context:auth.context,target});
  const read=(target:string,page='index',extra:any={})=>({operation:'delegated_read',contract,context:auth.context,role:auth.role,target,requestId:id(),command:'read',arguments:{page},received:start.teaching,maxBytes:1024*1024,handleScope:'finance/0123456789abcdef',displayName:'finance',...extra});
  const onward=()=>({operation:'delegated_authorize',issuer:selected.memoir,target:company.m.memoir,grant:nextGrant,context:auth.context});
  // Retain fictional databases for failed and successful evidence outside Git.
  return {dir,department,finance,company,selected,contract,holder,auth,call,discover,read,onward,nextGrant,firstGrant,localKey,advance:(n:number)=>clock+=1000*n,
    close:async()=>{for(const s of [department,finance,company]){await new Promise<void>(resolve=>{s.server.close(()=>resolve());s.server.closeAllConnections();});s.e.close();}}};
}
function page(e:Engine,m:any,name:string,body:string,requires:string[]=[],parent=m.index){const p={id:'p_'+id().replaceAll('-',''),memoir:m.memoir,name,title:name,parent,requires,links:[],body,revision:'',updated:e.now()};p.revision=contentRevision(p);e.store.put(row('page',p.id,m.memoir,p));const ancestor=e.store.get(parent)!;ancestor.data.links.push({target:p.id,door:false});ancestor.data.body+=`\n\n[[${name}]] explains ${name}.`;ancestor.data.revision=contentRevision(ancestor.data);e.store.put(ancestor);return p.id;}
test('HTTP native Department → Finance → Company discovery and child read use source preparation without source participation',async()=>{
  const f=await fixture();try{
    const {finance:b,company:c}=f,before=b.e.store.list('session').length;
    const discovered=await f.call(b,f.auth.token,f.discover(f.selected.memoir));assert.equal(discovered.status,200,JSON.stringify(discovered));
    assert.equal(discovered.result.root,b.m.memoir);assert.equal(discovered.result.target,f.selected.memoir);
    assert.ok(discovered.result.memoirs.some((m:any)=>m.memoir===f.selected.memoir));assert.equal(discovered.result.routes[0].issuer,f.selected.memoir);
    assert.equal(b.e.store.list('session').length,before);assert.equal(b.e.store.list('remote-read-call').length,0);
    const hidden=b.e.memoir(b.m.memoir).data.editor;assert.ok(!JSON.stringify(discovered).includes(hidden));assert.ok(!JSON.stringify(discovered).includes(f.localKey.d!));
    const pre=page(b.e,b.m,'principle','FINANCE PRINCIPLE'),target=page(b.e,f.selected,'method','REGIONAL METHOD',[],pre);
    let request=f.read(f.selected.memoir,'method'),output=await f.call(b,f.auth.token,request);assert.equal(output.result.result.status,'withheld');
    const names=output.result.names.pages;
    for(const p of output.result.result.missing){request=f.read(f.selected.memoir,names[p.id]??(p.id.startsWith('sys_')?p.id:assert.fail('Missing public prerequisite name')));const chosen=await f.call(b,f.auth.token,request);assert.equal(chosen.result.result.status,'delivered',JSON.stringify(chosen));}
    request=f.read(f.selected.memoir,'method');output=await f.call(b,f.auth.token,request);
    assert.equal(output.result.target,f.selected.memoir);assert.equal(output.result.reference.memoir,f.selected.memoir);assert.doesNotMatch(JSON.stringify(output),/FINANCE PRINCIPLE/);assert.match(JSON.stringify(output),/REGIONAL METHOD/);
    assert.deepEqual((await f.call(b,f.auth.token,request)).result,output.result);
    const changed={...request,target:c.m.memoir};assert.equal((await f.call(b,f.auth.token,changed)).error,'delegated_denied');
    f.advance(1700);const child=(await f.call(b,f.auth.token,f.onward())).result;assert.ok(child.token);const claims=decodeJwt(child.token),parent=decodeJwt(f.auth.token);
    assert.equal(claims.cnf&&JSON.stringify(claims.cnf),JSON.stringify(parent.cnf));assert.equal(claims.root_iat,parent.root_iat);assert.equal(claims.exp,parent.exp);
    const childRequest={...f.read(c.m.memoir),context:child.context,role:child.role,handleScope:'company/1234567890abcdef',displayName:'company'};
    const accounts=c.e.store.list('account').length;assert.equal((await f.call(c,child.token,childRequest)).status,200);assert.equal(c.e.store.list('account').length,accounts);assert.equal(c.e.store.list('task').length,0);
    revokeDelegatedReading(b.e,f.firstGrant);
    assert.equal((await f.call(b,f.auth.token,f.onward())).error,'delegated_denied');
    assert.equal((await f.call(b,f.auth.token,request)).error,'delegated_denied');
    assert.equal((await f.call(c,child.token,childRequest)).status,200,'issued child needs no remote status request');
  }finally{await f.close();}
});
test('selected ordinary target scopes names, private identities and search without traversing advisory recommendations',async()=>{
  const f=await fixture();try{
    const b=f.finance,other=page(f.department.e,f.department.m,'other','OTHER ORDINARY'),pre=page(f.department.e,f.department.m,'principle','PREREQUISITE'),target=page(b.e,f.selected,'method','REGIONAL',[pre]);
    let prior:string|undefined;
    const run=async(command:string,args:any)=>{const req=f.read(f.selected.memoir,'index',{command,arguments:args});const out=await f.call(b,f.auth.token,req);prior=req.requestId;return out;};
    assert.equal((await run('read',{page:'finance:other'})).result.result.error,'unavailable');
    const prep=await run('preparation',{page:'method'});assert.ok(Array.isArray(prep.result.result));assert.equal(prep.result.preparation.target.memoir,f.selected.memoir);
    assert.equal((await run('read',{page:'finance:principle'})).result.result.error,'unavailable');
    const read=await run('read',{page:'method'});assert.doesNotMatch(JSON.stringify(read),/PREREQUISITE/);
    assert.equal((await run('read',{page:'finance:other'})).result.result.error,'unavailable');
    assert.equal((await run('read',{page:'finance:index'})).status,200);
    assert.equal((await run('read',{page:'finance-writing-guidance:index'})).result.result.error,'unavailable');
    await run('read',{page:'index'});await run('read',{page:'method'});
    const found=await run('find',{query:'other'});assert.doesNotMatch(JSON.stringify(found),/OTHER ORDINARY/);
    const privateIndex=b.e.memoir(b.e.memoir(b.m.memoir).data.editor).data.index;assert.equal((await run('read',{page:privateIndex})).result.result.error,'page_name_required');assert.equal((await run('read',{page:'finance-editor-memory:index'})).result.result.error,'unavailable');
    const wrongScope=f.read(f.selected.memoir,'other',{pageIdentity:{memoir:f.selected.memoir,page:other}});assert.equal((await f.call(b,f.auth.token,wrongScope)).result.result.error,'invalid_arguments');
  }finally{await f.close();}
});
test('discovery checks holder, actual context, contract, public target and metadata bounds before admission',async()=>{
  const f=await fixture();try{
    const b=f.finance,request=f.discover(),valid=(await f.call(b,f.auth.token,request)).result;assert.ok(valid);
    assert.equal((await f.call(b,f.auth.token,request,await key())).error,'delegated_proof');
    assert.equal((await f.call(b,f.auth.token,{...request,context:id()})).error,'delegated_context');
    assert.equal((await f.call(b,f.auth.token,{...request,contract:{...f.contract,teaching:'wrong'}})).error,'contract_mismatch');
    assert.equal((await f.call(b,f.auth.token,f.discover(b.e.memoir(b.m.memoir).data.editor))).error,'delegated_denied');
    const {operation,...r}=request;
    for(const invalid of [{...valid,root:'wrong'},{...valid,secret:'private'},{...valid,memoirs:[...valid.memoirs,{name:valid.memoirs[0].name,memoir:'another'}]},
      {...valid,routes:[{...valid.routes[0],endpoint:'http://public.invalid'}]},{...valid,routes:Array(129).fill(valid.routes[0])},{...valid,memoirs:[{name:'x'.repeat(65537),memoir:b.m.memoir}]}])assert.throws(()=>validateReadingDiscovery(invalid,r,b.m.memoir));
    b.config.issuers[0].routes=Array.from({length:129},(_,i)=>({...b.config.issuers[0].routes[0],name:'target'+i}));
    assert.equal((await f.call(b,f.auth.token,request)).error,'delegated_discovery_limit');assert.equal(b.e.store.list('remote-reader').length,0);
  }finally{await f.close();}
});
test('account and sealed worker source primitives use the active native ordinary issuer, with exact grant selection',async()=>{
  const f=await fixture();try{
    const b=f.finance,api=createCommandApi(b.e),start=await api.command(b.a.token,{contract:f.contract,alias:'finance',input:{command:'startup',arguments:{indexes:false}}}),issuer=createDelegatedIssuer(b.e,b.config),w=worker(b.e,b.m.memoir),jkt=await calculateJwkThumbprint(publicSigningKey(f.holder));
    const request={issuer:f.selected.memoir,target:f.company.m.memoir,grant:f.nextGrant,context:w.session};
    const discovery=issuer.discoverWorker(w.token,{contract:f.contract,target:f.selected.memoir,context:w.session});assert.equal(discovery.routes[0].issuer,f.selected.memoir);
    const issued=await issuer.worker(w.token,request,jkt);assert.equal(issued.role,'report');
    assert.equal((await f.call(b,b.a.token,{operation:'delegated_discover',contract:f.contract,target:f.selected.memoir,context:start.context})).status,200);
    assert.equal((await f.call(b,b.a.token,{operation:'delegated_authorize',...request,context:start.context})).status,200);
    const second=grantDelegatedReading(f.company.e,f.company.m.memoir,f.selected.memoir,'regional-key',publicSigningKey(f.localKey));b.config.issuers[0].routes.push({...b.config.issuers[0].routes[0],grant:second});
    assert.equal(decodeJwt((await issuer.worker(w.token,{...request,grant:second},jkt)).token).grant,second);
    const {grant,...ambiguous}=request;await assert.rejects(()=>issuer.worker(w.token,ambiguous,jkt),{code:'delegated_denied'});
    const task=b.e.record(w.task,'task');task.state='finished';b.e.store.put(task);assert.throws(()=>issuer.discoverWorker(w.token,{contract:f.contract,target:b.m.memoir,context:w.session}));await assert.rejects(()=>issuer.worker(w.token,request,jkt));
  }finally{await f.close();}
});
for(const change of ['grant','configuration','role'] as const)test(`onward signing rechecks native source ${change} after async signing`,async t=>{
 const f=await fixture();try{
  const b=f.finance,issuer=createDelegatedIssuer(b.e,b.config),parent=await verifyDelegatedAuthorization(b.e,f.auth.token),jkt=await calculateJwkThumbprint(publicSigningKey(f.holder));
  const {operation,...r}=f.onward(),sign=SignJWT.prototype.sign,w=change==='role'?worker(b.e,b.m.memoir):undefined;
  t.mock.method(SignJWT.prototype,'sign',async function(this:SignJWT,...args:Parameters<typeof sign>){const token=await sign.apply(this,args);
   if(change==='grant')revokeDelegatedReading(b.e,f.firstGrant);
   else if(change==='configuration')b.config.issuers[0].routes[0].grant=id();
   else {const session=b.e.record(w!.session,'session');assert.equal(session.data.role,'report');session.data.role='reviewer';assert.notEqual(session.data.role,'report');b.e.store.put(session);}
   return token;
  });
  if(w)await assert.rejects(()=>issuer.worker(w.token,{...r,context:w.session},jkt),{code:'delegated_denied'});
  else await assert.rejects(()=>issuer.inherited(parent,r,jkt),{code:'delegated_denied'});
 }finally{t.mock.restoreAll();await f.close();}
});
test('sealed Department worker continues over HTTP with its same holder and role through the native ordinary issuer',async()=>{
  const f=await fixture();try{
    const a=f.department,b=f.finance,c=f.company,w=worker(a.e,a.m.memoir),jkt=await calculateJwkThumbprint(publicSigningKey(f.holder)),route=a.config.issuers[0].routes[0];
    const parent=await createDelegatedIssuer(a.e,a.config).worker(w.token,{issuer:a.m.memoir,target:b.m.memoir,grant:route.grant,context:w.session},jkt);
    const discovery=await f.call(b,parent.token,{...f.discover(f.selected.memoir),context:parent.context});assert.equal(discovery.status,200);
    const request={...f.read(f.selected.memoir),context:parent.context,role:parent.role,received:a.e.systemReceipts(w.token)};
    const result=await f.call(b,parent.token,request);assert.equal(result.result.result.status,'delivered',JSON.stringify(result));
    assert.equal(result.result.reference.memoir,f.selected.memoir);assert.equal(b.e.store.list('task').length,0);
    const child=(await f.call(b,parent.token,{...f.onward(),context:parent.context})).result;
    assert.equal(child.role,'report');assert.equal(child.expiresAt,parent.expiresAt);
    const final=await f.call(c,child.token,{...request,target:c.m.memoir,context:child.context,requestId:id(),handleScope:'company/1234567890abcdef',displayName:'company'});
    assert.equal(final.result.result.status,'delivered',JSON.stringify(final));assert.equal(c.e.store.list('task').length,0);
    assert.equal((await f.call(c,child.token,{...request,target:c.m.memoir,context:child.context,requestId:id(),command:'contribute',arguments:{text:'no'}})).error,'remote_read_only');
    assert.equal(c.e.store.list('task').length,0);assert.equal(c.e.store.list('batch').length,0);
    assert.equal((await f.call(b,parent.token,{...request,role:'external'})).error,'delegated_context');
    assert.equal((await f.call(b,parent.token,{...f.onward(),context:id()})).error,'delegated_denied');
  }finally{await f.close();}
});
test('native source search rechecks the current grant after await and never retains denied output',async()=>{
  const f=await fixture();try{
    const b=f.finance,request=f.read(f.selected.memoir);assert.equal((await f.call(b,f.auth.token,request)).status,200);
    const find=b.e.pageFind.bind(b.e);b.e.pageFind=async(...args:Parameters<typeof find>)=>{const result=await find(...args);revokeDelegatedReading(b.e,f.firstGrant);return result;};
    const calls=b.e.store.list('remote-read-call').length;
    assert.equal((await f.call(b,f.auth.token,{...request,command:'find',arguments:{query:'index'},requestId:id()})).error,'delegated_denied');
    assert.equal(b.e.store.list('remote-read-call').length,calls);
    assert.equal((await f.call(b,f.auth.token,f.discover(f.selected.memoir))).error,'delegated_denied');
  }finally{await f.close();}
});
test('candidate ambiguity stays explicit; malformed endpoints refuse and colliding candidates grant no local authority',async()=>{
  const f=await fixture();try{
    const b=f.finance,route=b.config.issuers[0].routes[0];b.config.issuers[0].routes.push({...route,target:'another-source',grant:id()},{...route});
    const result=await f.call(b,f.auth.token,f.discover());assert.equal(result.status,200);assert.equal(result.result.routes.length,2);
    assert.equal(createCommandApi(b.e).discover(b.a.token,b.config).routes!.length,2);
    b.config.issuers[0].routes=[{...route,endpoint:'http://untrusted.invalid'}];assert.equal((await f.call(b,f.auth.token,f.discover())).error,'delegated_configuration');
    b.config.issuers[0].routes=[{...route,name:'finance'}];const collision=await f.call(b,f.auth.token,f.discover());assert.equal(collision.status,200);assert.equal(collision.result.routes[0].name,'finance');assert.equal(b.e.store.list('remote-reader').length,0);
  }finally{await f.close();}
});

test('source catalog preserves numeric, long and empty local title slugs without imposing route-alias syntax',async()=>{
  const f=await fixture();try{
    const b=f.finance;
    for(const title of ['2026 Plans','A'.repeat(100),'计划']){
      const m=b.e.memoir(b.m.memoir);m.data.name=title;b.e.store.put(m);
      const expected=[...b.e.memoirNames(b.m.memoir)].find(([,memoir])=>memoir===b.m.memoir)![0];
      const out=await f.call(b,f.auth.token,f.discover());assert.equal(out.status,200,JSON.stringify(out));
      assert.equal(out.result.memoirs.find((x:any)=>x.memoir===b.m.memoir).name,expected);
    }
  }finally{await f.close();}
});
